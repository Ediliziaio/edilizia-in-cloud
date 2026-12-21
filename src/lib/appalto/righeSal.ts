import { supabase } from "@/integrations/supabase/client";
import type { RigaDaStampare } from "./fattura";

interface Pagina<T> {
  data: T[] | null;
  count: number | null;
  error: unknown;
}

const incompleto = () =>
  new Error("Righe incomplete o importi cambiati. Ricarica il rendiconto e verifica i totali.");

/** Il limite del server può essere inferiore alla pagina richiesta. */
export async function leggiPagine<T extends { id: string }>(
  leggi: (da: number, a: number) => PromiseLike<Pagina<T>>,
): Promise<T[]> {
  const righe: T[] = [];
  const ids = new Set<string>();
  let totale: number | undefined;
  do {
    const { data, error, count } = await leggi(righe.length, righe.length + 499);
    if (error) throw error;
    if (!data || count == null || (totale !== undefined && count !== totale)) throw incompleto();
    totale = count;
    if ((!data.length && totale > 0) || righe.length + data.length > totale) throw incompleto();
    for (const r of data) {
      if (!r.id || ids.has(r.id)) throw incompleto();
      ids.add(r.id);
      righe.push(r);
    }
  } while (righe.length < totale);
  return righe;
}

interface Testata {
  righe_contate: number;
  totale: number;
  ritenuta: number;
  netto: number;
}

const centesimi = (n: number) => {
  const valore = Math.round(n * 100);
  if (n == null || !Number.isSafeInteger(valore)) throw incompleto();
  return valore;
};

export function verificaSal(s: Testata, righe: readonly { importo: number }[]) {
  const totale = righe.reduce((somma, r) => somma + centesimi(r.importo), 0);
  if (
    !righe.length ||
    righe.length !== s.righe_contate ||
    totale !== centesimi(s.totale) ||
    totale - centesimi(s.ritenuta) !== centesimi(s.netto)
  )
    throw incompleto();
}

export async function leggiRigheSal(s: Testata & { id: string; company_id?: string | null }) {
  if (!s.company_id) throw incompleto();
  const righe = await leggiPagine<RigaDaStampare>((da, a) =>
    supabase
      .from("appalto_rendiconto_righe")
      .select(
        "id, order_id, data, descrizione, unita_misura, prezzo_unitario, quantita, maggiorazione_pct, importo, extra_contratto, note",
        { count: "exact" },
      )
      .eq("company_id", s.company_id!)
      .eq("sal_id", s.id)
      .order("data")
      .order("id")
      .range(da, a),
  );
  verificaSal(s, righe);
  return righe;
}

export async function leggiCantieriSal(ids: string[]) {
  const cantieri: { id: string; order_code: string | null; description: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const blocco = ids.slice(i, i + 100);
    const { data, error } = await supabase.from("orders").select("id, order_code, description").in("id", blocco);
    if (error) throw error;
    if (data?.length !== blocco.length) throw incompleto();
    cantieri.push(...data);
  }
  return cantieri;
}
