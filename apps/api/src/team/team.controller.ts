import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import { OwnerOnly } from '../common/decorators';
import { CurrentUser } from '../common/request';
import type { SessionUser } from '../common/request';
import { emailSchema, hexColor, instant, nameSchema, optionalText, parse, timeOfDay, uuid } from '../common/validation';
import { TeamService } from './team.service';

const memberSchema = z.object({
  name: nameSchema,
  email: emailSchema.nullable().default(null),
  role: z.enum(['owner', 'staff']).default('staff'),
  color: hexColor.default('#7a2e55'),
  bio: optionalText(200),
  bookable: z.boolean().default(true),
  active: z.boolean().default(true),
  serviceIds: z.array(uuid).max(200).default([]),
});

const hoursSchema = z.object({
  hours: z
    .array(
      z
        .object({ weekday: z.number().int().min(1).max(7), start: timeOfDay, end: timeOfDay })
        .refine((h) => h.end > h.start, 'End after the start')
        .transform((h) => ({ weekday: h.weekday, startMin: h.start, endMin: h.end })),
    )
    .max(28),
});

const timeOffSchema = z.object({ startsAt: instant, endsAt: instant, reason: optionalText(120) });

@Controller('admin/team')
export class TeamController {
  constructor(
    private readonly team: TeamService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  list() {
    return this.team.list();
  }

  @OwnerOnly()
  @Post()
  create(@Body() body: unknown) {
    return this.team.create(parse(memberSchema, body));
  }

  @OwnerOnly()
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    return this.team.update(id, parse(memberSchema.partial().strict(), body), user);
  }

  @Put(':id/hours')
  setHours(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    return this.team.setHours(id, parse(hoursSchema, body).hours, user);
  }

  @Post(':id/time-off')
  addTimeOff(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    return this.team.addTimeOff(id, parse(timeOffSchema, body), user);
  }

  @HttpCode(204)
  @Delete(':id/time-off/:timeOffId')
  removeTimeOff(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('timeOffId', ParseUUIDPipe) timeOffId: string,
    @CurrentUser() user: SessionUser,
  ) {
    return this.team.removeTimeOff(id, timeOffId, user);
  }

  /** Emails a link to choose a password: how a new team member gets their sign-in. */
  @OwnerOnly()
  @HttpCode(204)
  @Post(':id/sign-in-link')
  async sendLink(@Param('id', ParseUUIDPipe) id: string) {
    await this.team.get(id);
    await this.auth.sendPasswordLink(id, 'invite');
  }
}
