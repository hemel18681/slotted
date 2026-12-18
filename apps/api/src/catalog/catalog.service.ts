import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DB, Db, Queryable } from '../db/db';

export interface Service {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  priceCents: number | null;
  active: boolean;
  sort: number;
  staffIds: string[];
}

export type ServiceInput = Omit<Service, 'id' | 'staffIds'> & { staffIds: string[] };

const SELECT = `select s.id, s.name, s.description, s.duration_min as "durationMin",
    s.buffer_before_min as "bufferBeforeMin", s.buffer_after_min as "bufferAfterMin",
    s.price_cents as "priceCents", s.active, s.sort,
    coalesce(array_agg(st.id order by st.name) filter (where st.id is not null), '{}') as "staffIds"
  from services s
  left join staff_services ss on ss.service_id = s.id
  left join staff st on st.id = ss.staff_id and st.active and st.bookable`;

@Injectable()
export class CatalogService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** What the booking page shows: active services that at least one bookable person offers. */
  async listPublic(): Promise<Service[]> {
    const rows = await this.db.query<Service>(`${SELECT} where s.active and st.id is not null group by s.id order by s.sort, s.name`);
    return rows;
  }

  async listAll(): Promise<Service[]> {
    return this.db.query<Service>(`${SELECT} group by s.id order by s.active desc, s.sort, s.name`);
  }

  async get(id: string, q: Queryable = this.db): Promise<Service> {
    const [row] = await q.query<Service>(`${SELECT} where s.id = $1 group by s.id`, [id]);
    if (!row) throw new NotFoundException('Service not found');
    return row;
  }

  async create(input: ServiceInput): Promise<Service> {
    const id = await this.db.transaction(async (tx) => {
      const [row] = await tx.query<{ id: string }>(
        `insert into services (name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, active, sort)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [input.name, input.description, input.durationMin, input.bufferBeforeMin, input.bufferAfterMin, input.priceCents, input.active, input.sort],
      );
      await this.setStaff(tx, row.id, input.staffIds);
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, patch: Partial<ServiceInput>): Promise<Service> {
    await this.get(id);
    await this.db.transaction(async (tx) => {
      const cols: Record<string, string> = {
        name: 'name',
        description: 'description',
        durationMin: 'duration_min',
        bufferBeforeMin: 'buffer_before_min',
        bufferAfterMin: 'buffer_after_min',
        priceCents: 'price_cents',
        active: 'active',
        sort: 'sort',
      };
      const entries = Object.entries(patch).filter(([k, v]) => k in cols && v !== undefined);
      if (entries.length) {
        const sets = entries.map(([k], i) => `${cols[k]} = $${i + 2}`);
        await tx.query(`update services set ${sets.join(', ')} where id = $1`, [id, ...entries.map(([, v]) => v)]);
      }
      if (patch.staffIds) await this.setStaff(tx, id, patch.staffIds);
    });
    return this.get(id);
  }

  private async setStaff(tx: Queryable, serviceId: string, staffIds: string[]) {
    const unique = [...new Set(staffIds)];
    if (unique.length) {
      const found = await tx.query<{ id: string }>('select id from staff where id = any($1::uuid[])', [unique]);
      if (found.length !== unique.length) throw new BadRequestException({ message: 'Some fields need attention', fields: { staffIds: 'Unknown team member' } });
    }
    await tx.query('delete from staff_services where service_id = $1', [serviceId]);
    for (const staffId of unique) {
      await tx.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [staffId, serviceId]);
    }
  }
}
