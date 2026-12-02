import { creaLavorazioniDaFontiPos, type SelezioneFontePos } from "./proposteLavorazioniPos";
import { chiaviFontiLavorazionePos, chiaveVoceComputoPos, chiaveDescrizioneAccorpamentoPos, normalizzaFontiSchedaPos, testoIntegraleVoceComputoPos } from "../../../supabase/functions/_shared/posFontiScheda";
import type { Lavorazione } from "../../../supabase/functions/_shared/posModello";
import { suggerisciSchedePos } from "../../../supabase/functions/_shared/posSchedeStandard";

/** Equivalence is deliberately narrow: no semantic merge, no quantities added together. */
export function verificaAccorpamentoPos(selezioni: SelezioneFontePos[], lavorazioni: Lavorazione[], ditte: string[]): { errore: string | null } {
  if (selezioni.length < 2 || selezioni.length > 20)
    return { errore: "Seleziona da 2 a 20 voci per una scheda accorpata. Puoi sempre inserirle come schede separate." };
  const usate = new Set(lavorazioni.flatMap(chiaviFontiLavorazionePos));
  const viste = new Set<string>();
  const prima = selezioni[0], documento = prima.voce.computo;
  if (!documento) return { errore: "Accorpa solo voci dello stesso computo. Le fasi restano separate." };
  let testoComune: string | null | undefined, capitoloComune: string | null | undefined;
  for (const s of selezioni) {
    const c = s.voce.computo, v = c?.voci[0];
    if (s.voce.faseId || !c || c.id !== documento.id || c.voci.length !== 1 || !v?.id
      || s.voce.chiave !== chiaveVoceComputoPos(c.id, v.id))
      return { errore: "Accorpa solo voci dello stesso computo. Le fasi restano separate." };
    if (viste.has(s.voce.chiave) || usate.has(s.voce.chiave))
      return { errore: "Una fonte è ripetuta o già nel POS. Rivedi la selezione prima di accorpare." };
    viste.add(s.voce.chiave);
    if (!s.assegnazione || s.assegnazione !== prima.assegnazione
      || (s.assegnazione !== "diretto" && (!s.assegnazione.startsWith("ditta:") || !ditte.includes(s.assegnazione.slice(6)))))
      return { errore: "Le voci accorpate devono essere assegnate alla stessa impresa disponibile." };
    if (v.capitolo.length >= 180) return { errore: "Capitolo potenzialmente incompleto: mantieni schede separate." };
    const testo = testoIntegraleVoceComputoPos(v);
    if (testo === null || v.descrizione_integrale === undefined) return { errore: "Descrizione incompleta o oltre il limite: rileggi la voce prima di inserirla nel POS." };
    const chiave = chiaveDescrizioneAccorpamentoPos(testo), capitolo = chiaveDescrizioneAccorpamentoPos(v.capitolo);
    if ((testoComune !== undefined && testoComune !== chiave) || (capitoloComune !== undefined && capitoloComune !== capitolo))
      return { errore: "Le descrizioni integrali o i capitoli differiscono. Mantieni schede separate." };
    testoComune = chiave; capitoloComune = capitolo;
    const proposte = suggerisciSchedePos(testo);
    if (proposte.length !== 1 || !s.standardId || s.standardId !== prima.standardId || proposte[0].id !== s.standardId)
      return { errore: "Accorpa solo voci equivalenti con un unico modello suggerito comune. Le scelte ambigue restano separate." };
  }
  return { errore: null };
}

export interface ContestoAccorpamentoPos { titolo: string; fase: string; zona: string; modalita: string; confermato: boolean }

export function creaAccorpamentoPos(selezioni: SelezioneFontePos[], lavorazioni: Lavorazione[], ditte: string[], contesto: ContestoAccorpamentoPos): Lavorazione {
  const { errore } = verificaAccorpamentoPos(selezioni, lavorazioni, ditte);
  if (errore) throw new Error(errore);
  if (!contesto.titolo.trim() || contesto.titolo.length > 200)
    throw new Error("Indica un titolo per la scheda accorpata, entro 200 caratteri.");
  const [base] = creaLavorazioniDaFontiPos([selezioni[0]], lavorazioni, ditte, true);
  const fonte = selezioni[0].voce.computo!;
  const fonti = normalizzaFontiSchedaPos({
    ...base.fonti_scheda,
    computo: { ...fonte, voci: selezioni.flatMap(s => structuredClone(s.voce.computo!.voci)) },
    accorpamento: { versione: 1, fase: contesto.fase, zona: contesto.zona, modalita: contesto.modalita, confermato: contesto.confermato },
  });
  // The declared execution context supplements the standard; it never validates its contents.
  return { ...base, titolo: contesto.titolo.trim(), verificata: false, origine: "modello", fonti_scheda: fonti,
    modalita: [base.modalita, `Contesto dichiarato per l’accorpamento: fase ${contesto.fase.trim()} · zona ${contesto.zona.trim()} · ${contesto.modalita.trim()}`].filter(Boolean).join("\n\n") };
}
