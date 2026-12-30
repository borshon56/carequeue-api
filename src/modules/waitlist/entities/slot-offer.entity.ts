import {
  Column, CreateDateColumn, Entity, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';
import { WaitlistEntry } from './waitlist-entry.entity.js';
import { DoctorSlot } from '../../slots/entities/doctor-slot.entity.js';

export enum SlotOfferStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

@Entity('slot_offers')
export class SlotOffer {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ name: 'waitlist_entry_id', type: 'uuid' }) waitlistEntryId: string;
  @ManyToOne(() => WaitlistEntry, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'waitlist_entry_id' }) waitlistEntry: WaitlistEntry;

  @Column({ name: 'slot_id', type: 'uuid' }) slotId: string;
  @ManyToOne(() => DoctorSlot, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'slot_id' }) slot: DoctorSlot;

  @Column({
    type: 'enum', enum: SlotOfferStatus, enumName: 'slot_offer_status',
    default: SlotOfferStatus.PENDING,
  })
  status: SlotOfferStatus;

  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
