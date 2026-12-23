/**
 * Un pagamento con la data di oggi si registra anche subito dopo mezzanotte.
 *
 * Il database lavora in UTC: tra mezzanotte e l'una (le due con l'ora legale) `current_date` è ancora ieri, e un
 * controllo come `if p_data > current_date then raise exception` rifiuta come «futuro» un pagamento datato oggi.
 * Trovato il 23/12/2026 in otto funzioni (scadenze, costi, SAL delle ditte, assegni, storni); una nona, il saldo di
 * una fattura ricevuta, scriveva la data di ieri. Le corregge 20300117131500. Il giorno giusto è quello italiano:
 * `(now() at time zone 'Europe/Rome')::date`.
 *
 * Qui si tengono ferme tre cose: nessun'altra migrazione rimette quel confronto, il browser propone la data di chi
 * lo usa e non quella UTC, e la correzione fa quello che dice sui testi veri, d'inverno e d'estate.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const CARTELLA = "supabase/migrations";
const CORREZIONE = "20300117131500_pagamenti_oggi_in_italia.sql";
/**
 * Lo storico, già in produzione. I rifiuti li sistema la correzione qui sopra; restano il registro del subappalto e il
 * carico del materiale, che non sono pagamenti, e qualche data predefinita che nessuno usa.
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

const senzaCommenti = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, "");
const trovati = (sql: string): string[] => {
  if (!/current_date|::\s*date/i.test(sql)) return [];
  const codice = senzaCommenti(sql);
  return CONFRONTI_VIETATI.flatMap((r): string[] => codice.match(r) ?? []);
};
/** Solo i confronti, senza le date predefinite scritte nella firma. */
const confronti = (sql: string) => trovati(sql).filter((riga) => !/^function/i.test(riga));
const leggi = (file: string) => readFileSync(`${CARTELLA}/${file}`, "utf8");

describe("nessun'altra migrazione confronta la data di un pagamento con current_date", () => {
  it("fuori dallo storico si usa il giorno italiano, qualunque numero abbia il file", () => {
    const note = new Set([...STORICHE, CORREZIONE]);
    const colpevoli = readdirSync(CARTELLA)
      .filter((f) => f.endsWith(".sql") && !note.has(f))
      .flatMap((f) => trovati(leggi(f)).map((riga) => `${f}: ${riga.replace(/\s+/g, " ")}`));
    expect(
      colpevoli,
      `Tra mezzanotte e l'una (le due d'estate) current_date è ancora ieri e questi controlli rifiutano la data di oggi.\nUsa (now() at time zone 'Europe/Rome')::date:\n${colpevoli.join("\n")}`,
    ).toEqual([]);
  }, 30_000);

  it("riconosce il difetto dov'era davvero, e non scambia una scadenza per un pagamento", () => {
    expect(STORICHE.filter((f) => !trovati(leggi(f)).length), "nello storico solo file che ce l'hanno").toEqual([]);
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
    ]) expect(trovati(vietato), vietato).toHaveLength(1);
    for (const permesso of [
      "where due_date > current_date", "if data_scadenza > current_date then", "if v.data_prossima > current_date then", "if p_data > current_date + 3650 then",
      "if p_data>(now() at time zone 'Europe/Rome')::date then", "-- if p_data > current_date then", "coalesce(p_data, current_date)",
      "least(current_date, make_date(p_anno, 12, 31))", "create function public.bilancio(p_data date default current_date)",
    ]) expect(trovati(permesso), permesso).toEqual([]);
  });
});

describe("il browser propone la data di chi registra, non quella UTC", () => {
  it.each([
    "src/hooks/useScadenzario.ts", "src/hooks/useEffetti.ts", "src/lib/orders/expensePayments.ts",
    "src/components/fatturazione/PagamentiSegnatiDaSistemare.tsx", "src/components/subappaltatori/ProposteSalDitta.tsx",
    "src/components/orders/WorkAssignmentRow.tsx", "src/hooks/useOrderWorkPhases.ts", "src/components/warehouse/WarehouseStockTab.tsx",
    "src/components/warehouse/WarehousePurchaseListTab.tsx", "src/components/tesoreria/ManualTransactionsSheet.tsx",
  ])("%s", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/new Date\(\)\.toISOString\(\)\.(?:slice|split|substring)\(/);
  });
});

const id = (n: number) => `c0000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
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

describe("alle 00:30 italiane, sui testi veri delle funzioni", () => {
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

  /** Il messaggio con cui si ferma la chiamata, a un'ora vera decisa qui; niente resta scritto. */
  async function esito(istante: string, chiamata: string): Promise<string> {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(istante) });
    try {
      await db.exec("begin");
      await db.query(`select ${chiamata}`);
      return "registrata";
    } catch (e) {
      return (e as Error).message;
    } finally {
      await db.exec("rollback");
      vi.useRealTimers();
    }
  }

  const ORARI = [
    ["d'inverno, 00:30", "2026-12-22T23:30:00Z", "2026-12-23", "2026-12-24"],
    ["d'estate, 00:30", "2026-07-14T22:30:00Z", "2026-07-15", "2026-07-16"],
    ["d'estate, 01:30", "2026-07-14T23:30:00Z", "2026-07-15", "2026-07-16"],
  ] as const;

  const impronte = async () => (await db.query(`select p.oid::regprocedure::text nome, md5(pg_get_functiondef(p.oid)) impronta from pg_proc p
    where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) order by 1`)).rows;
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
      const una = await impronte();
      await correggi();
      expect(await impronte()).toEqual(una);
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
