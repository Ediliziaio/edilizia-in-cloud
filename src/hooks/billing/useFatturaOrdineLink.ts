import { ricercaCommesse } from "@/lib/orders/ricercaCommesse";
import { useDebounce } from "@/hooks/useDebounce";
import { documentoConIncassi, type FatturaCommessa } from "@/lib/orders/fattureCommessa";
import { useQuery, useMutation, useQueryClient, type RefetchOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { pretendiRigheToccate } from "@/lib/impostazioni/erroriPerUtente";
import { queryKeys } from "@/lib/queryKeys";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { importoDocumentoValido } from "@/lib/fatturazione/incassoQuotaCommessa";
import { isDocumentoScartatoSdi, isTipoVendita } from "@/lib/fatturazione/registroVendite";

// ─── Types ────────────────────────────────────────────────────

export interface FatturaOrdineLink {
  id: string;
  company_id: string;
  fattura_id: string;
  ordine_id: string;
  importo_associato: number | null;
  note: string | null;
  created_at: string;
}

interface OrderJoined {
  id: string;
  order_code: string | null;
  description: string;
  total_amount: number;
  customer: { id: string; first_name: string; last_name: string } | null;
}

export type FatturaJoined = FatturaCommessa;

function importiDocumento(f: FatturaJoined) {
  return {
    totale_documento: importoDocumentoValido(f.totale_documento),
    totale_da_pagare: importoDocumentoValido(f.totale_da_pagare),
    importo_pagato: importoDocumentoValido(f.importo_pagato),
    imponibile_totale: importoDocumentoValido(f.imponibile_totale),
    iva_totale: importoDocumentoValido(f.iva_totale),
  };
}

/**
 * Le note di credito emesse sulle fatture di questa commessa ma senza una commessa propria (così nascevano fino al
 * 29/12/2026). Il residuo della fattura le conta già: senza, il «Fatturato emesso» restava lordo e compariva uno scarto.
 */
async function noteSenzaCommessa(companyId: string, native: FatturaJoined[]): Promise<FatturaJoined[]> {
  const fatture = native.filter((f) => Number(f.stornato) > 0 && !f.solo_riferimento && !f.quota_da_verificare).map((f) => f.id);
  if (!fatture.length) return [];
  const { data, error } = await supabase.from("documenti_fiscali")
    .select("id, numero, data_emissione, stato, sdi_stato, tipo, totale_da_pagare, totale_documento, importo_pagato, cliente_snapshot, imponibile_totale, iva_totale")
    .eq("company_id", companyId).eq("tipo", "nota_credito").is("ordine_id", null).is("deleted_at", null)
    .in("documento_correlato_id", fatture);
  if (error) throw error;
  const presenti = new Set(native.map((f) => f.id));
  const note = ((data ?? []) as unknown as FatturaJoined[]).filter((n) => !presenti.has(n.id));
  if (!note.length) return [];
  // Una nota legata a un'altra commessa dalla tabella dei collegamenti appartiene a quella.
  const { data: legami, error: erroreLegami } = await supabase.from("fattura_ordine").select("fattura_id")
    .eq("company_id", companyId).in("fattura_id", note.map((n) => n.id));
  if (erroreLegami) throw erroreLegami;
  const altrove = new Set((legami ?? []).map((l) => l.fattura_id));
  return note.filter((n) => !altrove.has(n.id)).map((n): FatturaJoined => ({ ...n, ...importiDocumento(n), origine: "nativa", importo_associato: null }));
}

// ─── Ordini collegati a una fattura ───────────────────────────

export function useOrdiniByFattura(fatturaId: string | undefined) {
  // v8.6.101 — tenant isolation: SA in impersonation senza filtro
  // company_id avrebbe accesso a tutti gli ordini di tutte le aziende.
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["fattura-ordini", fatturaId, companyId],
    queryFn: async () => {
      const baseQuery = supabase
        .from("fattura_ordine" as never)
        .select("id, importo_associato, note, ordine_id, company_id")
        .eq("fattura_id", fatturaId!);
      const { data, error } = companyId
        ? await baseQuery.eq("company_id" as never, companyId as never)
        : await baseQuery;
      if (error) throw error;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ordineIds = ((data as any[]) ?? []).map((d: any) => d.ordine_id);
      if (ordineIds.length === 0) return [];

      const ordQuery = supabase
        .from("orders")
        .select("id, order_code, description, total_amount, customer:profiles!orders_customer_id_fkey(id, first_name, last_name)")
        .in("id", ordineIds);
      const { data: orders, error: ordErr } = companyId
        ? await ordQuery.eq("company_id", companyId)
        : await ordQuery;
      if (ordErr) throw ordErr;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ordersMap = new Map((orders ?? []).map((o: any) => [o.id, o]));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data as any[]) ?? []).map((link: any) => ({
        ...link,
        ordine: ordersMap.get(link.ordine_id) as OrderJoined | undefined,
      }));
    },
    enabled: !!fatturaId && !!companyId,
  });
}

// ─── Fatture collegate a un ordine ────────────────────────────

export function useFattureByOrdine(ordineId: string | undefined) {
  // v8.6.101 — tenant isolation per impersonation
  const companyId = useEffectiveCompanyId();
  const query = useQuery({
    queryKey: ["ordine-fatture", ordineId, companyId, "ambito-scheda-v2"],
    // Anche modifiche effettuate da un'altra sessione devono riesaminare le
    // collisioni; gli eventi realtime non sono garantiti per tutte le fonti.
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      if (!companyId || !ordineId) throw new Error("Azienda o commessa non disponibile");
      // La RPC controlla l’azienda della scheda anche quando un Super Admin ha più schede aperte.
      const { data, error } = await supabase.rpc("fattura_documenti_commessa_protetti" as never, {
        p_company: companyId, p_order: ordineId,
      } as never).setHeader("x-azienda-scheda", companyId) as unknown as { data: {
        ambito?: "native" | "completo";
        attribuzioni?: Array<{ fattura_id: string; stato: string; importo: number | string | null }>;
        native?: FatturaJoined[]; importate?: FatturaJoined[];
        incassi?: Array<{ fattura_id: string; credito_quota: number | string; incassato_quota: number | string }>;
      } | null; error: Error | null };
      if (error) throw error;
      if (!data || !Array.isArray(data.attribuzioni) || !Array.isArray(data.native) || !Array.isArray(data.importate) || !Array.isArray(data.incassi)) {
        throw new Error("Documenti o ripartizioni non disponibili");
      }
      const ambito = data.ambito ?? "completo";
      if (ambito !== "native" && ambito !== "completo") throw new Error("Documenti o ripartizioni non disponibili");
      const statiQuote = new Map<string, { stato: string; importo: number | null }>();
      for (const q of data.attribuzioni) {
        const importo = q.importo == null ? null : Number(q.importo);
        if (!q.fattura_id || statiQuote.has(q.fattura_id) || !["intera", "quota", "riferimento", "da_verificare"].includes(q.stato) ||
          (q.stato === "quota" && (importo == null || !Number.isFinite(importo) || importo <= 0)) || (q.stato !== "quota" && importo != null)) {
          throw new Error("Ripartizione fatture non valida");
        }
        statiQuote.set(q.fattura_id, { stato: q.stato, importo });
      }
      const native = data.native.map((f): FatturaJoined => {
        if (!f.id || !statiQuote.has(f.id)) throw new Error("Documenti o ripartizioni non disponibili");
        const q = statiQuote.get(f.id)!;
        const importi = importiDocumento(f);
        const lordo = importi.totale_documento == null ? null : Math.abs(importi.totale_documento);
        const notaIncerta = Number(f.stornato) > 0 && q.stato === "quota" &&
          (lordo == null || (q.importo ?? 0) < lordo - 0.005);
        return { ...f, ...importi, origine: "nativa", importo_associato: q.stato === "quota" ? q.importo : null,
          quota_da_verificare: q.stato === "da_verificare" || notaIncerta,
          solo_riferimento: q.stato === "riferimento" && isTipoVendita(f.tipo) };
      });
      const documentiVisibili = new Set(native.map((f) => f.id));
      if (data.attribuzioni.some((q) => q.stato !== "riferimento" && !documentiVisibili.has(q.fattura_id))) {
        throw new Error("Documenti o ripartizioni non disponibili");
      }
      const valoriIncerti = native.some((f) => f.quota_da_verificare);
      if (ambito === "completo" && !valoriIncerti) {
        const proiezioni = new Map<string, { credito: number; incassato: number }>();
        for (const p of data.incassi) {
          const credito = Number(p.credito_quota), incassato = Number(p.incassato_quota);
          if (!p.fattura_id || p.credito_quota == null || p.incassato_quota == null || proiezioni.has(p.fattura_id) || !Number.isFinite(credito) || !Number.isFinite(incassato) || credito < 0 || incassato < 0 || incassato > credito + 0.001) throw new Error("Incassi delle fatture non disponibili");
          proiezioni.set(p.fattura_id, { credito, incassato });
        }
        for (const f of native) {
          if (f.solo_riferimento || f.quota_da_verificare || !documentoConIncassi(f)) continue;
          const p = proiezioni.get(f.id);
          if (!p && isDocumentoScartatoSdi(f.sdi_stato)) continue;
          if (!p) throw new Error("Incassi delle fatture non disponibili");
          f.credito_quota = p.credito; f.incassato_quota = p.incassato;
        }
      }
      // La RPC blocca le possibili collisioni: solo dopo una decisione esplicita
      // possono comparire due documenti distinti con dati fiscali coincidenti.
      const documenti = [...native.filter((f) => !f.solo_riferimento), ...await noteSenzaCommessa(companyId, native)];
      if (ambito === "completo") documenti.push(...data.importate.map((f): FatturaJoined => ({ ...f, ...importiDocumento(f), origine: "importata", importo_associato: null })));
      return { documenti, ambito };
    },
    enabled: !!ordineId && !!companyId,
  });
  return {
    ...query,
    data: query.data?.documenti,
    ambito: query.data?.ambito,
    refetch: async (options?: RefetchOptions) => {
      const result = await query.refetch(options);
      return { ...result, data: result.data?.documenti, ambito: result.data?.ambito };
    },
  };
}

// ─── Link fattura ↔ ordine ────────────────────────────────────

export function useLinkFatturaOrdine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      fatturaId,
      ordineId,
      importoAssociato,
      companyId,
    }: {
      fatturaId: string;
      ordineId: string;
      importoAssociato?: number;
      companyId: string;
    }) => {
      // Check if any links already exist
      const { count } = await supabase
        .from("fattura_ordine" as never)
        .select("id", { count: "exact", head: true })
        .eq("fattura_id", fatturaId);

      // Il documento può nascere già collegato (bozza dalla commessa, rata, DDT): ricollegarlo non è un errore.
      const { data: presente, error: erroreLettura } = await supabase
        .from("fattura_ordine" as never)
        .select("id")
        .eq("fattura_id", fatturaId)
        .eq("ordine_id", ordineId)
        .maybeSingle();
      if (erroreLettura) throw erroreLettura;
      if (presente) return;

      // Insert junction row
      const { error } = await supabase.from("fattura_ordine" as never).insert({
        company_id: companyId,
        fattura_id: fatturaId,
        ordine_id: ordineId,
        importo_associato: importoAssociato ?? null,
      } as never);
      if (error) throw error;

      // If first link, also set shortcut
      if ((count ?? 0) === 0) {
        await supabase
          .from("documenti_fiscali" as never)
          .update({ ordine_id: ordineId } as never)
          .eq("id", fatturaId);
      }
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["fattura-ordini", vars.fatturaId] });
      qc.invalidateQueries({ queryKey: ["ordine-fatture", vars.ordineId] });
      qc.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
    },
  });
}

// ─── Unlink ───────────────────────────────────────────────────

export function useUnlinkFatturaOrdine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      fatturaId,
      ordineId,
    }: {
      fatturaId: string;
      ordineId: string;
    }) => {
      const { data: legami, error } = await supabase
        .from("fattura_ordine" as never)
        .delete()
        .eq("fattura_id", fatturaId)
        .eq("ordine_id", ordineId)
        .select("id");
      if (error) throw error;

      // Clear shortcut if it matches
      const { data: scorciatoie, error: erroreScorciatoia } = await supabase
        .from("documenti_fiscali" as never)
        .update({ ordine_id: null } as never)
        .eq("id", fatturaId)
        .eq("ordine_id", ordineId)
        .select("id");
      if (erroreScorciatoia) throw erroreScorciatoia;
      // Il collegamento può stare in uno solo dei due posti: basta che uno sia cambiato.
      pretendiRigheToccate([...((legami ?? []) as unknown[]), ...((scorciatoie ?? []) as unknown[])]);
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["fattura-ordini", vars.fatturaId] });
      qc.invalidateQueries({ queryKey: ["ordine-fatture", vars.ordineId] });
      qc.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
    },
  });
}

// ─── Search orders for linking ────────────────────────────────

export function useSearchOrders(companyId: string | null, testo: string) {
  // Il ritardo sta qui: i tre campi dell'editor fattura interrogavano il database a ogni lettera.
  const search = useDebounce(testo.trim());
  // Finché il testo non si stabilizza, nessuna riga della ricerca precedente è selezionabile.
  const inAttesa = search !== testo.trim();
  return useQuery({
    queryKey: ["orders-search-for-link", companyId, inAttesa ? null : search],
    queryFn: async () => {
      const ricerca = ricercaCommesse(search, ["order_code", "description", "client_name"]);
      const query = supabase
        .from("orders")
        .select("id, order_code, description, total_amount, customer:profiles!orders_customer_id_fkey(id, first_name, last_name)" + ricerca.colonne)
        .eq("company_id", companyId!)
        .neq("order_type", "interna")
        .order("created_at", { ascending: false })
        .limit(20);

      const { data, error } = await ricerca.applica(query);
      if (error) throw error;
      return (data ?? []) as unknown as OrderJoined[];
    },
    enabled: !!companyId && !inAttesa,
  });
}
