import { voceProgressivaInclusa } from "@/lib/preventivi/progressioneVoce";
import { arrotondaDecimale, calcolaVoce, type BozzaComputo } from "./editorNativo";
import { calcolaIvaComputo } from "./ivaComputo";
import { calcolaSconto } from "./scontoComputo";

/**
 * Il totale del computo per l'elenco dei preventivi (30/10/2026): imponibile scontato,
 * più l'IVA quando è applicata (come la cifra che va in firma). Nullo senza importi.
 */
export function totaleElencoComputo(bozza: BozzaComputo): number | null {
  return riepilogoElencoComputo(bozza)?.totale ?? null;
}

export function riepilogoElencoComputo(bozza: BozzaComputo) {
  const esclusi = new Set(bozza.capitoliEsclusiPdf);
  const voci = bozza.voci.filter(voce => !voce.opzionale && voceProgressivaInclusa(voce.progressione_dati) && !esclusi.has(voce.capitolo.trim() || "Opere edili"));
  let lavori = 0, sicurezza = 0;
  for (const voce of voci) {
    const calcolo=calcolaVoce(voce);
    if(calcolo.importo===null)return null;
    const importo = calcolo.importo;
    lavori += importo;
    if (voce.sicurezza) sicurezza += importo;
  }
  const sconto = calcolaSconto(lavori, bozza.sconto, sicurezza);
  if (sconto.errore) return null;
  const netto = lavori - sconto.importo;
  if (netto < 0 || !voci.length) return null;
  const fiscale = calcolaIvaComputo(netto, bozza);
  return { lavori: arrotondaDecimale(lavori), sconto: sconto.importo, imponibile: fiscale.imponibile,
    iva: fiscale.iva, totale: fiscale.totale ?? arrotondaDecimale(netto) };
}
