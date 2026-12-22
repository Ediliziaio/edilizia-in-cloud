import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Buffer } from "node:buffer";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { bagnoAElle, bagnoObliquo, bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import { esportaSchedeMestiere } from "@/lib/planimetrie/schedeMestierePdf";

beforeAll(() => vi.stubGlobal("Uint8Array", Object.getPrototypeOf(Buffer.prototype).constructor));
afterAll(() => vi.unstubAllGlobals());

const cartiglio = {
  azienda: { nome: "Impresa di prova srl", indirizzo: "Via Roma 1, Milano", telefono: "02 000000" },
  cliente: "Cliente di prova", indirizzoCantiere: "Via dei Mille 10", data: "2026-12-18",
};

async function leggi(dati: Uint8Array) {
  const task = getDocument({ data: dati, useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const pagine: Array<{ testo: string; larghezza: number; altezza: number }> = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const pagina = await pdf.getPage(i), vista = pagina.getViewport({ scale: 1 });
      const testo = (await pagina.getTextContent()).items.flatMap(x => "str" in x ? [x.str] : []).join(" ");
      pagine.push({ testo, larghezza: vista.width, altezza: vista.height });
    }
    return pagine;
  } finally { await task.destroy(); }
}

describe("fascicolo delle schede per mestiere (PDF vero)", () => {
  it("bagno 167x232: copertina, pianta, prospetti e una scheda per mestiere e zona, in A4 orizzontale", async () => {
    const { locale, stato } = bagnoRettangolare();
    const esito = await esportaSchedeMestiere({
      locale, stato, cartiglio,
      note: { idraulico: "Miscelatore doccia a incasso: vedere la scheda allegata.", muratore: "Muretto doccia: rispettare H 120 finito." },
    });
    expect(esito.avvisi).toEqual([]);
    const pagine = await leggi(esito.dati);
    expect(pagine).toHaveLength(esito.pagine);
    expect(esito.tavole).toHaveLength(esito.pagine);
    // Copertina + elenco per mestiere + pianta + 4 pareti attrezzate + 14 schede.
    expect(esito.pagine).toBe(20); // la doccia ad angolo è una sola voce dei montatori
    for (const p of pagine) {
      expect(p.larghezza).toBeCloseTo(297 * 72 / 25.4, 0);
      expect(p.altezza).toBeCloseTo(210 * 72 / 25.4, 0);
      expect(p.testo).toContain("Impresa di prova srl");
    }
    expect(pagine[0].testo).toContain("Bagno");
    expect(pagine[0].testo).toContain("Cliente di prova");
    // L'elenco puntuale, per intero, con una riga da spuntare per attacco.
    expect(esito.tavole[1]).toBe("Elenco per mestiere");
    const elenco = pagine[1].testo.replace(/\s+/g, " ");
    expect(elenco).toContain("4 attacchi acqua fredda");
    expect(elenco).toContain("lavabo (D) a 89,5 da spigolo sx, H 55");
    expect(elenco).toContain("1 presa");
    expect(elenco).toContain("Pavimento: 3,87 m²");
    expect(pagine[2].testo).toContain("PIANTA");
    expect(pagine[2].testo).toMatch(/Parete A: 167 x 281/);
    expect(pagine[2].testo).toContain("72,5");

    const pagina = (titolo: string) => pagine[esito.tavole.indexOf(titolo)];
    const idraulico = pagina("Zona lavabo - Idraulico").testo;
    expect(idraulico).toContain("IDRAULICO");
    expect(idraulico).toContain("Acqua fredda lavabo: 89,5 da spigolo sx, H 55");
    expect(idraulico).toContain("NOTE IDRAULICO");
    expect(idraulico).toContain("Miscelatore doccia a incasso");
    expect(idraulico).not.toContain("Presa: 27 da spigolo sx");
    expect(idraulico).toContain("misura stimata");

    expect(pagina("Zona lavabo - Elettricista").testo).toContain("Presa: 27 da spigolo sx, H 110");
    expect(pagina("Pianta - Muratore").testo).toContain("Muretto da costruire: lunghezza 80, H 120, spessore 10");
    // Il richiamo è scritto anche sul disegno, come nelle schede fatte a mano.
    expect(pagina("Pianta - Muratore").testo).toContain("MURETTO DA COSTRUIRE H 120 SP 10");
    expect(pagina("Zona doccia e sanitari - Piastrellista").testo).toContain("RIVESTIMENTO DOCCIA H 240 · 60x120 ORIZZONTALE");
    expect(pagina("Pianta - Piastrellista").testo).toContain("PAVIMENTO · 60x120 VERTICALE");
    expect(pagina("Pianta - Muratore").testo).toContain("Muretto doccia: rispettare H 120 finito.");
    const piastrellista = pagina("Zona doccia e sanitari - Piastrellista").testo.replace(/\s+/g, " ");
    expect(piastrellista).toContain("2,16 m² netti");
    expect(piastrellista).toContain("formato 60x120 cm");
    expect(piastrellista).toContain("fuga 2 mm");
    expect(pagina("Pianta - Piastrellista").testo).toContain("Pavimento: 3,87 m²");
    expect(pagina("Zona lavabo - Montatori").testo.replace(/\s+/g, " ")).toContain("Specchio 70x80: asse a 82 da spigolo sx, base a H 110");
    // Senza note il riquadro c'è lo stesso: si compila a penna.
    expect(pagina("Zona lavabo - Montatori").testo).toContain("NOTE MONTATORI");
  });

  it("mestieri accorpati e scelti: meno tavole, ognuno col suo elenco", async () => {
    const { locale, stato } = bagnoRettangolare();
    const esito = await esportaSchedeMestiere({ locale, stato, cartiglio, mestieri: ["idraulico", "elettricista"], accorpa: [["idraulico", "elettricista"]] });
    expect(esito.tavole.some(t => /Muratore|Piastrellista|Montatori/.test(t))).toBe(false);
    const pagine = await leggi(esito.dati);
    const insieme = pagine.find(p => p.testo.includes("Acqua fredda lavabo") && p.testo.includes("Presa: 27 da spigolo sx"));
    expect(insieme).toBeTruthy();
  });

  it("accoda le schede prodotto in PDF e segnala quelle illeggibili senza fermarsi", async () => {
    const { locale, stato } = bagnoObliquo();
    const allegato = await PDFDocument.create();
    allegato.addPage([400, 500]); allegato.addPage([400, 500]);
    const senza = await esportaSchedeMestiere({ locale, stato, cartiglio });
    const con = await esportaSchedeMestiere({
      locale, stato, cartiglio,
      allegati: [{ nome: "scheda-miscelatore.pdf", dati: await allegato.save() }, { nome: "rotto.pdf", dati: new Uint8Array([1, 2, 3]) }],
    });
    expect(con.pagine).toBe(senza.pagine + 2);
    expect(con.avvisi).toHaveLength(1);
    expect(con.avvisi[0]).toContain("rotto.pdf");
    const pagine = await leggi(con.dati);
    expect(pagine.at(-1)!.larghezza).toBeCloseTo(400, 0);
    expect(pagine[2].testo).toContain("obliqua");
  });

  it("stanza a L: sei pareti in pianta e schede senza errori", async () => {
    const { locale, stato } = bagnoAElle();
    const esito = await esportaSchedeMestiere({ locale, stato, cartiglio, pareti: "tutte" });
    const pagine = await leggi(esito.dati);
    expect(pagine[2].testo).toMatch(/Parete F: 150 x 270/);
    expect(esito.tavole.filter(t => /^Parete [A-F]$|^Zona .*(?<! - \w+)$/.test(t)).length).toBeGreaterThanOrEqual(6);
    expect(esito.tavole).toContain("Zona doccia (parete B) - Idraulico");
  });
});

it("nel PDF le altezze standard si distinguono da quelle rilevate", async () => {
  const { locale, stato } = bagnoRettangolare();
  const lavabo = stato.elementi.find(e => e.id === "lavabo")!;
  delete lavabo.altezza;
  const wc = stato.elementi.find(e => e.id === "wc")!;
  wc.quotaDaPavimento = 10;
  const pdf = await esportaSchedeMestiere({ locale, stato, cartiglio });
  const testo = (await leggi(pdf.dati)).map(p => p.testo).join(" ").replace(/\s+/g, " ");
  expect(testo).toMatch(/filo superiore H ~85/);
  expect(testo).toMatch(/filo superiore H 42/);
}, 30000);

it("le note lunghe proseguono in appendice senza perdere l'ultima riga", async () => {
  const { locale, stato } = bagnoRettangolare();
  const note = { idraulico: Array.from({ length: 65 }, (_, i) => "Verifica scarico " + (i + 1)).join("\n") };
  const pdf = await esportaSchedeMestiere({ locale, stato, cartiglio, note, mestieri: ["idraulico"] });
  const pagine = await leggi(pdf.dati);
  const appendici = pagine.filter((_, i) => pdf.tavole[i].startsWith("Appendice - Note"));
  expect(appendici.length).toBeGreaterThan(1);
  expect(appendici.at(-1)?.testo).toContain("Verifica scarico 65");
  expect(appendici.map(p => p.testo).join(" ").match(/Verifica scarico/g)).toHaveLength(65);
}, 30000);

it("prepara anche la combinazione idraulico e muratore con tutte le pareti", async () => {
  const { locale, stato } = bagnoRettangolare();
  const pdf = await esportaSchedeMestiere({ locale, stato, cartiglio, accorpa: [["idraulico", "muratore"]], pareti: "tutte" });
  expect(pdf.tavole.some(t => /Idraulico e Muratore/.test(t))).toBe(true);
  expect(pdf.tavole.some(t => /Elettricista/.test(t))).toBe(true);
  expect(pdf.tavole.some(t => /Idraulico e Elettricista/.test(t))).toBe(false);
}, 30000);
