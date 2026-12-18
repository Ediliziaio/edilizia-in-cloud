/**
 * Proposta 20291221110000_agenzia_numeri su un database in memoria (revisione del 18/12, B5, B7,
 * B8, B9, B10, C15, D19). Ogni caso è un numero che prima usciva sbagliato.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { come as comeDb, creaDb, id } from "./agenziaDbProva";

const IO = id(1), A = id(11), CAL = id(90);
let db: PGlite;
const come = <T = Record<string, unknown>>(sql: string, v: unknown[] = []) => comeDb<T>(db, IO, sql, v);
const riepilogo = async (dal: string, al: string) => (await come("select * from agenzia_riepilogo_clienti($1::date,$2::date)", [dal, al]))[0];

beforeAll(async () => {
  db = await creaDb(["20291221100000_agenzia_identita_e_deleghe.sql", "20291221110000_agenzia_numeri.sql"]);
  await db.exec(`
  insert into companies values('${A}','Alfa Infissi',null,null,false);
  insert into profiles(id,company_id,first_name,email) values('${IO}',null,'Io','io@studio.it');
  insert into multi_company_access(user_id,company_id,access_role,status) values('${IO}','${A}','company_staff','active');
  insert into permessi_test values('${IO}','${A}','can_view_marketing_reports');
  -- B5: un lead di 3 giorni fa, mai contattato; uno di 40 giorni fa, idem (fuori dai 30 giorni).
  insert into marketing_contacts(id,company_id,created_at,source,attr_campaign) values
    ('${id(101)}','${A}',now()-interval '3 days','form','Infissi   PRIMAVERA'),
    ('${id(102)}','${A}',now()-interval '40 days','form',null),
    -- B10: contattato da una persona dopo 10 ore; prima un messaggio automatico dopo 1 ora.
    ('${id(103)}','${A}',now()-interval '5 days','form',null),
    -- C15: lead vecchio con un preventivo inviato ieri.
    ('${id(104)}','${A}',now()-interval '200 days','form',null),
    -- B5: nessuno l'ha mai chiamato (3 giorni fa) e uno di 35 giorni fa, fuori dalla finestra.
    ('${id(105)}','${A}',now()-interval '3 days','form',null),
    ('${id(106)}','${A}',now()-interval '35 days','form',null);
  insert into marketing_contact_activities values
    ('${id(103)}','${A}','message_sent',now()-interval '5 days'+interval '1 hour',null),
    ('${id(103)}','${A}','call_made',now()-interval '5 days'+interval '10 hours','${IO}');
  -- B7: la spesa porta id e nome; il lead solo il nome, scritto diverso.
  insert into mkt_spesa_inserzione(company_id,campagna_id,campagna_nome,inserzione_id,giorno,spesa,obiettivo) values('${A}','c9','infissi primavera','ad1',current_date-1,120,'OUTCOME_LEADS');
  -- B8: appuntamento svolto con esito «venduto». B9: uno senza calendario non è un appuntamento.
  insert into appointments(company_id,contact_id,appointment_date,status,calendar_id,created_at,assigned_to) values
    ('${A}','${id(101)}',current_date-1,'venduto','${CAL}',now()-interval '2 days','${IO}'),
    ('${A}','${id(103)}',current_date-1,'no_show','${CAL}',now()-interval '4 days','${IO}'),
    ('${A}','${id(103)}',current_date-1,'confermato',null,now()-interval '4 days','${IO}');
  -- B9: vinta oggi col valore protetto (in chiaro nullo), visibile a chi legge; un'altra
  -- «vinta» senza won_at, toccata oggi: non è una vendita di oggi.
  insert into marketing_opportunities(id,company_id,contact_id,created_at,updated_at,won_at,status,value,assigned_to) values
    ('${id(201)}','${A}','${id(101)}',now()-interval '3 days',now(),now(),'won',null,'${IO}'),
    ('${id(202)}','${A}','${id(102)}',now()-interval '40 days',now(),null,'won',900,'${IO}'),
    ('${id(203)}','${A}','${id(103)}',now()-interval '5 days',now(),null,'lost',null,'${IO}');
  update marketing_opportunities set lost_at=now()-interval '1 day' where id='${id(203)}';
  insert into valori_protetti values('${id(201)}',5000,true);
  insert into quotes(company_id,contact_id,status,sent_at) values('${A}','${id(104)}','inviato',now()-interval '1 day');
  `);
}, 60_000);
afterAll(() => db?.close());

const oggi = "current_date";
describe("Panoramica", () => {
  it("B5: il primo del mese i lead senza risposta degli ultimi 30 giorni restano", async () => {
    const r = await riepilogo(new Date().toISOString().slice(0, 10), new Date().toISOString().slice(0, 10));
    expect(Number(r.lead)).toBe(0);
    // Il lead di 3 giorni fa non è del periodo (oggi), ma aspetta ancora: si vede.
    expect(Number(r.ferme)).toBe(1);
  });

  it("B9-B10: appuntamenti col calendario, vendite per won_at col valore visibile, mediana sulla persona", async () => {
    const r = await come<Record<string, string>>(`select * from agenzia_riepilogo_clienti(${oggi}-29, ${oggi})`).then((x) => x[0]);
    expect(Number(r.appuntamenti)).toBe(2);
    expect(Number(r.vendite)).toBe(1);
    expect(Number(r.valore_vendite)).toBe(5000);
    expect(Number(r.ore_primo_contatto)).toBe(10);
  });

  it("B9: Commerciale legge lo stesso venduto", async () => {
    const [{ c }] = await come<{ c: { venditori: { venduto: number; vinte: number; appuntamenti: number }[] } }>(`select agenzia_commerciale(${oggi}-29, ${oggi}) c`);
    expect(c.venditori[0]).toMatchObject({ venduto: 5000, vinte: 1, appuntamenti: 2 });
  });
});

describe("Campagne e percorso", () => {
  it("B7: il lead col solo nome finisce sulla riga della spesa", async () => {
    const r = await come<{ chiave: string; lead: number; spesa: string }>(`select chiave, lead, spesa from agenzia_campagne_clienti(${oggi}-29, ${oggi})`);
    expect(r).toEqual([{ chiave: "c9", lead: 1, spesa: "120" }]);
  });

  it("B8 e D19: «venduto» è un appuntamento svolto; persi e assenze per campagna", async () => {
    const [{ p }] = await come<{ p: { righe: Record<string, unknown>[] } }>(`select agenzia_percorso($1, ${oggi}-29, ${oggi}, 'coorte', 90) p`, [A]);
    const c9 = p.righe.find((r) => r.chiave === "c9")!;
    expect(c9).toMatchObject({ lead: 1, svolti: 1, spesa: 120 });
    const senza = p.righe.find((r) => r.chiave === null)!;
    expect(senza).toMatchObject({ persi: 1, assenze: 1 });
  });

  it("C15: nella lettura «periodo» entra il lead vecchio con un preventivo nel periodo", async () => {
    const [{ p }] = await come<{ p: { righe: { preventivi: number }[] } }>(`select agenzia_percorso($1, ${oggi}-6, ${oggi}, 'periodo', 90) p`, [A]);
    expect(p.righe.reduce((s, r) => s + r.preventivi, 0)).toBe(1);
  });

  it("C15: lo storico arriva in una chiamata, un blocco per periodo", async () => {
    const r = await come<{ dal: string; lead: string }>(`select dal::text, lead from agenzia_storico($1::jsonb)`,
      [JSON.stringify([{ dal: "2026-01-01", al: "2026-01-31" }, { dal: "2026-02-01", al: "2026-02-28" }])]);
    expect(r.map((x) => x.dal)).toEqual(["2026-01-01", "2026-02-01"]);
    await expect(come("select * from agenzia_storico($1::jsonb)", [JSON.stringify(Array(7).fill({ dal: "2026-01-01", al: "2026-01-31" }))])).rejects.toThrow(/sei periodi/);
  });
});
