import {
  IsDateString, IsOptional, IsString, IsUUID, Matches, MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class JoinWaitlistDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  doctorId: string;

  @ApiPropertyOptional({ example: '2027-01-20', description: 'Earliest acceptable date (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'earliestDate must be YYYY-MM-DD' })
  earliestDate?: string;

  @ApiPropertyOptional({ example: '2027-01-27', description: 'Latest acceptable date (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'latestDate must be YYYY-MM-DD' })
  latestDate?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
