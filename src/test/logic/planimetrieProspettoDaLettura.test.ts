import { describe, expect, it } from "vitest";
import { bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import { paretiDelLocale, prospettiDelLocale, rispettoAllaParete } from "@/lib/planimetrie/prospettoInterno";
import { pareteDelFoglio, proposteDaProspetto } from "@/lib/planimetrie/prospettoDaLettura";
import { schedeMestiere } from "@/lib/planimetrie/schedeMestiere";
import { leggiLetturaProspetto } from "../../../shared/planimetrie/letturaProspetto.ts";

const lette = { distanza: true, quota: true };
const stimate = { distanza: false, quota_base: false, larghezza: false, altezza: false };
/** Il foglio di una parete da 232,5 con le quote a penna, nel formato in cui lo scrive il modello. */
const foglio = () => leggiLetturaProspetto({
  leggibile: true, titolo: "Prospetto parete mobile", rotazione_foto: 90,
  parete: { larghezza_cm: 232.5, altezza_cm: 272, altezza_rivestimento_cm: 225, misure_lette: { larghezza: true, altezza: false, altezza_rivestimento: true } },
  elementi: [
    { tipo: "mobile_lavabo", etichetta: "finitura rovere", da_spigolo: "destra", distanza_cm: 75, quota_base_cm: 0, larghezza_cm: 87, altezza_cm: 92, misure_lette: stimate },
    { tipo: "specchio", etichetta: null, da_spigolo: "destra", distanza_cm: 76, quota_base_cm: 124, larghezza_cm: 86, altezza_cm: 73, misure_lette: stimate },
    { tipo: "pensile", etichetta: "pensile", da_spigolo: "destra", distanza_cm: 12, quota_base_cm: 129, larghezza_cm: 50, altezza_cm: 62, misure_lette: stimate },
    { tipo: "wc", etichetta: null, da_spigolo: "destra", distanza_cm: 20, quota_base_cm: 0, larghezza_cm: 35, altezza_cm: 45, misure_lette: stimate },
  ],
  punti: [
    { tipo: "punto_acqua", serve: "lavabo", da_spigolo: "destra", distanza_cm: 113, quota_cm: 55, interasse_cm: 16, misure_lette: lette, nota: "16 / H55" },
    { tipo: "scarico", serve: "lavabo", da_spigolo: "destra", distanza_cm: 113, quota_cm: 48, interasse_cm: null, misure_lette: lette, nota: "H48" },
    { tipo: "presa", serve: null, da_spigolo: "sinistra", distanza_cm: 39, quota_cm: 110, interasse_cm: null, misure_lette: lette, nota: "H110" },
    { tipo: "punto_acqua", serve: "wc", da_spigolo: "destra", distanza_cm: 64, quota_cm: 135, interasse_cm: null, misure_lette: { distanza: false, quota: true }, nota: "H135" },
    { tipo: "valvola_arresto", serve: null, da_spigolo: "sinistra", distanza_cm: 400, quota_cm: 100, interasse_cm: null, misure_lette: lette, nota: null },
    { tipo: "presa", serve: null, da_spigolo: "sinistra", distanza_cm: null, quota_cm: 30, interasse_cm: null, misure_lette: lette, nota: null },
  ],
  avvisi: [], dubbi: [],
});

describe("dal prospetto letto in foto alla pianta", () => {
  const { locale, stato } = bagnoRettangolare();

  it("rileggere una lettura già normalizzata non cambia niente (il server normalizza, il browser rilegge)", () => {
    // 19/12/2026, prova dal vivo: alla seconda passata ogni misura scritta diventava «stimata», tutto con la
    // tilde, e sparivano gli avvisi su larghezza (232,5 contro 194,5) e piastrelle (H 225).
    const una = foglio();
    const due = leggiLetturaProspetto(JSON.parse(JSON.stringify(una)));
    expect(due).toEqual(una);
    expect(due.parete.origine).toEqual({ larghezza: "da_documento", altezza: "stimata", rivestimento: "da_documento" });
    expect(due.punti.find(p => p.nota === "H110")?.origine).toEqual({ x: "da_documento", quota: "da_documento" });
    expect(proposteDaProspetto(due, pareti.find(p => p.lunghezza < 200)!, locale.id).scartoLarghezzaCm).not.toBeNull();
  });
  const pareti = paretiDelLocale(locale, stato);
  const lunga = pareti.find(p => Math.abs(p.lunghezza - 232) < 0.5)!;

  it("riconosce la parete del foglio dalla lunghezza e non ne inventa una per un foglio di un altro bagno", () => {
    expect(pareteDelFoglio(foglio(), pareti)?.lunghezza).toBeCloseTo(232, 0);
    const altro = foglio(); altro.parete.larghezza_cm = 349;
    expect(pareteDelFoglio(altro, pareti)).toBeNull();
  });

  it("le distanze da destra valgono sulla parete vera; gli attacchi gemelli diventano calda e fredda", () => {
    const esito = proposteDaProspetto(foglio(), lunga, locale.id, []);
    const di = (nome: string) => esito.proposte.find(p => p.nome === nome)!;
    expect(di("Acqua calda · lavabo").u).toBe(111);
    expect(di("Acqua fredda · lavabo").u).toBe(127);
    expect(di("Scarico · lavabo")).toMatchObject({ u: 119, z: 48, stimata: false });
    expect(di("Presa")).toMatchObject({ u: 39, z: 110 });
    expect(di("Acqua fredda · wc")).toMatchObject({ u: 168, z: 135, stimata: true });
    // Ogni punto sta sul filo della parete, alla distanza detta.
    for (const p of esito.proposte.filter(x => x.elemento.tipo === "punto_acqua" || x.elemento.tipo === "presa")) {
      const r = rispettoAllaParete(lunga, p.elemento.posizione);
      expect(r.d).toBeCloseTo(0, 1);
      expect(r.u).toBeCloseTo(p.u, 1);
    }
    expect(esito.scartoLarghezzaCm).toBe(0.5);
    expect(esito.altezzaRivestimentoCm).toBe(225);
  });

  it("ciò che non si può mettere è detto, col motivo, e non entra", () => {
    const esito = proposteDaProspetto(foglio(), lunga, locale.id, []);
    expect(esito.scartati.join(" | ")).toMatch(/cade fuori dalla parete/);
    expect(esito.scartati.join(" | ")).toMatch(/manca la distanza/);
    expect(esito.scartati.join(" | ")).toMatch(/pensile: non ha un simbolo/);
    expect(esito.proposte.some(p => p.elemento.tipo === "saracinesca")).toBe(false);
  });

  it("il mobile non porta in pianta il nome della finitura; il wc già disegnato non si raddoppia", () => {
    const esito = proposteDaProspetto(foglio(), lunga, locale.id, stato.elementi);
    const mobile = esito.proposte.find(p => p.elemento.tipo === "lavabo")!;
    expect(mobile.elemento.etichetta).toBe("Mobile lavabo");
    expect(mobile.elemento).toMatchObject({ larghezza: 87, altezza: 92 });
    expect(esito.proposte.find(p => p.elemento.tipo === "wc")!.giaPresente).toBe(true);
    expect(esito.proposte.find(p => p.elemento.tipo === "specchio_parete")!.elemento).toMatchObject({ quotaDaPavimento: 124, altezza: 197 });
  });

  it("il nome commerciale del mobile resta; un oggetto sconosciuto si dice, il tipo si cerca anche nella scritta", () => {
    const l = leggiLetturaProspetto({ leggibile: true, parete: { larghezza_cm: 232 }, elementi: [
      { tipo: "mobile_lavabo", etichetta: "mobile MAREA 80", da_spigolo: "sinistra", distanza_cm: 40, larghezza_cm: 80, altezza_cm: 50, quota_base_cm: 40 },
      { tipo: "accessorio", etichetta: "specchio contenitore", da_spigolo: "sinistra", distanza_cm: 40, larghezza_cm: 80, altezza_cm: 70, quota_base_cm: 120 },
      { tipo: "altro", etichetta: "ZENIT", da_spigolo: "sinistra", distanza_cm: 150, larghezza_cm: 30 },
    ], punti: [] });
    const esito = proposteDaProspetto(l, lunga, locale.id, []);
    expect(esito.proposte.find(p => p.elemento.tipo === "lavabo")!.elemento.etichetta).toBe("Mobile lavabo · MAREA 80");
    expect(esito.proposte.some(p => p.elemento.tipo === "specchio_parete")).toBe(true);
    expect(esito.scartati.join(" | ")).toMatch(/ZENIT: non capisco che oggetto è/);
  });

  it("i punti aggiunti arrivano nelle schede dell'idraulico e dell'elettricista con le misure del foglio", () => {
    const vuoto = { ...stato, elementi: stato.elementi.filter(e => e.tipo === "doccia") };
    const esito = proposteDaProspetto(foglio(), lunga, locale.id, vuoto.elementi);
    const con = { ...vuoto, elementi: [...vuoto.elementi, ...esito.proposte.map(p => p.elemento)] };
    const testi = schedeMestiere(locale, con).voci.map(v => `${v.mestiere}: ${v.testo}`).join("\n");
    expect(testi).toMatch(/idraulico: Scarico mobile lavabo: 113 da spigolo dx, H 48/);
    expect(testi).toMatch(/elettricista: Presa: 39 da spigolo sx, H 110/);
    expect(prospettiDelLocale(locale, con).find(p => p.parete.lettera === lunga.lettera)!.punti.filter(p => !p.dedottoDa).length).toBe(5);
  });

  it("vasca, doccia e calorifero senza altezza non risultano più tutti alti 80", () => {
    const base = bagnoRettangolare();
    const el = (tipo: string, x: number, y: number) => ({ id: tipo, tipo, posizione: { x, y }, rotazione: 0, larghezza: 60, profondita: 20, origine: "stimata" as const, stato: "esistente" as const, localeId: base.locale.id });
    const s = { ...base.stato, elementi: [el("termosifone", 60, 10), el("attacco_lavatrice", 130, 5)] };
    const voci = schedeMestiere(base.locale, s).voci.map(v => `${v.mestiere}: ${v.testo}`).join("\n");
    expect(voci).toMatch(/idraulico: Attacco calorifero/);
    expect(voci).toMatch(/montatori: Calorifero 60x60: .*base a H ~15, filo superiore H ~75/);
    expect(voci).toMatch(/idraulico: Attacco acqua/);
    expect(voci).not.toMatch(/montatori: Attacco lavatrice/);
  });
});

it("non accorcia l'interasse, non taglia un mobile e non forza una quota sul soffitto", () => {
  const { locale, stato } = bagnoRettangolare();
  const parete = paretiDelLocale(locale, stato)[0];
  const l = foglio();
  l.elementi = [{ ...l.elementi[0], x_cm: 130, larghezza_cm: 60 }];
  l.punti = [{ ...l.punti[0], distanza_cm: 3, interasse_cm: 16 }, { ...l.punti[1], quota_cm: 320 }];
  const esito = proposteDaProspetto(l, parete, locale.id, []);
  expect(esito.proposte).toHaveLength(0);
  expect(esito.scartati.join(" ")).toMatch(/interasse.*320.*ingombro/);
});
