// src/test/logic/schedaCommessaInUnaLettura.test.ts
/**
 * La scheda commessa in una lettura sola (23/10/2026): ogni pezzo va sotto la
 * chiave del componente che lo usa, con la forma che il componente si
 * costruirebbe da solo.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { servonoDettagliElenco } from "@/lib/orders/listScope";
import { avanzamentoFasi, fattureDellaCommessa, seminaSchedaCommessa, type SchedaCommessa } from "@/lib/orders/schedaCommessa";

const leggi = (f: string) => readFileSync(resolve(process.cwd(), f), "utf8");

const scheda = (altro: Partial<SchedaCommessa> = {}): SchedaCommessa => ({
  stati: [{ id: "s1", name: "Aperta", position: 1 }],
  fasi: [{ status: "completata", percentuale: null }, { status: "in_corso", percentuale: 50 }, { status: "da_fare", percentuale: null }],
  storia: [{ id: "h1", status_id: "s1" }],
  allegati: Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, file_name: `f${i}.pdf`, file_url: "u", file_type: "pdf", file_size: 1, visible_to_customer: false, created_at: "2026-10-23", thumb_path: null as string | null, order_id: "o1" })),
  prossima_attivita: { id: "t1", title: "Sopralluogo" },
  commessa: { id: "o1", workflow_kind: "commessa", parent_contract_id: null, intervention_reference: null, order_code: "C-1", percentuale_avanzamento: 40 },
  impostazioni_fasi: { peso_media: "uguale", modello_fasi_predefinito: null, controlli_avvio: null },
  fatture_collegate: [{ id: "j1", importo_associato: 300, fattura_id: "f1", company_id: "c1" }],
  fatture_dirette: [{ id: "f1", numero: "1", company_id: "c1" }, { id: "f2", numero: "2", company_id: "c1" }],
  fatture_da_collegamento: [{ id: "f1", numero: "1" }],
  varianti: [{ id: "v1" }],
  rate: [{ id: "r1", fattura: null }],
  materiali: [{ id: "m1" }],
  accessi: [{ id: "x1", profile: null }],
  manodopera_presente: true,
  ticket: null,
  rapportini_da_approvare: 2,
  correzioni_da_approvare: 1,
  bolle_da_verificare: 3,
  fasi_ufficio: [{ id: "u1" }],
  documenti_cliente: null,
  economia: null,
  ...altro,
});

describe("avanzamento delle fasi", () => {
  it("conta fatte, in corso e media come la testata della commessa", () => {
    expect(avanzamentoFasi(scheda().fasi)).toEqual({ total: 3, done: 1, inCorso: 1, avgPct: 50 });
    expect(avanzamentoFasi([])).toEqual({ total: 0, done: 0, inCorso: 0, avgPct: null });
    expect(avanzamentoFasi([{ status: "in_corso", percentuale: 100 }]).done).toBe(1);
  });
});

describe("fatture della commessa", () => {
  it("una per fattura, con la quota assegnata a questa commessa", () => {
    const fatture = fattureDellaCommessa(scheda());
    expect(fatture.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(fatture[0]).toMatchObject({ importo_associato: 300, company_id: "c1" });
    expect(fatture[1].importo_associato).toBeNull();
  });
});

describe("semina della scheda", () => {
  const ids = { id: "o1", companyId: "c1" };

  it("ogni componente trova il suo pezzo sotto la sua chiave", () => {
    const qc = new QueryClient();
    seminaSchedaCommessa(qc, scheda(), ids);
    expect(qc.getQueryData(["orders", "statuses", "c1"])).toHaveLength(1);
    expect(qc.getQueryData(["order-phases-progress", "o1"])).toMatchObject({ total: 3, done: 1 });
    expect(qc.getQueryData(["order-attachments", "o1"])).toHaveLength(10);
    // La finestra Documenti legge tutti i file quando si apre: niente lista tagliata a 8.
    expect(qc.getQueryData(["order-documents-summary", "o1"])).toBeUndefined();
    expect(qc.getQueryData(["order-contract-link", "c1", "o1"])).toEqual({ id: "o1", workflow_kind: "commessa", parent_contract_id: null, intervention_reference: null, order_code: "C-1" });
    expect(qc.getQueryData(["order-avanzamento", "o1"])).toBe(40);
    expect(qc.getQueryData(["peso-media-fasi", "c1"])).toBe("uguale");
    expect(qc.getQueryData(["impostazioni-avvio", "c1"])).toBeUndefined();
    const completa = { modelloFasi: "m1", controlli: ["fasi"], tipiLavoro: ["bagno"], misureRegola: { bagno: "definitive" } };
    qc.setQueryData(["impostazioni-avvio", "c1", "completa"], completa);
    seminaSchedaCommessa(qc, scheda(), ids);
    expect(qc.getQueryData(["impostazioni-avvio", "c1", "completa"])).toEqual(completa);
    expect(qc.getQueryData(["ordine-fatture", "o1", "c1"])).toBeUndefined();
    expect(qc.getQueryData(["ordini-variazione", "o1", "c1"])).toHaveLength(1);
    expect(qc.getQueryData(["orders", "installments", "o1"])).toHaveLength(1);
    expect(qc.getQueryData(["order-items", "o1"])).toHaveLength(1);
    expect(qc.getQueryData(["order-campo-assignments", "o1"])).toHaveLength(1);
    expect(qc.getQueryData(["order-workforce-presence", "o1"])).toBe(true);
    expect(qc.getQueryData(["campo-rapportini-ordine", "o1", "da-approvare"])).toBe(2);
    expect(qc.getQueryData(["campo-da-approvare-conteggi", "o1"])).toEqual({ correzioni: 1, bolle: 3 });
    expect(qc.getQueryData(["commessa-fasi-ufficio", "o1", "riepilogo"])).toHaveLength(1);
  });

  it("il costo zero senza ore richiede il controllo aggregato, uno zero verificato resta leggibile", () => {
    const qc = new QueryClient();
    const economia: Omit<NonNullable<import("@/lib/orders/schedaCommessa").SchedaCommessa["economia"]>, "dipendenti"> = { canonica: null, mezzi: null, squadre: [], venditori: [], errori: [] };
    const ordine = { ...ids, ambitoEconomico: "demo" };
    const key = ["oes-employees", "o1", "demo"];
    seminaSchedaCommessa(qc, scheda({ economia: { ...economia, dipendenti: [{ total_cost: 208 }, { total_cost: 0 }] } }), ordine);
    expect(qc.getQueryData(key)).toBeUndefined();
    const verificate = [{ total_cost: 0, unpriced: true }];
    seminaSchedaCommessa(qc, scheda({ economia: { ...economia, dipendenti: verificate } }), ordine);
    expect(qc.getQueryData(key)).toEqual(verificate);
  });

  it("margini, assistenza e documenti del cliente solo quando sono arrivati", () => {
    const qc = new QueryClient();
    seminaSchedaCommessa(qc, scheda(), ids);
    expect(qc.getQueryState(["order-economics-canonical", "o1"])).toBeUndefined();
    expect(qc.getQueryState(["order-tickets", "o1", "c1"])).toBeUndefined();
    expect(qc.getQueryState(["documenti-cliente-commessa", "o1"])).toBeUndefined();

    seminaSchedaCommessa(qc, scheda({
      ticket: [{ id: "k1", motivo_gratuito: null }],
      documenti_cliente: [{ id: "d1" }],
      economia: { canonica: { margine: 10 }, mezzi: null, dipendenti: [], squadre: [], venditori: [], errori: [{ amount: 5 }] },
    }), ids);
    expect(qc.getQueryData(["order-economics-canonical", "o1"])).toEqual({ margine: 10 });
    expect(qc.getQueryData(["order-economics-vehicles", "o1"])).toBeNull();
    expect(qc.getQueryData(["oes-errors", "o1"])).toEqual([{ amount: 5 }]);
    expect(qc.getQueryData(["order-tickets", "o1", "c1"])).toHaveLength(1);
    expect(qc.getQueryData(["documenti-cliente-commessa", "o1"])).toHaveLength(1);
  });

  it("senza il motivo dell'intervento gratuito la scheda Assistenza legge da sola", () => {
    const qc = new QueryClient();
    seminaSchedaCommessa(qc, scheda({ ticket: [{ id: "k1" }] }), ids);
    expect(qc.getQueryState(["order-tickets", "o1", "c1"])).toBeUndefined();
  });
});

describe("la migrazione e la pagina", () => {
  const sql = leggi("supabase/migrations/20281023234500_scheda_commessa_in_una_lettura.sql");

  it("legge con i permessi di chi guarda, solo per gli utenti, piano preparato una volta", () => {
    expect(sql).toContain("security invoker");
    expect(sql).toContain("set plan_cache_mode = force_generic_plan");
    expect(sql).toContain("revoke all on function public.scheda_commessa(uuid, uuid, boolean, boolean) from public, anon;");
    expect(sql).toContain("grant execute on function public.scheda_commessa(uuid, uuid, boolean, boolean) to authenticated;");
  });

  it("margini e assistenza solo se la pagina li chiede", () => {
    expect(sql).toContain("if p_con_economia then");
    expect(sql).toContain("case when p_con_ticket then");
    const pagina = leggi("src/pages/azienda/OrderDetail.tsx");
    expect(pagina).toContain('rpc("scheda_commessa"');
    expect(pagina).toContain("p_con_economia: conEconomia, p_con_ticket: conTicket");
    expect(pagina).toContain("const conEconomia = permissions.canViewMargins;");
    expect(pagina).toContain("const conTicket = permissions.canViewTickets;");
  });

  // 22/12/2026: con l'elenco delle rate vuoto per una lettura fallita, «Fatture e incassi» mostrava zero
  // incassato e «Come si paga questa commessa?»: scegliere un piano cancellava le rate vere.
  it("con le rate non lette niente totali né un piano nuovo, e «Riprova» le rilegge", () => {
    const pagina = leggi("src/pages/azienda/OrderDetail.tsx");
    expect(pagina).toContain('const statoRate = rateNonLette ? "errore" : installmentsPending ? "in_caricamento" : "pronto";');
    expect(pagina).toContain('const pianoRateAffidabile = statoRate === "pronto" && pianoRateVerifica.isSuccess');
    expect(pagina).toMatch(/const incassiAffidabili = [^;]*&& pianoRateAffidabile;/);
    expect(pagina).toContain("void pianoRateVerifica.refetch(); if (rateNonLette) void rileggiRate();");
  });

  // 23/12/2026: senza «Venduto e importi» né fatturazione il database rifiuta sempre quelle letture. La pagina le
  // ripeteva ogni 15 secondi e mostrava, in testata e nella scheda, un avviso con «Riprova» che non si chiudeva mai.
  it("chi non vede importi né fatture: niente letture rifiutate, una riga che dice chi li vede", () => {
    const pagina = leggi("src/pages/azienda/OrderDetail.tsx");
    expect(pagina).toContain("const incassiRiservati = !permissions.isLoading && !permissions.loadError && !permissions.canViewOrderAmounts && !permissions.canViewBilling;");
    expect(pagina).toContain("const leggiIncassi = schedaAbilitata && !permissions.loadError && !incassiRiservati &&");
    expect(pagina).toContain("order?.id === id && order?.company_id === companyId");
    expect(pagina).toContain("useFattureByOrdine(leggiIncassi ? id : undefined)");
    expect(pagina).toContain("usePianoRateVerificato(companyId, id, leggiIncassi)");
    expect(pagina).toMatch(/const avvisoQuoteFatture = incassiRiservati \? <p role="status"/);
    expect(pagina).toContain(": incassiRiservati ? null : !incassiAffidabili ? (avvisoQuoteFatture === vistaInCaricamento ? numeriInCaricamento(isMobile || activeTab !== \"panoramica\") : avvisoQuoteFatture) : inAppalto ?");
  });

  // Il contratto arriva vuoto e le varianti no: «Saldo di 3.904,00 € era previsto il…» era la sola variante con l'IVA.
  it("chi non vede gli importi: nessun contratto, nessuna rata e nessuna scadenza calcolati sulle sole varianti", () => {
    const pagina = leggi("src/pages/azienda/OrderDetail.tsx");
    expect(pagina).toContain("const agreedAmount = permissions.canViewOrderAmounts ? agreedContractValue(order?.total_amount ?? 0, variations.data ?? []) : 0;");
    // Due volte: le rate con le scadenze e il piano di ripiego («Saldo 0,00 €» in «Crea fattura»).
    expect(pagina.split("if (!order || !permissions.canViewOrderAmounts) return [];")).toHaveLength(3);
    expect(pagina).toContain('senzaRate={order.valorizzazione === "a_misura" || interna || !permissions.canViewOrderAmounts}');
    expect(pagina).toContain("const contestoVarianti = { currentNet: permissions.canViewOrderAmounts ? agreedAmount : undefined,");
  });
});

describe("Letture aggiuntive delle commesse", () => {
  it("richiede i nominativi solo per le colonne mostrate e autorizzate", () => {
    const tutte = new Set(["supplier", "salesperson", "labor"]);
    expect(servonoDettagliElenco("table", false, new Set(["customer", "status"]), true)).toBe(false);
    expect(servonoDettagliElenco("pipeline", false, tutte, true)).toBe(false);
    expect(servonoDettagliElenco("table", true, tutte, true)).toBe(false);
    expect(servonoDettagliElenco("table", false, new Set(["labor"]), false)).toBe(false);
    for (const nome of tutte) expect(servonoDettagliElenco("table", false, new Set([nome]), true)).toBe(true);
    expect(leggi("src/pages/azienda/OrdersList.tsx")).toContain("mostraDettagli && orderIds.length > 0");
  });

  it("se una rata diventa ripartita o incompleta non riutilizza le vecchie quote", () => {
    const qc = new QueryClient();
    const ids = { id: "o1", companyId: "c1" };
    const chiave = ["orders", "installments", "o1", "quote-v1"];
    const casi: SchedaCommessa["rate"] = [{ documento_quota_lorda: 0, fattura: null }, { fattura: null }, { documento_quota_lorda: null }];
    for (const rata of casi) {
      seminaSchedaCommessa(qc, scheda({ rate: [] }), ids);
      expect(qc.getQueryData(chiave)).toEqual([]);
      seminaSchedaCommessa(qc, scheda({ rate: [rata] }), ids);
      expect(qc.getQueryState(chiave)?.isInvalidated).toBe(true);
    }
    qc.clear();
  });

  it("100 aperture concorrenti in cache isolate riusano le rate ordinarie e rileggono solo le ripartite", async () => {
    let letture = 0;
    const esiti = await Promise.all(Array.from({ length: 100 }, async (_, i) => {
      const qc = new QueryClient();
      const id = "o" + i;
      const ripartita = i % 5 === 0;
      const rata: { id: string; fattura: null; documento_quota_lorda: number | null } = {
        id: "r" + i, fattura: null, documento_quota_lorda: ripartita ? 50 : null,
      };
      seminaSchedaCommessa(qc, scheda({ rate: [rata] }), { id, companyId: "c" + i });
      const leggiRate = () => qc.fetchQuery({
        queryKey: ["orders", "installments", id, "quote-v1"], staleTime: 120_000,
        queryFn: async () => { letture++; return [{ ...rata, verificata: true }]; },
      });
      const [prima, seconda] = await Promise.all([leggiRate(), leggiRate()]);
      qc.clear();
      return prima[0].id === rata.id && seconda[0].id === rata.id && !!prima[0].verificata === ripartita;
    }));
    expect(esiti.every(Boolean)).toBe(true);
    expect(letture).toBe(20);
  });
});
