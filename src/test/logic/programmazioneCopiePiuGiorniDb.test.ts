/**
 * Programmazione: copie su più giorni e data dell'assistenza (24/12/2026).
 *
 * Prova supabase/migrations/20300126183000_programmazione_copie_su_piu_giorni.sql sopra le funzioni vere — salvare,
 * pubblicare, verificare e salvare più giornate — in un Postgres in memoria.
 */
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { read, routine } from "@/test/helpers/programmazioneCommercialeCanonico";

const M = "supabase/migrations/";
const MIGRAZIONE = M + "20300126183000_programmazione_copie_su_piu_giorni.sql";
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const AZIENDA = id(10), UFFICIO = id(99);
const MARIO = id(20), LUCA = id(21), SENZA_APP = id(23);
const U_MARIO = id(50), U_LUCA = id(51), U_ANNA = id(52);
const MILANO = id(30), FINITA = id(31), SOSPESA = id(32), TICKET = id(60);

type Problema = { giorno: string; tipo: string; personaId?: string; interventoId?: string; bloccante: boolean; giaPresente?: boolean };
type Anteprima = { versioni: Record<string, number>; problemi: Problema[] };
const cantiere = (n: number, x: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: id(700 + n), tipo: "commessa", orderId: MILANO, titolo: "Milano", codice: null, indirizzo: null, faseId: null,
  inizio: "08:00", fine: "12:00", persone: [MARIO], mezzi: [], esterni: [], capoId: null, note: null, ...x,
});
const caldaia = (n: number, x: Record<string, unknown> = {}) =>
  cantiere(n, { tipo: "manutenzione", orderId: null, fonteId: TICKET, titolo: "Caldaia Rossi", inizio: "08:00", fine: null, persone: [LUCA], ...x });

/** La programmazione com'è in produzione prima di questa migrazione. */
async function prima() {
  const db = new PGlite();
  await db.exec(read("src/test/fixtures/programmazioneGiorniAtomici.sql"));
  await db.exec(`
    create role service_role;
    create table public.companies(id uuid primary key); insert into public.companies values('${AZIENDA}');
    alter table public.mezzi add column stato text default 'in_servizio';
    alter table public.programmazione_giornate add column pubblicata_da uuid;
    alter table public.programmazione_avvisi add column company_id uuid, add column firma text not null, add column avvisato_at timestamptz default now(), add primary key(giornata_id,hr_profilo_id);
    create table public.order_campo_assignments(company_id uuid,order_id uuid,user_id uuid,role_type text,assigned_by uuid,data_inizio date,data_fine_prevista date,is_capocantiere boolean,note text,da_programmazione boolean,unique(order_id,user_id));
    create table public.notifications(n bigserial,company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text);
    alter table public.tickets add column status text default 'aperto', add column assigned_to uuid, add column data_intervento_prevista timestamptz, add column updated_at timestamptz;
    create function private.programmazione_scope_fonte(c uuid,r jsonb,u uuid default auth.uid()) returns boolean language sql stable as $$select true$$;
    grant usage on schema private,auth to authenticated;`);
  await db.exec(read(M + "20290724103600_programmazione_fasi_assistenza.sql"));
  await db.exec(read(M + "20290804110000_programmazione_giorni_atomici.sql"));
  const giornata = read(M + "20290613150000_programmazione_giornata.sql");
  await db.exec(routine(giornata, "public.programmazione_pubblica") + routine(giornata, "public.campo_programma_visto"));
  await db.exec(read(M + "20290621100000_programmazione_scrive_sul_ticket.sql"));
  await db.exec(read(M + "20290705000000_programmazione_trigger_chiusa_ad_anon.sql"));
  await db.exec(read(M + "20291214200002_programmazione_ultima_pubblicazione.sql"));
  await db.exec(read(M + "20291226100000_programmazione_pubblica_capocantiere_unico.sql"));
  await db.exec(read(M + "20291226140000_programmazione_capocantiere_non_torna_indietro.sql"));
  await db.exec(read(M + "20291231194500_programmazione_operai_versione_pubblicata.sql"));
  await db.exec(`
    insert into public.orders(id,company_id,status,fulfillment_status) values('${MILANO}','${AZIENDA}','in_corso',null),('${FINITA}','${AZIENDA}','confermato','completed'),('${SOSPESA}','${AZIENDA}','sospeso',null);
    insert into public.hr_profili(id,company_id,user_id,attivo,nome,cognome) values
      ('${MARIO}','${AZIENDA}','${U_MARIO}',true,'Mario','Demo'),('${LUCA}','${AZIENDA}','${U_LUCA}',true,'Luca','Demo'),('${SENZA_APP}','${AZIENDA}',null,true,'Ugo','Demo');`);
  const uno = async <T,>(sql: string, valori: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, valori)).rows[0] ?? {})[0] as T;
  const come = (utente: string) => db.exec(`reset role; select set_config('test.user','${utente}',false); set role authenticated`);
  const radice = () => db.exec("reset role");
  /** Fra n giorni, a Roma: le giornate della prova sono sempre future, tranne quando si vuole il passato. */
  const fra = (n: number) => uno<string>("select ((now() at time zone 'Europe/Rome')::date+$1::int)::text", [n]);
  const versione = async (giorno: string) => { await radice(); return (await uno<number>("select versione from public.programmazione_giornate where giorno=$1::date", [giorno])) ?? 0; };
  const verifica = async (giornate: unknown[]) => { await come(UFFICIO); return uno<Anteprima>("select public.programmazione_verifica_giorni($1,$2::jsonb)", [AZIENDA, JSON.stringify(giornate)]); };
  return {
    db, uno, come, radice, fra, verifica,
    salva: async (righe: unknown[], giorno: string) => { const v = await versione(giorno); await come(UFFICIO); return uno<number>("select public.programmazione_salva($1,$2::date,$3::jsonb,$4,true)", [AZIENDA, giorno, JSON.stringify(righe), v]); },
    pubblica: async (giorno: string) => { const v = await versione(giorno); await come(UFFICIO); return uno<unknown>("select public.programmazione_pubblica($1,$2::date,$3)", [AZIENDA, giorno, v]); },
    salvaGiorni: async (giornate: unknown[]) => { const { versioni } = await verifica(giornate); return uno<{ versioni: Record<string, number> }>("select public.programmazione_salva_giorni($1,$2::jsonb,$3::jsonb,gen_random_uuid())", [AZIENDA, JSON.stringify(giornate), JSON.stringify(versioni)]); },
    interventi: async (giorno: string) => { await come(UFFICIO); return (await uno<{ interventi: Array<Record<string, unknown>> }>("select public.programmazione_leggi($1,$2::date)", [AZIENDA, giorno])).interventi; },
    ticket: async () => { await radice(); return (await db.query<{ quando: string | null; tecnico: string | null }>("select to_char(data_intervento_prevista at time zone 'Europe/Rome','YYYY-MM-DD HH24:MI') quando, assigned_to tecnico from public.tickets")).rows[0]; },
    nuovoTicket: async (quando: string | null, tecnico: string | null = U_LUCA, stato = "aperto") => { await radice(); await db.query("insert into public.tickets(id,company_id,status,assigned_to,data_intervento_prevista) values($1,$2,$3,$4,$5::timestamp at time zone 'Europe/Rome')", [TICKET, AZIENDA, stato, tecnico, quando]); },
    spostaTicket: async (quando: string, tecnico = U_LUCA) => { await radice(); await db.query("update public.tickets set data_intervento_prevista=$1::timestamp at time zone 'Europe/Rome', assigned_to=$2", [quando, tecnico]); },
    ferie: async (persona: string, giorno: string) => { await radice(); await db.query("insert into public.hr_richieste(company_id,profilo_id,stato,tipo,data_inizio,data_fine) values($1,$2,'approvata','ferie',$3,$3)", [AZIENDA, persona, giorno]); },
    applica: async () => { await radice(); await db.transaction(async (t) => { await t.exec(read(MIGRAZIONE)); }); },
    svuota: () => db.exec("reset role; delete from public.programmazione_avvisi; delete from public.programmazione_giornate; delete from public.notifications; delete from public.order_campo_assignments; delete from public.tickets; delete from public.hr_richieste; delete from public.test_riposi; delete from public.user_action_log; select set_config('test.permesso','si',false)"),
  };
}
type Banco = Awaited<ReturnType<typeof prima>>;
const CONTROLLA = "Programmazione non applicata: controlla assenze, cantieri e orari nell’anteprima.";

describe("copie su più giorni, con la migrazione applicata", () => {
  let b: Banco, g13: string, g20: string, g21: string, ieri: string;
  beforeAll(async () => {
    b = await prima();
    await b.applica(); await b.applica();
    [ieri, g13, g20, g21] = await Promise.all([-1, 13, 20, 21].map(b.fra));
  }, 60_000);
  beforeEach(() => b.svuota());
  afterAll(() => b?.db.close());

  describe("un'assistenza sta in un giorno solo", () => {
    it("ripubblicare il 13 non cambia il ticket spostato al 20", async () => {
      await b.nuovoTicket(`${g13} 08:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g13} 08:00`, tecnico: U_LUCA });
      await b.salva([caldaia(2, { inizio: "14:00", persone: [MARIO] })], g20); await b.pubblica(g20);
      expect(await b.ticket()).toEqual({ quando: `${g20} 14:00`, tecnico: U_MARIO });
      // Il 13 cambia per un altro motivo e si ripubblica: la riga della caldaia è la stessa di prima.
      await b.salva([caldaia(1), cantiere(5)], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g20} 14:00`, tecnico: U_MARIO });
    });

    it("vale anche se il ticket è stato spostato o riassegnato dalla sua scheda", async () => {
      await b.nuovoTicket(`${g13} 08:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13);
      await b.spostaTicket(`${g21} 16:30`, U_ANNA);
      await b.salva([caldaia(1, { note: "portare la scala", titolo: "Caldaia Rossi, 2° piano" })], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g21} 16:30`, tecnico: U_ANNA });
    });

    it("l'id nuovo della riga, un compagno in più o la fine dell'orario non sono una nuova decisione sul ticket", async () => {
      await b.nuovoTicket(`${g13} 08:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13); await b.spostaTicket(`${g20} 09:00`);
      await b.salva([caldaia(8, { fine: "10:00", persone: [LUCA, MARIO] })], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g20} 09:00`, tecnico: U_LUCA });
    });

    it.each([
      ["l'orario", { inizio: "10:30" }, "10:30", U_LUCA],
      ["il tecnico", { persone: [MARIO, LUCA] }, "08:00", U_MARIO],
      ["il capo", { persone: [LUCA, MARIO], capoId: MARIO }, "08:00", U_MARIO],
    ])("cambiando %s nella giornata, vince la giornata", async (_cosa, cambio, ora, tecnico) => {
      await b.nuovoTicket(`${g13} 08:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13); await b.spostaTicket(`${g20} 09:00`);
      await b.salva([caldaia(1, cambio)], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g13} ${ora}`, tecnico });
    });

    it("tolta dalla giornata e rimessa, torna a scrivere", async () => {
      await b.nuovoTicket(`${g13} 08:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13);
      await b.salva([cantiere(5)], g13); await b.pubblica(g13);
      await b.spostaTicket(`${g20} 09:00`);
      await b.salva([cantiere(5), caldaia(1)], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g13} 08:00`, tecnico: U_LUCA });
    });

    it("una giornata passata non si riprende un'assistenza fissata da oggi in poi, una arretrata sì", async () => {
      await b.nuovoTicket(`${g20} 09:00`);
      await b.salva([caldaia(1)], ieri); await b.pubblica(ieri);
      expect(await b.ticket()).toEqual({ quando: `${g20} 09:00`, tecnico: U_LUCA });
      await b.spostaTicket(`${await b.fra(-3)} 09:00`);
      await b.salva([caldaia(1, { inizio: "11:00" })], ieri); await b.pubblica(ieri);
      expect(await b.ticket()).toEqual({ quando: `${ieri} 11:00`, tecnico: U_LUCA });
    });

    it("prima pubblicazione: data e tecnico arrivano sul ticket; senza orario resta l'ora che c'era, senza nessuno resta il tecnico", async () => {
      await b.nuovoTicket(null, null);
      await b.salva([caldaia(1, { inizio: null })], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g13} 00:00`, tecnico: U_LUCA });
      await b.spostaTicket(`${g13} 15:45`, U_ANNA);
      await b.salva([caldaia(2, { inizio: null, persone: [SENZA_APP] })], g20); await b.pubblica(g20);
      expect(await b.ticket()).toEqual({ quando: `${g20} 15:45`, tecnico: U_ANNA });
    });

    it("due righe della stessa assistenza nello stesso giorno: conta quella che ha qualcuno, e resta ferma se non cambia", async () => {
      await b.nuovoTicket(null, null);
      const righe = [caldaia(1, { inizio: "08:00", persone: [] }), caldaia(2, { inizio: "15:00", persone: [LUCA] })];
      await b.salva(righe, g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g13} 15:00`, tecnico: U_LUCA });
      await b.spostaTicket(`${g20} 09:00`);
      await b.salva([...righe, cantiere(5)], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g20} 09:00`, tecnico: U_LUCA });
    });

    it("una giornata pubblicata prima che si conservasse il programma scrive come ha sempre fatto", async () => {
      await b.nuovoTicket(`${g13} 08:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13);
      await b.radice(); await b.db.exec("update private.programmazione_ultima_pubblicazione set programma=null");
      await b.spostaTicket(`${g20} 09:00`);
      await b.salva([caldaia(1)], g13); await b.pubblica(g13);
      expect(await b.ticket()).toEqual({ quando: `${g13} 08:00`, tecnico: U_LUCA });
    });

    it("un ticket chiuso non si tocca, una riga senza ticket non fa niente", async () => {
      await b.nuovoTicket(`${g13} 08:00`, U_LUCA, "risolto");
      await b.salva([caldaia(1), caldaia(2, { fonteId: null })], g20); await b.pubblica(g20);
      expect(await b.ticket()).toEqual({ quando: `${g13} 08:00`, tecnico: U_LUCA });
    });

    it("scatta prima che la pubblicazione nuova sostituisca il programma di prima", async () => {
      await b.radice();
      const nomi = (await b.db.query<{ tgname: string }>("select tgname from pg_trigger where tgrelid='public.programmazione_giornate'::regclass and not tgisinternal order by tgname")).rows.map((r) => r.tgname);
      expect(nomi).not.toContain("trg_programmazione_scrive_sul_ticket");
      expect(nomi.indexOf("programmazione_assistenze_sul_ticket")).toBeGreaterThanOrEqual(0);
      expect(nomi.indexOf("programmazione_assistenze_sul_ticket")).toBeLessThan(nomi.indexOf("programmazione_memorizza_pubblicazione"));
    });
  });

  describe("quello che c'era già nella giornata di arrivo non ferma la copia", () => {
    it("una persona assente già lì: la copia si salva, e resta segnata", async () => {
      await b.salva([cantiere(1, { persone: [LUCA] })], g21); await b.ferie(LUCA, g21);
      const giornate = [{ giorno: g20, interventi: [cantiere(2)] }, { giorno: g21, interventi: [cantiere(1, { persone: [LUCA] }), cantiere(3, { inizio: "13:00", fine: "17:00" })] }];
      const a = await b.verifica(giornate);
      expect(a.problemi).toEqual([{ giorno: g21, tipo: "assenza", personaId: LUCA, bloccante: true, giaPresente: true }]);
      await b.salvaGiorni(giornate);
      expect(await b.interventi(g21)).toHaveLength(2); expect(await b.interventi(g20)).toHaveLength(1);
    });

    it("la stessa persona aggiunta dalla copia, anche in una scheda che c'era già, la ferma", async () => {
      await b.salva([cantiere(1)], g21); await b.ferie(LUCA, g21);
      const giornate = [{ giorno: g20, interventi: [cantiere(2)] }, { giorno: g21, interventi: [cantiere(1, { persone: [MARIO, LUCA] })] }];
      expect((await b.verifica(giornate)).problemi).toEqual([{ giorno: g21, tipo: "assenza", personaId: LUCA, bloccante: true }]);
      await expect(b.salvaGiorni(giornate)).rejects.toMatchObject({ code: "22023", message: CONTROLLA });
      expect(await b.interventi(g20)).toHaveLength(0);
    });

    it("il rifiuto elenca solo i problemi portati dalla copia", async () => {
      await b.salva([cantiere(1, { persone: [LUCA] })], g21); await b.ferie(LUCA, g21); await b.ferie(MARIO, g21);
      const errore = await b.salvaGiorni([{ giorno: g21, interventi: [cantiere(1, { persone: [LUCA] }), cantiere(3, { inizio: "13:00", fine: "17:00" })] }]).then((): { detail?: string } => ({}), (e: { detail?: string }) => e);
      expect(JSON.parse(errore.detail ?? "null")).toEqual([{ giorno: g21, tipo: "assenza", personaId: MARIO, bloccante: true }]);
    });

    it.each([
      ["commessa sospesa", "cantiere_non_operativo", { orderId: SOSPESA }],
      ["cantiere senza commessa", "cantiere_mancante", { orderId: null }],
      ["fine prima dell'inizio", "orario_non_valido", { inizio: "14:00", fine: "09:00" }],
      ["fine senza inizio", "orario_non_valido", { inizio: null, fine: "09:00" }],
    ])("%s: già lì passa, portata dalla copia no", async (_nome, tipo, difetto) => {
      const guasta = cantiere(1, { persone: [], ...difetto });
      await b.salva([guasta], g21);
      expect((await b.verifica([{ giorno: g21, interventi: [guasta, cantiere(2)] }])).problemi).toEqual([{ giorno: g21, tipo, interventoId: id(701), bloccante: true, giaPresente: true }]);
      await b.salvaGiorni([{ giorno: g21, interventi: [guasta, cantiere(2)] }]);
      expect((await b.verifica([{ giorno: g20, interventi: [guasta] }])).problemi).toEqual([{ giorno: g20, tipo, interventoId: id(701), bloccante: true }]);
      await expect(b.salvaGiorni([{ giorno: g20, interventi: [guasta] }])).rejects.toMatchObject({ code: "22023" });
    });

    it("due lavori accavallati: già lì passano, un orario ritoccato o un terzo lavoro no", async () => {
      const due = [cantiere(1), cantiere(2, { inizio: "11:00", fine: "13:00" })];
      await b.salva(due, g21);
      const tipi = async (righe: unknown[]) => (await b.verifica([{ giorno: g21, interventi: righe }])).problemi;
      expect(await tipi([...due, cantiere(3, { inizio: "14:00", fine: "15:00" })])).toEqual([{ giorno: g21, tipo: "sovrapposizione", bloccante: true, giaPresente: true }]);
      await b.salvaGiorni([{ giorno: g21, interventi: [...due, cantiere(3, { inizio: "14:00", fine: "15:00" })] }]);
      expect(await tipi([due[0], cantiere(2, { inizio: "10:00", fine: "13:00" })])).toEqual([{ giorno: g21, tipo: "sovrapposizione", bloccante: true }]);
      expect(await tipi([...due, cantiere(4, { inizio: "09:00", fine: "10:00" })])).toEqual([{ giorno: g21, tipo: "sovrapposizione", bloccante: true }]);
      expect(await tipi([due[0], cantiere(2, { inizio: "11:00", fine: "13:00", persone: [MARIO, LUCA] })])).toEqual([{ giorno: g21, tipo: "sovrapposizione", bloccante: true, giaPresente: true }]);
    });

    it("per chi pubblica niente cambia: sulla giornata salvata ogni problema resta bloccante", async () => {
      await b.salva([cantiere(1, { persone: [LUCA] })], g21); await b.ferie(LUCA, g21);
      const problemi = (await b.verifica([{ giorno: g21, interventi: await b.interventi(g21) }])).problemi;
      expect(problemi.filter((p) => p.bloccante)).toHaveLength(1);
    });
  });

  describe("lo stato della commessa conta solo per i cantieri", () => {
    it.each([["manutenzione"], ["sopralluogo"], ["commissione"]])("%s su una commessa finita si può spostare", async (tipo) => {
      const giornate = [{ giorno: g20, interventi: [cantiere(1, { tipo, orderId: FINITA })] }];
      expect((await b.verifica(giornate)).problemi).toEqual([]);
      await b.salvaGiorni(giornate);
      expect(await b.interventi(g20)).toMatchObject([{ tipo, orderId: FINITA }]);
    });

    it.each([["finita", FINITA], ["sospesa", SOSPESA]])("un cantiere su una commessa %s resta rifiutato", async (_nome, orderId) => {
      expect((await b.verifica([{ giorno: g20, interventi: [cantiere(1, { orderId })] }])).problemi).toMatchObject([{ tipo: "cantiere_non_operativo", bloccante: true }]);
    });

    it("una commessa eliminata è rifiutata per tutti", async () => {
      await b.radice(); await b.db.exec(`update public.orders set deleted_at=now() where id='${FINITA}'`);
      expect((await b.verifica([{ giorno: g20, interventi: [cantiere(1, { tipo: "manutenzione", orderId: FINITA })] }])).problemi).toMatchObject([{ tipo: "cantiere_non_operativo" }]);
      await b.db.exec(`reset role; update public.orders set deleted_at=null where id='${FINITA}'`);
    });
  });

  it("nessuno di quelli che non potevano può di più: anonimi, trigger, altra azienda", async () => {
    await b.radice();
    const puo = (ruolo: string, firma: string) => b.uno<boolean>("select has_function_privilege($1,$2,'execute')", [ruolo, firma]);
    for (const firma of ["public.programmazione_verifica_giorni(uuid,jsonb)", "public.programmazione_salva_giorni(uuid,jsonb,jsonb,uuid)"]) {
      expect(await puo("anon", firma)).toBe(false); expect(await puo("authenticated", firma)).toBe(true);
    }
    for (const ruolo of ["anon", "authenticated"]) expect(await puo(ruolo, "public.programmazione_scrive_sul_ticket()")).toBe(false);
    await b.come(UFFICIO);
    await expect(b.db.query("select public.programmazione_verifica_giorni($1,'[]'::jsonb)", [id(11)])).rejects.toMatchObject({ code: "42501" });
  });
});

describe("quando la migrazione non deve entrare", () => {
  it("si ferma se la funzione viva non è quella letta", async () => {
    const b = await prima();
    await b.db.exec("create or replace function public.programmazione_verifica_giorni(p_company_id uuid,p_giornate jsonb) returns jsonb language sql stable as $$select '{}'::jsonb$$");
    await expect(b.applica()).rejects.toThrow("la funzione viva non è quella letta");
    await b.db.close();
  }, 60_000);
});
