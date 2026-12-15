import { Client } from "pg";
import { describe, expect, it } from "vitest";

const DATABASE_URL = process.env.DATABASE_URL;
const RUN_STRESS = process.env.RUN_DB_CONCURRENCY_TESTS === "1";

/**
 * Teste de Carga & Concorrência REAL contra PostgreSQL (100+ usuários paralelos).
 * Executa quando DATABASE_URL estiver definida e RUN_DB_CONCURRENCY_TESTS=1,
 * chamando a RPC real `public.reserve_seats` (migration 0016) com locks `FOR UPDATE OF es`.
 */
describe.skipIf(!DATABASE_URL || !RUN_STRESS)(
  "Integração PostgreSQL — Concorrência Real 100+ Usuários Paralelos (reserve_seats)",
  () => {
    it("garante exatamente 1 vencedor entre 100 requisições paralelas para o mesmo assento", async () => {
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
          [authUserId, `stress-${schoolId}@balletticket.local`]
        );
        await setup.query(
          `INSERT INTO public.schools (id, name, system_name) VALUES ($1, 'Escola Stress 100', 'BalletTicket')`,
          [schoolId]
        );
        await setup.query(
          `INSERT INTO public.users (id, school_id, full_name, email, role, is_active) VALUES ($1, $2, 'Admin Stress', $3, 'admin', TRUE)`,
          [authUserId, schoolId, `stress-${schoolId}@balletticket.local`]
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
        await setup.query(
          `INSERT INTO public.seats (seating_row_id, sector_id, seat_number, side, sort_order) VALUES ($1, $2, '12', 'left', 1)`,
          [rowRes.rows[0].id, sectorId]
        );

        const evRes = await setup.query(
          `INSERT INTO public.events (school_id, venue_id, name, school_display_name, event_date, event_time, venue_name_snapshot, status)
           VALUES ($1, $2, 'Stress Test 100', 'Escola Stress 100', '2026-12-20', '19:00', 'Teatro Bangu Shopping', 'open')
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

        // Pool de 20 conexões executando 100 chamadas paralelas à RPC real reserve_seats
        const clients = await Promise.all(
          Array.from({ length: 20 }, async () => {
            const c = new Client({ connectionString: DATABASE_URL });
            await c.connect();
            return c;
          })
        );

        try {
          const attempts = await Promise.allSettled(
            Array.from({ length: 100 }, (_, idx) => {
              const client = clients[idx % clients.length];
              return client.query(
                `SELECT public.reserve_seats($1, ARRAY[$2]::uuid[], $3, $4, NULL, 20)`,
                [eventId, eventSeatId, null, `stress-session-hash-${idx + 1}`]
              );
            })
          );

          const fulfilled = attempts.filter((a) => a.status === "fulfilled");
          const rejected = attempts.filter((a) => a.status === "rejected");

          expect(fulfilled).toHaveLength(1);
          expect(rejected).toHaveLength(99);
        } finally {
          await Promise.all(clients.map((c) => c.end()));
        }
      } finally {
        await setup.query(`DELETE FROM public.schools WHERE id = $1`, [schoolId]).catch(() => {});
        await setup.end();
      }
    });
  }
);
