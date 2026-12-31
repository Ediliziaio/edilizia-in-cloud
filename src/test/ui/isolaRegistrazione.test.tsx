import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";

vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
beforeAll(async () => { await import("@/components/ui/pill-island"); }, 60000);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

let guarda: (voci: { isIntersecting: boolean }[]) => void;
const occhio = () => vi.stubGlobal("IntersectionObserver", class {
  constructor(f: typeof guarda) { guarda = f; }
  observe() {}
  disconnect() {}
});
const isole = () => document.querySelectorAll("[data-slot=pill-island]").length;

it("ferma e scarta sono due azioni diverse", async () => {
  const ferma = vi.fn(), scarta = vi.fn();
  render(<IsolaRegistrazione secondi={65} massimo={120} flusso={() => null} onFerma={ferma} onScarta={scarta} />);
  await vi.waitFor(() => expect(isole()).toBe(1));
  expect(screen.getByRole("timer").textContent).toBe("1:05 / 2:00");
  fireEvent.click(screen.getByRole("button", { name: "Ferma registrazione" }));
  expect(ferma).toHaveBeenCalledOnce();
  expect(scarta).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Scarta" }));
  expect(scarta).toHaveBeenCalledOnce();
});

it("uscita dallo schermo, compare in alto e resta fermabile; poi sparisce", async () => {
  occhio();
  const ferma = vi.fn();
  render(<IsolaRegistrazione soloFuoriVista secondi={3} massimo={180} flusso={() => null} onFerma={ferma} />);
  expect(isole()).toBe(0);
  act(() => guarda([{ isIntersecting: false }]));
  await vi.waitFor(() => expect(isole()).toBe(1));
  expect(screen.queryByRole("button", { name: "Scarta" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ferma registrazione" }));
  expect(ferma).toHaveBeenCalledOnce();
  act(() => guarda([{ isIntersecting: true }]));
  expect(isole()).toBe(0);
});
