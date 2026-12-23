/**
 * «Da guardare oggi» dell'Economico: solo soldi, in ordine di quanto costa non farlo.
 * Ritardi dei cantieri e assistenza stanno in Operativo, lead e trattative in Marketing.
 */
import { formatCurrency } from "@/lib/formatters";
import { ordinaAttenzioni, type VoceAttenzione } from "@/lib/comeStiamoAndando";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

export interface DatiAttenzioni {
  scaduto: { totale: number; quanti: number; oltre90: number; ritardoMedio: number | null; url: string };
  uscite: { scadute: number; entroSetteGiorni: number; url: string };
  margini: { soglia: number; sottoSoglia: ReadonlyArray<{ nome: string; percento: number }>; senzaCosti: number };
  fatture: { bozze: number; proforma: number };
}

const MARGINALITA = "/azienda/ordini?tab=marginalita";
const unaCifra = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export function attenzioniEconomiche({ scaduto, uscite, margini, fatture }: DatiAttenzioni, t: Traduci): VoceAttenzione[] {
  const voci: VoceAttenzione[] = [];

  if (scaduto.quanti > 0) {
    voci.push({
      id: "scaduto",
      gravita: "urgente",
      titolo: t(scaduto.quanti === 1 ? "{n} incasso scaduto da sollecitare" : "{n} incassi scaduti da sollecitare", { n: scaduto.quanti }),
      // La cifra è già nel riquadro qui sopra: qui si dice quanto è vecchia.
      dettaglio: scaduto.oltre90 > 0
        ? t("{importo} aspettano da oltre 90 giorni", { importo: formatCurrency(scaduto.oltre90) })
        : scaduto.ritardoMedio !== null
          ? t(scaduto.quanti === 1 ? "In ritardo di {n} giorni" : "In ritardo in media di {n} giorni", { n: scaduto.ritardoMedio })
          : "",
      url: scaduto.url,
      importo: scaduto.totale,
    });
  }
  if (uscite.scadute > 0) {
    voci.push({
      id: "fornitori-scaduti",
      gravita: "urgente",
      titolo: t("Pagamenti scaduti, non segnati come pagati"),
      dettaglio: formatCurrency(uscite.scadute),
      url: uscite.url,
      importo: uscite.scadute,
    });
  }
  if (uscite.entroSetteGiorni > 0) {
    voci.push({
      id: "fornitori",
      gravita: "attenzione",
      titolo: t("Da pagare entro 7 giorni"),
      dettaglio: formatCurrency(uscite.entroSetteGiorni),
      url: uscite.url,
      importo: uscite.entroSetteGiorni,
    });
  }
  const sotto = margini.sottoSoglia;
  if (margini.soglia > 0 && sotto.length > 0) {
    voci.push({
      id: "margine-basso",
      gravita: "attenzione",
      titolo: t(sotto.length === 1 ? "{n} cantiere aperto è sotto il margine minimo ({soglia}%)" : "{n} cantieri aperti sono sotto il margine minimo ({soglia}%)", { n: sotto.length, soglia: margini.soglia }),
      dettaglio: sotto.slice(0, 3).map((c) => t("{commessa} al {percento}%", { commessa: c.nome, percento: unaCifra(c.percento) })).join(" · ")
        + (sotto.length > 3 ? ` ${t("e altri {n}", { n: sotto.length - 3 })}` : ""),
      url: MARGINALITA,
    });
  }
  if (margini.senzaCosti > 0) {
    voci.push({
      id: "costi-da-completare",
      gravita: "informativa",
      titolo: t(margini.senzaCosti === 1 ? "{n} cantiere aperto non ha costi registrati" : "{n} cantieri aperti non hanno costi registrati", { n: margini.senzaCosti }),
      dettaglio: t("Senza costi il margine non si può calcolare"),
      url: MARGINALITA,
    });
  }
  if (fatture.bozze + fatture.proforma > 0) {
    voci.push({
      id: "fatture-da-emettere",
      gravita: "attenzione",
      titolo: fatture.bozze > 0
        ? t(fatture.bozze === 1 ? "{n} fattura in bozza da emettere" : "{n} fatture in bozza da emettere", { n: fatture.bozze })
        : t("{n} proforma da convertire in fattura", { n: fatture.proforma }),
      dettaglio: fatture.bozze > 0 && fatture.proforma > 0 ? t("E {n} proforma da convertire", { n: fatture.proforma }) : "",
      url: fatture.bozze > 0 ? "/azienda/documenti?stato=bozza" : "/azienda/documenti",
    });
  }
  return ordinaAttenzioni(voci);
}
