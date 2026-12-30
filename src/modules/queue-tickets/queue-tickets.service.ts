import {
  BadRequestException, ConflictException, ForbiddenException,
  Inject, Injectable, NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { QueueTicket, QueueTicketStatus } from './entities/queue-ticket.entity.js';
import { WalkInPatientDto } from '../patients/dto/create-walk-in-patient.dto.js';
import { DailyQueueDto } from './dto/daily-queue.dto.js';
import { UpdateQueueStatusDto } from './dto/update-queue-status.dto.js';
import { PatientsService } from '../patients/patients.service.js';
import { AppointmentsService, hospitalTimeZone } from '../appointments/appointments.service.js';
import { DoctorsService } from '../doctors/doctors.service.js';
import { UserRole } from '../../common/enums/user-role.enum.js';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { AUDIT_LOGGER, type AuditLogger } from '../../common/audit/audit-logger.js';

/** Median consultation minutes; robust against one very long visit. */
export function medianMinutes(durations: number[]): number | null {
  const clean = durations.filter((d) => Number.isFinite(d) && d >= 1 && d <= 120)
    .sort((a, b) => a - b);
  if (clean.length < 3) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

export function estimateWaitMinutes(
  patientsAhead: number,
  durations: number[],
  fallbackMinutes: number,
): { estimatedWaitMinutes: number; etaBasis: 'HISTORY' | 'FALLBACK' } {
  const median = medianMinutes(durations);
  const perPatient = median ?? fallbackMinutes;
  return {
    estimatedWaitMinutes: Math.round(patientsAhead * perPatient),
    etaBasis: median === null ? 'FALLBACK' : 'HISTORY',
  };
}

@Injectable()
export class QueueTicketsService {
  constructor(
    @InjectRepository(QueueTicket) private readonly queueRepository: Repository<QueueTicket>,
    private readonly dataSource: DataSource,
    private readonly patientsService: PatientsService,
    private readonly appointmentsService: AppointmentsService,
    private readonly doctorsService: DoctorsService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
  ) {}

  async registerWalkIn(dto: WalkInPatientDto, actor: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.patientsService.createWalkIn(dto, actor.userId, ipAddress);
    return { message: 'Walk-in patient registered successfully', patient };
  }

  /**
   * Appointment check-in is atomic:
   * lock appointment -> lock doctor/day token counter -> insert ticket ->
   * BOOKED becomes CHECKED_IN -> audit record. Any failure rolls all steps back.
   */
  async checkIn(appointmentId: string, actor: AuthenticatedUser, ipAddress?: string) {
    const ticketId = await this.dataSource.transaction(async (manager) => {
      const info = await this.appointmentsService.lockForCheckIn(manager, appointmentId);
      const dateRows = await manager.query(
        `SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS "queueDate"`,
        [info.slotStartAt, hospitalTimeZone()],
      ) as Array<{ queueDate: string }>;
      const queueDate = dateRows[0].queueDate;

      // Serialize token allocation for this doctor and service date.
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtext($1))`,
        [`carequeue:${info.doctorId}:${queueDate}`],
      );
      const tokenRows = await manager.query(
        `SELECT COALESCE(MAX(token_number), 0)::int + 1 AS token
           FROM queue_tickets WHERE doctor_id = $1 AND queue_date = $2`,
        [info.doctorId, queueDate],
      ) as Array<{ token: number }>;

      const repo = manager.getRepository(QueueTicket);
      const ticket = await repo.save(repo.create({
        appointmentId: info.appointmentId,
        doctorId: info.doctorId,
        queueDate,
        tokenNumber: Number(tokenRows[0].token),
        status: QueueTicketStatus.WAITING,
        calledAt: null,
        completedAt: null,
      }));

      await this.appointmentsService.markCheckedIn(manager, appointmentId);
      await this.audit.log({
        actorUserId: actor.userId,
        action: 'PATIENT_CHECKED_IN',
        entity: 'queue_tickets',
        entityId: ticket.id,
        newValues: {
          appointmentId, doctorId: info.doctorId,
          queueDate, tokenNumber: ticket.tokenNumber,
          status: QueueTicketStatus.WAITING,
        },
        ipAddress,
      }, manager);
      return ticket.id;
    });

    return this.getById(ticketId);
  }

  async getDailyQueue(query: DailyQueueDto, actor: AuthenticatedUser) {
    let doctorId = query.doctorId;
    if (actor.role === UserRole.DOCTOR) {
      const doctor = await this.doctorsService.getDoctorByUserId(actor.userId);
      if (!doctor) throw new NotFoundException('No doctor profile is linked to this account');
      if (doctorId && doctorId !== doctor.id) {
        throw new ForbiddenException('Doctors can only view their own queue');
      }
      doctorId = doctor.id;
    }

    const date = query.date ?? await this.todayInHospitalTimeZone();
    const qb = this.queueRepository.createQueryBuilder('q')
      .innerJoinAndSelect('q.appointment', 'a')
      .innerJoinAndSelect('a.patient', 'p')
      .innerJoinAndSelect('p.user', 'pu')
      .innerJoinAndSelect('q.doctor', 'd')
      .innerJoinAndSelect('d.user', 'du')
      .where('q.queue_date = :date', { date })
      .orderBy('q.token_number', 'ASC');
    if (doctorId) qb.andWhere('q.doctor_id = :doctorId', { doctorId });

    const tickets = await qb.getMany();
    return {
      date,
      doctorId: doctorId ?? null,
      total: tickets.length,
      items: await this.withQueueContext(tickets),
    };
  }

  async getMyQueue(actor: AuthenticatedUser) {
    const patient = await this.patientsService.getMyProfile(actor.userId);
    const tickets = await this.queueRepository.createQueryBuilder('q')
      .innerJoinAndSelect('q.appointment', 'a')
      .innerJoinAndSelect('a.patient', 'p')
      .innerJoinAndSelect('p.user', 'pu')
      .innerJoinAndSelect('q.doctor', 'd')
      .innerJoinAndSelect('d.user', 'du')
      .where('a.patient_id = :patientId', { patientId: patient.id })
      .orderBy('q.queue_date', 'DESC')
      .addOrderBy('q.token_number', 'ASC')
      .take(50)
      .getMany();
    return { items: await this.withQueueContext(tickets) };
  }

  async getById(id: string, actor?: AuthenticatedUser) {
    const ticket = await this.queueRepository.createQueryBuilder('q')
      .innerJoinAndSelect('q.appointment', 'a')
      .innerJoinAndSelect('a.patient', 'p')
      .innerJoinAndSelect('p.user', 'pu')
      .innerJoinAndSelect('q.doctor', 'd')
      .innerJoinAndSelect('d.user', 'du')
      .where('q.id = :id', { id })
      .getOne();
    if (!ticket) throw new NotFoundException('Queue ticket not found');
    if (actor?.role === UserRole.DOCTOR) {
      const doctor = await this.doctorsService.getDoctorByUserId(actor.userId);
      if (!doctor || doctor.id !== ticket.doctorId) {
        throw new ForbiddenException('Doctors can only view their own queue');
      }
    }
    if (actor?.role === UserRole.PATIENT) {
      const patient = await this.patientsService.getMyProfile(actor.userId);
      if (ticket.appointment?.patientId !== patient.id) {
        throw new ForbiddenException('Patients can only view their own queue ticket');
      }
    }
    const [view] = await this.withQueueContext([ticket]);
    return view;
  }

  async updateStatus(id: string, dto: UpdateQueueStatusDto, actor: AuthenticatedUser, ipAddress?: string) {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(QueueTicket);
      const ticket = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!ticket) throw new NotFoundException('Queue ticket not found');

      if (actor.role === UserRole.DOCTOR) {
        const doctor = await this.doctorsService.getDoctorByUserId(actor.userId);
        if (!doctor || doctor.id !== ticket.doctorId) {
          throw new ForbiddenException('Doctors can only update their own queue');
        }
      }

      const oldStatus = ticket.status;
      if (dto.status === QueueTicketStatus.SERVING && oldStatus !== QueueTicketStatus.WAITING) {
        throw new ConflictException('Only WAITING tickets can move to SERVING');
      }
      if (dto.status === QueueTicketStatus.COMPLETED && oldStatus !== QueueTicketStatus.SERVING) {
        throw new ConflictException('Only SERVING tickets can move to COMPLETED');
      }
      if (dto.status === oldStatus) {
        throw new BadRequestException(`Queue ticket is already ${oldStatus}`);
      }
      if (dto.status === QueueTicketStatus.SERVING) {
        const alreadyServing = await repo.createQueryBuilder('q')
          .where('q.doctor_id = :doctorId', { doctorId: ticket.doctorId })
          .andWhere('q.queue_date = :queueDate', { queueDate: ticket.queueDate })
          .andWhere('q.status = :status', { status: QueueTicketStatus.SERVING })
          .andWhere('q.id <> :id', { id: ticket.id })
          .getExists();
        if (alreadyServing) {
          throw new ConflictException(
            'Another patient is currently being served by this doctor. Complete that ticket first.',
          );
        }
      }

      if (dto.status === QueueTicketStatus.SERVING) ticket.calledAt = new Date();
      if (dto.status === QueueTicketStatus.COMPLETED) {
        ticket.completedAt = new Date();
        await this.appointmentsService.markCompleted(manager, ticket.appointmentId);
      }
      ticket.status = dto.status;
      await repo.save(ticket);

      await this.audit.log({
        actorUserId: actor.userId,
        action: 'QUEUE_STATUS_UPDATED',
        entity: 'queue_tickets',
        entityId: ticket.id,
        oldValues: { status: oldStatus },
        newValues: { status: ticket.status },
        ipAddress,
      }, manager);
    });
    return this.getById(id);
  }

  private async todayInHospitalTimeZone(): Promise<string> {
    const rows = await this.dataSource.query(
      `SELECT (now() AT TIME ZONE $1)::date::text AS today`,
      [hospitalTimeZone()],
    ) as Array<{ today: string }>;
    return rows[0].today;
  }

  /**
   * Adds live-queue context to each ticket: currently serving token,
   * patients ahead, and an honest ETA. ETA uses the median of the
   * doctor's last 20 completed consultations when at least 3 exist;
   * otherwise a labelled fallback (default slot length). The frontend
   * polls these endpoints; no WebSocket/Redis needed at this scale.
   */
  private async withQueueContext(tickets: QueueTicket[]) {
    const fallback = Number(process.env.SLOT_DURATION_MINUTES ?? 30) || 30;
    const contexts = new Map<string, {
      servingToken: number | null;
      dayTickets: Array<{ tokenNumber: number; status: QueueTicketStatus }>;
      durations: number[];
    }>();

    for (const ticket of tickets) {
      const key = `${ticket.doctorId}:${ticket.queueDate}`;
      if (contexts.has(key)) continue;
      const dayTickets = await this.queueRepository.find({
        where: { doctorId: ticket.doctorId, queueDate: ticket.queueDate },
        select: { tokenNumber: true, status: true },
        order: { tokenNumber: 'ASC' },
      });
      const completed = await this.queueRepository.createQueryBuilder('q')
        .where('q.doctor_id = :doctorId', { doctorId: ticket.doctorId })
        .andWhere('q.status = :status', { status: QueueTicketStatus.COMPLETED })
        .andWhere('q.called_at IS NOT NULL AND q.completed_at IS NOT NULL')
        .orderBy('q.completed_at', 'DESC')
        .take(20)
        .getMany();
      contexts.set(key, {
        servingToken: dayTickets.find(
          (t) => t.status === QueueTicketStatus.SERVING,
        )?.tokenNumber ?? null,
        dayTickets,
        durations: completed.map((t) =>
          (t.completedAt!.getTime() - t.calledAt!.getTime()) / 60_000),
      });
    }

    return tickets.map((ticket) => {
      const ctx = contexts.get(`${ticket.doctorId}:${ticket.queueDate}`)!;
      const waitingAhead = ticket.status === QueueTicketStatus.WAITING
        ? ctx.dayTickets.filter((t) =>
            t.status === QueueTicketStatus.WAITING &&
            t.tokenNumber < ticket.tokenNumber).length
        : 0;
      const servingAhead = ticket.status === QueueTicketStatus.WAITING &&
        ctx.servingToken !== null ? 1 : 0;
      const patientsAhead = waitingAhead + servingAhead;
      const eta = ticket.status === QueueTicketStatus.WAITING
        ? estimateWaitMinutes(patientsAhead, ctx.durations, fallback)
        : { estimatedWaitMinutes: 0, etaBasis: 'FALLBACK' as const };
      return {
        ...this.toView(ticket),
        currentlyServingToken: ctx.servingToken,
        patientsAhead,
        estimatedWaitMinutes: eta.estimatedWaitMinutes,
        etaBasis: eta.etaBasis,
        etaLabel: 'Estimated waiting time (not a guaranteed consultation time)',
      };
    });
  }

  private toView(ticket: QueueTicket) {
    return {
      id: ticket.id,
      appointmentId: ticket.appointmentId,
      doctor: {
        id: ticket.doctorId,
        fullName: ticket.doctor?.user?.fullName,
      },
      patient: {
        id: ticket.appointment?.patient?.id,
        fullName: ticket.appointment?.patient?.user?.fullName,
      },
      queueDate: ticket.queueDate,
      tokenNumber: ticket.tokenNumber,
      status: ticket.status,
      checkedInAt: ticket.checkedInAt,
      calledAt: ticket.calledAt,
      completedAt: ticket.completedAt,
    };
  }
}
