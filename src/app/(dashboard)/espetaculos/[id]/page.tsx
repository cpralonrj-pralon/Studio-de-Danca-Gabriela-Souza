import { redirect } from "next/navigation";

export default async function LegacyDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/admin/espetaculos/${id}`);
}
