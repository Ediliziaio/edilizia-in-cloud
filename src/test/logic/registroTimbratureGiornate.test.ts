import { describe, expect, it } from "vitest";
import { filtraGiornate, giornateRegistro, type DatiRegistro } from "@/lib/personale/registroGiornate";
import { controllaPersona, inFila } from "@/lib/personale/registraInsieme";
import { riepilogoGiornaliero, unisciNotti, type RigaTimbratura } from "@/lib/personale/timbrature";
import type { ContestoAssenza } from "@/lib/personale/assenzePresenze";

let n = 0;
const ev = (data: string, ora: string, tipo: string, extra: Partial<RigaTimbratura> = {}): RigaTimbratura => ({ id: `e${n++}`, profilo_id: "a", profilo_nome: "Mario", profilo_cognome: "Rossi", data_evento: data, ora_evento: `${ora}:00`, tipo, ...extra });
const scheda = { id: "a", attivo: true, tipo_contratto: "indeterminato", orario_inizio: "08:00:00", orario_fine: "17:00:00", giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"], ore_giornaliere: 8 } as DatiRegistro<RigaTimbratura>["profili"][number];
const calcola = (righe: RigaTimbratura[], d: Partial<DatiRegistro<RigaTimbratura>> = {}) => giornateRegistro({ oggi: "2026-12-22", righe, profili: [scheda], richieste: [], corrette: [], festivita: [], ...d });
const segnali = (...a: Parameters<typeof calcola>) => calcola(...a).flatMap((g) => g.segnali.map((s) => s.valori?.tempo ? `${s.chiave} ${s.valori.tempo}` : s.chiave));
const giornata = (data: string, dal = "08:00", al = "17:00") => [ev(data, dal, "entrata"), ev(data, "12:00", "pausa_inizio"), ev(data, "13:00", "pausa_fine"), ev(data, al, "uscita")];
const richiesta = (tipo: string) => [{ profilo_id: "a", tipo, stato: "approvata", data_inizio: "2026-12-14", data_fine: "2026-12-14" }] as DatiRegistro<RigaTimbratura>["richieste"];

describe("registro a giornate", () => {
  it("quattro timbrature diventano una riga regolare", () => {
    const [g, ...altre] = calcola(giornata("2026-12-14"));
    expect(altre).toEqual([]);
    expect(g).toMatchObject({ entrata: "08:00", uscita: "17:00", pausaMin: 60, lavoratiMin: 480, segnali: [], inCorso: false, corretta: false });
    expect(g.eventi).toHaveLength(4);
  });
  it("ritardo solo oltre un quarto d'ora, nei giorni di lavoro, senza permessi", () => {
    expect(segnali(giornata("2026-12-14", "08:15"))).toEqual([]);
    expect(segnali(giornata("2026-12-14", "08:16"))).toEqual(["ritardo 16 min"]);
    expect(segnali(giornata("2026-12-14", "09:20"))).toEqual(["ritardo 1:20 h"]);
    expect(segnali(giornata("2026-12-14", "09:20"), { richieste: richiesta("permesso") })).toEqual([]);
    expect(segnali(giornata("2026-12-13", "09:20"))).toEqual([]); // domenica
    expect(segnali(giornata("2026-12-14", "09:20"), { festivita: [{ data: "2020-12-14", ricorrente: true, descrizione: "Patrono" }] })).toEqual([]);
    expect(segnali([ev("2026-12-14", "20:00", "entrata"), ev("2026-12-14", "22:00", "uscita")])).toEqual([]); // chiamata serale
    expect(segnali(giornata("2026-12-14", "09:20"), { profili: [{ ...scheda, tipo_contratto: "partita_iva" } as typeof scheda] })).toEqual([]);
  });
  it("troppe ore: da due oltre le previste, salvo straordinario approvato", () => {
    expect(segnali(giornata("2026-12-14", "08:00", "18:59"))).toEqual([]);
    expect(segnali(giornata("2026-12-14", "08:00", "19:00"))).toEqual(["lunga"]);
    expect(segnali(giornata("2026-12-14", "08:00", "19:00"), { richieste: richiesta("straordinario") })).toEqual([]);
  });
  it("la pausa non timbrata non diventa ore in più", () => {
    const lungo = (al: string) => [ev("2026-12-14", "08:00", "entrata"), ev("2026-12-14", al, "uscita")];
    expect(segnali(lungo("18:59"))).toEqual([]);
    expect(segnali(lungo("19:00"))).toEqual(["lunga"]);
  });
  it("l'uscita mancante si segnala nei giorni finiti; oggi è in corso; corretta a mano vince", () => {
    expect(segnali([ev("2026-12-14", "08:00", "entrata")])).toEqual(["uscita"]);
    expect(calcola([ev("2026-12-22", "08:00", "entrata")])[0]).toMatchObject({ inCorso: true, segnali: [] });
    const c = { profilo_id: "a", data: "2026-12-14", ore_lavorate: 7.5, anomalia: false };
    expect(calcola([ev("2026-12-14", "08:00", "entrata")], { corrette: [c] })[0]).toMatchObject({ corretta: true, lavoratiMin: 450, segnali: [] });
    expect(segnali([ev("2026-12-14", "08:00", "entrata")], { corrette: [{ ...c, anomalia: true }] })).toEqual(["cambiata"]);
  });
  it("il turno di notte è una giornata sola; un'uscita dimenticata non lo diventa", () => {
    const notte = [ev("2026-12-14", "22:00", "entrata"), ev("2026-12-15", "05:30", "uscita"), ev("2026-12-15", "22:00", "entrata"), ev("2026-12-16", "06:00", "uscita")];
    expect(riepilogoGiornaliero(unisciNotti(notte)).map((g) => [g.data, g.entrata, g.uscita, g.notte, g.lavoratiMin, g.anomalia])).toEqual([
      ["2026-12-14", "22:00", "05:30", true, 450, ""], ["2026-12-15", "22:00", "06:00", true, 480, ""]]);
    expect(segnali([ev("2026-12-14", "08:00", "entrata"), ev("2026-12-15", "17:00", "uscita")])).toEqual(["uscita", "entrata"]);
  });
  it("cerca per persona o cantiere senza perdere le altre timbrature del giorno", () => {
    const tutte = calcola([ev("2026-12-14", "08:00", "entrata", { cantiere_codice: "C-12" }), ev("2026-12-14", "16:00", "uscita"), ev("2026-12-15", "08:00", "entrata")]);
    expect(filtraGiornate(tutte, { testo: "c-12" }).map((g) => [g.data, g.eventi.length])).toEqual([["2026-12-14", 2]]);
    expect(filtraGiornate(tutte, { testo: "rossi", soloSegnali: true }).map((g) => g.data)).toEqual(["2026-12-15"]);
  });
});

describe("più persone insieme", () => {
  const ctx: ContestoAssenza = { orePreviste: 8, chiuso: false, giornata: null, richieste: [], registro: [], ferieGiorni: 2, permessiOre: 4, oreGiornaliere: 8 };
  it("passa solo il caso semplice", () => {
    expect(controllaPersona(ctx, "ferie", "2026-12-22")).toMatchObject({ blocco: null, previste: 8, saldo: { attuale: 2, dopo: 1, unita: "gg" } });
    expect(controllaPersona(ctx, "permesso", "2026-12-22").blocco).toMatch(/saldo non basta/);
    expect(controllaPersona(ctx, "presente", "2026-12-22")).toMatchObject({ blocco: null, saldo: null });
    expect(controllaPersona({ ...ctx, chiuso: true }, "ferie", "2026-12-22").blocco).toBe("Il mese è chiuso");
    expect(controllaPersona({ ...ctx, orePreviste: 0 }, "presente", "2026-12-22").blocco).toMatch(/ore previste/);
    expect(controllaPersona({ ...ctx, giornata: { ore_lavorate: 0, ore_straordinario: 0, updated_at: "x" } }, "ferie", "2026-12-22").blocco).toMatch(/già registrata/);
  });
  it("non fa più di quattro letture alla volta, anche se una fallisce", async () => {
    const fila = inFila(4); let ora = 0, massimo = 0;
    const esiti = await Promise.allSettled(Array.from({ length: 11 }, (_, i) => fila(async () => { massimo = Math.max(massimo, ++ora); await new Promise((r) => setTimeout(r, 2)); ora--; if (i === 3) throw new Error("no"); return i; })));
    expect(massimo).toBe(4); expect(esiti.filter((e) => e.status === "fulfilled")).toHaveLength(10);
  });
});
