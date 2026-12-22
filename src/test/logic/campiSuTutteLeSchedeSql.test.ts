import { PGlite } from "@electric-sql/pglite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RENDERED_OBJECT_TYPES } from "@/lib/custom-fields/objects";

/**
 * Ogni scheda che mostra i campi dell'azienda li deve anche saper salvare. Dal 20290801123600 il database
 * rifiutava i valori di cliente, dipendente, magazzino, variazione, giornale lavori, DUVRI e preventivi di modulo.
 */
const NOME = "campi_personalizzati_tutte_le_schede.sql";
const percorso = ["supabase/migrations-pending", "supabase/migrations"]
  .filter((c) => existsSync(c))
  .flatMap((c) => readdirSync(c).filter((f) => f.endsWith(NOME)).map((f) => `${c}/${f}`))[0];

const A = "10000000-0000-4000-8000-00000000000a", B = "10000000-0000-4000-8000-00000000000b";
const RIGA = "20000000-0000-4000-8000-000000000001", ALTRA = "20000000-0000-4000-8000-000000000002";
const TABELLE: Record<string, string> = {
  customer: "profiles", employee: "employees", warehouse: "warehouse_stock", ordini_variazione: "ordini_variazione",
  giornale_lavori: "giornale_lavori", duvri_document: "duvri_documents", quote_sr: "sr_progetti",
  supplier: "suppliers", subappaltatore: "subappaltatori_sicurezza", impianto: "impianti_cliente", ticket: "tickets",
};
// La regola restrittiva e il trigger che in produzione rifiutavano i valori, presi dalla migrazione che li ha creati.
const origine = readFileSync("supabase/migrations/20290801123600_commercial_automation_data_scope.sql", "utf8");
const funzione = (nome: string) => origine.match(new RegExp(`CREATE FUNCTION ${nome.replace(".", "\\.")}\\([\\s\\S]*?END \\$\\$;`))![0];
const difesaVera = [funzione("public.commercial_automation_field_access"), funzione("private.commercial_database_field_guard")].join("\n");
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${A}'::uuid$$;
    create function private.commercial_uuid(text) returns uuid language sql as $$select $1::uuid$$;
    create function private.commercial_record_scope(p_company uuid,p_type text,p_id uuid) returns jsonb language plpgsql as $$declare ok boolean;begin
      if p_type not in('order','quote') then return '{"valid":true,"scope":null}';end if;
      execute format('select exists(select 1 from public.%I where id=$1 and company_id=$2 and deleted_at is null)',p_type||'s') into ok using p_id,p_company;
      return jsonb_build_object('valid',ok,'scope',null);end$$;
    create function private.commercial_member(uuid,uuid) returns boolean language sql as $$select $2='${A}'::uuid$$;
    create function private.commercial_system_writer() returns boolean language sql as $$select false$$;
    create function private.commercial_database_field_company(text,jsonb) returns uuid language sql as $$select ($2->>'company_id')::uuid$$;
    create function private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text) returns boolean language sql as $$select true$$;
    create table public.marketing_contact_field_values(field_id uuid); create table public.marketing_opportunity_field_values(field_id uuid);
    create table public.marketing_opportunities(id uuid, company_id uuid, contact_id uuid);
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3='${A}' and $2 = any(string_to_array(current_setting('test.permessi'),','))$$;
    create function public.aziende_con_permesso(text) returns uuid[] language sql as $$select case when $1 = any(string_to_array(current_setting('test.permessi'),',')) then array['${A}'::uuid] else '{}'::uuid[] end$$;
    create function public.aziende_con_permessi_dettagliati() returns uuid[] language sql as $$select array['${A}'::uuid]$$;
    create table public.marketing_custom_fields(id uuid default gen_random_uuid(), company_id uuid, object_type text);
    alter table public.marketing_custom_fields enable row level security;
    grant usage on schema public, auth to authenticated;
    grant select on public.marketing_custom_fields to authenticated;
    ${Object.values(TABELLE).map((t) => `create table public.${t}(id uuid primary key, company_id uuid, deleted_at timestamptz, order_id uuid);`).join("\n")}
    create table public.orders(id uuid primary key, company_id uuid, deleted_at timestamptz, importo_riservato numeric, quote_id uuid, commercial_pipeline_id uuid);
    create table public.quotes(id uuid primary key, company_id uuid, deleted_at timestamptz, status text);
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select coalesce(current_setting('test.sola_lettura',true),'')='si'$$;
    alter table public.marketing_custom_fields add name text, add field_type text default 'text', add options text[], add is_required boolean default false, add deleted_at timestamptz;
    create table public.entity_custom_field_values(company_id uuid, entity_type text, entity_id uuid, field_id uuid, value text, commercial_pipeline_id uuid, commercial_calendar_id uuid, commercial_opportunity_id uuid, unique(entity_type,entity_id,field_id));
    grant select on ${Object.values(TABELLE).map((t) => `public.${t}`).join(",")}, public.quotes to authenticated;
    grant select(id,company_id,deleted_at) on public.orders to authenticated;
    grant select, insert, update on public.entity_custom_field_values to authenticated;
  `);
  await db.exec(`begin;${readFileSync(percorso, "utf8")};commit;`);
  // Si rilancia senza errori.
  await db.exec(`begin;${readFileSync(percorso, "utf8")};commit;`);
  await db.exec(`
    grant execute on function public.cf_can_access(uuid,text,uuid,boolean), public.cf_target(text) to authenticated;
    alter table public.entity_custom_field_values enable row level security;
    create policy cf_read on public.entity_custom_field_values for select using(public.cf_can_access(company_id,entity_type,entity_id,false));
    create policy cf_insert on public.entity_custom_field_values for insert with check(public.cf_can_access(company_id,entity_type,entity_id,true));
    create policy cf_update on public.entity_custom_field_values for update using(public.cf_can_access(company_id,entity_type,entity_id,true));
    ${difesaVera}
    create policy commercial_field_scope on public.entity_custom_field_values as restrictive for all to authenticated
      using(public.commercial_automation_field_access('entity_custom_field_values',to_jsonb(entity_custom_field_values)))
      with check(public.commercial_automation_field_access('entity_custom_field_values',to_jsonb(entity_custom_field_values),'edit'));
    create trigger a_guard before insert or update on public.entity_custom_field_values for each row execute function private.commercial_database_field_guard();
    create trigger protegge before delete or update of field_type, options, object_type on public.marketing_custom_fields for each row execute function public.cf_proteggi_definizione();
    create trigger cf_validate before insert or update on public.entity_custom_field_values for each row execute function public.cf_validate_value();
  `);
}, 60_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`reset role; set test.permessi=''; set test.sola_lettura=''; truncate public.entity_custom_field_values, public.quotes, public.marketing_custom_fields, public.orders, ${Object.values(TABELLE).map((t) => `public.${t}`).join(",")};
    ${Object.values(TABELLE).map((t) => `insert into public.${t}(id,company_id) values('${RIGA}','${A}'),('${ALTRA}','${B}');`).join("\n")}`);
});

const valido = async (tipo: string, id: string, azienda = A) =>
  (await db.query<{ v: string }>("select private.commercial_database_scope($1,'entity_custom_field_values',$2::jsonb)->>'valid' v", [azienda, JSON.stringify({ company_id: azienda, entity_type: tipo, entity_id: id })])).rows[0].v;

describe("i valori si salvano sulle schede che li mostrano", () => {
  it.each(Object.keys(TABELLE))("%s: la propria riga sì; quella di un'altra azienda, eliminata o inesistente no", async (tipo) => {
    expect(await valido(tipo, RIGA)).toBe("true");
    expect(await valido(tipo, ALTRA)).toBe("false");
    expect(await valido(tipo, "20000000-0000-4000-8000-000000000009")).toBe("false");
    await db.exec(`update public.${TABELLE[tipo]} set deleted_at=now()`);
    expect(await valido(tipo, RIGA)).toBe("false");
  });
  it("un tipo che il database non conosce resta vietato", async () => {
    for (const tipo of ["invoice_x", "candidato", "company"]) expect(await valido(tipo, RIGA)).toBe("false");
  });
  it("una variazione eredita i limiti della sua commessa", async () => {
    await db.exec(`update public.ordini_variazione set order_id='${ALTRA}' where id='${RIGA}'`);
    expect(await valido("ordini_variazione", RIGA)).toBe("false");
    await db.exec(`insert into public.orders(id,company_id) values('${ALTRA}','${A}')`);
    expect(await valido("ordini_variazione", RIGA)).toBe("true");
  });
  it.each(["ticket", "impianto", "subappaltatore"])("%s: la commessa collegata finisce nel cestino, la scheda viva resta compilabile", async (tipo) => {
    await db.exec(`insert into public.orders(id,company_id,deleted_at) values('${RIGA}','${A}',now()),('${ALTRA}','${B}',null);
      update public.${TABELLE[tipo]} set order_id='${RIGA}' where id='${RIGA}'`);
    expect(await valido(tipo, RIGA)).toBe("true");
    // La commessa di un'altra azienda resta vietata.
    await db.exec(`update public.${TABELLE[tipo]} set order_id='${ALTRA}' where id='${RIGA}'`);
    expect(await valido(tipo, RIGA)).toBe("false");
  });
  it("commessa viva col preventivo eliminato: l'assistenza resta compilabile e la riservatezza della pipeline non si perde", async () => {
    const PIPELINE = "40000000-0000-4000-8000-000000000001";
    await db.exec(`insert into public.quotes(id,company_id,deleted_at) values('${RIGA}','${A}',now());
      insert into public.orders(id,company_id,quote_id,commercial_pipeline_id) values('${RIGA}','${A}','${RIGA}','${PIPELINE}');
      update public.tickets set order_id='${RIGA}' where id='${RIGA}'`);
    const { rows } = await db.query<{ s: { valid: boolean; scope: { pipeline_id: string } } }>("select private.commercial_database_scope($1,'entity_custom_field_values',$2::jsonb) s", [A, JSON.stringify({ company_id: A, entity_type: "ticket", entity_id: RIGA })]);
    expect(rows[0].s).toMatchObject({ valid: true, scope: { pipeline_id: PIPELINE } });
  });
  it("ogni scheda dichiarata nella pagina è conosciuta dal database", async () => {
    for (const tipo of RENDERED_OBJECT_TYPES) {
      if (tipo === "contact" || tipo === "opportunity") continue; // hanno tabelle dei valori proprie
      const { rows } = await db.query<{ t: unknown }>("select public.cf_target($1) t", [tipo]);
      expect(rows[0].t, tipo).not.toBeNull();
    }
  });
});

describe("chi lavora su un modulo legge i campi di quel modulo, e solo quelli", () => {
  const leggibili = async (permessi: string) => {
    await db.exec(`reset role; insert into public.marketing_custom_fields(company_id,object_type)
      select c, t from unnest(array['${A}','${B}']::uuid[]) c, unnest(array['warehouse','supplier','contact','customer','order']) t;
      set test.permessi='${permessi}'; set role authenticated;`);
    const { rows } = await db.query<{ object_type: string }>("select object_type from public.marketing_custom_fields order by 1");
    await db.exec("reset role");
    return rows.map((r) => r.object_type);
  };
  it("magazzino senza CRM", async () => { expect(await leggibili("can_view_warehouse")).toEqual(["warehouse"]); });
  it("fornitori e commesse", async () => { expect(await leggibili("can_view_settings_suppliers,can_view_orders")).toEqual(["order", "supplier"]); });
  it("nessun permesso, nessun campo", async () => { expect(await leggibili("")).toEqual([]); });
});

describe("salvataggio vero, da utente normale", () => {
  const CAMPO = "30000000-0000-4000-8000-000000000001";
  const salva = async (tipo: string, tabella: string, permessi: string, valore = "RAL 9010", stato = "") => {
    await db.exec(`reset role; delete from public.entity_custom_field_values; delete from public.${tabella} where id='${RIGA}';
      insert into public.${tabella}(id,company_id${stato ? ",status" : ""}) values('${RIGA}','${A}'${stato ? `,'${stato}'` : ""});
      insert into public.marketing_custom_fields(id,company_id,object_type,name) values('${CAMPO}','${A}','${tipo}','Prova');
      set test.permessi='${permessi}'; set role authenticated;`);
    try {
      // Come fa il browser: upsert con la riga restituita.
      const { rows } = await db.query<{ value: string }>(`insert into public.entity_custom_field_values(company_id,entity_type,entity_id,field_id,value)
        values('${A}','${tipo}','${RIGA}','${CAMPO}',$1) on conflict(entity_type,entity_id,field_id) do update set value=excluded.value returning value`, [valore]);
      return rows[0]?.value;
    } finally { await db.exec("reset role"); }
  };
  it("sulla commessa, dove gli importi sono riservati, il valore si salva e si rilegge", async () => {
    expect(await salva("order", "orders", "can_view_orders,can_edit_orders")).toBe("RAL 9010");
  });
  it.each([["supplier", "suppliers", "can_view_settings_suppliers,can_edit_settings_suppliers"], ["warehouse", "warehouse_stock", "can_view_warehouse,can_edit_warehouse"], ["ticket", "tickets", "can_view_tickets,can_edit_tickets"]])("su %s si salva", async (tipo, tabella, permessi) => {
    expect(await salva(tipo, tabella, permessi)).toBe("RAL 9010");
  });
  it("chi vede la commessa ma non la modifica non scrive", async () => {
    await expect(salva("order", "orders", "can_view_orders")).rejects.toThrow(/row-level security/);
  });
  it("il preventivo in bozza si compila, quello firmato no", async () => {
    expect(await salva("quote", "quotes", "can_view_preventivi,can_edit_preventivi", "x", "bozza")).toBe("x");
    await expect(salva("quote", "quotes", "can_view_preventivi,can_edit_preventivi", "x", "firmato")).rejects.toThrow(/Documento consolidato|row-level security/);
  });
  it("chi è in sola lettura non scrive, anche se ha i permessi del modulo", async () => {
    await db.exec("set test.sola_lettura='si'");
    await expect(salva("ticket", "tickets", "can_view_tickets,can_edit_tickets")).rejects.toThrow(/sola lettura|row-level security/);
  });
  it("sulla riga di un'altra azienda non si scrive", async () => {
    await db.exec(`insert into public.marketing_custom_fields(id,company_id,object_type,name) values('${CAMPO}','${A}','ticket','Prova');
      set test.permessi='can_view_tickets,can_edit_tickets'; set role authenticated;`);
    for (const azienda of [A, B]) await expect(db.exec(`insert into public.entity_custom_field_values(company_id,entity_type,entity_id,field_id,value)
      values('${azienda}','ticket','${ALTRA}','${CAMPO}','x')`)).rejects.toThrow(/scope mismatch|access denied|row-level security/);
  });
  it("un campo compilato non cambia scheda, tipo o scelte; il nome sì", async () => {
    await salva("supplier", "suppliers", "can_view_settings_suppliers,can_edit_settings_suppliers");
    for (const modifica of ["object_type='order'", "field_type='number'", "options=array['a']"])
      await expect(db.exec(`update public.marketing_custom_fields set ${modifica} where id='${CAMPO}'`)).rejects.toThrow(/Campo valorizzato/);
    await db.exec(`update public.marketing_custom_fields set name='Nuovo', object_type=object_type where id='${CAMPO}'`);
  });
});
