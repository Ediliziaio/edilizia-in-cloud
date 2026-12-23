import { describe, expect, it } from "vitest";
import { descrizioneRiga, gruppiF24, righeDelleBuste, verificaRigheF24, type RigaF24 } from "@/lib/paghe/riepilogoF24";
import { RiepilogoF24PDF } from "@/components/personale/RiepilogoF24PDF";
import regolaDatabase from "../../../supabase/migrations/20300116154100_paghe_f24_altri_tributi.sql?raw";

const r = (id: string, sezione: RigaF24["sezione"], codice: string, debito: number, credito = 0, extra: Partial<RigaF24> = {}): RigaF24 =>
  ({ id, sezione, codice, causale: null, ente: null, mese: 9, anno: 2026, debito, credito, ...extra });

// Le righe dell'F24 di settembre 2026 di CREA, in ordine sparso come arrivano dal database.
const righe: RigaF24[] = [
  r("1", "locali", "3847", 18.66, 0, { ente: "F839" }), r("2", "regioni", "3802", 178.82, 0, { ente: "05", mese: 9, anno: 2025 }),
  r("3", "inps", "5106", 4371, 0, { causale: "DM10" }), r("4", "erario", "1001", 1155.85), r("5", "erario", "1701", 0, 98.63),
  r("6", "inps", "5106", 358, 0, { causale: "CXX" }), r("7", "erario", "1704", 0, 360.69),
];

describe("riepilogo F24", () => {
  it("mette le sezioni nell'ordine del modello e ne somma i totali", () => {
    const g = gruppiF24(righe);
    expect(g.map((x) => x.sezione)).toEqual(["erario", "inps", "regioni", "locali"]);
    expect(g[0]).toMatchObject({ debito: 1155.85, credito: 459.32 });
    expect(g[1]).toMatchObject({ debito: 4729, credito: 0 });
  });
  it("salta le sezioni senza righe e accetta importi numerici come testo", () => {
    expect(gruppiF24([r("1", "inps", "5106", "10.10" as unknown as number), r("2", "inps", "5106", "0.20" as unknown as number)]).map((x) => [x.sezione, x.debito])).toEqual([["inps", 10.3]]);
  });
  it("descrive solo ciò che si sa: DM10 e CXX sì, un codice ignoto resta nudo", () => {
    expect(descrizioneRiga(righe[2])).toBe("Contributi INPS dei dipendenti (denuncia DM10), quota dipendente e datore · periodo 09/2026");
    expect(descrizioneRiga(righe[5])).toContain("gestione separata");
    expect(descrizioneRiga(r("9", "erario", "1075", 15.31))).toBe("anno 2026");
    expect(descrizioneRiga(righe[4])).toBe("anno 2026 · credito compensato");
  });
  it("il documento si costruisce con i dati veri", () => {
    const el = RiepilogoF24PDF({
      azienda: { name: "C.R.E.A. Innovazioni S.r.l." }, titoloMese: "settembre 2026", dataVersamento: "2026-10-16", statoPagamento: "Da pagare", pagato: false,
      righe, totaleDebiti: 6172.55, totaleCrediti: 459.32, saldo: 5713.23, quadraLetto: true, ritenuteF24: 1171.16, ritenuteCedolini: 1171.16, quadraCedolini: true,
    });
    expect(el.props.title).toBe("Riepilogo F24 settembre 2026");
  });
});

it("blocca il PDF incompleto anche quando saldo e compensazioni sembrano corretti", () => {
  const v = { totale_debiti: 100, totale_crediti: 20, saldo: 80 };
  const elenco = [r("a", "erario", "1001", 80), r("b", "inps", "5106", 20), r("c", "erario", "1701", 0, 20)];
  expect(verificaRigheF24(elenco, v)).toBe(true);
  expect(verificaRigheF24(elenco.slice(0, 1), v)).toBe(false);
  expect(verificaRigheF24([], v)).toBe(false);
  expect(verificaRigheF24([...elenco, elenco[1]], v)).toBe(false);
  expect(verificaRigheF24(elenco, { ...v, saldo: 81 })).toBe(false);
});

describe("quali righe si confrontano col prospetto paghe", () => {
  const dividi = (elenco: RigaF24[], attesi: Record<string, number> = {}) => {
    const { paghe, altri } = righeDelleBuste(elenco, 2026, 9, attesi);
    return { paghe: paghe.map((x) => x.codice), altri: altri.map((x) => x.causale ?? x.codice) };
  };
  it("le paghe del mese da una parte, il resto dall'altra", () => {
    expect(dividi([
      ...righe, r("8", "erario", "6009", 1200, 0, { mese: null }), r("9", "erario", "1040", 200), r("10", "inps", "5100", 1050, 0, { causale: "CF" }),
      r("11", "inail", "INAIL", 410, 0, { mese: null, causale: "P" }),
    ])).toEqual({ paghe: ["3847", "3802", "DM10", "1001", "1701", "CXX", "1704"], altri: ["6009", "1040", "CF", "P"] });
  });
  it("arretrati e ravvedimenti di un altro mese non si sommano a quelli del mese", () => {
    expect(dividi([r("1", "erario", "1001", 100), r("2", "erario", "1001", 50, 0, { mese: 8 }), r("3", "inps", "5100", 70, 0, { causale: "DM10", anno: 2025 })]))
      .toEqual({ paghe: ["1001"], altri: ["1001", "DM10"] });
  });
  it("i rimborsi del 730 hanno solo l'anno d'imposta", () => {
    expect(dividi([r("1", "erario", "1631", 0, 80, { mese: null, anno: 2025 }), r("2", "erario", "4731", 60, 0, { anno: 2025 })])).toEqual({ paghe: ["1631", "4731"], altri: [] });
  });
  it("il 1712 si confronta solo se il prospetto ce l'ha", () => {
    const tfr = [r("1", "erario", "1712", 90, 0, { mese: 12 })];
    expect(dividi(tfr)).toEqual({ paghe: [], altri: ["1712"] });
    expect(dividi(tfr, { "1712": 9000 })).toEqual({ paghe: ["1712"], altri: [] });
  });
  it("C10 è la stessa contribuzione di CXX", () => {
    expect(dividi([r("1", "inps", "5100", 90, 0, { causale: "C10" })])).toEqual({ paghe: ["CXX"], altri: [] });
  });
  it("il database segue lo stesso elenco di codici", () => {
    const elenco = regolaDatabase.slice(regolaDatabase.indexOf("function private.paghe_tributo_del_personale"));
    const codici = [...elenco.slice(0, elenco.indexOf("$f$;")).matchAll(/'(\d{4})'/g)].map((m) => m[1]);
    expect(codici.length).toBeGreaterThan(20);
    expect(dividi(codici.map((c, i) => r(String(i), "erario", c, 10)))).toEqual({ paghe: codici, altri: [] });
  });
});

it("INAIL: sezione, sede e anno; i codici nuovi hanno un nome", () => {
  const inail = r("1", "inail", "INAIL", 410, 0, { causale: "P", ente: "14600", mese: null });
  expect(gruppiF24([inail, ...righe]).at(-1)).toMatchObject({ nome: "INAIL", debito: 410 });
  expect(descrizioneRiga(inail)).toBe("Premi INAIL · sede 14600 · anno 2026");
  expect(descrizioneRiga(r("2", "erario", "6009", 1200))).toBe("IVA mensile · anno 2026");
  expect(descrizioneRiga(r("3", "erario", "1631", 0, 80))).toBe("Imposte rimborsate ai dipendenti con il 730 · anno 2026 · credito compensato");
});
