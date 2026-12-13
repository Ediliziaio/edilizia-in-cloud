/**
 * «Prova il modulo» (lotto 7): l'anteprima si apre, mostra il telefono e il PDF, e non scrive niente —
 * nessun client Supabase è raggiungibile da questa finestra (il modulo dei dati finti è puro).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnteprimaModuloDialog } from "@/components/settings/AnteprimaModuloDialog";
import { SCHEMA_COME_OGGI, type CampoModulo, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: new Proxy({}, { get() { throw new Error("l'anteprima non deve toccare il database"); } }),
}));

const campo = (p: Partial<CampoModulo>): CampoModulo => ({
  chiave: "x", etichetta: "X", tipo: "text", obbligatorio: false,
  chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno", ...p,
});
const schema: ModuloSchema = {
  ...SCHEMA_COME_OGGI,
  campi: [
    campo({ chiave: "nota", etichetta: "Nota del capo", chi: "capo", stampa: "interno" }),
    campo({ chiave: "pz", etichetta: "Pezzi posati", tipo: "number", unita: "pz", stampa: "cliente" }),
    campo({ chiave: "segreto", etichetta: "Solo in app", stampa: "mai" }),
  ],
};
const apri = () => {
  render(<AnteprimaModuloDialog schema={schema} nome="Serramenti" />);
  fireEvent.click(screen.getByRole("button", { name: /Prova il modulo/ }));
};

afterEach(cleanup);

describe("anteprima del modulo", () => {
  it("si apre e dice che i dati sono finti", () => {
    apri();
    expect(screen.getByText(/Anteprima di «Serramenti»/)).toBeInTheDocument();
    expect(screen.getByText(/Dati finti, nessuna scrittura/)).toBeInTheDocument();
  });
  it("sul telefono l'operaio non vede il campo del capo, il capo sì", () => {
    apri();
    expect(screen.queryByText("Nota del capo")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Capocantiere" }));
    expect(screen.getByText("Nota del capo")).toBeInTheDocument();
  });
  it("nel PDF la copia del cliente non porta l'interno, e «mai» non esce mai", () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: /Nel PDF/ }));
    expect(screen.queryByText("Nota del capo")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Capocantiere" }));
    expect(screen.getByText("Nota del capo")).toBeInTheDocument();
    expect(screen.getByText("Pezzi posati")).toBeInTheDocument();
    expect(screen.queryByText("Solo in app")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copia per il cliente" }));
    expect(screen.queryByText("Nota del capo")).toBeNull();
    expect(screen.getByText("Pezzi posati")).toBeInTheDocument();
    expect(screen.getByText(/non esce mai dal gestionale/)).toBeInTheDocument();
  });
});

it("il verbale rispetta la disponibilità in campo e la checklist senza ore del rapportino", () => {
  render(<AnteprimaModuloDialog tipo="verbale" schema={{...schema, titolo:"Collaudo posa", voci:["Controllo guarnizioni"], dal_cantiere:false}} />);
  fireEvent.click(screen.getByRole("button", { name: /Prova il modulo/ }));
  expect(screen.getByText(/solo in ufficio/)).toBeInTheDocument();
  for (const name of ["In ufficio", "Nel PDF"]) {
    fireEvent.click(screen.getByRole("button", {name}));
    expect(screen.getByText("Collaudo posa")).toBeInTheDocument();
    expect(screen.getByText("Controllo guarnizioni")).toBeInTheDocument();
    expect(screen.queryByText("Ore")).toBeNull();
    expect(screen.queryByText(/Rapportino di/)).toBeNull();
  }
});

it("simula il dato in ufficio e nel PDF e permette di ripartire", () => {
  apri();
  fireEvent.change(screen.getByRole("spinbutton", {name:"Pezzi posati"}), {target:{value:"42"}});
  for (const name of ["In ufficio","Nel PDF"]) {
    fireEvent.click(screen.getByRole("button",{name}));
    expect(screen.getByText(/42 pz/)).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole("button",{name:"Ripristina esempio"}));
  expect(screen.queryByText(/42 pz/)).toBeNull();
});

it("impedisce il PDF di prova con ore fuori intervallo e permette la correzione", () => {
  apri();
  fireEvent.change(screen.getByLabelText("Ore di prova"), {target:{value:"25"}});
  fireEvent.click(screen.getByRole("button",{name:"Nel PDF"}));
  expect(screen.getByRole("alert")).toHaveTextContent("0 a 24");
  expect(screen.queryByText("Preparazione PDF…")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Sul telefono"}));
  fireEvent.change(screen.getByLabelText("Ore di prova"), {target:{value:"7"}});
  expect(screen.queryByRole("alert")).toBeNull();
});

it("simula il computo, aggiorna il residuo e segnala lo sforamento senza scrivere", () => {
  apri();
  expect(screen.queryByRole("option", {name:/Commessa reale/})).toBeNull();
  fireEvent.change(screen.getByLabelText("Scenario di prova"), {target:{value:"computo"}});
  const posa = screen.getByLabelText("Posa pavimento · Oggi");
  expect(posa).toHaveValue("25");
  expect(screen.getByText("45")).toBeVisible();
  fireEvent.change(posa, {target:{value:"32,5"}});
  expect(screen.getByText("37,5")).toBeVisible();
  fireEvent.change(posa, {target:{value:"71"}});
  expect(screen.getByRole("alert")).toHaveTextContent("Oltre la quantità prevista");
});

it("passa alle percentuali per le fasi e nasconde i materiali nel modulo a ore", () => {
  apri();
  const scelta = screen.getByLabelText("Scenario di prova");
  fireEvent.change(scelta, {target:{value:"fasi"}});
  fireEvent.change(screen.getByLabelText("Preparazione del fondo · A oggi"), {target:{value:"90"}});
  expect(screen.getByText("90%")).toBeVisible();
  fireEvent.change(scelta, {target:{value:"ore"}});
  expect(screen.queryByText("Materiali")).toBeNull();
  expect(screen.queryByText("90%")).toBeNull();
});
