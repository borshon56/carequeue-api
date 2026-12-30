import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Smart slot recovery: waitlist entries + time-limited slot offers.
 * Partial unique indexes are the database backstop:
 * - one active waitlist entry per patient+doctor
 * - one pending offer per slot, and per waitlist entry
 */
export class WaitlistSlotRecovery1763800000000 implements MigrationInterface {
  name = 'WaitlistSlotRecovery1763800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE slot_status ADD VALUE IF NOT EXISTS 'HELD_FOR_OFFER'`,
    );
    await queryRunner.query(`
      CREATE TYPE waitlist_entry_status AS ENUM
        ('WAITING', 'OFFERED', 'FULFILLED', 'CANCELLED')
    `);
    await queryRunner.query(`
      CREATE TYPE slot_offer_status AS ENUM
        ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED')
    `);
    await queryRunner.query(`
      CREATE TABLE waitlist_entries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
        doctor_id uuid NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
        earliest_date date,
        latest_date date,
        note text,
        status waitlist_entry_status NOT NULL DEFAULT 'WAITING',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_waitlist_date_window
          CHECK (earliest_date IS NULL OR latest_date IS NULL
                 OR latest_date >= earliest_date)
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_waitlist_active_patient_doctor
        ON waitlist_entries (patient_id, doctor_id)
        WHERE status IN ('WAITING', 'OFFERED')
    `);
    await queryRunner.query(`
      CREATE INDEX idx_waitlist_doctor_status_created
        ON waitlist_entries (doctor_id, status, created_at)
    `);
    await queryRunner.query(`
      CREATE TABLE slot_offers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        waitlist_entry_id uuid NOT NULL
          REFERENCES waitlist_entries(id) ON DELETE RESTRICT,
        slot_id uuid NOT NULL
          REFERENCES doctor_slots(id) ON DELETE RESTRICT,
        status slot_offer_status NOT NULL DEFAULT 'PENDING',
        expires_at timestamptz NOT NULL,
        responded_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_slot_offers_pending_slot
        ON slot_offers (slot_id) WHERE status = 'PENDING'
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_slot_offers_pending_entry
        ON slot_offers (waitlist_entry_id) WHERE status = 'PENDING'
    `);
    await queryRunner.query(`
      CREATE INDEX idx_slot_offers_status_expires
        ON slot_offers (status, expires_at)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS slot_offers`);
    await queryRunner.query(`DROP TABLE IF EXISTS waitlist_entries`);
    await queryRunner.query(`DROP TYPE IF EXISTS slot_offer_status`);
    await queryRunner.query(`DROP TYPE IF EXISTS waitlist_entry_status`);
    // PostgreSQL cannot remove an enum value; HELD_FOR_OFFER stays unused.
  }
}
