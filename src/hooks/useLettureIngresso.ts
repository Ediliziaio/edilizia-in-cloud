import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { documentiDb, type DocumentoPersistente } from "@/lib/ddt/documentiPersistenti";
import { letturaIngresso, type LetturaIngresso } from "@/lib/ddt/letturaIngresso";

export interface ContornoIngresso {
  letture: Map<string, LetturaIngresso>;
  commesse: Map<string, string>;
  mittenti: Map<string, string>;
}
const VUOTO: ContornoIngresso = { letture: new Map(), commesse: new Map(), mittenti: new Map() };
const LOTTO = 80;

async function aLotti<T>(ids: string[], leggi: (lotto: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const lotti: string[][] = [];
  for (let i = 0; i < ids.length; i += LOTTO) lotti.push(ids.slice(i, i + LOTTO));
  const esiti = await Promise.all(lotti.map(leggi));
  const errore = esiti.find((e) => e.error)?.error;
  if (errore) throw errore;
  return esiti.flatMap((e) => (e.data ?? []) as T[]);
}

/**
 * Quello che l'AI ha già letto sulle bolle in ingresso, più il codice della commessa e chi le ha
 * mandate. L'elenco si rilegge ogni pochi secondi e non se lo porta dietro: questi dati si chiedono
 * solo quando cambia un documento.
 */
export function useLettureIngresso(documenti: DocumentoPersistente[]): ContornoIngresso {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const letti = documenti.filter((j) => j.status === "review");
  const letture = useQuery({
    queryKey: ["ddt-ingresso-letture", companyId, user?.id, letti.map((j) => [j.id, j.updated_at])],
    enabled: !!companyId && !!user?.id && letti.length > 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    queryFn: () => aLotti<{ id: string } & Record<string, unknown>>(letti.map((j) => j.id), (lotto) =>
      documentiDb.from("ddt_document_jobs")
        .select("id,numero:result->intestazione->>numero_ddt,data:result->intestazione->>data_ddt,fornitore:result->mittente->>ragione_sociale,corriere:result->vettore->>ragione_sociale,ordine:result->riferimenti->>ordine_acquisto,tipo:result->classificazione_documento->>tipo,righe:result->righe_merce")
        .eq("company_id", companyId).in("id", lotto)),
  });
  const idCommesse = [...new Set(documenti.flatMap((j) => (j.order_id ? [j.order_id] : [])))].sort();
  const idMittenti = [...new Set(documenti.flatMap((j) => (j.created_by ? [j.created_by] : [])))].sort();
  const nomi = useQuery({
    queryKey: ["ddt-ingresso-nomi", companyId, user?.id, idCommesse, idMittenti],
    enabled: !!companyId && !!user?.id && idCommesse.length + idMittenti.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const [commesse, persone] = await Promise.all([
        aLotti<{ id: string; order_code: string | null }>(idCommesse, (lotto) =>
          supabase.from("orders").select("id,order_code").eq("company_id", companyId!).in("id", lotto)),
        aLotti<{ id: string; first_name: string | null; last_name: string | null }>(idMittenti, (lotto) =>
          supabase.from("profiles").select("id,first_name,last_name").in("id", lotto)),
      ]);
      return { commesse, persone };
    },
  });
  return useMemo(() => {
    if (!letture.data && !nomi.data) return VUOTO;
    return {
      letture: new Map((letture.data ?? []).map((r) => [r.id, letturaIngresso(r)])),
      commesse: new Map((nomi.data?.commesse ?? []).flatMap((o): [string, string][] => (o.order_code ? [[o.id, o.order_code]] : []))),
      mittenti: new Map((nomi.data?.persone ?? []).flatMap((p): [string, string][] => {
        const nome = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
        return nome ? [[p.id, nome]] : [];
      })),
    };
  }, [letture.data, nomi.data]);
}
