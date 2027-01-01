import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatCurrencyCompact } from "@/lib/formatters";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { RiepilogoDirezione, RiepilogoPeriodo as Riepilogo } from "@/lib/finance/riepilogoPeriodoTipi";
import { saldoNettoAtteso, type SettimanaScadenzario } from "@/lib/finance/settimanaScadenzario";

const eur = (n: number | null) => n === null ? "—" : new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: true }).format(n);
const segno = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + eur(Math.abs(n));
const corto = (n: number | null) => n === null ? "—" : formatCurrencyCompact(n);

export type RiquadroPeriodo = "incassare" | "pagare" | "saldo" | "arretrato" | "settimana";

interface Props {
  riepilogo: Riepilogo | undefined;
  inErrore?: boolean;
  /** Il numero acceso, se la vista coincide con uno. */
  attivo: RiquadroPeriodo | null;
  /** Senza inizio di periodo non c'è arretrato da mostrare. */
  conArretrato: boolean;
  onScegli: (r: RiquadroPeriodo) => void;
  className?: string;
  /** I numeri sono quelli di prima mentre arrivano i nuovi: si attenuano e non si possono premere. */
  inAggiornamento?: boolean;
  /** «Personalizzato» senza date: niente da leggere finché non si scelgono. */
  inAttesaDate?: boolean;
  /** Da incassare / da pagare da oggi a domenica (stessi filtri, non il mese mostrato). */
  settimana?: SettimanaScadenzario;
  /** La lettura della settimana non è riuscita: lo si dice invece di restare su «—». */
  settimanaInErrore?: boolean;
}

const ROSSO = "text-rose-600 dark:text-rose-400";

/** Le due direzioni in due righe piccole: «incassare 700 €» e «pagare 90 €». */
function Coppia({ incassare, pagare, rosso }: { incassare: number | null; pagare: number | null; rosso?: boolean }) {
  const t = useT();
  const riga = (nome: string, n: number | null, segno: "+" | "−", colore: string) => (
    <span className="flex min-w-0 items-baseline justify-between gap-1 text-[11px] leading-[17px] max-sm:justify-start max-sm:gap-0 sm:gap-1.5 sm:text-xs">
      {n !== null && <span aria-hidden="true" className={cn("font-bold sm:hidden", colore)}>{segno}</span>}
      <span className="min-w-0 truncate text-[10px] text-muted-foreground max-sm:sr-only sm:text-[11px]">{nome}</span>
      <span className={cn("shrink-0 font-bold tabular-nums max-[339px]:text-[10px] max-[339px]:tracking-tighter", rosso && n > 0 && ROSSO)}>{eur(n)}</span>
    </span>
  );
  return <span className="block">{riga(t("Incassare"), incassare, "+", "text-sky-600 dark:text-sky-400")}{riga(t("Pagare"), pagare, "−", "text-orange-600 dark:text-orange-400")}</span>;
}

/**
 * Una riga di numeri al posto di quattro riquadri e due pillole (22/12/2026): cosa resta da
 * incassare e da pagare nel periodo, il saldo, l'arretrato e la settimana. Ognuno è un filtro
 * dell'elenco; sotto le prime due cifre c'è quanto è già a posto sul totale che scade.
 * Da telefono tre numeri: saldo e settimana restano fra i periodi e le linguette.
 */
export function RiepilogoPeriodo({ riepilogo: r, inErrore, attivo, conArretrato, onScegli, className, inAggiornamento, inAttesaDate, settimana, settimanaInErrore }: Props) {
  const t = useT();
  const voce = (id: RiquadroPeriodo, titolo: string, corpo: ReactNode, { spento = false, spiega, soloGrande = false, avviso }: { spento?: boolean; spiega?: string; soloGrande?: boolean; avviso?: string } = {}) => (
    <button type="button" key={id} disabled={spento} aria-busy={inAggiornamento || undefined} aria-pressed={attivo === id} title={spiega} onClick={() => onScegli(id)}
      className={cn("flex h-[66px] min-w-0 flex-col justify-between bg-card px-2 py-1.5 text-left transition-colors enabled:hover:bg-muted/50 max-sm:px-1.5 sm:px-3", inAggiornamento && "opacity-50",
        soloGrande && "max-lg:hidden", attivo === id && "bg-orange-50 shadow-[inset_0_-2px_0] shadow-orange-500 enabled:hover:bg-orange-50 dark:bg-orange-950/40")}>
      <span className="flex items-baseline gap-1 truncate text-[10px] font-semibold uppercase leading-3 tracking-wide text-muted-foreground">
        {titolo}{avviso && <span className="font-medium normal-case">{avviso}</span>}
      </span>
      {corpo}
    </button>
  );
  const avviso = r?.troncato ? t("parziale") : undefined;
  const attesa = inAttesaDate
    ? <span className="text-xs text-muted-foreground">{t("Scegli le date")}</span>
    : inErrore ? <span className="text-xs text-destructive">{t("Non disponibile")}</span>
    : <span className="space-y-1.5" aria-busy="true"><span className="block h-4 w-2/3 animate-pulse rounded bg-muted" /><span className="block h-2.5 w-3/4 animate-pulse rounded bg-muted" /></span>;

  const direzione = (id: "incassare" | "pagare", titolo: string, d: RiepilogoDirezione | undefined) => {
    // Si premono anche senza cifre (in arrivo o in errore): sono l'unico modo di filtrare incassi e pagamenti.
    if (!d) return voce(id, titolo, attesa);
    const riservato = d.aperto.importo === null;
    const fatto = riservato ? t("Importi non visibili con i tuoi permessi") : id === "incassare"
      ? t("Incassati {fatto} su {totale}", { fatto: eur(d.saldato.importo), totale: eur(d.totale.importo) })
      : t("Pagati {fatto} su {totale}", { fatto: eur(d.saldato.importo), totale: eur(d.totale.importo) });
    const scaduto = d.scaduto.importo > 0 ? t("{importo} scaduti", { importo: eur(d.scaduto.importo) }) : null;
    // Da telefono la colonna è stretta: cifre abbreviate, invece di una riga tagliata a metà.
    const breve = riservato ? fatto : d.scaduto.importo > 0
      ? t("{importo} scaduti", { importo: corto(d.scaduto.importo) })
      : id === "incassare"
        ? t("{fatto} incassati", { fatto: corto(d.saldato.importo) })
        : t("{fatto} pagati", { fatto: corto(d.saldato.importo) });
    const effetti = d.coperto && d.coperto.importo > 0 ? t("{importo} in assegni", { importo: eur(d.coperto.importo) }) : null;
    return voce(id, titolo, <>
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="shrink-0 text-[15px] font-bold leading-5 tabular-nums max-sm:text-sm sm:text-base sm:leading-5">{eur(d.aperto.importo)}</span>
        <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground sm:inline">
          {d.aperto.n}{scaduto && <> · <span className={cn("font-medium", ROSSO)}>{scaduto}</span></>}{effetti && <> · <span data-testid="di-cui-effetti" className="text-sky-700 dark:text-sky-400">{effetti}</span></>}
        </span>
      </span>
      <span className="truncate text-[11px] leading-[14px] text-muted-foreground"><span className={cn("sm:hidden", scaduto && ROSSO)}>{breve}</span><span className="hidden sm:inline">{fatto}</span></span>
    </>, { avviso, spiega: [t("{n} scadenze aperte", { n: d.aperto.n }), scaduto, effetti, fatto].filter(Boolean).join(" · ") });
  };

  const saldo = r ? saldoNettoAtteso(r) : undefined;
  const conLimite = r && conArretrato && r.arretrato;
  return (
    <div role="group" aria-label={t("Riepilogo del periodo")} className={cn("grid grid-cols-[1fr_1fr_1.3fr] max-[379px]:grid-cols-3 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-[1.35fr_1.35fr_0.9fr_1fr_1fr]", className)}>
      {direzione("incassare", t("Da incassare"), r?.entrate)}
      {direzione("pagare", t("Da pagare"), r?.uscite)}
      {voce("saldo", t("Saldo netto atteso"), saldo === undefined ? attesa : <>
        <span className={cn("text-base font-bold leading-5 tabular-nums", saldo !== null && saldo < 0 && ROSSO)}>{saldo === null ? "—" : segno(saldo)}</span>
        <span className="truncate text-[11px] leading-[14px] text-muted-foreground">{t("incassi meno pagamenti")}</span>
      </>, { spento: saldo === undefined, soloGrande: true, avviso,
        spiega: t("Da incassare meno da pagare, nel periodo e con i filtri scelti. Le rate di commessa non ancora fatturate non ci sono: stanno nel Previsionale.") })}
      {voce("arretrato", t("Arretrato"), !r ? attesa
        : conLimite ? <Coppia incassare={r.arretrato!.entrate.importo} pagare={r.arretrato!.uscite.importo} rosso />
        : <span className="text-xs text-muted-foreground">{t("Scegli un mese o un anno")}</span>,
      { spento: !conLimite, avviso, spiega: t("Ancora aperto dai mesi prima del periodo scelto.") })}
      {voce("settimana", t("Questa settimana"), settimanaInErrore ? <span className="text-xs text-destructive">{t("Non disponibile")}</span>
        : settimana ? <Coppia incassare={settimana.incassare.importo} pagare={settimana.pagare.importo} />
        : <span className="text-base font-bold leading-5 text-muted-foreground">—</span>,
      { spento: !settimana || settimanaInErrore, soloGrande: true, avviso: settimana?.troncato ? t("parziale") : undefined,
        spiega: t("Da incassare e da pagare con scadenza da oggi a domenica, con gli stessi filtri: non dipende dal mese mostrato. Lo scaduto è in «Arretrato».") })}
    </div>
  );
}
