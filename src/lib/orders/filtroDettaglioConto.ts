import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import { quotaAllocata } from "@/lib/orders/quoteCostoCommessa";
import { voceOrdineAcquisto, type VoceConto } from "@/lib/orders/contoEconomicoCommessa";
import {
  partiPerVoce,
  type MappaContoVoce,
} from "@/lib/orders/vociCantierePerConto";
/** Che cosa si sta aprendo: una voce del conto, un tipo di fornitore o una fase di lavoro. */
export type FiltroCostiVoce =
  | { per: "voce"; voce: VoceConto }
  /** Solo i costi diretti della voce: senza le fatture degli ordini d'acquisto. */
  | { per: "conto"; voce: VoceConto }
  | { per: "tipo"; tipo: string }
  /** Le fatture degli ordini d'acquisto; con la voce, solo quelle dei fornitori di quella voce. */
  | { per: "ordini"; voce?: VoceConto }
  | { per: "fase"; faseId: string };

export interface CostoDellaVoce {
  id: string;
  name: string | null;
  amount: number | null;
  category: string | null;
  order_id: string | null;
  allocations: unknown;
  purchase_order_id: string | null;
  order_external_team_id: string | null;
  order_work_phase_id: string | null;
  documento_riferimento: string | null;
  documento_data: string | null;
  ripartizione_categorie: unknown;
  conto_generale_id?: string | null;
  supplier_id?: string | null;
  suppliers: { name: string | null; tipo: string | null } | null;
}

/** La parte del costo che tocca alla commessa: la sua percentuale se è ripartito, tutto se è suo. */
export function quotaDellaCommessa(
  c: Pick<CostoDellaVoce, "order_id" | "amount" | "allocations">,
  orderId: string,
): number {
  const importo = Number(c.amount) || 0;
  if (Array.isArray(c.allocations) && c.allocations.length > 0) {
    return quotaAllocata(c, orderId);
  }
  return c.order_id === orderId ? importo : 0;
}

/**
 * I costi che entrano nel filtro, con la quota della commessa; i più pesanti in cima.
 * Per una voce la quota è la somma delle sole parti del costo che cadono in quella voce.
 */
export function costiDellaVoce(
  costi: CostoDellaVoce[],
  filtro: FiltroCostiVoce,
  orderId: string,
  mappa?: MappaContoVoce | null,
) {
  const righe: Array<{ costo: CostoDellaVoce; quota: number }> = [];
  for (const c of costi) {
    const quota = quotaDellaCommessa(c, orderId);
    if (Math.abs(quota) < 0.005) continue;
    if (filtro.per === "fase") {
      if (c.order_work_phase_id === filtro.faseId)
        righe.push({ costo: c, quota });
      continue;
    }
    if (filtro.per === "ordini") {
      if (c.purchase_order_id && (!filtro.voce || voceOrdineAcquisto(c.suppliers?.tipo) === filtro.voce)) righe.push({ costo: c, quota });
      continue;
    }
    // Le fatture degli ordini d'acquisto stanno nella voce del fornitore («Acquisti e ordini ai fornitori»):
    // aprendo tutta la voce si vedono, aprendo solo i costi diretti o un tipo di fornitore no, sennò si conterebbero due volte.
    if (c.purchase_order_id) {
      if (filtro.per === "voce" && filtro.voce === voceOrdineAcquisto(c.suppliers?.tipo))
        righe.push({ costo: c, quota });
      continue;
    }
    // Le ditte esterne entrano nel conto dal costo della squadra, non dalle loro fatture.
    if (c.order_external_team_id) {
      // Nel dettaglio generale sono documenti di riscontro, mai costi aggiuntivi.
      if (filtro.per === "voce" && filtro.voce === "subappalti")
        righe.push({ costo: c, quota });
      continue;
    }
    const tipo = c.suppliers?.tipo ?? null;
    if (filtro.per === "tipo") {
      if ((tipo ?? "nessuno") === filtro.tipo) righe.push({ costo: c, quota });
      continue;
    }
    const nellaVoce = partiPerVoce(c, {
      mappa,
      tipoFornitore: tipo,
      importo: quota,
    })
      .filter((p) => p.voce === filtro.voce)
      .reduce((s, p) => s + p.importo, 0);
    if (Math.abs(nellaVoce) >= 0.005)
      righe.push({ costo: c, quota: Math.round(nellaVoce * 100) / 100 });
  }
  return righe.sort((a, b) => b.quota - a.quota);
}

/** Le righe di dettaglio fatte dei soli costi diretti di una voce (senza ordini d'acquisto né squadre). */
const CONTO_DEL_DETTAGLIO: Record<
  string,
  Extract<FiltroCostiVoce, { per: "conto" }>["voce"]
> = {
  "fatture-materiali": "materiali",
  "fatture-subappalti": "subappalti",
  "fatture-noleggi": "noleggi",
  "fatture-professionisti": "professionisti",
  "costi-personale": "manodopera",
};

/** Che cosa apre una riga di dettaglio: una fase di lavoro, i costi diretti di una voce, oppure niente. */
export function filtroDelDettaglio(id: string, voce?: VoceConto): FiltroCostiVoce | null {
  const fase =
    /^fase-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-\d+$/i.exec(
      id,
    );
  if (fase) return { per: "fase", faseId: fase[1] };
  if (id === "acquisti") return voce ? { per: "ordini", voce } : { per: "ordini" };
  return CONTO_DEL_DETTAGLIO[id]
    ? { per: "conto", voce: CONTO_DEL_DETTAGLIO[id] }
    : null;
}

// Nel dettaglio di una voce si mostrano solo le parti che l'hanno generata.
// La base di riparto è sempre la quota del cantiere, mai l'importo già filtrato.
export function contiDelDettaglio(c: CostoDellaVoce, filtro: FiltroCostiVoce, orderId: string, mappa?: MappaContoVoce | null) {
  const importo = quotaDellaCommessa(c, orderId);
  if (c.purchase_order_id || c.order_external_team_id || (filtro.per !== "voce" && filtro.per !== "conto"))
    return partiPerCategoria(c, importo);
  return partiPerVoce(c, { mappa, tipoFornitore: c.suppliers?.tipo, importo })
    .filter(p => p.voce === filtro.voce)
    .map(p => ({ categoria: p.conto, importo: p.importo }));
}
