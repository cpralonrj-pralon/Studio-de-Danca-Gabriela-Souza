import { describe, expect, it } from "vitest";
import { Client } from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
const runIntegration = Boolean(DATABASE_URL);

/**
 * Teste de integração real contra PostgreSQL / Supabase (migrations 0001..0012).
 * Executado automaticamente quando DATABASE_URL está definida no ambiente de CI/homologação.
 */
describe.skipIf(!runIntegration)("Integração PostgreSQL V2.0 — Schema, Idempotência e RLS", () => {
  it("confirma existência das tabelas críticas V2.0, índices de idempotência e RLS habilitado", async () => {
    const client = new Client({ connectionString: DATABASE_URL });
    await client.connect();

    try {
      const expectedTables = [
        "schools",
        "school_settings",
        "students",
        "guardians",
        "student_guardians",
        "teachers",
        "modalities",
        "classes",
        "class_schedules",
        "enrollments",
        "attendance_records",
        "student_documents",
        "charge_types",
        "charges",
        "billing_payments",
        "payment_allocations",
        "billing_refunds",
        "billing_receipts",
        "payment_provider_configs",
        "payment_transactions",
        "payment_webhook_events",
        "notification_templates",
        "communication_preferences",
        "notifications",
        "notification_logs",
        "website_pages",
        "website_posts",
        "website_galleries",
        "website_media",
        "leads",
        "lead_history",
      ];

      const res = await client.query<{ tablename: string; rowsecurity: boolean }>(
        `SELECT tablename, rowsecurity
         FROM pg_tables
         WHERE schemaname = 'public'
           AND tablename = ANY($1::text[])`,
        [expectedTables]
      );

      const foundMap = new Map(res.rows.map((r) => [r.tablename, r.rowsecurity]));
      for (const tbl of expectedTables) {
        expect(foundMap.has(tbl), `Tabela public.${tbl} deve existir`).toBe(true);
        expect(foundMap.get(tbl), `RLS deve estar habilitado em public.${tbl}`).toBe(true);
      }

      // Verifica índices únicos críticos de idempotência
      const idxRes = await client.query<{ indexname: string }>(
        `SELECT indexname
         FROM pg_indexes
         WHERE schemaname = 'public'
           AND indexname IN (
             'uq_charges_idempotent_monthly',
             'uq_payment_transactions_provider_external',
             'uq_notifications_school_dedup'
           )`
      );
      expect(idxRes.rows.map((r) => r.indexname).sort()).toEqual([
        "uq_charges_idempotent_monthly",
        "uq_notifications_school_dedup",
        "uq_payment_transactions_provider_external",
      ]);
    } finally {
      await client.end();
    }
  });
});
