import { supabase } from "@/integrations/supabase/client";
import type { DatiRegistrazione } from "@/hooks/usePrimaNota";

export interface PossibileDuplicato {
  id: string;
  description: string;
  amount: number;
  entry_date: string;
  is_auto: boolean;
  auto_source: string | null;
  bank_transaction_id: string | null;
  updated_at: string;
  versione_hash: string;
}
export interface RichiestaRegistrazioneManuale {
  companyId: string;
  id: string;
  dati: DatiRegistrazione;
  impronta: string | null;
  conferma: boolean;
}
export interface VerificaRegistrazioneManuale {
  esito: "anteprima" | "da_verificare";
  candidati: PossibileDuplicato[];
  impronta: string;
  replayed: false;
}
export interface RegistrazioneManualeCreata {
  esito: "creata" | "gia_registrata";
  id: string;
  invoice_id: string | null;
  replayed: boolean;
}
export type EsitoRegistrazioneManuale = VerificaRegistrazioneManuale | RegistrazioneManualeCreata;

export class ErroreRegistrazioneManuale extends Error {
  constructor(message: string, public readonly definitivo = false, public readonly code?: string) {
    super(message);
    this.name = "ErroreRegistrazioneManuale";
  }
}
const oggetto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const testo = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const nullable = (v: unknown): v is string | null => v === null || typeof v === "string";

/** Una risposta incompleta dopo un invio non certifica un mancato salvataggio. */
export function leggiEsitoRegistrazioneManuale(value: unknown): EsitoRegistrazioneManuale {
  if (oggetto(value)) {
    if ((value.esito === "creata" || value.esito === "gia_registrata") && testo(value.id) &&
      nullable(value.invoice_id) && typeof value.replayed === "boolean") {
      return { esito: value.esito, id: value.id, invoice_id: value.invoice_id, replayed: value.replayed };
    }
    if ((value.esito === "anteprima" || value.esito === "da_verificare") && testo(value.impronta) &&
      value.replayed === false && Array.isArray(value.candidati) && value.candidati.length <= 50) {
      const candidati = value.candidati.map((r: unknown): PossibileDuplicato => {
        if (!oggetto(r) || !testo(r.id) || typeof r.description !== "string" ||
          typeof r.amount !== "number" || !Number.isFinite(r.amount) || !testo(r.entry_date) ||
          typeof r.is_auto !== "boolean" || !nullable(r.auto_source) || !nullable(r.bank_transaction_id) ||
          !testo(r.updated_at) || !testo(r.versione_hash)) throw new ErroreRegistrazioneManuale("Risposta di verifica non valida");
        return { id: r.id, description: r.description, amount: r.amount, entry_date: r.entry_date,
          is_auto: r.is_auto, auto_source: r.auto_source, bank_transaction_id: r.bank_transaction_id,
          updated_at: r.updated_at, versione_hash: r.versione_hash };
      });
      if (new Set(candidati.map(r => r.id)).size !== candidati.length) throw new ErroreRegistrazioneManuale("Candidati duplicati nella risposta");
      return { esito: value.esito, candidati, impronta: value.impronta, replayed: false };
    }
  }
  throw new ErroreRegistrazioneManuale("Risposta del server non riconosciuta");
}
interface ArgomentiRpc {
  p_company: string; p_request: string; p_dati: DatiRegistrazione;
  p_impronta: string | null; p_conferma: boolean; p_anteprima: boolean;
}
// Contratto puntuale in attesa dei tipi generati. Il JSON ricevuto viene comunque validato.
const db = supabase as unknown as { rpc: (nome: "prima_nota_registra_manuale" | "authorization_ledger_register", args: ArgomentiRpc) => PromiseLike<{ data: unknown; error: unknown }> };

export async function inviaRegistrazioneManuale(richiesta: RichiestaRegistrazioneManuale, anteprima = false, scoped = false): Promise<EsitoRegistrazioneManuale> {
  let risposta: { data: unknown; error: unknown };
  try {
    risposta = await db.rpc(scoped ? "authorization_ledger_register" : "prima_nota_registra_manuale", {
      p_company: richiesta.companyId, p_request: richiesta.id, p_dati: richiesta.dati,
      p_impronta: richiesta.impronta, p_conferma: richiesta.conferma, p_anteprima: anteprima,
    });
  } catch (error) {
    throw new ErroreRegistrazioneManuale(error instanceof Error ? error.message : "Risposta non disponibile");
  }
  if (risposta.error) {
    const error = risposta.error;
    const code = oggetto(error) && typeof error.code === "string" ? error.code : undefined;
    // Il rifiuto SQL di questa chiamata non prova il fallimento di un invio precedente con risposta persa.
    const definitivo = !!code && (/^(22|23|42|P0|PT)[A-Z0-9]{3}$/.test(code) || code === "PGRST202");
    throw new ErroreRegistrazioneManuale(oggetto(error) && typeof error.message === "string" ? error.message : "Registrazione non disponibile", definitivo, code);
  }
  const esito = leggiEsitoRegistrazioneManuale(risposta.data);
  if (anteprima && esito.esito !== "anteprima") throw new ErroreRegistrazioneManuale("Anteprima del server non valida");
  if (!anteprima && esito.esito === "anteprima") throw new ErroreRegistrazioneManuale("Ricevuta del server non valida");
  return esito;
}
