/**
 * ComeStiamoAndando — i quattro numeri in cima all'Economico, la risposta alla domanda della mattina.
 *
 * Quanto abbiamo venduto, quanto è entrato, quanto è scaduto, quanto ci resta. I primi due seguono
 * il periodo scelto in alto e si confrontano con quello prima; gli altri due sono a oggi e sugli
 * ultimi dodici mesi, ed è scritto. Tutti IVA inclusa, con le stesse regole della pagina Commesse
 * e del Previsionale (23/12/2026: prima qui c'erano due «incassato», quello del mese e, più sotto,
 * quello del periodo, e un acquisito senza IVA accanto a un incassato con l'IVA).
 *
 * Solo soldi (08/11/2026): cantieri in ritardo e assistenza sono il mestiere di Operativo.
 */
import { Banknote, HandCoins, Hourglass, Percent } from "lucide-react";
import { TreImporti } from "@/components/cruscotto/TreImporti";
import { NumeroChiave } from "@/components/dashboard/PezziCruscotti";
import { scomponiVenduto } from "@/lib/cruscotto/vendutoCommesse";
import type { useCruscottoData } from "@/hooks/useCruscottoData";
import { intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { Traduttore } from "@/lib/campo/lingua/traduttore";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import type { MarginiCantieri } from "@/lib/cruscotto/marginiCantieri";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";

/** Lo scaduto con la regola del Previsionale di cassa (vedi lib/finance/incassiScaduti). */
export interface ScadutoPrevisionale {
  /** `null` = chi guarda non può vedere gli importi delle rate. */
  totale: number | null;
  quanti: number;
  caricando: boolean;
  /** Le fonti che il Previsionale non è riuscito a leggere: lo scaduto può essere più alto. */
  fontiMancanti: string[];
  /** Dove si vedono le voci: il Previsionale, se lo si può aprire. */
  url?: string;
}

export function numeriInCima({ t, dati, periodo, scaduto, margini, conAcquisito, conMargini, incassiUrl, onAcquisito }: {
  t: Traduttore;
  dati: Pick<ReturnType<typeof useCruscottoData>, "finance" | "financeError" | "vendutoError" | "companyTargets" | "isLoading">
    & Partial<Pick<ReturnType<typeof useCruscottoData>, "acquisitoPeriodo">>;
  /** Il periodo scelto in alto, in parole. */
  periodo: string;
  scaduto: ScadutoPrevisionale;
  margini: { dati: MarginiCantieri | null; caricando: boolean; errore: boolean };
  /** Chi non può vedere «Venduto e importi» o i margini non vede il riquadro, come in Commesse. */
  conAcquisito: boolean;
  conMargini: boolean;
  incassiUrl?: string;
  onAcquisito: () => void;
}) {
  const { finance, companyTargets, isLoading } = dati;
  const nonLetto = { valore: "—", nota: t("dato non disponibile"), tono: "neutro" as const };
  const riservato = t("Importi non visibili con i tuoi permessi");
  const prima = (ora: number, era: number) => ({ pct: variazionePercentuale(ora, era), nota: t("Rispetto al periodo precedente: {importo}", { importo: formatEuroRiquadro(era) }) });
  const incassatoNascosto = finance.collectedInPeriod === null;
  const incassato = finance.collectedInPeriod ?? 0;
  const incassatoPrima = finance.collectedPrevPeriod ?? 0;
  const margine = margini.dati?.percento ?? null;
  const minimo = companyTargets?.alert_margin_min_pct ?? 0;
  const acquisito = scomponiVenduto(dati.acquisitoPeriodo ?? []);

  return {
    acquisito: conAcquisito && (
      <NumeroChiave
        icona={Banknote} tinta={TINTA_DI.acquisito} nome={t("Acquisito")} attesa={isLoading} onClick={onAcquisito}
        {...(dati.vendutoError ? nonLetto : {
          valore: formatEuroRiquadro(finance.revenueThisMonth),
          nota: <>
            <span className="block">{`${periodo} · ${t(finance.revenueCount === 1 ? "{n} commessa" : "{n} commesse", { n: finance.revenueCount ?? 0 })} · ${t("IVA inclusa")}`}</span>
            {!!dati.acquisitoPeriodo?.length && <TreImporti imponibile={acquisito.imponibile} iva={acquisito.iva} totale={acquisito.totale} />}
            {acquisito.senzaImponibile > 0 && <span className="block">{t("Imponibile non noto per {n} commesse a misura", { n: acquisito.senzaImponibile })}</span>}
          </>,
          variazione: prima(finance.revenueThisMonth, finance.revenuePrevMonth),
        })}
      />
    ),
    incassato: (
      <NumeroChiave
        icona={HandCoins} tinta={TINTA_DI.incassato} nome={t("Incassato")} attesa={isLoading} to={incassiUrl}
        {...(dati.financeError ? nonLetto : incassatoNascosto ? { valore: "—", nota: riservato } : {
          valore: formatEuroRiquadro(incassato),
          nota: finance.collectedUndatedCount
            ? `${periodo} · ${t("{n} rate pagate senza data, contate alla data prevista", { n: finance.collectedUndatedCount })}`
            : periodo,
          variazione: prima(incassato, incassatoPrima),
        })}
      />
    ),
    scaduto: (
      <NumeroChiave
        icona={Hourglass} tinta={TINTA_DI.scaduto} nome={t("Scaduto da incassare")} attesa={isLoading || scaduto.caricando} to={scaduto.url}
        valore={formatEuroRiquadro(scaduto.totale)}
        tono={scaduto.quanti > 0 ? "male" : "neutro"}
        nota={[
          t("A oggi"),
          t(scaduto.quanti === 1 ? "{n} incasso" : "{n} incassi", { n: scaduto.quanti }),
          ...(scaduto.totale === null ? [riservato] : []),
          ...(scaduto.fontiMancanti.length ? [t("non letti: {fonti}", { fonti: scaduto.fontiMancanti.join(", ") })] : []),
        ].join(" · ")}
      />
    ),
    margine: conMargini && (
      <NumeroChiave
        icona={Percent} tinta={TINTA_DI.margine} nome={t("Margine cantieri")} attesa={isLoading || margini.caricando} to="/azienda/ordini?tab=marginalita"
        {...(margini.errore ? nonLetto : {
          valore: margine === null ? "—" : `${margine.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`,
          tono: margine === null ? "neutro" as const : margine < 0 ? "male" as const : minimo > 0 && margine < minimo ? "attenzione" as const : "neutro" as const,
          nota: margine === null
            ? t("Servono i costi delle commesse")
            : `${t("Contratto − costi")} · ${t("Ultimi 12 mesi")} · ${t("su {n} di {totale} commesse", { n: margini.dati?.contate ?? 0, totale: margini.dati?.conValore ?? 0 })}`,
        })}
      />
    ),
  };
}
