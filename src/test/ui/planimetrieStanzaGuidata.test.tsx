import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StanzaGuidata } from "@/components/planimetrie/editor/StanzaGuidata";

function prepara(x: string, y: string) {
  const aggiungi = vi.fn();
  render(<StanzaGuidata prima chiudi={vi.fn()} aggiungi={aggiungi} />);
  fireEvent.change(screen.getByLabelText("Larghezza (m)"), { target: { value: x } });
  fireEvent.change(screen.getByLabelText("Lunghezza (m)"), { target: { value: y } });
  return aggiungi;
}

it("rispetta i metri anche oltre 30 e rende esplicita la conversione in cm", () => {
  const aggiungi = prepara("50", "3,5");
  expect(screen.getByRole("status")).toHaveTextContent("175 m²");
  fireEvent.click(screen.getByRole("button", { name: "cm" }));
  expect(screen.getByLabelText("Larghezza (cm)")).toHaveValue("5000");
  fireEvent.click(screen.getByRole("button", { name: "m" }));
  expect(screen.getByLabelText("Lunghezza (m)")).toHaveValue("3,5");
  fireEvent.click(screen.getByText("Aggiungi la stanza"));
  expect(aggiungi).toHaveBeenCalledWith(5000,350,undefined,"altro");
});
it("blocca il lato corto, mantiene quello corretto e permette unità esplicite", () => {
  const aggiungi = prepara("49 cm", "4.00");
  fireEvent.click(screen.getByText("Aggiungi la stanza"));
  expect(aggiungi).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Larghezza (m)")).toHaveFocus();
  expect(screen.getByLabelText("Lunghezza (m)")).toHaveAttribute("aria-invalid","false");
  fireEvent.change(screen.getByLabelText("Larghezza (m)"), { target: { value: "350 cm" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("14 m²");
  fireEvent.click(screen.getByText("Aggiungi la stanza"));
  expect(aggiungi).toHaveBeenCalledWith(350,400,undefined,"altro");
});
