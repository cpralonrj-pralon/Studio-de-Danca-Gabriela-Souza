import { Suspense } from "react";
import { isSupabaseEnvConfigured } from "@/lib/supabase/server";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  const configured = isSupabaseEnvConfigured();
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <LoginForm supabaseConfigured={configured} />
    </Suspense>
  );
}
