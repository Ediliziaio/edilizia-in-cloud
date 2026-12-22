import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { RichiestaWithProfilo } from "@/hooks/useRichieste";
import { festeDaAggiungere, notaChiusura, personeChiusura, vociFerie, type DatiChiusura } from "@/lib/personale/chiusuraFerie";
import { italianHolidays } from "@/lib/personale/calendarioLavorativo";
import type { MovimentoEdile, RigaRegistro } from "@/lib/personale/registroEdile";
import type { HrProfilo } from "@/types/hr";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const persona = (id: string, altro: Partial<HrProfilo> = {}) => ({
  id, nome: id, cognome: "Rossi", attivo: true, tipo_contratto: "indeterminato", ferie_residue: 20, ore_giornaliere: 8, giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"],
  data_assunzione: null, data_cessazione: null, ...altro }) as HrProfilo;
const richiesta = (profilo_id: string, altro: object = {}) => ({ id: `r-${profilo_id}`, profilo_id, tipo: "ferie", stato: "approvata", data_inizio: "2026-08-12", data_fine: "2026-08-12", note_risposta: null as string | null, ...altro }) as RichiestaWithProfilo;
const dati = (altro: Partial<DatiChiusura> = {}): DatiChiusura => ({
  dal: "2026-08-10", al: "2026-08-21", nome: "Chiusura estiva", oggi: "2026-07-01", profili: [], richieste: [], assenze: [], lavorato: new Set(),
  festivita: italianHolidays(2026), registri: {}, contratti: [], ...altro });
const esito = (d: DatiChiusura) => Object.fromEntries(personeChiusura(d).map((p) => [p.id, p.fuori ?? p.saldo!.consumo]));

it("ognuno scala i suoi giorni di lavoro; chi non può ha il suo motivo", () => {
  expect(esito(dati({
    profili: [persona("tutti"), persona("treGiorni", { giorni_lavorativi: ["Lun", "Mar", "Mer"] }), persona("pochi", { ferie_residue: 4 }), persona("giusti", { ferie_residue: 10 }),
      persona("senzaOrario", { ore_giornaliere: null, giorni_lavorativi: [] }), persona("inFerie"), persona("rifiutata"), persona("malato"), persona("lavora"), persona("entraDopo", { data_assunzione: "2026-08-17" })],
    richieste: [richiesta("inFerie"), richiesta("rifiutata", { stato: "rifiutata" })],
    assenze: [{ id: "a", hr_profilo_id: "malato", tipo: "malattia", data_inizio: "2026-08-20", data_fine: null }], lavorato: new Set(["lavora"]),
  }))).toEqual({ tutti: 10, treGiorni: 6, pochi: "saldo", giusti: 10, senzaOrario: "scheda", inFerie: "richiesta", rifiutata: 10, malato: "assenza", lavora: "lavorato", entraDopo: "impiego" });
});

it("non compare chi non è dipendente, chi non c'è più, chi quei giorni non lavora e chi è già stato fatto", () => {
  expect(personeChiusura(dati({
    profili: [persona("autonomo", { tipo_contratto: "partita_iva" }), persona("spento", { attivo: false }), persona("uscito", { data_cessazione: "2026-08-01" }), persona("arriva", { data_assunzione: "2026-09-01" }),
      persona("sabato", { giorni_lavorativi: ["Sab"] }), persona("fatto")],
    dal: "2026-08-10", al: "2026-08-14", richieste: [richiesta("fatto", { data_inizio: "2026-08-10", data_fine: "2026-08-14", note_risposta: notaChiusura("Chiusura estiva") })],
  }))).toEqual([]);
});

it("un giorno di lavoro scritto male non blocca gli altri", () => {
  expect(esito(dati({ profili: [persona("a"), persona("b", { giorni_lavorativi: ["Boh"] })] }))).toMatchObject({ a: 10 });
});

it("le feste nazionali che mancano nel periodo si aggiungono, anche a cavallo dell'anno", () => {
  expect(festeDaAggiungere([], "2026-12-24", "2027-01-06").map((f) => f.data)).toEqual(["2026-12-25", "2026-12-26", "2027-01-01", "2027-01-06"]);
  expect(festeDaAggiungere(italianHolidays(2026), "2026-08-10", "2026-08-21")).toEqual([]);
  const senza = dati({ dal: "2026-12-24", al: "2026-12-31", profili: [persona("a")], festivita: [] });
  expect(esito(senza)).toEqual({ a: 6 });
  expect(esito({ ...senza, festivita: festeDaAggiungere([], senza.dal, senza.al) })).toEqual({ a: 5 });
});

it("le ferie della stessa chiusura sono una riga sola; quelle chieste dalle persone non c'entrano", () => {
  const chiusa = { data_inizio: "2026-12-24", data_fine: "2027-01-06", note_risposta: notaChiusura("Chiusura natalizia") };
  const righe = [richiesta("a", chiusa), richiesta("b", chiusa), richiesta("c", { ...chiusa, stato: "revocata" }), richiesta("d", { ...chiusa, note_risposta: null }), richiesta("e", { ...chiusa, note_risposta: notaChiusura("Ponte") })];
  expect(vociFerie(righe, 2026).map((v) => [v.descrizione, v.dal, v.al, v.richieste.map((r) => r.profilo_id)])).toEqual([["Chiusura natalizia", "2026-12-24", "2027-01-06", ["a", "b"]], ["Ponte", "2026-12-24", "2027-01-06", ["e"]]]);
  expect(vociFerie(righe, 2027)).toHaveLength(2);
  expect(vociFerie(righe, 2028)).toEqual([]);
});

it("nel database: scala quanto dice l'anteprima, il saldo torna intero quando si toglie, chi non ha giorni resta com'era", async () => {
  const company = "10000000-0000-4000-8000-000000000001", ore = "10000000-0000-4000-8000-000000000002", giorni = "10000000-0000-4000-8000-0000000000a2", senza = "10000000-0000-4000-8000-0000000000a3";
  const db = await setup();
  try {
    const campo = readFileSync("supabase/migrations/20290529110000_campo_spese_e_risposte.sql", "utf8");
    await db.exec(`delete from hr_richieste; alter table hr_richieste add column if not exists user_id uuid; alter table hr_richieste add column if not exists motivo text; alter table hr_profili add column if not exists user_id uuid;
      ${campo.match(/create or replace function public\.notify_hr_richiesta_esito\(\)[\s\S]*?\$\$;|create or replace function public\.notify_hr_richiesta_esito\(\)[\s\S]*?\$function\$;/i)![0]}`);
    // Con questa si approva solo una richiesta «in attesa»: il salvataggio deve funzionare anche dopo che è stata applicata.
    await db.exec(readFileSync("supabase/migrations/20291230090000_richieste_passaggi_sicuri.sql", "utf8"));
    await db.query(`insert into hr_profili(id,company_id,nome,cognome,giorni_lavorativi,ore_giornaliere,ferie_residue,permessi_residui_ore,rol_residuo_ore)
      values($1,$3,'A','Giorni',array['Lun','Mar','Mer','Gio','Ven'],8,5,0,0),($2,$3,'B','Senza',array['Lun','Mar','Mer','Gio','Ven'],8,1,0,0)`, [giorni, senza, company]);
    const registro = async () => (await db.query<{ r: RigaRegistro<MovimentoEdile>[] }>("select hr_leggi_registro_personale($1,$2) r", [company, ore])).rows[0].r;
    const profili = async () => (await db.query<HrProfilo>("select id, nome, cognome, giorni_lavorativi, ore_giornaliere, ferie_residue::float ferie_residue, true attivo from hr_profili")).rows;
    const contratti = (await db.query("select *, valido_dal::text valido_dal from hr_contratti_configurati")).rows as DatiChiusura["contratti"];
    // Dal venerdì 3 al martedì 7 aprile, con il lunedì festivo: due giorni di lavoro.
    const persone = async () => personeChiusura(dati({ dal: "2026-04-03", al: "2026-04-07", oggi: "2026-12-10", nome: "Ponte", profili: await profili(), registri: { [ore]: await registro() }, contratti,
      festivita: [{ data: "2026-04-06", descrizione: "Pasquetta", ricorrente: false }] }));
    const saldi = async () => Object.fromEntries((await persone()).map((p) => [p.id, p.fuori ?? [p.saldo!.unita, p.saldo!.attuale, p.saldo!.consumo]]));
    expect(await saldi()).toEqual({ [ore]: ["ore", 40, 16], [giorni]: ["giorni", 5, 2], [senza]: "saldo" });

    const scala = async (profilo: string) => {
      const id = crypto.randomUUID();
      await db.query("insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,motivo,stato) values($1,$2,$3,'ferie','2026-04-03','2026-04-07','Ponte','annullata')", [id, company, profilo]);
      await db.query("update hr_richieste set stato='in_attesa' where id=$1 and stato='annullata'", [id]);
      await db.query("select hr_update_richiesta_stato($1,'approvata',$2)", [id, notaChiusura("Ponte")]);
      return id;
    };
    const fatte = [await scala(ore), await scala(giorni)];
    await expect(scala(senza)).rejects.toThrow();
    expect(await saldi()).toEqual({ [ore]: ["ore", 24, 16], [giorni]: ["giorni", 3, 2], [senza]: "saldo" });
    expect((await db.query("select note_risposta from hr_richieste where stato='approvata'")).rows).toEqual([{ note_risposta: "Chiusura aziendale: Ponte" }, { note_risposta: "Chiusura aziendale: Ponte" }]);

    for (const id of fatte) await db.query("select hr_update_richiesta_stato($1,'revocata',$2)", [id, notaChiusura("Ponte")]);
    expect(await saldi()).toEqual({ [ore]: ["ore", 40, 16], [giorni]: ["giorni", 5, 2], [senza]: "saldo" });
  } finally { await db.close(); }
}, 60000);
