import { arrotondaDecimale } from "@/lib/computo/editorNativo";
import type { RigaStudio } from "./studioImmobiliare";
import { totaleRighe, type RigaProposta } from "./preventivoDaPianta";
import { fonteDaConfermare } from "./prezziProposti";

export type Perimetro = { livelloId?: string; localeId?: string };
const unita = { "m²": "mq", "m³": "mc", cad: "pz", m: "ml", "a corpo": "a corpo", kg: "kg", l: "l" } as const;

// Nessuna ripartizione implicita delle reti comuni o dei muri tra stanze adiacenti.
export function offertaVariante(voci: RigaStudio[], filtro: Perimetro, nomi: Map<string,string>) {
  const righe: RigaProposta[] = [];
  const escluse: { voce: RigaStudio; motivo: string }[] = [];
  const viste = new Set<string>();
  let fuori = 0;
  let centesimiOrigine = 0;
  for (const v of voci) {
    const locale = v.riferimento?.tipo === "locale" ? v.riferimento.id : undefined;
    if ((filtro.livelloId !== undefined && filtro.livelloId !== v.livelloId) ||
        (filtro.localeId !== undefined && (!filtro.livelloId || filtro.localeId !== locale))) {
      fuori++;
      continue;
    }
    const chiave = JSON.stringify([v.livelloId,v.id]);
    const q = v.quantita;
    const motivo = v.aParte ? "A parte" : v.riscontroScaduto ? "Misura da aggiornare" :
      v.pavimento?.cambiato ? "Materiale da riconfermare" :
      v.quantificazioneSospesa || q === null || !Number.isFinite(q) || arrotondaDecimale(q) <= 0 ? "Misura da verificare" :
      viste.has(chiave) ? "Identificativo duplicato" : "";
    if (motivo || q === null) {
      escluse.push({ voce:v, motivo });
      continue;
    }
    viste.add(chiave);
    const prezzo = v.prezzo?.unita === v.unita && Number.isFinite(v.prezzo.importo) && v.prezzo.importo > 0 ? v.prezzo.importo : 0;
    if (prezzo > 0) centesimiOrigine += Math.round(q * prezzo * 100);
    const stanza = locale && nomi.get(JSON.stringify([v.livelloId,locale]));
    righe.push({
      gruppoId: JSON.stringify([v.livelloId, locale ? "locale" : "gruppo", locale || v.gruppo]),
      chiave, stanza: [v.piano, stanza || v.gruppo].filter(Boolean).join(" · "),
      nome: v.descrizione, quantita: arrotondaDecimale(q), unita: unita[v.unita],
      genere: v.pavimento?.tipo ?? (v.id.startsWith("pacchetto-") && v.id.endsWith("-fornitura") ? "fornitura" : "lavorazione"), prezzo: arrotondaDecimale(prezzo),
      inclusa: arrotondaDecimale(prezzo)>0, fase: v.fase, stimata:v.stimata, ...(prezzo > 0 && v.prezzo ? { fonte: v.prezzo.fonte } : {}),
    });
  }
  const totale = totaleRighe(righe);
  const arrotondamento = (Math.round(totale*100)-centesimiOrigine)/100;
  return { righe, escluse, fuori, mancanti:righe.filter(r=>!r.inclusa).length, daConfermare:righe.filter(r=>fonteDaConfermare(r.fonte)).length, totale, arrotondamento };
}
