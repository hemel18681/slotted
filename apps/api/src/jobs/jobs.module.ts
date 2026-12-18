import { Module } from '@nestjs/common';
import { JobsController } from './jobs.controller';
import { SchedulerService } from './scheduler.service';

@Module({ controllers: [JobsController], providers: [SchedulerService] })
export class JobsModule {}
