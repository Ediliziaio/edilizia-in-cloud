import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SceltaModelloArredo } from "@/components/planimetrie/SceltaModelloArredo";

it("espone i download del blocco selezionato e li ritira con una selezione mista", () => {
  const scelta = { tipo: "sedia", valore: "cad_office_chair", label: "Modello", onChange: vi.fn() };
  const { rerender } = render(<SceltaModelloArredo {...scelta} />);
  const svg = screen.getByRole("link", { name: "Scarica SVG" });
  const dxf = screen.getByRole("link", { name: "Scarica DXF (mm)" });
  expect(svg).toHaveAttribute("download");
  expect(svg).toHaveAttribute("href", "/planimetrie/blocchi-cad/office_chair.svg");
  expect(dxf).toHaveAttribute("href", "/planimetrie/blocchi-cad/office_chair-mm.dxf");
  rerender(<SceltaModelloArredo {...scelta} misto />);
  expect(screen.queryByRole("link", { name: "Scarica SVG" })).toBeNull();
});
