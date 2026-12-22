/**
 * Programmazione: gli operai vedono solo quello che l'ufficio ha pubblicato, e l'avviso guarda il
 * contenuto (22/12/2026).
 *
 * Prova supabase/migrations/20291231194500_programmazione_operai_versione_pubblicata.sql sopra le funzioni vere —
 * salvare, pubblicare, app di cantiere, «Ok, visto» — in un Postgres in memoria.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { read, routine } from "@/test/helpers/programmazioneCommercialeCanonico";

const MIGRAZIONE = "supabase/migrations/20291231194500_programmazione_operai_versione_pubblicata.sql";
const M = "supabase/migrations/";
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const AZIENDA = id(10), UFFICIO = id(99);
const MARIO = id(20), LUCA = id(21), ANNA = id(22), SENZA_APP = id(23);
const ACCOUNT: Record<string, string> = { [MARIO]: id(50), [LUCA]: id(51), [ANNA]: id(52) };
const MILANO = id(30), MONZA = id(31), DAILY = id(40), DUCATO = id(41), MASSETTI = id(80), PITTURA = id(81);

type Uscita = {
  id: string; orderId: string | null; titolo: string; indirizzo: string | null; inizio: string | null; fine: string | null;
  capo: boolean | null; note: string | null; visto: boolean; cambiato: string[] | null; fase: string | null; compagni: string[]; mezzi: string[];
};
type Esito = { avvisati: number; tolti: number; senza_app: number; persone: number };

const riga = (n: number, x: Record<string, unknown> = {}) => ({
  id: id(700 + n), tipo: "commessa", orderId: MILANO, titolo: "Milano", codice: "O-1", indirizzo: "via Demo 1", faseId: MASSETTI,
  inizio: "08:00", fine: "12:00", persone: [MARIO, LUCA], mezzi: [DAILY], esterni: [] as string[], capoId: MARIO, note: "Chiavi dal custode", ...x,
});

/** La programmazione com'è in produzione prima di questa migrazione. */
async function prima() {
  const db = new PGlite();
  await db.exec(read("src/test/fixtures/programmazioneGiorniAtomici.sql"));
  await db.exec(`
    create table public.companies(id uuid primary key); insert into public.companies values('${AZIENDA}');
    alter table public.mezzi add column stato text default 'in_servizio';
    alter table public.programmazione_giornate add column pubblicata_da uuid;
    alter table public.programmazione_avvisi add column company_id uuid, add column firma text not null, add column avvisato_at timestamptz default now(), add primary key(giornata_id,hr_profilo_id);
    create table public.order_campo_assignments(company_id uuid,order_id uuid,user_id uuid,role_type text,assigned_by uuid,data_inizio date,data_fine_prevista date,is_capocantiere boolean,note text,da_programmazione boolean,unique(order_id,user_id));
    create table public.notifications(n bigserial,company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text);
    create function private.programmazione_scope_fonte(c uuid,r jsonb,u uuid default auth.uid()) returns boolean language sql stable as $$select true$$;
    grant usage on schema private,auth to authenticated;`);
  await db.exec(read(M + "20290724103600_programmazione_fasi_assistenza.sql"));
  const giornata = read(M + "20290613150000_programmazione_giornata.sql");
  await db.exec(routine(giornata, "public.programmazione_pubblica") + routine(giornata, "public.campo_programma_visto"));
  await db.exec(read(M + "20291214200002_programmazione_ultima_pubblicazione.sql"));
  await db.exec(read(M + "20291226100000_programmazione_pubblica_capocantiere_unico.sql"));
  await db.exec(read(M + "20291226140000_programmazione_capocantiere_non_torna_indietro.sql"));
  await db.exec(`
    insert into public.orders(id,company_id,status) values('${MILANO}','${AZIENDA}','in_corso'),('${MONZA}','${AZIENDA}','in_corso');
    insert into public.order_work_phases values('${MASSETTI}','${MILANO}','Massetti'),('${PITTURA}','${MILANO}','Pittura');
    insert into public.hr_profili(id,company_id,user_id,attivo,nome,cognome) values
      ('${MARIO}','${AZIENDA}','${ACCOUNT[MARIO]}',true,'Mario','Demo'),('${LUCA}','${AZIENDA}','${ACCOUNT[LUCA]}',true,'Luca','Demo'),
      ('${ANNA}','${AZIENDA}','${ACCOUNT[ANNA]}',true,'Anna','Demo'),('${SENZA_APP}','${AZIENDA}',null,true,'Ugo','Demo');
    insert into public.mezzi(id,company_id,nome) values('${DAILY}','${AZIENDA}','Daily'),('${DUCATO}','${AZIENDA}','Ducato');`);
  const uno = async <T,>(sql: string, valori: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, valori)).rows[0] ?? {})[0] as T;
  const come = (utente: string) => db.exec(`reset role; select set_config('test.user','${utente}',false); set role authenticated`);
  const domani = await uno<string>("select ((now() at time zone 'Europe/Rome')::date+1)::text");
  const ieri = await uno<string>("select ((now() at time zone 'Europe/Rome')::date-1)::text");
  const versione = async (giorno: string) => { await db.exec("reset role"); return (await uno<number>("select versione from public.programmazione_giornate where giorno=$1::date", [giorno])) ?? 0; };
  return {
    db, uno, domani, ieri,
    salva: async (righe: unknown[], giorno = domani) => { const v = await versione(giorno); await come(UFFICIO); return uno<number>("select public.programmazione_salva($1,$2::date,$3::jsonb,$4,true)", [AZIENDA, giorno, JSON.stringify(righe), v]); },
    pubblica: async (giorno = domani) => { const v = await versione(giorno); await come(UFFICIO); return uno<Esito>("select public.programmazione_pubblica($1,$2::date,$3)", [AZIENDA, giorno, v]); },
    app: async (persona: string, giorno = domani) => { await come(ACCOUNT[persona]); return uno<Uscita[]>("select public.campo_mio_programma($1::date)", [giorno]); },
    visto: async (persona: string, giorno = domani) => { await come(ACCOUNT[persona]); return uno<number>("select public.campo_programma_visto($1::date)", [giorno]); },
    avvisi: async (persona: string) => { await db.exec("reset role"); return (await db.query<{ title: string; body: string }>("select title,body from public.notifications where user_id=$1 order by n", [ACCOUNT[persona]])).rows; },
    applica: async () => { await db.exec("reset role"); await db.transaction(async (t) => { await t.exec(read(MIGRAZIONE)); }); },
    funzione: async (firma: string) => { await db.exec("reset role"); return uno<string>("select pg_get_functiondef($1::regprocedure)", [firma]); },
    svuota: () => db.exec("reset role; delete from public.programmazione_avvisi; delete from public.programmazione_giornate; delete from public.notifications; delete from public.order_campo_assignments"),
  };
}
type Banco = Awaited<ReturnType<typeof prima>>;

describe("la giornata pubblicata, con la migrazione applicata", () => {
  let b: Banco;
  beforeAll(async () => { b = await prima(); await b.applica(); }, 60_000);
  beforeEach(() => b.svuota());
  afterAll(() => b?.db.close());

  it("un ritocco salvato e non pubblicato non cambia niente nell'app, poi arriva tutto insieme", async () => {
    await b.salva([riga(1)]);
    expect(await b.app(MARIO)).toEqual([]);
    await b.pubblica();
    const mario = await b.app(MARIO), luca = await b.app(LUCA);
    expect(mario).toEqual([expect.objectContaining({ orderId: MILANO, titolo: "Milano", indirizzo: "via Demo 1", inizio: "08:00", fine: "12:00", fase: "Massetti", capo: true, note: "Chiavi dal custode", compagni: ["Luca Demo"], mezzi: ["Daily"], visto: false })]);
    expect(luca[0]).toMatchObject({ capo: false, compagni: ["Mario Demo"] });

    await b.salva([riga(1, { titolo: "Milano nord", indirizzo: "via Nuova 9", inizio: "06:30", fine: "10:00", faseId: PITTURA, capoId: ANNA, note: "Cancello B", mezzi: [DUCATO], persone: [MARIO, ANNA] }), riga(2, { orderId: MONZA, titolo: "Monza", inizio: "14:00", fine: "18:00", persone: [MARIO] })]);
    expect(await b.app(MARIO)).toEqual(mario);
    expect(await b.app(LUCA)).toEqual(luca);
    expect(await b.app(ANNA)).toEqual([]);
    expect(await b.avvisi(MARIO)).toHaveLength(1);

    expect(await b.pubblica()).toMatchObject({ avvisati: 2, tolti: 1 });
    expect(await b.app(MARIO)).toEqual([
      expect.objectContaining({ titolo: "Milano nord", indirizzo: "via Nuova 9", inizio: "06:30", fase: "Pittura", capo: false, note: "Cancello B", compagni: ["Anna Demo"], mezzi: ["Ducato"], cambiato: ["lavori della giornata"] }),
      expect.objectContaining({ titolo: "Monza", inizio: "14:00", orderId: MONZA }),
    ]);
    expect(await b.app(LUCA)).toEqual([]);
    expect(await b.app(ANNA)).toEqual([expect.objectContaining({ titolo: "Milano nord", capo: true, cambiato: null })]);
    expect((await b.avvisi(LUCA)).at(-1)?.title).toBe("Cambio di programma: domani non sei più in programma");
  });

  it("una giornata ritoccata resta quella pubblicata anche se in bozza non c'è più nessuno", async () => {
    await b.salva([riga(1)]); await b.pubblica();
    await b.salva([]);
    expect(await b.app(MARIO)).toHaveLength(1);
    expect(await b.pubblica()).toMatchObject({ avvisati: 0, tolti: 2 });
    expect(await b.app(MARIO)).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ["nota", { note: "NON entrare dal cancello A, codice 4471" }, ["nota"]],
    ["nota tolta", { note: null }, ["nota"]],
    ["orario", { inizio: "07:00" }, ["orario"]],
    ["indirizzo", { indirizzo: "via Demo 2" }, ["luogo"]],
    ["lavorazione", { faseId: PITTURA }, ["lavorazione"]],
    ["capocantiere", { capoId: LUCA }, ["capocantiere"]],
    ["compagni", { persone: [MARIO, LUCA, ANNA] }, ["compagni"]],
    ["mezzi", { mezzi: [DUCATO] }, ["mezzi"]],
    ["più cose insieme", { inizio: "07:00", mezzi: [DAILY, DUCATO], note: "Altra" }, ["orario", "mezzi", "nota"]],
    ["cantiere", { orderId: MONZA, titolo: "Monza", indirizzo: "via Monza 1", faseId: null }, ["lavori della giornata"]],
  ])("cambiato: %s → un avviso che lo dice e «Visto» si azzera", async (_nome, cambio, voci) => {
    await b.salva([riga(1)]); await b.pubblica();
    expect(await b.visto(MARIO)).toBe(1);
    await b.salva([riga(1, cambio)]);
    expect((await b.app(MARIO))[0].visto).toBe(true);
    await b.pubblica();
    const avvisi = await b.avvisi(MARIO);
    expect(avvisi).toHaveLength(2);
    expect(avvisi[1].title).toMatch(/^Cambio di programma: domani sei a /);
    expect(avvisi[1].body.split("\n")[0]).toBe(`Cambiato: ${voci.join(", ")}.`);
    // Il testo della nota può avere codici e telefoni: si legge nell'app, non sulla schermata bloccata.
    expect(avvisi[1].body).not.toMatch(/4471|custode|Altra/);
    expect((await b.app(MARIO))[0]).toMatchObject({ visto: false, cambiato: voci });
    await b.visto(MARIO);
    expect((await b.app(MARIO))[0]).toMatchObject({ visto: true, cambiato: null });
  });

  it("ripubblicando lo stesso programma non parte niente, nemmeno con righe rifatte", async () => {
    await b.salva([riga(1), riga(2, { orderId: MONZA, titolo: "Monza", inizio: "14:00", fine: "18:00" })]); await b.pubblica();
    await b.visto(MARIO);
    // Righe con id nuovi, compagni e mezzi in un altro ordine, spazi in più.
    await b.salva([riga(8, { persone: [LUCA, MARIO], indirizzo: " via Demo 1 ", note: "Chiavi dal custode " }), riga(9, { orderId: MONZA, titolo: "Monza", inizio: "14:00", fine: "18:00" })]);
    expect(await b.pubblica()).toMatchObject({ avvisati: 0, tolti: 0, persone: 2 });
    expect(await b.avvisi(MARIO)).toHaveLength(1);
    expect((await b.app(MARIO)).every((u) => u.visto)).toBe(true);
  });

  it("è avvisato solo chi è toccato", async () => {
    const luca = (x = {}) => riga(2, { orderId: MONZA, titolo: "Monza", persone: [LUCA], capoId: null, ...x });
    await b.salva([riga(1, { persone: [MARIO, SENZA_APP] }), luca()]);
    expect(await b.pubblica()).toMatchObject({ avvisati: 2, senza_app: 1, persone: 3 });
    await b.salva([riga(1, { persone: [MARIO, SENZA_APP] }), luca({ note: "Portare il laser" })]);
    expect(await b.pubblica()).toMatchObject({ avvisati: 1 });
    expect(await b.avvisi(MARIO)).toHaveLength(1);
    expect(await b.avvisi(LUCA)).toHaveLength(2);
  });

  it("quello che non ha ancora visto si somma, dopo «Ok, visto» si riparte", async () => {
    await b.salva([riga(1)]); await b.pubblica(); await b.visto(MARIO);
    await b.salva([riga(1, { inizio: "07:00" })]); await b.pubblica();
    await b.salva([riga(1, { inizio: "07:00", note: "Cancello B" })]); await b.pubblica();
    expect((await b.app(MARIO))[0].cambiato).toEqual(["orario", "nota"]);
    expect((await b.avvisi(MARIO)).at(-1)?.body.split("\n")[0]).toBe("Cambiato: nota.");
    await b.visto(MARIO);
    await b.salva([riga(1, { inizio: "07:00", note: "Cancello B", mezzi: [] })]); await b.pubblica();
    expect((await b.app(MARIO))[0].cambiato).toEqual(["mezzi"]);
  });

  it("una giornata già passata si ripubblica senza avvisare nessuno", async () => {
    await b.salva([riga(1)], b.ieri);
    expect(await b.pubblica(b.ieri)).toMatchObject({ avvisati: 0, tolti: 0, persone: 2 });
    await b.salva([riga(1, { inizio: "09:00", persone: [MARIO] })], b.ieri);
    expect(await b.pubblica(b.ieri)).toMatchObject({ avvisati: 0, tolti: 0, persone: 1 });
    expect(await b.avvisi(MARIO)).toEqual([]);
    expect(await b.avvisi(LUCA)).toEqual([]);
    expect((await b.app(MARIO, b.ieri))[0].inizio).toBe("09:00");
  });

  it("ognuno legge solo i suoi lavori e la copia non è leggibile dal browser", async () => {
    await b.salva([riga(1, { persone: [MARIO] })]); await b.pubblica();
    expect(await b.app(LUCA)).toEqual([]);
    for (const sql of ["select * from private.programmazione_ultima_pubblicazione", "select * from public.programmazione_avvisi", `select private.programmazione_programma('${id(1)}')`]) {
      await expect(b.db.query(sql), sql).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("si può rilanciare: seconda volta, stesso risultato e nessuna funzione cambiata", async () => {
    await b.salva([riga(1)]); await b.pubblica(); await b.visto(MARIO);
    const firme = ["public.programmazione_pubblica(uuid,date,integer)", "public.campo_mio_programma(date)"];
    const definizioni = await Promise.all(firme.map((f) => b.funzione(f))), app = await b.app(MARIO);
    await b.applica();
    expect(await Promise.all(firme.map((f) => b.funzione(f)))).toEqual(definizioni);
    expect(await b.app(MARIO)).toEqual(app);
    expect(await b.pubblica()).toMatchObject({ avvisati: 0, tolti: 0 });
  });
});

describe("le giornate pubblicate prima della migrazione", () => {
  it("ricevono la copia: nessun avviso alla prima ripubblicazione uguale, uno se cambia la nota", async () => {
    const b = await prima();
    try {
      await b.salva([riga(1), riga(2, { orderId: MONZA, titolo: "Monza", inizio: "14:00", fine: "18:00" })]); await b.pubblica(); await b.visto(MARIO);
      const pubblicato = (await b.app(MARIO)).map((u) => ({ ...u, cambiato: null as string[] | null }));
      await b.applica();
      expect(await b.app(MARIO)).toEqual(pubblicato);
      expect(await b.avvisi(MARIO)).toHaveLength(1);

      const righe = (note = "Chiavi dal custode") => [riga(1, { note }), riga(2, { orderId: MONZA, titolo: "Monza", inizio: "14:00", fine: "18:00" })];
      await b.salva(righe());
      expect(await b.pubblica()).toMatchObject({ avvisati: 0, tolti: 0 });
      expect((await b.app(MARIO))[0].visto).toBe(true);
      await b.salva(righe("Cancello B"));
      expect((await b.app(MARIO))[0].note).toBe("Chiavi dal custode");
      expect(await b.pubblica()).toMatchObject({ avvisati: 2 });
      expect((await b.avvisi(MARIO)).at(-1)?.body.split("\n")[0]).toBe("Cambiato: nota.");
    } finally { await b.db.close(); }
  }, 60_000);

  it("ritoccate e non ancora ripubblicate: restano come oggi e alla pubblicazione avvisano tutti", async () => {
    const b = await prima();
    try {
      await b.salva([riga(1)]); await b.pubblica();
      await b.salva([riga(1, { note: "Cancello B" })]);
      expect((await b.app(MARIO))[0].note).toBe("Cancello B"); // com'era prima: il ritocco si vedeva subito
      await b.applica();
      expect((await b.app(MARIO))[0].note).toBe("Cancello B");
      expect(await b.pubblica()).toMatchObject({ avvisati: 2 });
      expect((await b.avvisi(MARIO)).at(-1)?.body).toMatch(/^08:00/); // non sa cosa è cambiato: non lo dice
      await b.salva([riga(1, { note: "Cancello C" })]);
      expect((await b.app(MARIO))[0].note).toBe("Cancello B");
    } finally { await b.db.close(); }
  }, 60_000);

  it("se la funzione viva non è quella letta si ferma senza cambiare niente", async () => {
    const b = await prima();
    try {
      const viva = await b.funzione("public.programmazione_pubblica(uuid,date,integer)");
      await b.db.exec(viva.replace("left(x.righe, 600)", "left(x.righe, 500)"));
      const app = await b.funzione("public.campo_mio_programma(date)");
      await expect(b.applica()).rejects.toThrow(/non c'è una volta sola/);
      expect(await b.funzione("public.campo_mio_programma(date)")).toBe(app);
      expect(await b.uno("select count(*)::int from information_schema.columns where column_name in ('programma','cambiato')")).toBe(0);
    } finally { await b.db.close(); }
  }, 60_000);
});
