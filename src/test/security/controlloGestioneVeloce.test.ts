/**
 * Stato patrimoniale, marginalità delle commesse e punto di pareggio veloci anche con tanti dati, senza cambiare un
 * numero né un permesso.
 *
 * Il 23/12/2026, nelle aziende con più dati, queste tre letture impiegavano da 2,5 a quasi 5 secondi, e di più quando
 * partono insieme: il limite è 8. Non era la quantità di dati: gli stessi conti si rifacevano più volte. Le corregge
 * 20300122190000. La stessa formula letta per un'azienda intera da Costi aziendali e Marginalità cantieri (da 4,6 a 5,2
 * secondi, e una volta oltre gli 8) la corregge 20300125173000.
 *
 * Qui si tengono ferme due cose:
 *  - le funzioni nuove restituiscono gli stessi numeri e gli stessi rifiuti di quelle di prima
 *    (`fixtures/controllo-gestione-veloce/prima.sql`), su righe inventate e con permessi diversi;
 *  - una migrazione successiva non riporta il testo vecchio: i numeri resterebbero giusti e la lentezza tornerebbe senza
 *    che nessuno se ne accorga.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLA = "supabase/migrations";
const MIGRAZIONE = "20300122190000_controllo_gestione_veloce.sql";
const PER_AZIENDA = "20300125173000_economia_commesse_azienda.sql";
const DATI = "src/test/fixtures/controllo-gestione-veloce";
const migrazione = readFileSync(`${CARTELLA}/${MIGRAZIONE}`, "utf8");
const prima = readFileSync(`${DATI}/prima.sql`, "utf8");
/** Le funzioni che la fotografia tiene nello schema «prima» e che nel database stanno in public; le altre in private. */
const PUBBLICHE = ["ricezione_iva_il", "iva_competenza_il", "iva_registrazione_il", "iva_ha_riepilogo", "iva_ricevuta_e_integrazione",
  "iva_imposta_versata_dal_cessionario", "iva_detrazione_scadenza", "data_detrazione_iva"];
const schemaDi = (nome: string) => (PUBBLICHE.includes(nome) ? "public" : "private");
const originali = prima.replace(/\bprima\.(\w+)\(/g, (_, nome: string) => `${schemaDi(nome)}.${nome}(`);
const UTENTE = "90000000-0000-4000-a000-000000000001";
/** Le cifre che la marginalità mostra: `office_order_economics_by_ids` calcola solo queste. */
const CIFRE = ["id", "company_id", "order_code", "description", "cliente_nome", "work_start_date", "work_end_date", "preventivo_contratto", "preventivo_totale",
  "variazioni_approvate", "consuntivo", "costo_acquisti", "costo_errori", "costo_manodopera", "margine", "margine_perc"].map((c) => `c.${c}`).join(",");

let db: PGlite;
const valore = async <T>(sql: string) => Object.values((await db.query<Record<string, T>>(sql)).rows[0])[0];
const esito = (lettura: string) => valore<string>(`select public.esito($lettura$${lettura}$lettura$)`);
/** Accende le impostazioni date e spegne tutte le altre. */
const imposta = async (accese: Record<string, string>) => {
  await db.exec("reset all");
  for (const [nome, v] of Object.entries({ utente: UTENTE, ...accese })) await db.query("select set_config($1,$2,false)", [`t.${nome}`, v]);
};
/** La stessa chiamata alla funzione di prima e a quella nuova: devono dire la stessa cosa. */
const confronta = async (nome: string, argomenti: string) => {
  const vecchio = await esito(`select * from prima.${nome}(${argomenti})`);
  const nuovo = await esito(`select * from ${schemaDi(nome)}.${nome}(${argomenti})`);
  expect(nuovo, `${nome}(${argomenti})`).toBe(vecchio);
  return nuovo;
};
const chiamate = async (contatore: string, lettura: string) => {
  await db.exec(`alter sequence public.${contatore} restart`);
  await db.query(lettura);
  return Number(await valore(`select case when is_called then last_value else 0 end from public.${contatore}`));
};
const nellaProva = async (corpo: () => Promise<void>) => {
  await db.exec("begin");
  try { await corpo(); } finally { await db.exec("rollback"); }
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(`${DATI}/archivio.sql`, "utf8"));
  await db.exec(originali);
  await db.exec(prima);
  await db.exec("grant usage on schema prima to authenticated, service_role");
  // Come in produzione: chi ha permessi pieni non legge la copia «raw» da sé, ci arriva dal controllo commerciale.
  await db.exec("revoke execute on function private.commercial_raw_rpc_7001(uuid,integer,text) from public");
  // Le due migrazioni intere, ognuna due volte: la seconda non deve cambiare niente.
  const impronte = () => valore<string>(`select string_agg(p.oid::regprocedure||md5(p.prosrc)||coalesce(p.proconfig::text,'')||coalesce(p.proacl::text,''),',' order by p.oid)
    ||(select string_agg(signature||md5(original_definition),',' order by signature) from private.commercial_rpc_versions) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')`);
  for (const testo of [migrazione, readFileSync(`${CARTELLA}/${PER_AZIENDA}`, "utf8")]) {
    const inizio = await impronte();
    await db.exec(testo);
    const una = await impronte();
    expect(una).not.toBe(inizio);
    await db.exec(testo);
    expect(await impronte()).toBe(una);
  }
});
afterAll(async () => { await db?.close(); });
beforeEach(async () => { await imposta({}); });

describe("stato patrimoniale: i debiti verso i fornitori", () => {
  const DATE = Array.from({ length: 25 }, (_, i) => new Date(Date.UTC(2025, 11, 20) + i * 17 * 86_400_000).toISOString().slice(0, 10));
  const debiti = async (aziende: number[], date: string[]) => {
    const visti: string[] = [];
    for (const azienda of aziende) for (const data of date) visti.push(await confronta("cg_debiti_fornitori_al", `public.uid('azienda',${azienda}),'${data}'`));
    return visti;
  };

  it("lo stesso debito a ogni data, e ogni fonte di pagamento o di storno conta davvero", async () => {
    // I dati di prova devono muovere il numero, altrimenti il confronto non dice niente.
    expect(new Set(await debiti([1, 2, 9], [...DATE, "2024-01-01", "2027-06-30"])).size).toBeGreaterThan(40);
    const chiusure = ["2026-04-30", "2026-08-31", "2026-12-31"];
    const pieno = await debiti([1, 2], chiusure);
    for (const fonte of ["public.fatture_ricevute", "public.note_credito_storni", "public.scadenze", "public.prima_nota_entries", "public.bank_transactions",
      "private.compensazioni_anticipi_fornitori", "public.contabilita_scritture", "public.company_costs"]) {
      await nellaProva(async () => {
        await db.exec(`delete from ${fonte}`);
        expect(await debiti([1, 2], chiusure), fonte).not.toEqual(pieno);
      });
    }
  });

  it("lo stesso debito anche rimescolando importi, date e legami", async () => {
    for (const giro of [1, 2, 3]) await nellaProva(async () => {
      const costo = (seme: string) => `public.uid('costo',1+public.caso('${seme}${giro}'||x.id::text,520))`;
      await db.exec(`update public.prima_nota_entries x set cost_id=case when public.caso('m${giro}'||x.id::text,3)>0 then ${costo("n")} end, amount=public.caso('a${giro}'||x.id::text,90000)/100.0;
        update public.scadenze x set cost_id=case when public.caso('s${giro}'||x.id::text,4)>0 then ${costo("s")} end;
        update public.fatture_ricevute x set company_cost_id=case when public.caso('f${giro}'||x.id::text,5)>0 then ${costo("f")} end;
        update public.bank_transactions x set linked_cost_id=${costo("b")};
        update public.company_costs x set is_paid=public.caso('p${giro}'||x.id::text,2)=0, annullato_il=case when public.caso('q${giro}'||x.id::text,5)=0 then timestamptz '2026-01-15 23:30+01'+public.caso('r${giro}'||x.id::text,300)*interval '1 day' end;`);
      const date = DATE.filter((_, i) => i % 3 === giro % 3);
      expect(new Set(await debiti([1, 2], date)).size).toBeGreaterThan(date.length);
    });
  });

  it("gli storni non si cercano più costo per costo", async () => {
    const lettura = (schema: string) => `select ${schema}.cg_debiti_fornitori_al(public.uid('azienda',1),'2026-12-31')`;
    expect(await chiamate("conta_costi", lettura("prima"))).toBeGreaterThan(150);
    expect(await chiamate("conta_costi", lettura("private"))).toBe(0);
  });
});

describe("cedolini: stesso costo del personale e stesso TFR, senza ripassare i dipendenti", () => {
  const AZIENDE = [1, 2, 9].map((n) => `public.uid('azienda',${n})`);
  it("costo del personale per mese, anche con la prima nota al posto delle buste e senza permesso di contabilità", async () => {
    const visti = new Set<string>();
    for (const permesso of [{}, { senza_contabilita: "si" }]) {
      await imposta(permesso);
      for (const a of AZIENDE) for (const anno of [2022, 2023, 2024, 2025, 2026]) for (const [da, al] of [[1, 12], [3, 7], [12, 12], [8, 2]]) visti.add(await confronta("cg_personale_da_cedolini", `${a},${anno},${da},${al}`));
    }
    expect(visti.size).toBeGreaterThan(20);
  });

  it("mesi con cedolini, movimenti e rivalutazione del TFR", async () => {
    const visti = new Set<string>();
    for (const a of AZIENDE) for (const anno of [2022, 2023, 2024, 2025, 2026]) {
      visti.add(await confronta("cg_tfr_rivalutazione_anni", `${a},${anno}`));
      for (const mese of [1, 6, 12]) {
        visti.add(await confronta("cg_tfr_mesi_cedolini", `${a},${anno},${mese}`));
        visti.add(await confronta("cg_tfr_movimenti_al", `${a},${anno},make_date(${anno},${mese},20)`));
      }
    }
    expect(visti.size).toBeGreaterThan(30);
  });

  it("il nome dei dipendenti non si calcola più per ogni cedolino", async () => {
    for (const [funzione, argomenti] of [["cg_personale_da_cedolini", "2026,1,12"], ["cg_tfr_mesi_cedolini", "2026,12"], ["cg_tfr_rivalutazione_anni", "2026"], ["cg_tfr_movimenti_al", "2026,'2026-12-31'"]]) {
      const lettura = (schema: string) => `select * from ${schema}.${funzione}(public.uid('azienda',2),${argomenti})`;
      expect(await chiamate("conta_cedolini", lettura("prima")), funzione).toBeGreaterThan(10);
      expect(await chiamate("conta_cedolini", lettura("private")), funzione).toBe(0);
    }
  });
});

describe("date dell'IVA", () => {
  it("la data in cui si detrae non cambia, a cavallo di mese, anno e mezzanotte", async () => {
    const { prove, diverse, risposte } = (await db.query<Record<string, number>>(`
      with c as (select null::date v union all select date '2025-11-28'+n from generate_series(0,75) n),
        r as (select null::timestamptz v union all select timestamptz '2025-11-28 00:00+01'+n*interval '37 hours 7 minutes' from generate_series(0,60) n
          union all select t from unnest(array['2025-12-31 23:59:59+01','2026-01-01 00:00+01','2025-12-31 22:30+00','2026-01-15 23:59+01','2026-01-15 23:30+00','2026-03-29 01:30+00']::timestamptz[]) t),
        g as (select null::date v union all select unnest(array['2025-12-01','2025-12-15','2025-12-16','2025-12-31','2026-01-15','2026-01-16','2026-02-10']::date[]))
      select count(*)::int prove, count(*) filter (where prima.data_detrazione_iva(c.v,r.v,g.v) is distinct from public.data_detrazione_iva(c.v,r.v,g.v))::int diverse,
        count(distinct public.data_detrazione_iva(c.v,r.v,g.v))::int risposte from c,r,g`)).rows[0];
    expect(prove).toBeGreaterThan(40_000);
    expect(diverse).toBe(0);
    expect(risposte).toBeGreaterThan(60);
  });

  it("le regole di una riga entrano nella query che le usa", async () => {
    await db.exec("create temp table d(a date, b date, t timestamptz, n integer, j jsonb, x text)");
    for (const chiamata of ["ricezione_iva_il(t,a)", "iva_competenza_il(a,b)", "iva_registrazione_il(a,b,t,a)", "iva_ha_riepilogo(j)", "iva_ricevuta_e_integrazione(x)",
      "iva_imposta_versata_dal_cessionario(x)", "iva_detrazione_scadenza(n)", "data_detrazione_iva(a,t,b)"]) {
      const piano = async (schema: string) => JSON.stringify((await db.query(`explain (verbose, costs off) select ${schema}.${chiamata} from d`)).rows);
      const nome = chiamata.split("(")[0];
      expect(await piano("prima"), nome).toContain(nome);
      expect(await piano("public"), nome).not.toContain(nome);
    }
  });
});

const PERMESSI: Record<string, string>[] = [{}, { azienda: "2" }, { azienda: "3", senza_costi: "si" }, { senza_margini: "si" }, { senza_importi: "si" }, { diritti_vuoti: "si" }, { cliente: "si", solo_mie: "si" },
  { solo_mie: "si" }, { regole: "si" }, { regole: "si", senza_costi: "si" }, { solo_campo: "si" }, { super: "si" }, { ruolo: "service_role" }, { senza_permesso: "si" }, { azienda: "9" }];
/** Le due letture che scelgono prima le commesse e poi eseguono la formula intera solo su di loro. */
const SOLO_LE_CHIESTE: [string, (elenco: string) => string, string][] = [
  ["per id", (elenco) => `private.office_order_economics_by_ids(${elenco})`, CIFRE],
  ["per azienda", (elenco) => `public.economia_commesse_azienda(public.uid('azienda',1),p_ids=>${elenco})`, "c.*"],
];

describe("marginalità delle commesse", () => {
  const FILTRI = ["null,null", "2026,null", "2025,'completato'", "2026,'in_corso'", "2025,null", "2024,null", "2026,'completato'", "2025,'assistenza'", "2026,'annullato'", "null,'programmazione'", "2020,null"];
  /** La lettura coi permessi pieni («raw») o coi propri («rls»), come utente dell'app. */
  const leggi = async (schema: string, copia: string, argomenti: string) => {
    const lettura = `select public.marginalita_normale(j) , public.marginalita_in_ordine(j) from ${schema}.commercial_${copia}_rpc_7001(${argomenti}) j`;
    if (copia === "raw") return esito(lettura);
    await db.exec("set role authenticated");
    try { return await esito(lettura); } finally { await db.exec("reset role"); }
  };

  it("stesse commesse, stesse cifre e stessi rifiuti per ogni permesso, anno e stato", async () => {
    const visti = new Set<string>();
    let rifiuti = 0;
    for (const permesso of PERMESSI) {
      await imposta(permesso);
      // Tutti i filtri per i tre modi di leggere (azienda, regole commerciali, piattaforma); per gli altri bastano i primi.
      const filtri = !Object.keys(permesso).length || permesso.super || (permesso.regole && !permesso.senza_costi) ? FILTRI : FILTRI.slice(0, 4);
      for (const filtro of filtri) for (const copia of ["raw", "rls"]) {
        const vecchio = await leggi("prima", copia, `null,${filtro}`);
        expect(await leggi("private", copia, `null,${filtro}`), `${JSON.stringify(permesso)} ${copia} ${filtro}`).toBe(vecchio);
        if (/^[0-9A-Z]{5} /.test(vecchio)) rifiuti += 1; else expect(vecchio).toMatch(/,t\)$/);
        visti.add(vecchio);
      }
    }
    expect(visti.size).toBeGreaterThan(50);
    // Rifiuta solo chi non ha il permesso.
    expect(rifiuti).toBe(4 * 2);
  });

  it("chi non vede costi, importi o margini continua a non vederli", async () => {
    const somma = (campo: string) => valore<number>(`select coalesce(sum((r->>'${campo}')::numeric),0)::float8 from jsonb_array_elements(public.cg_get_marginalita_commesse(null,null,null)->'righe') r`);
    expect(await somma("consuntivo")).toBeGreaterThan(0);
    expect(await somma("preventivo")).toBeGreaterThan(0);
    for (const [permesso, nascosti, visibili] of [["senza_costi", ["consuntivo", "costo_acquisti", "costo_manodopera", "margine"], ["preventivo"]], ["senza_importi", ["preventivo", "variazioni", "margine"], ["consuntivo"]],
      ["senza_margini", ["margine", "margine_perc"], ["preventivo", "consuntivo"]], ["diritti_vuoti", ["preventivo", "consuntivo", "margine"], []]] as [string, string[], string[]][]) {
      await imposta({ [permesso]: "si" });
      for (const campo of nascosti) expect(await somma(campo), `${permesso} ${campo}`).toBe(0);
      for (const campo of visibili) expect(await somma(campo), `${permesso} ${campo}`).toBeGreaterThan(0);
    }
  });

  it("si controllano e si contano le sole commesse che servono, non quelle di tutte le aziende", async () => {
    const vive = Number(await valore("select count(*) from public.orders where deleted_at is null"));
    for (const filtro of ["2026,null", "null,null", "2026,'completato'"]) {
      const lettura = (schema: string) => `select * from ${schema}.commercial_raw_rpc_7001(null,${filtro})`;
      const elencate = Number(await valore(`select jsonb_array_length(private.commercial_raw_rpc_7001(null,${filtro})->'righe')`));
      expect(elencate).toBeGreaterThan(3);
      expect(await chiamate("conta_commesse", lettura("prima")), filtro).toBeGreaterThan(elencate);
      expect(await chiamate("conta_commesse", lettura("private")), filtro).toBe(elencate);
      expect(await chiamate("conta_controlli", lettura("prima")), filtro).toBeGreaterThanOrEqual(vive);
      // Uno per commessa, più quello dentro i diritti.
      expect(await chiamate("conta_controlli", lettura("private")), filtro).toBeLessThanOrEqual(2 * elencate);
    }
  });

  it("i controlli sugli scarichi di magazzino, che la pagina non mostra, non si fanno più", async () => {
    const lettura = (schema: string) => `select ${schema}.commercial_raw_rpc_7001(null,2026,null)`;
    expect(await chiamate("conta_scarichi", lettura("prima"))).toBeGreaterThan(20);
    expect(await chiamate("conta_scarichi", lettura("private"))).toBe(0);
  });

  it("le commesse chieste per id escono uguali alla lettura intera, qualunque elenco si chieda", async () => {
    for (const permesso of PERMESSI) {
      await imposta(permesso);
      for (const elenco of ["array(select public.uid('commessa',n) from generate_series(1,240) n)", "array[public.uid('commessa',5),public.uid('commessa',5),null,public.uid('inesistente',1),public.uid('commessa',17)]", "'{}'::uuid[]", "null::uuid[]"]) {
        const intera = await esito(`select ${CIFRE} from private.office_order_economics_projection() c where c.id=any(${elenco})`);
        expect(await esito(`select * from private.office_order_economics_by_ids(${elenco})`), `${JSON.stringify(permesso)} ${elenco}`).toBe(intera);
      }
    }
  });

  it.each(SOLO_LE_CHIESTE)("chi cambia la formula delle commesse la cambia anche qui, comunque la scriva: %s", async (_, da, cifre) => {
    // Tutte della prima azienda: chi legge è anche cliente di commesse altrui, che la lettura per azienda non dà.
    const elenco = "array(select public.uid('commessa',4*n) from generate_series(1,60) n)";
    const corpo = await valore<string>("select prosrc from pg_proc where oid='private.office_order_economics_projection()'::regprocedure");
    const riscrivi = (testo: string, linguaggio = "sql", percorso = "") => db.exec(`create or replace function private.office_order_economics_projection() returns setof private.office_order_economics_base language ${linguaggio} stable security definer set search_path to '${percorso}' as $nuovo$${testo}$nuovo$`);
    const primaCifra = await esito(`select sum(consuntivo) from ${da(elenco)}`);
    const cambiato = corpo.replace("then b.consuntivo end", "then b.consuntivo+7 end");
    expect(cambiato).not.toBe(corpo);
    for (const [come, testo, linguaggio, percorso] of [["stessa forma", cambiato], ["punto e virgola e commento in coda", `${cambiato};\n -- fine`], ["con una CTE", `with tutte as (${cambiato}) select * from tutte`],
      ["due istruzioni", `select 1; ${cambiato}`], ["in plpgsql", `begin return query ${cambiato}; end`, "plpgsql"], ["con un altro percorso", cambiato.replace(/private\.office_visible_order/g, "office_visible_order"), "sql", "private"]] as [string, string, string?, string?][]) {
      await nellaProva(async () => {
        await riscrivi(testo, linguaggio, percorso);
        const intera = await esito(`select ${cifre} from private.office_order_economics_projection() c where c.id=any(${elenco})`);
        expect(intera, come).not.toMatch(/^[0-9A-Z]{5} /);
        expect(await esito(`select * from ${da(elenco)}`), come).toBe(intera);
        expect(await esito(`select sum(consuntivo) from ${da(elenco)}`), come).not.toBe(primaCifra);
      });
    }
  });

  it.each(SOLO_LE_CHIESTE)("se la formula intera smette di controllare da sola chi legge, si ferma invece di mostrare troppo: %s", async (_, da) => {
    await nellaProva(async () => {
      await db.exec("alter function private.office_order_economics_projection() security invoker");
      expect(await esito(`select * from ${da("array[public.uid('commessa',4)]")}`)).toMatch(/^42501 .*non controlla più da sola chi legge/);
    });
  });

  it.each(SOLO_LE_CHIESTE)("un errore a metà lettura resta un errore, nessuna commessa si conta due volte: %s", async (_, da) => {
    const elenco = "array(select public.uid('commessa',n) from generate_series(1,240) n)";
    const corpo = await valore<string>("select prosrc from pg_proc where oid='private.office_order_economics_projection()'::regprocedure");
    await nellaProva(async () => {
      // Un errore che capita una volta sola, alla trentesima commessa: chi ricominciasse da capo arriverebbe in fondo, con le prime già uscite.
      await db.exec(`create sequence public.passi; create function public.inciampa(uuid) returns boolean language plpgsql volatile as $$begin
        if nextval('public.passi')=30 then raise exception 'inciampo' using errcode='42501'; end if; return true; end$$;
        create or replace function private.office_order_economics_projection() returns setof private.office_order_economics_base language sql stable security definer set search_path to ''
          as $nuovo$select x.* from (${corpo}) x where public.inciampa(x.id)$nuovo$`);
      expect(await esito(`select * from ${da(elenco)}`)).toMatch(/^42501 .*inciampo/);
    });
  });

  it("i diritti su una commessa sono gli stessi, anche se non si vede o non esiste", async () => {
    const visti = new Set<string>();
    for (const permesso of PERMESSI) {
      await imposta(permesso);
      const lettura = (schema: string) => `select n, ${schema}.office_order_rights(case when n>0 then public.uid('commessa',n) end)::text d from generate_series(0,245) n`;
      const vecchio = await esito(lettura("prima"));
      expect(await esito(lettura("private")), JSON.stringify(permesso)).toBe(vecchio);
      visti.add(vecchio);
    }
    expect(visti.size).toBeGreaterThan(8);
  });

  it("il costo degli ordini d'acquisto di una commessa non cambia, con fatture divise e note di credito", async () => {
    for (const permesso of [{}, { azienda: "2" }, { super: "si" }]) {
      await imposta(permesso);
      const lettura = (schema: string, copia: string) => `select n, o.* from generate_series(0,45) n cross join lateral ${schema}.commercial_${copia}_rpc_7002(case when n>0 then public.uid('commessa',n) end) o`;
      for (const copia of ["raw", "rls"]) {
        const vecchio = await esito(lettura("prima", copia));
        expect(await esito(lettura("private", copia)), JSON.stringify(permesso)).toBe(vecchio);
        expect(new Set(vecchio.split("\n")).size).toBeGreaterThan(20);
      }
    }
    // Ognuna delle due somme corrette deve pesare sul risultato di prova.
    const tutte = "select n, o.* from generate_series(1,45) n cross join lateral private.commercial_raw_rpc_7002(public.uid('commessa',n)) o";
    await imposta({ super: "si" });
    const pieno = await esito(tutte);
    for (const togli of ["update public.company_costs set purchase_order_id=null", "update public.fatture_ricevute set tipo_documento='TD01'"]) await nellaProva(async () => {
      await db.exec(togli);
      expect(await esito(tutte), togli).not.toBe(pieno);
    });
  });
});

describe("le commesse di un'azienda intera: Costi aziendali e Marginalità cantieri", () => {
  /** Quello che le pagine chiedono alla funzione, e lo stesso filtro scritto sulle commesse. */
  const SCELTE = [
    ["", "true"],
    [",p_interne=>false", "order_type is distinct from 'interna'"],
    [",p_dal=>'2026-01-01'", "created_at>='2026-01-01'"],
    [",p_dal=>'2025-06-01',p_interne=>false", "created_at>='2025-06-01' and order_type is distinct from 'interna'"],
    [",p_ids=>array[public.uid('commessa',4),public.uid('commessa',5),public.uid('commessa',17),null]", "id in (public.uid('commessa',4),public.uid('commessa',5),public.uid('commessa',17))"],
    [",p_ids=>'{}'", "false"],
  ];
  const funzione = (azienda: number, argomenti: string) => `public.economia_commesse_azienda(public.uid('azienda',${azienda})${argomenti})`;
  /** Le commesse si scelgono qui da proprietario, come se le vedesse tutte: a nasconderle dev'essere la vista. */
  const vista = async (azienda: number, filtro: string) => {
    const ids = await valore<string>(`select coalesce(array_agg(id),'{}')::text from public.orders where company_id=public.uid('azienda',${azienda}) and deleted_at is null and ${filtro}`);
    return `public.v_ordine_marginalita v where v.id=any('${ids}')`;
  };
  /** Come le legge l'app: col ruolo di chi è collegato, o del servizio. */
  const daCollegato = async (ruolo: string, lettura: string) => {
    await db.exec(`set role ${ruolo}`);
    try { return await esito(lettura); } finally { await db.exec("reset role"); }
  };

  it("stesse commesse e stesse cifre della vista, per ogni permesso, azienda e filtro", async () => {
    await db.exec("grant select on public.v_ordine_marginalita to service_role");
    const visti = new Set<string>();
    for (const permesso of [...PERMESSI, { ruolo: "service_role", regole: "si" }]) {
      await imposta(permesso);
      const ruolo = permesso.ruolo ?? "authenticated";
      for (const azienda of [1, 2, 3, 9]) for (const [argomenti, filtro] of SCELTE) {
        const attese = await daCollegato(ruolo, `select * from ${await vista(azienda, filtro)}`);
        expect(attese).not.toMatch(/^[0-9A-Z]{5} /);
        expect(await daCollegato(ruolo, `select * from ${funzione(azienda, argomenti)}`), `${JSON.stringify(permesso)} ${azienda} ${argomenti}`).toBe(attese);
        visti.add(attese);
      }
    }
    // I permessi e i filtri devono cambiare davvero il risultato, altrimenti il confronto non dice niente.
    expect(visti.size).toBeGreaterThan(40);
  });

  it("chi non vede costi, importi o margini non li vede nemmeno qui", async () => {
    const somma = (campo: string) => valore<number>(`select coalesce(sum(${campo}),0)::float8 from ${funzione(1, "")}`);
    for (const campo of ["consuntivo", "preventivo_totale", "margine"]) expect(await somma(campo), campo).toBeGreaterThan(0);
    for (const [permesso, nascosti] of [["senza_costi", ["consuntivo", "costo_acquisti", "costo_manodopera", "margine"]], ["senza_importi", ["preventivo_totale", "margine"]], ["senza_margini", ["margine"]]] as [string, string[]][]) {
      await imposta({ [permesso]: "si" });
      for (const campo of nascosti) expect(await somma(campo), `${permesso} ${campo}`).toBe(0);
      expect(await valore<number>(`select count(*)::int from ${funzione(1, "")}`), permesso).toBeGreaterThan(20);
    }
  });

  it("si controllano e si contano le sole commesse chieste, non quelle di tutte le aziende", async () => {
    const vive = await valore<number>("select count(*)::int from public.orders where deleted_at is null");
    for (const [argomenti, filtro] of SCELTE.slice(0, 3)) {
      const chieste = await valore<number>(`select count(*)::int from ${funzione(1, argomenti)}`);
      expect(chieste).toBeGreaterThan(5);
      expect(chieste).toBeLessThan(vive / 3);
      expect(await chiamate("conta_controlli", `select * from ${await vista(1, filtro)}`), argomenti).toBeGreaterThanOrEqual(vive);
      expect(await chiamate("conta_commesse", `select * from ${funzione(1, argomenti)}`), argomenti).toBe(chieste);
      // Uno per commessa, più quello dentro i diritti.
      expect(await chiamate("conta_controlli", `select * from ${funzione(1, argomenti)}`), argomenti).toBeLessThanOrEqual(2 * chieste);
    }
  });

  it("il cestino resta fuori anche per chi dalla vista lo vedrebbe", async () => {
    await imposta({ super: "si" });
    await nellaProva(async () => {
      const testo = await valore<string>("select pg_get_viewdef('private.office_order_economics_base'::regclass)");
      const conCestino = testo.replace(/\s+where \(o\.deleted_at is null\)/i, "");
      expect(conCestino).not.toBe(testo);
      await db.exec(`create or replace view private.office_order_economics_base as ${conCestino}`);
      const nelCestino = (da: string) => valore<number>(`select count(*)::int from ${da} x join public.orders o on o.id=x.id where o.deleted_at is not null`);
      expect(await nelCestino("public.v_ordine_marginalita")).toBeGreaterThan(0);
      expect(await nelCestino(funzione(1, ""))).toBe(0);
    });
  });

  it("la legge chi è collegato e il servizio, non chi arriva da fuori", async () => {
    await db.exec("grant usage on schema public to anon");
    expect(await daCollegato("anon", `select * from ${funzione(1, "")}`)).toMatch(/^42501 permission denied/);
    for (const ruolo of ["authenticated", "service_role"]) expect(await daCollegato(ruolo, `select id from ${funzione(1, "")}`), ruolo).not.toMatch(/^[0-9A-Z]{5} /);
  });
});

describe("la migrazione non cancella il lavoro di altri", () => {
  it("si ferma se una funzione è cambiata nel frattempo", async () => {
    for (const [cambio, errore] of [
      ["create or replace function private.cg_debiti_fornitori_al(p_company uuid, p_rif date) returns numeric language sql stable security definer as $$ select 1::numeric $$", "Testo inatteso di private.cg_debiti_fornitori_al(uuid,date)"],
      ["create or replace function public.iva_competenza_il(p_data_fattura date, p_salvata date) returns date language sql immutable as $$ select p_salvata $$", "Testo inatteso di public.iva_competenza_il(date,date)"],
      ["create or replace function private.cg_tfr_mesi_cedolini(p_company uuid, p_anno integer, p_mese integer) returns integer language sql stable security definer as $$ select 0 $$", "private.cg_tfr_mesi_cedolini(uuid,integer,integer)"],
      ["drop function private.ce_incarichi_sal(uuid)", "Testo inatteso di private.ce_incarichi_sal(uuid)"],
    ]) await nellaProva(async () => {
      await db.exec(cambio);
      await expect(db.exec(migrazione), cambio).rejects.toThrow(errore);
    });
  });

  it("corregge solo il pezzo che riconosce: il resto del testo può essere stato ritoccato", async () => {
    await nellaProva(async () => {
      await db.exec(`do $$ declare f text; begin foreach f in array array['raw','rls'] loop
        execute replace(replace(pg_get_functiondef(format('prima.commercial_%s_rpc_7001(uuid,integer,text)',f)::regprocedure),'FUNCTION prima.','FUNCTION private.'),'''semaforo'',','''semaforo_nuovo'','); end loop; end $$`);
      await db.exec(migrazione);
      for (const f of ["raw", "rls"]) {
        const corpo = await valore<string>(`select prosrc from pg_proc where oid='private.commercial_${f}_rpc_7001(uuid,integer,text)'::regprocedure`);
        expect(corpo).toContain("'semaforo_nuovo',");
        expect(corpo).toContain("private.office_order_economics_by_ids(");
      }
    });
    // Se invece manca il pezzo da correggere, si ferma e lo dice.
    await nellaProva(async () => {
      await db.exec(`do $$ begin execute replace(replace(pg_get_functiondef('prima.commercial_rls_rpc_7001(uuid,integer,text)'::regprocedure),'FUNCTION prima.','FUNCTION private.'),'), base AS (','), basi AS ('); end $$`);
      await expect(db.exec(migrazione)).rejects.toThrow("private.commercial_rls_rpc_7001(uuid,integer,text)");
    });
  });

  it("il testo di riserva del controllo commerciale prende quello corretto, e gli altri non si toccano", async () => {
    const riserva = (firma: string) => valore<string>(`select original_definition from private.commercial_rpc_versions where signature='${firma}'`);
    for (const [firma, copia] of [["cg_get_marginalita_commesse(uuid,integer,text)", "private.commercial_raw_rpc_7001(uuid,integer,text)"], ["marginalita_costo_oda(uuid)", "private.commercial_raw_rpc_7002(uuid)"]]) {
      const testo = await riserva(firma);
      const corpo = await valore<string>(`select prosrc from pg_proc where oid='${copia}'::regprocedure`);
      expect(testo.startsWith("CREATE OR REPLACE FUNCTION public.")).toBe(true);
      expect(testo.endsWith(`AS $function$${corpo}$function$\n`)).toBe(true);
      // Ricostruire la funzione da lì deve funzionare davvero.
      await nellaProva(async () => {
        await db.exec(testo.replace("FUNCTION public.", "FUNCTION public.ricostruita_"));
      });
    }
    expect(await riserva("altra(uuid)")).toBe("non si tocca");
  });

  it("la funzione di appoggio non si chiama da fuori, e i permessi delle altre restano quelli", async () => {
    const puo = (ruolo: string, f: string) => valore<boolean>(`select has_function_privilege('${ruolo}','${f}','execute')`);
    expect(await puo("anon", "private.office_order_economics_by_ids(uuid[])")).toBe(false);
    expect(await puo("authenticated", "private.office_order_economics_by_ids(uuid[])")).toBe(true);
    expect(await puo("authenticated", "private.commercial_raw_rpc_7001(uuid,integer,text)")).toBe(false);
    expect(await valore<string>("select string_agg(distinct p.prosecdef::text,',') from pg_proc p where p.oid in ('private.cg_debiti_fornitori_al(uuid,date)'::regprocedure,'private.office_order_rights(uuid)'::regprocedure,'private.commercial_raw_rpc_7001(uuid,integer,text)'::regprocedure)")).toBe("true");
    expect(await valore<boolean>("select prosecdef from pg_proc where oid='private.commercial_rls_rpc_7001(uuid,integer,text)'::regprocedure")).toBe(false);
  });
});

describe("nessuna migrazione successiva riporta la lentezza", () => {
  const DOPO = readdirSync(CARTELLA).filter((f) => /^\d{14}_.+\.sql$/.test(f) && f >= MIGRAZIONE).sort().map((f) => [f, readFileSync(`${CARTELLA}/${f}`, "utf8")] as const);
  /** Ogni `CREATE OR REPLACE` della funzione, da questa migrazione in poi: intestazione e corpo. */
  const definizioni = (nome: string) => DOPO.flatMap(([file, testo]) => [...testo.matchAll(new RegExp(`create\\s+or\\s+replace\\s+function\\s+(?:public|private)\\.${nome}\\s*\\([\\s\\S]*?\\bas\\s+(\\$\\w*\\$)[\\s\\S]*?\\1`, "gi"))].map((m) => [file, m[0]] as const));

  it("i debiti restano un giro solo per tabella e i diritti restano in plpgsql", () => {
    for (const [file, testo] of definizioni("cg_debiti_fornitori_al")) {
      expect(testo, file).toMatch(/with\s+legati\s+as/i);
      expect(testo, file).not.toMatch(/costo_stornato_da_note\(c\.id\)/i);
    }
    for (const [file, testo] of definizioni("office_order_rights")) expect(testo, file).toMatch(/language\s+plpgsql/i);
    expect(definizioni("cg_debiti_fornitori_al").length).toBeGreaterThan(0);
    expect(definizioni("office_order_rights").length).toBeGreaterThan(0);
  });

  it("le regole di una riga restano senza un'impostazione loro, i cedolini si leggono dalla tabella", () => {
    for (const nome of [...PUBBLICHE, "ce_incarichi_sal", "commercial_storage_source_table"]) {
      for (const [file, testo] of definizioni(nome)) expect(testo.slice(0, testo.search(/\bas\s+\$/i)), `${file} ${nome}`).not.toMatch(/\bset\s+search_path/i);
      const rimessa = DOPO.filter(([, testo]) => new RegExp(`alter\\s+function\\s+(?:public|private)\\.${nome}[^;]*\\bset\\s+search_path`, "i").test(testo));
      expect(rimessa.map(([file]) => file), nome).toEqual([]);
    }
    for (const nome of ["cg_personale_da_cedolini", "cg_tfr_mesi_cedolini", "cg_tfr_rivalutazione_anni", "cg_tfr_movimenti_al"]) {
      for (const [file, testo] of definizioni(nome)) expect(testo, `${file} ${nome}`).not.toMatch(/public\.cedolini\b/i);
    }
  });

  it("la marginalità sceglie prima le commesse", () => {
    expect(definizioni("economia_commesse_azienda").length).toBeGreaterThan(0);
    for (const [file, testo] of definizioni("economia_commesse_azienda")) expect(testo, file).toMatch(/\bc\.id\s*=\s*any\(\$1\)/i);
    // Scritta in plpgsql la formula funzionerebbe lo stesso, ma il filtro resterebbe fuori: si tornerebbe a passare da tutte.
    for (const [file, testo] of definizioni("office_order_economics_projection")) expect(testo, file).toMatch(/\blanguage\s+sql\b/i);
    for (const [file, testo] of definizioni("(?:cg_get_marginalita_commesse|commercial_(?:raw|rls)_rpc_\\d+)")) {
      if (/n_pregresso/.test(testo)) expect(testo, file).toContain("office_order_economics_by_ids(");
    }
  });
});
