import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SceltaOrario } from "@/components/programmazione/telefono/SceltaOrario";

it("il turno che finisce a mezzanotte si legge e si riscrive senza errori", () => {
  const cambia = vi.fn();
  render(<SceltaOrario valore={{ inizio: "22:00", fine: "24:00" }} onCambia={cambia} />);
  const alle = screen.getByLabelText("Alle");
  expect(alle).toHaveValue("00:00");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.change(alle, { target: { value: "23:30" } });
  expect(cambia).toHaveBeenLastCalledWith({ inizio: "22:00", fine: "23:30" });
});

it("scrivere 00:00 come fine vuol dire mezzanotte, non un'ora prima dell'inizio", () => {
  const cambia = vi.fn();
  render(<SceltaOrario valore={{ inizio: "20:00", fine: "23:00" }} onCambia={cambia} />);
  fireEvent.change(screen.getByLabelText("Alle"), { target: { value: "00:00" } });
  expect(cambia).toHaveBeenLastCalledWith({ inizio: "20:00", fine: "24:00" });
});
