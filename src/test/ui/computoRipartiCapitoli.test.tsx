import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ComputoCronoprogramma from "@/components/computo/ComputoCronoprogramma";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
afterEach(cleanup);

function apri(conFasi: boolean, disabilitato = false, nota = "Nota manuale") {
  const bozza = bozzaVuota();
  bozza.voci = [{ ...voceVuota(), capitolo: "Scavi", descrizione: "Scavo", quantita: "2", prezzo: "10" }];
  bozza.mostraCronoprogrammaPdf = false;
  bozza.cronoprogramma = {
    dataInizio: "12/04/2027", nota,
    fasi: conFasi ? [{ id: "iniziale", nome: "Sopralluogo", inizio: 2, durata: 3, nota: "Verifica" }] : [],
  };
  const cambia = vi.fn();
  render(<ComputoCronoprogramma bozza={bozza} companyId="prova" disabilitato={disabilitato} onChange={cambia} />);
  if (conFasi) fireEvent.click(screen.getByRole("button", { name: "Modifica le fasi" }));
  return cambia;
}
const parti = () => fireEvent.click(screen.getByRole("button", { name: "Parti dai capitoli" }));

it("crea subito il primo cronoprogramma se non esistono fasi", () => {
  const cambia = apri(false, false, "");
  parti();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(cambia).toHaveBeenCalledTimes(1);
  expect(cambia.mock.calls[0][0].cronoprogramma.fasi[0].nome).toBe("Scavi");
});

it("chiede conferma anche se dopo aver tolto le fasi è rimasta solo la nota", () => {
  const cambia = apri(false);
  parti();
  const conferma = screen.getByRole("alertdialog", { name: "Nota sotto il cronoprogramma" });
  expect(cambia).not.toHaveBeenCalled();
  fireEvent.click(within(conferma).getByRole("button", { name: "Annulla" }));
  expect(cambia).not.toHaveBeenCalled();
});

it("annullare mantiene le fasi, la nota, la data e la scelta PDF", () => {
  const cambia = apri(true);
  parti();
  expect(cambia).not.toHaveBeenCalled();
  const conferma = screen.getByRole("alertdialog");
  expect(conferma).toHaveTextContent(/nota/);
  expect(conferma).toHaveTextContent(/PDF/);
  fireEvent.click(within(conferma).getByRole("button", { name: "Annulla" }));
  expect(cambia).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Nome della fase 1")).toHaveValue("Sopralluogo");
  expect(screen.getByLabelText("Nota sotto il cronoprogramma")).toHaveValue("Nota manuale");
  expect(screen.getByLabelText("Inizio lavori")).toHaveValue("12/04/2027");
  parti();
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  expect(cambia).not.toHaveBeenCalled();
});

it("la conferma del ricalcolo non autorizza quella dei capitoli e viceversa", () => {
  const cambia = apri(true);
  fireEvent.click(screen.getByRole("button", { name: "Ricalcola i tempi" }));
  parti();
  expect(cambia).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sostituisci" }));
  expect(cambia).toHaveBeenCalledTimes(1);
  const nuova = cambia.mock.calls[0][0];
  expect(nuova).toMatchObject({
    mostraCronoprogrammaPdf: true,
    cronoprogramma: { dataInizio: "12/04/2027", fasi: [{ nome: "Scavi", inizio: 1, durata: 1, nota: "" }] },
  });
  expect(nuova.cronoprogramma.nota).not.toBe("Nota manuale");
  expect(screen.getByRole("button", { name: "Ricalcola i tempi" })).toBeTruthy();
});

it("il comando disabilitato resta inattivo", () => {
  const cambia = apri(false, true);
  parti();
  expect(cambia).not.toHaveBeenCalled();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("Esc chiude solo la conferma e mantiene aperta la modifica delle fasi", () => {
  const cambia = apri(true);
  parti();
  fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByLabelText("Nome della fase 1")).toHaveValue("Sopralluogo");
  expect(cambia).not.toHaveBeenCalled();
});
