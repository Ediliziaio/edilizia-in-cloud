/**
 * Rendiconti giornalieri di TUTTE le commesse dell'azienda (29/11/2026): Commesse → Rapportini →
 * Rendiconti. Due letture: la vista `v_rendiconti_giornalieri` (per azienda e intervallo di date) e
 * `orders_visibili` per il nome del cantiere e del committente. Le commesse cancellate non si mostrano.
 */
import { codiceAccanto, nomeCommessa, nomeCommittente } from "@/lib/orders/rapportiniMese";
import { supabase } from "@/integrations/supabase/client";
import type { Ricontrollo } from "@/lib/orders/ricontrollo";
import { rispettaFatturazione, type FiltroFatturazione } from "./riepilogoCommittenti";
import { COLONNE_TESTATA, leggiTestata, type RendicontoGiornaliero, type StatoRendiconto } from "./rendicontiGiornalieri";

export type RendicontoAzienda = RendicontoGiornaliero & {
  commessa_nome: string;
  commessa_codice: string | null;
  committente_id: string | null;
  committente_nome: string;
  /** Righe confermate scritte direttamente sulla commessa, senza rendiconto del giorno: un giorno di una
   *  commessa fa una «giornata» (19/12/2026). Non si aprono nell'editor del giorno. */
  sciolte?: boolean;
  /** Confermato, poi cambiato da un altro e non ancora riguardato: il segno lo mette il database. */
  da_ricontrollare?: Ricontrollo | null;
};

/** Da controllare: ancora in bozza, oppure confermato e poi corretto da un altro. */
export const rendicontoDaControllare = (r: Pick<RendicontoAzienda, "stato" | "da_ricontrollare">) => r.stato === "bozza" || !!r.da_ricontrollare;

interface CommessaMinima {
  id: string; order_code?: string | null; client_name?: string | null; client_company?: string | null;
  description?: string | null; customer_id?: string | null; deleted_at?: string | null;
}

/** La scheda del committente (`orders.customer_id` → profiles): sulle commesse il nome del cliente è spesso vuoto. */
export interface ProfiloCommittente { id: string; first_name?: string | null; last_name?: string | null; business_name?: string | null }

/**
 * Aggiunge cantiere e committente a un rendiconto; null se la commessa è cancellata o non visibile.
 * Committente: ragione sociale della scheda, poi l'azienda scritta sulla commessa, poi nome e cognome
 * della scheda, poi il nome scritto sulla commessa. Cantiere: come nei rapportini (`nomeCantiere`).
 */
export function arricchisciRendiconto(r: RendicontoGiornaliero, commessa: CommessaMinima | undefined, profilo?: ProfiloCommittente): RendicontoAzienda | null {
  if (!commessa || commessa.deleted_at) return null;
  return {
    ...r,
    commessa_nome: nomeCommessa(commessa) || "Commessa",
    commessa_codice: codiceAccanto(commessa) || null,
    committente_id: commessa.customer_id ?? null,
    committente_nome: nomeCommittente(commessa, profilo),
  };
}

/** `fatturazione`: a che punto è col committente (bozza, da mettere nel SAL, nel SAL da fatturare, fatturato). */
export interface FiltriRendicontiAzienda {
  cantiere: string; committente: string; stato: "" | StatoRendiconto | "ricontrollo"; fatturazione: "" | FiltroFatturazione;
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
    // Un confermato da ricontrollare è «da controllare», non «controllato»: gli stessi conti dell'avanzamento.
    if (f.stato && (f.stato === "bozza" ? !rendicontoDaControllare(r) : f.stato === "ricontrollo" ? !r.da_ricontrollare : r.stato !== f.stato || (f.stato === "confermato" && !!r.da_ricontrollare))) return false;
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
  not: (c:string,op:string,v:null)=>Q;
  select: (c: string) => Q; eq: (c: string, v: string) => Q; is: (c: string, v: null) => Q; gte: (c: string, v: string) => Q; lte: (c: string, v: string) => Q;
  in: (c: string, v: string[]) => Q; order: (c: string, o?: { ascending: boolean }) => Q; range: (da: number, a: number) => Q; then: Esito<unknown[]>["then"];
}
const db = supabase as unknown as { from: (t: string) => Q };

const BLOCCO = 150;
/** PostgREST restituisce al massimo 1000 righe per richiesta: si legge a pagine, o i più vecchi spariscono in silenzio. */
const PAGINA = 1000;

/** Commessa e committente per un elenco di commesse: nome del cantiere e scheda del cliente. */
async function commesseEProfili(ids: string[]) {
  const commesse = new Map<string, CommessaMinima>();
  for (let i = 0; i < ids.length; i += BLOCCO) {
    const { data, error } = await (db.from("orders_visibili").select("id, order_code, client_name, client_company, description, customer_id, deleted_at")
      .in("id", ids.slice(i, i + BLOCCO)) as unknown as Esito<CommessaMinima[]>);
    if (error) throw error;
    for (const c of data ?? []) commesse.set(c.id, c);
  }
  const clienti = [...new Set([...commesse.values()].map((c) => c.customer_id).filter((x): x is string => !!x))];
  const profili = new Map<string, ProfiloCommittente>();
  for (let i = 0; i < clienti.length; i += BLOCCO) {
    const { data, error } = await (db.from("profiles").select("id, first_name, last_name, business_name")
      .in("id", clienti.slice(i, i + BLOCCO)) as unknown as Esito<ProfiloCommittente[]>);
    if (error) break;
    for (const p of data ?? []) profili.set(p.id, p);
  }
  return { commesse, profili };
}

export interface RigaSciolta { order_id: string; data: string; importo: number | null; prezzo_unitario: number | null; prezzo_a_mano?: boolean | null; categoria: string | null }

/** Le righe sciolte raggruppate per commessa e giorno, nella forma di un rendiconto del giorno confermato. */
export function giornateDaRigheSciolte(righe: readonly RigaSciolta[]): RendicontoGiornaliero[] {
  const m = new Map<string, RendicontoGiornaliero>();
  for (const r of righe) {
    const k = `${r.order_id}|${r.data}`;
    let g = m.get(k);
    if (!g) {
      g = { id: `sciolte:${k}`, order_id: r.order_id, data: r.data, numero: 0, stato: "confermato", descrizione_lavori: null, note: null,
        rapportino_id: null, righe: 0, totale: 0, senza_prezzo: 0, sal_id: null, sal_stato: null, rapportini: 0, rapportini_nuovi: 0,
        rapportini_ritirati: 0, n_manodopera: 0, n_mezzi: 0, n_trasporti: 0, n_materiali: 0, n_voci: 0 };
      m.set(k, g);
    }
    g.righe += 1;
    g.totale = Math.round((g.totale + (Number(r.importo) || 0)) * 100) / 100;
    if (r.prezzo_unitario == null || (r.prezzo_unitario === 0 && !r.prezzo_a_mano)) g.senza_prezzo += 1;
    const cat = r.categoria ?? "voce";
    if (cat === "manodopera") g.n_manodopera += 1;
    else if (cat === "mezzo") g.n_mezzi += 1;
    else if (cat === "trasporto") g.n_trasporti += 1;
    else if (cat === "materiale") g.n_materiali += 1;
    else g.n_voci += 1;
  }
  return [...m.values()];
}

/**
 * Le righe confermate e non ancora in un rendiconto di periodo scritte DIRETTAMENTE sulla commessa (senza
 * rendiconto del giorno). Il rendiconto di periodo (`appalto_sal_crea`) le prende tutte: senza questa
 * lettura «Da fatturare» diceva 1.908 € e il rendiconto ne conteneva 24.981 (Demo 2, 19/12/2026).
 */
export async function righeSciolteAzienda(companyId: string): Promise<RendicontoAzienda[]> {
  const grezze: RigaSciolta[] = [];
  for (let da0 = 0; ; da0 += PAGINA) {
    const lettura = await (db.from("appalto_rendiconto_righe_visibili").select("id, order_id, data, importo, prezzo_unitario, prezzo_a_mano, categoria")
      .eq("company_id", companyId).eq("stato", "confermata").is("sal_id", null).is("rendiconto_giornaliero_id", null)
      .order("id", { ascending: true }).range(da0, da0 + PAGINA - 1) as unknown as Esito<RigaSciolta[]>);
    if (lettura.error) throw lettura.error;
    const pagina = lettura.data ?? [];
    grezze.push(...pagina.filter((r) => r.order_id && r.data));
    if (pagina.length < PAGINA) break;
  }
  const giornate = giornateDaRigheSciolte(grezze);
  const { commesse, profili } = await commesseEProfili([...new Set(giornate.map((g) => g.order_id))]);
  return giornate.flatMap((t) => {
    const c = commesse.get(t.order_id);
    const r = arricchisciRendiconto(t, c, c?.customer_id ? profili.get(c.customer_id) : undefined);
    return r ? [{ ...r, sciolte: true }] : [];
  });
}

/** Non presentare una correzione non verificata come un documento definitivo. */
async function correttiDopo(companyId: string, da: string | null, a: string | null): Promise<Map<string, Ricontrollo>> {
  type Correzione = { id: string; corretto_da: string | null; corretto_il: string };
  const data: Correzione[] = [];
  for (let inizio=0; ; inizio+=PAGINA) {
    let q = db.from("rendiconti_giornalieri").select("id, corretto_da, corretto_il").eq("company_id", companyId).not("corretto_il","is",null);
    if (da) q = q.gte("data", da);
    if (a) q = q.lte("data", a);
    const pagina = await (q.order("id").range(inizio,inizio+PAGINA-1) as unknown as Esito<Correzione[]>);
    if (pagina.error) throw new Error("Verifica delle correzioni non disponibile. Riprova.");
    data.push(...(pagina.data ?? []));
    if ((pagina.data?.length ?? 0) < PAGINA) break;
  }
  const chi = [...new Set(data.flatMap(r=>r.corretto_da ? [r.corretto_da] : []))];
  const profili: ProfiloCommittente[] = [];
  for (let i=0;i<chi.length;i+=BLOCCO) {
    const letti = await (db.from("profiles").select("id, first_name, last_name").in("id", chi.slice(i,i+BLOCCO)) as unknown as Esito<ProfiloCommittente[]>);
    profili.push(...(letti.data ?? []));
  }
  const nomi = new Map(profili.map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || null]));
  return new Map(data.map((r) => [r.id, { da: (r.corretto_da && nomi.get(r.corretto_da)) || null, il: r.corretto_il }]));
}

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
  // Le schede dei committenti: chi non può leggerle (RLS) vede il nome scritto sulla commessa, la pagina non si ferma.
  const [{ commesse, profili }, corretti] = await Promise.all([commesseEProfili([...new Set(testate.map((t) => t.order_id))]), correttiDopo(companyId, da, a)]);
  return testate.flatMap((t) => {
    const c = commesse.get(t.order_id);
    const r = arricchisciRendiconto(t, c, c?.customer_id ? profili.get(c.customer_id) : undefined);
    return r ? [{ ...r, da_ricontrollare: corretti.get(r.id) ?? null }] : [];
  });
}
