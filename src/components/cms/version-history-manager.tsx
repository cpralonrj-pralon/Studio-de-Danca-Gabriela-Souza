"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, History, Loader2, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { restoreGlobalCmsVersionAction } from "@/actions/cms-governance.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import type { WebsiteContentVersion } from "@/types/cms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const ENTITY_LABELS: Record<string, string> = {
  home_section: "Página Principal",
  page: "Página Institucional",
  post: "Artigo do Blog",
  navigation: "Menu / Navegação",
  seo: "SEO Global",
  course_showcase: "Vitrine de Cursos",
};

const RESTORABLE_TYPES = new Set(["home_section", "page", "post", "seo"]);

export function VersionHistoryManager({
  versions,
  canRestore,
}: {
  versions: WebsiteContentVersion[];
  canRestore: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("all");
  const [inspectTarget, setInspectTarget] = useState<WebsiteContentVersion | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<WebsiteContentVersion | null>(null);
  const [isPending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return versions.filter((v) => {
      if (entityFilter !== "all" && v.entity_type !== entityFilter) return false;
      if (
        q &&
        !v.entity_title.toLowerCase().includes(q) &&
        !(v.actor_name ?? "").toLowerCase().includes(q) &&
        !(v.summary ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [versions, search, entityFilter]);

  function handleConfirmRestore() {
    if (!restoreTarget) return;
    startTransition(async () => {
      const res = await restoreGlobalCmsVersionAction(restoreTarget.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRestoreTarget(null);
      toast.success(
        `Versão v${restoreTarget.version_number} de "${res.data.restoredTitle}" restaurada (novo registro criado sem apagar histórico)!`
      );
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por título, autor ou resumo..."
              className="pl-9"
            />
          </div>

          <Select value={entityFilter} onValueChange={setEntityFilter}>
            <SelectTrigger className="w-[210px]">
              <SelectValue placeholder="Filtrar por módulo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os módulos ({versions.length})</SelectItem>
              {Object.entries(ENTITY_LABELS).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
              <History className="h-8 w-8 opacity-40" />
              <p>Nenhuma versão encontrada para este filtro.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data / Horário</TableHead>
                  <TableHead>Módulo / Conteúdo</TableHead>
                  <TableHead>Versão / Alteração</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((v) => {
                  const restorable =
                    canRestore &&
                    RESTORABLE_TYPES.has(v.entity_type) &&
                    v.change_type !== "deleted";
                  return (
                    <TableRow key={v.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTimeBR(v.created_at)}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline" className="mb-1 text-[10px]">
                          {ENTITY_LABELS[v.entity_type] ?? v.entity_type}
                        </Badge>
                        <p className="font-semibold text-[#0b2454]">{v.entity_title}</p>
                        {v.summary && (
                          <p className="text-[11px] text-muted-foreground">{v.summary}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        <span className="font-mono font-semibold">v{v.version_number}</span>
                        <p className="text-[11px] text-muted-foreground">{v.change_type}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        {v.previous_status ? `${v.previous_status} → ` : ""}
                        <strong>{v.new_status ?? "—"}</strong>
                      </TableCell>
                      <TableCell className="text-xs">{v.actor_name ?? "Sistema"}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setInspectTarget(v)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Comparar
                          </Button>
                          {restorable && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setRestoreTarget(v)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restaurar
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Modal Comparar Snapshot Anterior vs Novo */}
      <Dialog open={Boolean(inspectTarget)} onOpenChange={(o) => !o && setInspectTarget(null)}>
        <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Snapshot v{inspectTarget?.version_number} — {inspectTarget?.entity_title}
            </DialogTitle>
            <DialogDescription>
              Alteração registrada por {inspectTarget?.actor_name} em{" "}
              {inspectTarget ? formatDateTimeBR(inspectTarget.created_at) : ""}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">Conteúdo Anterior</p>
              <pre className="max-h-[380px] overflow-auto rounded-lg border bg-slate-50 p-3 font-mono text-[11px] text-slate-700">
                {inspectTarget?.previous_data
                  ? JSON.stringify(inspectTarget.previous_data, null, 2)
                  : "(criação inicial — sem versão anterior)"}
              </pre>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-blue-800">Conteúdo desta Versão</p>
              <pre className="max-h-[380px] overflow-auto rounded-lg border border-blue-100 bg-blue-50/30 p-3 font-mono text-[11px] text-slate-800">
                {JSON.stringify(inspectTarget?.new_data ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmar Restauração */}
      <Dialog open={Boolean(restoreTarget)} onOpenChange={(o) => !o && setRestoreTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restaurar versão v{restoreTarget?.version_number}?</DialogTitle>
            <DialogDescription>
              O conteúdo de <strong>{restoreTarget?.entity_title}</strong> voltará ao estado desta
              versão imediatamente. Um novo registro será gravado no histórico sem apagar nenhuma
              versão anterior.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRestoreTarget(null)}>
              Cancelar
            </Button>
            <Button type="button" disabled={isPending} onClick={handleConfirmRestore}>
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              Confirmar restauração
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
