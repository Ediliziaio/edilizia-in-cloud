import { describe, expect, it } from "vitest";
import {
  capacitaARegime, casellaARegime, pianoPerObiettivo, type CasellaCapacita,
} from "@/components/admin/outreach/capacitaOutreach";
import { riassuntoScambio, scambioFermo, scambioPerGiorno, type GiroWarmup } from "@/components/admin/outreach/warmupScambio";

const casella = (x: Partial<CasellaCapacita> = {}): CasellaCapacita => ({
  status: "warming", connection_status: "ok", daily_cap_target: 50, warmup_day: 0, warmup_base: 5, warmup_step: 5,
  sending_domain_id: "d1", brand_id: "b1", ...x,
});

describe("riscaldamento: capacità a regime", () => {
  it("a regime vale il tetto del dominio, non la somma delle caselle (4.350 contro 3.570, 17/12/2026)", () => {
    const pool = [casella(), casella(), casella()]; // appena partite: oggi 5 ciascuna
    expect(capacitaARegime(pool, [{ id: "d1", daily_cap: 120 }])).toBe(120);
    expect(capacitaARegime(pool, [{ id: "d1", daily_cap: null }])).toBe(150);
  });

  it("brand fermi e caselle in pausa non contano", () => {
    const pool = [casella(), casella({ brand_id: "fermo" }), casella({ status: "paused" })];
    expect(capacitaARegime(pool, [], new Set(["fermo"]))).toBe(50);
  });

  it("una casella in «warming» col tetto pieno è a regime", () => {
    expect(casellaARegime(casella({ warmup_day: 94 }))).toBe(true);
    expect(casellaARegime(casella({ warmup_day: 3 }))).toBe(false);
  });
});

describe("riscaldamento: piano per l'obiettivo", () => {
  it("coperto se a regime basta", () => {
    expect(pianoPerObiettivo(3570, 2000, [], 50)).toEqual({ coperto: true });
  });

  it("si conta in domini nuovi, non in caselle sui domini pieni", () => {
    const p = pianoPerObiettivo(3570, 5000, [{ daily_cap: 120 }, { daily_cap: 120 }], 50);
    expect(p).toEqual({ coperto: false, mancano: 1430, dominiNuovi: 12, casellePerDominio: 3, tettoDominio: 120 });
  });
});

describe("riscaldamento: scambio tra caselle", () => {
  const giro = (iso: string, esito: GiroWarmup["esito"], errore: string | null = null): GiroWarmup => ({ started_at: iso, esito, errore });
  const giri = [
    giro("2026-12-17T09:13:00Z", { sent: 70, failed: 0, replied: 4 }),
    giro("2026-12-17T08:13:00Z", { sent: 70, failed: 2, replied: 3, engage_errori: ["x"] }),
    giro("2026-12-16T15:13:00Z", { sent: 60, replied: 2 }, "timeout"),
  ];

  it("raggruppa per giorno di Roma e somma", () => {
    const g = scambioPerGiorno(giri);
    expect(g.map((d) => d.giorno)).toEqual(["2026-12-17", "2026-12-16"]);
    expect(g[0]).toMatchObject({ giri: 2, inviate: 140, fallite: 2, risposte: 7, erroriLettura: 1 });
    expect(g[1]).toMatchObject({ giri: 1, giriInErrore: 1 });
  });

  it("riassunto: media e tasso di risposta", () => {
    const r = riassuntoScambio(scambioPerGiorno(giri));
    expect(r).toMatchObject({ giorni: 2, inviate: 200, risposte: 9, tassoRisposta: 5, mediaAlGiorno: 100, giriInErrore: 1 });
  });

  it("fermo se manca l'ultimo giorno feriale, non nel fine settimana", () => {
    const g = scambioPerGiorno(giri);
    expect(scambioFermo(g, new Date("2026-12-17T12:00:00Z"))).toBeNull();
    // venerdì 18 pomeriggio senza giri: fermo
    expect(scambioFermo(g, new Date("2026-12-18T16:00:00Z"))).toMatch(/17\/12\/2026/);
    // lunedì 21 all'alba: si guarda venerdì 18
    expect(scambioFermo(scambioPerGiorno([giro("2026-12-18T10:13:00Z", { sent: 1 })]), new Date("2026-12-21T05:00:00Z"))).toBeNull();
    expect(scambioFermo([], new Date())).toMatch(/nessun giro/);
  });
});

import { giriAttesi, giriMancanti, riassuntoScambio as riassunto2, scambioPerGiorno as perGiorno2 } from "@/components/admin/outreach/warmupScambio";

describe("giri di warm-up previsti e mancanti", () => {
  // Giovedì 17/12/2026, 12:30 UTC: previsti i giri 6:13 … 12:13 = 7.
  const adesso = new Date("2026-12-17T12:30:00Z");
  it("feriale passato: dieci; fine settimana: zero", () => {
    expect(giriAttesi("2026-12-16", adesso)).toBe(10);
    expect(giriAttesi("2026-12-13", adesso)).toBe(0);
  });
  it("oggi: solo i giri il cui orario è passato", () => {
    expect(giriAttesi("2026-12-17", adesso)).toBe(7);
    expect(giriAttesi("2026-12-17", new Date("2026-12-17T06:10:00Z"))).toBe(0);
    expect(giriAttesi("2026-12-17", new Date("2026-12-17T20:00:00Z"))).toBe(10);
  });
  it("il 16/12 ne mancavano quattro, e il riassunto li conta", () => {
    const giri: GiroWarmup[] = Array.from({ length: 6 }, (_, i) => ({ started_at: `2026-12-16T${String(6 + i).padStart(2, "0")}:13:00Z`, errore: null as string | null, esito: { sent: 70 } }));
    giri.push({ started_at: "2026-12-17T06:13:00Z", errore: null, esito: { sent: 70, interrotto: true } });
    const giorni = perGiorno2(giri);
    expect(giriMancanti(giorni.find((g) => g.giorno === "2026-12-16")!, adesso)).toBe(4);
    const r = riassunto2(giorni, 7, adesso);
    expect(r.giriSaltati).toBe(4 + 6);
    expect(r.interrotti).toBe(1);
  });
});
