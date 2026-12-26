import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { costiPersonale } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { normalizzaQuadro } from "@/lib/orders/quadroPagamenti";
import {
  affidabilitaConto, oreRapportino,
  type CostoAffidabilita, type DatiAffidabilita, type FatturaFornitoreAffidabilita,
  type OrdineAcquistoAffidabilita, type OreAffidabilita,
} from "@/lib/orders/affidabilitaConto";

// Alcune colonne (conto_generale_id, costo_registrato_at…) non sono in tutti i tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Tetto di ogni lettura: oltre, il controllo si dichiara parziale invece di leggere tutto. */
export const LIMITE_RIGHE = 1000;
const LIMITE_FATTURE = 200;
const BLOCCO = 100;

const COSTO = "id, order_id, amount, allocations, purchase_order_id, order_external_team_id, conto_generale_id, category, order_work_phase_id, annullato_il";

interface Lettura<T> { righe: T[] | null; troncata: boolean }

/** Una fonte che non risponde non ferma le altre: torna null e il suo controllo resta «non fatto». */
async function prova<T>(nome: string, leggi: () => Promise<Lettura<T>>): Promise<Lettura<T>> {
  try {
    return await leggi();
  } catch (e) {
    console.warn(`[affidabilità conto] ${nome} non letto:`, e);
    return { righe: null, troncata: false };
  }
}

async function righe<T>(richiesta: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const { data, error } = await richiesta;
  if (error) throw error;
  return data ?? [];
}

const blocchi = <T,>(tutti: T[]) => Array.from({ length: Math.ceil(tutti.length / BLOCCO) }, (_, i) => tutti.slice(i * BLOCCO, (i + 1) * BLOCCO));

/**
 * Gli ordini le cui righe sono tutte di articoli con una fase: «Costi per fase» mette il loro costo
 * su quelle fasi (acquistiPerFase, economiaFasi), quindi qui non è un costo senza fase.
 */
async function ordiniConFase(ids: string[]): Promise<Set<string>> {
  const gruppi = await Promise.all(blocchi(ids).map((g) => righe<{ purchase_order_id: string; order_item_id: string | null }>(
    db.from("purchase_order_items").select("purchase_order_id, order_item_id").in("purchase_order_id", g).order("id").limit(LIMITE_RIGHE))));
  // Una lettura al tetto può aver perso righe: non si dà la fase per buona.
  const acquisti = gruppi.flatMap((g) => (g.length >= LIMITE_RIGHE ? [] : g));
  const idArticoli = [...new Set(acquisti.map((r) => r.order_item_id).filter((v): v is string => !!v))];
  const articoli = await Promise.all(blocchi(idArticoli).map((g) => righe<{ id: string }>(
    db.from("order_items").select("id").in("id", g).not("phase_id", "is", null))));
  const conFase = new Set(articoli.flat().map((a) => a.id));
  const buoni = new Set(acquisti.map((r) => r.purchase_order_id));
  for (const r of acquisti) if (!r.order_item_id || !conFase.has(r.order_item_id)) buoni.delete(r.purchase_order_id);
  return buoni;
}

/** L'azienda si filtra sempre: la RLS fa vedere le righe di tutte le aziende a cui l'utente ha accesso. */
async function leggiCosti(companyId: string, orderId: string): Promise<Lettura<CostoAffidabilita>> {
  const [diretti, ripartiti] = await Promise.all([
    righe<CostoAffidabilita>(db.from("company_costs").select(COSTO).eq("company_id", companyId).eq("order_id", orderId).order("id").limit(LIMITE_RIGHE)),
    righe<CostoAffidabilita>(db.from("company_costs").select(COSTO).eq("company_id", companyId)
      .contains("allocations", JSON.stringify([{ order_id: orderId }])).order("id").limit(LIMITE_RIGHE)),
  ]);
  const costi = [...new Map([...diretti, ...ripartiti].map((k) => [k.id, k])).values()];
  const ordini = await ordiniConFase([...new Set(costi.flatMap((k) => (!k.order_work_phase_id && k.purchase_order_id ? [k.purchase_order_id] : [])))]);
  return {
    righe: costi.map((k) => (k.purchase_order_id && ordini.has(k.purchase_order_id) ? { ...k, fase_da_articoli: true } : k)),
    troncata: diretti.length >= LIMITE_RIGHE || ripartiti.length >= LIMITE_RIGHE,
  };
}

interface OrdineLetto { id: string; status: string; subtotal: number | null; supplier_id: string | null; issue_date: string | null }

async function leggiOrdini(orderId: string, companyId: string): Promise<Lettura<OrdineAcquistoAffidabilita & { issue_date: string | null }>> {
  const ordini = await righe<OrdineLetto>(db.from("purchase_orders")
    .select("id, status, subtotal, supplier_id, issue_date").eq("order_id", orderId).order("id").limit(LIMITE_RIGHE));
  // Solo per gli ordini arrivati serve sapere se una fattura o un costo li ha già presi.
  const arrivati = ordini.filter((o) => o.status === "ricevuto" || o.status === "parziale").map((o) => o.id);
  const fatturati = new Set<string>();
  for (const ids of blocchi(arrivati)) {
    const [costi, quote, fatture] = await Promise.all([
      righe<{ purchase_order_id: string }>(db.from("company_costs").select("purchase_order_id").eq("company_id", companyId).in("purchase_order_id", ids).limit(LIMITE_RIGHE)),
      righe<{ purchase_order_id: string }>(db.from("fattura_ricevuta_ordini").select("purchase_order_id").eq("company_id", companyId).in("purchase_order_id", ids).limit(LIMITE_RIGHE)),
      righe<{ purchase_order_id: string }>(db.from("fatture_ricevute").select("purchase_order_id").eq("company_id", companyId).in("purchase_order_id", ids).limit(LIMITE_RIGHE)),
    ]);
    for (const r of [...costi, ...quote, ...fatture]) fatturati.add(r.purchase_order_id);
  }
  return {
    righe: ordini.map((o) => ({ ...o, fatturato: fatturati.has(o.id) })),
    troncata: ordini.length >= LIMITE_RIGHE,
  };
}

interface FatturaLetta {
  id: string; fornitore_id: string | null; imponibile_totale: number | null; tipo_documento: string | null; stato: string | null;
  purchase_order_id: string | null; company_cost_id: string | null; protocollo_commessa_id: string | null; protocollo_spese_generali: boolean | null;
}

/** Le fatture senza ordine dei fornitori che hanno ordini su questa commessa, da quando esiste il primo ordine. */
async function leggiFattureFornitore(companyId: string, ordini: Array<OrdineAcquistoAffidabilita & { issue_date: string | null }>): Promise<Lettura<FatturaFornitoreAffidabilita>> {
  const vivi = ordini.filter((o) => ["inviato", "confermato", "parziale", "ricevuto"].includes(o.status) && o.supplier_id);
  const fornitori = [...new Set(vivi.map((o) => o.supplier_id as string))].slice(0, BLOCCO);
  if (fornitori.length === 0) return { righe: [], troncata: false };
  const dal = vivi.map((o) => o.issue_date).filter(Boolean).sort()[0] ?? null;
  let richiesta = db.from("fatture_ricevute")
    .select("id, fornitore_id, imponibile_totale, tipo_documento, stato, purchase_order_id, company_cost_id, protocollo_commessa_id, protocollo_spese_generali")
    .eq("company_id", companyId).in("fornitore_id", fornitori).is("purchase_order_id", null);
  if (dal) richiesta = richiesta.gte("data_fattura", dal);
  const fatture = await righe<FatturaLetta>(richiesta.order("data_fattura", { ascending: false }).limit(LIMITE_FATTURE));
  const costi = new Map<string, Pick<CostoAffidabilita, "order_id" | "allocations" | "purchase_order_id">>();
  const quote = new Map<string, number>();
  for (const gruppo of blocchi(fatture)) {
    const idCosti = gruppo.map((f) => f.company_cost_id).filter((v): v is string => !!v);
    const [k, q] = await Promise.all([
      idCosti.length === 0 ? [] : righe<{ id: string; order_id: string | null; allocations: unknown; purchase_order_id: string | null }>(
        db.from("company_costs").select("id, order_id, allocations, purchase_order_id").eq("company_id", companyId).in("id", idCosti)),
      righe<{ fattura_id: string }>(db.from("fattura_ricevuta_ordini").select("fattura_id").in("fattura_id", gruppo.map((f) => f.id)).limit(LIMITE_RIGHE)),
    ]);
    for (const r of k) costi.set(r.id, r);
    for (const r of q) quote.set(r.fattura_id, (quote.get(r.fattura_id) ?? 0) + 1);
  }
  return {
    righe: fatture.map((f) => ({
      ...f,
      quoteOrdini: quote.get(f.id) ?? 0,
      // Un costo che non si riesce a leggere non si dà per «senza commessa»: la fattura resta fuori.
      costo: f.company_cost_id ? costi.get(f.company_cost_id) ?? { order_id: "non-letto", allocations: null, purchase_order_id: null } : null,
    })),
    troncata: fatture.length >= LIMITE_FATTURE,
  };
}

interface RapportinoLetto { id: string; ore_lavorate: number | null; ore_straordinario: number | null; presenze: unknown; stato: string | null }

async function leggiOre(orderId: string): Promise<Lettura<OreAffidabilita>> {
  const [persone, rapportini] = await Promise.all([
    righe<{ id: string; hours_worked: number | null; total_cost: number | null }>(
      db.from("order_employees").select("id, hours_worked, total_cost").eq("order_id", orderId).order("id").limit(LIMITE_RIGHE)),
    // Solo i rapportini il cui costo non è ancora arrivato sulla commessa: gli altri sono già
    // dentro order_employees. Niente «*»: su campo_rapportini il permesso è per colonna.
    righe<RapportinoLetto>(db.from("campo_rapportini").select("id, ore_lavorate, ore_straordinario, presenze, stato")
      .eq("order_id", orderId).is("costo_registrato_at", null).is("annullato_at", null).neq("stato", "rifiutato")
      .order("id").limit(LIMITE_RIGHE)),
  ]);
  return {
    righe: [
      ...persone.map((p) => ({ id: p.id, origine: "assegnazione" as const, ore: p.hours_worked, costo: p.total_cost })),
      ...rapportini.map((r) => ({ id: r.id, origine: "rapportino" as const, ore: oreRapportino(r), costo: 0 })),
    ],
    troncata: persone.length >= LIMITE_RIGHE || rapportini.length >= LIMITE_RIGHE,
  };
}

/**
 * Il controllo di affidabilità del conto economico di una commessa.
 * Legge solo quello che il conto non ha già in pagina (costi con conto e fase,
 * ordini d'acquisto, fatture dei loro fornitori, ore), ogni lettura con un
 * tetto; il quadro pagamenti e il costo previsto arrivano dalla stessa cache
 * delle schede che li mostrano. Senza il permesso sui costi non legge niente.
 */
export function useAffidabilitaConto(orderId: string | undefined) {
  const companyId = useEffectiveCompanyId();
  const { canViewCosts, isLoading, actionPolicyInvalid, actionPermissionsRevision } = costiPersonale(usePermissions());
  const attivo = !!orderId && !!companyId && !!canViewCosts && !isLoading && !actionPolicyInvalid;
  const previsto = useCostoPrevistoCommessa(orderId ?? "", attivo);

  const letture = useQuery({
    queryKey: ["affidabilita-conto", companyId, orderId, actionPermissionsRevision],
    enabled: attivo,
    staleTime: 60_000,
    queryFn: async () => {
      const [costi, ordini, ore] = await Promise.all([
        prova("costi", () => leggiCosti(companyId!, orderId!)),
        prova("ordini d'acquisto", () => leggiOrdini(orderId!, companyId!)),
        prova("ore", () => leggiOre(orderId!)),
      ]);
      const fatture = ordini.righe == null
        ? { righe: null, troncata: false }
        : await prova("fatture dei fornitori", () => leggiFattureFornitore(companyId!, ordini.righe!));
      return { costi, ordini, ore, fatture };
    },
  });

  // Stessa chiave e stessa forma della scheda «Fatture e costi»: una sola chiamata per tutti e due.
  const quadro = useQuery({
    queryKey: ["order-supplier-payments", "quadro", orderId],
    enabled: attivo,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("commessa_quadro_pagamenti", { p_order_id: orderId });
      if (error) throw error;
      return normalizzaQuadro(data);
    },
  });

  const esito = useMemo(() => {
    if (!attivo || !letture.data) return null;
    const l = letture.data;
    const dati: DatiAffidabilita = {
      orderId: orderId!,
      lavoraAFasi: previsto.lavorazioni > 0,
      costi: l.costi.righe,
      ordini: l.ordini.righe,
      fattureFornitore: l.fatture.righe,
      ore: l.ore.righe,
      subappalti: quadro.isError || !quadro.data ? null : quadro.data.uscite,
      lavorazioni: previsto.isError ? null : previsto.perLavorazione,
    };
    return affidabilitaConto(dati);
  }, [attivo, letture.data, orderId, previsto.lavorazioni, previsto.isError, previsto.perLavorazione, quadro.data, quadro.isError]);

  const l = attivo ? letture.data : undefined;
  return {
    esito,
    /** Almeno una lettura ha toccato il tetto: l'elenco può non essere tutto. */
    parziale: !!l && (l.costi.troncata || l.ordini.troncata || l.ore.troncata || l.fatture.troncata),
    visibile: attivo,
    isLoading: attivo && (letture.isPending || quadro.isPending || previsto.isLoading),
    isError: letture.isError,
  };
}
