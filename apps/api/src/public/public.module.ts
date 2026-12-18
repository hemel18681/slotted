import { Module } from '@nestjs/common';
import { TeamModule } from '../team/team.module';
import { PublicController } from './public.controller';

@Module({ imports: [TeamModule], controllers: [PublicController] })
export class PublicModule {}
