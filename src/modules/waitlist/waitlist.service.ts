import {
  BadRequestException, ConflictException, ForbiddenException, Inject,
  Injectable, NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { WaitlistEntry, WaitlistEntryStatus } from './entities/waitlist-entry.entity.js';
import { SlotOffer, SlotOfferStatus } from './entities/slot-offer.entity.js';
import { JoinWaitlistDto } from './dto/join-waitlist.dto.js';
import { DoctorSlot, SlotStatus } from '../slots/entities/doctor-slot.entity.js';
import { Appointment, AppointmentStatus } from '../appointments/entities/appointment.entity.js';
import { Doctor } from '../doctors/entities/doctor.entity.js';
import { User } from '../users/entities/user.entity.js';
import { PatientsService } from '../patients/patients.service.js';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';
import { AUDIT_LOGGER, type AuditLogger } from '../../common/audit/audit-logger.js';

function hospitalTimeZone(): string {
  return process.env.HOSPITAL_TIME_ZONE || 'Asia/Dhaka';
}
function offerWindowMinutes(): number {
  const value = Number(process.env.WAITLIST_OFFER_MINUTES ?? 30);
  return Number.isFinite(value) && value >= 1 ? value : 30;
}

/**
 * Smart slot recovery.
 *
 * A cancelled slot is not simply reopened: inside the cancellation
 * transaction it is HELD_FOR_OFFER for the longest-waiting eligible
 * patient. Accepting revalidates everything in a transaction and books
 * the slot; declining/expiring offers it to the next eligible patient;
 * when nobody is eligible the slot returns to OPEN for normal booking.
 * PostgreSQL is the source of truth — an in-app offer never reserves a
 * slot by itself, and partial unique indexes guarantee one active entry
 * per patient+doctor and one pending offer per slot/entry.
 */
@Injectable()
export class WaitlistService {
  constructor(
    @InjectRepository(WaitlistEntry)
    private readonly entriesRepo: Repository<WaitlistEntry>,
    @InjectRepository(SlotOffer)
    private readonly offersRepo: Repository<SlotOffer>,
    private readonly dataSource: DataSource,
    private readonly patientsService: PatientsService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
  ) {}

  // ------------------------------------------------------------- patient API

  async join(dto: JoinWaitlistDto, actor: AuthenticatedUser) {
    if (dto.earliestDate && dto.latestDate && dto.latestDate < dto.earliestDate) {
      throw new BadRequestException('latestDate must be on or after earliestDate');
    }
    const patient = await this.patientsService.getMyProfile(actor.userId);
    const doctor = await this.dataSource.getRepository(Doctor)
      .findOneBy({ id: dto.doctorId, isActive: true });
    if (!doctor) throw new NotFoundException('Active doctor not found');
    const doctorAccount = await this.dataSource.getRepository(User)
      .findOneBy({ id: doctor.userId, isActive: true });
    if (!doctorAccount) throw new ConflictException('Doctor account is inactive');

    try {
      const entry = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(WaitlistEntry);
        const saved = await repo.save(repo.create({
          patientId: patient.id,
          doctorId: dto.doctorId,
          earliestDate: dto.earliestDate ?? null,
          latestDate: dto.latestDate ?? null,
          note: dto.note?.trim() || null,
          status: WaitlistEntryStatus.WAITING,
        }));
        await this.audit.log({
          actorUserId: actor.userId, action: 'WAITLIST_JOINED',
          entity: 'waitlist_entries', entityId: saved.id,
          newValues: { patientId: patient.id, doctorId: dto.doctorId },
        }, manager);
        return saved;
      });
      return this.entryView(entry, doctorAccount.fullName);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('You are already on the waitlist for this doctor');
      }
      throw error;
    }
  }

  async listMine(actor: AuthenticatedUser) {
    await this.expireStaleOffers();
    const patient = await this.patientsService.getMyProfile(actor.userId);
    const entries = await this.entriesRepo.createQueryBuilder('e')
      .innerJoin('e.doctor', 'd').innerJoin('d.user', 'du')
      .addSelect(['d.id', 'du.id', 'du.fullName'])
      .where('e.patient_id = :patientId', { patientId: patient.id })
      .orderBy('e.created_at', 'DESC')
      .getMany();
    return { items: entries.map((e) => this.entryView(e, e.doctor?.user?.fullName)) };
  }

  async leave(id: string, actor: AuthenticatedUser) {
    const patient = await this.patientsService.getMyProfile(actor.userId);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(WaitlistEntry);
      const entry = await repo.findOne({
        where: { id }, lock: { mode: 'pessimistic_write' },
      });
      if (!entry) throw new NotFoundException('Waitlist entry not found');
      if (entry.patientId !== patient.id) {
        throw new ForbiddenException('You can only leave your own waitlist entries');
      }
      if (entry.status !== WaitlistEntryStatus.WAITING &&
          entry.status !== WaitlistEntryStatus.OFFERED) {
        throw new ConflictException(`Cannot leave a waitlist entry that is ${entry.status}`);
      }
      const wasOffered = entry.status === WaitlistEntryStatus.OFFERED;
      entry.status = WaitlistEntryStatus.CANCELLED;
      await repo.save(entry);
      await this.audit.log({
        actorUserId: actor.userId, action: 'WAITLIST_LEFT',
        entity: 'waitlist_entries', entityId: entry.id,
      }, manager);

      if (wasOffered) {
        const offer = await manager.getRepository(SlotOffer).findOne({
          where: { waitlistEntryId: entry.id, status: SlotOfferStatus.PENDING },
          lock: { mode: 'pessimistic_write' },
        });
        if (offer) {
          offer.status = SlotOfferStatus.CANCELLED;
          offer.respondedAt = new Date();
          await manager.getRepository(SlotOffer).save(offer);
          await this.offerSlotToNext(manager, offer.slotId, actor.userId);
        }
      }
    });
    return { message: 'Removed from the waitlist' };
  }

  async myOffers(actor: AuthenticatedUser) {
    await this.expireStaleOffers();
    const patient = await this.patientsService.getMyProfile(actor.userId);
    const offers = await this.offersRepo.createQueryBuilder('o')
      .innerJoin('o.waitlistEntry', 'e')
      .innerJoin('o.slot', 's')
      .innerJoin('s.doctor', 'd').innerJoin('d.user', 'du')
      .addSelect(['e.id', 'e.patientId', 's.id', 's.startAt', 's.endAt', 'd.id', 'du.id', 'du.fullName'])
      .where('e.patient_id = :patientId', { patientId: patient.id })
      .orderBy('o.created_at', 'DESC')
      .take(50)
      .getMany();
    return { items: offers.map((o) => this.offerView(o)) };
  }

  async accept(offerId: string, actor: AuthenticatedUser) {
    const patient = await this.patientsService.getMyProfile(actor.userId);
    await this.expireStaleOffers();
    const appointmentId = await this.dataSource.transaction(async (manager) => {
      const offer = await manager.getRepository(SlotOffer).findOne({
        where: { id: offerId }, lock: { mode: 'pessimistic_write' },
      });
      if (!offer) throw new NotFoundException('Offer not found');
      const entry = await manager.getRepository(WaitlistEntry).findOne({
        where: { id: offer.waitlistEntryId }, lock: { mode: 'pessimistic_write' },
      });
      if (!entry || entry.patientId !== patient.id) {
        throw new ForbiddenException('This offer belongs to another patient');
      }
      if (offer.status === SlotOfferStatus.EXPIRED) {
        throw new ConflictException('This offer has expired');
      }
      if (offer.status !== SlotOfferStatus.PENDING) {
        throw new ConflictException(`This offer is already ${offer.status}`);
      }
      if (offer.expiresAt.getTime() <= Date.now()) {
        throw new ConflictException('This offer has expired');
      }
      const slot = await manager.getRepository(DoctorSlot).findOne({
        where: { id: offer.slotId }, lock: { mode: 'pessimistic_write' },
      });
      if (!slot || slot.status !== SlotStatus.HELD_FOR_OFFER) {
        throw new ConflictException('This slot is no longer available');
      }
      if (slot.startAt.getTime() <= Date.now()) {
        throw new ConflictException('This slot has already started');
      }
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtext($1))', [`patient:${patient.id}`],
      );
      const activeRows = await manager.query(
        `SELECT u.is_active AS "isActive" FROM patients p
           JOIN users u ON u.id = p.user_id WHERE p.id = $1`,
        [patient.id],
      ) as Array<{ isActive: boolean }>;
      if (!activeRows[0]?.isActive) {
        throw new BadRequestException('Patient account is inactive');
      }
      const clash = await manager.getRepository(Appointment).createQueryBuilder('a')
        .innerJoin('a.slot', 's')
        .where('a.patient_id = :patientId', { patientId: patient.id })
        .andWhere('a.status IN (:...active)', {
          active: [AppointmentStatus.BOOKED, AppointmentStatus.CHECKED_IN],
        })
        .andWhere('s.start_at < :endAt AND s.end_at > :startAt', {
          startAt: slot.startAt, endAt: slot.endAt,
        })
        .getExists();
      if (clash) {
        throw new ConflictException('You already have an appointment at this time');
      }

      const appointments = manager.getRepository(Appointment);
      const appointment = await appointments.save(appointments.create({
        patientId: patient.id,
        slotId: slot.id,
        bookedByUserId: actor.userId,
        reasonForVisit: entry.note,
        status: AppointmentStatus.BOOKED,
        cancelledAt: null,
        cancellationReason: null,
      }));
      slot.status = SlotStatus.BOOKED;
      await manager.getRepository(DoctorSlot).save(slot);
      entry.status = WaitlistEntryStatus.FULFILLED;
      await manager.getRepository(WaitlistEntry).save(entry);
      offer.status = SlotOfferStatus.ACCEPTED;
      offer.respondedAt = new Date();
      await manager.getRepository(SlotOffer).save(offer);
      await this.audit.log({
        actorUserId: actor.userId, action: 'WAITLIST_OFFER_ACCEPTED',
        entity: 'slot_offers', entityId: offer.id,
        newValues: { appointmentId: appointment.id, slotId: slot.id },
      }, manager);
      return appointment.id;
    });
    return {
      message: 'Slot booked from waitlist offer',
      appointmentId,
      offerId,
    };
  }

  async decline(offerId: string, actor: AuthenticatedUser) {
    const patient = await this.patientsService.getMyProfile(actor.userId);
    await this.expireStaleOffers();
    await this.dataSource.transaction(async (manager) => {
      const offer = await manager.getRepository(SlotOffer).findOne({
        where: { id: offerId }, lock: { mode: 'pessimistic_write' },
      });
      if (!offer) throw new NotFoundException('Offer not found');
      const entry = await manager.getRepository(WaitlistEntry).findOne({
        where: { id: offer.waitlistEntryId }, lock: { mode: 'pessimistic_write' },
      });
      if (!entry || entry.patientId !== patient.id) {
        throw new ForbiddenException('This offer belongs to another patient');
      }
      if (offer.status !== SlotOfferStatus.PENDING) {
        throw new ConflictException(`This offer is already ${offer.status}`);
      }
      offer.status = SlotOfferStatus.DECLINED;
      offer.respondedAt = new Date();
      await manager.getRepository(SlotOffer).save(offer);
      entry.status = WaitlistEntryStatus.WAITING;
      await manager.getRepository(WaitlistEntry).save(entry);
      await this.audit.log({
        actorUserId: actor.userId, action: 'WAITLIST_OFFER_DECLINED',
        entity: 'slot_offers', entityId: offer.id,
      }, manager);
      await this.offerSlotToNext(manager, offer.slotId, actor.userId);
    });
    return { message: 'Offer declined; the slot was offered to the next patient' };
  }

  /** Staff view for reception/admin waitlist board. */
  async listForStaff() {
    await this.expireStaleOffers();
    const entries = await this.entriesRepo.createQueryBuilder('e')
      .innerJoin('e.patient', 'p').innerJoin('p.user', 'pu')
      .innerJoin('e.doctor', 'd').innerJoin('d.user', 'du')
      .addSelect(['p.id', 'pu.id', 'pu.fullName', 'd.id', 'du.id', 'du.fullName'])
      .where('e.status IN (:...active)', {
        active: [WaitlistEntryStatus.WAITING, WaitlistEntryStatus.OFFERED],
      })
      .orderBy('e.created_at', 'ASC')
      .take(200)
      .getMany();
    return {
      items: entries.map((e) => ({
        ...this.entryView(e, e.doctor?.user?.fullName),
        patient: { id: e.patientId, fullName: e.patient?.user?.fullName },
      })),
    };
  }

  // ------------------------------------------------- recovery engine (shared)

  /**
   * Called inside the cancellation transaction. Holds the released slot
   * for the next eligible patient, or reopens it when nobody is eligible.
   * Returns the created offer id, or null when the slot was reopened.
   */
  async offerReleasedSlot(
    manager: EntityManager,
    slotId: string,
    excludePatientId: string,
    actorUserId: string,
  ): Promise<string | null> {
    return this.offerSlotToNext(manager, slotId, actorUserId, excludePatientId);
  }

  /** Expire pending offers whose deadline passed, then offer onwards. */
  async expireStaleOffers(): Promise<number> {
    const stale = await this.offersRepo.createQueryBuilder('o')
      .select('o.id', 'id')
      .where('o.status = :status', { status: SlotOfferStatus.PENDING })
      .andWhere('o.expires_at <= now()')
      .getRawMany<{ id: string }>();
    let expired = 0;
    for (const { id } of stale) {
      await this.dataSource.transaction(async (manager) => {
        const offer = await manager.getRepository(SlotOffer).findOne({
          where: { id }, lock: { mode: 'pessimistic_write' },
        });
        if (!offer || offer.status !== SlotOfferStatus.PENDING ||
            offer.expiresAt.getTime() > Date.now()) return;
        offer.status = SlotOfferStatus.EXPIRED;
        offer.respondedAt = new Date();
        await manager.getRepository(SlotOffer).save(offer);
        const entry = await manager.getRepository(WaitlistEntry).findOne({
          where: { id: offer.waitlistEntryId },
          lock: { mode: 'pessimistic_write' },
        });
        if (entry && entry.status === WaitlistEntryStatus.OFFERED) {
          entry.status = WaitlistEntryStatus.WAITING;
          await manager.getRepository(WaitlistEntry).save(entry);
        }
        await this.audit.log({
          actorUserId: null, action: 'WAITLIST_OFFER_EXPIRED',
          entity: 'slot_offers', entityId: offer.id,
        }, manager);
        expired += 1;
        await this.offerSlotToNext(manager, offer.slotId, null);
      });
    }
    return expired;
  }

  private async offerSlotToNext(
    manager: EntityManager,
    slotId: string,
    actorUserId: string | null,
    excludePatientId?: string,
  ): Promise<string | null> {
    const slot = await manager.getRepository(DoctorSlot).findOne({
      where: { id: slotId }, lock: { mode: 'pessimistic_write' },
    });
    if (!slot) return null;

    const doctor = await manager.getRepository(Doctor)
      .findOneBy({ id: slot.doctorId, isActive: true });
    const doctorAccount = doctor
      ? await manager.getRepository(User).findOneBy({ id: doctor.userId, isActive: true })
      : null;
    const tooSoon = slot.startAt.getTime() <= Date.now() + 5 * 60_000;
    if (!doctor || !doctorAccount || tooSoon) {
      slot.status = slot.startAt.getTime() > Date.now()
        ? SlotStatus.OPEN : SlotStatus.BLOCKED;
      if (!doctor || !doctorAccount) slot.status = SlotStatus.BLOCKED;
      await manager.getRepository(DoctorSlot).save(slot);
      return null;
    }

    const candidates = await manager.query(
      `SELECT e.id AS "entryId", e.patient_id AS "patientId"
         FROM waitlist_entries e
         JOIN patients p ON p.id = e.patient_id
         JOIN users u ON u.id = p.user_id AND u.is_active = true
        WHERE e.doctor_id = $1
          AND e.status = 'WAITING'
          AND ($2::uuid IS NULL OR e.patient_id <> $2)
          AND (e.earliest_date IS NULL OR e.earliest_date <= ($3::timestamptz AT TIME ZONE $4)::date)
          AND (e.latest_date IS NULL OR e.latest_date >= ($3::timestamptz AT TIME ZONE $4)::date)
          AND NOT EXISTS (
            SELECT 1 FROM slot_offers o
             WHERE o.slot_id = $5 AND o.waitlist_entry_id = e.id
               AND o.status IN ('DECLINED', 'EXPIRED', 'CANCELLED'))
          AND NOT EXISTS (
            SELECT 1 FROM appointments a
              JOIN doctor_slots s ON s.id = a.slot_id
             WHERE a.patient_id = e.patient_id
               AND a.status IN ('BOOKED', 'CHECKED_IN')
               AND s.start_at < $6 AND s.end_at > $3)
        ORDER BY e.created_at ASC
        LIMIT 1`,
      [slot.doctorId, excludePatientId ?? null, slot.startAt,
       hospitalTimeZone(), slot.id, slot.endAt],
    ) as Array<{ entryId: string; patientId: string }>;

    if (candidates.length === 0) {
      slot.status = SlotStatus.OPEN;
      await manager.getRepository(DoctorSlot).save(slot);
      return null;
    }

    const entry = await manager.getRepository(WaitlistEntry).findOne({
      where: { id: candidates[0].entryId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entry || entry.status !== WaitlistEntryStatus.WAITING) {
      slot.status = SlotStatus.OPEN;
      await manager.getRepository(DoctorSlot).save(slot);
      return null;
    }

    const expiresAt = new Date(Math.min(
      Date.now() + offerWindowMinutes() * 60_000,
      slot.startAt.getTime(),
    ));
    const offers = manager.getRepository(SlotOffer);
    const offer = await offers.save(offers.create({
      waitlistEntryId: entry.id,
      slotId: slot.id,
      status: SlotOfferStatus.PENDING,
      expiresAt,
      respondedAt: null,
    }));
    entry.status = WaitlistEntryStatus.OFFERED;
    await manager.getRepository(WaitlistEntry).save(entry);
    slot.status = SlotStatus.HELD_FOR_OFFER;
    await manager.getRepository(DoctorSlot).save(slot);
    await this.audit.log({
      actorUserId, action: 'WAITLIST_OFFER_CREATED',
      entity: 'slot_offers', entityId: offer.id,
      newValues: {
        slotId: slot.id, patientId: entry.patientId,
        doctorId: slot.doctorId, expiresAt,
      },
    }, manager);
    return offer.id;
  }

  private entryView(entry: WaitlistEntry, doctorName?: string) {
    return {
      id: entry.id,
      doctor: { id: entry.doctorId, fullName: doctorName ?? null },
      earliestDate: entry.earliestDate,
      latestDate: entry.latestDate,
      note: entry.note,
      status: entry.status,
      createdAt: entry.createdAt,
    };
  }

  private offerView(offer: SlotOffer) {
    return {
      id: offer.id,
      status: offer.status,
      expiresAt: offer.expiresAt,
      respondedAt: offer.respondedAt,
      slot: offer.slot
        ? { id: offer.slot.id, startAt: offer.slot.startAt, endAt: offer.slot.endAt }
        : { id: offer.slotId },
      doctor: {
        id: offer.slot?.doctorId ?? null,
        fullName: offer.slot?.doctor?.user?.fullName ?? null,
      },
      createdAt: offer.createdAt,
    };
  }
}
