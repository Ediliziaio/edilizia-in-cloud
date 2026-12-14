import { it, expect } from "vitest";
import {
  verificaInvio,
  verificaPagina,
  verificaPagine,
} from "@/lib/preventivi/verificaOfferta";
import { serramentiRoomSummary } from "@/lib/moduli-vendita/serramentiRoomSummary";
it("riconosce segnaposti e dati incerti nel testo PDF", async () => {
  expect(
    verificaPagina("Tempi da concordare. Immagine illustrativa. {{titolo}}"),
  ).toHaveLength(3);
  const esito = await verificaPagine({
    numPages: 2,
    getPage: async (i) => ({
      getTextContent: async () => ({
        items: [
          {
            str:
              i === 1
                ? "Scheda dettagliata della struttura in copertura"
                : "NaN",
          },
        ],
      }),
    }),
  });
  expect(esito.map((p) => p.pagina)).toEqual([2]);
});
it("segnala incoerenze prima dell'invio", () => {
  const dati = { clientName: "Anna", subtotal: 100, vatAmount: 22, total: 122 };
  expect(verificaInvio(dati, "anna@example.org")).toEqual([]);
  expect(
    verificaInvio(
      { ...dati, total: NaN, validityDays: -2, clientName: " " },
      "manca",
    ),
  ).toHaveLength(4);
});
it("conserva indicazioni di posa e finitura per ciascun vano", () => {
  const righe = [
    {
      ambiente: "Sala",
      tipologia_label: "Finestra",
      quantita: 2,
      posa_esclusa: true,
      colore_esterno: "Rovere",
      vetro: "Doppio",
    },
  ];
  const label = serramentiRoomSummary(righe as never)[0].products[0].label;
  expect(label).toMatch(/Rovere.*Doppio.*Solo fornitura/);
});

it("ritaglia nel perimetro originale e mantiene le proporzioni", async () => {
  const { areaRitaglio } =
    await import("@/components/preventivi/RitaglioFotoStudio");
  for (const ratio of [16 / 9, 4 / 3, 1, 210 / 297])
    for (const x of [0, 50, 100]) {
      const a = areaRitaglio(500, 1200, ratio, 1.3, x, 100 - x);
      expect(a.left + a.width).toBeLessThanOrEqual(500.001);
      expect(a.top + a.height).toBeLessThanOrEqual(1200.001);
      expect(a.width / a.height).toBeCloseTo(ratio);
    }
});
it("l'estratto omette le altre pagine e rifiuta indici non validi", async () => {
  const { PDFDocument } = await import("pdf-lib");
  const { estrattoStudio } = await import("@/lib/preventivi/estrattoStudio");
  const doc = await PDFDocument.create();
  for (const w of [400, 500, 600])
    doc.addPage([w, 800]).drawText("Pagina di esempio");
  const bytes = await doc.save();
  await expect(estrattoStudio(bytes, [4])).rejects.toThrow("Pagine non valide");
  const breve = await PDFDocument.load(await estrattoStudio(bytes, [3, 1, 3]));
  expect(breve.getPages().map((p) => p.getHeight())).toEqual([800,800]);
  expect(breve.getPages().map((p) => p.getWidth())).toEqual([400, 600]);
});

it("preseleziona soltanto pagine reali e riunisce i capitoli sullo stesso foglio", async () => {
  const { proposteEstratto } = await import("@/lib/preventivi/pagineEstratto");
  const m: Record<string, number> = {
    comeFunziona: 2,
    compreso: 5,
    investimento: 5,
    tempi: 7,
    chiusura: 8,
    garanzie: 6,
  };
  const suggerite = await proposteEstratto({
    numPages: 10,
    getDestination: async (id) => [m[id.split(".").at(-1)!]],
  });
  expect(suggerite.rapida).toEqual([1, 3, 6]);
  expect(suggerite.commerciale).toEqual([1, 3, 6, 8, 9]);
  expect(suggerite.premium).toEqual([1, 3, 6, 7, 8, 9]);
});
