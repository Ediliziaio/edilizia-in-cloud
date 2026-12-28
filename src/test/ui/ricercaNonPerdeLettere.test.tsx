/**
 * Difetto 83: scritto «Conti» in fretta, nel campo restava «Coti». Il campo mostra il valore dell'indirizzo, e React
 * Router aggiorna l'indirizzo in transizione: finita la battuta il campo tornava al valore di prima, e la lettera
 * dopo si aggiungeva a quello. Qui si batte senza `act`, che invece svuoterebbe la coda a ogni lettera e lo nasconderebbe.
 */
import { createRoot, type Root } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "az1" } }),
}));

import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useFiltriUrl as useFiltriAgenzia } from "@/hooks/agenzia/useFiltriUrl";

function Elenco() {
  const filtri = useFiltriUrl("prova", { cerca: "" });
  return <input value={filtri.valori.cerca} onChange={(e) => filtri.imposta("cerca", e.target.value)} />;
}
function ElencoAgenzia() {
  const filtri = useFiltriAgenzia();
  return <input value={filtri.leggi("cerca")} onChange={(e) => filtri.cambia({ cerca: e.target.value })} />;
}

const attendi = () => new Promise((r) => setTimeout(r, 50));
const scrivi = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
function batti(input: HTMLInputElement, testo: string) {
  scrivi.call(input, testo);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

let radice: Root;
let nodo: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  window.history.replaceState(null, "", "/elenco");
  sessionStorage.clear();
  localStorage.clear();
  nodo = document.body.appendChild(document.createElement("div"));
  radice = createRoot(nodo);
});
afterEach(() => { radice.unmount(); nodo.remove(); });

describe.each([["elenchi dell'azienda", Elenco], ["elenchi dell'agenzia", ElencoAgenzia]])("%s", (_nome, Pagina) => {
  it("tiene tutte le lettere battute in fretta e le mette nell'indirizzo", async () => {
    radice.render(<BrowserRouter><Pagina /></BrowserRouter>);
    await attendi();
    const input = nodo.querySelector("input")!;
    for (const lettera of "Conti") batti(input, input.value + lettera);
    expect(input.value).toBe("Conti");
    await attendi();
    expect(input.value).toBe("Conti");
    expect(window.location.search).toBe("?cerca=Conti");
  });

  it("il tasto indietro rimette nel campo quello dell'indirizzo", async () => {
    radice.render(<BrowserRouter><Pagina /></BrowserRouter>);
    await attendi();
    const input = nodo.querySelector("input")!;
    batti(input, "Conti");
    await attendi();
    window.history.pushState(null, "", "/elenco?cerca=Rossi");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await attendi();
    expect(input.value).toBe("Rossi");
    window.history.pushState(null, "", "/elenco");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await attendi();
    expect(input.value).toBe("");
  });
});
