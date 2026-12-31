/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { caricaDossierEconomico } from "@/lib/orders/dossierEconomico";
import type { QuadroPagamenti } from "@/lib/orders/quadroPagamenti";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";
import type { TrattenutaConto } from "@/lib/orders/ritenutaCommessa";
import { htmlContoEconomico } from "@/lib/orders/contoEconomicoHtml";
import { isValidElement } from "react";
import { createOrdinePDFDocument } from "@/components/orders/OrdinePDF";

function testo(v: unknown): string {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(testo).join(" ");
  if (isValidElement<{ children?: unknown }>(v)) return testo(v.props.children);
  return "";
}

// Database finto: ogni tabella risponde coi suoi dati, qualunque filtro.
function dbFinto(tabelle: Record<string, unknown>, rpc: unknown) {
  const query = (dati: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "not", "order", "filter", "contains", "range", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: dati, error: null as null });
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: Array.isArray(dati) ? dati : [], error: null as null }).then(ok);
    return q;
  };
  return { from: (t: string) => query(tabelle[t] ?? []), rpc: async (name: string) => ({ data: name === "commessa_costo_personale_per_fase" ? (tabelle.order_employees ?? []) : rpc, error: null as null }) };
}

const tabelle: Record<string, unknown> = {
  orders: { order_code: "DEMO-2026-N008", description: "Locali commerciali", percentuale_avanzamento: 50, work_start_date: "2026-02-01", work_end_date: "2026-07-31" },
  v_ordine_marginalita: { preventivo_contratto: 56648.71, variazioni_approvate: 0, preventivo_totale: 56648.71, costo_acquisti: 24189, costo_materiali_magazzino: 0,
    costo_manodopera: 15204.52, costo_provvigioni: 0, costo_rimborsi_km: 0, costo_errori: 0, costo_diretto: 1727.79, consuntivo: 41121.31, margine: 15527.4, margine_perc: 27.4 },
  order_employees: [{ phase_id: "f1", total_cost: 4000, cost_preventivo: 5000 }],
  order_external_teams: [{ phase_id: "f2", total_cost: 11204.52, cost_preventivo: 12000, vat_rate: 0 }],
  order_work_phases: [
    { id: "f1", name: "Demolizioni", position: 1, status: "completata", percentuale: 100, importo_venduto: 8000 },
    { id: "f2", name: "Impianti", position: 2, status: "in_corso", percentuale: 40, importo_venduto: 20000 },
  ],
  order_items: [{ id: "i1", phase_id: "f2", quantity: 1, unit_price: null, discount_percent: null, purchase_price: 25000, standard_cost: null }],
  company_costs: [{ id: "c1", order_id: "o", amount: 1727.79, allocations: [], purchase_order_id: null, order_external_team_id: null, suppliers: { tipo: "noli_servizi" } }],
};
const quadro: QuadroPagamenti = {
  oggi: "2026-10-31",
  rate: [{ id: "r1", label: "Acconto 30%", type: "deposit", amount: 18694.07, fattura: "1/2026", is_paid: true, scaduta: false, paid_date: "2026-03-15", expected_date: "2026-03-15" }],
  sal_cliente: [], mezzi_stimati: null,
  uscite: [{ stato: "da_pagare", chiave: "costo:c1", pagato: 0, fatture: "FT 9", importo: 2107.9, residuo: 2107.9, scadenza: "2026-11-20", categoria: "noleggi",
    contratto: null, pagato_il: null, quota_pct: 100, ripartito: false, origine_id: "c1", controparte: "Noleggi Srl", descrizione: "Gru", ha_ricevuta: false,
    riferimento: null, origine_tipo: "costo", senza_fattura: false, maturato_lordo: null, ritenute: null }],
};

describe("dossier economico della commessa", () => {
  it("tiene gli ordini aperti fuori dal sostenuto e li riconcilia col totale in stampa", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    d.conto.costiConsuntivo = 4631.33;
    const html = htmlContoEconomico(d, { ragione_sociale: "Demo" }, {
      mostraMargini: false, mostraIncassi: false, impegnoAcquisti: 11748,
    });
    expect(html).toContain("Costi e impegni</th>");
    expect(html).toContain("4.631,33");
    expect(html).toContain("Ordini aperti · 11.748,00");
    expect(html).toContain("Costi e impegni · 16.379,33");
  });
  it("la trattenuta bancaria è una riga del conto, non della cassa", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    const stampa = (trattenuta?: TrattenutaConto) => htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: true, mostraIncassi: true, trattenuta });
    const colonne = { budget: 2000, consuntivo: 1685.53, aFinire: 314.47, finale: 2000, delta: 0 };
    expect(stampa()).not.toContain("Trattenuta bancaria");
    const con = stampa({ colonne, daVerificare: false });
    expect(con).toContain("Trattenuta bancaria<small>costo senza fattura</small>");
    expect(con).toContain("1.685,53");
    expect(con).toContain("Margine dopo trattenuta");
    expect(con).toContain('Saldo di cassa</small><b class="">18.694,07');
  });
  it("chiusa senza SAL e fatturata: la stampa parla di contratto, non di SAL", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    const html = htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: true, mostraIncassi: true, baseSal: d.conto.ricavi, baseContratto: true });
    expect(html).toContain("Contratto fatturato");
    expect(html).not.toMatch(/Margine su SAL|Ricavi su SAL|sul SAL confermato/);
  });
  it("non stampa percentuali di fase su un venduto superiore al contratto", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    d.fasi[0].economia.venduto = d.conto.ricavi;
    const html = htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: true, mostraIncassi: true });
    expect(html).toContain("Venduto delle fasi superiore al contratto di 20.000,00");
    expect(html).not.toContain("Margine sul venduto della fase.");
  });
  it("ricostruisce il costo di fase con il prezzo del lotto restituito anche oltre la prima pagina", async () => {
    const x = { order_item_id: "i1", stock_item_id: "x", movement_type: "scarico", lot_number: "A", quantity: 10, unit_cost: 10 };
    const y = { ...x, stock_item_id: "y", lot_number: "B", quantity: 100, unit_cost: 1 };
    const reso = { ...x, movement_type: "carico", quantity: 2, rientro_commessa: true };
    const db = dbFinto({ ...tabelle, purchase_order_items: [{ order_item_id: "i1", quantity: 1, line_total: 200 }] }, quadro);
    const from = db.from;
    db.from = t => {
      const q = from(t);
      if (t === "warehouse_movements") q.range = (start: number) => ({
        data: start === 0 ? [x, y, ...Array(498).fill({ ...reso, rientro_commessa: false })] : [reso],
        error: null as null,
      });
      return q;
    };
    const d = await caricaDossierEconomico(db, "o");
    expect(d.fasi[1].economia.consuntivo.materiali).toBe(180);
  });
  it("il conto per voce torna col consuntivo della vista; fasi, incassi e pagamenti ci sono", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o", { strutturaMensile: 1000 });
    expect(d.conto.costiConsuntivo).toBe(41121.31);
    const per = Object.fromEntries(d.conto.righe.map((r) => [r.key, r.consuntivo]));
    expect(per).toMatchObject({ materiali: 24189, manodopera: 4000, subappalti: 11204.52, noleggi: 1727.79 });
    expect(d.conto.righe.find((r) => r.key === "subappalti")?.preventivo).toBe(12000);
    expect(d.fasi.map((f) => [f.nome, f.economia.venduto])).toEqual([["Demolizioni", 8000], ["Impianti", 20000]]);
    expect(d.totaliQuadro).toMatchObject({ incassato: 18694.07, daPagare: 2107.9 });
    expect(d.conto.struttura.consuntivo).not.toBeNull();

    const html = htmlContoEconomico(d, { ragione_sociale: "Demo Azienda 2 S.r.l." }, { mostraMargini: true, mostraIncassi: true });
    for (const t of ["Preventivo e consuntivo per voce", "Fasi di lavorazione", "Incassi dal cliente", "Pagamenti della commessa", "Margine dopo struttura (stima)", "Noleggi Srl", "Acconto 30%", "41.121,31"]) {
      expect(html).toContain(t);
    }
    const suSal = htmlContoEconomico(d, { ragione_sociale: "Demo" }, {
      mostraMargini: true, mostraIncassi: false, baseSal: d.conto.ricavoMaturato,
    });
    expect(suSal).toContain("Margine su SAL");
    expect(suSal).not.toContain("Contratto meno costi e impegni");
    expect(suSal).not.toContain("Incassi dal cliente");
    if (process.env.CONTO_HTML_PROVA) writeFileSync(process.env.CONTO_HTML_PROVA, html);
  });

  it("riconcilia la fattura sulla fase una sola volta ed esclude il costo già nella squadra", async () => {
    const costi = [{ ...(tabelle.company_costs as object[])[0], order_work_phase_id: "f1" }];
    const db = dbFinto({ ...tabelle, company_costs: [...costi, {
      ...costi[0], id: "squadra", order_external_team_id: "t", amount: 11204.52,
    }] }, quadro);
    const d = await caricaDossierEconomico(db, "o");
    const base = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    expect(d.fasi[0].economia.costoConsuntivo - base.fasi[0].economia.costoConsuntivo).toBeCloseTo(1727.79);
    expect(d.conto.costiConsuntivo).toBe(base.conto.costiConsuntivo);
  });

  it("senza SAL il documento dice la perdita già prevista, col segno del limite", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    const base = { ricavi: { budget: 10000, maturati: null as number | null, finali: 10000 }, struttura: { budget: null as number | null, maturata: null as number | null, futura: null as number | null } };
    const voce = { key: "materiali", label: "Materiali", budget: 5000, maturato: 4631.33, coperto: 5948 };
    const stampa = (libero: number | null) => htmlContoEconomico(d, { ragione_sociale: "Demo" }, {
      mostraMargini: false, mostraIncassi: false, baseSal: null, previsione: previsioneAFinire({ ...base, voci: [{ ...voce, libero }] }) });
    const aperta = stampa(null).replace(/\s/g, " ");
    expect(aperta).toContain("SAL non disponibile");
    expect(aperta).toMatch(/class="bad"><b>≤ -579,33 €/);
    expect(aperta).toMatch(/≥ 10\.579,33 €/);
    expect(aperta).toContain("Mancano le stime di Materiali");
    const chiusa = stampa(0).replace(/\s/g, " ");
    expect(chiusa).toMatch(/<b>-579,33 €/);
    expect(chiusa).not.toContain("≤");
    expect(htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: false, mostraIncassi: false, previsione: null })).toContain("Previsione a fine lavori non disponibile");
    expect(htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: false, mostraIncassi: false })).not.toContain("Previsione a fine lavori");
  });

  it("senza i permessi su margini e incassi quelle parti non escono", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    const html = htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: false, mostraIncassi: false });
    expect(html).not.toContain("Margine dopo struttura (stima)");
    expect(html).not.toContain("Acconto 30%");
    expect(html).not.toContain("Flussi mensili");
    expect(html).not.toContain("Margine diretto");
    expect(html).not.toContain("Incassi dal cliente");
  });

  it("a chi vede i costi ma non gli importi, ricavi e venduto delle fasi escono «—», non zero", async () => {
    // Il contratto e il venduto delle fasi arrivano vuoti dal database.
    const d = await caricaDossierEconomico(dbFinto({ ...tabelle,
      v_ordine_marginalita: { ...(tabelle.v_ordine_marginalita as object), preventivo_contratto: 0, preventivo_totale: 0, margine: null, margine_perc: null },
      order_work_phases: (tabelle.order_work_phases as object[]).map(f => ({ ...f, importo_venduto: null as null })) }, quadro), "o");
    const celle = (html: string, riga: string) => [...html.match(new RegExp(`<tr[^>]*><td>(?:<b>)?${riga}[\\s\\S]*?</tr>`))![0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => c[1].replace(/<[^>]+>/g, "").trim());
    const stampa = (importiRiservati: boolean) => htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: false, mostraIncassi: false, importiRiservati });
    const ricavi = celle(stampa(true), "Ricavi"), fase = celle(stampa(true), "Demolizioni");
    expect(ricavi.join(" ")).not.toMatch(/\d/);
    expect(fase[2]).toBe("—");
    // Il costo della fase resta.
    expect(fase.join(" ")).toContain("4.000,00");
    expect(celle(stampa(false), "Ricavi").join(" ")).toMatch(/0,00/);
  });

  it("nel Riepilogo commessa una variante senza importo ha «—», una da zero euro ha 0,00", () => {
    const varianti = (impatto_economico: number | null) => testo(createOrdinePDFDocument({ order: { id: "o", order_code: "X", total_amount: 1000, vat_rate: 22 }, items: [],
      showCosts: false, showMargins: false, varianti: [{ titolo: "Massetto", status: "approvato", impatto_economico, impatto_giorni: 2 }] })).replace(/\s+/g, " ");
    expect(varianti(null)).toMatch(/Massetto\s+Approvata\s+—\s+\+2gg/);
    expect(varianti(0)).toMatch(/Massetto\s+Approvata\s+\+?0,00 €\s+\+2gg/);
  });

  it("il Riepilogo commessa usa il dossier: conto per voce, fasi, pagamenti e margine dei costi registrati", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    const doc = createOrdinePDFDocument({ order: { id: "o", order_code: "DEMO-2026-N008", total_amount: 56648.71, vat_rate: 10 }, items: [], showCosts: true, showMargins: true, dossier: d });
    const t = testo(doc).replace(/\s+/g, " ");
    for (const atteso of ["Conto economico per voce", "Economia delle fasi", "Pagamenti della commessa", "ANALISI MARGINE (COSTI REGISTRATI)", "Noleggi e mezzi", "Demolizioni"]) expect(t).toContain(atteso);
    expect(t).toContain("15.527,40");
    expect(t).not.toContain("Margine Lordo");
    const senza = testo(createOrdinePDFDocument({ order: { id: "o", order_code: "X", total_amount: 1000, vat_rate: 22 }, items: [], showCosts: false, showMargins: false, dossier: d }));
    expect(senza).not.toContain("Conto economico per voce");
  });
});

it("stampa usando il consuntivo e il quadro già caricati, rispettando la visibilità delle uscite", async () => {
  const { canonicalOrderEconomics } = await import("@/lib/orders/economics");
  const consuntivoAttuale = canonicalOrderEconomics(tabelle.v_ordine_marginalita as Parameters<typeof canonicalOrderEconomics>[0]);
  const db = dbFinto(tabelle, quadro);
  const controllato = {
    from: (nome: string) => {
      if (nome === "v_ordine_marginalita") throw Error("Secondo caricamento del consuntivo");
      return db.from(nome);
    },
    rpc: (nome: string) => {
      if (nome === "commessa_quadro_pagamenti") throw Error("Secondo caricamento del quadro");
      return db.rpc(nome);
    },
  };
  const opzioni = { consuntivoAttuale, quadroAttuale: quadro };
  const visibile = await caricaDossierEconomico(controllato, "o", opzioni);
  expect(visibile.quadro).toBe(quadro);
  expect(visibile.conto.costiConsuntivo).toBe(41121.31);
  const ridotto = await caricaDossierEconomico(controllato, "o", {...opzioni, conUscite:false});
  expect(ridotto.quadro).toBeNull();
});

describe("fonti in errore e budget assenti nel documento", () => {
  /** Il database finto, con le tabelle indicate in errore. */
  const conErrore = (guaste: string[], dati = tabelle, uscite: unknown = quadro) => {
    const db = dbFinto(dati, uscite);
    const errore = { data: null as null, error: { message: "errore 500" } };
    return { ...db, from: (t: string) => {
      const q = db.from(t);
      if (guaste.includes(t)) q.then = (ok: (v: unknown) => unknown) => Promise.resolve(errore).then(ok);
      return q;
    } };
  };
  const stampa = (d: Awaited<ReturnType<typeof caricaDossierEconomico>>) =>
    htmlContoEconomico(d, { ragione_sociale: "Demo" }, { mostraMargini: true, mostraIncassi: true });
  const subPagato = { ...quadro, uscite: [{ ...quadro.uscite[0], chiave: "sub:1", origine_tipo: "subappalto" as const, origine_id: "k1",
    stato: "pagato" as const, pagato: 500, importo: 500, residuo: 0, pagato_il: "2026-04-10" }] };
  const conFatture = { ...tabelle, orders: { ...(tabelle.orders as object), company_id: "A" },
    prima_nota_entries: [{ cost_id: "c9", entry_date: "2026-04-10", amount: 500 }],
    fatture_ricevute: [{ company_cost_id: "c9", contratto_subappalto_id: "k1" }] };

  it("voci di fase in errore: il documento non si genera", async () => {
    await expect(caricaDossierEconomico(conErrore(["order_work_phase_voci"]), "o")).rejects.toMatchObject({ message: "errore 500" });
  });
  it.each([["order_employees", "manodopera"], ["order_salespeople", "provvigioni"]])("%s in errore: il documento dichiara la parte mancante", async (tabella, parte) => {
    const d = await caricaDossierEconomico(conErrore([tabella]), "o");
    expect(d.nonDisponibili).toEqual([parte]);
    const html = stampa(d);
    expect(html).toContain(`Dati non disponibili · pagamenti ${parte === "manodopera" ? "della manodopera" : "delle provvigioni"}`);
    expect(html).toContain("Pagato (parziale)");
    // Il saldo e i flussi senza quelle uscite sarebbero falsi.
    expect(html).toMatch(/Saldo di cassa<\/small><b class="">—/);
    expect(html).not.toContain("<h2>Flussi mensili</h2>");
  });
  it.each(["prima_nota_entries", "fatture_ricevute"])("%s in errore: niente flussi con date incerte", async (tabella) => {
    const d = await caricaDossierEconomico(conErrore([tabella], conFatture, subPagato), "o");
    expect(d.nonDisponibili).toEqual(["datePagamenti"]);
    expect(d.dateSub).toBeUndefined();
    const html = stampa(d);
    expect(html).toContain("Dati non disponibili · date dei pagamenti ai subappaltatori");
    expect(html).not.toContain("<h2>Flussi mensili</h2>");
    // Gli importi pagati non dipendono dalle date.
    expect(html).not.toContain("Pagato (parziale)");
  });
  it("senza errori non dichiara niente e i flussi ci sono", async () => {
    const d = await caricaDossierEconomico(dbFinto(conFatture, subPagato), "o");
    expect(d.nonDisponibili).toEqual([]);
    const html = stampa(d);
    expect(html).not.toContain("Dati non disponibili");
    expect(html).toContain("<h2>Flussi mensili</h2>");
  });

  /** Le celle della fase: nome, avanzamento, venduto, budget, sostenuto, scarto, margine. */
  const celle = (html: string, nome: string) => {
    const tabella = html.slice(html.indexOf("<h2>Fasi di lavorazione</h2>"));
    const riga = tabella.slice(tabella.indexOf(`<tr><td>${nome}</td>`)).split("</tr>")[0];
    return [...riga.matchAll(/<td>(.*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").replace(/\u00a0/g, " "));
  };
  const conFase = (extra: Record<string, unknown>) => ({ ...tabelle,
    order_work_phases: [...(tabelle.order_work_phases as object[]), { id: "f3", name: "Rifiniture", position: 3, status: "in_corso", percentuale: 10, importo_venduto: 1500 }], ...extra });
  it("fase con costo e senza budget: trattino su budget e scarto", async () => {
    const dati = conFase({ company_costs: [{ ...(tabelle.company_costs as object[])[0], order_work_phase_id: "f3", amount: 505.05 }],
      v_ordine_marginalita: { ...(tabelle.v_ordine_marginalita as object), costo_diretto: 505.05, consuntivo: 39898.57 } });
    const html = stampa(await caricaDossierEconomico(dbFinto(dati, quadro), "o"));
    expect(celle(html, "Rifiniture").slice(3, 6)).toEqual(["—", "505,05 €", "—"]);
    // Le fasi con un budget restano confrontate.
    expect(celle(html, "Demolizioni").slice(3, 6)).toEqual(["5.000,00 €", "4.000,00 €", "-1.000,00 €"]);
  });
  it("lo zero salvato su un'assegnazione senza budget non è un budget", async () => {
    const dati = conFase({ order_external_teams: [...(tabelle.order_external_teams as object[]), { phase_id: "f3", total_cost: 100, cost_preventivo: 0, vat_rate: 0 }] });
    const html = stampa(await caricaDossierEconomico(dbFinto(dati, quadro), "o"));
    expect(celle(html, "Rifiniture").slice(3, 6)).toEqual(["—", "100,00 €", "—"]);
  });
  it("uno zero vero resta zero: sostenuto nullo e previsto a zero con una fonte", async () => {
    const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
    Object.assign(d.fasi[0].economia, { costoPrevisto: 0, costoConsuntivo: 0, scostamento: 0 });
    expect(celle(stampa(d), "Demolizioni").slice(3, 6)).toEqual(["0,00 €", "0,00 €", "in linea"]);
  });
});

it("stampa imponibile, IVA, totale cliente e stima solo per gli importi visibili", async () => {
  const d = await caricaDossierEconomico(dbFinto(tabelle, quadro), "o");
  for (const importiRiservati of [false, true]) {
    const html = htmlContoEconomico(d, { ragione_sociale: "Demo" }, {
      mostraMargini: false, mostraIncassi: false, baseSal: null, stimaOperativa: 2556, importiRiservati,
      importiCliente: { contratto: { netto: 12600, iva: 2772, lordo: 15372, media: false }, sal: null },
    });
    for (const voce of ["Imponibile 12.600,00", "IVA 2.772,00", "Con IVA 15.372,00", "2.556,00"]) {
      expect(html.includes(voce)).toBe(!importiRiservati);
    }
  }
});
