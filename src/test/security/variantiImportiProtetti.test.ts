/**
 * Gli importi delle varianti arrivano solo a chi ha «Venduto e importi» (24/12/2026).
 *
 * Le due migrazioni vere, su un database in memoria: la prima crea la vista e ci sposta chi legge da utente, la seconda
 * toglie la lettura diretta. Si guarda persona per persona che cosa arriva prima e dopo. Chi vede la commessa continua a
 * vedere tutte le varianti; importo, prezzi scritti nel testo e link di firma arrivano solo col permesso, e bozze e
 * documenti non li dà più il database. Le note interne arrivano a chi lavora nell'azienda e non al cliente. Se la
 * protezione sparisce (una colonna riaperta, un lettore tornato sulla tabella, la regola del testo cambiata da una parte
 * sola) qui diventa rosso. Quali varianti riceve il cliente lo prova `variantiPortaleCliente.test.ts`.
 */
import type { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testoSenzaImporti, varianteSenzaImporti } from "@/lib/orders/variationImporti";
import { AZIENDA, BOZZA, DESCRIZIONE, FIRMATA, GENERALE, LETTORI, PRIMA_PARTE, SECONDA_PARTE, SENZA_CIFRE, UNITA, id, interni, nomi, nuovo, persone, versione, type Esito } from "./variantiDbProva";
import * as prova from "./variantiDbProva";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let db: PGlite;
// Se non si dice quale, è il database con le due migrazioni applicate.
const chiede = (ruolo: string, chi: string, sql: string, su = db) => prova.chiede(ruolo, chi, sql, su);
const come = (nome: string, sql: string, su = db, regole = "no") => prova.come(nome, sql, su, regole);
const servizio = (sql: string, su = db) => prova.servizio(sql, su);
const colonneDi = (tabella: string, su = db) => prova.colonneDi(tabella, su);
const applica = (testo: string, su = db) => prova.applica(testo, su);
const strutture = (su = db) => prova.strutture(su);

const TABELLA = "select * from public.ordini_variazione order by numero_odv";
const VISTA = "select * from public.ordini_variazione_visibili order by numero_odv";
const CHIUSE: Record<string, string[]> = {
  ordini_variazione: ["impatto_economico", "descrizione", "firma_token", "note_interne"],
  order_variation_workspaces: ["content", "context"],
  order_variation_documents: ["public_terms", "context"],
};

/** Le letture passate dalle funzioni, con e senza le regole commerciali: con le regole girano coi permessi di chi chiama. */
const CHIAMATE = [
  ...LETTORI.map(f => `select public.${f.nome}(${f.tipi.includes("boolean") ? `'${UNITA}', '${AZIENDA}', false, false` : `'${UNITA}'`}) as v`),
  `select public.generale_varianti_elenco('${GENERALE}') as v`,
];
const TOTALE = `select public.commessa_varianti_approvate('${UNITA}') as v`;
async function dalleFunzioni(su = db) {
  const esiti: Record<string, Esito> = {};
  for (const nome of nomi) for (const regole of ["no", "si"]) for (const sql of [...CHIAMATE, TOTALE]) esiti[`${nome} · regole ${regole} · ${sql}`] = await come(nome, sql, su, regole);
  return esiti;
}

let prima: Record<string, Esito>, funzioniPrima: Record<string, Esito>, funzioniDopoLaPrima: Record<string, Esito>, tabellaDopoLaPrima: Record<string, Esito>;
let dopoTutto: string[];
const tuttiLeggono = async (sql: string, su = db) => Object.fromEntries(await (async () => {
  const esiti: [string, Esito][] = [];
  for (const nome of nomi) esiti.push([nome, await come(nome, sql, su)]);
  return esiti;
})());

beforeAll(async () => {
  db = await nuovo();
  prima = await tuttiLeggono(TABELLA);
  funzioniPrima = await dalleFunzioni();
  await applica(PRIMA_PARTE);
  tabellaDopoLaPrima = await tuttiLeggono(TABELLA);
  funzioniDopoLaPrima = await dalleFunzioni();
  await applica(SECONDA_PARTE);
  dopoTutto = await strutture();
});
afterAll(() => db?.close());

describe("il registro delle varianti", () => {
  it("prima l'Operativo riceveva importo, prezzi nel testo e link di firma", () => {
    expect(prima.Operativo).toMatchObject([{ impatto_economico: "2150.5", descrizione: DESCRIZIONE, firma_token: "link-uno" }, { impatto_economico: "-300" }]);
    expect(prima["persona di un'altra azienda"]).toEqual([]);
  });

  it.each(nomi)("%s: stesse righe di prima, con gli importi solo se può vederli", async nome => {
    const righe = prima[nome] as Record<string, unknown>[];
    const attese = persone[nome].cliente ? righe.map(riga => ({ ...riga, note_interne: null as null }))
      : persone[nome].importi ? righe
      : righe.map(riga => ({ ...riga, impatto_economico: null as null, firma_token: null as null, descrizione: riga.id === FIRMATA ? SENZA_CIFRE : riga.descrizione }));
    expect(await come(nome, VISTA)).toEqual(attese);
    // L'app filtra le risposte della funzione con la stessa regola: devono dire la stessa cosa.
    if (!persone[nome].importi) expect(righe.map(riga => varianteSenzaImporti(riga))).toEqual(attese);
  });

  it("neanche cercando per importo si scopre qualcosa", async () => {
    const cerca = "select id from public.ordini_variazione_visibili where impatto_economico > 0 or firma_token is not null or descrizione like '%85,00%'";
    expect(await come("Operativo", cerca)).toEqual([]);
    expect(await come("Commerciale", cerca)).toEqual([{ id: FIRMATA }]);
  });

  it("chi non è collegato non legge niente e il servizio legge tutto", async () => {
    expect(await chiede("anon", "", VISTA)).toMatch(/^42501 /);
    expect(await servizio(VISTA)).toEqual(prima.Pieno);
    expect(await servizio(TABELLA)).toEqual(prima.Pieno);
  });
});

describe("le tabelle", () => {
  it.each(Object.keys(CHIUSE))("%s: le colonne chiuse non si leggono, col permesso o senza; le altre sì", async tabella => {
    const colonne = await colonneDi(tabella), aperte = colonne.filter(c => !CHIUSE[tabella].includes(c));
    expect(colonne).toEqual(expect.arrayContaining(CHIUSE[tabella]));
    for (const nome of nomi) {
      for (const chiuse of ["*", ...CHIUSE[tabella]]) expect(await come(nome, `select ${chiuse} from public.${tabella}`), `${nome}: ${chiuse}`).toMatch(/^42501 permission denied/);
      expect(typeof await come(nome, `select ${aperte.join(", ")} from public.${tabella}`), nome).toBe("object");
    }
    expect(await servizio(`select * from public.${tabella}`)).not.toEqual([]);
    expect(await chiede("anon", "", `select ${aperte[0]} from public.${tabella}`)).toMatch(/^42501 /);
  });

  it("le colonne della prova sono quelle vere", async () => {
    const tipi = readFileSync("src/integrations/supabase/types.ts", "utf8");
    for (const tabella of Object.keys(CHIUSE)) {
      const riga = tipi.match(new RegExp(`\\n      ${tabella}: \\{\\n        Row: \\{([\\s\\S]*?)\\n        \\}`))?.[1] ?? "";
      const vere = [...riga.matchAll(/^\s+(\w+)\??:/gm)].map(m => m[1]);
      expect(vere.length, tabella).toBeGreaterThan(5);
      expect(await colonneDi(tabella), tabella).toEqual(expect.arrayContaining(vere));
    }
  });

  it.each(interni)("%s scrive come prima: la riga nuova e quella cambiata tornano con le colonne aperte", async nome => {
    const nuova = `insert into public.ordini_variazione(id, company_id, order_id, numero_odv, titolo, descrizione, impatto_economico) values ('${id(50)}', '${AZIENDA}', '${UNITA}', 3, 'Nuova', 'Extra', 10)`;
    const cambia = `update public.ordini_variazione set titolo = 'Altro' where id = '${BOZZA}'`;
    expect(await come(nome, `${nuova} returning id, titolo`)).toEqual([{ id: id(50), titolo: "Nuova" }]);
    expect(await come(nome, `${cambia} returning id, status`)).toEqual([{ id: BOZZA, status: "bozza" }]);
    for (const sql of [nuova, cambia]) expect(await come(nome, `${sql} returning *`)).toMatch(/^42501 /);
  });
});

describe("le funzioni che leggono le varianti", () => {
  const soloChi = (vede: boolean, esiti: Record<string, Esito>) => Object.fromEntries(Object.entries(esiti).filter(([chiave]) => persone[chiave.split(" · ")[0]].importi === vede));
  const di = (nome: string, regole: string, funzione: string) => dopo[Object.keys(dopo).find(c => c.startsWith(`${nome} · regole ${regole} ·`) && c.includes(`public.${funzione}(`))!] as { v: unknown }[];
  let dopo: Record<string, Esito>;
  beforeAll(async () => { dopo = await dalleFunzioni(); });

  it("chi vede gli importi riceve le stesse risposte di prima, dopo la prima parte e dopo la seconda; il cliente, senza le note interne", () => {
    const attese = Object.fromEntries(Object.entries(soloChi(true, funzioniPrima)).map(([chiave, esito]) => [chiave, chiave.startsWith("cliente")
      ? JSON.parse(JSON.stringify(esito, (campo, valore) => campo === "note_interne" ? null : valore)) as Esito : esito]));
    expect(attese).not.toEqual(soloChi(true, funzioniPrima));
    expect(soloChi(true, funzioniDopoLaPrima)).toEqual(attese);
    expect(soloChi(true, dopo)).toEqual(attese);
    // Prima i numeri c'erano davvero: senza, il confronto non dimostrerebbe niente.
    for (const f of LETTORI) expect(JSON.stringify(di("Commerciale", "si", f.nome)), f.nome).toContain("2150.5");
  });

  it("chi non li vede riceve le varianti senza importo, e nessuna funzione si ferma", () => {
    for (const nome of ["Operativo", "solo Costi"]) {
      const elenco = di(nome, "si", "generale_varianti_elenco")[0].v as { varianti: Record<string, unknown>[] };
      expect(elenco.varianti.map(v => [v.numero, v.titolo, v.importo, v.costo_previsto])).toEqual([[1, "Impianto e massetto", null, nome === "solo Costi" ? "900" : null], [2, "Bagno", null, null]]);
      const scheda = di(nome, "no", "scheda_commessa")[0].v as Record<string, unknown>[];
      expect(scheda.map(v => [v.numero_odv, v.titolo, v.status, v.impatto_giorni, v.impatto_economico, v.firma_token])).toEqual([[1, "Impianto e massetto", "approvato", 3, null, null], [2, "Bagno", "bozza", null, null, null]]);
      for (const f of LETTORI) expect(JSON.stringify(di(nome, "si", f.nome)), f.nome).not.toMatch(/2150|85,00/);
      expect(di(nome, "no", "commessa_varianti_approvate")).toEqual([{ v: "0" }]);
    }
    for (const [chiave, esito] of Object.entries(dopo)) if (!chiave.startsWith("persona di un'altra") && !chiave.startsWith("cliente")) expect(typeof esito, `${chiave}: ${esito}`).toBe("object");
  });

  it("i conti interni e la copia ufficiale continuano ad avere il numero vero", async () => {
    expect(await chiede("interno", "", TOTALE)).toEqual([{ v: "2150.5" }]);
    for (const f of LETTORI.filter(l => l.numero)) expect(await chiede("interno", "", `select private.commercial_raw_rpc_${f.numero}('${UNITA}') as v`), f.nome).toEqual([{ v: 2150.5 }]);
  });

  it("senza spostarle sulla vista si fermerebbero per tutti, amministratori compresi", async () => {
    const su = await nuovo();
    try {
      await applica(PRIMA_PARTE.replace(/do \$lettori\$[\s\S]*?\$lettori\$;/, ""), su);
      await applica(SECONDA_PARTE, su);
      for (const f of LETTORI) expect(await come("Pieno", CHIAMATE.find(sql => sql.includes(f.nome))!, su, "si"), f.nome).toMatch(/^42501 permission denied for table ordini_variazione/);
    } finally { await su.close(); }
  });

  it("il registro della commessa dice che il campo è cambiato, il valore solo a chi può vederlo", async () => {
    const registro = async (diritti: object) => (await db.query<{ v: unknown }>("select private.office_log_values('ordini_variazione', $1, $2) as v",
      [{ titolo: "Bagno", impatto_economico: 300, descrizione: DESCRIZIONE }, diritti])).rows[0].v;
    expect(await registro({ amounts: false })).toEqual({ titolo: "Bagno" });
    expect(await registro({ amounts: true })).toEqual({ titolo: "Bagno", impatto_economico: 300, descrizione: DESCRIZIONE });
  });
});

describe("le due migrazioni", () => {
  it("la prima viene prima", () => { expect(versione("importi_varianti_protetti") < versione("importi_varianti_colonne")).toBe(true); });

  it("la prima da sola non toglie niente a nessuno", () => { expect(tabellaDopoLaPrima).toEqual(prima); });

  it("si possono rilanciare: non cambia altro", async () => {
    await applica(PRIMA_PARTE); await applica(SECONDA_PARTE);
    expect(await strutture()).toEqual(dopoTutto);
  });

  it("la seconda senza la prima si ferma, e una funzione diversa da quella attesa ferma la prima", async () => {
    const su = await nuovo();
    try {
      const comera = await strutture(su);
      await expect(applica(SECONDA_PARTE, su)).rejects.toThrow(/applicare prima importi_varianti_protetti/);
      await su.exec("create or replace function public.commessa_iva(uuid) returns jsonb language sql stable as $$ select '1'::jsonb $$");
      const conAltra = await strutture(su);
      await expect(applica(PRIMA_PARTE, su)).rejects.toThrow(/Versione inattesa di commessa_iva/);
      expect(await strutture(su)).toEqual(conAltra);
      expect(comera).not.toEqual(conAltra);
    } finally { await su.close(); }
  });

  it("una colonna nuova arriva al browser rilanciandole tutte e due", async () => {
    const su = await nuovo();
    try {
      await applica(PRIMA_PARTE, su); await applica(SECONDA_PARTE, su);
      await su.exec("alter table public.ordini_variazione add column luogo text");
      expect(await come("Pieno", "select luogo from public.ordini_variazione", su)).toMatch(/^42501 /);
      await applica(PRIMA_PARTE, su); await applica(SECONDA_PARTE, su);
      for (const da of ["ordini_variazione", "ordini_variazione_visibili"]) expect(await come("Operativo", `select luogo from public.${da}`, su), da).toEqual([{ luogo: null }, { luogo: null }]);
      expect(await come("Operativo", VISTA, su)).toMatchObject([{ impatto_economico: null }, { impatto_economico: null }]);
    } finally { await su.close(); }
  });

  it("si torna indietro col comando scritto in testa alla seconda", async () => {
    const su = await nuovo();
    try {
      await applica(PRIMA_PARTE, su); await applica(SECONDA_PARTE, su);
      expect(await come("Pieno", TABELLA, su)).toMatch(/^42501 /);
      const comando = SECONDA_PARTE.match(/^--\s+(grant select on .* to authenticated;)$/m)?.[1] ?? "";
      await su.exec(comando);
      expect(await tuttiLeggono(TABELLA, su)).toEqual(prima);
      for (const tabella of Object.keys(CHIUSE)) expect(await come("Pieno", `select ${CHIUSE[tabella].join(", ")} from public.${tabella}`, su), tabella).toBeInstanceOf(Array);
    } finally { await su.close(); }
  });

  it("la vista legge coi permessi di chi la usa", async () => {
    const { rows } = await db.query("select reloptions::text as o from pg_class where oid = 'public.ordini_variazione_visibili'::regclass");
    expect(rows).toEqual([{ o: "{security_invoker=true}" }]);
  });
});

describe("la regola del testo", () => {
  const TESTI = [
    DESCRIZIONE, "Aggiunta di due punti luce a 85 euro l'uno e una presa a 40 euro. Tolto il controsoffitto da 600 euro.", "Prezzo € 1.250,00 + IVA", "€1250", "EUR 600.",
    "Euro 85, poi altri", "euro: 1200,50", "€/mq 45,00", "45 €/mq per 12 mq", "45,50€/mq", "12mila euro", "12 mila euro", "10k€", "1,5 milioni di euro", "1.000,- €", "1.000.-- €",
    "1'250,00 €", "1 250,00 €", "1\u202f250,00\u00a0€", "1250.50 €", "1,250.00 €", "85 € 40 € 30 €", "Euro 85,00 €", "sconto −600,00 €", "Classe Euroclasse A1 e pannelli 120 mm",
    "UNI EN 1090, 28 mq, 3 pz, 50%", "euroclasse 100", "neuro 85", "85 euroclasse", "5 giorni calendario", "", "€", "euro", "Posa a 100", "100€200", "€ 1.000/€ 2.000", "da 100 a 200 €",
    "100-200 €", "tra € 100 e 200", "a 85 Euro.", "5 €, 6 €; 7 €", "Costo 3 €/h x 4 h", "€ 3 150", "n. 2 100 € cad", "città€ 5", "è 5€è", "85eur", "eur85", "IVA 22%: € 220,00", "€ -30,00", "£ 5",
  ];
  it("è la stessa nel database e nell'app", async () => {
    const { rows } = await db.query<{ t: string; v: string }>("select t, private.testo_senza_importi(t) as v from unnest($1::text[]) t", [TESTI]);
    expect(rows).toHaveLength(TESTI.length);
    for (const { t, v } of rows) expect(testoSenzaImporti(t), t).toBe(v);
    expect((await db.query("select private.testo_senza_importi(null) as v")).rows).toEqual([{ v: null }]);
  });
  it("toglie i prezzi e lascia le misure", () => {
    expect(testoSenzaImporti("28 mq x 42,00 EUR = 1.176,00 EUR")).toBe("28 mq x — = —");
    expect(testoSenzaImporti("UNI EN 1090, 28 mq, 3 pz, 50%, 5 giorni")).toBe("UNI EN 1090, 28 mq, 3 pz, 50%, 5 giorni");
  });
});

describe("le migrazioni che verranno", () => {
  const VERSIONE = versione("importi_varianti_colonne");
  const dopoDiQueste = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql") && f.slice(0, 14) > VERSIONE);
  const codice = (testo: string) => testo.replace(/--.*$/gm, "");
  /** Che cosa riapre un testo: la lettura intera di una delle tre tabelle, la vista senza i filtri, un lettore da utente sulla tabella. */
  function riapre(testo: string): string[] {
    const sql = codice(testo), tabelle = Object.keys(CHIUSE).join("|"), trovati: string[] = [];
    for (const m of sql.matchAll(/grant\s+([\s\S]*?)\s+on\s+(?:table\s+)?([\s\S]*?)\s+to\s+([^;]*);/gi)) {
      if (!new RegExp(`\\b(?:${tabelle})\\b(?!_)`, "i").test(m[2]) || !/\b(authenticated|anon|public)\b/i.test(m[3])) continue;
      const senzaElenchi = m[1].replace(/\([^)]*\)/g, "()");
      if (/\ball\b/i.test(senzaElenchi) || /\bselect\b(?!\s*\()/i.test(senzaElenchi)) trovati.push(m[0]);
      else if (/\bselect\s*\(/i.test(senzaElenchi) && Object.entries(CHIUSE).some(([t, c]) => new RegExp(`\\b${t}\\b(?!_)`, "i").test(m[2]) && new RegExp(`\\b(${c.join("|")})\\b`, "i").test(m[1]))) trovati.push(m[0]);
    }
    if (/create\s+(?:or\s+replace\s+)?view\s+(?:public\.)?ordini_variazione_visibili\b/i.test(sql)
      && !["variante_importo", "variante_descrizione", "variante_token_firma", "variante_note_interne", "security_invoker"].every(f => sql.includes(f))) trovati.push("vista senza i filtri");
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(([\s\S]*?)\bas\s+(\$\w*\$)([\s\S]*?)\3/gi))
      // Chi, come `commessa_varianti_approvate`, distingue da sé chi chiama e all'utente legge la vista, va bene.
      if (!/security\s+definer/i.test(m[2]) && !/current_user[\s\S]*ordini_variazione_visibili/i.test(m[4])
        && /\bordini_variazione\b(?!_)/i.test(m[4]) && /impatto_economico|descrizione|firma_token|note_interne|to_jsonb|\*/i.test(m[4])) trovati.push(m[1]);
    return trovati;
  }

  it("nessuna riapre gli importi", () => {
    for (const file of dopoDiQueste) expect(riapre(readFileSync(`supabase/migrations/${file}`, "utf8")), file).toEqual([]);
  });
  it("il controllo riconosce chi li riaprirebbe, e non chi lavora bene", () => {
    for (const male of ["grant select on public.ordini_variazione to authenticated;", "grant all on table public.order_variation_workspaces to authenticated, service_role;",
      "grant select (id, impatto_economico) on public.ordini_variazione to authenticated;", "grant select (note_interne) on public.ordini_variazione to authenticated;", "grant select, insert on public.orders, public.order_variation_documents to authenticated;",
      "create or replace view public.ordini_variazione_visibili with (security_invoker = true) as select * from public.ordini_variazione;",
      "create or replace function public.totale(uuid) returns numeric language sql stable as $$ select sum(impatto_economico) from public.ordini_variazione $$;"])
      expect(riapre(male), male).not.toEqual([]);
    for (const bene of [PRIMA_PARTE, SECONDA_PARTE,
      "grant select (id, titolo) on public.ordini_variazione to authenticated;", "grant select on public.ordini_variazione_visibili to authenticated;",
      "grant insert, update on public.ordini_variazione to authenticated;", "grant select on public.ordini_variazione to service_role;",
      "create or replace function public.quante(uuid) returns bigint language sql stable security definer as $$ select sum(impatto_economico) from public.ordini_variazione $$;"])
      expect(riapre(bene), bene.slice(0, 80)).toEqual([]);
  });
});
