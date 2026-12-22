import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";
import type { ElementoLetturaTavola, TipoTavola } from "../../../shared/planimetrie/letturaAssistita";
import { chiudiLocaliTavola, esaminaPropostaTavola } from "./letturaAssistita";
import { areaPoligono, interniSovrapposti, ricostruisciLocali } from "../../../shared/planimetrie/geometria";
import { spaziAbitabili } from "../../../shared/planimetrie/ripartizione";

const ordine: Record<TipoTavola, number> = { muro: 0, porta: 1, finestra: 2, scala: 3, locale: 4, superficie: 5, terrazzo: 6 };
export interface EsitoRicostruzioneTavola {
  documento: Planimetria;
  applicati: string[];
  sospesi: Array<{ id: string; motivo: string }>;
  stanzeChiuse: number;
  scalaIndicativa: boolean;
  avvisi: string[];
  criticita: string[];
  applicabile: boolean;
}

/** Anteprima pura: conferma solo la selezione esplicita, senza creare geometrie per le letture fallite. */
export function preparaRicostruzioneTavola(documento: Planimetria, livelloId: string, selezione: readonly string[], scalaIndicativa = false): EsitoRicostruzioneTavola {
  const piano = documento.livelli.find(l => l.id === livelloId);
  if (!piano?.ricalco || piano.ricalco.percorso !== piano.letturaAssistita?.percorso) throw new Error("La tavola del piano è cambiata.");
  if (selezione.length > 400 || new Set(selezione).size !== selezione.length) throw new Error("Seleziona gli elementi una sola volta.");
  const candidati = new Map(piano.letturaAssistita.elementi.map(e => [e.id, e]));
  const elementi = selezione.map(id => {
    const e = candidati.get(id);
    if (!e) throw new Error("Un elemento selezionato non appartiene alla tavola corrente.");
    return e;
  }).filter(e => e.stato === "da_verificare").sort((a,b) => ordine[a.tipo] - ordine[b.tipo]);
  let nuovo = documento;
  let daChiudere = false;
  const applicati: string[] = [], sospesi: EsitoRicostruzioneTavola["sospesi"] = [];
  for (const e of elementi) {
    try {
      const strutturale = ["muro", "porta", "finestra"].includes(e.tipo);
      if (!strutturale && daChiudere) { nuovo = chiudiLocaliTavola(nuovo, livelloId); daChiudere = false; }
      const prova = esaminaPropostaTavola(nuovo, livelloId, e.id, "inserito", scalaIndicativa, undefined, false);
      const esito = validaPlanimetria(prova);
      if (esito.ok === false) throw new Error(esito.errori[0]);
      nuovo = prova;
      if (strutturale) daChiudere = true;
      applicati.push(e.id);
    } catch (errore) {
      sospesi.push({ id: e.id, motivo: errore instanceof Error ? errore.message : "Elemento non applicabile alla geometria attuale." });
    }
  }
  if (daChiudere) nuovo = chiudiLocaliTavola(nuovo, livelloId);
  const risultante = nuovo.livelli.find(l => l.id === livelloId)!;
  const avvisi: string[] = [], criticita: string[] = [];
  const preesistenti = new Set(piano.fatto.locali.map(l=>l.id));
  const generati = risultante.fatto.locali.filter(l=>!l.aperto && !preesistenti.has(l.id));
  const areaFoglio = piano.ricalco.larghezzaCm ** 2 * piano.ricalco.proporzione;
  const microLocali = generati.filter(l=>areaPoligono(l.contorno) < areaFoglio * .002);
  // I contorni larghi pochi centimetri non diventano stanze, ma qui contano: dicono che arredi e tratteggi sono stati letti come pareti.
  const scartati = ricostruisciLocali(risultante.fatto.muri).length - spaziAbitabili(risultante.fatto.muri).length;
  const contorni = generati.length + scartati, piccoli = microLocali.length + scartati;
  if (piccoli > contorni / 2) avvisi.push(
    "Molti contorni sono piccoli rispetto al foglio. Confrontali con la tavola: potrebbero rappresentare arredi anziché stanze.");
  if (contorni > 24 && piccoli > contorni / 2) criticita.push(
    "La ricostruzione produce molti piccoli contorni: potrebbero essere arredi o tratteggi scambiati per pareti. Deseleziona i falsi muri prima di applicare.");
  if (generati.some((a,i)=>generati.slice(i+1).some(b=>interniSovrapposti(a.contorno,b.contorno)))) criticita.push(
    "Alcuni nuovi locali si sovrappongono. Verifica le pareti selezionate e i contorni prima di applicare.");
  if (!generati.length && elementi.some(e=>e.tipo==="muro")) avvisi.push(
    "Le pareti selezionate non chiudono nuovi ambienti. Controlla giunzioni e aperture: il modello è parziale.");
  const nomiInterni = elementi.filter(e=>e.tipo==="locale" && e.nome && !/terraz|balcon|porch|terrace|portico/i.test(e.nome));
  if (nomiInterni.length > risultante.fatto.locali.filter(l=>!l.aperto).length) avvisi.push(
    "Sono state lette più etichette che ambienti chiusi. Alcuni locali non sono ancora ricostruiti.");
  return { documento: nuovo, applicati, sospesi, scalaIndicativa: !piano.ricalco.calibrata,
    stanzeChiuse: risultante.fatto.locali.filter(l => !l.aperto).length - piano.fatto.locali.filter(l => !l.aperto).length,
    avvisi, criticita, applicabile: !!applicati.length && !criticita.length };
}

/** Descrizioni qualitative dell'evidenza, senza punteggi di accuratezza inventati. */
export function evidenzaLetturaTavola(e: ElementoLetturaTavola): string {
  if (e.id.includes("-traccia-")) return "Traccia inserita dall’operatore";
  if (e.puntoTrascritto) return "Superficie trascritta dall’operatore";
  if (e.tipo === "terrazzo") return "Possibile spazio esterno: contorno da confrontare";
  if (e.tipo === "superficie") return "Valore con unità esplicita letto sulla tavola";
  if (e.tipo === "locale") return "Etichetta OCR: posizione e destinazione da confrontare";
  return "Indizio grafico: estremi, spessore e tipo da confrontare";
}
