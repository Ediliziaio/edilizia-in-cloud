import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useScrollAnimation } from "@/hooks/useScrollAnimation";
import { mettiDaParteLaPaginaPreparata } from "@/lib/paginaPreparata";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("il contenuto mobile è visibile dal primo render senza attendere lo scroll", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width") }));
  const stati: boolean[] = [];
  renderHook(() => stati.push(useScrollAnimation().isVisible));
  expect(stati[0]).toBe(true);
  expect(renderHook(() => useScrollAnimation({ triggerOnce: false })).result.current.isVisible).toBe(false);
});

it("non sposta la pagina già dipinta durante il montaggio e la rimuove solo a pagina pronta", async () => {
  const preparata = document.createElement("div");
  preparata.innerHTML = "<main><img alt='foto'></main>";
  const root = document.createElement("div");
  document.body.append(preparata, root);
  const modifiche = new MutationObserver(() => {});
  modifiche.observe(preparata, { childList: true });
  mettiDaParteLaPaginaPreparata(root, { preparata, prossimoFrame: fn => fn() });
  expect(modifiche.takeRecords()).toHaveLength(0);
  modifiche.disconnect();
  expect(preparata.isConnected).toBe(true);
  expect(root.style.visibility).toBe("hidden");
  root.innerHTML = "<footer>Fine</footer>";
  await Promise.resolve();
  expect(preparata.isConnected).toBe(false);
  expect(root.style.visibility).toBe("");
});
