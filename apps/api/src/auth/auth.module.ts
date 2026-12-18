import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionsService } from './sessions.service';

@Global()
@Module({ controllers: [AuthController], providers: [AuthService, SessionsService], exports: [AuthService, SessionsService] })
export class AuthModule {}
