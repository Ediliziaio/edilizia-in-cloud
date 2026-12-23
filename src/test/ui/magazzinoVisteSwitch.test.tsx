import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MagazzinoVisteSwitch } from "@/components/warehouse/MagazzinoVisteSwitch";
import { gruppiVisibili } from "@/lib/magazzino/vistaMagazzino";

describe("Scelta della vista del magazzino", () => {
  it("i quattro gruppi sono le schede della pagina", () => {
    expect(gruppiVisibili(false).map((g) => g.label)).toEqual(["Giacenze", "Da preparare", "Arrivi e uscite", "Movimenti"]);
  });

  it("nella barra dell'elenco ci sono le viste del gruppo scelto", () => {
    const onVista = vi.fn();
    render(<MagazzinoVisteSwitch gruppi={gruppiVisibili(false)} gruppoAttivo="giacenze" vista="stock" onVista={onVista} />);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Inventario" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Valore" }));
    expect(onVista).toHaveBeenCalledWith("valuation");
  });

  it("un gruppo con una vista sola non mostra la seconda riga", () => {
    // Da telefono «Movimenti» ha solo il registro (dal 26/11/2026 da computer c'è anche «Ritiri dal cantiere»).
    render(<MagazzinoVisteSwitch gruppi={gruppiVisibili(true)} gruppoAttivo="movimenti" vista="movements" onVista={vi.fn()} />);
    expect(screen.queryByRole("group", { name: "Vista" })).toBeNull();
  });
});
