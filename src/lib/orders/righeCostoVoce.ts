import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import type { DocumentoCosto } from "@/hooks/useDocumentiCostoCommessa";
import type { PhaseAssignment, PhaseMaterial } from "@/hooks/useOrderWorkPhases";
import type { VoceConto } from "./contoEconomicoCommessa";
import type { MappaContoVoce } from "./vociCantierePerConto";
import { contiDelDettaglio, costiDellaVoce, type CostoDellaVoce } from "./filtroDettaglioConto";
import { quoteDelCosto, vociFattura } from "@/lib/fatturazione/ripartizioneFattura";
import { etichettaCategoria } from "@/lib/fatturazione/contoPerRiga";
import { valorizzaRighe, type MovimentoMagazzino, type RigaAcquisto } from "./economiaFasi";

export type RigaCosto = {
  dataOrigine?: string | null;
  articoloId?: string;
  ordinati?: number;
  umOrdine?: string | null;
  soggetto: string;
  soggettoId?: string | null;
  voce: string;
  fase?: string | null;
  documento: string;
  fatture?: DocumentoCosto[];
  ordine?: string;
  conto?: string;
  quantita?: number | null;
  unita?: string | null;
  prezzo?: number | null;
  cent: number | null;
  riferimento?: boolean;
  registrazioni?: number[];
};
export type Prodotto = {
  order_item_id: string | null;
  description: string | null;
  quantity: number;
  unit_of_measure: string | null;
  unit_price: number | null;
  line_total: number | null;
  price_pending?: boolean | null;
};
export type OrdineCosto = {
  id: string;
  issue_date?: string | null;
  oda_number: string | null;
  registrato: number;
  supplier_id?: string | null;
  suppliers?: { name: string | null; tipo?: string | null } | null;
  prodotti?: Prodotto[];
  fatture?: DocumentoCosto[];
};
type Documenti = { costi: CostoDellaVoce[]; fatture: Map<string, DocumentoCosto> };
type Articolo = Pick<PhaseMaterial, "name" | "id" | "phase_id" | "unita_misura" | "ddt_riga_origine_id">;
type Squadra = Pick<
  PhaseAssignment,
  | "source"
  | "id"
  | "external_team_id"
  | "executor_label"
  | "phase_id"
  | "quantita"
  | "costo_unitario"
  | "cost_consuntivo"
  | "vat_rate"
>;
const cent = (n: number) => Math.round(n * 100);
const numero = (n: unknown) => (n == null || n === "" || !Number.isFinite(Number(n)) ? null : Number(n));
export const sommaRighe = (righe: RigaCosto[]) => righe.reduce((s, r) => s + (r.cent ?? 0), 0);

// Mostra le righe XML solo se la destinazione ed il conto sono certi e quadrano al centesimo.
// Nessun riparto inventato di prezzi o quantità su una quota percentuale.
function prodottiFattura(
  f: DocumentoCosto | undefined,
  costo: CostoDellaVoce,
  orderId: string,
  contoId: string | null,
  categoria: string | null,
  unica: boolean,
  importo: number,
) {
  if (!f || !Array.isArray(f.righe)) return [];
  const quote = quoteDelCosto(costo);
  const assegnate = quote.find((q) => q.order_id === orderId)?.righe;
  if (quote.length > 1 && !assegnate?.length) return [];
  const dettagli = new Map(f.righe.map((r, i) => [Number(r?.numero_linea) || i + 1, r]));
  if (dettagli.size !== f.righe.length) return [];
  const righe = vociFattura(f.righe).flatMap((r) => {
    if (assegnate?.length && !assegnate.includes(r.numero)) return [];
    const codice = f.conti?.[r.numero];
    if (!unica && (!codice || codice !== (contoId ? "conto:" + contoId : categoria))) return [];
    const d = dettagli.get(r.numero);
    return [
      {
        voce: r.descrizione,
        cent: cent(r.imponibile),
        quantita: numero(d?.quantita),
        prezzo: numero(d?.prezzo_unitario),
        unita: typeof d?.unita_misura === "string" ? d.unita_misura : null,
      },
    ];
  });
  return righe.reduce((s, r) => s + r.cent, 0) === importo ? righe : [];
}

export function registrazioniVoce(
  voce: VoceConto,
  orderId: string,
  d: Documenti,
  mappa: MappaContoVoce,
): RigaCosto[] {
  const filtro = { per: "conto", voce } as const;
  return costiDellaVoce(d.costi, filtro, orderId, mappa).flatMap(({ costo: c, quota }) => {
    const f = d.fatture.get(c.id);
    const base = {
      dataOrigine: c.documento_data,
      soggetto: c.suppliers?.name || f?.fornitore || "Fornitore non indicato",
      soggettoId: c.supplier_id,
      fase: c.order_work_phase_id,
      ...(f ? { fatture: [f] } : {}),
      documento: f?.numero || c.documento_riferimento || "Costo diretto",
    };
    const parti = contiDelDettaglio(c, filtro, orderId, mappa);
    const origine = partiPerCategoria(c, quota);
    const unica = origine.length === 1;
    // L'etichetta a video contiene anche il codice. Il riferimento XML usa l'ID del conto.
    const perNome = new Map<string | null, string | null>();
    for (const p of origine) {
      const nome = p.codice_conto ? [p.codice_conto, p.categoria].filter(Boolean).join(" · ") : p.categoria;
      perNome.set(nome, perNome.has(nome) ? null : (p.conto_generale_id ?? null));
    }
    const righe = parti.flatMap(({ categoria, importo }) => {
      const conto = categoria ? etichettaCategoria(categoria) : "Da classificare";
      const dettagli = prodottiFattura(
        f,
        c,
        orderId,
        perNome.get(categoria) ?? null,
        categoria,
        unica,
        cent(importo),
      );
      return dettagli.length
        ? dettagli.map((r) => ({ ...base, conto, ...r }))
        : [{ ...base, conto, voce: unica && c.name ? c.name : conto, cent: cent(importo) }];
    });
    return righe.length && sommaRighe(righe) === cent(quota)
      ? righe
      : [{ ...base, voce: c.name || "Quota commessa", cent: cent(quota) }];
  });
}

export function righeSquadre(assegnazioni: Squadra[], d: Documenti, totale: number): RigaCosto[] {
  if (!cent(totale)) return [];
  const documenti = new Map<string, string[]>();
  const fatture = new Map<string, DocumentoCosto[]>();
  for (const c of d.costi)
    if (c.order_external_team_id) {
      const id = c.order_external_team_id;
      const documento = d.fatture.get(c.id);
      if (documento) fatture.set(id, [...(fatture.get(id) ?? []), documento]);
      const numero = documento?.numero || c.documento_riferimento;
      if (numero) documenti.set(id, [...(documenti.get(id) ?? []), numero]);
    }
  const righe = assegnazioni
    .filter((a) => a.source === "team" && a.cost_consuntivo)
    .map((a) => ({
      soggetto: a.executor_label || "Ditta non indicata",
      soggettoId: a.external_team_id,
      fase: a.phase_id,
      voce: "Squadra esterna",
      ...(fatture.has(a.id) ? { fatture: fatture.get(a.id) } : {}),
      documento: documenti.get(a.id)?.join(", ") || "Assegnazione",
      quantita: a.quantita,
      prezzo: a.costo_unitario,
      riferimento: true,
      cent: cent(a.cost_consuntivo / (1 + (a.vat_rate ?? 0) / 100)),
    }));
  // La vista può escludere ditte già coperte da fatture. Non attribuire la differenza per tentativi.
  return sommaRighe(righe) === cent(totale) ? righe : [];
}

export function righeAcquisti(
  ordini: OrdineCosto[],
  articoli: Articolo[],
  materiali: { acquisti: RigaAcquisto[]; movimenti: MovimentoMagazzino[] },
  costi: CostoDellaVoce[],
  documenti = new Map<string, DocumentoCosto>(),
): RigaCosto[] {
  const righe: RigaCosto[] = [];
  const perId = new Map(articoli.map((a) => [a.id, a]));
  const perArticolo = new Map<string, Set<OrdineCosto>>();
  const perOrdine = new Map<string, CostoDellaVoce[]>();
  for (const c of costi)
    if (c.purchase_order_id) {
      const lista = perOrdine.get(c.purchase_order_id) ?? [];
      lista.push(c);
      perOrdine.set(c.purchase_order_id, lista);
    }
  const base = (o: OrdineCosto) => ({
    soggetto: o.suppliers?.name || "Fornitore non indicato",
    soggettoId: o.supplier_id,
    dataOrigine: o.issue_date,
    ordine: o.id,
    documento: o.oda_number || "Ordine",
    conto: "Acquisti",
  });
  for (const o of ordini) {
    const prodotti = o.prodotti ?? [];
    for (const p of prodotti)
      if (p.order_item_id) {
        const lista = perArticolo.get(p.order_item_id) ?? new Set();
        lista.add(o);
        perArticolo.set(p.order_item_id, lista);
      }
    const registrato = cent(o.registrato);
    if (!registrato) continue;
    const spese = perOrdine.get(o.id) ?? [];
    const perIdFattura = new Map((o.fatture ?? []).map((f) => [f.id, f]));
    for (const c of spese) {
      const f = documenti.get(c.id);
      if (f && !perIdFattura.has(f.id)) perIdFattura.set(f.id, f);
    }
    const fatture = [...perIdFattura.values()];
    const fasi = [...new Set(spese.map((c) => c.order_work_phase_id))];
    const coperto = spese.reduce((s, c) => s + cent(Number(c.amount)), 0) === registrato;
    const fase = coperto && fasi.length === 1 ? fasi[0] : null;
    const intero =
      prodotti.length > 0 &&
      prodotti.every((p) => !p.price_pending && p.line_total != null) &&
      prodotti.reduce((s, p) => s + cent(Number(p.line_total)), 0) === registrato;
    const registrazioni = spese.map((c) => Number(c.amount));
    const dettaglio = registrazioni.length > 1 && coperto ? registrazioni : undefined;
    // Prezzi della fattura solo con attribuzione certa, senza ripartire quantità a percentuale.
    const fattura = fatture.length === 1 && spese.length === 1 ? documenti.get(spese[0].id) : undefined;
    if (fattura && coperto && fattura.quota != null && cent(fattura.quota) === registrato) {
      const dettagli = prodottiFattura(fattura, spese[0], spese[0].order_id ?? "", null, null, true, registrato);
      const articolo =
        prodotti.length === 1 && prodotti[0].order_item_id ? perId.get(prodotti[0].order_item_id) : null;
      if (dettagli.length && (fase || prodotti.length === 1)) {
        for (const r of dettagli)
          righe.push({
            ...base(o),
            ...r,
            ...(articolo && dettagli.length === 1
              ? { articoloId: articolo.id, ordinati: prodotti[0].quantity, umOrdine: prodotti[0].unit_of_measure }
              : {}),
            fase: fase || articolo?.phase_id,
            fatture,
          });
        continue;
      }
    }
    // Più fasi sullo stesso ODA extra. Non replicare quantità o prezzi
    // d'ordine sulle singole registrazioni, che possono essere acconti.
    const perFase = coperto && fasi.length > 1 && !prodotti.some((p) => p.order_item_id);
    for (const p of prodotti) {
      const a = p.order_item_id ? perId.get(p.order_item_id) : null;
      righe.push({
        ...base(o),
        fatture: perFase ? undefined : fatture,
        articoloId: a?.id,
        ordinati: p.quantity,
        umOrdine: p.unit_of_measure,
        voce: (a?.ddt_riga_origine_id && a.name) || p.description || a?.name || "Fornitura",
        fase: fase || a?.phase_id,
        quantita: p.quantity,
        unita: p.unit_of_measure || a?.unita_misura,
        prezzo: p.price_pending ? null : p.unit_price,
        riferimento: true,
        registrazioni: !perFase && prodotti.length === 1 ? dettaglio : undefined,
        cent: perFase ? null : prodotti.length === 1 ? registrato : intero ? cent(Number(p.line_total)) : null,
      });
    }
    if (perFase) {
      for (const c of spese)
        righe.push({
          ...base(o),
          fatture: documenti.has(c.id) ? [documenti.get(c.id)!] : [],
          voce: c.name || "Quota registrata",
          fase: c.order_work_phase_id,
          cent: cent(Number(c.amount)),
        });
    } else if (!prodotti.length || (prodotti.length > 1 && !intero))
      righe.push({ ...base(o), fatture, voce: "Registrato sull’ordine", fase, cent: registrato });
  }
  const { resiPerArticolo, costo } = valorizzaRighe(materiali.acquisti, materiali.movimenti);
  for (const [id, valore] of resiPerArticolo) {
    const ordini = perArticolo.get(id);
    const a = perId.get(id);
    const origine =
      ordini?.size === 1 ? base([...ordini][0]) : { soggetto: "Resi su acquisti", documento: "Magazzino" };
    if (cent(valore))
      righe.push({
        ...origine,
        voce: "Reso · " + (a?.name || "Materiale"),
        fase: a?.phase_id,
        cent: -cent(valore),
      });
  }
  const coperti = new Set(materiali.acquisti.map((a) => a.order_item_id));
  for (const [id, valore] of costo)
    if (!coperti.has(id) && cent(valore)) {
      const a = perId.get(id);
      righe.push({
        soggetto: "Magazzino",
        documento: "Scarichi netti",
        articoloId: a?.id,
        voce: a?.name || "Materiale",
        fase: a?.phase_id,
        cent: cent(valore),
      });
    }
  return righe;
}
