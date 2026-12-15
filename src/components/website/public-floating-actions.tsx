"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUp, CalendarDays } from "lucide-react";

export function PublicFloatingActions() {
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    function onScroll() {
      setShowTop(window.scrollY > 420);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2.5">
      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Voltar ao topo"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-blue-200 bg-white/95 text-blue-800 shadow-md backdrop-blur transition hover:-translate-y-0.5 hover:bg-blue-50 cursor-pointer"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      )}

      <Link
        href="/site/aula-experimental"
        className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0f2d6e] to-[#1d4ed8] px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-900/25 transition hover:scale-[1.02] hover:brightness-110"
      >
        <CalendarDays className="h-4 w-4" />
        Agendar experimental
      </Link>
    </div>
  );
}
