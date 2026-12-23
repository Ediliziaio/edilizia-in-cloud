import { useEffect, useRef, useState } from "react";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { Plus, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { campoWorkDay } from "@/lib/campo/workDay";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { cn } from "@/lib/utils";
import { useRitornoFuoco } from "./useRitornoFuoco";

type Row = { id: string; title: string; due_date: string | null };

/** «⌘ K»: un campo solo per trovare un'attività o crearla. */
export function TaskCommands<T extends Row>({ rows, create, open, describe, soloTasti, className }: {
  rows: T[];
  create?: (text: string) => void;
  open: (row: T) => void;
  describe: (r: T) => string;
  /** Dentro il campo di ricerca la lente c'è già. */
  soloTasti?: boolean;
  className?: string;
}) {
  const t = useT();
  const [show, set] = useState(false);
  const ritorno = useRitornoFuoco(show);
  const [query, search] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const start = () => {
    search("");
    setActive(0);
    set(true);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k" || e.repeat || e.defaultPrevented
        || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      start();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  const cercato = query.trim().toLocaleLowerCase();
  const list = show
    ? rows.filter((r) => (r.title + " " + describe(r)).toLocaleLowerCase().includes(cercato)).slice(0, 20)
    : [];
  const parsed = quickIntent(query, campoWorkDay());
  // «Crea» è l'ultima voce: con Invio si apre prima quello che c'è già.
  const voci = list.length + (create ? 1 : 0);
  const scelta = Math.min(active, Math.max(0, voci - 1));
  const apri = (indice: number) => {
    if (indice < list.length) {
      set(false);
      open(list[indice]);
    } else if (create) {
      set(false);
      create(query);
    }
  };
  const vai = (indice: number) => {
    setActive(indice);
    listRef.current?.querySelector(`[data-voce="${indice}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const voce = (indice: number) => ({
    id: `comando-attivita-${indice}`,
    "data-voce": indice,
    role: "option",
    "aria-selected": scelta === indice,
    onPointerMove: () => { if (scelta !== indice) setActive(indice); },
    onClick: () => apri(indice),
  });
  return (
    <>
      <button type="button" aria-label={t("Cerca o crea un’attività")} aria-keyshortcuts="Control+K Meta+K" title={t("Cerca o crea un’attività")} onClick={start}
        className={cn("inline-flex min-h-9 items-center gap-2 rounded-lg border px-2 text-xs hover:bg-muted", className)}>
        {!soloTasti && <Search size={14} />}
        <kbd className="max-sm:hidden">⌘ K</kbd>
      </button>
      <Dialog open={show} onOpenChange={set}>
        <DialogContent {...ritorno} className="max-w-xl gap-3">
          <DialogTitle className="text-base">{t("Cerca o crea un’attività")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("Scrivi per cercare: Invio apre la prima, oppure crea quella che hai scritto.")}
          </DialogDescription>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input autoFocus role="combobox" aria-expanded={voci > 0} aria-controls="comandi-attivita" aria-label={t("Titolo, commessa o persona…")}
              aria-activedescendant={voci > 0 ? `comando-attivita-${scelta}` : undefined}
              maxLength={250} placeholder={t("Titolo, commessa o persona…")} autoComplete="off"
              className="h-10 w-full rounded-lg border bg-background ps-9 pe-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !voci) return;
                if (e.key === "ArrowDown") { e.preventDefault(); vai((scelta + 1) % voci); }
                else if (e.key === "ArrowUp") { e.preventDefault(); vai((scelta - 1 + voci) % voci); }
                else if (e.key === "Enter" && (list.length || query.trim())) { e.preventDefault(); apri(scelta); }
              }} />
          </div>
          <div ref={listRef} id="comandi-attivita" role="listbox" aria-label={t("Risultati")} className="-mx-1 max-h-[45vh] overflow-y-auto">
            {list.map((r, indice) => {
              const dettagli = [describe(r), r.due_date ? dataBreve(r.due_date) : t("Senza data")].filter(Boolean).join(" · ");
              return (
                <button type="button" key={r.id} {...voce(indice)}
                  className={cn("flex w-full items-baseline gap-3 rounded-md px-2 py-2 text-left text-sm", scelta === indice && "bg-muted")}>
                  <span dir="auto" className="min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{dettagli}</span>
                </button>
              );
            })}
            {!list.length && <p className="px-2 py-3 text-sm text-muted-foreground">{t("Nessuna attività trovata")}</p>}
            {create && (
              <button type="button" {...voce(list.length)}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium text-primary", scelta === list.length && "bg-muted")}>
                <Plus size={16} className="shrink-0" />
                <span className="min-w-0 truncate">{parsed.title ? t("Crea «{titolo}»", { titolo: parsed.title }) : t("Crea attività")}</span>
                {parsed.parsed && (
                  <span className="shrink-0 text-xs font-normal text-muted-foreground">
                    {[parsed.due && dataBreve(parsed.due), parsed.priority !== "normale" && t(parsed.priority[0].toUpperCase() + parsed.priority.slice(1))].filter(Boolean).join(" · ")}
                  </span>
                )}
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
