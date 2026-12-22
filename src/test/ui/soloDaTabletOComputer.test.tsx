/**
 * Dal telefono le pagine da scrivania dicono dove trovarle. `dove` può essere un collegamento: convertito
 * in testo, la contabilità generale diceva «Si usa da tablet o computer: [object Object]» (22/12/2026).
 */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const vista = vi.hoisted(() => ({ telefono: true }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => vista.telefono }));

import { SoloDaTabletOComputer } from "@/components/shared/SoloDaTabletOComputer";

const disegna = (dove: React.ReactNode) => render(
  <MemoryRouter><SoloDaTabletOComputer titolo="Contabilità generale" dove={dove}><p>Pagina intera</p></SoloDaTabletOComputer></MemoryRouter>,
);
afterEach(() => { cleanup(); vista.telefono = true; });

it("un percorso con un pezzo in grassetto resta leggibile", () => {
  disegna(<>menu <strong>Amministrazione</strong></>);
  expect(screen.getByRole("region").textContent).toContain("Si usa da tablet o computer: menu Amministrazione");
  expect(screen.getByRole("region").textContent).not.toContain("[object Object]");
  expect(screen.getByText("Amministrazione").tagName).toBe("STRONG");
  expect(screen.queryByText("Pagina intera")).toBeNull();
});

it("un percorso scritto resta com'era", () => {
  disegna("Amministrazione → Contabilità generale");
  expect(screen.getByText("Si usa da tablet o computer: Amministrazione → Contabilità generale")).toBeTruthy();
});

it("dal tablet in su la pagina c'è", () => {
  vista.telefono = false;
  disegna("menu");
  expect(screen.getByText("Pagina intera")).toBeTruthy();
});
