import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { WaitlistService } from './waitlist.service.js';
import { JoinWaitlistDto } from './dto/join-waitlist.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../common/enums/user-role.enum.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator.js';

@ApiTags('Waitlist & Slot Recovery')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlistService: WaitlistService) {}

  @Post()
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Patient: join the waitlist for a doctor' })
  join(@Body() dto: JoinWaitlistDto, @CurrentUser() user: AuthenticatedUser) {
    return this.waitlistService.join(dto, user);
  }

  @Get('me')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Patient: my waitlist entries' })
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.waitlistService.listMine(user);
  }

  @Get('offers/me')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Patient: my slot offers (accept before expiry)' })
  myOffers(@CurrentUser() user: AuthenticatedUser) {
    return this.waitlistService.myOffers(user);
  }

  @Post('offers/:id/accept')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Patient: accept a slot offer and book the slot' })
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.waitlistService.accept(id, user);
  }

  @Post('offers/:id/decline')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Patient: decline a slot offer (next patient is offered)' })
  decline(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.waitlistService.decline(id, user);
  }

  @Get()
  @Roles(UserRole.RECEPTIONIST, UserRole.ADMIN)
  @ApiOperation({ summary: 'Staff: active waitlist board' })
  listForStaff() {
    return this.waitlistService.listForStaff();
  }

  @Delete(':id')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Patient: leave the waitlist' })
  leave(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.waitlistService.leave(id, user);
  }
}
