// @vitest-environment node
/** «Tutto, ma proprio tutto»: gli zip si aprono davvero e un passo interrotto non perde niente. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 as crcNode } from "node:zlib";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { crc32, inPezzi, nomePulito, TestoCompresso, ZipSemplice } from "../../../supabase/functions/_shared/zipSemplice";
import {
  faiUnPasso, LIMITE_STORAGE, PEZZO, percorsoNelloZip, type Blocco, type EsitoElenco, type Lavoro, type Mancante, type Parte, type Preso, type Rete, type VoceFile,
} from "../../../supabase/functions/_shared/esportaTutto";

const b = (t: string) => new TextEncoder().encode(t);
const t = (x: Uint8Array) => new TextDecoder().decode(x);
const unisci = (p: Uint8Array[]) => new Uint8Array(Buffer.concat(p));
const AZIENDA = "d2000000-0000-4000-a000-000000000002";

describe("zip", () => {
  it("il CRC è quello vero, intero e a pezzi", () => {
    const x = new Uint8Array(100_003).map((_, i) => (i * 31) & 255);
    if (typeof crcNode === "function") expect(crc32(x)).toBe(crcNode(x));
    expect(crc32(b("123456789"))).toBe(0xcbf43926);
    expect(crc32(x.subarray(777), crc32(x.subarray(0, 777)))).toBe(crc32(x));
  });

  it("si apre con unzip, con accenti, doppioni e testo compresso", async () => {
    const zip = new ZipSemplice(new Date(2026, 11, 22, 10, 30));
    zip.aggiungi("Commesse/Città è/foto.jpg", b("uno"));
    expect(zip.aggiungi("Commesse/Città è/FOTO.jpg", b("due"))).toBe("Commesse/Città è/FOTO (2).jpg");
    const testo = new TestoCompresso();
    for (let i = 0; i < 20; i++) await testo.scrivi(`riga ${i};perché\r\n`.repeat(100));
    zip.aggiungi("Dati/costi.csv", await testo.chiudi());
    const pezzi = zip.chiudi();
    const intero = unisci(pezzi);
    expect(intero.length).toBe(zip.byte);
    expect(unisci([...inPezzi(pezzi, 1000)])).toEqual(intero);
    expect([...inPezzi(pezzi, 1000)].slice(0, -1).every((p) => p.length === 1000)).toBe(true);
    const aperto = unzipSync(intero);
    expect(t(aperto["Commesse/Città è/foto.jpg"])).toBe("uno");
    expect(t(aperto["Dati/costi.csv"]).split("\r\n")).toHaveLength(2001);
    const cartella = mkdtempSync(join(tmpdir(), "zip-"));
    try {
      writeFileSync(join(cartella, "a.zip"), intero);
      expect(execFileSync("unzip", ["-t", join(cartella, "a.zip")]).toString()).toContain("No errors");
    } finally { rmSync(cartella, { recursive: true }); }
  });

  it("nessun nome esce dalla cartella o rompe Windows", () => {
    expect(nomePulito("../../etc/a:b?.pdf")).toBe("etc/a_b_.pdf");
    expect(nomePulito("/a/./b. ")).toBe("a/b");
  });
});

it("i file di commessa vanno sotto il suo codice, gli altri per argomento", () => {
  const commessa = "11111111-1111-4111-8111-111111111111";
  expect(percorsoNelloZip({ bucket: "order-files", nome: `orders/${commessa}/a.pdf`, commessa: "COM-1 - Rossi/Bianchi" }, AZIENDA)).toBe("Commesse/COM-1 - Rossi-Bianchi/order-files/a.pdf");
  expect(percorsoNelloZip({ bucket: "documenti-fiscali", nome: `${AZIENDA}/2026/f.pdf`, commessa: null }, AZIENDA)).toBe("Fatture e contabilità/documenti-fiscali/2026/f.pdf");
  expect(percorsoNelloZip({ bucket: "boh", nome: `${AZIENDA}/f.pdf`, commessa: null }, AZIENDA)).toBe("Altri documenti/boh/f.pdf");
});

/** Un server finto: tabelle, file, e la possibilità di far morire un passo. */
function server(tabelle: Record<string, string[]>, file: Array<VoceFile & { corpo?: Uint8Array }>) {
  const s = {
    lavoro: {} as Partial<Lavoro>, parti: [] as Parte[], esiti: {} as Record<string, EsitoElenco>, mancanti: [] as Mancante[],
    attesi: null as number | null, pronta: false, zip: new Map<string, Uint8Array>(), muoriAlSalva: 0,
    carichi: new Map<string, { percorso: string; pezzi: Uint8Array[]; byte: number }>(), stati: new Map<string, Uint8Array>(), ora: 0, passoOra: 0, limiti: [] as number[],
    bloccoRotto: null as string | null, troppoGrandeOltre: Infinity,
  };
  const ordinati = [...file].sort((x, y) => (x.chiave < y.chiave ? -1 : 1));
  const rete: Rete = {
    adesso: () => (s.ora += s.passoOra),
    async blocco(tabella, dopo, limite): Promise<Blocco> {
      if (tabella === s.bloccoRotto) throw new Error("statement timeout");
      if (limite > s.troppoGrandeOltre) throw new Error("troppo");
      s.limiti.push(limite);
      const da = dopo === null ? 0 : Number(dopo);
      const righe = tabelle[tabella].slice(da, da + limite);
      return { testo: righe.map((r) => `${r}\r\n`).join(""), n: righe.length, finito: da + righe.length >= tabelle[tabella].length, ultimo: String(da + righe.length), testa: "nome", attese: dopo === null ? tabelle[tabella].length : null };
    },
    async contaFile() { s.attesi = file.length; return file.length; },
    async elencoFile(dopo, limite) { return ordinati.filter((f) => dopo === null || f.chiave > dopo).slice(0, limite); },
    async scarica(bucket, nome) {
      const f = file.find((x) => x.bucket === bucket && x.nome === nome);
      if (!f?.corpo) throw new Error("non letto (404)");
      return f.corpo;
    },
    async apriCarico(percorso) { const c = `c${s.carichi.size}`; s.carichi.set(c, { percorso, pezzi: [], byte: 0 }); return c; },
    async spedisci(carico, da, pezzo, totale) {
      const c = s.carichi.get(carico)!;
      if (da !== c.byte) throw new Error("409 posizione sbagliata");
      if (totale === null && pezzo.length !== PEZZO) throw new Error("pezzo non da 6 MB");
      c.pezzi.push(pezzo.slice()); c.byte += pezzo.length;
      if (c.byte > LIMITE_STORAGE) throw new Error("413 upload's size exceeded");
      if (totale !== null) { if (c.byte !== totale) throw new Error("misura sbagliata"); s.zip.set(c.percorso, unisci(c.pezzi)); }
    },
    async spediti(carico) { return s.carichi.get(carico)?.byte ?? null; },
    async scriviStato(percorso, dati) { (percorso.endsWith(".zip") ? s.zip : s.stati).set(percorso, dati.slice()); },
    async leggiStato(percorso) { return s.stati.get(percorso)!; },
    async salva(lavoro, parte, tab, mancanti, finita) {
      if (s.muoriAlSalva > 0 && --s.muoriAlSalva === 0) throw new Error("worker spento");
      s.lavoro = structuredClone(lavoro); if (parte) s.parti.push(parte);
      Object.assign(s.esiti, tab); s.mancanti.push(...mancanti); s.pronta = finita;
      return true;
    },
  };
  const preso = (): Preso => ({
    presa: "p", company_id: AZIENDA, azienda: "Demo", creata_il: "2026-12-22T10:00:00Z", lavoro: s.lavoro, tabelle: Object.keys(tabelle),
    esiti: s.esiti, mancanti: s.mancanti.length, file_attesi: s.attesi,
  });
  const fino = async () => { for (let i = 0; i < 400; i++) {
    try { if (await faiUnPasso(preso(), "e1", rete) !== "continua") return i + 1; } catch (e) { if (!/spento/.test(String(e))) throw e; }
  } throw new Error("non finisce"); };
  const tutti = () => Object.assign({}, ...s.parti.map((p) => unzipSync(s.zip.get(p.percorso)!))) as Record<string, Uint8Array>;
  return { s, rete, preso, fino, tutti };
}
const voce = (nome: string, corpo?: Uint8Array, byte = corpo?.length ?? 10): VoceFile & { corpo?: Uint8Array } =>
  ({ chiave: `boh/${AZIENDA}/${nome}`, bucket: "boh", nome: `${AZIENDA}/${nome}`, byte, commessa: null, corpo });

describe("il giro completo", () => {
  it("esce ogni riga e ogni file, e quello che manca è scritto", async () => {
    const righe = Array.from({ length: 5000 }, (_, i) => `r${i}`);
    const g = server({ costi: righe, vuota: [], mezzi: ["furgone"] }, [voce("a.pdf", b("A")), voce("b.pdf"), voce("c.pdf", b("C"))]);
    await g.fino();
    expect(g.s.pronta).toBe(true);
    const f = g.tutti();
    expect(t(f["Dati/costi.csv"]).trim().split("\r\n").slice(1)).toEqual(righe);
    expect(Object.keys(f).some((n) => n.includes("vuota"))).toBe(false);
    expect(t(f["Altri documenti/boh/a.pdf"])).toBe("A");
    expect(g.s.mancanti).toEqual([{ file: `boh/${AZIENDA}/b.pdf`, motivo: "non letto (404)" }]);
    expect(t(f["LEGGIMI.txt"])).toContain("File: 2 su 3.");
    expect(t(f["Riepilogo elenchi.csv"])).toContain("costi;5000;5000;");
    expect(g.s.parti.map((p) => p.nome)).toEqual(["Dati 1.zip", "File 1.zip", "Leggimi.zip"]);
  });

  it("un file contato e mai arrivato non sparisce in silenzio", async () => {
    const g = server({ costi: ["x"] }, [voce("a.pdf", b("A")), voce("c.pdf", b("C"))]);
    g.s.attesi = 29;
    await g.fino();
    expect(t(g.tutti()["LEGGIMI.txt"])).toContain("File: 2 su 29.");
    expect(g.s.mancanti).toEqual([{ file: "27 file", motivo: "contati all'inizio e non più trovati" }]);
  });

  it("quando il tempo finisce si riparte dal punto giusto, senza righe doppie", async () => {
    const righe = Array.from({ length: 20_000 }, (_, i) => `r${i}`);
    const g = server({ costi: righe }, []);
    g.s.passoOra = 8_000;
    expect(await g.fino()).toBeGreaterThan(3);
    const f = g.tutti();
    const uscite = Object.keys(f).filter((n) => n.startsWith("Dati/")).flatMap((n) => t(f[n]).trim().split("\r\n").slice(1));
    expect(new Set(uscite).size).toBe(20_000);
    expect(uscite).toHaveLength(20_000);
    expect(g.s.esiti.costi).toEqual({ attese: 20_000, righe: 20_000 });
    expect(g.s.parti.map((x) => x.nome)).toEqual(["Dati 1.zip", "Leggimi.zip"]);
  });

  it("un passo morto prima di salvare si rifà uguale", async () => {
    const g = server({ costi: ["x", "y"] }, [voce("a.pdf", b("A"))]);
    g.s.muoriAlSalva = 1;
    await expect(faiUnPasso(g.preso(), "e1", g.rete)).rejects.toThrow();
    await g.fino();
    expect(g.s.esiti.costi).toEqual({ attese: 2, righe: 2 });
    expect(g.s.parti).toHaveLength(3);
  });

  it("tanti passi, pochi zip: lo stesso zip cresce, uno enorme si segnala senza scaricarlo", async () => {
    const foto = Array.from({ length: 24 }, (_, i) => { const x = new Uint8Array(10_000_000 + i); x[i] = 9; return voce(`${String(i).padStart(2, "0")}.jpg`, x); });
    const g = server({ costi: ["x"] }, [...foto, voce("video.mp4", undefined, 500_000_000)]);
    expect(await g.fino()).toBeGreaterThan(4);
    const zipFile = g.s.parti.filter((p) => p.tipo === "file");
    expect(zipFile).toHaveLength(6);
    const f = g.tutti();
    for (const v of foto) expect(crc32(f[`Altri documenti/boh/${v.nome.split("/")[1]}`])).toBe(crc32(v.corpo!));
    expect(t(f["Elenco file 1.csv"]).trim().split("\r\n")).toHaveLength(zipFile[0].quanti + 1);
    expect(g.s.mancanti).toEqual([{ file: `boh/${AZIENDA}/video.mp4`, motivo: "troppo grande per l'archivio" }]);
  }, 30_000);

  it.each([2, 3, 4, 5])("morto al salvataggio numero %i, dopo aver spedito: niente doppioni e niente buchi", async (n) => {
    const righe = Array.from({ length: 30_000 }, (_, i) => `r${i}${"x".repeat(900)}`);
    const foto = Array.from({ length: 12 }, (_, i) => voce(`${String(i).padStart(2, "0")}.jpg`, new Uint8Array(10_000_000 + i)));
    const g = server({ costi: righe, mezzi: ["furgone"] }, [...foto, voce("zz.pdf")]);
    g.s.muoriAlSalva = n;
    await g.fino();
    const f = g.tutti();
    const uscite = Object.keys(f).filter((k) => k.startsWith("Dati/costi")).flatMap((k) => t(f[k]).trim().split("\r\n").slice(1));
    expect(uscite).toHaveLength(30_000);
    expect(new Set(uscite).size).toBe(30_000);
    expect(g.s.esiti).toEqual({ costi: { attese: 30_000, righe: 30_000 }, mezzi: { attese: 1, righe: 1 } });
    expect(Object.keys(f).filter((k) => k.endsWith(".jpg"))).toHaveLength(12);
    expect(g.s.mancanti).toHaveLength(1);
  }, 30_000);

  it("un blocco troppo pesante si rilegge più piccolo; un elenco rotto non ferma gli altri", async () => {
    const g = server({ a: Array.from({ length: 900 }, (_, i) => `${i}`), rotta: ["x"], z: ["ultimo"] }, []);
    g.s.troppoGrandeOltre = 100; g.s.bloccoRotto = "rotta";
    await g.fino();
    expect(g.s.esiti.a.righe).toBe(900);
    expect(g.s.esiti.z.righe).toBe(1);
    expect(g.s.esiti.rotta.errore).toContain("timeout");
    expect(t(g.tutti()["LEGGIMI.txt"])).toContain("Elenchi incompleti");
  });
});

it("la funzione fa da sé il controllo di chi chiama", () => {
  expect(readFileSync("supabase/config.toml", "utf8")).toContain("[functions.esporta-tutto]\nverify_jwt = false");
});
