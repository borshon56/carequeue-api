import {
  Column, CreateDateColumn, Entity, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';
import { Patient } from '../../patients/entities/patient.entity.js';
import { Doctor } from '../../doctors/entities/doctor.entity.js';

export enum WaitlistEntryStatus {
  WAITING = 'WAITING',
  OFFERED = 'OFFERED',
  FULFILLED = 'FULFILLED',
  CANCELLED = 'CANCELLED',
}

@Entity('waitlist_entries')
export class WaitlistEntry {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @ManyToOne(() => Patient, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' }) patient: Patient;

  @Column({ name: 'doctor_id', type: 'uuid' }) doctorId: string;
  @ManyToOne(() => Doctor, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'doctor_id' }) doctor: Doctor;

  @Column({ name: 'earliest_date', type: 'date', nullable: true })
  earliestDate: string | null;

  @Column({ name: 'latest_date', type: 'date', nullable: true })
  latestDate: string | null;

  @Column({ type: 'text', nullable: true }) note: string | null;

  @Column({
    type: 'enum', enum: WaitlistEntryStatus, enumName: 'waitlist_entry_status',
    default: WaitlistEntryStatus.WAITING,
  })
  status: WaitlistEntryStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
