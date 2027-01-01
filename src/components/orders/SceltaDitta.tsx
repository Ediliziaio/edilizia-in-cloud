/**
 * La tendina delle ditte con ricerca: prima quelle già sulla commessa e le ultime usate, poi le altre.
 * Con mille ditte se ne disegnano cinquanta: si arriva alle altre scrivendo. L'elenco si apre sotto il
 * campo, dentro la finestra: nessun secondo pop-up.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface DittaScelta { id: string; nome: string; documenti: { testo: string; tono: "ok" | "attenzione" } }
const MOSTRATE = 50;
const piano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it");

export function SceltaDitta({ etichetta, ditte, recenti, valore, onScegli, disabilitata, errore, descrittoDa, className }: {
  etichetta: string; ditte: readonly DittaScelta[]; recenti: readonly string[]; valore: string;
  onScegli: (id: string) => void; disabilitata?: boolean; errore?: boolean; descrittoDa?: string; className?: string;
}) {
  const t = useT();
  const id = useId();
  const [aperta, setAperta] = useState(false);
  const [testo, setTesto] = useState("");
  const [attiva, setAttiva] = useState(0);
  const contenitore = useRef<HTMLDivElement>(null);
  const pulsante = useRef<HTMLButtonElement>(null);
  const scelta = ditte.find((d) => d.id === valore);
  const trovate = useMemo(() => {
    const q = piano(testo.trim());
    const filtrate = q ? ditte.filter((d) => piano(d.nome).includes(q)) : [...ditte];
    const posto = new Map(recenti.map((r, i) => [r, i]));
    return filtrate.sort((a, b) => (posto.get(a.id) ?? 999) - (posto.get(b.id) ?? 999));
  }, [ditte, recenti, testo]);
  const visibili = trovate.slice(0, MOSTRATE);

  useEffect(() => {
    if (!aperta) return;
    const fuori = (e: PointerEvent) => { if (!contenitore.current?.contains(e.target as Node)) setAperta(false); };
    document.addEventListener("pointerdown", fuori);
    return () => document.removeEventListener("pointerdown", fuori);
  }, [aperta]);
  useEffect(() => { if (aperta) document.getElementById(`${id}-${attiva}`)?.scrollIntoView?.({ block: "nearest" }); }, [aperta, attiva, id]);

  const chiudi = () => { setAperta(false); setTesto(""); pulsante.current?.focus(); };
  const scegli = (d: DittaScelta | undefined) => { if (d) { onScegli(d.id); chiudi(); } };

  return (
    <div ref={contenitore} className={cn("relative min-w-0", className)}>
      <button ref={pulsante} type="button" disabled={disabilitata} aria-haspopup="listbox" aria-expanded={aperta}
        aria-label={`${etichetta}: ${scelta?.nome ?? t("da scegliere")}`} aria-invalid={errore || undefined} aria-describedby={descrittoDa}
        onClick={() => { setAttiva(0); setAperta((v) => !v); }}
        onKeyDown={(e) => { if (!aperta && e.key === "ArrowDown") { e.preventDefault(); setAttiva(0); setAperta(true); } }}
        className={cn("flex min-h-10 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-background px-3 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
          errore && "border-destructive")}>
        <span className="min-w-0 break-words">{scelta
          ? <>{scelta.nome}<span className={cn("block text-xs", scelta.documenti.tono === "ok" ? "text-muted-foreground" : "text-amber-800 dark:text-amber-300")}>{scelta.documenti.testo}</span></>
          : <span className="text-muted-foreground">{t("Scegli la ditta")}</span>}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {aperta && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 min-w-[min(18rem,80vw)] rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
          onBlur={(e) => { if (e.relatedTarget && !contenitore.current?.contains(e.relatedTarget as Node)) setAperta(false); }}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-3 size-4 text-muted-foreground" aria-hidden="true" />
            <input autoFocus role="combobox" aria-expanded="true" aria-controls={`${id}-elenco`} aria-autocomplete="list" aria-label={t("Cerca ditta")}
              aria-activedescendant={visibili[attiva] ? `${id}-${attiva}` : undefined} placeholder={t("Cerca ditta")} value={testo}
              onChange={(e) => { setTesto(e.target.value); setAttiva(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault(); setAttiva((a) => Math.max(0, Math.min(visibili.length - 1, a + (e.key === "ArrowDown" ? 1 : -1))));
                } else if (e.key === "Enter") { e.preventDefault(); scegli(visibili[attiva]); }
                // Esc chiude la tendina, non la finestra con le righe già scritte.
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); chiudi(); }
              }}
              className="h-10 w-full rounded-md bg-muted/50 pl-8 pr-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
          </div>
          <ul id={`${id}-elenco`} role="listbox" aria-label={etichetta} onMouseDown={(e) => e.preventDefault() /* il fuoco resta sulla ricerca: se passa alla finestra, l’elenco si chiude prima del clic */} className="mt-1 max-h-60 overflow-y-auto overscroll-contain">
            {visibili.map((d, i) => (
              <li key={d.id} id={`${id}-${i}`} role="option" aria-selected={d.id === valore} onPointerMove={() => setAttiva(i)} onClick={() => scegli(d)}
                className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm", i === attiva && "bg-accent")}>
                <Check className={cn("size-4 shrink-0", d.id !== valore && "invisible")} aria-hidden="true" />
                <span className="min-w-0 break-words">{d.nome}{recenti.includes(d.id) && <span className="text-xs text-muted-foreground"> · {t("usata di recente")}</span>}
                  <span className={cn("block text-xs", d.documenti.tono === "ok" ? "text-muted-foreground" : "text-amber-800 dark:text-amber-300")}>{d.documenti.testo}</span></span>
              </li>
            ))}
          </ul>
          <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
            {!trovate.length ? t("Nessuna ditta con questo nome.") : trovate.length > MOSTRATE ? t("Prime {n} di {totale}: scrivi il nome per trovare le altre.", { n: MOSTRATE, totale: trovate.length }) : t("{n} ditte", { n: trovate.length })}
          </p>
        </div>
      )}
    </div>
  );
}
