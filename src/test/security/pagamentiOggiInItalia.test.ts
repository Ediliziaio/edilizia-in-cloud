/**
 * La data di oggi vale anche subito dopo mezzanotte: per i pagamenti e per tutto il resto.
 *
 * Il database lavora in UTC: tra mezzanotte e l'una (le due con l'ora legale) `current_date` è ancora ieri, e un
 * controllo come `if p_data > current_date then raise exception` rifiuta come «futuro» un pagamento datato oggi.
 * Trovato il 23/12/2026 in otto funzioni (scadenze, costi, SAL delle ditte, assegni, storni); una nona, il saldo di
 * una fattura ricevuta, scriveva la data di ieri. Le corregge 20300117131500. Gli altri casi li corregge
 * 20300117140000: carichi, matricole, offerte delle ditte, stampa del giornale e presenze che rifiutavano oggi, anticipi
 * compensati letti alla data di ieri, date messe dal database. Il giorno giusto è quello italiano:
 * `(now() at time zone 'Europe/Rome')::date`.
 *
 * Vale anche per gli orari: un sopralluogo chiesto a Silvio per le 9 finiva alle 10 (d'estate alle 11), a qualunque ora.
 *
 * Qui si tengono ferme tre cose: nessun'altra migrazione rimette quei confronti, browser e server usano la data italiana
 * e non quella UTC, e le correzioni fanno quello che dicono sui testi veri, d'inverno e d'estate.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDaysISO, nextOccurrence, todayISO } from "@/lib/silvio/giorniPromemoria";
import { richiestaRichiamo } from "../../../supabase/functions/_shared/ediliziaCustomerTools";
import { dataOraItaliana, istanteItaliano } from "../../../supabase/functions/_shared/oraItaliana";
import { SILVIO_TOOLS, type ToolContext } from "../../../supabase/functions/_shared/silvioTools";
import { DbFinto } from "../helpers/dbFinto";

const CARTELLA = "supabase/migrations";
const CORREZIONE = "20300117131500_pagamenti_oggi_in_italia.sql";
const ALTRI_CASI = "20300117140000_date_oggi_in_italia_altri_casi.sql";
/**
 * Lo storico, già in produzione: quello che c'è di sbagliato lo sistemano le due correzioni qui sopra.
 * Conta il nome e non il numero: un ramo rimasto aperto può arrivare con una versione più bassa di quelle già applicate.
 * Qui si aggiunge solo un file che cita il testo vecchio per sostituirlo.
 */
const STORICHE = [
  "20260309185729_08f1802d-0507-4e6d-90f9-82ff717b1195_part26.sql",
  "20260309191908_53c44f23-e750-4169-9314-3779b620565b_part11.sql",
  "20281028060000_pagamenti_spese_atomici.sql",
  "20281028060010_pagamenti_spese_collaudo_correzioni.sql",
  "20281028060040_riconciliazione_uscite_atomica.sql",
  "20290203100000_tesoreria_resto_bonifici_e_cassa_ricevute.sql",
  "20290420120000_registro_subappalto_commessa.sql",
  "20290423106000_compensazioni_anticipi_fornitori.sql",
  "20290430150100_annulla_saldo_fattura_ricevuta_singolo.sql",
  "20290627101000_registra_pagamenti_permessi_staff.sql",
  "20290702100000_effetti_pagamento.sql",
  "20290801083000_ciclo_materiali_integrato.sql",
  "20290803092000_fattura_incassi_quote_ledger.sql",
  "20290811180000_scadenze_importate_incassi_canonici.sql",
  "20291215170001_proposte_sal_ditta.sql",
];
/** Lo stesso, per gli altri casi. Resta com'è solo il primo, il diario delle provvigioni: segna il giorno in cui una riga cambia. */
const STORICHE_ALTRI_CASI = [
  "20260523123000_order_commission_ledger.sql",
  "20260309194057_4c3090cc-aad5-4934-8208-d58f00a92c37_part3.sql",
  "20280244000000_incasso_fattura_nativa_in_prima_nota.sql",
  "20280920130000_incasso_una_sola_riga_in_prima_nota.sql",
  "20281028060040_riconciliazione_uscite_atomica.sql",
  "20281121100000_fatture_emesse_rate_dall_xml.sql",
  "20290131100000_scadenze_fattura_per_rata.sql",
  "20290211120000_contabilita_fine_anno.sql",
  "20290312170000_contabilita_correzioni_lotto3.sql",
  "20290312230000_contabilita_lotto_c_incassi_pagamenti.sql",
  "20290312240000_contabilita_lotto_d_completezza.sql",
  "20290423106000_compensazioni_anticipi_fornitori.sql",
  "20290423107000_ottimizza_scadenzario_fonti.sql",
  "20290423121000_fatture_ricevute_saldi.sql",
  "20290504093000_acconti_fornitori_da_banca.sql",
  "20290510092000_pagamento_costo_stesso_saldo_elenco.sql",
  "20290524130000_banca_registra_divisa.sql",
  "20290524150000_prima_nota_note_credito_ritenuta.sql",
  "20290618100000_togli_il_pagamento_dalla_fattura.sql",
  "20290627101000_registra_pagamenti_permessi_staff.sql",
  "20290630150000_dettaglio_pagamento_come_elenco.sql",
  "20290630160000_candidati_riconciliazione_veloci.sql",
  "20290706500000_fatture_non_registrate_nello_scadenzario.sql",
  "20290716110000_uscite_senza_documento.sql",
  "20290717100000_pagata_senza_niente_dietro.sql",
  "20290803092000_fattura_incassi_quote_ledger.sql",
  "20290811130000_ricevute_saldo_prove_effettive.sql",
  "20290813000000_fattura_conto_generale_piano.sql",
  "20290901150000_stipendi_scadenza_per_cedolino.sql",
  "20290901700000_candidati_movimento_per_data.sql",
  "20290901800000_rate_fornitori_stato_dalle_prove.sql",
  "20290902092000_rate_prove_reversibili.sql",
  "20290902093000_scadenzario_quote_miste.sql",
  "20291213101000_hr_stipendi_acconti.sql",
  "20291215134500_togli_pagamento_rate_miste.sql",
  "20291215230200_letture_saldi_tesoreria.sql",
  "20291216063010_matricole_documento_lotto.sql",
  "20300102090000_chiusura_mese_guidata.sql",
  "20300115092000_contabilita_scritture_a_comando.sql",
];
/** Delle paghe: riscrive la funzione degli stipendi com'era, e ALTRI_CASI la corregge. Va applicata prima. */
const PAGHE = "20300116151100_paghe_mensilita_e_copie_archivio.sql";

// Una data scelta da chi registra. Le scadenze e le date previste nel futuro ci stanno di casa: restano fuori.
const DATA = String.raw`(?!\w*(?:scad|due|fine|fino|_end|end_|valid|expir|start|iniz|previst|expected|limite|termine|prossim))\w*(?:data|date|giorno|pagat[ao]_il|incassat[ao]_il)\w*(?!\w|\s*\()(?:\s*::\s*date)?`;
const OGGI_UTC = String.raw`\(*\s*(?:current_date|(?:now\s*\(\s*\)|clock_timestamp\s*\(\s*\)|current_timestamp|localtimestamp)\s*::\s*date)\b(?!\s*[-+])`;
const CONFRONTI_VIETATI = [
  String.raw`(?<!\w)${DATA}\s*>\s*${OGGI_UTC}`,
  String.raw`${OGGI_UTC}\s*<\s*(?:\w+\.)?${DATA}`,
  String.raw`(?<!\w)${DATA}\s+not\s+between\s+[^;]{1,80}?\s+and\s+${OGGI_UTC}`,
  String.raw`\bleast\s*\(\s*(?:\w+\.)?${DATA}\s*,\s*${OGGI_UTC}`,
  String.raw`\bleast\s*\(\s*${OGGI_UTC}\s*,\s*(?:\w+\.)?${DATA}`,
  // Chi paga o storna senza dire la data riceve quella predefinita: in UTC lo storno nascerebbe prima del pagamento.
  String.raw`function\s+[\w.]*(?:storn|pagament|paga_|paid|incass|sald[oa]|effett|reverse)\w*\s*\([^;$]{0,800}?\w*(?:data|date|giorno)\w*\s+date\s+default\s+current_date`,
].map((schema) => new RegExp(schema, "gi"));
/** Gli altri casi. Un `coalesce(p_data, current_date)` qualunque resta fuori: lo usano letture e rendiconti, dove non rifiuta niente. */
const ALTRI_VIETATI = [
  // Un anticipo compensato letto alla data del server: il debito chiuso o riaperto oggi non cambia fino all'una.
  String.raw`\b(?:anticipi_compensati_costo|anticipi_compensazioni_al|anticipi_compensazioni_costo|previsionale_compensazioni_anticipi)\s*\([^()]*,\s*(?:\w+\s*(?:=>|:=)\s*)?${OGGI_UTC}`,
  // Il materiale arrivato oggi, la stampa fino a oggi, il mese che comincia oggi; e lo storno che va datato oggi.
  String.raw`\b(?:arrivo|p_al|p_mese)\s*>\s*${OGGI_UTC}`,
  String.raw`\bdata_registrazione\s*(?:<>|!=|is\s+distinct\s+from)\s*${OGGI_UTC}`,
  // La data di un pagamento, di uno storno o di una compensazione messa dal database.
  String.raw`\bcoalesce\s*\(\s*(?:\w+\.)?(?:(?:p_)?payment_date|paid_date|(?:p_)?data_pagamento|booking_date|pagato_\w+)(?:\s*::\s*date)?\s*,\s*${OGGI_UTC}`,
  String.raw`\bleast\s*\(\s*coalesce\s*\([^()]*payment_date[^()]*\)\s*,\s*${OGGI_UTC}`,
  String.raw`\bgreatest\s*\(\s*${OGGI_UTC}\s*,\s*(?:\w+\.)?data_registrazione`,
  String.raw`\b\w*efficace\w*\s+date\s*:=\s*${OGGI_UTC}`,
].map((schema) => new RegExp(schema, "gi"));

const senzaCommenti = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, "");
const trovati = (sql: string, vietati = [...CONFRONTI_VIETATI, ...ALTRI_VIETATI]): string[] => {
  if (!/current_date|::\s*date/i.test(sql)) return [];
  const codice = senzaCommenti(sql);
  return vietati.flatMap((r): string[] => codice.match(r) ?? []);
};
/** Solo i confronti dei pagamenti, senza le date predefinite scritte nella firma. */
const confronti = (sql: string) => trovati(sql, CONFRONTI_VIETATI).filter((riga) => !/^function/i.test(riga));
const leggi = (file: string) => readFileSync(`${CARTELLA}/${file}`, "utf8");

describe("nessun'altra migrazione usa la data del server al posto di quella italiana", () => {
  it("fuori dallo storico si usa il giorno italiano, qualunque numero abbia il file", () => {
    const note = new Set([...STORICHE, ...STORICHE_ALTRI_CASI, PAGHE, CORREZIONE, ALTRI_CASI]);
    const colpevoli = readdirSync(CARTELLA)
      .filter((f) => f.endsWith(".sql") && !note.has(f))
      .flatMap((f) => trovati(leggi(f)).map((riga) => `${f}: ${riga.replace(/\s+/g, " ")}`));
    expect(
      colpevoli,
      `Tra mezzanotte e l'una (le due d'estate) current_date è ancora ieri: la data di oggi viene rifiutata, o si scrive quella di ieri.\nUsa (now() at time zone 'Europe/Rome')::date:\n${colpevoli.join("\n")}`,
    ).toEqual([]);
  }, 30_000);

  it("riconosce il difetto dov'era davvero, e non scambia una scadenza per un pagamento", () => {
    expect(STORICHE.filter((f) => !trovati(leggi(f), CONFRONTI_VIETATI).length), "nello storico solo file che ce l'hanno").toEqual([]);
    expect(STORICHE_ALTRI_CASI.filter((f) => !trovati(leggi(f), ALTRI_VIETATI).length), "anche per gli altri casi").toEqual([]);
    const attesi: Record<string, number> = {
      "20281028060000_pagamenti_spese_atomici.sql": 4,
      "20290430150100_annulla_saldo_fattura_ricevuta_singolo.sql": 1,
      "20290702100000_effetti_pagamento.sql": 2,
      "20291215170001_proposte_sal_ditta.sql": 1,
    };
    const visti = Object.keys(attesi).map((f) => [f, confronti(leggi(f)).length]);
    expect(Object.fromEntries(visti)).toEqual(attesi);
    for (const vietato of [
      "if p_data>current_date then", "if new.entry_date > now()::date then", "if current_date < p_payment_date then",
      "if (riga->>'data')::date > CURRENT_DATE then", "least(giorno, current_date)", "if p_data not between date '2000-01-01' and current_date then",
      "CREATE FUNCTION public.storna_pagamenti_costo(p_costo uuid, p_data date DEFAULT CURRENT_DATE)",
      "create or replace function private.incasso_nuovo(p_importo numeric(12,2), p_data_incasso date default current_date, p_note text)",
      "or arrivo>current_date or residuo<n then", "if p_al > current_date then", "or p_mese > now()::date then", "if new.data_registrazione<>current_date then",
      "v := public.anticipi_compensati_costo(c.company_id, c.id, current_date);", "from private.anticipi_compensazioni_al(p_company, p_al => current_date) a",
      "set paid_date = coalesce(new.payment_date, now()::date)", "least(coalesce(i.payment_date, i.due_date), current_date)",
      "greatest(current_date, s.data_registrazione)", "v_efficace date := current_date;",
    ]) expect(trovati(vietato), vietato).toHaveLength(1);
    for (const permesso of [
      "where due_date > current_date", "if data_scadenza > current_date then", "if v.data_prossima > current_date then", "if p_data > current_date + 3650 then",
      "if p_data>(now() at time zone 'Europe/Rome')::date then", "-- if p_data > current_date then", "coalesce(p_data, current_date)",
      "least(current_date, make_date(p_anno, 12, 31))", "create function public.bilancio(p_data date default current_date)",
      "from private.anticipi_compensazioni_al(p_company, p_al) a", "public.anticipi_compensati_costo(c.company_id,c.id,(now() at time zone 'Europe/Rome')::date)",
      "where p_al >= current_date", "coalesce(new.payment_expected_date, current_date)",
    ]) expect(trovati(permesso), permesso).toEqual([]);
  }, 30_000);
});

const GIORNO_UTC = /new Date\(\)\.toISOString\(\)\.(?:slice|split|substring)\(/;

describe("il browser usa la data di chi lo sta usando, non quella UTC", () => {
  it.each([
    "src/hooks/useScadenzario.ts", "src/hooks/useEffetti.ts", "src/lib/orders/expensePayments.ts",
    "src/components/fatturazione/PagamentiSegnatiDaSistemare.tsx", "src/components/subappaltatori/ProposteSalDitta.tsx",
    "src/components/orders/WorkAssignmentRow.tsx", "src/hooks/useOrderWorkPhases.ts", "src/components/warehouse/WarehouseStockTab.tsx",
    "src/components/warehouse/WarehousePurchaseListTab.tsx", "src/components/tesoreria/ManualTransactionsSheet.tsx",
    "src/components/orders/CreaFatturaDialog.tsx", "src/components/tesoreria/DistintaDocumentiArea.tsx",
    "src/components/fatturazione/RiepilogoFatturaRicevuta.tsx", "src/components/orders/EsposizioneCommessa.tsx",
    "src/hooks/useEsposizioneCommessa.ts", "src/hooks/useMargineBreakdown.ts", "src/components/opportunities/ConvertiClienteServizioDialog.tsx",
    "src/pages/campo/CampoVerbale.tsx", "src/pages/campo/CampoBuoniPasto.tsx", "src/components/orders/generali/design/RiquadroCantiereOperazione.tsx",
    "src/hooks/useTariffaVarianti.ts", "src/components/settings/TariffaVariantiEditor.tsx", "src/lib/planimetrie/fornituraPavimento.ts",
    "src/components/planimetrie/editor/InterventiEdiliziDialog.tsx",
  ])("%s", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(GIORNO_UTC);
  });

  it.each([
    "src/components/employees/ExternalTeamAttachments.tsx", "src/components/users/UserAvailabilityTab.tsx",
    "src/components/silvio/SilvioProgrammatePanel.tsx", "src/lib/silvio/giorniPromemoria.ts",
  ])("%s: nemmeno un giorno scelto o spostato passa dall'UTC", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/\.toISOString\(\)\s*\.(?:slice|split|substring)\(/);
  });
});

describe("i promemoria restano nel giorno italiano", () => {
  const fuso = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Europe/Rome";
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterAll(() => {
    vi.useRealTimers();
    if (fuso === undefined) delete process.env.TZ; else process.env.TZ = fuso;
  });

  it.each([
    ["le 00:30 d'inverno", "2026-12-22T23:30:00Z", "2026-12-23", "2026-12-24"],
    ["l'01:30 d'estate", "2026-07-14T23:30:00Z", "2026-07-15", "2026-07-16"],
    ["le 23:30 della notte dell'ora solare", "2026-10-24T21:30:00Z", "2026-10-24", "2026-10-25"],
    ["mezzogiorno", "2026-12-23T11:00:00Z", "2026-12-23", "2026-12-24"],
  ])("%s: «Oggi» e «Domani» sono quelli veri", (_quando, istante, oggi, domani) => {
    vi.setSystemTime(new Date(istante));
    expect([todayISO(), addDaysISO(1)]).toEqual([oggi, domani]);
  });

  it.each([
    ["daily", "2026-12-24"], ["weekly", "2026-12-30"], ["monthly", "2027-01-23"], ["yearly", "2027-12-23"],
  ])("un promemoria di mercoledì 23 che si ripete %s torna il %s", (ricorrenza, atteso) => {
    for (const istante of ["2026-12-22T23:30:00Z", "2026-12-23T11:00:00Z"]) {
      vi.setSystemTime(new Date(istante));
      expect(nextOccurrence("2026-12-23", ricorrenza), istante).toBe(atteso);
    }
  });
});

describe("chi scrive dopo mezzanotte viene richiamato nel giorno giusto", () => {
  afterAll(() => vi.useRealTimers());

  it.each([
    ["le 00:30 d'inverno", "2026-12-22T23:30:00Z", "2026-12-23", "2026-12-24"],
    ["l'01:30 d'estate", "2026-07-14T23:30:00Z", "2026-07-15", "2026-07-16"],
    ["la notte che dura un'ora in più", "2026-10-24T22:30:00Z", "2026-10-25", "2026-10-26"],
    ["mezzogiorno", "2026-12-23T11:00:00Z", "2026-12-23", "2026-12-24"],
  ])("%s: urgente oggi, altrimenti domani", async (_quando, istante, oggi, domani) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(istante) });
    const scadenza = async (urgenza: string) => {
      const righe: Array<Record<string, unknown>> = [];
      const tabella = {
        select: () => tabella, eq: () => tabella, limit: async () => ({ data: [] as unknown[] }),
        insert: (riga: Record<string, unknown>) => { righe.push(riga); return tabella; },
        single: async () => ({ data: { id: "attivita" }, error: null as null }),
      };
      const contesto = { suffix: null, rawPhone: "", fallbackCreatedBy: null } as unknown as Parameters<typeof richiestaRichiamo>[2];
      await richiestaRichiamo({ from: () => tabella } as never, "azienda", contesto, { motivo: "Infiltrazione", urgenza }, null);
      return righe[0].due_date;
    };
    expect([await scadenza("urgente"), await scadenza("")]).toEqual([oggi, domani]);
  });
});

describe("il server chiede la data italiana per nome: senza il fuso direbbe ancora quella UTC", () => {
  it.each([
    "platform-mcp/logistica.ts", "billing-payment-push/index.ts", "silvio-execute-action/index.ts", "_shared/ediliziaCustomerTools.ts",
    "whatsapp-ai-processor/tools/operaio/carica_scontrino.ts", "elevenlabs-webhook/index.ts", "candidatura-submit/index.ts",
    "email-ai-assistant/index.ts",
  ])("%s", (file) => {
    const codice = readFileSync(`supabase/functions/${file}`, "utf8");
    expect(codice).toContain('new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" })');
    expect(codice).not.toMatch(GIORNO_UTC);
    expect(codice).not.toMatch(/toLocaleDateString\("en-CA"\)|cols\.date\]\s*=\s*new Date\(\)\.toISOString/);
  });

  it("una fattura detta a Silvio senza scadenza scade oggi in Italia", () => {
    expect(readFileSync("supabase/functions/_shared/silvioTools.ts", "utf8"))
      .toContain('const scadenzaIso = toIso(args?.scadenza) ?? dataIso ?? new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });');
  });
});

describe("gli orari detti a Silvio sono quelli italiani", () => {
  // Il server delle edge function gira in UTC: sul Mac di chi sviluppa il difetto non si vedrebbe.
  const fuso = process.env.TZ;
  beforeAll(() => { process.env.TZ = "UTC"; });
  afterAll(() => { if (fuso === undefined) delete process.env.TZ; else process.env.TZ = fuso; });

  const chiedi = async (strumento: string, args: Record<string, unknown>) => {
    const db = new DbFinto({ survey_templates: [{ id: "modello", name: "Rilievo bagno", category: "bagno", company_id: null, is_active: true }] });
    const contesto = { supabase: db.client, companyId: "azienda", userId: "utente", primaryRole: "company_admin" } as unknown as ToolContext;
    const { error } = await SILVIO_TOOLS[strumento].executor(args, contesto) as { error?: string };
    const [surveys, tickets] = [db.righe("surveys"), db.righe("tickets")];
    return { error, sopralluogo: surveys[0]?.scheduled_at, ticket: tickets[0]?.data_intervento_prevista, scritte: surveys.length + tickets.length };
  };

  it.each([
    ["d'inverno", "2026-12-24", "09:00", "2026-12-24T08:00:00.000Z"],
    ["d'estate", "2026-07-15", "09:00", "2026-07-15T07:00:00.000Z"],
    ["senza l'ora valgono le nove", "2026-12-24", "", "2026-12-24T08:00:00.000Z"],
    ["subito dopo mezzanotte il giorno non cambia", "2026-12-24", "00:30", "2026-12-23T23:30:00.000Z"],
    ["la notte in cui torna l'ora solare", "2026-10-25", "01:30", "2026-10-24T23:30:00.000Z"],
    ["il giorno in cui torna l'ora legale", "2027-03-28", "09:00", "2027-03-28T07:00:00.000Z"],
  ])("%s: %s %s", async (_caso, giorno, ora, istante) => {
    const { sopralluogo } = await chiedi("crea_sopralluogo", { tipo_rilievo: "bagno", data_ora: `${giorno} ${ora}`.trim() });
    const { ticket } = await chiedi("crea_ticket_assistenza", { oggetto: "Caldaia ferma", data_prevista: giorno, ora_prevista: ora });
    expect([sopralluogo, ticket]).toEqual([istante, istante]);
    // Riletto come lo mostra l'app, è l'orario che era stato detto.
    expect(dataOraItaliana(istante)).toEqual({ data: giorno, ora: ora || "09:00" });
  });

  it.each([["2026-02-31", "09:00"], ["2026-13-01", "09:00"], ["2026-12-24", "25:00"]])("%s %s non esiste: lo dice e non scrive niente", async (giorno, ora) => {
    for (const [strumento, args] of [
      ["crea_sopralluogo", { tipo_rilievo: "bagno", data_ora: `${giorno} ${ora}` }],
      ["crea_ticket_assistenza", { oggetto: "Caldaia ferma", data_prevista: giorno, ora_prevista: ora }],
    ] as const) {
      const { error, scritte } = await chiedi(strumento, args);
      expect(error, strumento).toMatch(/non valida: usa/);
      expect(scritte, strumento).toBe(0);
    }
  });

  it("senza una data il ticket e il sopralluogo restano senza data", async () => {
    expect((await chiedi("crea_sopralluogo", { tipo_rilievo: "bagno" })).sopralluogo).toBeNull();
    expect((await chiedi("crea_ticket_assistenza", { oggetto: "Caldaia ferma", ora_prevista: "09:00" })).ticket).toBeNull();
  });

  it("andata e ritorno: ogni ora di due anni torna com'era", () => {
    const sbagliate: string[] = [];
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += 3_600_000) {
      const detta = dataOraItaliana(new Date(t).toISOString());
      const tornato = detta && istanteItaliano(detta.data, detta.ora);
      // L'ora che a ottobre si ripete ha due istanti giusti: basta che si rilegga uguale.
      if (tornato !== new Date(t).toISOString() && dataOraItaliana(tornato)?.ora !== detta?.ora) sbagliate.push(`${detta?.data} ${detta?.ora}`);
    }
    expect(sbagliate).toEqual([]);
  });

  it("nessuno strumento di Silvio legge un orario senza dire il fuso", () => {
    expect(readFileSync("supabase/functions/_shared/silvioTools.ts", "utf8")).not.toMatch(/new Date\(`[^`]*T\$\{[^`]*:00`\)/);
  });
});

const id = (n: number) => `c0000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const ORARI = [
  ["d'inverno, 00:30", "2026-12-22T23:30:00Z", "2026-12-23", "2026-12-24"],
  ["d'estate, 00:30", "2026-07-14T22:30:00Z", "2026-07-15", "2026-07-16"],
  ["d'estate, 01:30", "2026-07-14T23:30:00Z", "2026-07-15", "2026-07-16"],
] as const;
/** L'ultimo valore letto, o il messaggio con cui ci si ferma, a un'ora vera decisa qui; niente resta scritto. */
async function alle(db: PGlite, istante: string, comandi: string): Promise<string> {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(istante) });
  try {
    await db.exec("begin");
    const riga = (await db.exec(comandi)).at(-1)?.rows[0] ?? {};
    return String(Object.values(riga)[0]);
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec("rollback");
    vi.useRealTimers();
  }
}
const impronte = async (db: PGlite) => (await db.query(`select p.oid::regprocedure::text nome, md5(pg_get_functiondef(p.oid)) impronta from pg_proc p
  where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) order by 1`)).rows;

/** Ogni strada che registra un pagamento: `oltre` è il primo passo dopo il controllo della data, dove finiscono le tabelle di prova. */
const STRADE: Array<{ nome: string; chiama: (data: string) => string; oltre: RegExp; prima: RegExp; futura?: RegExp }> = [
  { nome: "scadenza, copia piena", chiama: (g) => `private.commercial_raw_rpc_1('${id(1)}',100,'bonifico',${g},null,'banca','${id(9)}')`, oltre: /payment_request_id/, prima: /^Dati pagamento non validi$/ },
  { nome: "scadenza, copia con le regole di riga", chiama: (g) => `private.commercial_rls_rpc_1('${id(1)}',100,'bonifico',${g},null,'banca','${id(9)}')`, oltre: /payment_request_id/, prima: /^Dati pagamento non validi$/ },
  { nome: "SAL della ditta, copia piena", chiama: (g) => `private.commercial_raw_rpc_2('${id(2)}','${id(9)}',100,${g})`, oltre: /sal_sub_pagamenti/, prima: /^Dati pagamento non validi$/ },
  { nome: "SAL della ditta, copia con le regole di riga", chiama: (g) => `private.commercial_rls_rpc_2('${id(2)}','${id(9)}',100,${g})`, oltre: /sal_sub_pagamenti/, prima: /^Dati pagamento non validi$/ },
  { nome: "costo", chiama: (g) => `public.registra_pagamento_costo('${id(3)}','${id(9)}',100,${g})`, oltre: /payment_request_id/, prima: /^Dati pagamento non validi$/ },
  { nome: "storno di un costo", chiama: (g) => `public.storna_pagamenti_costo('${id(3)}',${g})`, oltre: /bank_transaction_id/, prima: /^Data storno non valida$/ },
  { nome: "assegno", chiama: (g) => `public.chiudi_effetto('${id(4)}','pagato',${g},'${id(9)}')`, oltre: /rata_fornitore_id/, prima: /^La data di pagamento non può essere futura$/, futura: /^La data di pagamento non può essere futura$/ },
  { nome: "assegno su fattura divisa tra commesse", chiama: (g) => `public.chiudi_effetto_quote_commesse('${id(4)}',${g},'${id(9)}','[]')`, oltre: /documento_id/, prima: /^Richiesta non valida$/ },
  { nome: "esito dell'assegno", chiama: (g) => `private.effetto_segna_esito('${id(4)}','pagato',${g},'${id(9)}',null)`, oltre: /p\.amount/, prima: /^Data di pagamento non valida$/ },
  { nome: "esito dell'assegno, copia piena", chiama: (g) => `private.commercial_raw_rpc_4('${id(4)}','pagato',${g},'${id(9)}',null)`, oltre: /p\.amount/, prima: /^Data di pagamento non valida$/ },
  { nome: "proposta di SAL della ditta", chiama: (g) => `public.proposta_sal_invia('${id(9)}','${id(5)}',${g},50,'Posa infissi')`, oltre: /^registrata$/, prima: /^Data o importo non valido$/ },
];

describe("i pagamenti alle 00:30 italiane, sui testi veri delle funzioni", () => {
  let db: PGlite;
  const migrazione = leggi(CORREZIONE);
  const correggi = () => db.exec(`begin; ${migrazione}\n commit;`);

  beforeAll(async () => {
    db = new PGlite();
    const veri = readFileSync("src/test/fixtures/pagamenti-oggi/funzioni-prima.sql", "utf8");
    const definizione = (nome: string) => {
      const inizio = veri.indexOf(`CREATE OR REPLACE FUNCTION ${nome}(`);
      return veri.slice(inizio, veri.indexOf("$function$\n;", inizio) + "$function$\n;".length);
    };
    /** La copia `n`: con le regole di riga (invoker), o col nome pubblico scritto nel registro commerciale. */
    const copia = (n: number, nome: string) => definizione(`private.commercial_raw_rpc_${n}`).replace(`private.commercial_raw_rpc_${n}(`, `${nome}(`);
    const involucri: Array<[number, string, string]> = [
      [1, "mark_scadenza_paid_con_richiesta", "uuid,numeric,text,date,text,text,uuid"], [2, "registra_pagamento_sal_sub", "uuid,uuid,numeric,date,text,text,uuid,uuid"],
      [3, "registra_saldo_fattura_ricevuta", "uuid,uuid,date"], [4, "effetto_segna_esito", "uuid,text,date,uuid,uuid"],
    ];
    await db.exec(`
      set timezone='UTC'; set check_function_bodies=off;
      create schema auth; create schema private; create role authenticated; create role service_role; create role anon;
      create function auth.uid() returns uuid language sql as $$select '${id(99)}'::uuid$$;
      create function auth.jwt() returns jsonb language sql as $$select '{"role":"service_role"}'::jsonb$$;
      create function public.puo_gestire_scadenze(uuid) returns boolean language sql as $$select true$$;
      create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
      create function private.puo_gestire_pagamenti_costi(uuid,boolean) returns boolean language sql as $$select true$$;
      create function public.spesa_pagamento_autorizza(uuid) returns void language sql as $$select$$;
      create function public.effetti_autorizza(uuid,boolean) returns void language sql as $$select$$;
      create function public.utente_bloccato() returns boolean language sql as $$select false$$;
      create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
      create function public.assert_company_access(uuid) returns void language sql as $$select$$;
      create function private.office_visible_order(uuid) returns boolean language sql as $$select true$$;
      create function private.office_order_rights(uuid) returns jsonb language sql as $$select '{}'::jsonb$$;
      create function public.puo_gestire_documento_fiscale(uuid,text) returns boolean language sql as $$select true$$;
      create table private.commercial_rpc_versions(signature text primary key, original_definition text not null);
      create table public.invoices(id uuid, external_provider text);
      create table public.scadenze(id uuid, company_id uuid, invoice_id uuid);
      create table public.company_costs(id uuid, company_id uuid);
      create table public.prima_nota_entries(id uuid, company_id uuid, cost_id uuid);
      create table public.bank_transactions(id uuid);
      create table public.sal_subappaltatori(id uuid, company_id uuid);
      create table public.effetti_pagamento(id uuid, company_id uuid, stato text);
      create table public.fatture_ricevute(id uuid);
      create table private.saldi_rapidi_fatture_ricevute(id uuid);
      create table public.contratti_subappalto(id uuid, company_id uuid, subappaltatore_id uuid, stato text);
      create table public.subappaltatori_sicurezza(id uuid, company_id uuid, campo_subappaltatore_id uuid);
      create table public.subappaltatori(id uuid, company_id uuid, user_id uuid, is_active boolean);
      create table public.campo_avvisi_azienda(company_id uuid, sub_vede_pagamenti boolean);
      create table public.proposte_sal_ditta(id uuid, contratto uuid, ditta uuid, autore uuid, periodo date not null, lordo numeric, lavori text);
      create function public.effetto_blocca(uuid) returns public.effetti_pagamento language sql as $$select e from public.effetti_pagamento e where e.id=$1$$;
      create function private.effetto_chiusura_prepara(uuid,uuid,jsonb) returns jsonb language sql as $$select null::jsonb$$;
      insert into public.scadenze values('${id(1)}','${id(90)}'); insert into public.sal_subappaltatori values('${id(2)}','${id(90)}');
      insert into public.company_costs values('${id(3)}','${id(90)}'); insert into public.effetti_pagamento values('${id(4)}','${id(90)}','in_attesa');
      insert into public.contratti_subappalto values('${id(5)}','${id(90)}','${id(6)}','attivo');
      insert into public.subappaltatori_sicurezza values('${id(6)}','${id(90)}','${id(7)}'); insert into public.subappaltatori values('${id(7)}','${id(90)}','${id(99)}',true);
      ${veri}
      ${involucri.map(([n]) => copia(n, `private.commercial_rls_rpc_${n}`).replace("SECURITY DEFINER", "SECURITY INVOKER")).join("\n")}
      ${copia(4, "private.effetto_segna_esito")}
      ${involucri.slice(0, 3).map(([, nome, tipi]) => `create function public.${nome}(${tipi}) returns void language plpgsql as $$begin end$$;`).join("\n")}
      insert into private.commercial_rpc_versions values ${involucri.map(([n, nome, tipi]) => `('${nome}(${tipi})',$testo$${copia(n, `public.${nome}`)}$testo$)`).join(",")};
      set check_function_bodies=on;`);
  }, 60_000);
  afterAll(async () => { vi.useRealTimers(); await db?.close(); });

  const esito = (istante: string, chiamata: string) => alle(db, istante, `select ${chiamata}; select 'registrata'`);
  /** Funzioni e righe del registro commerciale che hanno ancora il confronto sbagliato. */
  const sbagliate = async () => (await db.query<{ nome: string; testo: string }>(`select p.proname nome, p.prosrc testo from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
    union all select signature, original_definition from private.commercial_rpc_versions`)).rows.filter((r) => confronti(r.testo).length).map((r) => r.nome).sort();

  describe("prima della correzione", () => {
    it.each(ORARI)("%s: la data di oggi veniva rifiutata", async (_quando, istante, oggi) => {
      for (const s of STRADE) expect(await esito(istante, s.chiama(`date '${oggi}'`)), s.nome).toMatch(s.prima);
    }, 30_000);

    it("quattro copie piene, quattro con le regole di riga, sei funzioni senza copie e quattro righe del registro", async () => {
      expect(await sbagliate()).toHaveLength(18);
    });
  });

  describe("dopo la correzione", () => {
    beforeAll(correggi, 30_000);

    it.each(ORARI)("%s: oggi passa, domani no e dice perché", async (_quando, istante, oggi, domani) => {
      for (const s of STRADE) {
        expect(await esito(istante, s.chiama(`date '${oggi}'`)), `${s.nome}, oggi`).toMatch(s.oltre);
        expect(await esito(istante, s.chiama(`date '${domani}'`)), `${s.nome}, domani`).toMatch(s.futura ?? /^La data non può essere nel futuro\.$/);
      }
    }, 30_000);

    it("non restano copie indietro e rilanciarla non cambia niente", async () => {
      expect(await sbagliate()).toEqual([]);
      const una = await impronte(db);
      await correggi();
      expect(await impronte(db)).toEqual(una);
    }, 30_000);

    it("chi storna senza dire la data riceve quella italiana", async () => {
      const argomenti = (await db.query<{ v: string }>(`select pg_get_function_arguments(p.oid) v from pg_proc p where p.proname ~ '^(storna_pagamenti_costo|registra_pagamenti_costi)(_autorizzato)?$'`)).rows.map((r) => r.v);
      expect(argomenti).toHaveLength(4);
      for (const a of argomenti) expect(a).toMatch(/p_data date DEFAULT \(\(?now\(\) AT TIME ZONE 'Europe\/Rome'/i);
    });

    it("se una funzione è cambiata si ferma, invece di correggerla a metà", async () => {
      await db.exec("begin; create or replace function public.proposta_sal_invia(p_id uuid, p_contratto uuid, p_data date, p_lordo numeric, p_lavori text) returns void language plpgsql as $$begin end$$;");
      await expect(db.exec(migrazione)).rejects.toThrow(/proposta_sal_invia.*è cambiata/);
      await db.exec("rollback");
    });
  });
});

describe("gli altri casi alle 00:30 italiane, sui testi veri delle funzioni", () => {
  let db: PGlite;
  const migrazione = leggi(ALTRI_CASI);
  const correggi = () => db.exec(`begin; ${migrazione}\n commit;`);
  /** Che cosa corregge lo dice la migrazione stessa: la funzione, in quante copie, la riga. */
  const RIGHE = [...migrazione.matchAll(/\('((?:public|private)\.[^']+)',\s*(\d),\s*\$r\$([\s\S]*?)\$r\$\)/g)]
    .map(([, firma, copie, riga]) => ({ firma, copie: Number(copie), riga }));
  /** Queste girano davvero, col testo di produzione. Delle altre, provate sul database intero, qui bastano firma e riga. */
  const VERE = /^(?:public\.(?:warehouse_receive_oda_autonoma|contabilita_stampa_definitiva|hr_sistema_giornate_mese|spesa_pagamento_sincronizza)|private\.(?:magazzino_matricole_documento|registro_subappalto|contabilita_storno_anticipo|stipendio_cedolino_segue_scadenza))\(/;
  const FINALE = "d text default null, e text default null, f uuid default null";
  const CON_DATA_PREDEFINITA: Record<string, string> = {
    "public.mark_scadenza_paid(uuid,numeric,text,date,text,text)": "(a uuid, b numeric, c text, p_payment_date date default current_date, d text default null, e text default null)",
    "public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)": `(a uuid, b numeric, c text, p_payment_date date default current_date, ${FINALE})`,
    "private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)": `(a uuid, b numeric, c text, p_payment_date date default current_date, ${FINALE})`,
    "public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)": `(a uuid, b uuid, c numeric, p_data date default current_date, ${FINALE}, g uuid default null)`,
  };

  beforeAll(async () => {
    db = new PGlite();
    const veri = readFileSync("src/test/fixtures/pagamenti-oggi/altri-casi-prima.sql", "utf8");
    const carico = veri.slice(veri.indexOf("CREATE OR REPLACE"), veri.indexOf("CREATE OR REPLACE FUNCTION private.magazzino_matricole_documento"));
    const risponde = (valore: string, tipo: string, firme: string[]) => firme.map((f) => `create function ${f} returns ${tipo} language sql as $$select ${valore}$$;`).join("\n");
    const scheletro = (firma: string, n: number) => {
      const righe = RIGHE.filter((r) => r.firma === firma), corpo = righe.map((r) => r.riga).join("\n");
      const nome = firma.slice(0, firma.indexOf("(")), tipi = firma.slice(firma.indexOf("("));
      const crea = (come: string, dentro: string) => `create function ${come}${CON_DATA_PREDEFINITA[firma] ?? tipi} returns ${tipi === "()" ? "trigger" : "void"} language plpgsql as $s$begin ${dentro} end$s$;`;
      if ((righe[0]?.copie ?? 0) < 2) return crea(nome, corpo);
      // Dietro un involucro commerciale la riga non sta nella funzione pubblica: sta nelle sue due copie e nel registro.
      return `${crea(nome, "")} ${crea(`private.commercial_raw_rpc_${n}`, corpo)} ${crea(`private.commercial_rls_rpc_${n}`, corpo)}
        insert into private.commercial_rpc_versions values('${firma.replace("public.", "")}',$t$${corpo}$t$);`;
    };
    const altre = [...new Set([...RIGHE.map((r) => r.firma), ...Object.keys(CON_DATA_PREDEFINITA)])].filter((f) => !VERE.test(f));
    await db.exec(`
      set timezone='UTC'; set check_function_bodies=off;
      create schema auth; create schema private; create role authenticated; create role service_role; create role anon;
      ${risponde(`'${id(99)}'::uuid`, "uuid", ["auth.uid()"])} ${risponde("'authenticated'", "text", ["auth.role()"])}
      ${risponde("true", "boolean", ["public.user_can_access_company(uuid)", "public.has_permission_for_company(uuid,text,uuid)", "private.office_visible_order(uuid)",
        "public.can_see_order(uuid,uuid,uuid)", "public.contabilita_puo_scrivere(uuid)", "public.puo_modificare_persone(uuid)", "public.ai_is_service_role()"])}
      ${risponde("false", "boolean", ["public.utente_bloccato()", "public.utente_e_cliente_esterno()", "public.utente_sola_lettura(uuid)", "private.commercial_rpc_restricted(uuid,uuid[])",
        "public.puo_vedere_scadenze(uuid)"])}
      ${risponde("", "void", ["private.commercial_rpc_assert_legacy(uuid,uuid[])", "public.warehouse_access_v2(uuid,text)", "public.warehouse_location_access_v3(uuid,uuid)", "public.spesa_pagamento_autorizza(uuid)"])}
      ${risponde("lower($1)", "text", ["public.ddt_unita(text)"])} ${risponde("100", "numeric", ["public.spesa_pagamento_totale(uuid)"])}
      ${risponde("0::numeric,null::date", "table(importo numeric, ultima_data date)", ["private.quote_rate_autonome(uuid,uuid)"])}
      create table private.commercial_rpc_versions(signature text primary key, original_definition text not null);
      create table public.fatture_ricevute(id uuid);
      create table public.staff_permissions(company_id uuid, user_id uuid, only_assigned boolean, only_my_warehouse boolean);
      create table public.purchase_orders(id uuid, company_id uuid, supplier_id uuid, delivery_warehouse_id uuid, status text, order_id uuid, oda_number text);
      create table public.purchase_order_items(id uuid, company_id uuid, purchase_order_id uuid, stock_item_id uuid, quantity numeric, quantity_received numeric, unit_of_measure text,
        warehouse_id uuid, ripartito boolean, misura_tipo text, destinazioni_previste jsonb, sku text);
      create table public.ddt_ricezione(id uuid, company_id uuid, warehouse_id uuid, supplier_id uuid, purchase_order_id uuid, destinazione text, stato text, order_id uuid, numero_ddt text,
        has_damages boolean, caricata_a_magazzino_at timestamptz);
      create table public.ddt_righe(id uuid, company_id uuid, ddt_ricezione_id uuid, purchase_order_item_id uuid, quantita numeric, unita_misura text, stock_item_id uuid, codice_articolo text,
        descrizione text, movimento_id uuid, arrivo_registrato_il timestamptz);
      create table public.ddt_consegne(company_id uuid, riga_id uuid);
      create table public.warehouse_oda_scan_receipts_v3(id uuid, company_id uuid, purchase_order_item_id uuid, request_id uuid, ddt_ricezione_id uuid, quantity_received numeric);
      create table public.ricezione_autonoma_ddt_quote(company_id uuid, ricezione_id uuid, ddt_riga_id uuid, quantita numeric);
      create table public.warehouse_stock(id uuid, company_id uuid, warehouse_id uuid, tracking_mode text, name text, unita_misura text);
      create table public.stock_lotti(id uuid); create table public.warehouses(id uuid, company_id uuid, is_active boolean);
      create table public.orders(id uuid, company_id uuid, deleted_at timestamptz, assigned_to uuid, destination_warehouse_id uuid, order_code text, work_address text);
      create table public.subappaltatori(id uuid);
      create table private.registro_subappalto_commessa(order_id uuid primary key, versione integer not null default 0, richieste jsonb not null default '[]', interne jsonb not null default '[]');
      create table public.contabilita_esercizi(company_id uuid, anno integer, stampato_fino_al date, chiuso_il timestamptz, stampe jsonb, aggiornato_il timestamptz, primary key(company_id,anno));
      create table public.contabilita_scritture(id uuid, company_id uuid, esercizio integer, data_registrazione date, storno_di uuid, origine text);
      create table public.contabilita_righe(id uuid, company_id uuid, scrittura_id uuid);
      create table private.compensazioni_anticipi_fornitori(company_id uuid, costo_id uuid, anticipo_riga_id uuid, scrittura_id uuid, data date, importo numeric);
      create table public.company_costs(id uuid, company_id uuid, is_paid boolean, paid_date date);
      create table public.prima_nota_entries(company_id uuid, cost_id uuid, scadenza_id uuid, direction text, amount numeric, entry_date date, reversal_of uuid);
      create table public.scadenze(id uuid, company_id uuid, cost_id uuid, direction text, status text, amount numeric, paid_amount numeric, paid_date date, due_date date, auto_source text);
      create table public.hr_cedolini(company_id uuid, scadenza_id uuid, stato text, data_pagamento date);
      ${veri}
      ${carico.replace("commercial_raw_rpc_1", "commercial_rls_rpc_1").replace("SECURITY DEFINER", "SECURITY INVOKER")}
      create function public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text) returns void language plpgsql as $$begin end$$;
      insert into private.commercial_rpc_versions values('warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)',$testo$${carico}$testo$);
      ${altre.map((f, i) => scheletro(f, i + 10)).join("\n")}
      do $$begin execute format('create function public.scadenzario_periodo(uuid,date,date) returns text language sql as %L',
        format('select %L::text', (select md5(prosrc) from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure))); end$$;
      create trigger storno after insert on public.contabilita_scritture for each row when (new.storno_di is not null) execute function private.contabilita_storno_anticipo();
      create trigger stipendio after update of status on public.scadenze for each row when (new.auto_source='stipendio_cedolino') execute function private.stipendio_cedolino_segue_scadenza();
      insert into public.purchase_orders values('${id(1)}','${id(90)}','${id(2)}','${id(3)}','inviato',null,'ODA-1');
      insert into public.purchase_order_items values('${id(4)}','${id(90)}','${id(1)}','${id(5)}',2,0,'pz',null,false,null,null,'');
      insert into public.ddt_ricezione values('${id(6)}','${id(90)}','${id(3)}','${id(2)}','${id(1)}','magazzino','atteso',null,'77',false,null);
      insert into public.ddt_righe values('${id(7)}','${id(90)}','${id(6)}','${id(4)}',2,'pz',null,'','Caldaia',null,null);
      insert into public.orders values('${id(10)}','${id(90)}');
      insert into private.registro_subappalto_commessa values('${id(10)}',0,'[{"id":"richiesta","righe":[{"id":"posa"}]}]','[]');
      insert into public.contabilita_scritture values('${id(20)}','${id(90)}',2026,'2026-01-10',null,'compensazione');
      insert into public.company_costs values('${id(21)}','${id(90)}',true,'2026-01-10'),('${id(22)}','${id(90)}',false,null);
      insert into private.compensazioni_anticipi_fornitori values('${id(90)}','${id(21)}','${id(23)}','${id(20)}','2026-01-10',100);
      insert into public.scadenze values('${id(24)}','${id(90)}','${id(21)}','uscita','pagata',100,100,'2026-01-10','2026-01-10',null),
        ('${id(30)}','${id(90)}',null,'uscita','da_pagare',1500,0,null,'2026-08-10','stipendio_cedolino');
      insert into public.hr_cedolini values('${id(90)}','${id(30)}','emesso',null);`);
  }, 60_000);
  afterAll(async () => { vi.useRealTimers(); await db?.close(); });

  /** `passa` è quello che succede quando la data va bene: il lavoro è fatto, o ci si ferma al controllo dopo. */
  const RIFIUTI: Array<{ nome: string; prova: (data: string) => string; passa: RegExp; rifiuta: RegExp }> = [
    ...["raw", "rls"].map((copia) => ({ nome: `carico di un ordine, copia ${copia}`, prova: (g: string) => `select private.commercial_${copia}_rpc_1('${id(1)}','${id(3)}',null,${g},'${id(9)}',null)`,
      passa: /^Indica almeno una riga di ordine valida\.$/, rifiuta: /^Indica una data di ricezione valida\.$/ })),
    { nome: "matricole da una bolla", prova: (g) => `select private.magazzino_matricole_documento('${id(90)}','ricevi_ddt',jsonb_build_object('ddt_id','${id(6)}','riga_id','${id(7)}','matricole',array['SN-1'],'data_ricezione',${g}),null,null)`,
      passa: /^Articolo serializzato non disponibile$/, rifiuta: /^Data o residuo non validi$/ },
    { nome: "offerta di una ditta", prova: (g) => `select private.registro_subappalto('${id(90)}','${id(10)}',jsonb_build_object('tipo','offerta','id','richiesta','offerta',jsonb_build_object('data',${g},'prezzi',jsonb_build_object('posa',50))))->>'versione'`,
      passa: /^1$/, rifiuta: /^Verifica data, riferimento e prezzi dell’offerta\.$/ },
    { nome: "stampa definitiva del giornale", prova: (g) => `select public.contabilita_stampa_definitiva('${id(90)}',2026,${g})->>'scritture'`,
      passa: /^1$/, rifiuta: /^Data non valida: dev'essere nell'esercizio e non nel futuro$/ },
    // Lo storno passa solo se è di oggi, e allora il costo torna da pagare: cambiando il solo confronto resterebbe pagato.
    { nome: "storno di una compensazione", prova: (g) => `insert into public.contabilita_scritture values('${id(25)}','${id(90)}',2026,${g},'${id(20)}','storno');
      select is_paid from public.company_costs where id='${id(21)}'`, passa: /^false$/, rifiuta: /^Per riaprire il debito, registra lo storno della compensazione alla data di oggi\.$/ },
  ];
  const BUSTA_PAGATA = `update public.scadenze set status='pagata' where id='${id(30)}'; select data_pagamento::text from public.hr_cedolini`;
  const compensaOggi = (oggi: string) => `insert into private.compensazioni_anticipi_fornitori values('${id(90)}','${id(22)}','${id(23)}','${id(26)}','${oggi}',100);
    select public.spesa_pagamento_sincronizza('${id(22)}')->>'residuo'`;
  /** Il mese delle presenze si vede solo a cavallo del primo: [istante, mese che comincia, mese dopo]. */
  const PRIMO_DEL_MESE = [["2026-12-31T23:30:00Z", "2027-01-01", "2027-02-01"], ["2026-07-31T22:30:00Z", "2026-08-01", "2026-09-01"]];
  const presenze = (mese: string) => `select public.hr_sistema_giornate_mese('${id(90)}','${mese}',null,null)`;
  /** Funzioni e righe del registro commerciale dove resta il giorno del server. */
  const rimaste = async () => (await db.query<{ nome: string }>(`select nome from (select p.proname nome, pg_get_functiondef(p.oid) testo from pg_proc p
    where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) union all select signature, original_definition from private.commercial_rpc_versions) f
    where testo ~* 'current_date|now\\(\\)::date'`)).rows.length;

  describe("prima della correzione", () => {
    it.each(ORARI)("%s: oggi veniva rifiutato, mentre di giorno passava", async (_quando, istante, oggi) => {
      for (const r of RIFIUTI) {
        expect(await alle(db, istante, r.prova(`date '${oggi}'`)), r.nome).toMatch(r.rifiuta);
        expect(await alle(db, `${oggi}T10:00:00Z`, r.prova(`date '${oggi}'`)), `${r.nome}, di giorno`).toMatch(r.passa);
      }
    }, 30_000);

    it.each(ORARI)("%s: la busta nasceva pagata ieri e la compensazione di oggi non si vedeva", async (_quando, istante, oggi) => {
      const ieri = new Date(Date.parse(oggi) - 86_400_000).toISOString().slice(0, 10);
      expect(await alle(db, istante, BUSTA_PAGATA)).toBe(ieri);
      expect(await alle(db, istante, compensaOggi(oggi))).toBe("100");
      for (const [notte, mese] of PRIMO_DEL_MESE) expect(await alle(db, notte, presenze(mese))).toBe("Mese non valido");
    });

    it("la migrazione corregge 42 righe, sparse fra funzioni, copie e registro", async () => {
      expect(RIGHE).toHaveLength(42);
      // Trentatré funzioni da sole, e sette che stanno in due copie più la riga del registro.
      expect(await rimaste()).toBe(33 + 7 * 3);
    });
  });

  describe("dopo la correzione", () => {
    beforeAll(correggi, 30_000);

    it.each(ORARI)("%s: oggi passa, domani no", async (_quando, istante, oggi, domani) => {
      for (const r of RIFIUTI) {
        expect(await alle(db, istante, r.prova(`date '${oggi}'`)), `${r.nome}, oggi`).toMatch(r.passa);
        expect(await alle(db, istante, r.prova(`date '${domani}'`)), `${r.nome}, domani`).toMatch(r.rifiuta);
      }
    }, 30_000);

    it.each(ORARI)("%s: la busta è pagata oggi e la compensazione chiude subito il debito", async (_quando, istante, oggi) => {
      expect(await alle(db, istante, BUSTA_PAGATA)).toBe(oggi);
      expect(await alle(db, istante, compensaOggi(oggi))).toBe("0");
    });

    it("il primo del mese le presenze si sistemano già, quelle del mese dopo no", async () => {
      for (const [notte, mese, prossimo] of PRIMO_DEL_MESE) {
        expect(await alle(db, notte, presenze(mese))).toBe("Correzione non valida");
        expect(await alle(db, notte, presenze(prossimo))).toBe("Mese non valido");
      }
    });

    it("non resta un giorno del server in nessuna copia, e rilanciarla non cambia niente", async () => {
      expect(await rimaste()).toBe(0);
      const una = await impronte(db);
      await correggi();
      expect(await impronte(db)).toEqual(una);
    }, 30_000);

    it("lo scadenzario di un periodo riconosce la nuova impronta e tiene la strada veloce", async () => {
      const { rows } = await db.query<{ letta: string; vera: string }>(`select public.scadenzario_periodo(null,null,null) letta, md5(prosrc) vera from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure`);
      expect(rows[0].letta).toBe(rows[0].vera);
    });

    it("se una funzione è cambiata si ferma, invece di correggerla a metà", async () => {
      await db.exec("begin; create or replace function public.scadenzario_fonti(uuid) returns void language plpgsql as $$begin end$$;");
      await expect(db.exec(migrazione)).rejects.toThrow(/scadenzario_fonti.*è cambiata/);
      await db.exec("rollback");
    });
  });
});
