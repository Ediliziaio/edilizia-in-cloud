/**
 * I collegamenti da verificare (`acquisti_collegamenti`) con un nome leggibile per ogni documento,
 * e il cambio di stato (`acquisti_collegamento_cambia_stato`, che controlla permessi e transizioni).
 * Legge chi vede costi o acquisti (regola della tabella).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ETICHETTA_STATO, type RigaCollegamento, type StatoCollegamento } from "@/lib/acquisti/verificaCollegamenti";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const COLONNE_COLLEGAMENTO =
  "id, company_id, da_tipo, da_id, da_riga, a_tipo, a_id, a_riga, regola, esito, stato, prove, percorso, importo, con_ai, autore_tipo, created_at, updated_at";
/** Il popup lavora a pagine di questa misura: oltre, si filtra. */
export const LIMITE_RIGHE = 300;

/** Solo le righe di una voce di «Da fare»: così il limite di pagina non ne nasconde nessuna dietro alle altre. */
export type FiltroVerifica = "proposte" | "da_ricontrollare";

export const chiaveVerifica = (companyId: string, fatturaId?: string | null, filtro?: FiltroVerifica) =>
  ["verifica-collegamenti", companyId, fatturaId ?? null, filtro ?? null] as const;

/** Nomi dei documenti: per i tipi che il popup sa raccontare; gli altri si mostrano col tipo. */
export async function nomiDocumenti(righe: RigaCollegamento[], t: ReturnType<typeof useT>): Promise<Record<string, string>> {
  const ids = (tipo: string) => [...new Set(righe.flatMap((r) => [r.da_tipo === tipo ? r.da_id : null, r.a_tipo === tipo ? r.a_id : null]).filter(Boolean))] as string[];
  const out: Record<string, string> = {};
  const del = (data: string | null) => (data ? ` ${t("del {data}", { data: formatDateShort(data) })}` : "");
  const fatture = ids("fattura_ricevuta");
  const bolle = ids("ddt");
  const commesse = ids("commessa");
  const ordini = ids("ordine");
  const [f, d, c, o] = await Promise.all([
    fatture.length ? db.from("fatture_ricevute").select("id, numero_fattura, data_fattura, cedente_ragione_sociale").in("id", fatture) : { data: [] },
    bolle.length ? db.from("ddt_ricezione").select("id, numero_ddt, data_ricezione").in("id", bolle) : { data: [] },
    commesse.length ? db.from("orders").select("id, order_code, description").in("id", commesse) : { data: [] },
    ordini.length ? db.from("purchase_orders").select("id, oda_number, issue_date").in("id", ordini) : { data: [] },
  ]);
  for (const x of f.data ?? [])
    out[x.id] = `${t("Fattura")} ${x.numero_fattura ?? "—"}${del(x.data_fattura)}${x.cedente_ragione_sociale ? ` · ${x.cedente_ragione_sociale}` : ""}`;
  for (const x of d.data ?? []) out[x.id] = `${t("Bolla")} ${x.numero_ddt ?? "—"}${del(x.data_ricezione)}`;
  for (const x of o.data ?? []) out[x.id] = `${t("Ordine")} ${x.oda_number ?? "—"}${del(x.issue_date)}`;
  for (const x of c.data ?? []) out[x.id] = `${t("Commessa")} ${x.order_code ?? ""}${x.description ? ` · ${String(x.description).slice(0, 60)}` : ""}`.trim();
  return out;
}

export function useVerificaCollegamenti(companyId: string | undefined, fatturaId?: string | null, filtro?: FiltroVerifica) {
  const t = useT();
  return useQuery({
    queryKey: chiaveVerifica(companyId ?? "", fatturaId, filtro),
    enabled: !!companyId,
    staleTime: 30 * 1000,
    queryFn: async () => {
      let q = db.from("acquisti_collegamenti").select(COLONNE_COLLEGAMENTO).eq("company_id", companyId).order("updated_at", { ascending: false }).limit(LIMITE_RIGHE);
      if (fatturaId) q = q.or(`and(da_tipo.eq.fattura_ricevuta,da_id.eq.${fatturaId}),and(a_tipo.eq.fattura_ricevuta,a_id.eq.${fatturaId})`);
      if (filtro === "proposte") q = q.eq("stato", "proposto");
      if (filtro === "da_ricontrollare") q = q.eq("stato", "collegato").like("regola", "%\\_storico");
      const { data, error } = await q;
      if (error) throw error;
      const righe = (data ?? []) as RigaCollegamento[];
      return { righe, nomi: await nomiDocumenti(righe, t), troncato: righe.length >= LIMITE_RIGHE };
    },
  });
}

export function useCambiaStatoCollegamenti(companyId: string | undefined) {
  const qc = useQueryClient();
  const t = useT();
  return useMutation({
    /** Uno o più collegamenti allo stesso stato. Si fermano al primo errore e dicono quanti sono passati. */
    mutationFn: async ({ ids, stato, motivo }: { ids: string[]; stato: StatoCollegamento; motivo?: string | null }) => {
      let fatti = 0;
      for (const id of ids) {
        const { error } = await db.rpc("acquisti_collegamento_cambia_stato", { p_id: id, p_stato: stato, p_motivo: motivo ?? null });
        if (error) throw Object.assign(new Error(error.message), { fatti });
        fatti++;
      }
      return fatti;
    },
    onSuccess: (fatti, { stato }) => {
      toast.success(`${t(ETICHETTA_STATO[stato])}${fatti > 1 ? ` (${fatti})` : ""}`);
    },
    onError: (e: Error & { fatti?: number }) =>
      toast.error(t("Non salvato"), { description: `${e.fatti ? `${t("Già fatti: {n}.", { n: e.fatti })} ` : ""}${e.message}` }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["verifica-collegamenti", companyId ?? ""] });
      void qc.invalidateQueries({ queryKey: ["ultimo-collegamento", companyId ?? ""] });
      void qc.invalidateQueries({ queryKey: ["ultimo-collegamento-subappalti", companyId ?? ""] });
      void qc.invalidateQueries({ queryKey: ["registrazione-anteprima", companyId] });
      void qc.invalidateQueries({ queryKey: ["fattura-collegamenti"] });
      void qc.invalidateQueries({ queryKey: ["acquisti-da-fare", companyId ?? ""] });
      void qc.invalidateQueries({ queryKey: ["cosa-ha-fatto", companyId ?? ""] });
    },
  });
}
