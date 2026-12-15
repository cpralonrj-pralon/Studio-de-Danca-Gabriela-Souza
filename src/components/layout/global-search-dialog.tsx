"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  GraduationCap,
  Loader2,
  ReceiptText,
  Search,
  User,
  UserCheck,
} from "lucide-react";
import { globalSearchAction, type GlobalSearchItem } from "@/actions/global-search.actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface QuickNavLink {
  label: string;
  href: string;
  group: string;
}

export function GlobalSearchDialog({
  navLinks,
  compact = false,
}: {
  navLinks: QuickNavLink[];
  compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<GlobalSearchItem[]>([]);

  // Atalho Ctrl+K / Cmd+K
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Debounce na busca real em PostgreSQL
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const items = await globalSearchAction(trimmed);
        if (!cancelled) setResults(items);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  function handleQueryChange(nextValue: string) {
    setQuery(nextValue);
    if (nextValue.trim().length < 2) {
      setResults([]);
      setLoading(false);
    }
  }

  const filteredNav = query.trim()
    ? navLinks.filter(
        (n) =>
          n.label.toLowerCase().includes(query.trim().toLowerCase()) ||
          n.group.toLowerCase().includes(query.trim().toLowerCase())
      )
    : navLinks;

  function navigateTo(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  return (
    <>
      {compact ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setOpen(true)}
          title="Pesquisa global (Ctrl+K)"
          aria-label="Pesquisa global"
        >
          <Search className="h-4 w-4" />
        </Button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 py-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Pesquisar...</span>
          </span>
          <kbd className="hidden sm:inline-flex rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            Ctrl K
          </kbd>
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Pesquisa Global</DialogTitle>
            <DialogDescription>
              Busque módulos, espetáculos, pedidos (ex.: BT-2026) ou compradores.
            </DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="Digite ao menos 2 caracteres para buscar no banco..."
              className="pl-9"
            />
          </div>

          <div className="max-h-80 overflow-y-auto space-y-4">
            {loading && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Buscando registros...
              </div>
            )}

            {!loading && results.length > 0 && (
              <div className="space-y-1">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Registros encontrados
                </p>
                {results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.href)}
                    className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary transition-colors cursor-pointer"
                  >
                    {item.category === "student" ? (
                      <GraduationCap className="h-4 w-4 shrink-0 text-primary" />
                    ) : item.category === "guardian" ? (
                      <UserCheck className="h-4 w-4 shrink-0 text-primary" />
                    ) : item.category === "event" ? (
                      <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
                    ) : item.category === "sale" ? (
                      <ReceiptText className="h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <User className="h-4 w-4 shrink-0 text-primary" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {filteredNav.length > 0 && (
              <div className="space-y-1">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Navegação rápida
                </p>
                {filteredNav.map((link) => (
                  <button
                    key={link.href}
                    type="button"
                    onClick={() => navigateTo(link.href)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary transition-colors cursor-pointer"
                  >
                    <span className="font-medium text-foreground">{link.label}</span>
                    <span className="text-xs text-muted-foreground">{link.group}</span>
                  </button>
                ))}
              </div>
            )}

            {!loading && query.trim().length >= 2 && results.length === 0 && filteredNav.length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhum resultado encontrado para &ldquo;{query.trim()}&rdquo;.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
