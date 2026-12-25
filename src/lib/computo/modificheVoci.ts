// Le modifiche alle voci del computo: quella scritta a mano nella riga e quelle fatte su più voci insieme (25/12/2026).
// Qui si cambiano solo i dati scritti (prezzo, aliquota, capitolo); quantità e importi li calcola sempre `calcolaVoce`.
import { aggiornaProgressioneDaValore } from "@/lib/preventivi/progressioneVoce";
import { arrotondaDecimale, calcolaVoce, ePercentuale, misuraSenzaCollegamento, numeroEditor, type VoceEditor } from "./editorNativo";

export const CAPITOLO_BASE = "Opere edili";
export const MAX_VOCI_COMPUTO = 5000;
export const capitoloDi = (voce: Pick<VoceEditor, "capitolo">) => voce.capitolo.trim() || CAPITOLO_BASE;

/** Il sottocapitolo di una voce: categoria e sottocategoria. */
export const percorsoVoce = (voce: VoceEditor) => [voce.categoria?.trim(), voce.sottocategoria?.trim()].filter(Boolean).join(" › ");
export const senzaPrezzo = (voce: VoceEditor) => !voce.daQuantificare && !voce.prezzo.trim();

export function aggiornaVoceManuale(voce: VoceEditor, patch: Partial<VoceEditor>): VoceEditor {
  const prezzoModificato = patch.prezzo !== undefined && numeroEditor(patch.prezzo) !== numeroEditor(voce.prezzo);
  return {
    ...voce,
    // Un prezzo ritoccato a mano non è più quello verificato: la verifica registrata cade con la fonte.
    ...(prezzoModificato ? { fonte: numeroEditor(patch.prezzo!) === null ? "" : "Prezzo inserito manualmente", verifica: undefined, ...(voce.provenienza_prezzo ? { provenienza_prezzo: { ...voce.provenienza_prezzo, manualOverride: true } } : {}) } : {}),
    ...patch,
    progressione_dati: patch.progressione_dati ?? (patch.prezzo !== undefined ? aggiornaProgressioneDaValore(voce.progressione_dati, "vendita", patch.prezzo)
      : patch.quantita !== undefined ? aggiornaProgressioneDaValore(voce.progressione_dati, "quantita", patch.quantita)
        : patch.misure !== undefined ? aggiornaProgressioneDaValore(voce.progressione_dati, "quantita", calcolaVoce({ ...voce, ...patch }).quantita) : voce.progressione_dati),
  };
}

export type AzioneInBlocco =
  | { tipo: "sconto" | "aumento" | "ricarico"; percentuale: number }
  | { tipo: "iva"; aliquota: string }
  | { tipo: "capitolo"; capitolo: string }
  | { tipo: "duplica" } | { tipo: "elimina" };

export type EsitoInBlocco = { voci: VoceEditor[]; toccate: number; saltate: number };

/** Il prezzo nuovo di una voce, o `null` se quella voce non va toccata. */
function prezzoNuovo(voce: VoceEditor, azione: Extract<AzioneInBlocco, { percentuale: number }>): number | null {
  const prezzo = numeroEditor(voce.prezzo);
  // Con l'unità «%» il prezzo è una percentuale, non euro. Gli oneri della sicurezza non si scontano.
  if (ePercentuale(voce.unita) || (azione.tipo === "sconto" && voce.sicurezza)) return null;
  if (azione.tipo === "ricarico") {
    const costo = numeroEditor(voce.costo ?? "");
    return costo !== null && costo > 0 ? arrotondaDecimale(costo * (1 + azione.percentuale / 100)) : null;
  }
  if (prezzo === null || prezzo <= 0) return null;
  return arrotondaDecimale(prezzo * (1 + (azione.tipo === "sconto" ? -1 : 1) * azione.percentuale / 100));
}

export function applicaInBlocco(voci: readonly VoceEditor[], scelte: ReadonlySet<string>, azione: AzioneInBlocco): EsitoInBlocco {
  const quante = voci.reduce((n, v) => n + (scelte.has(v.id) ? 1 : 0), 0);
  if (azione.tipo === "elimina") return { voci: voci.filter((v) => !scelte.has(v.id)), toccate: quante, saltate: 0 };
  if (azione.tipo === "duplica") {
    return { toccate: quante, saltate: 0, voci: voci.flatMap((v) => scelte.has(v.id)
      ? [v, { ...v, id: crypto.randomUUID(), misure: v.misure.map((m) => ({ ...misuraSenzaCollegamento(m), id: crypto.randomUUID() })) }] : [v]) };
  }
  if (azione.tipo === "capitolo") {
    // Le voci si spostano davvero in fondo al capitolo scelto: i capitoli sono nell'ordine in cui compaiono le loro
    // voci, e cambiando solo il nome un capitolo potrebbe saltare davanti agli altri.
    const daSpostare = voci.filter((v) => scelte.has(v.id) && capitoloDi(v) !== azione.capitolo);
    const ids = new Set(daSpostare.map((v) => v.id));
    const ferme = voci.filter((v) => !ids.has(v.id));
    const spostate = daSpostare.map((v) => ({ ...v, capitolo: azione.capitolo, categoria: "", sottocategoria: "" }));
    const ultima = ferme.reduce((n, v, i) => (capitoloDi(v) === azione.capitolo ? i + 1 : n), -1);
    const dove = ultima < 0 ? ferme.length : ultima;
    return { voci: [...ferme.slice(0, dove), ...spostate, ...ferme.slice(dove)], toccate: spostate.length, saltate: quante - spostate.length };
  }
  let toccate = 0;
  const nuove = voci.map((v) => {
    if (!scelte.has(v.id)) return v;
    if (azione.tipo === "iva") { toccate++; return { ...v, iva: azione.aliquota || undefined }; }
    const prezzo = prezzoNuovo(v, azione);
    if (prezzo === null) return v;
    toccate++;
    return aggiornaVoceManuale(v, { prezzo: String(prezzo).replace(".", ",") });
  });
  return { voci: nuove, toccate, saltate: quante - toccate };
}
