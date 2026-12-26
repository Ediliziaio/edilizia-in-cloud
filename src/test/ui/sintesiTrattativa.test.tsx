import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SintesiTrattativa, dividiFasi } from "@/components/opportunities/SintesiTrattativa";

const fasi = [
  { id: "a", name: "Nuovo contatto" },
  { id: "b", name: "Preventivo inviato", auto_status: "open" },
  { id: "v", name: "Vinto", auto_status: "won" },
  { id: "p", name: "Perso", auto_status: "lost" },
  { id: "z", name: "Fuori zona", auto_status: "abandoned" },
];

function monta(altro: Record<string, unknown> = {}) {
  const f = { onFase: vi.fn(), onVinta: vi.fn(), onPersa: vi.fn(), onRiapri: vi.fn(), apri: vi.fn() };
  render(<SintesiTrattativa valore="7.300 €" fasi={fasi} faseId="a" stato="open" puoSpostare puoChiudere puoRiaprire telefono={false}
    onFase={f.onFase} onVinta={f.onVinta} onPersa={f.onPersa} onRiapri={f.onRiapri}
    voci={[{ chiave: "c", icona: null, etichetta: "Ultimo contatto", testo: "ieri · Risposto", apri: f.apri }]} {...altro} />);
  return f;
}
afterEach(cleanup);
const apriMenu = (b: HTMLElement) => fireEvent.keyDown(b, { key: "Enter" });

describe("sintesi della trattativa", () => {
  it("separa il percorso dalle fasi che chiudono la trattativa", () => {
    const d = dividiFasi(fasi);
    expect(d.percorso.map((f) => f.id)).toEqual(["a", "b"]);
    expect(d.vinte.map((f) => f.id)).toEqual(["v"]);
    expect(d.perse.map((f) => f.id)).toEqual(["p", "z"]);
  });

  it("un clic cambia fase, quella attuale non riparte da sola", async () => {
    const f = monta();
    const attuale = screen.getByRole("button", { name: "Nuovo contatto" });
    expect(attuale).toHaveAttribute("aria-current", "step");
    fireEvent.click(attuale);
    expect(f.onFase).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Preventivo inviato" }));
    expect(f.onFase).toHaveBeenCalledWith("b");
  });

  it("Vinta è diretta, Persa fa scegliere tra più fasi, le voci aprono la loro scheda", async () => {
    const f = monta();
    fireEvent.click(screen.getByRole("button", { name: "Vinta" }));
    expect(f.onVinta).toHaveBeenCalledOnce();
    apriMenu(screen.getByRole("button", { name: "Persa" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Fuori zona" }));
    expect(f.onFase).toHaveBeenCalledWith("z");
    fireEvent.click(screen.getByRole("button", { name: /Ultimo contatto/ }));
    expect(f.apri).toHaveBeenCalledOnce();
  });

  it("senza permessi si legge soltanto e il valore nascosto non diventa zero", () => {
    monta({ valore: null, puoSpostare: false, puoChiudere: false, puoRiaprire: false });
    expect(screen.getByText("Valore riservato")).toBeInTheDocument();
    for (const n of ["Preventivo inviato", "Vinta", "Persa"]) expect(screen.getByRole("button", { name: n })).toBeDisabled();
  });

  it("una trattativa chiusa si riapre da qui", async () => {
    const f = monta({ stato: "lost", faseId: "p" });
    fireEvent.click(screen.getByRole("button", { name: "Riapri" }));
    expect(f.onRiapri).toHaveBeenCalledOnce();
  });

  const dieci = Array.from({ length: 10 }, (_, i) => ({ id: `f${i + 1}`, name: `Passo ${i + 1}` }));

  it("con dieci fasi dice a che punto si è, propone la prossima e apre l'elenco intero", async () => {
    const f = monta({ fasi: [...dieci, fasi[2], fasi[3]], faseId: "f4" });
    const elenco = screen.getByRole("button", { name: /Fase 4 di 10.*Passo 4/ });
    fireEvent.click(screen.getByRole("button", { name: "Passa a Passo 5" }));
    expect(f.onFase).toHaveBeenLastCalledWith("f5");
    apriMenu(elenco);
    expect(await screen.findAllByRole("menuitem")).toHaveLength(12);
    fireEvent.click(screen.getByRole("menuitem", { name: /Passo 9/ }));
    expect(f.onFase).toHaveBeenLastCalledWith("f9");
  });

  it("l'elenco comprende le fasi che chiudono, nell'ordine della pipeline", async () => {
    const f = monta({ fasi: [...dieci.slice(0, 8), fasi[2], fasi[4], ...dieci.slice(8)], faseId: "f4" });
    apriMenu(screen.getByRole("button", { name: /Fase 4 di 10/ }));
    const voci = await screen.findAllByRole("menuitem");
    expect(voci.map((v) => v.textContent)).toEqual([...dieci.slice(0, 8).map((d, i) => `${i + 1}${d.name}`), "Vinto", "Fuori zona", "9Passo 9", "10Passo 10"]);
    fireEvent.click(voci[9]);
    expect(f.onFase).toHaveBeenCalledWith("z");
  });

  it("chi può solo spostare vede le fasi di chiusura ma non le sceglie", async () => {
    monta({ fasi: [...dieci, fasi[4]], faseId: "f4", puoChiudere: false });
    apriMenu(screen.getByRole("button", { name: /Fase 4 di 10/ }));
    expect(await screen.findByRole("menuitem", { name: "Fuori zona" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /Passo 9/ })).not.toHaveAttribute("aria-disabled");
  });

  it("all'ultima fase non propone una prossima", () => {
    monta({ fasi: dieci, faseId: "f10" });
    expect(screen.queryByRole("button", { name: /Passa a/ })).toBeNull();
  });

  it("senza importo invita a scriverlo, o lo dice a chi non può", async () => {
    const onImporto = vi.fn();
    monta({ valore: "", onImporto });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi importo" }));
    expect(onImporto).toHaveBeenCalledOnce();
    cleanup();
    monta({ valore: "" });
    expect(screen.getByText("Nessun importo")).toBeInTheDocument();
  });
});
