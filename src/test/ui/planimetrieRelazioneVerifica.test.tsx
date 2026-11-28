import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { VerifichePianta } from "@/components/planimetrie/VerifichePianta";
import { readFileSync } from "node:fs";
import { type Planimetria } from "../../../shared/planimetrie/modello";
import { verificaPianta } from "../../../shared/planimetrie/verifiche";
import { pdfVerifiche } from "@/lib/planimetrie/verifichePdf";
import { PDFDocument } from "pdf-lib";
import { bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { name: "Azienda di prova" } }) }));

it("non valuta la conformità e non esporta una relazione quando la lettura è ancora da verificare", () => {
  render(<MemoryRouter><VerifichePianta documento={bagnoDaVerificare()} titolo="Bagno" ambito="fatto" nomeStato="Com'è oggi" modifica="/pianta/modifica" /></MemoryRouter>);
  expect(screen.getByText("Verifiche in attesa del controllo del disegno")).toBeInTheDocument();
  expect(screen.queryByText(/non è un alloggio abitabile/)).not.toBeInTheDocument();
  expect(screen.queryByText(/\d+ conformi/)).not.toBeInTheDocument();
  expect(screen.getByText(/Aperture con misure documentate/)).toBeInTheDocument();
  expect(screen.getByText("Profondità: 423 oppure 421,5 cm, da verificare")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Relazione PDF" }));
  expect(within(screen.getByRole("dialog")).getByText("Profondità: 423 oppure 421,5 cm, da verificare")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Apri confronto foto e pianta" })).toHaveAttribute("href", "/pianta/modifica");
});

it("mostra 12 aperture documentate e genera la relazione senza dati antincendio o atti", async () => {
  const doc: Planimetria = JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json","utf8"));
  const stato = doc.livelli[0].fatto;
  stato.aperture.push({...stato.aperture[0],id:"porta-di-prova",muroId:"t2a",offset:20});
  for (const a of stato.aperture) {
    a.origine = "rilevata";
    if (a.tipo === "porta") a.luceNettaCm = a.larghezza - 10;
    if (a.tipo === "finestra" || a.tipo === "portafinestra") {
      a.superficieApribileMq = a.larghezza*a.altezza/20000;
      a.superficieIlluminanteMq = a.superficieApribileMq;
    }
  }
  render(<MemoryRouter><VerifichePianta documento={doc} titolo="Trilocale di prova" nomeStato="Stato di fatto" ambito="fatto" tavola="?sezione=verifica"/></MemoryRouter>);
  expect(screen.getByText(/12\/12/)).toBeInTheDocument();
  expect(screen.getByRole("link",{name:"Verifica tavola"})).toHaveAttribute("href","/?sezione=verifica");
  expect(screen.queryByText("Verifiche in attesa del controllo del disegno")).toBeNull();
  const dati = await pdfVerifiche({documento:doc,titolo:"Trilocale di prova",stato:"Stato di fatto",verifiche:verificaPianta(doc)});
  expect((await PDFDocument.load(dati)).getPageCount()).toBeGreaterThan(0);
});
