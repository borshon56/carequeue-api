import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WaitlistEntry } from './entities/waitlist-entry.entity.js';
import { SlotOffer } from './entities/slot-offer.entity.js';
import { WaitlistController } from './waitlist.controller.js';
import { WaitlistService } from './waitlist.service.js';
import { PatientsModule } from '../patients/patients.module.js';
import { AuditHookModule } from '../../common/audit/audit-hook.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([WaitlistEntry, SlotOffer]),
    PatientsModule,
    AuditHookModule,
  ],
  controllers: [WaitlistController],
  providers: [WaitlistService],
  exports: [WaitlistService],
})
export class WaitlistModule {}
