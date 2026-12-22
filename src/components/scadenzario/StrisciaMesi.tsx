/**
 * I dodici mesi dello Scadenzario (22/12/2026), come la striscia delle fatture ma con due
 * cifre per mese: quanto deve entrare e quanto deve uscire. Sono gli importi interi per mese
 * di scadenza, anche quelli già pagati, di TUTTA l'azienda: fornitore, cantiere e ricerca non
 * li cambiano (arrivano da `scadenzario_totali`, letta una volta per anno). Un clic sceglie il
 * mese, un altro lo toglie; il totale in fondo mostra tutto l'anno.
 */
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface MeseStriscia { entrate: number; uscite: number }

interface Props {
  anno: number;
  /** Dodici mesi da gennaio; assenti finché non arrivano o se la lettura non riesce. */
  mesi: MeseStriscia[] | undefined;
  inErrore?: boolean;
  /** 1-12, o null se il periodo non è un mese di quest'anno. */
  meseScelto: number | null;
  annoScelto: boolean;
  onMese: (mese: number) => void;
  onAnno: () => void;
  onCambiaAnno: (anno: number) => void;
  /** Un filtro è attivo: la striscia lo dice, perché non lo segue. */
  conFiltri?: boolean;
  /** Importi aperti senza data: in nessun mese, quindi nemmeno nel totale. */
  senzaData?: number;
}

const COLORE = { entrate: "bg-sky-600 dark:bg-sky-400", uscite: "bg-orange-500 dark:bg-orange-400" };

const nomeMese = (anno: number, mese: number, formato: "long" | "short") => {
  const s = new Date(anno, mese - 1, 1).toLocaleDateString(intlCampo(), { month: formato });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function StrisciaMesi({ anno, mesi, inErrore, meseScelto, annoScelto, onMese, onAnno, onCambiaAnno, conFiltri, senzaData = 0 }: Props) {
  const t = useT();
  const scorre = useRef<HTMLDivElement>(null);
  const oggi = new Date();
  const meseOggi = oggi.getFullYear() === anno ? oggi.getMonth() + 1 : null;
  const inVista = meseScelto ?? meseOggi ?? 1;
  // Da telefono i mesi scorrono: quello scelto si porta al centro, senza muovere la pagina.
  useEffect(() => {
    const riga = scorre.current;
    const cella = riga?.querySelector<HTMLElement>(`[data-mese="${inVista}"]`);
    if (riga && cella) riga.scrollLeft = cella.offsetLeft - (riga.clientWidth - cella.clientWidth) / 2;
  }, [inVista, anno]);

  const massimo = Math.max(1, ...(mesi ?? []).flatMap((m) => [m.entrate, m.uscite]));
  const tot = (mesi ?? []).reduce((s, m) => ({ entrate: s.entrate + m.entrate, uscite: s.uscite + m.uscite }), { entrate: 0, uscite: 0 });
  const cifra = (n: number | undefined) => n === undefined ? (inErrore ? "—" : "…") : n === 0 ? "—" : formatCurrencyCompact(n);
  const titolo = (nome: string, m: MeseStriscia | undefined) => m
    ? t("{periodo}: entrate {entrate}, uscite {uscite}", { periodo: nome, entrate: formatCurrency(m.entrate), uscite: formatCurrency(m.uscite) })
    : inErrore ? t("Totali dei mesi non disponibili") : nome;
  const notaTotale = mesi && senzaData > 0 ? `. ${t("Non comprende {n} importi senza data.", { n: senzaData })}` : "";
  const cifre = (m: MeseStriscia | undefined, forte = false) => (
    <span className={cn("flex flex-col text-right text-[11px] leading-[15px] tabular-nums", forte ? "font-bold" : "font-medium")}>
      <span className={cn(!m?.entrate && "font-normal text-muted-foreground")}>{cifra(m?.entrate)}</span>
      <span className={cn(!m?.uscite && "font-normal text-muted-foreground")}>{cifra(m?.uscite)}</span>
    </span>
  );
  const barra = (n: number | undefined, colore: string) => (
    <span className={cn("w-1 rounded-t-sm", colore, !n && "opacity-0")} style={{ height: `${n ? Math.max(8, (n / massimo) * 100) : 0}%` }} />
  );

  return (
    <section aria-label={t("Scadenze per mese")} className="flex items-stretch overflow-hidden rounded-xl border bg-card">
      <div className="flex shrink-0 flex-col justify-center gap-0.5 border-r bg-muted/40 px-1.5 py-1">
        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon" className="tap-compact size-6 max-lg:size-8" aria-label={t("Anno precedente")} onClick={() => onCambiaAnno(anno - 1)}><ChevronLeft className="h-3.5 w-3.5" /></Button>
          <span className="text-xs font-semibold tabular-nums">{anno}</span>
          <Button type="button" variant="ghost" size="icon" className="tap-compact size-6 max-lg:size-8" aria-label={t("Anno successivo")} onClick={() => onCambiaAnno(anno + 1)}><ChevronRight className="h-3.5 w-3.5" /></Button>
        </div>
        <div className="flex gap-2 px-1 text-[10px] leading-3 text-muted-foreground" title={t("Importi interi per mese di scadenza, anche già pagati, di tutta l'azienda.")}>
          <span className="flex items-center gap-1"><span aria-hidden="true" className={cn("size-1.5 rounded-full", COLORE.entrate)} />{t("Entrate")}</span>
          <span className="flex items-center gap-1"><span aria-hidden="true" className={cn("size-1.5 rounded-full", COLORE.uscite)} />{t("Uscite")}</span>
        </div>
      </div>
      <div ref={scorre} role="group" aria-label={t("Scegli il mese")} className="relative flex min-w-0 flex-1 overflow-x-auto scrollbar-none">
        {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => {
          const m = mesi?.[n - 1];
          const scelto = meseScelto === n;
          return (
            <button key={n} type="button" data-mese={n} aria-pressed={scelto} title={titolo(`${nomeMese(anno, n, "long")} ${anno}`, m)}
              aria-label={titolo(`${nomeMese(anno, n, "long")} ${anno}`, m)} onClick={() => onMese(n)}
              className={cn("flex min-w-[4.6rem] lg:min-w-[4.1rem] flex-1 flex-col justify-center border-r px-1.5 py-1 text-left transition-colors hover:bg-accent/50",
                n === meseOggi && !scelto && "bg-accent/40", scelto && "bg-orange-50 shadow-[inset_0_-2px_0] shadow-orange-500 dark:bg-orange-950/40")}>
              <span className={cn("text-[10px] font-semibold uppercase leading-3", scelto ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>{nomeMese(anno, n, "short").slice(0, 3)}</span>
              <span className="flex items-end justify-between gap-1">
                <span aria-hidden="true" className="flex h-7 items-end gap-0.5">{barra(m?.entrate, COLORE.entrate)}{barra(m?.uscite, COLORE.uscite)}</span>
                {cifre(m)}
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" aria-pressed={annoScelto} onClick={onAnno} title={titolo(String(anno), mesi ? tot : undefined) + notaTotale}
        aria-label={titolo(t("Tutto il {anno}", { anno: String(anno) }), mesi ? tot : undefined) + notaTotale}
        className={cn("flex shrink-0 flex-col justify-center border-l bg-muted/40 px-2.5 py-1 text-right transition-colors hover:bg-accent/60 max-sm:hidden", annoScelto && "bg-orange-50 dark:bg-orange-950/40")}>
        <span className={cn("text-[10px] font-semibold uppercase leading-3", annoScelto ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>{conFiltri ? t("Tutta l'azienda") : t("Totale")}</span>
        {cifre(mesi ? tot : undefined, true)}
      </button>
    </section>
  );
}
