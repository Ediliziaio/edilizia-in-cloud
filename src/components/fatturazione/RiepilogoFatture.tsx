/**
 * Numeri veloci sopra l'elenco delle fatture (16/11/2026): fatturato, imponibile,
 * IVA, incassato, da incassare e scaduto dell'anno, o del mese scelto nella
 * striscia. Niente grafico (scelta del titolare): i sei numeri e la striscia.
 * Contano solo le fatture davvero emesse (niente bozze né native da inviare).
 * Nelle emesse fatturato, imponibile e IVA sono al netto delle note di credito.
 *
 * L'incassato è quello DELLE fatture del periodo, anche se arrivato il mese
 * dopo: l'incasso per data di arrivo sta nel Registro incassi e in Tesoreria.
 *
 * I numeri vengono dalla striscia dei mesi (`get_documenti_monthly_timeline`):
 * nativi e importate insieme, come l'elenco. Nessuna query in più, salvo l'anno
 * prima per la variazione, e solo da tablet in su.
 *
 * Sul telefono tre numeri, in pillole.
 */
import { useMemo, type ReactNode } from "react";
import { FileText } from "lucide-react";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { formatCurrency } from "@/lib/formatters";
import type { MonthSummary } from "@/hooks/billing/useMonthlyTimeline";
import { AnelloPercentuale, PillolaVariazione } from "@/components/charts/grafici/comune";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Il nome del mese nella lingua scelta («Gennaio» in italiano). */
function nomeMese(m: MonthSummary): string {
  const nome = new Date(m.year, m.month - 1, 1).toLocaleDateString(intlCampo(), { month: "long" });
  return nome ? nome.charAt(0).toUpperCase() + nome.slice(1) : m.label;
}

interface Somme {
  doc: number; totale: number; imponibile: number; iva: number; incassato: number; daIncassare: number; scaduto: number;
}

function somma(mesi: MonthSummary[]): Somme {
  const s: Somme = { doc: 0, totale: 0, imponibile: 0, iva: 0, incassato: 0, daIncassare: 0, scaduto: 0 };
  for (const m of mesi) {
    s.doc += m.docCount; s.totale += m.totalAmount; s.imponibile += m.imponibile; s.iva += m.iva;
    s.incassato += m.incassato; s.daIncassare += m.daIncassare; s.scaduto += m.scaduto;
  }
  return s;
}

/** Variazione sullo stesso periodo dell'anno prima: per l'anno in corso, solo i mesi già passati. */
export function variazioneStessoPeriodo(
  mesi: MonthSummary[], mesiPrima: MonthSummary[] | undefined, meseScelto: string | null, oggi = new Date(),
): number | null {
  if (!mesiPrima || mesiPrima.length === 0) return null;
  let fino = 12;
  let da = 1;
  if (meseScelto) {
    const m = Number(meseScelto.slice(5, 7));
    da = m; fino = m;
  } else if (mesi[0]?.year === oggi.getFullYear()) {
    fino = oggi.getMonth() + 1;
  }
  const ora = somma(mesi.filter(m => m.month >= da && m.month <= fino)).totale;
  const prima = somma(mesiPrima.filter(m => m.month >= da && m.month <= fino)).totale;
  if (prima <= 0) return null;
  return ((ora - prima) / prima) * 100;
}

/** Le parole dei riquadri: le emesse si incassano, le ricevute si pagano. */
export interface TestiRiepilogo {
  totale: string;
  incassato: string;
  daIncassare: string;
  notaIncassato: string;
  /** Per le ricevute pagare di più non è «buono»: il pagato resta neutro. */
  incassatoBuono: boolean;
  /** La nota sotto l'imponibile, quando non è solo «senza IVA». */
  notaImponibile?: string;
}

export const TESTI_EMESSE: TestiRiepilogo = {
  totale: "Fatturato", incassato: "Incassato", daIncassare: "Da incassare", notaIncassato: "di queste fatture, anche dopo", incassatoBuono: true,
  notaImponibile: "senza IVA, tolte le note di credito",
};

export const TESTI_RICEVUTE: TestiRiepilogo = {
  totale: "Ricevuto", incassato: "Pagato", daIncassare: "Da pagare", notaIncassato: "di queste fatture", incassatoBuono: false,
};

export function RiepilogoFatture({
  mesi, mesiAnnoPrima, meseScelto, isMobile, etichettaDocumenti = "fatture", testi = TESTI_EMESSE, caricamento, etichettaPeriodo, destra,
}: {
  mesi: MonthSummary[];
  mesiAnnoPrima?: MonthSummary[];
  meseScelto: string | null;
  isMobile?: boolean;
  etichettaDocumenti?: string;
  testi?: TestiRiepilogo;
  /** I numeri stanno arrivando: i riquadri si disegnano subito con «…» al posto della cifra. */
  caricamento?: boolean;
  /** Al posto dell'anno o del mese: i numeri sono di un elenco filtrato («con i filtri», un periodo). */
  etichettaPeriodo?: string;
  /** In fondo alla riga dei numeri: ciò che resta da controllare. */
  destra?: ReactNode;
}) {
  const t = useT();
  const anno = mesi[0]?.year ?? new Date().getFullYear();

  const periodo = useMemo(
    () => (meseScelto ? mesi.filter(m => m.key === meseScelto) : mesi),
    [mesi, meseScelto],
  );
  const s = useMemo(() => somma(periodo), [periodo]);
  const variazione = useMemo(
    () => variazioneStessoPeriodo(mesi, mesiAnnoPrima, meseScelto),
    [mesi, mesiAnnoPrima, meseScelto],
  );
  const daIncassareTot = s.incassato + s.daIncassare;
  const pctIncassato = daIncassareTot > 0 ? (s.incassato / daIncassareTot) * 100 : 0;
  const nomePeriodo = etichettaPeriodo ? etichettaPeriodo : meseScelto
    ? `${periodo[0] ? nomeMese(periodo[0]) : ""} ${anno}`.trim()
    : String(anno);


  const vuoto = s.doc === 0 && !mesi.some(m => m.docCount > 0);

  // Finché i numeri non sono arrivati la riga c'è già, coi segnaposto al posto delle cifre: stessa altezza, così
  // quando arrivano l'elenco sotto non si sposta (23/11/2026). Senza caricamento in corso resta invisibile:
  // un'azienda senza fatture non deve vedere zeri.
  const attesa = vuoto && !!caricamento;

  // Con un'etichetta propria (elenco filtrato) gli zeri si mostrano: «niente con questi filtri» è un'informazione.
  if (vuoto && !attesa && !etichettaPeriodo) return null;

  const scaduto = s.scaduto > 0 ? "orange" : "blue";
  // Telefono: solo i tre numeri che contano, su una riga, per non spingere giù l'elenco.
  if (isMobile) {
    return (
      <section aria-label={t("Numeri delle fatture")} aria-busy={attesa}>
        <KpiMobili voci={[
          { label: t(testi.totale), valore: attesa ? "…" : formatEuroRiquadro(s.totale), tono: "text-[color:var(--blu)]" },
          { label: t(testi.incassato), valore: attesa ? "…" : formatEuroRiquadro(s.incassato), tono: "text-[color:var(--blu)]" },
          { label: t("Scaduto"), valore: attesa ? "…" : formatEuroRiquadro(s.scaduto), tono: s.scaduto > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]" },
        ]} />
      </section>
    );
  }

  const cifra = (n: number, extra?: ReactNode) => extra
    ? <span className="inline-flex items-center gap-1.5">{formatEuroRiquadro(n)}{extra}</span>
    : formatEuroRiquadro(n);
  const nota = (n: number, testo?: string) => attesa ? undefined : [formatCurrency(n), testo].filter(Boolean).join(" · ");
  // I sei numeri su una riga (25/11/2026), come in tutte le pagine (23/12/2026). La cifra intera e la nota
  // («senza IVA», «22% dell'imponibile»…) stanno nel titolo di ogni voce.
  return (
    <OperationalSummary label={t("Numeri delle fatture")} title={t("Riepilogo")} icon={FileText} destra={destra}>
      <OperationalSummaryMetric
        isLoading={attesa} tone="blue" label={`${t(testi.totale)} ${nomePeriodo}`} hint={nota(s.totale, `${s.doc} ${t(etichettaDocumenti)}`)}
        value={cifra(s.totale, variazione == null ? undefined : (
          <PillolaVariazione
            pct={variazione}
            titolo={meseScelto ? t("Rispetto allo stesso mese dell'anno prima") : t("Rispetto allo stesso periodo dell'anno prima")}
          />
        ))}
      />
      <OperationalSummaryMetric isLoading={attesa} tone="blue" label={t("Imponibile")} value={cifra(s.imponibile)} hint={nota(s.imponibile, t(testi.notaImponibile ?? "senza IVA"))} />
      <OperationalSummaryMetric isLoading={attesa} tone="blue" label="IVA" value={cifra(s.iva)}
        hint={nota(s.iva, s.imponibile > 0 ? t("{percentuale}% dell'imponibile", { percentuale: ((s.iva / s.imponibile) * 100).toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) }) : undefined)} />
      <OperationalSummaryMetric isLoading={attesa} tone="blue" label={t(testi.incassato)}
        value={cifra(s.incassato, daIncassareTot > 0 ? <AnelloPercentuale pct={pctIncassato} dimensione={16} /> : undefined)}
        hint={nota(s.incassato, daIncassareTot > 0 ? `${Math.round(pctIncassato)}% ${t(testi.notaIncassato)}` : t("di queste fatture"))} />
      <OperationalSummaryMetric isLoading={attesa} tone="blue" label={t(testi.daIncassare)} value={cifra(s.daIncassare)} hint={nota(s.daIncassare, t("di queste fatture"))} />
      <OperationalSummaryMetric isLoading={attesa} tone={scaduto} label={t("Scaduto")} value={cifra(s.scaduto)}
        hint={nota(s.scaduto, s.scaduto > 0 ? t("oltre la scadenza") : t("niente in ritardo"))} />
    </OperationalSummary>
  );
}
