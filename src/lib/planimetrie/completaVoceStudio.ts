import type { Livello, MisuraLavorazione, Planimetria, PrezzoVocePlanimetria, Proposta } from "../../../shared/planimetrie/modello";
import type { AmbitoComputoImpianti, RigaStudio } from "./studioImmobiliare";

type Unita = RigaStudio["unita"];
export type RiscontroVoce = { quantita: number; motivo: string };
export type ScelteVoce = { misura?: RiscontroVoce | null; prezzo?: PrezzoVocePlanimetria | null };

/** PostgreSQL jsonb può riordinare le proprietà tra il salvataggio e la riapertura. */
function impronta(valore: unknown) {
  const testo = JSON.stringify(valore, (_k, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  let h = 2166136261;
  for (let i = 0; i < testo.length; i++) h = Math.imul(h ^ testo.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function firmaGeometriaComputo(livello: Livello, proposta: Proposta) {
  const { misureLavorazioni, prezziLavorazioni, forniturePavimenti, pacchettiLocali, dimensionamentoCasa, nome, ...geometria } = proposta;
  return impronta([livello.fatto, geometria, livello.tetto, livello.riscontroScala, livello.ricalco?.calibrata]);
}

export function chiaveMisuraStudio(riga: RigaStudio, modo: AmbitoComputoImpianti) {
  return riga.id.startsWith("impianto-") || riga.id.includes("-radiante-") ? modo + ":" + riga.id : riga.id;
}

export function firmaMisuraStudio(r: RigaStudio, geometria: string) {
  return geometria + "-" + impronta([r.id, r.unita, r.quantita, r.quantitaIndicativa, r.criterio]);
}

export function misuraStrutturaleBloccata(r: RigaStudio) {
  // Le opere edilizie mantengono dati, fonte e riscontri nella propria scheda.
  // Un override della sola quantità non può soddisfare il ciclo tecnico.
  return !!r.quantificazioneSospesa && (r.id.startsWith("opera-") || /riscontro (strutturale|della funzione)/i.test(r.criterio));
}

export function applicaRiscontroStudio(r: RigaStudio, m: MisuraLavorazione | undefined, geometria: string): RigaStudio {
  if (!m || m.unita !== r.unita || misuraStrutturaleBloccata(r)) return r;
  const firma = firmaMisuraStudio(r, geometria);
  if (firma !== m.firma) return { ...r, criterio: r.criterio + " · Misura manuale precedente da riesaminare dopo le modifiche.", riscontroScaduto: true };
  return { ...r, quantita: m.quantita, quantitaIndicativa: r.quantitaIndicativa ?? (r.stimata ? r.quantita ?? undefined : undefined),
    quantificazioneSospesa: false, stimata: false, criterio: "Misura confermata · " + m.motivo, chiave: undefined, misuraConfermata: m };
}

function quantitaValida(n: number, unita: Unita) {
  return Number.isFinite(n) && n >= 0 && n <= 1e12 && (unita !== "cad" || Number.isSafeInteger(n));
}

/** La riga deve provenire dal computo geometrico della stessa versione, prima dell'applicazione dei riscontri. */
export function aggiornaVoceStudio(doc: Planimetria, variante: string, modo: AmbitoComputoImpianti, r: RigaStudio, scelte: ScelteVoce) {
  const piano = doc.livelli.find(l => l.id === r.livelloId);
  const p = piano?.proposte.find(p => p.id === variante);
  if (!p || !piano) throw new Error("La proposta non è disponibile.");
  const nuovo = { ...p };
  if (scelte.misura !== undefined) {
    const chiave = chiaveMisuraStudio(r, modo);
    nuovo.misureLavorazioni = { ...p.misureLavorazioni };
    const misura = scelte.misura;
    if (misura === null) delete nuovo.misureLavorazioni[chiave];
    else {
      if (misuraStrutturaleBloccata(r)) throw new Error(r.id.startsWith("opera-") ? "Completa i dati e i riscontri tecnici nella scheda dell’intervento edilizio." : "Completa il riscontro tecnico della parete nel fascicolo.");
      if (!quantitaValida(misura.quantita, r.unita) || !misura.motivo.trim() || misura.motivo.length > 500) throw new Error("Inserisci una quantità valida e indica la fonte della misura.");
      nuovo.misureLavorazioni[chiave] = { quantita: misura.quantita, motivo: misura.motivo.trim(), unita: r.unita,
        firma: firmaMisuraStudio(r, firmaGeometriaComputo(piano, p)) };
    }
  }
  if (scelte.prezzo !== undefined) {
    if (r.pavimento?.cambiato) throw new Error("Conferma prima il nuovo materiale in Pavimenti · fornitura, posa e budget.");
    nuovo.prezziLavorazioni = { ...p.prezziLavorazioni };
    if (!scelte.prezzo) delete nuovo.prezziLavorazioni[r.id];
    else {
      const prezzo = scelte.prezzo;
      if (prezzo.unita !== r.unita || !Number.isFinite(prezzo.importo) || prezzo.importo < 0 || !prezzo.fonte.trim()) throw new Error("Il prezzo richiede una fonte e la stessa unità di misura della voce.");
      nuovo.prezziLavorazioni[r.id] = { ...prezzo };
    }
  }
  return { ...doc, livelli: doc.livelli.map(l => l === piano ? { ...l, proposte: l.proposte.map(v => v === p ? nuovo : v) } : l) };
}
