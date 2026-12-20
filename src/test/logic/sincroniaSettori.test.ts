// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createFullRstTemplate } from "@/lib/moduli-vendita/fullRstModules";
import { loadLocalRstTemplate, saveLocalRstTemplate, localRstTemplateKey } from "@/lib/moduli-vendita/localRstTemplates";
import type { RstTemplatePdf } from "@/types/ristrutturazione";

vi.mock("@/lib/moduli-vendita/archivioModelli", () => ({ archivioModelliAzienda: {} }));

it("sincronizza due postazioni, protegge la versione recente e isola le aziende", async () => {
  const db = new PGlite();
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  const id = "scavi-sbancamento";
  const key = localRstTemplateKey(a, id);
  const copies = new Map<string,string>();
  const storage = { getItem: (k:string) => copies.get(k) ?? null, setItem: (k:string,v:string) => { copies.set(k,v); } };
  const write = (tenant:string, data:string, date:string) => db.query(
    `insert into modelli_libreria_azienda(company_id,chiave,contenuto,salvato_il) values ($1,$2,$3,$4)
     on conflict(company_id,chiave) do update set contenuto=excluded.contenuto,salvato_il=excluded.salvato_il`,
    [tenant,key,data,date]);
  const read = async () => (await db.query<{contenuto:unknown}>("select contenuto from modelli_libreria_azienda")).rows;
  try {
    // Solo identità e permessi sono simulati. Tabella, trigger e policy vengono dalla migrazione.
    await db.exec(`
      create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create table companies (id uuid primary key); insert into companies values ('${a}'), ('${b}');
      create function auth.uid() returns uuid language sql as $$select current_setting('app.user_id')::uuid$$;
      create function get_my_company_id() returns uuid language sql as $$select current_setting('app.tenant')::uuid$$;
      create function utente_bloccato() returns boolean language sql as $$select current_setting('app.access')='blocked'$$;
      create function utente_e_cliente_esterno() returns boolean language sql as $$select current_setting('app.access')='external'$$;
      create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$
        select $1=auth.uid() and $2='can_edit_settings_pricing' and $3=get_my_company_id() and current_setting('app.access')='writer'$$;
      begin;
      ${readFileSync("supabase/migrations/20280925170000_modelli_libreria_azienda.sql","utf8")}
      commit;
      set role authenticated; set app.tenant='${a}'; set app.user_id='${crypto.randomUUID()}'; set app.access='writer';
    `);
    const t = createFullRstTemplate({company_id:a} as RstTemplatePdf,id);
    const first = saveLocalRstTemplate(a,id,t,null,storage);
    const next = saveLocalRstTemplate(a,id,{...t,cover_title:"Scavo cortile"},first.savedAt,storage);
    await write(a,JSON.stringify(next),next.savedAt);
    await write(a,JSON.stringify(first),first.savedAt);
    await db.exec(`set app.user_id='${crypto.randomUUID()}'; set app.access='reader'`);
    copies.clear();
    storage.setItem(key,JSON.stringify((await read())[0].contenuto));
    expect(loadLocalRstTemplate(a,id,storage)?.template.cover_title).toBe("Scavo cortile");
    await expect(write(a,JSON.stringify(first),first.savedAt)).rejects.toThrow(/row-level security/);
    for(const access of ["blocked","external"]) {
      await db.exec(`set app.access='${access}'`);
      expect(await read()).toHaveLength(0);
    }
    await db.exec(`set app.access='writer'; set app.tenant='${b}'`);
    expect(await read()).toHaveLength(0);
    await expect(write(a,JSON.stringify(next),next.savedAt)).rejects.toThrow(/row-level security/);
    await expect(write(b,JSON.stringify(next),next.savedAt)).rejects.toThrow(/chiave_dell_azienda/);
  } finally { await db.close(); }
},60000);
