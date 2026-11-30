// La migrazione 20290712100000: una fattura ricevuta si registra da sé SOLO quando non c'è niente
// da decidere. Database vero (PGlite), nessuna chiamata AI.
//
// I casi che DEVONO essere rifiutati contano più di quelli che passano: fornitore riconosciuto per
// nome e non per P.IVA, conto che cadrebbe su «materiali», commessa in conflitto o soltanto
// proposta, ordine agganciato per solo importo uguale, anomalie, verifica in attesa, importi che
// non tornano, nota di credito, autofattura. Qui sotto ci sono tutti.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;
const [AZ, ALTRA, FORN, FORN2, COMMESSA, COMMESSA2, UTENTE, CATEG, ODA] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
let db: PGlite;

/** Una fattura non registrata, con tutto a posto. Gli `over` guastano un dato per volta. */
async function fattura(n: number, over: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    id: id(n), company_id: AZ, cedente_piva: "IT01234567890", cedente_cf: null,
    cedente_ragione_sociale: "Imberti Legnami Srl", tipo_documento: "TD01", numero_fattura: "F" + n,
    data_fattura: "2026-10-01", imponibile_totale: 1000, iva_totale: 220, totale_documento: 1220,
    stato: "letta", fornitore_id: FORN, conto_costo_origine: null, categoria_ai: null,
    anomalie_rilevate: "[]", verifica_manuale: null, purchase_order_id: null, order_id_suggerito: null,
    aggancio_oda_manuale: false, company_cost_id: null, contratto_subappalto_id: null,
    sal_subappaltatore_id: null, note_interne: null,
    ...over,
  };
  const colonne = Object.keys(base);
  await db.query(
    `insert into fatture_ricevute(${colonne.join(",")}) values (${colonne.map((_, i) => `$${i + 1}`).join(",")})`,
    Object.values(base),
  );
  return id(n);
}

async function valuta(n: number) {
  const { rows } = await db.query<{ g: { certa: boolean; motivi_no: string[]; motivo: string | null; destinazione: string | null } }>(
    `select fattura_registrazione_valuta($1) g`, [id(n)],
  );
  return rows[0].g;
}

async function registra(n: number) {
  const { rows } = await db.query<{ g: { esito: string; motivo?: string; company_cost_id?: string } }>(
    `select fattura_registra_automatica($1) g`, [id(n)],
  );
  return rows[0].g;
}

/** Il conto predefinito del fornitore, come lo dichiara una persona. */
async function contoDelFornitore(fornitore = FORN, generale = false) {
  await db.query(
    `insert into fornitori_conti_costo(company_id, fornitore_id, categoria_id, costo_generale) values ($1,$2,$3,$4)
     on conflict (company_id, fornitore_id) do update set categoria_id = excluded.categoria_id, costo_generale = excluded.costo_generale`,
    [AZ, fornitore, CATEG, generale],
  );
}

/** Un collegamento fattura → commessa già confermato (la catena, con l'interruttore acceso). */
async function commessaDallaCatena(n: number, commessa = COMMESSA, stato = "collegato", percorso: string | null = null) {
  await db.query(
    `insert into acquisti_collegamenti(company_id, da_tipo, da_id, a_tipo, a_id, regola, esito, stato, autore_tipo, autore_processo, percorso, chiave)
     values ($1,'fattura_ricevuta',$2,'commessa',$3,'catena_ddt_ordine','automatico',$4,'processo','prova',$5,$6)`,
    [AZ, id(n), commessa, stato, percorso, `${AZ}|f${n}|c${commessa}|${stato}`],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role', coalesce(nullif(current_setting('test.role',true),''),'authenticated'))$$;
    create function utente_bloccato() returns boolean language sql stable as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql stable as $$select false$$;
    create function e_super_admin_dentro(c uuid) returns boolean language sql stable as $$select false$$;
    create function utente_sola_lettura(c uuid) returns boolean language sql stable as $$select coalesce(current_setting('test.readonly',true),'false')='true'$$;
    create function aziende_con_permesso(p text) returns uuid[] language sql stable as $$select case when p='can_view_costs' and auth.uid() is not null then array[nullif(current_setting('test.company',true),'')::uuid] else '{}'::uuid[] end$$;
    create function aziende_con_uno_dei_permessi(p text[]) returns uuid[] language sql stable as $$select case when auth.uid() is not null then array[nullif(current_setting('test.company',true),'')::uuid] else '{}'::uuid[] end$$;
    create function user_can_access_company(c uuid) returns boolean language sql stable as $$
      select coalesce(auth.jwt()->>'role','')='service_role' or c=nullif(current_setting('test.company',true),'')::uuid $$;
    create function puo_registrare_costi(c uuid) returns boolean language sql stable as $$
      select auth.uid() is not null and c = nullif(current_setting('test.company',true),'')::uuid and not utente_sola_lettura(c) $$;
    create function e_nota_credito_ricevuta(p text) returns boolean language sql immutable as $$select coalesce(p,'') in ('TD04','TD08','passive_credit_note')$$;
    create function e_autofattura_ricevuta(p text) returns boolean language sql immutable as $$select coalesce(p,'') in ('TD16','TD17','TD18','TD19','TD20','TD21','TD27','TD28','self_invoice')$$;
    create function partner_tax_key(v text) returns text language sql immutable as $$
      select case when x ~ '^IT[0-9]{11}$' then substr(x,3) else x end from (select regexp_replace(upper(coalesce(v,'')), '[^A-Z0-9]', '', 'g') x) s $$;

    create table companies(id uuid primary key);
    create table orders(id uuid primary key, company_id uuid, deleted_at timestamptz);
    create table cost_categories(id uuid primary key, company_id uuid, name text);
    create table suppliers(id uuid primary key, company_id uuid, name text, vat_number text, fiscal_code text, tipo text);
    create table purchase_orders(id uuid primary key, company_id uuid, supplier_id uuid, oda_number text, order_id uuid);
    create table purchase_order_items(id uuid primary key, company_id uuid);
    create table ddt_ricezione(id uuid primary key, company_id uuid, supplier_id uuid, numero_ddt text, data_ricezione date);
    create table ddt_righe(id uuid primary key, company_id uuid);
    create table fattura_ddt(id uuid primary key default gen_random_uuid(), company_id uuid, fattura_ricevuta_id uuid,
      numero_ddt text, data_ddt date, ddt_ricezione_id uuid, created_at timestamptz default clock_timestamp());
    create table order_work_phases(id uuid primary key, company_id uuid);
    create table warehouses(id uuid primary key, company_id uuid);
    create table contratti_subappalto(id uuid primary key, company_id uuid);
    create table sal_subappaltatori(id uuid primary key, company_id uuid);
    create table campo_rapportini(id uuid primary key, company_id uuid);
    create table bank_transactions(id uuid primary key, company_id uuid);
    create table invoices(id uuid primary key, company_id uuid);
    create table documenti_fiscali(id uuid primary key, company_id uuid);
    create table scadenze(id uuid primary key, company_id uuid, cost_id uuid);
    create table movimenti_cassa_native(id uuid primary key, company_id uuid);
    create table order_installments(id uuid primary key, order_id uuid);
    create table company_governance_settings(company_id uuid primary key);
    create table fornitori_conti_costo(company_id uuid, fornitore_id uuid, categoria_id uuid, primary key (company_id, fornitore_id));
    create table company_costs(id uuid primary key default gen_random_uuid(), company_id uuid, supplier_id uuid,
      purchase_order_id uuid, order_id uuid, name text, cost_type text, amount numeric, vat_rate numeric,
      category text, recurrence text, due_date date, is_paid boolean default false, notes text,
      payment_method text, allocations jsonb default '[]', quota_magazzino numeric, order_external_team_id uuid,
      created_at timestamptz default now(), updated_at timestamptz);
    create table fatture_ricevute(id uuid primary key, company_id uuid, cedente_piva text, cedente_cf text,
      cedente_ragione_sociale text, tipo_documento text, numero_fattura text, data_fattura date,
      imponibile_totale numeric, iva_totale numeric, totale_documento numeric, stato text, fornitore_id uuid,
      conto_costo_origine text, categoria_ai text, anomalie_rilevate jsonb default '[]', verifica_manuale text,
      purchase_order_id uuid, order_id_suggerito uuid, aggancio_oda_manuale boolean default false,
      company_cost_id uuid, contratto_subappalto_id uuid, sal_subappaltatore_id uuid, note_interne text,
      created_at timestamptz default now(), updated_at timestamptz);
    create table fattura_ricevuta_ordini(fattura_id uuid, purchase_order_id uuid, importo numeric);
    create table rate_fornitori(id uuid primary key default gen_random_uuid(), company_id uuid,
      company_cost_id uuid references company_costs(id) on delete cascade, stato text, pagata_il date, importo numeric);
    create table prima_nota_entries(id uuid primary key default gen_random_uuid(), company_id uuid, cost_id uuid);
    create table effetti_pagamento(id uuid primary key default gen_random_uuid(), company_id uuid, company_cost_id uuid);
    create table note_credito_storni(id uuid primary key default gen_random_uuid(), nota_id uuid, company_cost_id uuid);

    create function private.conto_costo_del_fornitore(p_company uuid, p_fornitore uuid) returns text language sql stable as $$
      select c.name from fornitori_conti_costo r join cost_categories c on c.id = r.categoria_id and c.company_id = r.company_id
       where r.company_id = p_company and r.fornitore_id = p_fornitore $$;

    -- Come in produzione, ridotta all'osso: crea la riga di costo col conto nello stesso ordine
    -- (conto scelto/del fornitore, poi il tipo del fornitore, poi il ripiego su «materiali»),
    -- aggiorna il costo già nato dall'ordine e segna la fattura contabilizzata.
    create function contabilizza_fattura_ricevuta(p_fattura_id uuid) returns jsonb language plpgsql as $$
    declare f record; v_imp numeric; v_costo uuid; v_conto text; v_tipo text; v_esito text; v_order uuid;
    begin
      select * into f from fatture_ricevute where id = p_fattura_id for update;
      if not found then raise exception 'Fattura non trovata'; end if;
      if not user_can_access_company(f.company_id) then raise exception 'Accesso non autorizzato a questa azienda'; end if;
      if f.stato = 'contabilizzata' and f.company_cost_id is not null then
        return jsonb_build_object('esito','gia_contabilizzata','company_cost_id',f.company_cost_id);
      end if;
      v_imp := abs(coalesce(f.imponibile_totale, f.totale_documento - f.iva_totale));
      if v_imp is null or v_imp <= 0 then raise exception 'Questa fattura non ha importi'; end if;
      v_conto := private.conto_costo_del_fornitore(f.company_id, f.fornitore_id);
      select nullif(btrim(s.tipo),'') into v_tipo from suppliers s where s.id = f.fornitore_id;
      select po.order_id into v_order from purchase_orders po where po.id = f.purchase_order_id;
      select c.id into v_costo from company_costs c where c.purchase_order_id = f.purchase_order_id
        and c.company_id = f.company_id and f.purchase_order_id is not null order by c.created_at limit 1;
      if v_costo is not null then
        update company_costs set amount = v_imp, order_id = coalesce(order_id, v_order), updated_at = now() where id = v_costo;
        v_esito := 'costo_aggiornato';
      else
        insert into company_costs(company_id, supplier_id, purchase_order_id, order_id, name, cost_type, amount,
                                  vat_rate, category, recurrence, is_paid, notes)
        values (f.company_id, f.fornitore_id, f.purchase_order_id, v_order,
                'Fattura ' || coalesce(f.numero_fattura,'s/n'), 'variable', v_imp,
                round(abs(coalesce(f.iva_totale,0)) / v_imp * 100),
                coalesce(case when f.conto_costo_origine is not null or v_conto is not null
                              then nullif(btrim(f.categoria_ai),'') end, v_conto, v_tipo,
                         nullif(f.categoria_ai,''), 'materiali'),
                'once', false, 'Generato contabilizzando la fattura ricevuta ' || coalesce(f.numero_fattura,''))
        returning id into v_costo;
        v_esito := 'costo_creato';
        insert into rate_fornitori(company_id, company_cost_id, stato, importo)
        values (f.company_id, v_costo, 'da_pagare', coalesce(f.totale_documento, v_imp));
      end if;
      update fatture_ricevute set stato = 'contabilizzata', company_cost_id = v_costo, updated_at = now() where id = f.id;
      return jsonb_build_object('esito', v_esito, 'company_cost_id', v_costo);
    end $$;
  `);
  await db.query(`insert into companies values ($1),($2)`, [AZ, ALTRA]);
  await db.query(`insert into orders(id, company_id) values ($1,$3),($2,$3)`, [COMMESSA, COMMESSA2, AZ]);
  await db.query(`insert into cost_categories values ($1,$2,'Materiali edili')`, [CATEG, AZ]);
  await db.exec(readFileSync("supabase/migrations/20290404210000_acquisti_collegamenti_traccia.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290712100000_registrazione_automatica_fatture.sql", "utf8"));
  // La misura (lotto 6): il registro dei lavori AI e la misura del 15/11 che quella nuova riusa.
  await db.exec(`
    create table lavori_ai_esiti(id uuid primary key default gen_random_uuid(), company_id uuid, flusso text,
      chiave text, esito text, chiamate_ai integer default 0, motivo text, created_at timestamptz default now());`);
  await db.exec(readFileSync("supabase/migrations/20290404270000_acquisti_misura_collegamenti.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290712100100_acquisti_misura_automazioni.sql", "utf8"));
}, 60_000);

afterAll(async () => db?.close());

beforeEach(async () => {
  await db.exec(`truncate fatture_ricevute, company_costs, acquisti_collegamenti, acquisti_collegamenti_storia,
    fornitori_conti_costo, suppliers, purchase_orders, fattura_ricevuta_ordini, rate_fornitori,
    prima_nota_entries, effetti_pagamento, note_credito_storni, company_governance_settings, lavori_ai_esiti cascade;
    select set_config('test.user','',false), set_config('test.company','',false),
           set_config('test.role','service_role',false), set_config('test.readonly','false',false);`);
  // Il fornitore è in rubrica con la P.IVA della fattura, e ha un tipo: così il conto è determinato.
  await db.query(`insert into suppliers values ($1,$2,'Imberti Legnami Srl','IT01234567890',null,'materiali'),
                                                ($3,$2,'Altro Fornitore','IT09876543210',null,null)`, [FORN, AZ, FORN2]);
  // L'interruttore ACCESO: i casi dello spento sono in fondo.
  await db.query(`insert into company_governance_settings(company_id, registrazione_automatica_fatture) values ($1,true),($2,true)`, [AZ, ALTRA]);
});

describe("passa: non c'è niente da decidere", () => {
  it("fornitore dalla P.IVA, conto dal tipo del fornitore, commessa dalla catena: registrata, e la riga dice perché", async () => {
    await fattura(10);
    await commessaDallaCatena(10, COMMESSA, "collegato", JSON.stringify([{ testo: "DDT 1068" }, { testo: "ordine ODA-2026-0039" }]));
    const g = await valuta(10);
    expect(g.certa).toBe(true);
    expect(g.motivo).toContain("fornitore riconosciuto da P.IVA 01234567890");
    expect(g.motivo).toContain("conto dal tipo del fornitore «materiali»");
    expect(g.motivo).toContain("DDT 1068 → ordine ODA-2026-0039");

    expect((await registra(10)).esito).toBe("registrata");
    const { rows } = await db.query<{ stato: string; registrata_dal_sistema: boolean; registrazione_motivo: string; category: string; order_id: string }>(
      `select f.stato, c.registrata_dal_sistema, c.registrazione_motivo, c.category, c.order_id
         from fatture_ricevute f join company_costs c on c.id = f.company_cost_id where f.id = $1`, [id(10)]);
    expect(rows[0].stato).toBe("contabilizzata");
    expect(rows[0].registrata_dal_sistema).toBe(true);
    expect(rows[0].registrazione_motivo).toContain("commessa dalla catena");
    expect(rows[0].category).toBe("materiali"); // non il ripiego: è il tipo del fornitore
  });

  it("conto predefinito del fornitore scelto da una persona: vince sul tipo", async () => {
    await contoDelFornitore();
    await fattura(10);
    await commessaDallaCatena(10);
    expect((await valuta(10)).motivo).toContain("conto del fornitore «Materiali edili»");
    expect((await registra(10)).esito).toBe("registrata");
    const { rows } = await db.query<{ category: string }>(`select category from company_costs`);
    expect(rows[0].category).toBe("Materiali edili");
  });

  it("nessuna commessa, ma per quel fornitore è dichiarato «costo generale»: registrata senza commessa", async () => {
    await contoDelFornitore(FORN, true);
    await fattura(10);
    const g = await valuta(10);
    expect(g.certa).toBe(true);
    expect(g.destinazione).toBe("generale");
    expect(g.motivo).toContain("spese generali");
    expect((await registra(10)).esito).toBe("registrata");
    const { rows } = await db.query<{ order_id: string | null }>(`select order_id from company_costs`);
    expect(rows[0].order_id).toBeNull();
  });

  it("ordine scelto da una persona: la commessa viene dall'ordine", async () => {
    await db.query(`insert into purchase_orders values ($1,$2,$3,'ODA-2026-0039',$4)`, [ODA, AZ, FORN, COMMESSA]);
    await fattura(10, { purchase_order_id: ODA, aggancio_oda_manuale: true });
    const g = await valuta(10);
    expect(g.certa).toBe(true);
    expect(g.motivo).toContain("commessa dall'ordine ODA-2026-0039");
    expect((await registra(10)).esito).toBe("registrata");
  });

  it("la traccia resta: regola, esito automatico, stato collegato, e la storia", async () => {
    await fattura(10);
    await commessaDallaCatena(10);
    await registra(10);
    const { rows } = await db.query<{ regola: string; esito: string; stato: string; a_tipo: string; autore_tipo: string; n: number }>(
      `select regola, esito, stato, a_tipo, autore_tipo,
              (select count(*)::int from acquisti_collegamenti_storia s where s.collegamento_id = c.id) n
         from acquisti_collegamenti c where regola = 'registrazione_automatica'`);
    expect(rows).toEqual([{ regola: "registrazione_automatica", esito: "automatico", stato: "collegato",
                            a_tipo: "costo", autore_tipo: "processo", n: 1 }]);
  });

  it("due giri di seguito non registrano due volte", async () => {
    await fattura(10);
    await commessaDallaCatena(10);
    expect((await registra(10)).esito).toBe("registrata");
    expect((await registra(10)).esito).toBe("saltata");
    const { rows } = await db.query<{ n: number }>(`select count(*)::int n from company_costs`);
    expect(rows[0].n).toBe(1);
  });
});

describe("rifiutata: c'è qualcosa da decidere", () => {
  const no = async (n: number, atteso: string) => {
    const g = await valuta(n);
    expect(g.certa).toBe(false);
    expect(g.motivi_no.join(" · ")).toContain(atteso);
    expect((await registra(n)).esito).toBe("a_mano");
    const { rows } = await db.query<{ n: number }>(`select count(*)::int n from company_costs`);
    expect(rows[0].n).toBe(0);
  };

  it("fornitore non in rubrica: la P.IVA della fattura non corrisponde a nessuno", async () => {
    await fattura(10, { cedente_piva: "IT11111111111", fornitore_id: null });
    await commessaDallaCatena(10);
    await no(10, "fornitore non in rubrica");
  });

  it("stesso nome ma P.IVA che non è in rubrica: non basta il nome", async () => {
    // In rubrica «Imberti Legnami Srl» c'è, ma con un'altra P.IVA: è un'altra azienda.
    await fattura(10, { cedente_piva: "IT55555555555", cedente_ragione_sociale: "Imberti Legnami Srl", fornitore_id: null });
    await commessaDallaCatena(10);
    await no(10, "fornitore non in rubrica");
  });

  it("fornitore collegato a mano diverso da quello della P.IVA: la fattura non è sua", async () => {
    // La P.IVA in fattura è quella di FORN2, ma qualcuno ha collegato FORN.
    await fattura(10, { cedente_piva: "IT09876543210", fornitore_id: FORN });
    await commessaDallaCatena(10);
    await no(10, "il fornitore collegato a mano non è quello della P.IVA della fattura");
  });

  it("due fornitori con la stessa P.IVA: scegli tu", async () => {
    await db.query(`insert into suppliers values ($1,$2,'Imberti Legnami SPA','IT01234567890',null,'materiali')`, [id(30), AZ]);
    await fattura(10);
    await commessaDallaCatena(10);
    await no(10, "più fornitori con gli stessi identificativi");
  });

  it("fattura senza P.IVA né codice fiscale", async () => {
    await fattura(10, { cedente_piva: null, cedente_cf: null, fornitore_id: null });
    await commessaDallaCatena(10);
    await no(10, "non porta né P.IVA né codice fiscale");
  });

  it("nessun conto: il costo cadrebbe sul «materiali» di ripiego", async () => {
    await db.query(`update suppliers set tipo = null where id = $1`, [FORN]);
    await fattura(10);
    await commessaDallaCatena(10);
    await no(10, "il costo cadrebbe su «materiali»");
  });

  it("la categoria indovinata dall'AI non è un conto determinato", async () => {
    await db.query(`update suppliers set tipo = null where id = $1`, [FORN]);
    await fattura(10, { categoria_ai: "noleggi", conto_costo_origine: null });
    await commessaDallaCatena(10);
    await no(10, "il costo cadrebbe su «materiali»");
  });

  it("due commesse collegate: conflitto, la ripartizione la decidi tu", async () => {
    await fattura(10);
    await commessaDallaCatena(10, COMMESSA);
    await commessaDallaCatena(10, COMMESSA2);
    await no(10, "più commesse collegate");
  });

  it("commessa soltanto proposta: non si registra, si conferma", async () => {
    await fattura(10);
    await commessaDallaCatena(10, COMMESSA, "proposto");
    await no(10, "la commessa è soltanto proposta");
  });

  it("commessa suggerita e mai confermata (order_id_suggerito): proposta, non certezza", async () => {
    await fattura(10, { order_id_suggerito: COMMESSA });
    await no(10, "la commessa è soltanto proposta");
  });

  it("nessuna commessa e nessuna dichiarazione di spese generali", async () => {
    await fattura(10);
    await no(10, "non è dichiarato che i costi sono spese generali");
  });

  it("ordine agganciato solo perché l'importo coincide: la commessa non è certa", async () => {
    await db.query(`insert into purchase_orders values ($1,$2,$3,'ODA-2026-0039',$4)`, [ODA, AZ, FORN, COMMESSA]);
    await db.query(
      `insert into acquisti_collegamenti(company_id, da_tipo, da_id, a_tipo, a_id, regola, esito, stato, autore_tipo, autore_processo, chiave)
       values ($1,'fattura_ricevuta',$2,'ordine',$3,'oda_importo_fornitore','automatico','collegato','processo','prova','k1')`,
      [AZ, id(10), ODA]);
    await fattura(10, { purchase_order_id: ODA, aggancio_oda_manuale: false });
    await no(10, "ordine agganciato solo perché l'importo coincide");
  });

  it("ordine senza commessa: non c'è niente da cui prenderla", async () => {
    await db.query(`insert into purchase_orders values ($1,$2,$3,'ODA-2026-0040',null)`, [ODA, AZ, FORN]);
    await fattura(10, { purchase_order_id: ODA, aggancio_oda_manuale: true });
    await no(10, "non è di nessuna commessa");
  });

  it("fattura divisa fra più ordini: la registri tu", async () => {
    await db.query(`insert into purchase_orders values ($1,$2,$3,'ODA-2026-0039',$4)`, [ODA, AZ, FORN, COMMESSA]);
    await db.query(`insert into fattura_ricevuta_ordini values ($1,$2,500)`, [id(10), ODA]);
    await fattura(10, { aggancio_oda_manuale: true });
    await no(10, "divisa fra più ordini");
  });

  it("anomalie rilevate", async () => {
    await fattura(10, { anomalie_rilevate: JSON.stringify([{ tipo: "prezzo" }, { tipo: "quantita" }]) });
    await commessaDallaCatena(10);
    await no(10, "anomalie da guardare: 2");
  });

  it("verifica manuale in attesa", async () => {
    await fattura(10, { verifica_manuale: "da_verificare" });
    await commessaDallaCatena(10);
    await no(10, "verifica manuale in attesa");
  });

  it("senza imponibile: il costo sarebbe zero", async () => {
    await fattura(10, { imponibile_totale: null, iva_totale: null, totale_documento: null });
    await commessaDallaCatena(10);
    await no(10, "senza imponibile");
  });

  it("imponibile, IVA e totale non tornano", async () => {
    await fattura(10, { imponibile_totale: 1000, iva_totale: 220, totale_documento: 1500 });
    await commessaDallaCatena(10);
    await no(10, "non tornano");
  });

  it("nota di credito: la colleghi tu alla fattura che storna", async () => {
    await fattura(10, { tipo_documento: "TD04" });
    await commessaDallaCatena(10);
    await no(10, "nota di credito");
  });

  it("autofattura: ha una strada sua", async () => {
    await fattura(10, { tipo_documento: "TD17" });
    await commessaDallaCatena(10);
    await no(10, "autofattura");
  });

  it("fattura di subappalto: passa dal contratto e dal SAL", async () => {
    await db.query(`insert into contratti_subappalto values ($1,$2)`, [id(40), AZ]);
    await fattura(10, { contratto_subappalto_id: id(40) });
    await commessaDallaCatena(10);
    await no(10, "subappalto");
  });

  it("fattura rifiutata", async () => {
    await fattura(10, { stato: "rifiutata" });
    await commessaDallaCatena(10);
    await no(10, "fattura rifiutata");
  });

  it("i motivi si sommano: l'anteprima deve poterli raggruppare tutti", async () => {
    await db.query(`update suppliers set tipo = null where id = $1`, [FORN]);
    await fattura(10, { verifica_manuale: "da_verificare" });
    const g = await valuta(10);
    expect(g.motivi_no.length).toBeGreaterThanOrEqual(3);
  });
});

describe("l'interruttore: spento per tutti, e spento vuol dire spento", () => {
  it("di base è spento: una riga nuova nasce senza registrazione automatica", async () => {
    await db.exec(`truncate company_governance_settings`);
    await db.query(`insert into company_governance_settings(company_id) values ($1)`, [AZ]);
    const { rows } = await db.query<{ v: boolean }>(`select registrazione_automatica_fatture v from company_governance_settings`);
    expect(rows[0].v).toBe(false);
    expect(await db.query<{ v: boolean }>(`select azienda_registrazione_automatica($1) v`, [AZ])
      .then((r) => r.rows[0].v)).toBe(false);
  });

  it("senza nemmeno la riga: spento", async () => {
    await db.exec(`truncate company_governance_settings`);
    const { rows } = await db.query<{ v: boolean }>(`select azienda_registrazione_automatica($1) v`, [AZ]);
    expect(rows[0].v).toBe(false);
  });

  it("spento: una fattura certa non si registra", async () => {
    await db.query(`update company_governance_settings set registrazione_automatica_fatture = false`);
    await fattura(10);
    await commessaDallaCatena(10);
    expect((await valuta(10)).certa).toBe(true);
    expect((await registra(10)).esito).toBe("spenta");
    const { rows } = await db.query<{ n: number }>(`select count(*)::int n from company_costs`);
    expect(rows[0].n).toBe(0);
  });

  it("spento: il giro a lotti si rifiuta e lo dice", async () => {
    await db.query(`update company_governance_settings set registrazione_automatica_fatture = false`);
    await expect(db.query(`select * from fatture_registra_automatiche($1, 10)`, [AZ])).rejects.toThrow(/spenta/);
  });

  it("il giro di tutte le aziende con nessuna accesa non fa niente", async () => {
    await db.query(`update company_governance_settings set registrazione_automatica_fatture = false`);
    await fattura(10);
    await commessaDallaCatena(10);
    const { rows } = await db.query<{ g: { aziende: number; registrate: number } }>(`select fatture_registra_automatiche_giro(10) g`);
    expect(rows[0].g).toEqual({ aziende: 0, guardate: 0, registrate: 0 });
  });
});

describe("il giro a lotti", () => {
  it("registra le certe, lascia a mano le altre, e non si ferma su una che non va", async () => {
    await fattura(10); await commessaDallaCatena(10);                    // certa
    await fattura(11, { verifica_manuale: "da_verificare" });            // a mano
    await contoDelFornitore(FORN2, true);
    await fattura(12, { cedente_piva: "IT09876543210", fornitore_id: FORN2 }); // certa, spese generali
    const { rows } = await db.query<{ fattura_id: string; esito: string }>(
      `select fattura_id, esito from fatture_registra_automatiche($1, 10) order by fattura_id`, [AZ]);
    expect(rows.map((r) => r.esito)).toEqual(["registrata", "a_mano", "registrata"]);
  });

  it("il tetto per giro si rispetta", async () => {
    for (const n of [10, 11, 12]) { await fattura(n); await commessaDallaCatena(n); }
    const { rows } = await db.query(`select * from fatture_registra_automatiche($1, 2)`, [AZ]);
    expect(rows.length).toBe(2);
  });

  it("note di credito e autofatture non entrano nemmeno nel giro", async () => {
    await fattura(10, { tipo_documento: "TD04" });
    await fattura(11, { tipo_documento: "TD17" });
    const { rows } = await db.query(`select * from fatture_registra_automatiche($1, 10)`, [AZ]);
    expect(rows.length).toBe(0);
  });

  it("lo lancia anche una persona col permesso sui costi (recupero dello storico), e l'autore è lei", async () => {
    await fattura(10); await commessaDallaCatena(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    const { rows } = await db.query<{ esito: string }>(`select esito from fatture_registra_automatiche($1, 10)`, [AZ]);
    expect(rows.map((r) => r.esito)).toEqual(["registrata"]);
    const t = await db.query<{ autore_tipo: string; autore_id: string }>(
      `select autore_tipo, autore_id from acquisti_collegamenti where regola = 'registrazione_automatica'`);
    expect(t.rows[0]).toEqual({ autore_tipo: "utente", autore_id: UTENTE });
  });

  it("chi è in sola lettura non lo lancia", async () => {
    await fattura(10); await commessaDallaCatena(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false), set_config('test.readonly','true',false)`);
    await expect(db.query(`select * from fatture_registra_automatiche($1, 10)`, [AZ])).rejects.toThrow(/permesso/);
  });

  it("un'altra azienda non entra nel giro", async () => {
    await fattura(10, { company_id: ALTRA });
    const { rows } = await db.query(`select * from fatture_registra_automatiche($1, 10)`, [AZ]);
    expect(rows.length).toBe(0);
  });
});

describe("l'anteprima: quante passerebbero e perché le altre no", () => {
  it("conta le certe col loro importo e raggruppa i motivi del no", async () => {
    await fattura(10); await commessaDallaCatena(10);                              // certa, 1000
    await fattura(11, { imponibile_totale: 2000, iva_totale: 440, totale_documento: 2440 });
    await commessaDallaCatena(11);                                                 // certa, 2000
    await fattura(12, { verifica_manuale: "da_verificare" }); await commessaDallaCatena(12);
    await fattura(13);                                                             // nessuna commessa
    const { rows } = await db.query<{ g: {
      guardate: number; passerebbero: number; importo_passerebbero: number; restano_a_mano: number;
      motivi_no: Array<{ motivo: string; fatture: number }>; esempi_certe: Array<{ numero: string }>;
      interruttore_acceso: boolean } }>(`select fatture_registrazione_anteprima($1) g`, [AZ]);
    const a = rows[0].g;
    expect(a.guardate).toBe(4);
    expect(a.passerebbero).toBe(2);
    expect(Number(a.importo_passerebbero)).toBe(3000);
    expect(a.restano_a_mano).toBe(2);
    expect(a.motivi_no.map((m) => m.motivo)).toContain("verifica manuale in attesa");
    expect(a.esempi_certe.map((e) => e.numero)).toEqual(["F11", "F10"]);
    expect(a.interruttore_acceso).toBe(true);
  });

  it("non scrive niente: dopo l'anteprima non c'è nessun costo nuovo", async () => {
    await fattura(10); await commessaDallaCatena(10);
    await db.query(`select fatture_registrazione_anteprima($1)`, [AZ]);
    const { rows } = await db.query<{ n: number }>(`select count(*)::int n from company_costs`);
    expect(rows[0].n).toBe(0);
  });

  it("le già registrate non si contano", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await fattura(11); await commessaDallaCatena(11);
    const { rows } = await db.query<{ g: { guardate: number; passerebbero: number } }>(
      `select fatture_registrazione_anteprima($1) g`, [AZ]);
    expect(rows[0].g.guardate).toBe(1);
    expect(rows[0].g.passerebbero).toBe(1);
  });

  it("l'anteprima di un'altra azienda non la vede chi non ci entra", async () => {
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select fatture_registrazione_anteprima($1)`, [ALTRA])).rejects.toThrow(/Non puoi vedere/);
  });
});

describe("la via di ritorno", () => {
  it("disfa: il costo sparisce, la fattura torna «letta», la traccia è annullata col motivo", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    const { rows } = await db.query<{ g: { esito: string } }>(
      `select fattura_registrazione_disfa($1,'conto sbagliato') g`, [id(10)]);
    expect(rows[0].g.esito).toBe("disfatta");
    const f = await db.query<{ stato: string; company_cost_id: string | null; note_interne: string }>(
      `select stato, company_cost_id, note_interne from fatture_ricevute where id = $1`, [id(10)]);
    expect(f.rows[0]).toMatchObject({ stato: "letta", company_cost_id: null });
    expect(f.rows[0].note_interne).toContain("conto sbagliato");
    expect((await db.query<{ n: number }>(`select count(*)::int n from company_costs`)).rows[0].n).toBe(0);
    // Le rate nate dalla registrazione se ne vanno col costo.
    expect((await db.query<{ n: number }>(`select count(*)::int n from rate_fornitori`)).rows[0].n).toBe(0);
    const t = await db.query<{ stato: string; motivo: string }>(
      `select c.stato, s.motivo from acquisti_collegamenti c
         join acquisti_collegamenti_storia s on s.collegamento_id = c.id
        where c.regola = 'registrazione_automatica' order by s.creato_il desc limit 1`);
    expect(t.rows[0]).toMatchObject({ stato: "annullato", motivo: "conto sbagliato" });
  });

  it("disfatta una volta, il giro non la rifà più", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await db.query(`select fattura_registrazione_disfa($1,'la commessa era sbagliata')`, [id(10)]);
    await db.exec(`select set_config('test.role','service_role',false), set_config('test.user','',false)`);
    const g = await valuta(10);
    expect(g.certa).toBe(false);
    expect(g.motivi_no.join(" · ")).toContain("una persona aveva disfatto");
    expect((await registra(10)).esito).toBe("a_mano");
  });

  it("senza motivo non si disfa", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select fattura_registrazione_disfa($1,'  ')`, [id(10)])).rejects.toThrow(/Scrivi perché/);
  });

  it("con un pagamento registrato non si disfa: lo dice e non tocca niente", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.query(`update rate_fornitori set stato = 'pagata', pagata_il = '2026-11-01'`);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select fattura_registrazione_disfa($1,'ripensamento')`, [id(10)])).rejects.toThrow(/già pagata/);
    expect((await db.query<{ n: number }>(`select count(*)::int n from company_costs`)).rows[0].n).toBe(1);
  });

  it("con un movimento in prima nota non si disfa", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.query(`insert into prima_nota_entries(company_id, cost_id) select $1, company_cost_id from fatture_ricevute where id = $2`, [AZ, id(10)]);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select fattura_registrazione_disfa($1,'ripensamento')`, [id(10)])).rejects.toThrow(/movimento registrato/);
  });

  it("disfa anche una registrazione fatta a mano: è la stessa via", async () => {
    await contoDelFornitore(FORN, true);
    await fattura(10);
    await db.query(`select contabilizza_fattura_ricevuta($1)`, [id(10)]); // registrata a mano, nessuna traccia
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    const { rows } = await db.query<{ g: { esito: string } }>(
      `select fattura_registrazione_disfa($1,'rifatta meglio') g`, [id(10)]);
    expect(rows[0].g.esito).toBe("disfatta");
    expect((await db.query<{ stato: string }>(`select stato from fatture_ricevute where id=$1`, [id(10)])).rows[0].stato).toBe("letta");
  });

  it("un costo nato prima della fattura (merce arrivata) non si cancella da qui", async () => {
    // Contabilizzare un ordine già ricevuto AGGIORNA il costo creato dall'arrivo, non ne crea uno:
    // disfare non deve buttare via il lavoro di chi ha caricato la merce.
    await db.query(`insert into purchase_orders values ($1,$2,$3,'ODA-2026-0039',$4)`, [ODA, AZ, FORN, COMMESSA]);
    await db.query(`insert into company_costs(id, company_id, purchase_order_id, amount, created_at)
                    values ($1,$2,$3,900,now() - interval '10 days')`, [id(50), AZ, ODA]);
    await fattura(10, { purchase_order_id: ODA, aggancio_oda_manuale: true });
    expect((await registra(10)).esito).toBe("registrata");
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select fattura_registrazione_disfa($1,'ripensamento')`, [id(10)]))
      .rejects.toThrow(/esisteva prima della fattura/);
    expect((await db.query<{ n: number }>(`select count(*)::int n from company_costs`)).rows[0].n).toBe(1);
  });

  it("chi è in sola lettura non disfa niente", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false), set_config('test.readonly','true',false)`);
    await expect(db.query(`select fattura_registrazione_disfa($1,'no')`, [id(10)])).rejects.toThrow(/chi registra i costi/);
  });
});

describe("le funzioni non sono aperte a chi non deve", () => {
  it("anon non esegue niente di questo lotto", async () => {
    const { rows } = await db.query<{ proname: string; acl: string | null }>(
      `select p.proname, array_to_string(p.proacl, ' ') acl from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('azienda_registrazione_automatica','fattura_registrazione_valuta',
          'fatture_registrazione_anteprima','fattura_registra_automatica','fatture_registra_automatiche',
          'fatture_registra_automatiche_giro','fattura_registrazione_disfa') order by 1`);
    expect(rows.length).toBe(7);
    for (const r of rows) {
      expect(r.acl ?? "").not.toContain("anon=");
      expect(r.acl ?? "").not.toMatch(/(^|\s)=X\//); // niente PUBLIC (concessione senza beneficiario)
    }
    // Il giro di tutte le aziende e la singola registrazione non sono chiamabili dal browser.
    for (const f of ["fatture_registra_automatiche_giro", "fattura_registra_automatica"]) {
      expect(rows.find((r) => r.proname === f)?.acl ?? "").not.toContain("authenticated=");
    }
  });

  it("un utente di un'altra azienda non vede il giudizio", async () => {
    await fattura(10, { company_id: ALTRA });
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select fattura_registrazione_valuta($1)`, [id(10)])).rejects.toThrow(/Non puoi vedere/);
  });
});

describe("la misura delle automazioni", () => {
  /** Un lavoro nel registro: «con_ai» vuol dire che una chiamata è partita per quella fattura. */
  const lavoro = (n: number, flusso: string, esito: string, chiamate = 0) =>
    db.query(`insert into lavori_ai_esiti(company_id, flusso, chiave, esito, chiamate_ai) values ($1,$2,$3,$4,$5)`,
      [AZ, flusso, id(n), esito, chiamate]);
  /** La misura la legge una persona col permesso sui costi, non il servizio. */
  const comeUtente = () => db.exec(`select set_config('test.role','authenticated',false),
    set_config('test.user','${UTENTE}',false), set_config('test.company','${AZ}',false)`);

  it("percentuale di fatture chiuse senza AI, correzioni, chiamate evitate e da attribuire", async () => {
    await contoDelFornitore(FORN, true);
    await fattura(10); await commessaDallaCatena(10); await registra(10);   // registrata, senza AI
    await fattura(11); await commessaDallaCatena(11); await registra(11);   // registrata, con AI
    await lavoro(11, "fattura_classifica", "con_ai", 1);
    await lavoro(10, "fattura_classifica", "senza_ai");
    await fattura(12, { verifica_manuale: "da_verificare", imponibile_totale: 500, iva_totale: 110, totale_documento: 610 });
    await comeUtente();
    const { rows } = await db.query<{ g: {
      fatture: { arrivate: number; registrate: number; da_sole: number; chiuse_senza_ai: number;
                 pct_senza_ai: number; da_registrare: number; importo_da_registrare: number };
      correzioni: { collegamenti: number; corretti: number; pct_corretti: number | null };
      da_attribuire: { costi: number; importo: number };
      ai: { fatte: number; evitate: number; per_flusso: Array<{ flusso: string }> };
      regole: Array<{ regola: string; da_soli: number }>;
    } }>(`select acquisti_misura($1, 30) g`, [AZ]);
    const m = rows[0].g;
    expect(m.fatture).toMatchObject({ arrivate: 3, registrate: 2, da_sole: 2, chiuse_senza_ai: 1, da_registrare: 1 });
    expect(Number(m.fatture.pct_senza_ai)).toBe(50);
    expect(Number(m.fatture.importo_da_registrare)).toBe(500);
    expect(Number(m.ai.fatte)).toBe(1);
    expect(Number(m.ai.evitate)).toBe(1);
    expect(m.ai.per_flusso.map((f) => f.flusso)).toEqual(["fattura_classifica"]);
    // Le due fatture hanno la commessa dalla catena: niente da attribuire.
    expect(m.da_attribuire.costi).toBe(0);
    expect(m.regole.map((r) => r.regola)).toContain("registrazione_automatica");
  });

  it("un costo senza commessa e senza dichiarazione di spese generali resta «da attribuire»", async () => {
    await contoDelFornitore(FORN, true); // dichiarato: NON è da attribuire
    await fattura(10); await registra(10);
    await contoDelFornitore(FORN, false); // la dichiarazione viene tolta: ora quel costo è da attribuire
    await comeUtente();
    const { rows } = await db.query<{ g: { da_attribuire: { costi: number; importo: number } } }>(
      `select acquisti_misura($1, 30) g`, [AZ]);
    expect(rows[0].g.da_attribuire.costi).toBe(1);
    expect(Number(rows[0].g.da_attribuire.importo)).toBe(1000);
  });

  it("le correzioni di una persona si contano, col loro peso", async () => {
    await fattura(10); await commessaDallaCatena(10); await registra(10);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await db.query(`select fattura_registrazione_disfa($1,'commessa sbagliata')`, [id(10)]);
    const { rows } = await db.query<{ g: { correzioni: { corretti: number; pct_corretti: number } } }>(
      `select acquisti_misura($1, 30) g`, [AZ]);
    expect(rows[0].g.correzioni.corretti).toBe(1);
    expect(Number(rows[0].g.correzioni.pct_corretti)).toBe(50); // 1 su 2 collegamenti fatti dalle regole
  });

  it("le note di credito non entrano nel conteggio delle fatture", async () => {
    await fattura(10, { tipo_documento: "TD04" });
    await comeUtente();
    const { rows } = await db.query<{ g: { fatture: { arrivate: number } } }>(`select acquisti_misura($1, 30) g`, [AZ]);
    expect(rows[0].g.fatture.arrivate).toBe(0);
  });

  it("chi non vede i costi dell'azienda non vede la misura", async () => {
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','${UTENTE}',false),
                          set_config('test.company','${AZ}',false)`);
    await expect(db.query(`select acquisti_misura($1, 30)`, [ALTRA])).rejects.toThrow(/Non puoi vedere/);
  });
});
