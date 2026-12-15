"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { loginAction } from "@/actions/auth.actions";
import { getDefaultHomeRoute } from "@/lib/auth/permissions";
import { sanitizeRedirectPath } from "@/lib/auth/safe-redirect";
import { loginSchema } from "@/lib/validations/schemas";
import type { UserRole } from "@/types/domain";
import { SchoolLogo } from "@/components/brand/school-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { z } from "zod";

type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm({ supabaseConfigured }: { supabaseConfigured: boolean }) {
  const searchParams = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  const urlError = searchParams.get("error");
  const urlErrorMessage =
    urlError === "conta_inativa"
      ? "Sua conta está inativa ou ainda não foi vinculada a uma escola. Contate a administração."
      : urlError === "link_invalido"
        ? "O link de autenticação expirou ou é inválido. Solicite um novo link."
        : null;

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const isBusy = form.formState.isSubmitting || redirecting;

  async function onSubmit(values: LoginValues) {
    if (redirecting) return;
    setServerError(null);

    try {
      const res = await loginAction(values);
      if (!res.success) {
        setServerError(res.error ?? "Erro ao entrar.");
        return;
      }

      setRedirecting(true);
      toast.success("Acesso autorizado! Carregando painel...");
      const defaultHome = getDefaultHomeRoute(res.data?.role as UserRole | undefined);
      const nextPath = sanitizeRedirectPath(searchParams.get("redirect"), defaultHome);
      // Navegação completa garante envio imediato dos novos cookies de sessão sem disputa com router.refresh()
      window.location.assign(nextPath);
    } catch {
      setRedirecting(false);
      setServerError("Não foi possível conectar ao servidor. Tente novamente em instantes.");
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2.5">
          <div className="flex justify-center">
            <SchoolLogo alt="Logo da Escola" size={72} priority className="shadow-md" />
          </div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
            BalletTicket
          </h1>
          <p className="text-sm text-muted-foreground">
            Gestão Escolar, Bilheteria Digital e Portal dos Responsáveis
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Entrar no sistema</CardTitle>
            <CardDescription>
              Use seu e-mail e senha cadastrados para acessar a operação.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!supabaseConfigured && (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Configuração do Supabase pendente
                </div>
                <p>
                  Copie <code>.env.example</code> para <code>.env.local</code>, informe as
                  credenciais do seu projeto Supabase e aplique as migrations em{" "}
                  <code>supabase/migrations/</code>.
                </p>
              </div>
            )}

            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="operador@escola.com.br"
                  {...form.register("email")}
                />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.email.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Senha</Label>
                  <Link
                    href="/esqueci-senha"
                    className="text-xs text-primary hover:underline"
                  >
                    Esqueci minha senha
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  {...form.register("password")}
                />
                {form.formState.errors.password && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.password.message}
                  </p>
                )}
              </div>

              {(serverError || urlErrorMessage) && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {serverError ?? urlErrorMessage}
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={isBusy || !supabaseConfigured}
              >
                {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {redirecting
                  ? "Abrindo painel..."
                  : form.formState.isSubmitting
                    ? "Validando acesso..."
                    : "Entrar"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
