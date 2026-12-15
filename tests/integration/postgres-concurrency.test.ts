import { Client } from "pg";
import { describe, expect, it } from "vitest";

const DATABASE_URL = process.env.DATABASE_URL;

/**
 * Teste real de integracao e concorrencia no PostgreSQL/Supabase.
 * Executa automaticamente quando DATABASE_URL estiver definida apontando
 * para um banco com as migrations 0001..0004 aplicadas.
 */
describe.skipIf(!DATABASE_URL)(
  "Integração PostgreSQL — Venda simultânea do mesmo assento (RPC real)",
  () => {
    it("permite somente UMA venda quando duas conexões tentam vender o mesmo assento simultaneamente", async () => {
      const setup = new Client({ connectionString: DATABASE_URL });
      await setup.connect();

      const schoolId = crypto.randomUUID();
      const authUserId = crypto.randomUUID();
      let eventId = "";
      let eventSeatId = "";

      try {
        await setup.query("BEGIN");
        await setup.query(
          `INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [authUserId, `test-${schoolId}@balletticket.local`]
        );
        await setup.query(
          `INSERT INTO public.schools (id, name, system_name) VALUES ($1, 'Escola Teste', 'BalletTicket')`,
          [schoolId]
        );
        await setup.query(
          `INSERT INTO public.users (id, school_id, full_name, email, role, is_active) VALUES ($1, $2, 'Admin Teste', $3, 'admin', TRUE)`,
          [authUserId, schoolId, `test-${schoolId}@balletticket.local`]
        );

        const venueRes = await setup.query(
          `SELECT public.create_default_teatro_bangu_venue($1) AS venue_id`,
          [schoolId]
        );
        const venueId = venueRes.rows[0].venue_id as string;

        const floorRes = await setup.query(
          `SELECT id FROM public.venue_floors WHERE venue_id = $1 AND floor_number = 1`,
          [venueId]
        );
        const floorId = floorRes.rows[0].id as string;

        const sectorRes = await setup.query(
          `SELECT id FROM public.sectors WHERE venue_floor_id = $1 AND code = 'PLAT'`,
          [floorId]
        );
        const sectorId = sectorRes.rows[0].id as string;

        const rowRes = await setup.query(
          `INSERT INTO public.seating_rows (venue_floor_id, sector_id, label, display_order) VALUES ($1, $2, 'A', 1) RETURNING id`,
          [floorId, sectorId]
        );
        const rowId = rowRes.rows[0].id as string;

        await setup.query(
          `INSERT INTO public.seats (seating_row_id, sector_id, seat_number, side, sort_order) VALUES ($1, $2, '1', 'left', 1)`,
          [rowId, sectorId]
        );

        const evRes = await setup.query(
          `INSERT INTO public.events (school_id, venue_id, name, school_display_name, event_date, event_time, venue_name_snapshot, status)
           VALUES ($1, $2, 'Espetáculo Concorrência', 'Escola Teste', '2026-12-20', '19:00', 'Teatro Bangu Shopping', 'open')
           RETURNING id`,
          [schoolId, venueId]
        );
        eventId = evRes.rows[0].id as string;

        await setup.query(`SELECT public.sync_event_seats($1)`, [eventId]);

        const esRes = await setup.query(
          `SELECT id FROM public.event_seats WHERE event_id = $1 LIMIT 1`,
          [eventId]
        );
        eventSeatId = esRes.rows[0].id as string;
        await setup.query("COMMIT");

        // Duas conexoes independentes disparam a RPC ao mesmo tempo
        const c1 = new Client({ connectionString: DATABASE_URL });
        const c2 = new Client({ connectionString: DATABASE_URL });
        await Promise.all([c1.connect(), c2.connect()]);

        try {
          const [r1, r2] = await Promise.allSettled([
            c1.query(
              `SELECT public.create_box_office_sale($1, ARRAY[$2]::uuid[], 'box_office', 'pix', 'Comprador A', '21999990001', NULL, 0, NULL, NULL, NULL, $3)`,
              [eventId, eventSeatId, authUserId]
            ),
            c2.query(
              `SELECT public.create_box_office_sale($1, ARRAY[$2]::uuid[], 'box_office', 'cash', 'Comprador B', '21999990002', NULL, 0, NULL, NULL, NULL, $3)`,
              [eventId, eventSeatId, authUserId]
            ),
          ]);

          const ok = [r1, r2].filter((r) => r.status === "fulfilled");
          const fail = [r1, r2].filter((r) => r.status === "rejected");
          expect(ok).toHaveLength(1);
          expect(fail).toHaveLength(1);
        } finally {
          await Promise.all([c1.end(), c2.end()]);
        }
      } finally {
        await setup.query(`DELETE FROM public.schools WHERE id = $1`, [schoolId]).catch(() => {});
        await setup.end();
      }
    });
  }
);
