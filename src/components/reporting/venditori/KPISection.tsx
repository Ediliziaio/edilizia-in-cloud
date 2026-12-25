/** I cinque numeri dei venditori, col confronto: quanto, quante, di che importo, dopo quanto, con quali appuntamenti. */
import { CalendarCheck, Euro, Handshake, Timer, TrendingUp } from "lucide-react";
import { NumeroChiave, Vuoto, type TonoCifra } from "@/components/dashboard/PezziCruscotti";
import { importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";
import { semaforoVenditori, type CampoConSoglia } from "@/lib/reporting/venditoriRegole";

/** Sotto questo numero di casi il numero si legge ma non si giudica. */
const CASI_MINIMI = 5;

function tono(campo: CampoConSoglia, valore: number | null | undefined, casi: number): TonoCifra {
  const s = casi < CASI_MINIMI ? null : semaforoVenditori(campo, valore);
  return s === "critico" ? "male" : s === "medio" ? "attenzione" : "neutro";
}

const euro = (v: number | null | undefined) => importoReport(v == null ? null : Math.round(v) * 100);

export function KPISection({ kpi, isLoading, precedente, etichettaPrecedente }: {
  kpi: VendorKPI | null;
  isLoading: boolean;
  /** Gli stessi numeri sul periodo di confronto (vedi `periodoPrecedente`). */
  precedente?: VendorKPI | null;
  /** Le date del confronto. */
  etichettaPrecedente?: string;
}) {
  const t = useT();
  if (!kpi && !isLoading) return <Vuoto>{t("Nessun numero nel periodo. Contano le trattative con un venditore assegnato.")}</Vuoto>;

  const vinte = kpi?.opp_vinte ?? 0, chiuse = vinte + (kpi?.opp_perse ?? 0);
  const fatti = kpi?.appuntamenti_effettuati ?? 0, conEsito = fatti + (kpi?.appuntamenti_no_show ?? 0);
  const p = precedente ?? null;
  const nota = etichettaPrecedente && t("Confronto con {etichettaPrecedente}", { etichettaPrecedente });
  const conPercentuale = (ora: number, prima: number, testo: string, piuEMeglio = true) => ({ pct: variazionePercentuale(ora, prima), piuEMeglio, prima: testo, nota });
  const entrambi = vinte > 0 && (p?.opp_vinte ?? 0) > 0;

  return (
    <FasciaNumeri label={t("Venditori")}>
      <NumeroChiave icona={Euro} tinta={TINTA_DI.acquisito} nome={t("Valore trattative vinte")} attesa={isLoading}
        valore={vinte > 0 ? euro(kpi?.fatturato_generato) : "—"} nota={vinte > 0 ? t("{n} vinte", { n: numeroReport(vinte) }) : t("nessuna vinta nel periodo")}
        variazione={p ? conPercentuale(kpi?.fatturato_generato ?? 0, p.fatturato_generato, euro(p.fatturato_generato)) : undefined} />
      <NumeroChiave icona={Handshake} tinta={TINTA_DI.opportunita} nome={t("Vinte su chiuse")} attesa={isLoading}
        valore={percentoReport(kpi?.tasso_chiusura)} tono={tono("tasso_chiusura", kpi?.tasso_chiusura, chiuse)} nota={t("{n} su {totale}", { n: numeroReport(vinte), totale: numeroReport(chiuse) })}
        variazione={p?.tasso_chiusura != null ? { pct: null, prima: percentoReport(p.tasso_chiusura), nota } : undefined} />
      <NumeroChiave icona={TrendingUp} tinta={TINTA_DI.contratti} nome={t("Importo medio")} attesa={isLoading}
        valore={vinte > 0 ? euro(kpi?.importo_medio_chiusura) : "—"} nota={t("per trattativa vinta")}
        variazione={entrambi && kpi && p ? conPercentuale(kpi.importo_medio_chiusura, p.importo_medio_chiusura, euro(p.importo_medio_chiusura)) : undefined} />
      <NumeroChiave icona={Timer} tinta={TINTA_DI.lavori} nome={t("Tempo per vendere")} attesa={isLoading}
        valore={vinte > 0 ? t("{n} giorni", { n: numeroReport(kpi?.avg_giorni_chiusura) }) : "—"} tono={tono("avg_giorni_chiusura", Math.max(kpi?.avg_giorni_chiusura ?? 0, 0.1), vinte)} nota={t("in media, da quando nasce la trattativa")}
        variazione={entrambi && kpi && p ? conPercentuale(kpi.avg_giorni_chiusura, p.avg_giorni_chiusura, t("{n} giorni", { n: numeroReport(p.avg_giorni_chiusura) }), false) : undefined} />
      <NumeroChiave icona={CalendarCheck} tinta={TINTA_DI.appuntamenti} nome={t("Appuntamenti fatti")} attesa={isLoading}
        valore={numeroReport(fatti)} tono={tono("tasso_show_up", kpi?.tasso_show_up, conEsito)} nota={kpi?.tasso_show_up != null ? t("{percentuale} di quelli con un esito", { percentuale: percentoReport(kpi.tasso_show_up) }) : t("nessuno con un esito")}
        variazione={p ? conPercentuale(fatti, p.appuntamenti_effettuati, numeroReport(p.appuntamenti_effettuati)) : undefined} />
    </FasciaNumeri>
  );
}
