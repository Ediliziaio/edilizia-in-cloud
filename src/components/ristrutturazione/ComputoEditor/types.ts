import { progressioneIniziale, type ProgressioneVoce } from "@/lib/preventivi/progressioneVoce";
import type { ProvenienzaPrezzo } from "@/lib/preventivi/provenienzaPrezzo";
/**
 * Tipi condivisi del Computo Editor (Fase 3 — il cuore del verticale).
 *
 * Il computo è gestito client-side come `RstComputoVoce[]` controllato; le righe
 * "draft" (non ancora salvate) hanno un id generato client-side (`crypto.randomUUID`)
 * così React può tracciarle via `key` senza scrivere stato in effect/render.
 */
import type { RstComputoVoce, RstUnitaMisura } from "@/types/ristrutturazione";

/**
 * Payload ritornato da `AddVocePicker.onPick`. Rappresenta una voce "sorgente"
 * (da listino lavorazioni / prodotti / manodopera) o una voce libera, pronta per
 * essere materializzata in una `RstComputoVoce` dal contenitore.
 */
export interface PickedVoce {
  progressione_dati?:ProgressioneVoce|null;
  provenienza_prezzo?:ProvenienzaPrezzo|null;
  descrizione: string;
  unita_misura: RstUnitaMisura;
  /** Unità della sorgente, prima dell'adattamento ai moduli legacy. */
  unita_originale?: string | null;
  sourceUnit?: string | null;
  prezzo_unitario: number;
  costo_materiali: number;
  costo_manodopera: number;
  /** Capitolo suggerito dalla sorgente (es. capitolo del listino). */
  capitolo_nome?: string;
  /** Id della voce di listino lavorazioni d'origine (tracciabilità prezzi). */
  listino_voce_id?: string | null;
  /** Prezzario regionale d'origine (citazione base d'asta). NULL/assente = voce libera. */
  fonte?: string | null;
  codice_tariffa?: string | null;
  /** Prodotto del listino prodotti da cui viene la riga (article_families.id). Assente = voce di lavorazione, manodopera o libera. */
  famiglia_id?: string | null;
  /** Foto del prodotto, copiata dal listino alla scelta. Assente = niente foto. */
  immagine_url?: string | null;
  /** Descrizione del prodotto, copiata dal listino alla scelta. Assente = niente descrizione. */
  descrizione_estesa?: string | null;
  /** Quantità scritta nel selettore (la superficie di un prodotto al mq). Assente = 1. */
  quantita?: number|null;
}

/** Sorgente di una voce nel picker (per badge + raggruppamento). */
export type VoceSource = "lavorazione" | "prodotto" | "manodopera" | "libera" | "prezzario";

/**
 * Materializza una `PickedVoce` in una riga di computo completa con un id draft.
 * `quantita` parte da quella scritta nel selettore, altrimenti da 1 (UX: una voce
 * appena aggiunta è subito "computabile").
 * NB: `crypto.randomUUID()` è chiamato SOLO da event handler, mai in render.
 */
export function pickedToComputoVoce(
  picked: PickedVoce,
  opts: { progetto_id: string; company_id: string; capitolo_nome: string; ordine: number },
): RstComputoVoce {
  const quantita=picked.quantita===undefined?1:picked.quantita;
  const costo=(picked.costo_materiali??0)+(picked.costo_manodopera??0);
  const progressione=picked.progressione_dati??progressioneIniziale({quantita,vendita:picked.prezzo_unitario>0?picked.prezzo_unitario:null,costo:costo>0?costo:null});
  return {
    progressione_dati:progressione,provenienza_prezzo:picked.provenienza_prezzo??null,
    id: typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `draft-${opts.ordine}-${Math.round(performance.now())}`,
    progetto_id: opts.progetto_id,
    company_id: opts.company_id,
    capitolo_nome: opts.capitolo_nome,
    descrizione: picked.descrizione,
    unita_misura: picked.unita_misura,
    quantita,
    prezzo_unitario: progressione.vendita.stato==='da_definire'?null:picked.prezzo_unitario,
    costo_materiali: progressione.costo?.stato==='da_definire'?null:picked.costo_materiali,
    costo_manodopera: progressione.costo?.stato==='da_definire'?null:picked.costo_manodopera,
    sconto_pct: 0,
    importo: 0,
    margine_eur: 0,
    margine_pct: 0,
    listino_voce_id: picked.listino_voce_id ?? null,
    fonte: picked.fonte ?? null,
    famiglia_id: picked.famiglia_id ?? null,
    immagine_url: picked.immagine_url ?? null,
    descrizione_estesa: picked.descrizione_estesa ?? null,
    ordine: opts.ordine,
  };
}

/** Genera un id draft per una nuova riga/capitolo (solo da event handler). */
export function newDraftId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `draft-${Math.round(performance.now())}-${Math.round(performance.now() % 1000)}`;
}
