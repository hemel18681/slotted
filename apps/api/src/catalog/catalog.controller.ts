import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { OwnerOnly } from '../common/decorators';
import { optionalText, parse, uuid } from '../common/validation';
import { CatalogService } from './catalog.service';

const serviceSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(80),
  description: optionalText(300),
  durationMin: z.number().int().min(5, 'At least 5 minutes').max(600, 'At most 10 hours'),
  bufferBeforeMin: z.number().int().min(0).max(240).default(0),
  bufferAfterMin: z.number().int().min(0).max(240).default(0),
  priceCents: z.number().int().min(0).max(100_000_00).nullable().default(null),
  active: z.boolean().default(true),
  sort: z.number().int().min(0).max(1000).default(0),
  staffIds: z.array(uuid).max(100).default([]),
});

@Controller('admin/services')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list() {
    return this.catalog.listAll();
  }

  @OwnerOnly()
  @Post()
  create(@Body() body: unknown) {
    return this.catalog.create(parse(serviceSchema, body));
  }

  /** There is no delete: past bookings point at services. Set active to false to hide one. */
  @OwnerOnly()
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const patch = parse(serviceSchema.partial().strict(), body);
    return this.catalog.update(id, patch);
  }
}
