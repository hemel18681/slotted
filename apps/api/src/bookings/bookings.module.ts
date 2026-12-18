import { Global, Module } from '@nestjs/common';
import { AvailabilityService } from '../availability/availability.service';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

/** Availability, bookings and the email queue live together: every booking write touches all three. */
@Global()
@Module({
  controllers: [BookingsController],
  providers: [AvailabilityService, NotificationsService, BookingsService],
  exports: [AvailabilityService, NotificationsService, BookingsService],
})
export class BookingsModule {}
