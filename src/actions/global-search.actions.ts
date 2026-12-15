"use server";

import { requireAuthenticatedContext } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface GlobalSearchItem {
  id: string;
  category: "student" | "guardian" | "event" | "sale" | "customer";
  title: string;
  subtitle: string;
  href: string;
}

/**
 * Pesquisa global real no banco de dados respeitando school_id, RLS e permissões do perfil.
 */
export async function globalSearchAction(rawQuery: string): Promise<GlobalSearchItem[]> {
  const query = rawQuery.trim();
  if (query.length < 2) return [];

  const ctx = await requireAuthenticatedContext();
  const supabase = await createServerSupabaseClient();
  const pattern = `%${query.replace(/[%_,]/g, "")}%`;
  const results: GlobalSearchItem[] = [];

  const tasks: Array<Promise<void>> = [];

  if (hasPermission(ctx.user.role, "students:view")) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("students")
          .select("id, full_name, cpf, status")
          .eq("school_id", ctx.school.id)
          .or(`full_name.ilike.${pattern},cpf.ilike.${pattern}`)
          .order("full_name", { ascending: true })
          .limit(5);

        for (const st of data ?? []) {
          results.push({
            id: `student-${st.id}`,
            category: "student",
            title: st.full_name,
            subtitle: `Aluno · ${st.status}`,
            href: `/admin/alunos/${st.id}`,
          });
        }
      })()
    );
  }

  if (hasPermission(ctx.user.role, "guardians:view")) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("guardians")
          .select("id, full_name, phone, whatsapp")
          .eq("school_id", ctx.school.id)
          .or(`full_name.ilike.${pattern},cpf.ilike.${pattern}`)
          .order("full_name", { ascending: true })
          .limit(5);

        for (const g of data ?? []) {
          results.push({
            id: `guardian-${g.id}`,
            category: "guardian",
            title: g.full_name,
            subtitle: `Responsável · ${g.whatsapp || g.phone || "Sem telefone"}`,
            href: `/admin/responsaveis`,
          });
        }
      })()
    );
  }

  if (hasPermission(ctx.user.role, "events:view")) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("events")
          .select("id, name, event_date, venue_name_snapshot")
          .eq("school_id", ctx.school.id)
          .ilike("name", pattern)
          .order("event_date", { ascending: false })
          .limit(5);

        for (const ev of data ?? []) {
          results.push({
            id: `event-${ev.id}`,
            category: "event",
            title: ev.name,
            subtitle: `${ev.venue_name_snapshot} · ${ev.event_date}`,
            href: `/admin/espetaculos/${ev.id}`,
          });
        }
      })()
    );
  }

  if (hasPermission(ctx.user.role, "sales:view")) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("sales")
          .select("id, order_number, status, total_cents")
          .eq("school_id", ctx.school.id)
          .ilike("order_number", pattern)
          .order("sold_at", { ascending: false })
          .limit(5);

        for (const s of data ?? []) {
          results.push({
            id: `sale-${s.id}`,
            category: "sale",
            title: `Pedido ${s.order_number}`,
            subtitle: s.status === "confirmed" ? "Confirmado" : "Cancelado",
            href: `/admin/vendas/${s.id}`,
          });
        }
      })()
    );
  }

  if (hasPermission(ctx.user.role, "customers:view")) {
    tasks.push(
      (async () => {
        const { data } = await supabase
          .from("customers")
          .select("id, full_name, phone, email")
          .eq("school_id", ctx.school.id)
          .or(`full_name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`)
          .order("full_name", { ascending: true })
          .limit(5);

        for (const c of data ?? []) {
          results.push({
            id: `customer-${c.id}`,
            category: "customer",
            title: c.full_name,
            subtitle: [c.phone, c.email].filter(Boolean).join(" · ") || "Comprador",
            href: `/admin/clientes/${c.id}`,
          });
        }
      })()
    );
  }

  await Promise.all(tasks);
  return results;
}
