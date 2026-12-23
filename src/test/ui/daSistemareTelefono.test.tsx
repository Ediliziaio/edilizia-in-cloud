import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Smartphone } from "lucide-react";
import { IntegrazioniDaSistemare } from "@/components/integrations/IntegrazioniDaSistemare";

const voci = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${i}`, Logo: Smartphone, titolo: `T${i}`, messaggio: `M${i}`, azione: "Vedi", onAzione: vi.fn() }));
afterEach(cleanup);

it("telefono: i primi due problemi, poi tutti", () => {
  render(<IntegrazioniDaSistemare voci={voci(4)} />);
  const nascoste = () => screen.getAllByRole("listitem").filter((r) => r.className.includes("max-sm:hidden")).length;
  expect(nascoste()).toBe(2);
  fireEvent.click(screen.getByRole("button", { name: "Vedi tutti (4)" }));
  expect(nascoste()).toBe(0);
  expect(screen.getByText("M0").className).not.toContain("line-clamp");
});
it("con due problemi niente pulsante e messaggi interi", () => {
  render(<IntegrazioniDaSistemare voci={voci(2)} />);
  expect(screen.queryByRole("button", { name: /Vedi tutti/ })).toBeNull();
  expect(screen.getByText("M0").className).not.toContain("line-clamp");
});
