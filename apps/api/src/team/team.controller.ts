import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import { OwnerOnly } from '../common/decorators';
import { CurrentUser } from '../common/request';
import type { SessionUser } from '../common/request';
import { emailSchema, hexColor, instant, nameSchema, optionalText, parse, timeOfDay, uuid } from '../common/validation';
import { TeamService } from './team.service';

const memberSchema = z.object({
  /** On create: email the new person a sign-in link straight away (when they have an email). */
  sendLink: z.boolean().optional(),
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
        .refine((h) => h.end > h.start, { message: 'End after the start', path: ['end'] })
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
  list(@CurrentUser() user: SessionUser) {
    return this.team.listFor(user);
  }

  @OwnerOnly()
  @Post()
  async create(@Body() body: unknown) {
    const raw = (body ?? {}) as Record<string, unknown>;
    const { sendLink, ...input } = parse(memberSchema, body);
    const member = await this.team.create({ ...input, colorGiven: typeof raw.color === 'string' });
    let link: string | undefined;
    if (sendLink !== false && member.email) link = (await this.auth.sendPasswordLink(member.id, 'invite')).link;
    return { ...member, signInLink: this.auth.showLinks ? link : undefined };
  }

  @OwnerOnly()
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const { sendLink: _ignored, ...patch } = parse(memberSchema.partial().strict(), body);
    return this.team.update(id, patch, user);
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
  @HttpCode(200)
  @Post(':id/sign-in-link')
  async sendLink(@Param('id', ParseUUIDPipe) id: string) {
    const member = await this.team.get(id);
    const { link } = await this.auth.sendPasswordLink(id, member.canSignIn ? 'reset' : 'invite');
    // Without real email (MAIL_TRANSPORT=log or none) the owner gets the link to pass on.
    return { sent: true, link: this.auth.showLinks ? link : undefined };
  }
}
