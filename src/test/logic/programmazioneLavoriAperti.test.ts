/**
 * La pagina e il server chiamano «aperta» la stessa commessa (PRG-06, 24/12/2026).
 *
 * La pagina proponeva le commesse passate a «Completata» perché guardava il vecchio campo `status`; il server, quando
 * si copiavano su un altro giorno, le rifiutava. Qui la regola della pagina si confronta con la funzione SQL vera,
 * presa dall'ultima migrazione che la definisce: se il server cambia regola, questa prova diventa rossa.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { postgrestFinto as finto } from "@/test/helpers/postgrestFinto";
import { statiCheChiudono } from "@/lib/controlloGestione/strutturaCommessa";
import { commessaFinita, fasiCheChiudono, filtroCommesseAperte, STATI_TICKET_FUORI, testoCantieriFuori, testoConclusi } from "@/lib/programmazione/lavoriAperti";
import { lunghezzaSalvata, MAX_NOTA, MAX_TITOLO } from "@/lib/programmazione/limitiTesto";
import { controlliPubblicazione } from "@/lib/programmazione/controlliPubblicazione";
import { cantiereInCorso, giornoDellaCommessa, proponiGiornata, testoGiornoCantiere, type CommessaGiorno, type Intervento, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";
import { salvaGiornate } from "@/lib/programmazione/salvataggi";
import { TICKET_STATI } from "@/types/tickets";

const CARTELLA = "supabase/migrations";
const uuid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const AZIENDA = uuid(10), ALTRA = uuid(11);
const [DA_INIZIARE, IN_CORSO, COMPLETATA, ASSISTENZA, GARANZIA, SENZA_POSTO, DI_ALTRI] = [1, 2, 3, 4, 5, 6, 7].map(uuid);
const FASI = [
  { id: DA_INIZIARE, company_id: AZIENDA, position: 1, is_support_phase: false },
  { id: IN_CORSO, company_id: AZIENDA, position: 2, is_support_phase: false },
  { id: COMPLETATA, company_id: AZIENDA, position: 3, is_support_phase: null },
  { id: ASSISTENZA, company_id: AZIENDA, position: 4, is_support_phase: true },
  { id: GARANZIA, company_id: AZIENDA, position: 0, is_support_phase: true },
  { id: SENZA_POSTO, company_id: AZIENDA, position: null, is_support_phase: false },
  { id: DI_ALTRI, company_id: ALTRA, position: 9, is_support_phase: false },
];
/** Le fasi come le riceve la pagina: della sua azienda, dall'ultima alla prima. */
const lette = [...FASI].filter((f) => f.company_id === AZIENDA).sort((a, b) => (b.position ?? -1) - (a.position ?? -1) || (a.id < b.id ? 1 : -1));

/** L'ultima `create or replace function <nome>` fra le migrazioni, dalla firma alla fine del corpo. */
function ultimaDefinizione(nome: string): string {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${nome.replace(".", "\\.")}\\s*\\(`, "i");
  for (const file of readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort().reverse()) {
    const sql = readFileSync(`${CARTELLA}/${file}`, "utf8");
    const trovata = inizio.exec(sql);
    if (!trovata) continue;
    const coda = sql.slice(trovata.index);
    const apre = /\bas\s+(\$\w*\$)/i.exec(coda)!;
    const chiude = coda.indexOf(apre[1], apre.index + apre[0].length);
    return `${coda.slice(0, chiude)}${apre[1]};`;
  }
  throw new Error(`Nessuna migrazione definisce ${nome}`);
}

/** Gli stati che la verifica delle copie rifiuta comunque, anche se la fase è aperta. */
const rifiutati = [...ultimaDefinizione("public.programmazione_verifica_giorni").matchAll(/lower\(coalesce\(v_o\.status,''\)\)\s+in\s*\(([^)]+)\)/g)]
  .flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));

const STATI = [null, "", "confermato", "in_corso", "in_progress", "Completato", "canceled", ...rifiutati];
// Una fase che non esiste non può esserci: lo impedisce la chiave esterna su `order_statuses`.
const CASI = STATI.flatMap((status) => [null, ...FASI.map((f) => f.id)].flatMap((current_status_id) =>
  [null, "not_started", "delivered", "completed"].map((fulfillment_status) => ({ status, current_status_id, fulfillment_status }))))
  .map((c, n) => ({ id: uuid(1000 + n), ...c }));
const aperteSulServer = new Map<string, boolean>();
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec("create table public.order_statuses(id uuid primary key, company_id uuid, position int, is_support_phase boolean);");
  for (const f of FASI) await db.query("insert into public.order_statuses values($1,$2,$3,$4)", [f.id, f.company_id, f.position, f.is_support_phase]);
  await db.exec(ultimaDefinizione("public.commessa_aperta"));
  const esiti = await db.query<{ id: string; aperta: boolean }>(
    `select x.id, public.commessa_aperta($1, x.current_status_id, x.status, x.fulfillment_status) aperta
       from jsonb_to_recordset($2::jsonb) as x(id uuid, status text, current_status_id uuid, fulfillment_status text)`, [AZIENDA, JSON.stringify(CASI)]);
  for (const r of esiti.rows) aperteSulServer.set(r.id, r.aperta);
}, 60_000);
afterAll(async () => { await db?.close(); });
beforeEach(() => finto.azzera());

describe("commessa aperta: la pagina e il server", () => {
  const fasi = [...statiCheChiudono(lette)];
  const aperta = (c: (typeof CASI)[number]) => aperteSulServer.get(c.id)!;
  const rifiutata = (c: (typeof CASI)[number]) => !aperta(c) || rifiutati.includes((c.status ?? "").toLowerCase());

  it("la prova legge davvero le due regole del server", () => {
    expect(rifiutati).toEqual(expect.arrayContaining(["completato", "annullato", "bozza", "sospeso"]));
    expect(aperteSulServer.size).toBe(CASI.length);
    expect(new Set(aperteSulServer.values())).toEqual(new Set([true, false]));
  });

  it("quello che la pagina propone per il server è aperto", () => {
    expect(CASI.filter((c) => !commessaFinita(c, fasi) && !aperta(c))).toEqual([]);
  });

  it("quello che la pagina nasconde il server lo rifiuta; solo «canceled» lo accetterebbe, se la fase è aperta", () => {
    const stati = new Set(CASI.filter((c) => commessaFinita(c, fasi) && !rifiutata(c)).map((c) => c.status));
    expect([...stati]).toEqual(["canceled"]);
  });

  it("restano proposte, benché il server ne rifiuti la copia, solo le bozze e le sospese: non sono lavori finiti", () => {
    const stati = new Set(CASI.filter((c) => !commessaFinita(c, fasi) && rifiutata(c)).map((c) => c.status));
    expect([...stati].sort()).toEqual(["bozza", "sospesa", "sospeso", "suspended"]);
  });

  it("il filtro mandato al server sceglie le stesse commesse della regola", async () => {
    // Le maiuscole le vede solo la regola, che per questo si riapplica alle righe lette.
    const righe = CASI.filter((c) => c.status !== "Completato");
    finto.tabelle.orders = righe;
    const { data, error } = await finto.client.from("orders").select("id").or(filtroCommesseAperte(fasi));
    expect(error).toBeNull();
    expect(data!.map((r) => r.id)).toEqual(righe.filter((c) => !commessaFinita(c, fasi)).map((c) => c.id));
  });

  it("senza fasi (azienda che non le usa, o chi non le può leggere) il filtro resta valido e decide il resto", async () => {
    const righe = CASI.filter((c) => c.status !== "Completato");
    finto.tabelle.orders = righe;
    const { data, error } = await finto.client.from("orders").select("id").or(filtroCommesseAperte([]));
    expect(error).toBeNull();
    expect(data!.map((r) => r.id)).toEqual(righe.filter((c) => !commessaFinita(c, [])).map((c) => c.id));
  });
});

describe("quali fasi chiudono", () => {
  it("l'ultima operativa e il dopo-vendita, come sul server", () => {
    expect(fasiCheChiudono(lette).sort()).toEqual([...statiCheChiudono(lette)].sort());
    expect(fasiCheChiudono(lette)).toContain(COMPLETATA);
  });

  it("un'azienda con una sola fase operativa: per il server è sempre chiusa, qui no, o non si proporrebbe più niente", async () => {
    const sole = FASI.filter((f) => f.company_id === ALTRA);
    expect(sole).toHaveLength(1);
    const { rows } = await db.query<{ aperta: boolean }>("select public.commessa_aperta($1, $2, 'confermato', 'not_started') aperta", [ALTRA, DI_ALTRI]);
    expect(rows[0].aperta).toBe(false);
    expect(fasiCheChiudono(sole)).toEqual([]);
    const conAssistenza = [...sole, { id: GARANZIA, position: 1, is_support_phase: true }];
    expect(fasiCheChiudono(conAssistenza)).toEqual([GARANZIA]);
    // Chiusa davvero lo diventa con il vecchio stato, come prima.
    expect(commessaFinita({ status: "completato", current_status_id: DI_ALTRI }, [])).toBe(true);
  });
});

describe("assistenze da proporre", () => {
  it("restano fuori solo quelle dove non c'è più da andare", async () => {
    finto.tabelle.tickets = TICKET_STATI.map((s) => ({ id: s.value, status: s.value }));
    const { data, error } = await finto.client.from("tickets").select("id").not("status", "in", STATI_TICKET_FUORI);
    expect(error).toBeNull();
    const fuori = TICKET_STATI.map((s) => s.value).filter((v) => !data!.some((r) => r.id === v));
    expect(fuori.sort()).toEqual(["annullato", "chiuso", "da_fatturare", "preventivo_rifiutato", "risolto"]);
  });
});

describe("la proposta della giornata", () => {
  const commessa = (id: string, chiusa: boolean): CommessaGiorno => ({ id, codice: id, cliente: id, descrizione: null, indirizzo: null, inizio: null, chiusa });
  const persona = (id: string, previstoOrderId: string) => ({ id, nome: id, cognome: "", previstoOrderId, squadraId: null, assenza: null }) as unknown as PersonaGiorno;
  const mezzo = (id: string, orderId: string) => ({ id, nome: id, targa: null, orderId }) as MezzoGiorno;

  it("una commessa chiusa non porta in giornata né persone né mezzi; un'assistenza su quella commessa sì", () => {
    const g = proponiGiornata({
      giorno: "2027-01-12", squadre: [], commesse: [commessa("aperta", false), commessa("finita", true)],
      persone: [persona("Luca", "aperta"), persona("Mario", "finita")], mezzi: [mezzo("furgone", "aperta"), mezzo("gru", "finita")],
      uscite: [{ id: "t1", tipo: "manutenzione", titolo: "Infiltrazione", codice: null, orderId: "finita", indirizzo: null, inizio: "09:00", fine: null, note: null, persone: ["Mario"] }],
      capi: new Map([["finita", "Mario"]]),
    });
    expect(g.interventi.map((i) => [i.tipo, i.orderId, i.persone, i.mezzi])).toEqual([
      ["manutenzione", "finita", ["Mario"], []],
      ["commessa", "aperta", ["Luca"], ["furgone"]],
    ]);
  });
});

describe("una copia rifiutata dice quale lavoro", () => {
  const G = "2027-01-13";
  const giornata = { giorno: G, interventi: [{ id: "i1", titolo: "Via Tigli" }, { id: "i2", titolo: "Via Olmi" }] } as never;
  const problemi = [{ giorno: G, tipo: "cantiere_non_operativo", interventoId: "i2", bloccante: true }];

  it("dal controllo che precede la copia", async () => {
    const rpc = async () => ({ data: { versioni: { [G]: 0 }, problemi }, error: null as unknown });
    await expect(salvaGiornate({ rpc }, "azienda", [giornata])).rejects.toThrow(/cantiere sospeso, concluso o non disponibile \(«Via Olmi»\)/);
  });
  it("e dal salvataggio, quando la giornata era già stata controllata", async () => {
    const error = { code: "22023", message: "Programmazione non applicata: controlla assenze, cantieri e orari nell’anteprima.", details: JSON.stringify(problemi) };
    const rpc = async () => ({ data: null as unknown, error });
    await expect(salvaGiornate({ rpc }, "azienda", [giornata], { versioni: { [G]: 0 } })).rejects.toMatchObject({ code: "22023", message: expect.stringMatching(/«Via Olmi»/) });
  });
  it("un altro errore resta quello che è", async () => {
    const error = { code: "PT409", message: "La giornata è cambiata.", details: null as string | null };
    const rpc = async () => ({ data: null as unknown, error });
    await expect(salvaGiornate({ rpc }, "azienda", [giornata], { versioni: { [G]: 0 } })).rejects.toBe(error);
  });
});

describe("quello che la proposta lascia fuori si dice", () => {
  it.each<[number | null, string]>([
    [1, "Un altro cantiere aperto non è nella proposta."],
    [140, "Altri 140 cantieri aperti non sono nella proposta."],
    [null, "Altri cantieri aperti non sono nella proposta."],
  ])("rimasti fuori: %s", (quanti, testo) => expect(testoCantieriFuori(quanti)).toBe(testo));

  it.each<[string[], string]>([
    [["Rossi"], "Un cantiere previsto per questo giorno risulta concluso o annullato, quindi non è proposto: Rossi."],
    [["Rossi", "Bianchi", "Verdi", "Neri"], "4 cantieri previsti per questo giorno risultano conclusi o annullati, quindi non sono proposti: Rossi, Bianchi, Verdi, Neri."],
    [["Rossi", "Bianchi", "Verdi", "Neri", "Gallo"], "5 cantieri previsti per questo giorno risultano conclusi o annullati, quindi non sono proposti: Rossi, Bianchi, Verdi e altri 2."],
  ])("conclusi: %j", (nomi, testo) => expect(testoConclusi(nomi)).toBe(testo));
});

describe("la scheda di una commessa chiusa non parla di ritardi", () => {
  const commessa = (x: Partial<CommessaGiorno> = {}): CommessaGiorno => ({ id: "c", codice: "C", cliente: null, descrizione: null, indirizzo: null, inizio: null, dal: "2027-01-04", al: "2027-01-08", ...x });
  const giorno = (g: string, c: CommessaGiorno | undefined) => testoGiornoCantiere(giornoDellaCommessa(g, c));

  it("aperta: conta i giorni e il ritardo, come prima", () => {
    expect(giorno("2027-01-05", commessa())).toBe("Giorno 2 di 5");
    expect(giorno("2027-01-12", commessa())).toBe("Oltre la fine di 4 gg");
  });
  it("chiusa: dentro le sue date il giorno si dice ancora, dopo la fine no", () => {
    expect(giorno("2027-01-05", commessa({ chiusa: true }))).toBe("Giorno 2 di 5");
    expect(giorno("2027-01-12", commessa({ chiusa: true }))).toBeNull();
    expect(giorno("2027-01-12", commessa({ chiusa: true, al: null }))).toBeNull();
    expect(giorno("2027-01-12", undefined)).toBeNull();
  });
  it("un'assistenza su un cantiere finito non ne porta avanzamento e giorni; il lavoro del cantiere sì", () => {
    const chiusa = commessa({ chiusa: true });
    expect(cantiereInCorso({ tipo: "manutenzione" } as Intervento, chiusa)).toBeUndefined();
    expect(cantiereInCorso({ tipo: "commessa" } as Intervento, chiusa)).toBe(chiusa);
    const aperta = commessa();
    expect(cantiereInCorso({ tipo: "manutenzione" } as Intervento, aperta)).toBe(aperta);
  });
});

describe("non si pubblica con chi non è più in elenco, e si dice chi è (PRG-17)", () => {
  const i = { id: "i", tipo: "commessa", titolo: "Via Tigli", orderId: null, persone: ["luca", "mario"], mezzi: ["furgone", "gru"], capoId: "luca", inizio: null, fine: null } as Intervento;
  const luca = { id: "luca", nome: "Luca", cognome: "Rossi" } as PersonaGiorno, furgone = { id: "furgone", nome: "Furgone" } as MezzoGiorno;
  const blocchi = (persone: PersonaGiorno[], mezzi: MezzoGiorno[]) =>
    controlliPubblicazione({ giorno: "2027-01-12", interventi: [i] }, [], new Map(persone.map((p) => [p.id, p])), new Map(mezzi.map((m) => [m.id, m])), () => null, {})
      .filter((x) => x.blocco).map((x) => x.testo);

  it("col nome e il motivo", () => {
    const mario = { id: "mario", nome: "Mario", cognome: "Bianchi", fuoriElenco: "non più attivo" } as PersonaGiorno, gru = { id: "gru", nome: "Gru", fuoriElenco: "non più in uso" } as MezzoGiorno;
    expect(blocchi([luca, mario], [furgone, gru])).toEqual(["Via Tigli · Mario Bianchi (non più attivo)", "Via Tigli · Gru (non più in uso)"]);
  });
  it("anche quando di lui non si sa niente", () => {
    expect(blocchi([luca], [furgone])).toEqual(["Via Tigli · Persona non disponibile", "Via Tigli · Mezzo non disponibile"]);
  });
  it("tutti attivi: nessun blocco", () => {
    expect(blocchi([luca, { id: "mario", nome: "Mario", cognome: "Bianchi" } as PersonaGiorno], [furgone, { id: "gru", nome: "Gru" } as MezzoGiorno])).toEqual([]);
  });
});

describe("quanto testo tiene un intervento (PRG-26)", () => {
  // I tagli come sono scritti nella funzione vera: se il server cambia limite, il contatore va cambiato con lui.
  const salva = ultimaDefinizione("public.programmazione_salva");
  const taglio = (campo: string) => new RegExp(`left\\(([^\\n]*v_x->>'${campo}'[^\\n]*),\\s*(\\d+)\\)`).exec(salva)!;

  it("i limiti sono quelli del server", () => {
    expect(Number(taglio("note")[2])).toBe(MAX_NOTA);
    expect(Number(taglio("titolo")[2])).toBe(MAX_TITOLO);
  });

  it.each<[string, string]>([
    ["corta", "Chiavi dal portiere"],
    ["proprio al limite, con spazi intorno", `  ${"a".repeat(MAX_NOTA)}   `],
    ["uno di troppo", "a".repeat(MAX_NOTA + 1)],
    ["1500 caratteri", "Portare la scala. ".repeat(84).slice(0, 1500)],
    ["emoji: per il server ognuna vale uno", "🏗️🧱".repeat(400)],
    ["a capo in fondo: il server lo tiene", `${"a".repeat(MAX_NOTA)}\n`],
  ])("si avvisa se e solo se il server taglierebbe: %s", async (_nome, testo) => {
    const espressione = taglio("note")[1];
    const { rows } = await db.query<{ intera: number }>(`select char_length(${espressione}) intera from (select jsonb_build_object('note', $1::text) v_x) x`, [testo]);
    expect(lunghezzaSalvata(testo)).toBe(rows[0].intera);
  });
});
