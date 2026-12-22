import { riepilogoContratto } from "./riconciliazioneContratto";
import type { DatiConfronto } from "./confrontoCommessa";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import type { supabase } from "@/integrations/supabase/client";

export const cent = (x: number) =>
  Math.round((x + Math.sign(x) * Number.EPSILON) * 100) / 100;
export function scenario(
  q: number,
  v: number,
  sub: number,
  mat: number,
  extra: number,
  struttura: number,
) {
  if (
    ![q, v, sub, mat, extra, struttura].every(
      (x) => Number.isFinite(x) && x >= 0 && x <= 1e9,
    ) ||
    !q
  )
    return null;
  const ricavi = cent(q * v),
    costi = cent(q * sub) + cent(q * mat) + cent(q * extra);
  if (Math.max(ricavi, costi) > 1e12) return null;
  const margine = cent(ricavi - costi);
  return {
    ricavi,
    costi: cent(costi),
    margine,
    pct: ricavi ? (100 * margine) / ricavi : null,
    netto: cent(margine - struttura),
  };
}
export function sintesi(
  id: string,
  nome: string,
  d: Pick<
    DatiConfronto,
    "contratto" | "sal" | "fatture" | "ritenute" | "storico"
  >,
) {
  const c = riepilogoContratto(d.contratto, d.sal, d.fatture, d.ritenute);
  const base = d.storico.reduce<(typeof d.storico)[number] | undefined>(
    (a, b) => (a && a.versione > b.versione ? a : b),
    undefined,
  );
  const budget = base?.budget ?? null;
  const completo = d.fatture.every(
    (f) => f.stato === "rifiutata" || f.imponibile_totale != null,
  );
  const avvisi = [...c.avvisi];
  if (budget == null) avvisi.push("Budget da inserire");
  if (!completo) avvisi.push("Imponibile mancante");
  return {
    id,
    nome,
    daClassificare: [] as { id: string; numero: string }[],
    budget,
    offerta: base?.offerta ?? null,
    contratto: c.valore,
    approvato: c.approvato,
    fatturato: completo ? c.fatturato : null,
    pagato: c.pagato,
    daPagare: c.daPagare,
    delta: budget == null ? null : cent(c.valore - budget),
    avvisi,
  };
}
export type Lotto = ReturnType<typeof sintesi>;
export async function leggiLotti(
  db: typeof supabase,
  azienda: string,
  ordine: string,
) {
  const contratti = await loadCatalogPages((a, b) =>
    db
      .from("contratti_subappalto")
      .select(
        "id,numero_contratto,descrizione_lavori,importo_contrattuale,oneri_sicurezza,acconto_importo",
      )
      .eq("company_id", azienda)
      .eq("order_id", ordine)
      .order("id")
      .range(a, b),
  );
  const out: Lotto[] = [];
  for (let i = 0; i < contratti.length; i += 60) {
    const gruppo = contratti.slice(i, i + 60),
      ids = gruppo.map((r) => r.id);
    const [sal, fatture, ritenute, storico] = await Promise.all([
      loadCatalogPages((a, b) =>
        db
          .from("sal_subappaltatori")
          .select(
            "id,contratto_id,numero_sal,importo_lordo,oneri_quota,acconto_recuperato,pagato_registrato,ritenuta_importo,importo_netto,stato",
          )
          .eq("company_id", azienda)
          .eq("order_id", ordine)
          .in("contratto_id", ids)
          .order("id")
          .range(a, b),
      ),
      loadCatalogPages((a, b) =>
        db
          .from("fatture_ricevute")
          .select(
            "id,contratto_subappalto_id,numero_fattura,stato,imponibile_totale,totale_documento,tipo_documento,sal_subappaltatore_id,subappalto_acconto,company_cost_id",
          )
          .eq("company_id", azienda)
          .in("contratto_subappalto_id", ids)
          .order("id")
          .range(a, b),
      ),
      loadCatalogPages((a, b) =>
        db
          .from("ritenute_garanzia")
          .select("id,contratto_id,importo,stato")
          .eq("company_id", azienda)
          .in("contratto_id", ids)
          .order("id")
          .range(a, b),
      ),
      loadCatalogPages(async (a, b) => {
        const { data, error } = await db
          .from("subappalto_confronti" as never)
          .select("contratto_id,versione,budget,offerta")
          .eq("company_id", azienda)
          .eq("order_id", ordine)
          .in("contratto_id", ids)
          .order("contratto_id")
          .order("versione")
          .range(a, b);
        return {
          error,
          data:
            (
              data as unknown as
                | (DatiConfronto["storico"][number] & {
                    contratto_id: string;
                  })[]
                | null
            )?.map((x) => ({ ...x, id: x.contratto_id + "-" + x.versione })) ??
            [],
        };
      }),
    ]);
    const costi = [
      ...new Set(
        fatture.flatMap((f) => (f.company_cost_id ? [f.company_cost_id] : [])),
      ),
    ];
    const dubbi = new Set<string>();
    for (let j = 0; j < costi.length; j += 60) {
      const { data, error } = await db
        .from("company_costs")
        .select(
          "id,category,supplier_id,conto_generale_id,ripartizione_categorie",
        )
        .eq("company_id", azienda)
        .in("id", costi.slice(j, j + 60));
      if (error) throw error;
      for (const c of data)
        if (
          !c.supplier_id &&
          !c.conto_generale_id &&
          c.category?.toLowerCase() === "materiali" &&
          (!Array.isArray(c.ripartizione_categorie) ||
            !c.ripartizione_categorie.length)
        )
          dubbi.add(c.id);
    }
    for (const r of gruppo) {
      const documenti = fatture.filter(
        (f) => f.contratto_subappalto_id === r.id,
      );
      const lotto = sintesi(
        r.id,
        r.descrizione_lavori || r.numero_contratto || r.id,
        {
          contratto: { ...r, elenco_lavori: null },
          sal: sal.filter((s) => s.contratto_id === r.id),
          fatture: documenti,
          ritenute: ritenute.filter((t) => t.contratto_id === r.id),
          storico: storico.filter((z) => z.contratto_id === r.id),
        },
      );
      for (const f of documenti)
        if (
          f.stato !== "rifiutata" &&
          f.company_cost_id &&
          dubbi.has(f.company_cost_id)
        ) {
          lotto.daClassificare.push({
            id: f.id,
            numero: f.numero_fattura ?? f.id,
          });
          lotto.avvisi.push(
            "Fattura " +
              f.numero_fattura +
              " tra i materiali senza fornitore. Verifica il conto di costo.",
          );
        }
      out.push(lotto);
    }
  }
  return out;
}

/** Righe informative: l'approvato non sostituisce il costo del conto economico. */
export function righeContratti(lotti: Lotto[]) {
  return lotti.map(lotto => {
    const aFinire = Math.max(0, cent(lotto.contratto - lotto.approvato));
    const finale = cent(lotto.approvato + aFinire);
    const delta = lotto.budget == null ? null : cent(finale - lotto.budget);
    return { lotto, valori: { budget: lotto.budget, consuntivo: lotto.approvato, aFinire, finale, delta } };
  }).sort((a,b) => (b.valori.delta ?? -Infinity) - (a.valori.delta ?? -Infinity)
    || a.lotto.nome.localeCompare(b.lotto.nome, "it"));
}
