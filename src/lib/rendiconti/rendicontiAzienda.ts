/**
 * Rendiconti giornalieri di TUTTE le commesse dell'azienda (29/11/2026): Commesse → Rapportini →
 * Rendiconti. Due letture: la vista `v_rendiconti_giornalieri` (per azienda e intervallo di date) e
 * `orders_visibili` per il nome del cantiere e del committente. Le commesse cancellate non si mostrano.
 */
import { supabase } from "@/integrations/supabase/client";
import { rispettaFatturazione, type FiltroFatturazione } from "./riepilogoCommittenti";
import { COLONNE_TESTATA, leggiTestata, type RendicontoGiornaliero, type StatoRendiconto } from "./rendicontiGiornalieri";

export type RendicontoAzienda = RendicontoGiornaliero & {
  commessa_nome: string;
  commessa_codice: string | null;
  committente_id: string | null;
  committente_nome: string;
};

export const SENZA_COMMITTENTE = "Senza committente";

interface CommessaMinima {
  id: string; order_code?: string | null; client_name?: string | null; client_company?: string | null;
  description?: string | null; customer_id?: string | null; deleted_at?: string | null;
}

/** La scheda del committente (`orders.customer_id` → profiles): sulle commesse il nome del cliente è spesso vuoto. */
export interface ProfiloCommittente { id: string; first_name?: string | null; last_name?: string | null; business_name?: string | null }

const pulito = (x: string | null | undefined) => (x ?? "").trim();

/**
 * Aggiunge cantiere e committente a un rendiconto; null se la commessa è cancellata o non visibile.
 * Committente: ragione sociale della scheda, poi l'azienda scritta sulla commessa, poi nome e cognome
 * della scheda, poi il nome scritto sulla commessa. Cantiere: come nei rapportini (`nomeCantiere`).
 */
export function arricchisciRendiconto(r: RendicontoGiornaliero, commessa: CommessaMinima | undefined, profilo?: ProfiloCommittente): RendicontoAzienda | null {
  if (!commessa || commessa.deleted_at) return null;
  const codice = pulito(commessa.order_code) || null;
  const persona = [pulito(profilo?.first_name), pulito(profilo?.last_name)].filter(Boolean).join(" ");
  const committente = pulito(profilo?.business_name) || pulito(commessa.client_company) || persona || pulito(commessa.client_name);
  return {
    ...r,
    commessa_nome: pulito(commessa.client_name) || pulito(commessa.description) || codice || "Commessa",
    commessa_codice: codice,
    committente_id: commessa.customer_id ?? null,
    committente_nome: committente || SENZA_COMMITTENTE,
  };
}

/** `fatturazione`: a che punto è col committente (bozza, da mettere nel SAL, nel SAL da fatturare, fatturato). */
export interface FiltriRendicontiAzienda {
  cantiere: string; committente: string; stato: "" | StatoRendiconto; fatturazione: "" | FiltroFatturazione;
  /** «trasporti» = il rendiconto ha almeno una riga di trasporto; «lavori» = nessuna. */
  tipo: "" | "lavori" | "trasporti";
  cerca: string;
}
export const FILTRI_AZIENDA_VUOTI: FiltriRendicontiAzienda = { cantiere: "", committente: "", stato: "", fatturazione: "", tipo: "", cerca: "" };

/** `committente` è l'id cliente, o il nome quando il cliente non ha scheda (stessa chiave di `chiaveCommittente`). */
export const chiaveCommittente = (r: Pick<RendicontoAzienda, "committente_id" | "committente_nome">) => r.committente_id ?? `nome:${r.committente_nome}`;

export function filtraRendicontiAzienda(righe: readonly RendicontoAzienda[], f: FiltriRendicontiAzienda): RendicontoAzienda[] {
  const parole = f.cerca.trim().toLocaleLowerCase("it").split(/\s+/).filter(Boolean);
  return righe.filter((r) => {
    if (f.cantiere && r.order_id !== f.cantiere) return false;
    if (f.committente && chiaveCommittente(r) !== f.committente) return false;
    if (f.stato && r.stato !== f.stato) return false;
    if (f.fatturazione && !rispettaFatturazione(r, f.fatturazione)) return false;
    if (f.tipo && (r.n_trasporti > 0) !== (f.tipo === "trasporti")) return false;
    if (parole.length) {
      const testo = [r.commessa_nome, r.commessa_codice, r.committente_nome, r.descrizione_lavori, r.note, `n. ${r.numero}`]
        .filter(Boolean).join(" ").toLocaleLowerCase("it");
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    return true;
  });
}

type Esito<T> = PromiseLike<{ data: T | null; error: unknown }>;
interface Q {
  select: (c: string) => Q; eq: (c: string, v: string) => Q; gte: (c: string, v: string) => Q; lte: (c: string, v: string) => Q;
  in: (c: string, v: string[]) => Q; order: (c: string, o?: { ascending: boolean }) => Q; range: (da: number, a: number) => Q; then: Esito<unknown[]>["then"];
}
const db = supabase as unknown as { from: (t: string) => Q };

const BLOCCO = 150;
/** PostgREST restituisce al massimo 1000 righe per richiesta: si legge a pagine, o i più vecchi spariscono in silenzio. */
const PAGINA = 1000;

export async function elencoRendicontiAzienda(companyId: string, da: string | null, a: string | null): Promise<RendicontoAzienda[]> {
  const grezze: Array<Record<string, unknown>> = [];
  for (let da0 = 0; ; da0 += PAGINA) {
    let q = db.from("v_rendiconti_giornalieri").select(COLONNE_TESTATA).eq("company_id", companyId);
    if (da) q = q.gte("data", da);
    if (a) q = q.lte("data", a);
    // id in coda: l'ordine deve essere stabile fra una pagina e l'altra.
    const lettura = await (q.order("data", { ascending: false }).order("numero", { ascending: false }).order("id", { ascending: true })
      .range(da0, da0 + PAGINA - 1) as unknown as Esito<Array<Record<string, unknown>>>);
    if (lettura.error) throw lettura.error;
    const pagina = lettura.data ?? [];
    grezze.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  const testate = grezze.map(leggiTestata);
  const ids = [...new Set(testate.map((t) => t.order_id))];
  const commesse = new Map<string, CommessaMinima>();
  for (let i = 0; i < ids.length; i += BLOCCO) {
    const { data, error } = await (db.from("orders_visibili").select("id, order_code, client_name, client_company, description, customer_id, deleted_at")
      .in("id", ids.slice(i, i + BLOCCO)) as unknown as Esito<CommessaMinima[]>);
    if (error) throw error;
    for (const c of data ?? []) commesse.set(c.id, c);
  }
  // Le schede dei committenti: chi non può leggerle (RLS) vede il nome scritto sulla commessa, la pagina non si ferma.
  const clienti = [...new Set([...commesse.values()].map((c) => c.customer_id).filter((x): x is string => !!x))];
  const profili = new Map<string, ProfiloCommittente>();
  for (let i = 0; i < clienti.length; i += BLOCCO) {
    const { data, error } = await (db.from("profiles").select("id, first_name, last_name, business_name")
      .in("id", clienti.slice(i, i + BLOCCO)) as unknown as Esito<ProfiloCommittente[]>);
    if (error) break;
    for (const p of data ?? []) profili.set(p.id, p);
  }
  return testate.flatMap((t) => {
    const c = commesse.get(t.order_id);
    const r = arricchisciRendiconto(t, c, c?.customer_id ? profili.get(c.customer_id) : undefined);
    return r ? [r] : [];
  });
}
