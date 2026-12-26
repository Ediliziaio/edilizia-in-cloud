/**
 * Le letture più lente del database rese veloci il 24/12/2026, senza cambiare un dato né un permesso.
 *
 * I confronti riga per riga (15 utenti, tre aziende) sono stati fatti su una copia completa del database. Qui si tiene
 * fermo ciò che si può rompere in silenzio:
 *  - la posta delle attività, riscritta per intero, risponde come quella di prima e lo script di ritorno la rimette;
 *  - una `CREATE OR REPLACE` successiva non riporta un corpo vecchio: i numeri resterebbero giusti e la lentezza
 *    tornerebbe senza che nessuno se ne accorga;
 *  - nessuna pagina torna a cercare i messaggi WhatsApp con un `ilike` sulla tabella.
 */
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLA = "supabase/migrations";
const leggi = (percorso: string) => readFileSync(percorso, "utf8");
const migrazioni = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort();
const NUOVE = migrazioni.filter((f) => f >= "20300130100000" && f < "20300130100601");
const POSTA = NUOVE.find((f) => f.includes("attivita_posta"))!;

describe("la posta delle attività risponde come prima", () => {
  let db: PGlite;
  const CHIAMATE = ["unread", "mine", "review", "request", "waiting", "mentions", "following", "delegated", "late", "rows"]
    .flatMap((modo) => [`'${modo}'`, `'${modo}',50`, `'${modo}',0,(select array_agg(id) from (select id from tasks order by title limit 30) x)`]);
  const risposte = async () => {
    const tutte: Record<string, string> = {};
    await db.exec("set role authenticated");
    for (const utente of [1, 2, 3]) {
      await db.query("select set_config('t.utente',$1,false)", [String(utente)]);
      for (const c of CHIAMATE) {
        const { rows } = await db.query<{ r: string }>(`select attivita_posta(uid(100),${c})::text r`);
        tutte[`${utente} ${c}`] = rows[0].r;
      }
    }
    await db.exec("reset role");
    return tutte;
  };
  const definizioni = async () => (await db.query<{ d: string }>(
    "select pg_get_functiondef(oid) d from pg_proc where proname in ('attivita_posta','attivita_elenco_pagina') order by proname")).rows.map((r) => r.d);
  let prima: Record<string, string>;
  let definizioniPrima: string[];

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema private;
create function uid(n int) returns uuid language sql immutable as $$select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid$$;
create function auth.uid() returns uuid language sql stable as $$select public.uid(coalesce(nullif(current_setting('t.utente',true),''),'1')::int)$$;
create function get_effective_company_id() returns uuid language sql stable as $$select public.uid(100)$$;
create function utente_bloccato() returns bool language sql as $$select false$$;
create function utente_e_cliente_esterno() returns bool language sql as $$select false$$;
create function commercial_row_access(uuid,jsonb) returns bool language sql as $$select true$$;
create function commercial_ancestor_access(uuid,jsonb) returns bool language sql as $$select true$$;
create table profiles(id uuid,company_id uuid);
create table tasks(id uuid,title text,status text,priority text,due_date date,assigned_to uuid,order_id uuid,created_by uuid,company_id uuid);
create table task_actions(id uuid,task_id uuid,company_id uuid,actor uuid,kind text,recipient uuid,reference_id uuid,created_at timestamptz);
create table notifications(company_id uuid,user_id uuid,entity_type text,entity_id uuid,type text,is_read boolean,is_dismissed boolean,created_at timestamptz,programmazione_dedup text,programmazione_visibile boolean);
create table company_task_statuses(company_id uuid,value text,stage text);
create table task_attachments(task_id uuid,company_id uuid);
create table task_checklist_items(task_id uuid,is_completed boolean);
create table task_comments(id uuid,task_id uuid,user_id uuid,created_at timestamptz,mention_user_id uuid,notify_ids uuid[]);
create table task_office_mentions(comment_id uuid,user_id uuid);
insert into profiles select uid(i),uid(100) from generate_series(1,3) i;
insert into company_task_statuses values(uid(100),'da_fare','active'),(uid(100),'bloccata','blocked'),(uid(100),'completata','done');
insert into tasks select uid(1000+i),lpad(i::text,3,'0'),(array['da_fare','bloccata','completata','in_attesa'])[1+i%4],null,date '2026-01-01'+i,uid(1+i%3),null,uid(1+i%2),uid(100) from generate_series(1,180) i;
insert into notifications select uid(100),assigned_to,'task',id,'task_assigned',right(title,1)='7',false,timestamptz '2026-02-01'+(title||' min')::interval,null,null from tasks where title::int%2=0;
insert into task_comments select uid(5000+i),uid(1000+i%180+1),uid(1+i%3),timestamptz '2026-03-01'+(i||' min')::interval,case when i%5=0 then uid(1+i%2) end,case when i%7=0 then array[uid(3)] else '{}' end from generate_series(1,240) i;
insert into task_office_mentions select id,uid(2) from task_comments where right(id::text,1)='4';
insert into task_actions select uid(9000+i),uid(1000+i%180+1),uid(100),uid(1+i%3),(array['read','follow','unfollow','invite','watch','remove','review','request','delegate','approve'])[1+i%10],uid(1+i%2),case when i%10=9 then uid(9000+i-3) end,timestamptz '2026-03-02'+(i||' min')::interval from generate_series(1,400) i;
update task_actions a set id=t.id from tasks t where a.kind='delegate' and t.id=uid(1000+(right(a.id::text,3)::int%180)+1) and t.id<>a.task_id;
insert into task_attachments select id,company_id from tasks where title::int%6=0;
insert into task_checklist_items select id,title::int%4=0 from tasks where title::int%3=0;
-- Le regole vere: chi segue un'attività lo sa solo lui, e gli avvisi sono personali. La funzione nuova le riscrive, quella vecchia le subiva.
alter table task_actions enable row level security;
create policy lettura on task_actions for select using (kind not in ('follow','unfollow') or actor=auth.uid());
alter table notifications enable row level security;
create policy mie on notifications for select using (user_id=auth.uid());
grant usage on schema auth,private to authenticated; grant select on all tables in schema public to authenticated;`);
    // I corpi si controllano quando si eseguono: l'elenco, qui, si confronta solo come testo.
    await db.exec("set check_function_bodies=off");
    await db.exec(leggi("src/test/fixtures/letture-lente/attivita-prima.sql"));
    prima = await risposte();
    definizioniPrima = await definizioni();
    const nuova = leggi(`${CARTELLA}/${POSTA}`);
    await db.exec(`begin;${nuova}commit;`);
    await db.exec(`begin;${nuova}commit;`); // il registro può riproporla: due volte deve bastare come una
  });
  afterAll(() => db.close());

  it("stesse righe, stesso ordine e stessi conteggi per tutti i filtri", async () => {
    expect(Object.values(prima).filter((r) => r !== "[]").length).toBeGreaterThan(40);
    expect(await risposte()).toEqual(prima);
  });

  it("il ritorno rimette le definizioni di prima, parola per parola", async () => {
    expect(await definizioni()).not.toEqual(definizioniPrima);
    await db.exec(`begin;${leggi(`supabase/rollback/${POSTA}`)}commit;`);
    expect(await definizioni()).toEqual(definizioniPrima);
    expect(await risposte()).toEqual(prima);
  });
});

describe("le correzioni restano quelle in vigore", () => {
  /** Il testo che deve comparire in ogni definizione successiva della funzione. */
  const SEGNI: Record<string, string> = {
    "private.ricevute_saldi_autorizzati": "rate_copertura_insieme",
    "private.office_quadro_uscite_raw": ") scelti",
    "public.attivita_posta": "attivita_posta_dati",
    "public.scadenzario_fonti": "scadenzario_costi_aperti",
    "private.office_order_economics_projection": "azienda_commesse_tutte_visibili",
    "private.sal_sub_da_fatturare": "if not exists(select 1 from public.contratti_subappalto",
  };
  it.each(Object.entries(SEGNI))("%s non torna al corpo lento", (funzione, segno) => {
    const definisce = new RegExp(`create or replace function ${funzione.replace(".", "\\.")}\\(`, "i");
    const dopo = migrazioni.filter((f) => f > NUOVE[NUOVE.length - 1] && definisce.test(leggi(`${CARTELLA}/${f}`)));
    for (const f of dopo) expect(leggi(`${CARTELLA}/${f}`), f).toContain(segno);
    expect(NUOVE.some((f) => leggi(`${CARTELLA}/${f}`).includes(segno))).toBe(true);
  });

  it("ogni migrazione aspetta poco i lucchetti, conserva la definizione vecchia e ha il suo ritorno", () => {
    expect(NUOVE).toHaveLength(7);
    for (const f of NUOVE) {
      const sql = leggi(`${CARTELLA}/${f}`);
      expect(sql, f).toContain("set local lock_timeout='3s'");
      expect(sql, f).toContain("insert into private.definizioni_sostituite");
      expect(existsSync(`supabase/rollback/${f}`), f).toBe(true);
    }
  });

  it("le funzioni interne nuove non si aprono a chi non è collegato", () => {
    for (const f of NUOVE) {
      const sql = leggi(`${CARTELLA}/${f}`);
      for (const [, nome] of sql.matchAll(/^create or replace function ((?:private|public)\.\w+)\(/gim)) {
        expect(sql.toLowerCase(), `${f}: ${nome}`).toMatch(new RegExp(`revoke all on function ${nome.replace(".", "\\.")}\\([^;]*from public,anon`, "i"));
      }
    }
  });

  it("il quadro delle uscite non nomina la tabella delle commesse: bloccherebbe l'accesso commerciale di tutti", () => {
    // private.commessa_importi_lettori_scoperti la segnalerebbe, e finché c'è una riga lì non si configura nessun accesso.
    const testo = leggi(`${CARTELLA}/${NUOVE.find((f) => f.includes("uscite_commessa"))}`);
    const inserito = testo.slice(testo.indexOf("do $quadro$"), testo.lastIndexOf("$p$]"));
    expect(inserito).toContain("private.commessa_leggibile(p_order_id)");
    expect(inserito).not.toMatch(/\borders\b/);
  });

  it("la scorciatoia sui documenti si rilegge quando cambia il controllo che anticipa", () => {
    // private.aziende_commessa_documento_certo dice sì al posto di commercial_document_access per le commesse dai legami
    // semplici. Se una di queste funzioni aggiunge un divieto, la scorciatoia deve conoscerlo, altrimenti mostra troppo.
    const controllo = /create or replace function (?:private\.(?:commercial_storage_source(?:_azione_e_valori)?|commercial_ancestor_coppia|commercial_actor_row_allowed|commercial_actor_scope_allowed|commercial_record_scope|office_visible_order|office_order_rights)|public\.(?:commercial_document_access|can_see_order))\s*\(/i;
    const dopo = migrazioni.filter((f) => f > NUOVE[NUOVE.length - 1] && controllo.test(leggi(`${CARTELLA}/${f}`)));
    // I permessi per azione avvolgono office_visible_order senza togliere niente: prima il sì di sempre, poi un sì in più.
    // Il divieto sta nella proiezione, fuori dalla parentesi della scorciatoia, che quindi non lo scavalca.
    const soloSiInPiu = "20300131003800_action_permissions_order_reads.sql";
    for (const f of dopo.filter((f) => f !== soloSiInPiu)) expect(leggi(`${CARTELLA}/${f}`), f).toMatch(/aziende_commessa_documento_certo|azienda_commesse_tutte_visibili/);
    const letture = leggi(`${CARTELLA}/${soloSiInPiu}`);
    expect(letture.match(new RegExp(controllo.source, "gi"))).toHaveLength(1);
    const visibile = letture.slice(letture.search(controllo));
    expect(visibile.slice(visibile.indexOf("BEGIN"))).toMatch(/^BEGIN\s+IF private\.authorization_order_visible_legacy\(p_id\) THEN RETURN true;END IF;\s+RETURN EXISTS\(/);
    const proiezione = leggi(`${CARTELLA}/20300131005800_action_permissions_order_generic_read_gate.sql`);
    expect(proiezione).toContain("IF position(wide in item.prosrc)>0 THEN anchor:=wide;");
    expect(proiezione).toContain("changed:=replace(item.prosrc,anchor,anchor||' AND '||gate);");
  });

  it("i conti delle commesse cambiano fuori dalla formula, che resta quella della vista di base", () => {
    const testo = leggi(`${CARTELLA}/${NUOVE.find((f) => f.includes("marginalita_ore_rate"))}`);
    const pezzi = testo.slice(testo.indexOf("do $riscrivi$"), testo.indexOf("end $riscrivi$;"));
    expect(pezzi).toContain("office_order_rights(b.id)");
    // Dentro la formula l'alias delle commesse è `o`: nessun pezzo lo tocca.
    expect(pezzi).not.toMatch(/\bo\.id\b/);
  });

  it("ore e rate incassate si chiedono una volta, non per gruppi di commesse o per tutte le aziende", () => {
    const margini = leggi("src/hooks/controlloGestione/useMarginalitaCommesse.ts");
    expect(margini).toContain("oreCommesse(");
    expect(margini).not.toContain("order_employees");
    const costi = leggi("src/hooks/useCompanyCostsData.ts");
    expect(costi).toContain("rateIncassateAzienda(");
    expect(costi).not.toMatch(/from\("order_installments"\)/);
  });

  it("i messaggi di una persona passano dalla funzione, non da un ilike sulla tabella", () => {
    for (const f of ["src/components/contacts/ContactActivityRegister.tsx", "src/components/marketing/UnifiedContactTimeline.tsx"]) {
      const testo = leggi(f);
      expect(testo, f).toContain("messaggiWhatsAppContatto(");
      expect(testo, f).not.toMatch(/(?:to|from)_phone\.ilike/);
    }
  });
});
