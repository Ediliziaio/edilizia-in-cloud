// Le fasi della commessa in una colonna a sinistra della tabella (25/12/2026): con un computo da cento fasi
// si sceglie una fase e a destra restano solo le sue voci. La colonna scorre da sé e la fase scelta si vede sempre.
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface FaseInColonna {
  id: string;
  nome: string;
  percentuale: number;
  inRitardo: boolean;
  /** Quante voci rispondono alla ricerca o al filtro in corso; senza filtri non c'è. */
  trovate?: number;
}

/** Sotto questo numero le fasi si vedono tutte: il campo di ricerca sarebbe solo un comando in più. */
const FASI_CON_RICERCA = 8;

export function ColonnaFasi({ fasi, scelta, onScegli }: { fasi: ReadonlyArray<FaseInColonna>; scelta: string | null; onScegli: (id: string | null) => void }) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const elenco = useRef<HTMLElement>(null);
  const cercata = cerca.trim().toLocaleLowerCase("it");
  // Con una ricerca o un filtro sulle voci restano le fasi che ne hanno, più quella aperta.
  const visibili = fasi.filter((f) => (f.trovate !== 0 || f.id === scelta) && (!cercata || f.nome.toLocaleLowerCase("it").includes(cercata)));
  const inTutte = fasi.some((f) => f.trovate !== undefined) ? fasi.reduce((n, f) => n + (f.trovate ?? 0), 0) : fasi.length;

  // Si sposta solo la colonna: `scrollIntoView` muoverebbe anche la pagina.
  useEffect(() => {
    const nav = elenco.current;
    const voce = nav?.querySelector<HTMLElement>("[aria-current]");
    if (!nav || !voce) return;
    const n = nav.getBoundingClientRect(), v = voce.getBoundingClientRect();
    if (v.top < n.top || v.bottom > n.bottom) nav.scrollTop += v.top - n.top - n.height / 3;
  }, [scelta]);

  const riga = (attiva: boolean) => cn("flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    attiva ? "bg-orange-50 font-semibold text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" : "hover:bg-muted");

  return (
    <aside aria-label={t("Fasi della commessa")} className="flex min-w-0 flex-col gap-1.5 self-start rounded-xl border bg-card p-2">
      {fasi.length > FASI_CON_RICERCA && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label={t("Cerca una fase")} placeholder={t("Cerca una fase")} className="h-8 pl-8 text-xs"
            onKeyDown={(e) => {
              if (e.key === "Escape") setCerca("");
              else if (e.key === "Enter" && cercata && visibili[0]) onScegli(visibili[0].id);
            }} />
        </div>
      )}
      <button type="button" aria-pressed={!scelta} onClick={() => onScegli(null)} className={riga(!scelta)}>
        <span className="min-w-0 flex-1 truncate">{t("Tutte le fasi")}</span>
        <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{inTutte}</span>
      </button>
      <nav ref={elenco} aria-label={t("Tutte le fasi")} className="max-h-[70vh] space-y-0.5 overflow-y-auto overscroll-contain">
        {visibili.map((f) => {
          const finita = f.percentuale >= 100;
          return (
            <button key={f.id} type="button" aria-current={scelta === f.id ? "true" : undefined} onClick={() => onScegli(f.id)} title={f.inRitardo ? `${f.nome} · ${t("in ritardo")}` : f.nome}
              className={riga(scelta === f.id)}>
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", finita ? "bg-emerald-600" : f.inRitardo ? "bg-orange-600" : f.percentuale > 0 ? "bg-primary" : "bg-muted-foreground/30")} />
              <span className="min-w-0 flex-1 truncate">{f.nome}</span>
              {f.inRitardo && <span className="sr-only">{t("in ritardo")}</span>}
              <span className={cn("shrink-0 text-xs font-normal tabular-nums", finita ? "text-emerald-700 dark:text-emerald-400" : f.inRitardo ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>
                {f.trovate ?? `${f.percentuale}%`}
              </span>
            </button>
          );
        })}
        {visibili.length === 0 && cercata && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{t("Nessuna fase con questo nome.")}</p>}
      </nav>
    </aside>
  );
}
