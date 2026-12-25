// I capitoli del preventivo in una colonna a sinistra delle voci (25/12/2026), come le fasi in Lavorazioni:
// con centinaia di voci si sceglie un capitolo e a destra restano solo le sue. La colonna scorre da sé.
import { Fragment, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface CapitoloInColonna {
  nome: string;
  voci: number;
  importo: number;
  /** Voci senza prezzo, quantità o descrizione. */
  daCompletare: number;
  /** Quante voci rispondono alla ricerca o al filtro in corso; senza filtri non c'è. */
  trovate?: number;
  /** I sottocapitoli (categorie), mostrati sotto il capitolo scelto. */
  sotto?: ReadonlyArray<{ nome: string; voci: number; importo: number }>;
}

/** Sotto questo numero i capitoli si vedono tutti: il campo di ricerca sarebbe solo un comando in più. */
const CAPITOLI_CON_RICERCA = 8;

export function ColonnaCapitoli({ capitoli, scelto, onScegli, sottoScelto = null, onScegliSotto }: {
  capitoli: ReadonlyArray<CapitoloInColonna>; scelto: string | null; onScegli: (nome: string | null) => void;
  sottoScelto?: string | null; onScegliSotto?: (nome: string | null) => void;
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const elenco = useRef<HTMLDivElement>(null);
  const cercato = cerca.trim().toLocaleLowerCase("it");
  const visibili = capitoli.map((c, n) => ({ ...c, numero: n + 1 }))
    .filter((c) => (c.trovate !== 0 || c.nome === scelto) && (!cercato || c.nome.toLocaleLowerCase("it").includes(cercato)));
  const inTutti = capitoli.reduce((n, c) => n + (c.trovate ?? c.voci), 0);

  // Si sposta solo la colonna: `scrollIntoView` muoverebbe anche la pagina.
  useEffect(() => {
    const lista = elenco.current;
    const voce = lista?.querySelector<HTMLElement>("[aria-current]");
    if (!lista || !voce) return;
    const n = lista.getBoundingClientRect(), v = voce.getBoundingClientRect();
    if (v.top < n.top || v.bottom > n.bottom) lista.scrollTop += v.top - n.top - n.height / 3;
  }, [scelto]);

  const riga = (attiva: boolean) => cn("flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    attiva ? "bg-orange-50 font-semibold text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" : "hover:bg-muted");

  return (
    <nav aria-label={t("Indice dei capitoli")} className="hidden min-w-0 flex-col gap-1.5 self-start rounded-xl border bg-card p-2 xl:sticky xl:top-24 xl:flex">
      {capitoli.length > CAPITOLI_CON_RICERCA && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label={t("Cerca un capitolo")} placeholder={t("Cerca un capitolo")} className="h-8 pl-8 text-xs"
            onKeyDown={(e) => {
              if (e.key === "Escape") setCerca("");
              else if (e.key === "Enter" && cercato && visibili[0]) { e.preventDefault(); onScegli(visibili[0].nome); }
            }} />
        </div>
      )}
      <button type="button" aria-current={!scelto ? "page" : undefined} onClick={() => onScegli(null)} className={riga(!scelto)}>
        <span className="min-w-0 flex-1 truncate">{t("Tutti i capitoli")}</span>
        <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{inTutti}</span>
      </button>
      <div ref={elenco} className="max-h-[calc(100dvh-20rem)] min-h-40 space-y-0.5 overflow-y-auto overscroll-contain">
        {visibili.map((c) => <Fragment key={c.nome}>
          <button type="button" aria-current={scelto === c.nome && !sottoScelto ? "page" : undefined} onClick={() => onScegli(c.nome)} title={c.nome} className={riga(scelto === c.nome && !sottoScelto)}>
            <span aria-hidden="true" className="w-5 shrink-0 text-right text-xs font-normal leading-5 tabular-nums text-muted-foreground">{c.numero}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate leading-5">{c.nome}</span>
              <span className="flex flex-wrap justify-between gap-x-2 text-xs font-normal tabular-nums text-muted-foreground">
                <span className="whitespace-nowrap">{formatEuro(c.importo)} €</span>
                {c.daCompletare > 0 && <span className="whitespace-nowrap text-orange-800 dark:text-orange-300">{t("{n} da completare", { n: c.daCompletare })}</span>}
              </span>
            </span>
            <span className="shrink-0 text-xs font-normal leading-5 tabular-nums text-muted-foreground">{c.trovate ?? c.voci}</span>
          </button>
          {scelto === c.nome && !!onScegliSotto && c.sotto?.map((s) => (
            <button key={s.nome} type="button" aria-current={sottoScelto === s.nome ? "page" : undefined} onClick={() => onScegliSotto(sottoScelto === s.nome ? null : s.nome)} title={s.nome} className={cn(riga(sottoScelto === s.nome), "py-1 pl-9 text-xs")}>
              <span className="min-w-0 flex-1">
                <span className="block truncate leading-5">{s.nome}</span>
                <span className="block font-normal tabular-nums text-muted-foreground">{formatEuro(s.importo)} €</span>
              </span>
              <span className="shrink-0 font-normal leading-5 tabular-nums text-muted-foreground">{s.voci}</span>
            </button>
          ))}
        </Fragment>)}
        {visibili.length === 0 && cercato && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{t("Nessun capitolo con questo nome.")}</p>}
      </div>
    </nav>
  );
}
