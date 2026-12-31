import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ALTRA_COMMESSA, AZIENDA, CALDAIA, CAVO, COMMESSA, DEPOSITO, giacenza, MALTA, montaMagazzino, prenota, RIGA, RIGA_ALTRUI, riga, righe, scostamenti, svuota } from "../fixtures/usciteMagazzino";

/** Prelievo dal cantiere, rendiconto e rapportino: prenotato proprio, decimali e matricole. */
let db: PGlite;
beforeAll(async () => { db = await montaMagazzino(); }, 60_000);
beforeEach(async () => { await svuota(db); });
afterAll(async () => { await db?.close(); });

const preleva = async (q: number, articolo = MALTA, richiesta: string = crypto.randomUUID()) =>
  (await riga<{ r: { id: string; stato: string } }>(db, "select public.campo_magazzino_preleva($1,$2,$3,$4::jsonb,null,$5) r", [AZIENDA, COMMESSA, DEPOSITO, JSON.stringify([{ stock_item_id: articolo, quantita: q }]), richiesta])).r;
const RAPPORTINO = "70000000-0000-4000-8000-000000000001";
const materiale = (nome: string, quantita: number, unita: string | null, chiave = "0") =>
  db.query("insert into public.materiali_finti(rapportino_id,chiave,data_lavoro,nome,quantita,unita,order_id) values($1,$2,'2026-12-30',$3,$4,$5,$6)", [RAPPORTINO, chiave, nome, quantita, unita, COMMESSA]);
const scarica = async (stock: string, quantita: number, extra: Record<string, unknown> = {}) =>
  (await riga<{ n: number }>(db, "select public.materiali_scarica_magazzino($1,$2::jsonb) n", [COMMESSA, JSON.stringify([{ rapportino_id: RAPPORTINO, chiave: "0", stock_item_id: stock, quantita, ...extra }])])).n;
/** 60 prenotati per la commessa, 30 per un'altra, 10 liberi. */
async function impegna() { await prenota(db, 60); await prenota(db, 30, MALTA, ALTRA_COMMESSA, RIGA_ALTRUI); }

describe("dal cantiere", () => {
  it("prende il prenotato della sua commessa, mai quello delle altre", async () => {
    await impegna();
    await expect(preleva(71)).rejects.toThrow("quantità disponibili");
    const richiesta = crypto.randomUUID();
    expect(await preleva(65, MALTA, richiesta)).toMatchObject({ stato: "consegnato" });
    expect(await preleva(65, MALTA, richiesta)).toMatchObject({ stato: "consegnato" });
    expect(await giacenza(db, MALTA)).toMatchObject({ q: 35, r: 30 });
    expect(await scostamenti(db)).toEqual([]);
  });

  it("anche quando il prelievo aspetta la conferma dell'ufficio", async () => {
    await impegna();
    await db.query("update public.companies set magazzino_prelievo_conferma=true where id=$1", [AZIENDA]);
    const p = await preleva(70);
    expect(p.stato).toBe("richiesto");
    expect(await giacenza(db, MALTA)).toMatchObject({ q: 100, r: 90 });
    await db.query("select private.campo_magazzino_decidi($1,true,null)", [p.id]);
    expect(await giacenza(db, MALTA)).toMatchObject({ q: 30, r: 30 });
    expect(await scostamenti(db)).toEqual([]);
  });

  it("vede sul telefono ciò che è messo da parte per il cantiere scelto", async () => {
    await impegna();
    expect(await righe(db, "select name, disponibile::float d, prenotato::float p, magazzino m from public.campo_magazzino_prenotati($1,$2)", [AZIENDA, COMMESSA])).toEqual([{ name: "Malta", d: 70, p: 60, m: "Sede" }]);
    await db.exec(`set test.commesse_nascoste='${COMMESSA}'`);
    await expect(db.query("select * from public.campo_magazzino_prenotati($1,$2)", [AZIENDA, COMMESSA])).rejects.toThrow("non autorizzati");
  });

  it("il telefono sa quali articoli sono a matricola, solo della sua azienda", async () => {
    expect(await righe(db, "select id from public.campo_magazzino_a_matricola($1)", [AZIENDA])).toEqual([{ id: CALDAIA }]);
    expect(await righe(db, "select id from public.campo_magazzino_a_matricola($1)", [crypto.randomUUID()])).toEqual([]);
    expect(await righe(db, "select has_function_privilege('anon', 'public.campo_magazzino_a_matricola(uuid)', 'execute') p")).toEqual([{ p: false }]);
  });

  it("un articolo a matricola non esce senza matricola, neppure come richiesta", async () => {
    await expect(preleva(1, CALDAIA)).rejects.toThrow("Caldaia ha le matricole");
    const { id } = await riga<{ id: string }>(db, "insert into public.prelievi_campo(company_id,warehouse_id,order_id,righe,stato) values($1,$2,$3,$4::jsonb,'richiesto') returning id",
      [AZIENDA, DEPOSITO, COMMESSA, JSON.stringify([{ stock_item_id: CALDAIA, name: "Caldaia", quantita: 1 }])]);
    await expect(db.query("select private.campo_magazzino_decidi($1,true,null)", [id])).rejects.toThrow("Caldaia ha le matricole");
    expect((await giacenza(db, CALDAIA)).q).toBe(3);
  });
});

it("il rendiconto confermato consuma il prenotato della commessa, una volta sola", async () => {
  await impegna();
  const doc = "80000000-0000-4000-8000-000000000001";
  const prepara = (q: number) => db.exec(`truncate public.appalto_rendiconto_righe, public.rendiconti_giornalieri;
    insert into public.rendiconti_giornalieri values('${doc}','${COMMESSA}','confermato',1,'2026-12-30');
    insert into public.appalto_rendiconto_righe(rendiconto_giornaliero_id,order_id,consumo_id,prelievo_stock_id,quantita,unita_misura) values('${doc}','${COMMESSA}','${doc}','${MALTA}',${q},'sacco');`);
  await prepara(71);
  await expect(db.query("select private.sincronizza_prelievi_rendiconto($1)", [doc])).rejects.toThrow("Disponibilità insufficiente");
  await prepara(70);
  for (let i = 0; i < 2; i++) await db.query("select private.sincronizza_prelievi_rendiconto($1)", [doc]);
  expect(await giacenza(db, MALTA)).toMatchObject({ q: 30, r: 30 });
  expect(await scostamenti(db)).toEqual([]);
});

for (const ristretto of ["no", "si"]) {
  describe(`dal rapportino, accesso ristretto «${ristretto}»`, () => {
    beforeEach(async () => { await db.exec(`set test.ristretto='${ristretto}'`); });

    it("consuma il prenotato proprio e non tocca quello delle altre commesse", async () => {
      await impegna();
      await materiale("Malta", 71, "sacchi");
      await expect(scarica(MALTA, 71)).rejects.toThrow("disponibili 70");
      expect(await scarica(MALTA, 70, { order_item_id: RIGA })).toBe(1);
      expect(await scarica(MALTA, 70, { order_item_id: RIGA })).toBe(0); // già regolarizzato
      expect(await giacenza(db, MALTA)).toMatchObject({ q: 30, r: 30 });
      expect(await scostamenti(db)).toEqual([]);
    });

    it("accetta i decimali dei metri e rifiuta i mezzi pezzi", async () => {
      await materiale("Cavo", 12.5, "ml");
      expect(await scarica(CAVO, 12.5, { unita: "m" })).toBe(1);
      expect((await giacenza(db, CAVO)).q).toBe(37.5);
      await db.exec(`update public.warehouse_stock set unita_misura='pz' where id='${MALTA}'; truncate public.rapportino_materiali_regolarizzati`);
      await expect(scarica(MALTA, 1.5, { unita: "pz" })).rejects.toThrow("a pezzi interi");
      await expect(scarica(MALTA, 0, { unita: "pz" })).rejects.toThrow("Controlla la quantità");
      expect(await scostamenti(db)).toEqual([]);
    });

    it("l'unità dev'essere quella dell'articolo, anche se la pagina è vecchia e non la manda", async () => {
      await materiale("Malta", 250, "kg");
      await expect(scarica(MALTA, 250)).rejects.toThrow("Malta si conta in sacchi");
      await expect(scarica(MALTA, 250, { unita: "kg" })).rejects.toThrow("Malta si conta in sacchi");
      expect(await scarica(MALTA, 10, { unita: "sacchi" })).toBe(1);
      expect((await giacenza(db, MALTA)).q).toBe(90);
    });

    it("rifiuta un articolo a matricola", async () => {
      await materiale("Caldaia", 1, "pz");
      await expect(scarica(CALDAIA, 1)).rejects.toThrow("Caldaia ha le matricole");
      expect((await giacenza(db, CALDAIA)).q).toBe(3);
    });
  });
}
