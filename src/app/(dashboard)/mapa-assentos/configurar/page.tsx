import { redirect } from "next/navigation";

export default async function LegacyRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") qs.set(k, v);
  }
  const query = qs.toString();
  redirect("/admin/mapa-assentos/configurar" + (query ? `?${query}` : ""));
}
