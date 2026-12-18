import { Global, Module } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config';
import { createTransport, MAIL_TRANSPORT, MailService } from './mail.service';

@Global()
@Module({
  providers: [MailService, { provide: MAIL_TRANSPORT, inject: [CONFIG], useFactory: (c: AppConfig) => createTransport(c) }],
  exports: [MailService],
})
export class MailModule {}
