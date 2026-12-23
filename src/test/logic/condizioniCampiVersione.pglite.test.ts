/**
 * La migrazione 20291226190000 su un Postgres vero (PGlite): la versione si fissa quando il documento parte, il
 * salvataggio di un modello è tutto o niente, e chi fa preventivi legge le condizioni che ci stampa.
 */
// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const M1 = "10000000-0000-0000-0000-000000000001";
const M2 = "10000000-0000-0000-0000-000000000002";
const MB = "10000000-0000-0000-0000-00000000000b";
const P = "20000000-0000-0000-0000-000000000001";
const Q = "30000000-0000-0000-0000-000000000001";
const PREFISSI = ["bgn", "clm", "ele", "fv", "idr", "pav", "pis", "rst", "sr", "tet"];
const sql = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8").replace(/^set local.*$/gm, "");
const clausole = (testo: string) => JSON.stringify([{ titolo: "Pagamenti", testo }]);

let db: PGlite;
const una = async <T = Record<string, unknown>>(q: string, v: unknown[] = []) => (await db.query<T>(q, v)).rows[0];
const comeUtente = async <T>(permessi: string, fai: () => Promise<T>): Promise<T> => {
  await db.exec(`select set_config('prova.permessi', '${permessi}', false); set role authenticated;`);
  try { return await fai(); } finally { await db.exec("reset role; select set_config('prova.permessi', '', false);"); }
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema private;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select '${A}'::uuid $$;
    create table companies(id uuid primary key); insert into companies values ('${A}'), ('${B}');
    -- I permessi di prova valgono solo sull'azienda A.
    create function has_permission_for_company(uuid, p text, c uuid) returns boolean language sql stable as
      $$ select c = '${A}' and p = any(string_to_array(current_setting('prova.permessi', true), ',')) $$;
    create type sr_stato as enum ('bozza', 'da_consegnare');
    create table quote_templates(id uuid primary key, company_id uuid, condizioni_modello_id uuid);
    create table quotes(id uuid primary key, company_id uuid, status text default 'bozza', source text, template_id uuid,
      condizioni_testo text, condizioni_origine jsonb);
    create table contratti_documents(id uuid, company_id uuid, condizioni_origine jsonb);
    ${PREFISSI.map((p) => `
      create table ${p}_template_pdf(company_id uuid unique, condizioni_modello_id uuid);
      create table ${p}_progetti(id uuid primary key, company_id uuid, stato ${p === "sr" ? "sr_stato" : "text"} default 'bozza',
        modello_snapshot jsonb, condizioni_testo text, condizioni_origine jsonb);`).join("")}
  `);
  await db.exec(sql("20281219110000_condizioni_archivio"));
  const nuova = sql("20291226190000_condizioni_campi_versione_salvataggio");
  await db.exec(nuova);
  await db.exec(nuova); // idempotente
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    ${PREFISSI.map((p) => `delete from ${p}_progetti; delete from ${p}_template_pdf;`).join("")}
    delete from quotes; delete from condizioni_modelli;
    insert into condizioni_modelli(id, company_id, nome, ambito, predefinito, note, clausole) values
      ('${M1}', '${A}', 'Fornitura', 'preventivo', true, 'nota mia', '${clausole("UNO")}'),
      ('${M2}', '${A}', 'Posa', 'preventivo', false, null, '${clausole("DUE")}'),
      ('${MB}', '${B}', 'Altra azienda', 'preventivo', true, null, '${clausole("B")}');`);
});

describe("la versione si fissa quando il documento parte", () => {
  it.each(PREFISSI)("%s: prende il predefinito, e non torna vuota se il wizard riscrive null", async (p) => {
    await db.exec(`insert into ${p}_progetti(id, company_id) values ('${P}', '${A}')`);
    await db.exec(`update ${p}_progetti set stato = '${p === "sr" ? "da_consegnare" : "consegnato"}' where id = '${P}'`);
    await db.exec(`update condizioni_modelli set clausole = '${clausole("UNO CAMBIATO")}' where id = '${M1}'`);
    await db.exec(`update ${p}_progetti set condizioni_origine = null, stato = 'bozza' where id = '${P}'`);
    const r = await una<{ o: { modello_id: string; versione: number } }>(`select condizioni_origine o from ${p}_progetti`);
    expect(r.o).toMatchObject({ modello_id: M1, versione: 1 });
  });

  it("vince il modello associato, dalla copia congelata nel preventivo e poi da quello dell'azienda", async () => {
    await db.exec(`insert into rst_template_pdf values ('${A}', '${M2}');
      insert into rst_progetti(id, company_id) values ('${P}', '${A}'); update rst_progetti set stato = 'consegnato';`);
    expect((await una<{ m: string }>("select condizioni_origine->>'modello_id' m from rst_progetti")).m).toBe(M2);
    await db.exec(`insert into bgn_progetti(id, company_id, modello_snapshot) values ('${P}', '${A}', '{"template":{"condizioni_modello_id":"${M2}"}}');
      update bgn_progetti set stato = 'consegnato';`);
    expect((await una<{ m: string }>("select condizioni_origine->>'modello_id' m from bgn_progetti")).m).toBe(M2);
  });

  it("chi ha un testo suo, o un modello di un'altra azienda, non si prende la versione sbagliata", async () => {
    await db.exec(`insert into rst_progetti(id, company_id, condizioni_testo) values ('${P}', '${A}', '<p>Mio</p>'); update rst_progetti set stato = 'consegnato';`);
    expect((await una("select condizioni_origine o from rst_progetti")).o).toBeNull();
    await db.exec(`insert into tet_template_pdf values ('${A}', '${MB}'); insert into tet_progetti(id, company_id) values ('${P}', '${A}'); update tet_progetti set stato = 'consegnato';`);
    expect((await una<{ m: string }>("select condizioni_origine->>'modello_id' m from tet_progetti")).m).toBe(M1);
  });

  it("i documenti già partiti senza versione restano come sono", async () => {
    await db.exec(`insert into rst_progetti(id, company_id, stato) values ('${P}', '${A}', 'consegnato'); update rst_progetti set stato = 'accettato';`);
    expect((await una("select condizioni_origine o from rst_progetti")).o).toBeNull();
  });

  it("l'invio per firma di un preventivatore fissa la versione sul progetto, che resta in bozza", async () => {
    await db.exec(`insert into bgn_progetti(id, company_id) values ('${P}', '${A}');
      insert into quotes(id, company_id, source) values ('${Q}', '${A}', 'modulo:bagni:${P}'); update quotes set status = 'inviata';`);
    expect(await una("select stato, condizioni_origine->>'modello_id' m from bgn_progetti")).toEqual({ stato: "bozza", m: M1 });
    expect((await una("select condizioni_origine o from quotes")).o).toBeNull();
  });

  it("il preventivo classico fissa la sua", async () => {
    await db.exec(`insert into quotes(id, company_id) values ('${Q}', '${A}'); update quotes set status = 'inviata';`);
    expect((await una<{ m: string }>("select condizioni_origine->>'modello_id' m from quotes")).m).toBe(M1);
  });
});

describe("condizioni_salva_modello", () => {
  const salva = (a: { id?: string | null; ambito?: string; testo?: string; pred?: boolean; nota?: string | null; attesa?: number | null; azienda?: string }) =>
    comeUtente("can_manage_condizioni,can_view_condizioni", async () => (await una<{ r: { id: string; versione: number } }>(
      "select condizioni_salva_modello($1,$2,'Nome',$3,$4::jsonb,$5,$6,$7) r",
      [a.azienda ?? A, a.id ?? null, a.ambito ?? "preventivo", clausole(a.testo ?? "DUE"), a.pred ?? false, a.nota ?? null, a.attesa ?? null])).r);

  it("cambia il predefinito in un colpo e conserva la nota", async () => {
    await salva({ id: M2, pred: true });
    expect((await db.query("select id from condizioni_modelli where predefinito and company_id = $1", [A])).rows).toEqual([{ id: M2 }]);
    await salva({ id: M1, testo: "TRE" });
    expect((await una("select note from condizioni_modelli where id = $1", [M1])).note).toBe("nota mia");
  });

  it("se fallisce, il predefinito di prima resta", async () => {
    await expect(salva({ id: M2, pred: true, ambito: "inventato" })).rejects.toThrow();
    await expect(salva({ id: null, pred: true, ambito: "preventivo", testo: "x".repeat(400_001) })).rejects.toThrow(/troppo lungo/);
    expect((await una("select predefinito p from condizioni_modelli where id = $1", [M1])).p).toBe(true);
  });

  it("chi parte da una versione superata viene fermato", async () => {
    await salva({ id: M2, testo: "A", attesa: 1 });
    await expect(salva({ id: M2, testo: "B", attesa: 1 })).rejects.toMatchObject({ code: "EC409" });
  });

  it("cambiare documento lascia una versione", async () => {
    expect((await salva({ id: M2, ambito: "subappalto", testo: "DUE" })).versione).toBe(2);
    expect((await db.query("select ambito from condizioni_modelli_versioni where modello_id = $1 order by versione", [M2])).rows)
      .toEqual([{ ambito: "preventivo" }, { ambito: "subappalto" }]);
  });

  it("senza permesso, o sull'azienda di un altro, non si scrive", async () => {
    await expect(salva({ id: MB, azienda: B })).rejects.toMatchObject({ code: "EC404" });
    await expect(salva({ azienda: B })).rejects.toThrow();
    await expect(comeUtente("can_view_condizioni", () => una("select condizioni_salva_modello($1,$2,'N','preventivo',$3::jsonb,false)", [A, M1, clausole("X")]))).rejects.toThrow();
    expect((await una("select versione v from condizioni_modelli where id = $1", [M1])).v).toBe(1);
  });
});

describe("chi legge", () => {
  it("chi fa preventivi legge solo quelle dei preventivi della sua azienda", async () => {
    await db.exec(`insert into condizioni_modelli(company_id, nome, ambito, clausole) values ('${A}', 'Segreto', 'lavoro', '${clausole("STIPENDI")}')`);
    const r = await comeUtente("can_view_preventivi", () => una<{ r: { modelli: { nome: string }[]; fissata: { versione: number } } }>("select condizioni_per_preventivo($1,$2,1) r", [A, M1]));
    expect(r.r.modelli.map((m) => m.nome)).toEqual(["Fornitura", "Posa"]);
    expect(r.r.fissata.versione).toBe(1);
    await expect(comeUtente("can_view_preventivi", () => una("select condizioni_per_preventivo($1)", [B]))).rejects.toMatchObject({ code: "42501" });
    await expect(comeUtente("", () => una("select condizioni_per_preventivo($1)", [A]))).rejects.toMatchObject({ code: "42501" });
    await expect(comeUtente("can_view_preventivi", () => una("select * from condizioni_usi($1)", [A]))).rejects.toMatchObject({ code: "42501" });
  });

  it("ordini, manutenzioni e contratti di lavoro: ognuno legge solo il suo", async () => {
    await db.exec(`insert into condizioni_modelli(company_id, nome, ambito, clausole) values ('${A}', 'Assunzione', 'lavoro', '${clausole("L")}'), ('${A}', 'Acquisti', 'acquisto', '${clausole("O")}')`);
    const leggi = (permesso: string, ambito: string, c = A) => comeUtente(permesso, () => una<{ r: { nome: string }[] }>("select condizioni_per_documento($1,$2) r", [c, ambito]));
    expect((await leggi("can_view_orders", "acquisto")).r.map((m) => m.nome)).toEqual(["Acquisti"]);
    expect((await leggi("can_edit_persone", "lavoro")).r.map((m) => m.nome)).toEqual(["Assunzione"]);
    for (const [permesso, ambito, c] of [["can_view_orders", "lavoro"], ["can_view_persone", "lavoro"], ["can_edit_persone", "acquisto"], ["can_view_condizioni", "subappalto"], ["can_view_orders", "acquisto", B]] as const) {
      await expect(leggi(permesso, ambito, c)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("dice dove è usato un modello", async () => {
    await db.exec(`insert into rst_template_pdf values ('${A}', '${M2}'); insert into rst_progetti(id, company_id) values ('${P}', '${A}'); update rst_progetti set stato = 'consegnato';`);
    const righe = await comeUtente("can_view_condizioni", async () => (await db.query("select * from condizioni_usi($1)", [A])).rows);
    expect(righe).toEqual([{ modello_id: M2, dove: "rst", documenti: null }, { modello_id: M2, dove: "rst", documenti: 1 }]);
  });
});
