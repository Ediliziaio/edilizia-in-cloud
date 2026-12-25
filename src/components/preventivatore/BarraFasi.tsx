/**
 * La barra delle fasi del preventivatore: fissa in alto, con il totale sempre in
 * vista. È la barra del Fotovoltaico (`lib/fotovoltaico/wizardUI.tsx`) resa
 * uguale per ogni modulo, con in più il totale a destra e il puntino rosso
 * quando in una fase manca qualcosa.
 *
 * - Indietro è sempre libero; avanti solo dove lo decide chi la usa (`bloccati`).
 * - Da telefono le fasi diventano pillole col nome corto, quella attiva si porta
 *   al centro.
 * - La posizione sticky la decide la pagina (`className`): dipende dal padding del
 *   contenitore che scorre (vedi `CompanyLayout`).
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Check } from "lucide-react";
import { SelettoreFase } from "./SelettoreFase";
import { cn } from "@/lib/utils";
import { minutiRimasti } from "@/lib/preventivatore/fasi";
import { TotaleBarra, type TotaleInTesta } from "./TotaleBarra";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface PassoPreventivatore {
  key: string;
  /** Il nome per esteso: «Composizione offerta». */
  label: string;
  /** Telefono: il nome corto della pillola: «Offerta». */
  breve?: string;
}

export interface BarraFasiProps {
  passi: PassoPreventivatore[];
  corrente: string;
  /** Fasi con la spunta verde. */
  completati?: ReadonlySet<string>;
  /** Fasi in cui manca qualcosa: puntino rosso. */
  conAvviso?: ReadonlySet<string>;
  /** Cosa manca, fase per fase: si legge nel menu dei passi e fermandosi sulla fase. */
  motivi?: ReadonlyMap<string, string>;
  /** Fasi che non si aprono ancora (non cliccabili). */
  bloccati?: ReadonlySet<string>;
  onSelect: (key: string) => void;
  /** Il totale sempre in vista; `null` quando non c'è ancora niente da sommare. */
  totale?: TotaleInTesta | null;
  /** In coda alla barra (computer): per esempio il pulsante «Anteprima». */
  destra?: ReactNode;
  /** Sticky e offset: la decide la pagina. */
  className?: string;
  ariaLabel?: string;
  /** Una sola riga, senza ripetere il passo e l'avanzamento sotto le fasi. */
  compatta?: boolean;
}

export function BarraFasi({
  passi, corrente, completati, conAvviso, motivi, bloccati, onSelect, totale, destra, className, ariaLabel, compatta = true,
}: BarraFasiProps) {
  const t = useT();
  const indice = Math.max(0, passi.findIndex((p) => p.key === corrente));
  const pct = Math.round(((indice + 1) / Math.max(1, passi.length)) * 100);
  const minuti = minutiRimasti(passi.length, indice);
  const rigaRef = useRef<HTMLElement | null>(null);

  // Telefono: le pillole scorrono; quella della fase attiva si porta al centro.
  useEffect(() => {
    const riga = rigaRef.current;
    const attiva = riga?.querySelector<HTMLElement>(`[data-fase="${corrente}"]`);
    if (!riga || !attiva || riga.scrollWidth <= riga.clientWidth) return;
    riga.scrollTo({ left: attiva.offsetLeft - (riga.clientWidth - attiva.clientWidth) / 2, behavior: "smooth" });
  }, [corrente]);

  return (
    <div className={cn("border-b border-slate-200 bg-white shadow-[0_1px_0_rgba(15,23,42,0.05)]", className)}>
      <div className={cn("flex items-stretch px-4 sm:px-6 max-md:px-2 lg:max-xl:px-3", compatta && "px-1 sm:px-1 lg:max-xl:px-1")}>
        <nav
          ref={rigaRef}
          aria-label={ariaLabel ?? t("Fasi del preventivo")}
          className={cn("fv-tab-scroll flex min-h-0 min-w-0 flex-1 gap-0 overflow-x-auto max-xl:gap-1 max-xl:py-1 max-xl:[scrollbar-width:none] max-xl:[&::-webkit-scrollbar]:hidden", passi.length > 1 && "max-lg:hidden")}
        >
          {passi.map((p, i) => {
            const attivo = p.key === corrente;
            const fatto = completati?.has(p.key) ?? false;
            const avviso = !attivo && (conAvviso?.has(p.key) ?? false);
            const cliccabile = !(bloccati?.has(p.key) ?? false);
            return (
              <button
                key={p.key}
                type="button"
                data-fase={p.key}
                aria-label={p.label}
                title={avviso && motivi?.has(p.key) ? `${p.label} · ${motivi.get(p.key)}` : p.label}
                data-state={attivo ? "active" : fatto ? "completed" : "pending"}
                onClick={() => cliccabile && onSelect(p.key)}
                disabled={!cliccabile}
                aria-current={attivo ? "step" : undefined}
                className={cn(
                  "relative flex shrink-0 items-center gap-2 whitespace-nowrap border-b-[3px] border-transparent px-2.5 py-2.5 text-sm font-medium transition-colors hover:bg-slate-50 lg:max-xl:px-2 xl:gap-2.5 xl:px-4",
                  attivo && "border-orange-500 bg-white font-semibold text-slate-900",
                  fatto && !attivo && "text-slate-700",
                  !attivo && !fatto && "text-slate-500",
                  !cliccabile && "cursor-not-allowed opacity-45 hover:bg-transparent",
                  // Telefono: pillola col nome corto — fatte in verde, l'attiva piena, le altre spente.
                  "max-xl:min-h-11 max-xl:gap-0 max-xl:rounded-lg max-xl:border max-xl:px-3 max-xl:py-2 max-xl:text-xs",
                  attivo && "max-xl:border-orange-300 max-xl:bg-orange-50 max-xl:text-orange-800",
                  fatto && !attivo && "max-xl:border-emerald-200 max-xl:bg-emerald-50 max-xl:text-emerald-800",
                  !attivo && !fatto && "max-xl:border-slate-200",
                  compatta && "min-h-11 gap-2 px-3 py-2 xl:gap-2 xl:px-3",
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold max-xl:hidden",
                    !attivo && !fatto && "border-slate-300 bg-slate-100 text-slate-500",
                    attivo && "border-orange-500 bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_2px_8px_rgba(249,115,22,0.4)]",
                    fatto && !attivo && "border-emerald-600 bg-emerald-600 text-white",
                    compatta && "h-5 w-5 text-[10px]",
                  )}
                >
                  {fatto && !attivo ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /> : i + 1}
                </span>
                <span className="flex flex-col items-start text-left leading-tight">
                  {!compatta && <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400 max-xl:hidden">{t("Passo {n}", { n: i + 1 })}</span>}
                  <span>{p.breve ?? p.label}</span>
                </span>
                {avviso && (
                  <span
                    role="img"
                    aria-label={t("Manca qualcosa")}
                    className="absolute right-1 top-1.5 h-2 w-2 rounded-full bg-red-500 max-md:right-0.5 max-md:top-0.5"
                  />
                )}
              </button>
            );
          })}
        </nav>
        <SelettoreFase corrente={corrente} onSelect={onSelect} passi={passi.map(p => ({
          key: p.key, label: p.label, breve: p.breve, bloccato: bloccati?.has(p.key),
          completato: completati?.has(p.key), avviso: conAvviso?.has(p.key), motivo: motivi?.get(p.key),
        }))} />
        {(totale || destra) && (
          <div className={cn("ml-2 flex shrink-0 items-center gap-3 pl-4 pr-3 xl:pr-6 max-lg:hidden", totale && "border-l border-slate-200")}>
            {totale && <TotaleBarra totale={totale} />}
            {destra}
          </div>
        )}
      </div>
      {/* Telefono: la fase la dicono già le pillole e il totale sta nella barra in basso. */}
      {!compatta && <div className="flex items-center gap-3 border-t border-slate-100 bg-slate-50 px-4 py-1.5 text-xs text-slate-500 sm:px-6 max-lg:hidden lg:max-xl:px-3">
        <span>
          <strong className="text-slate-900">{t("Passo {n} di {totale}", { n: indice + 1, totale: passi.length })}</strong> · {passi[indice]?.label}
        </span>
        <div className="h-1 max-w-[200px] flex-1 overflow-hidden rounded-full bg-slate-200" role="presentation">
          <div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-eic-amber transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
        <span>
          {pct}%{minuti > 0 && <> · {t("~{n} min", { n: minuti })}</>}
        </span>
      </div>}
    </div>
  );
}
