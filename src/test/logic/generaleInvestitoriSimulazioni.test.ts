// Simulazioni sulle fonti di finanziamento di una generale: centinaia di operazioni inventate
// (soci, investitori a capitale e a prestito, banche con rimborso a scadenza, a rate o con le
// vendite, movimenti veri e previsti, piano con o senza oneri, utile e perdita) e per ognuna le
// regole che non devono mai saltare: i conti tornano, nessun numero impazzisce, il capitale
// torna tutto a chi l'ha messo, l'utile diviso è l'utile dell'operazione.
import { describe, expect, it } from "vitest";
import {
  calcolaInvestitori, meseDopo, fineMese, aCapitale, aPrestito,
  type Fonte, type Movimento, type NumeriOperazione, type TipoFonte, type PianoRimborso,
} from "@/lib/orders/generali/investitoriConti";
import { MOVIMENTO_PREVISTO } from "@/lib/orders/generali/movimentiFonti";

// Generatore deterministico: le stesse simulazioni a ogni giro.
function casuale(seme: number) {
  let s = seme >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    r,
    intero: (a: number, b: number) => a + Math.floor(r() * (b - a + 1)),
    scegli: <T,>(v: readonly T[]) => v[Math.floor(r() * v.length)],
  };
}

const giorno = (mese: string, g: number) => `${mese}-${String(Math.min(28, Math.max(1, g))).padStart(2, "0")}`;

interface Caso { fonti: Fonte[]; movimenti: Movimento[]; numeri: NumeriOperazione | null; oggi: string; seme: number }

function operazione(seme: number): Caso {
  const c = casuale(seme);
  const inizio = `${c.intero(2026, 2028)}-${String(c.intero(1, 12)).padStart(2, "0")}`;
  const durata = c.intero(6, 48);
  const fine = meseDopo(inizio, durata - 1);
  const oggi = giorno(meseDopo(inizio, c.intero(-3, durata + 2)), c.intero(1, 28));
  const conPiano = c.r() > 0.1;
  const fabbisogno: { mese: string; importo: number }[] = [];
  let cumulato = 0;
  for (let i = 0; i < durata; i++) {
    cumulato += i < durata * 0.6 ? c.intero(0, 80_000) : -c.intero(0, 150_000);
    fabbisogno.push({ mese: meseDopo(inizio, i), importo: Math.max(0, cumulato) });
  }
  const capitaleMassimo = Math.max(0, ...fabbisogno.map((f) => f.importo));
  const margine = c.intero(-300_000, 900_000);
  const interessiNelPiano = c.r() > 0.6;
  const numeri: NumeriOperazione | null = conPiano
    ? {
        marginePrevisto: margine + c.intero(-50_000, 50_000),
        margineStima: margine,
        capitaleMassimo,
        meseCapitaleMassimo: fabbisogno.find((f) => f.importo === capitaleMassimo)?.mese ?? null,
        capitaleInvestitoOggi: c.intero(0, capitaleMassimo),
        inizio,
        fine,
        interessiNelPiano,
        oneriNelPiano: interessiNelPiano ? { previsto: c.intero(1_000, 40_000), stima: c.intero(1_000, 40_000) } : { previsto: 0, stima: 0 },
        oneriRealiNelPiano: interessiNelPiano ? 0 : c.intero(0, 5_000),
        fabbisogno: c.r() > 0.2 ? fabbisogno : [],
        tirProgetto: c.r() > 0.5 ? c.r() * 0.4 - 0.1 : null,
      }
    : null;

  const tipi: TipoFonte[] = ["propri", "capitale", "prestito", "banca", "finanziamento"];
  const quante = c.intero(1, 6);
  const fonti: Fonte[] = [];
  const movimenti: Movimento[] = [];
  let id = 0;
  for (let i = 0; i < quante; i++) {
    const tipo = c.scegli(tipi);
    const fid = `f${i}`;
    const impegno = c.intero(0, 400_000);
    const prestito = aPrestito(tipo);
    const dataInizio = c.r() > 0.4 ? giorno(meseDopo(inizio, c.intero(-1, Math.max(0, durata - 3))), c.intero(1, 28)) : null;
    const scadenza = prestito && c.r() > 0.2 ? giorno(meseDopo(inizio, c.intero(2, durata + 12)), c.intero(1, 28)) : null;
    fonti.push({
      id: fid, tipo, nome: `Fonte ${i}`, soggetto: "persona", clienteId: null, email: null, impegno,
      quotaUtilePct: aCapitale(tipo) && c.r() > 0.6 ? c.intero(5, 70) : null,
      tassoPct: prestito && c.r() > 0.1 ? c.intero(1, 14) : null,
      dataInizio, scadenza, nota: null, ordine: c.intero(0, 3),
      forma: null,
      speseIniziali: prestito && c.r() > 0.5 ? c.intero(0, 8_000) : 0,
      rimborso: prestito ? c.scegli<PianoRimborso>(["scadenza", "rate", "vendite"]) : "scadenza",
      ammortamentoDal: prestito && c.r() > 0.7 ? giorno(meseDopo(inizio, c.intero(1, durata)), 1) : null,
    });
    // Movimenti: versamenti (veri, futuri o previsti), qualche rimborso, utile o interessi pagati.
    let versato = 0;
    for (let k = c.intero(0, 4); k > 0; k--) {
      const importo = c.intero(1, Math.max(1, Math.round(impegno / 2)));
      const data = giorno(meseDopo(inizio, c.intero(0, durata - 1)), c.intero(1, 28));
      const previsto = c.r() > 0.75;
      movimenti.push({ id: `m${++id}`, fonteId: fid, tipo: "versamento", data, importo, nota: previsto ? MOVIMENTO_PREVISTO : null });
      if (!previsto && data <= oggi) versato += importo;
    }
    if (versato > 0 && c.r() > 0.6) {
      movimenti.push({ id: `m${++id}`, fonteId: fid, tipo: "rimborso", data: giorno(meseDopo(inizio, c.intero(1, durata)), 15), importo: c.intero(1, versato), nota: null });
    }
    if (c.r() > 0.6) {
      movimenti.push({ id: `m${++id}`, fonteId: fid, tipo: prestito ? "interessi" : "distribuzione", data: giorno(meseDopo(inizio, c.intero(0, durata)), 20), importo: c.intero(1, 20_000), nota: null });
    }
    if (prestito && c.r() > 0.7) {
      movimenti.push({ id: `m${++id}`, fonteId: fid, tipo: "spese", data: giorno(inizio, 5), importo: c.intero(100, 3_000), nota: null });
    }
  }
  return { fonti, movimenti, numeri, oggi, seme };
}

const finito = (n: number | null | undefined) => n === null || n === undefined || Number.isFinite(n);
const CASI = Array.from({ length: 400 }, (_, i) => operazione(1000 + i));

describe("simulazioni: 400 operazioni inventate", () => {
  it("nessun numero impazzisce (NaN o infinito) in nessun conto", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      const tutti: unknown[] = [];
      const raccogli = (v: unknown) => {
        if (typeof v === "number") tutti.push(v);
        else if (Array.isArray(v)) v.forEach(raccogli);
        else if (v && typeof v === "object") Object.values(v).forEach(raccogli);
      };
      raccogli({ ...c, fonti: c.fonti.map((f) => ({ ...f, fonte: null as string | null })) });
      const cattivo = tutti.find((n) => !finito(n as number));
      expect(cattivo, `seme ${caso.seme}`).toBeUndefined();
    }
  });

  it("la stima è sempre ad oggi più a finire, e il totale di chi riceve torna", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      for (const f of c.fonti) {
        for (const col of [f.capitale, f.rendimento, ...(f.spese ? [f.spese] : [])]) {
          expect(col.stima, `seme ${caso.seme}`).toBeCloseTo(col.adOggi + col.aFinire, 1);
        }
        expect(f.spettaAFine, `seme ${caso.seme} ${f.fonte.nome}`).toBeGreaterThanOrEqual(0);
      }
      expect(c.totali.spettaAFine).toBeCloseTo(c.fonti.reduce((t, f) => t + f.spettaAFine, 0), 1);
      expect(c.totali.dentro).toBeCloseTo(c.fonti.reduce((t, f) => t + f.capitaleDentro, 0), 1);
    }
  });

  it("chi presta non perde mai: interessi e spese mai negativi, e mai oltre il tasso su tutto il capitale per tutto il tempo", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      for (const f of c.fonti.filter((x) => aPrestito(x.fonte.tipo))) {
        expect(f.rendimento.aFinire, `seme ${caso.seme}`).toBeGreaterThanOrEqual(0);
        expect(f.rendimento.previsto).toBeGreaterThanOrEqual(0);
        expect(f.spese!.aFinire).toBeGreaterThanOrEqual(0);
        expect(f.interessiMaturati!).toBeGreaterThanOrEqual(0);
        const capitaleMax = Math.max(f.fonte.impegno, f.versato) + f.daUsare;
        const anni = 70; // tetto largo: l'importante è che resti un numero sensato
        expect(f.rendimento.stima - f.pagato).toBeLessThanOrEqual(capitaleMax * ((f.fonte.tassoPct ?? 0) / 100) * anni + 1);
      }
    }
  });

  it("il capitale torna tutto: per ogni fonte, i rimborsi futuri sono il capitale dentro più quello ancora da versare", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      for (const f of c.fonti) {
        const capitaleFinale = Math.max(0, f.capitaleDentro + f.daUsare);
        const rimborsi = f.proiezione.filter((p) => p.tipo === "rimborso" || p.tipo === "accollo").reduce((t, p) => t + p.importo, 0);
        if (f.capitaleDentro >= 0) expect(rimborsi, `seme ${caso.seme} ${f.fonte.nome}`).toBeCloseTo(capitaleFinale, 0);
      }
    }
  });

  it("a fine operazione, quando tutti i rimborsi sono passati, nelle fonti non resta capitale", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      // Operazione finita ma capitale non ancora restituito: è giusto che risulti ancora dentro.
      if (c.fonti.some((f) => f.capitaleDentro < 0) || caso.oggi > c.fine) continue;
      // Tranche messe a mano dopo la fine dell'operazione: dati incoerenti, li segnala l'avviso.
      if (c.fonti.some((f) => f.proiezione.some((p) => p.tipo === "versamento" && p.data > c.fine))) continue;
      const ultimo = c.composizione[c.composizione.length - 1];
      if (!ultimo) continue;
      // Resta dentro solo ciò che un rimborso programmato a mano restituisce dopo la fine.
      const dopo = c.fonti.flatMap((f) => f.proiezione).filter((p) => (p.tipo === "rimborso" || p.tipo === "accollo") && p.data > fineMese(ultimo.mese));
      expect(ultimo.capitaleDalleFonti, `seme ${caso.seme}`).toBeCloseTo(dopo.reduce((t, p) => t + p.importo, 0), 0);
    }
  });

  it("una fonte scaduta non eroga più: nessun versamento proiettato prima di oggi", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      for (const f of c.fonti) {
        const programmati = new Set((f.programmati ?? []).map((m) => m.importo));
        const nelPassato = f.proiezione.filter((p) => p.tipo === "versamento" && p.data < caso.oggi && !programmati.has(p.importo));
        expect(nelPassato, `seme ${caso.seme} ${f.fonte.nome}`).toEqual([]);
      }
    }
  });

  it("l'utile diviso è l'utile dell'operazione: quote dei soci più quella dell'azienda fanno il 100%", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      const equity = c.fonti.filter((f) => aCapitale(f.fonte.tipo));
      if (!c.haPiano) {
        expect(c.utile.stima).toBe(0);
        continue;
      }
      const quote = equity.reduce((t, f) => t + (f.quota?.stima ?? 0), 0) + c.quotaAzienda.stima;
      expect(quote, `seme ${caso.seme}`).toBeCloseTo(1, 6);
      const quotePrev = equity.reduce((t, f) => t + (f.quota?.previsto ?? 0), 0) + c.quotaAzienda.previsto;
      expect(quotePrev, `seme ${caso.seme}`).toBeCloseTo(1, 6);
      const diviso = equity.reduce((t, f) => t + f.rendimento.stima, 0) + c.utile.stima * c.quotaAzienda.stima;
      expect(diviso, `seme ${caso.seme}`).toBeCloseTo(c.utile.stima, -1);
    }
  });

  it("l'utile da dividere è il margine meno il costo del debito, mai tolto due volte", () => {
    for (const caso of CASI) {
      const c = calcolaInvestitori(caso);
      const n = caso.numeri;
      if (!n) continue;
      if (n.interessiNelPiano) {
        expect(c.utile.stima).toBe(n.margineStima);
        expect(c.utile.interessiTolti.stima).toBe(0);
      } else {
        const costo = c.costoDebito.interessi.stima + c.costoDebito.spese.stima;
        expect(c.utile.stima, `seme ${caso.seme}`).toBeCloseTo(n.margineStima - Math.max(0, costo - (n.oneriRealiNelPiano ?? 0)), 1);
      }
    }
  });

  it("i movimenti previsti non contano come veri, e gli stessi dati danno sempre lo stesso risultato", () => {
    // L'ordine delle fonti conta (chi copre prima il fabbisogno, a parità di tipo e ordine): lo fissa la
    // lettura (ordine, created_at, id). L'ordine dei movimenti invece non deve contare.
    for (const caso of CASI.slice(0, 80)) {
      const a = calcolaInvestitori(caso);
      const b = calcolaInvestitori({ ...caso, movimenti: [...caso.movimenti].reverse() });
      expect(b.totali, `seme ${caso.seme}`).toEqual(a.totali);
      expect(b.utile).toEqual(a.utile);
      for (const f of a.fonti) {
        const veri = caso.movimenti.filter((m) => m.fonteId === f.fonte.id && m.tipo === "versamento" && m.data <= caso.oggi && !m.nota);
        expect(f.versato, `seme ${caso.seme}`).toBeCloseTo(veri.reduce((t, m) => t + m.importo, 0), 2);
      }
    }
  });

  it("uno scenario a tasso più alto non abbassa mai il costo del debito, uno a debito ridotto non lo alza", () => {
    for (const caso of CASI.slice(0, 150)) {
      const base = calcolaInvestitori(caso);
      const su = calcolaInvestitori({ ...caso, scenario: { tassoPunti: 2, debitoPct: 0 }, costoDebitoBase: base.costoDebito.totale });
      expect(su.costoDebito.interessi.stima, `seme ${caso.seme}`).toBeGreaterThanOrEqual(base.costoDebito.interessi.stima - 0.01);
      if (!caso.numeri?.interessiNelPiano || base.costoDebito.totale === 0) continue;
      // Col costo già nel piano, il margine assorbe solo la differenza simulata.
      expect(su.utile.stima).toBeCloseTo(base.utile.stima - (su.costoDebito.totale - base.costoDebito.totale), 1);
    }
  });
});

describe("simulazioni fatte a mano: i numeri che un socio controllerebbe con la calcolatrice", () => {
  const f = (o: Partial<Fonte> & Pick<Fonte, "id" | "tipo">): Fonte => ({
    nome: o.id, soggetto: "persona", clienteId: null, email: null, impegno: 0, quotaUtilePct: null,
    tassoPct: null, dataInizio: null, scadenza: null, nota: null, ordine: 0, ...o,
  });
  const m = (fonteId: string, tipo: Movimento["tipo"], data: string, importo: number, i = 0): Movimento => ({ id: `${fonteId}${tipo}${data}${i}`, fonteId, tipo, data, importo, nota: null });
  const piano = (o: Partial<NumeriOperazione> = {}): NumeriOperazione => ({
    marginePrevisto: 300_000, margineStima: 300_000, capitaleMassimo: 0, meseCapitaleMassimo: null,
    capitaleInvestitoOggi: 0, inizio: "2027-01", fine: "2028-12", interessiNelPiano: false, ...o,
  });

  it("palazzina: socio 400k, investitore 200k entrato un anno dopo, banca 1M all'8% per un anno", () => {
    const fonti = [
      f({ id: "socio", tipo: "propri", impegno: 400_000 }),
      f({ id: "inv", tipo: "capitale", impegno: 200_000 }),
      f({ id: "banca", tipo: "banca", impegno: 1_000_000, tassoPct: 8, dataInizio: "2027-01-01", scadenza: "2028-01-01", speseIniziali: 10_000 }),
    ];
    const movimenti = [
      m("socio", "versamento", "2027-01-01", 400_000),
      m("inv", "versamento", "2028-01-01", 200_000),
      m("banca", "versamento", "2027-01-01", 1_000_000),
      m("banca", "rimborso", "2028-01-01", 1_000_000),
      m("banca", "interessi", "2028-01-01", 80_000),
      m("banca", "spese", "2027-01-01", 10_000),
    ];
    const c = calcolaInvestitori({ fonti, movimenti, numeri: piano(), oggi: "2028-06-30" });
    const banca = c.fonti.find((x) => x.fonte.id === "banca")!;
    // 1M × 365 giorni × 8% = 80.000 di interessi, già pagati: niente da ricevere.
    expect(banca.rendimento.stima).toBe(80_000);
    expect(banca.rendimento.aFinire).toBe(0);
    expect(banca.spettaAFine).toBe(0);
    // Utile = 300.000 − 80.000 interessi − 10.000 spese.
    expect(c.utile.stima).toBe(210_000);
    // Fine operazione 31/12/2028. Socio: 400k × 730 giorni; investitore: 200k × 365.
    const socio = c.fonti.find((x) => x.fonte.id === "socio")!;
    const inv = c.fonti.find((x) => x.fonte.id === "inv")!;
    const pesoSocio = 400_000 * 730;
    const pesoInv = 200_000 * 365;
    expect(socio.quota!.stima).toBeCloseTo(pesoSocio / (pesoSocio + pesoInv), 6);
    expect(socio.rendimento.stima + inv.rendimento.stima).toBeCloseTo(210_000, 0);
    expect(socio.rendimento.stima).toBeCloseTo(168_000, 0);
    expect(inv.rendimento.stima).toBeCloseTo(42_000, 0);
    // A fine: capitale più utile.
    expect(socio.spettaAFine).toBeCloseTo(568_000, 0);
    expect(inv.spettaAFine).toBeCloseTo(242_000, 0);
    // Investitore: 200k che diventano 242k in undici mesi (gennaio → dicembre): TIR intorno al 23%.
    expect(inv.tir!).toBeGreaterThan(0.21);
    expect(inv.tir!).toBeLessThan(0.25);
  });

  it("operazione in perdita: i soci la dividono, chi presta riceve comunque capitale e interessi", () => {
    const fonti = [
      f({ id: "a", tipo: "propri", impegno: 100_000 }),
      f({ id: "b", tipo: "capitale", impegno: 100_000 }),
      f({ id: "p", tipo: "prestito", impegno: 50_000, tassoPct: 10, dataInizio: "2027-01-01", scadenza: "2028-01-01" }),
    ];
    const movimenti = [m("a", "versamento", "2027-01-01", 100_000), m("b", "versamento", "2027-01-01", 100_000), m("p", "versamento", "2027-01-01", 50_000)];
    const c = calcolaInvestitori({ fonti, movimenti, numeri: piano({ margineStima: -60_000, marginePrevisto: 100_000, fine: "2027-12" }), oggi: "2027-06-01" });
    const p = c.fonti.find((x) => x.fonte.id === "p")!;
    expect(p.rendimento.stima).toBe(5_000);
    expect(p.spettaAFine).toBe(55_000);
    // Perdita: −60.000 − 5.000 di interessi, metà a testa.
    expect(c.utile.stima).toBe(-65_000);
    const a = c.fonti.find((x) => x.fonte.id === "a")!;
    expect(a.rendimento.stima).toBeCloseTo(-32_500, 0);
    expect(a.spettaAFine).toBeCloseTo(67_500, 0);
    expect(a.tir!).toBeLessThan(0);
  });

  it("finanziamento scaduto con una parte mai erogata: niente interessi su quella parte, e un avviso", () => {
    const fonti = [f({ id: "b", nome: "Banca X", tipo: "banca", impegno: 100_000, tassoPct: 10, dataInizio: "2027-01-01", scadenza: "2027-12-31" })];
    const c = calcolaInvestitori({ fonti, movimenti: [m("b", "versamento", "2027-01-01", 60_000)], numeri: piano({ fine: "2028-12" }), oggi: "2028-03-01" });
    const b = c.fonti[0];
    expect(b.daUsare).toBe(0);
    expect(b.rendimento.stima).toBeCloseTo(60_000 * 0.1 * 364 / 365, 0);
    expect(c.avvisi.join(" ")).toContain("Banca X: è scaduto il 31/12/2027 e 40.000");
  });

  it("perdita oltre il capitale: chi sta a capitale non riceve meno di zero", () => {
    const fonti = [f({ id: "a", tipo: "propri", impegno: 10_000 })];
    const c = calcolaInvestitori({ fonti, movimenti: [m("a", "versamento", "2027-01-01", 10_000)], numeri: piano({ margineStima: -50_000 }), oggi: "2027-06-01" });
    expect(c.fonti[0].spettaAFine).toBe(0);
  });

  it("mutuo a rate: gli interessi scendono col capitale, circa la metà del rimborso a scadenza", () => {
    const base = { id: "b", tipo: "banca" as const, impegno: 120_000, tassoPct: 6, dataInizio: "2027-01-01", scadenza: "2027-12-31" };
    const mov = [m("b", "versamento", "2027-01-01", 120_000)];
    const scad = calcolaInvestitori({ fonti: [f({ ...base, rimborso: "scadenza" })], movimenti: mov, numeri: piano({ fine: "2027-12" }), oggi: "2027-01-02" }).fonti[0];
    const rate = calcolaInvestitori({ fonti: [f({ ...base, rimborso: "rate" })], movimenti: mov, numeri: piano({ fine: "2027-12" }), oggi: "2027-01-02" }).fonti[0];
    expect(scad.rendimento.stima).toBeCloseTo(120_000 * 0.06 * 364 / 365, 0);
    expect(rate.rendimento.stima / scad.rendimento.stima).toBeGreaterThan(0.45);
    expect(rate.rendimento.stima / scad.rendimento.stima).toBeLessThan(0.6);
    const quote = rate.proiezione.filter((p) => p.tipo === "rimborso");
    expect(quote).toHaveLength(12);
    expect(quote.reduce((t, p) => t + p.importo, 0)).toBeCloseTo(120_000, 2);
  });

  it("quota fissa del 30% a un investitore, il resto pro quota al socio", () => {
    const fonti = [
      f({ id: "s", tipo: "propri", impegno: 500_000 }),
      f({ id: "i", tipo: "capitale", impegno: 50_000, quotaUtilePct: 30 }),
    ];
    const c = calcolaInvestitori({ fonti, movimenti: [m("s", "versamento", "2027-01-01", 500_000), m("i", "versamento", "2027-01-01", 50_000)], numeri: piano(), oggi: "2027-03-01" });
    expect(c.fonti.find((x) => x.fonte.id === "i")!.rendimento.stima).toBe(90_000);
    expect(c.fonti.find((x) => x.fonte.id === "s")!.rendimento.stima).toBe(210_000);
  });

  it("l'utile già distribuito in anticipo resta «ad oggi» e il resto è «a finire»", () => {
    const fonti = [f({ id: "s", tipo: "propri", impegno: 100_000 })];
    const movimenti = [m("s", "versamento", "2027-01-01", 100_000), m("s", "distribuzione", "2027-06-01", 40_000)];
    const c = calcolaInvestitori({ fonti, movimenti, numeri: piano({ margineStima: 100_000 }), oggi: "2027-07-01" }).fonti[0];
    expect(c.rendimento).toEqual({ previsto: 300_000, adOggi: 40_000, aFinire: 60_000, stima: 100_000 });
    expect(c.spettaAFine).toBe(160_000);
  });
});
