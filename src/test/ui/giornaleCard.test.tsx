import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GiornaleCard } from "@/components/orders/GiornaleCard";

afterEach(cleanup);

it("identifica la commessa, conserva il meteo libero e mostra anche le coordinate zero", () => {
  const apri = vi.fn();
  render(<GiornaleCard commessa="C01 · Milano" onClick={apri} entry={{
    id: "1", data_lavori: "2026-03-10", condizioni_meteo: "Grandine",
    lavorazioni_eseguite: "Posa", personale_presente: 3, latitude: 0, longitude: 1, stato: "firmata",
  }} />);
  expect(screen.getByText("Firmata")).toBeVisible();
  expect(screen.getByText(/Grandine/)).toBeVisible();
  expect(screen.getByText("0.0000, 1.0000")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /C01 · Milano.*2026/ }));
  expect(apri).toHaveBeenCalledTimes(1);
});

it("usa il singolare per una sola presenza", () => {
  render(<GiornaleCard entry={{ id: "2", data_lavori: "2026-12-27", condizioni_meteo: "nuvoloso",
    lavorazioni_eseguite: "Prova di posa", personale_presente: 1 }} />);
  expect(screen.getByText(/1 operaio/)).toBeVisible();
});
