import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";
import { ARREDI_PRODUTTORI } from "../../../shared/planimetrie/arrediProduttori";

const pixel = () => new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4d0AAAAASUVORK5CYII=", "base64"));
// La pagina PDF e le annotazioni sono reali; questo test non valida il render3D.
vi.mock("@/components/planimetrie/tred/fotogramma", () => ({ catturaVistaProgetto: async () => new NodeBlob([pixel()], { type: "image/png" }) }));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({ pngDaSvg: async () => new NodeBlob([pixel()], { type: "image/png" }) }));
import { esportaFascicolo } from "@/lib/planimetrie/fascicoloPdf";
afterEach(() => vi.unstubAllGlobals());

it("l’abaco del PDF collega la scheda ufficiale dei modelli importati", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoDaVerificare();
  delete documento.letturaDocumento;
  const stato = documento.livelli[0].fatto;
  stato.elementi = ARREDI_PRODUTTORI.map((m, i) => ({ id: m.id, tipo: m.tipo, modello: m.id,
    posizione: { x: 100 + i * 100, y: 100 }, origine: "da_documento", stato: "esistente", rotazione: 0, ...m.misure, localeId: stato.locali[0].id }));
  const risultato = await esportaFascicolo({ documento, titolo: "Verifica fonti modelli", versione: 1, ambito: "fatto", renders: [], cartiglio: { azienda: { nome: "Verifica locale" } } });
  const pdf = await PDFDocument.load(risultato.dati);
  const links = pdf.getPages().flatMap(p => {
    const annotations = p.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    return annotations?.asArray().flatMap(ref => {
      const a = pdf.context.lookup(ref, PDFDict).lookupMaybe(PDFName.of("A"), PDFDict);
      const uri = a?.lookupMaybe(PDFName.of("URI"), PDFString);
      return uri ? [uri.decodeText()] : [];
    }) ?? [];
  });
  for (const m of ARREDI_PRODUTTORI) expect(links).toContain(m.schedaModello);
});
