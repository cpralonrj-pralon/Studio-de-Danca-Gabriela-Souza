"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check } from "lucide-react";
import { toast } from "sonner";
import { markPortalNotificationReadAction } from "@/actions/portal.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import {
  NOTIFICATION_TRIGGER_LABELS,
  type SchoolNotification,
} from "@/types/communications";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function PortalNotificationsClient({
  notifications,
}: {
  notifications: SchoolNotification[];
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleMarkRead(id: string) {
    setBusyId(id);
    const res = await markPortalNotificationReadAction(id);
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    router.refresh();
  }

  if (notifications.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          <Bell className="mx-auto mb-2 h-6 w-6 opacity-50" />
          Nenhum comunicado ou aviso disponível no momento.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {notifications.map((n) => {
        const isPersonalUnread = n.guardian_id !== null && !n.read_at;
        const isBoardNotice = Boolean(n.dedup_key?.startsWith("board:"));
        return (
          <Card
            key={n.id}
            className={
              isPersonalUnread
                ? "border-l-4 border-l-[#1d4ed8] border-blue-200 bg-blue-50/20"
                : isBoardNotice
                  ? "border-blue-100"
                  : undefined
            }
          >
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base text-[#0b2454]">{n.title}</CardTitle>
                  <CardDescription className="mt-1">
                    {formatDateTimeBR(n.created_at)} ·{" "}
                    {isBoardNotice
                      ? "Quadro de Avisos da Turma"
                      : NOTIFICATION_TRIGGER_LABELS[n.trigger_kind]}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={n.guardian_id === null ? "secondary" : "outline"}
                    className={
                      isBoardNotice
                        ? "border-blue-200 bg-blue-50 text-[#1d4ed8]"
                        : undefined
                    }
                  >
                    {n.guardian_id === null
                      ? "Comunicado Geral"
                      : isBoardNotice
                        ? "Quadro de Avisos"
                        : "Aviso Pessoal"}
                  </Badge>
                  {isPersonalUnread && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === n.id}
                      onClick={() => handleMarkRead(n.id)}
                      className="border-blue-200 text-[#0b2454] hover:bg-blue-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Marcar lido
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="text-sm text-slate-700 whitespace-pre-line">
              {n.body}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
