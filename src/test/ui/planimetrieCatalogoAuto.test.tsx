import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CatalogoArredi3D } from "@/components/planimetrie/tred/CatalogoArredi3D";
import { SceltaModelloArredo } from "@/components/planimetrie/SceltaModelloArredo";

afterEach(cleanup);

it.each([
  ["Station wagon familiare", "Station wagon familiare", "station_wagon_tevy"],
  ["500e", "Fiat 500e berlina 3 porte", "fiat_500e"],
  ["Highland", "Tesla Model 3 Highland", "highland"],
  ["Model Y", "Tesla Model Y Premium 5 posti", "model_y"],
])("trova %s nel catalogo 3D e seleziona il modello richiesto", (ricerca, nome, id) => {
  const onScegli = vi.fn();
  render(<CatalogoArredi3D destinazione="garage" tipo="" onScegli={onScegli} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: ricerca } });
  fireEvent.click(screen.getByRole("button", { name: nome }));
  expect(onScegli).toHaveBeenCalledWith("auto", id);
});

it("propone il tracciato originale soltanto per auto importate con una sagoma", () => {
  const scelta = { tipo: "auto", valore: "fiat_500e", label: "Modello", onChange: vi.fn() };
  const { container, rerender } = render(<SceltaModelloArredo {...scelta} />);
  expect(container.querySelector('option[value="sagoma_tavola"]')).toBeNull();
  expect(screen.getByRole("link", { name: "Misure del costruttore" })).toHaveAttribute("href", expect.stringContaining("fiat.it"));
  rerender(<SceltaModelloArredo {...scelta} conSagomaImportata />);
  expect(container.querySelector('option[value="sagoma_tavola"]')).toHaveTextContent("Tracciato originale della tavola");
  fireEvent.change(container.querySelector("select[data-uniform-select-native]")!, { target: { value: "sagoma_tavola" } });
  expect(scelta.onChange).toHaveBeenCalledWith("sagoma_tavola");
});

it("sceglie le varianti di studio dal catalogo e cerca arredi di altre categorie", () => {
  const onScegli = vi.fn();
  render(<CatalogoArredi3D destinazione="studio" tipo="" onScegli={onScegli} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Mostra le varianti" }));
  fireEvent.click(screen.getByRole("button", { name: "Scrivania in rovere con monitor" }));
  expect(onScegli).toHaveBeenCalledWith("scrivania", "rovere_monitor");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cinque razze" } });
  fireEvent.click(screen.getByRole("button", { name: "Sedia da ufficio in rete" }));
  expect(onScegli).toHaveBeenCalledWith("sedia", "operativa_rete");
});

it("filtra le varianti per tipo e azzera il filtro quando cambia la categoria", () => {
  const onScegli = vi.fn();
  const { container } = render(<CatalogoArredi3D destinazione="soggiorno" tipo="" onScegli={onScegli} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Mostra le varianti" }));
  fireEvent.change(container.querySelector("select[data-uniform-select-native]")!, { target: { value: "sedia" } });
  fireEvent.click(screen.getByRole("button", { name: "Windsor a fusi" }));
  expect(onScegli).toHaveBeenLastCalledWith("sedia", "windsor_fusi");
  expect(screen.queryByRole("button", { name: "Fratino con traversa" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Esterni e garage" }));
  fireEvent.click(screen.getByRole("button", { name: "Volkswagen Passat Variant · station wagon" }));
  expect(onScegli).toHaveBeenLastCalledWith("auto", "passat_variant");
});
