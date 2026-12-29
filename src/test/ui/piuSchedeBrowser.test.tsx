/** Più schede del browser aperte insieme (29/12/2026): righe apribili, titoli, bozze e azienda. */
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOrderDraft, type OrderDraftData } from "@/hooks/useOrderDraft";
import { gestiRiga, LinkApribile } from "@/lib/nuovaScheda";
import { titoloBrowser } from "@/lib/titoloScheda";
import { dimenticaSceltaPerLeSchede, paginaChiesta, ricordaSceltaPerLeSchede, sceltaDalleAltreSchede } from "@/lib/auth/sceltaAltreSchede";

const apriFinestra = vi.fn();
beforeEach(() => { localStorage.clear(); apriFinestra.mockReset(); vi.stubGlobal("open", apriFinestra); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("righe e nomi", () => {
  const apri = vi.fn();
  beforeEach(() => { apri.mockReset(); render(<MemoryRouter><div data-testid="riga" {...gestiRiga("/azienda/ordini/1", apri)}><span>testo</span><button type="button">menu</button><LinkApribile to="/azienda/ordini/1" apri={apri}>nome</LinkApribile></div></MemoryRouter>); });
  it("il clic normale apre qui", () => {
    fireEvent.click(screen.getByText("testo"));
    expect(apri).toHaveBeenCalledTimes(1); expect(apriFinestra).not.toHaveBeenCalled();
  });
  it("Cmd, Ctrl e tasto centrale aprono un'altra scheda", () => {
    fireEvent.click(screen.getByText("testo"), { metaKey: true });
    fireEvent.click(screen.getByText("testo"), { ctrlKey: true });
    fireEvent(screen.getByText("testo"), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(apriFinestra.mock.calls).toEqual(Array(3).fill(["/azienda/ordini/1", "_blank"]));
    expect(apri).not.toHaveBeenCalled();
  });
  it("sul menu della riga non si apre niente", () => {
    fireEvent.click(screen.getByText("menu"), { metaKey: true });
    fireEvent(screen.getByText("menu"), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(apriFinestra).not.toHaveBeenCalled();
  });
  it("il nome è un collegamento vero: normale apre qui una volta sola, Cmd lo lascia al browser", () => {
    const nome = screen.getByRole("link", { name: "nome" });
    expect(nome.getAttribute("href")).toBe("/azienda/ordini/1");
    fireEvent.click(nome);
    expect(apri).toHaveBeenCalledTimes(1);
    fireEvent.click(nome, { metaKey: true });
    expect(apri).toHaveBeenCalledTimes(1); expect(apriFinestra).not.toHaveBeenCalled();
  });
});

describe("«Nuova commessa» in due schede", () => {
  const bozza = (description: string) => ({ customerId: "", orderCode: "X", description, totalAmount: "100", orderItems: [], installments: [] }) as unknown as Omit<OrderDraftData, "savedAt">;
  const altraScheda = (chiave: string, t = Date.now()) => localStorage.setItem(`bozza-aperta:${chiave}`, JSON.stringify({ pagina: "altra", t }));
  it("la seconda parte vuota e non copre la prima", () => {
    localStorage.setItem("order-draft-az", JSON.stringify({ ...bozza("prima"), version: 2, savedAt: new Date().toISOString() }));
    altraScheda("order-draft-az");
    const { result } = renderHook(() => useOrderDraft("az"));
    expect(result.current.loadDraft()).toBeNull();
    act(() => result.current.saveDraft(bozza("seconda")));
    expect(JSON.parse(localStorage.getItem("order-draft-az")!).description).toBe("prima");
    expect(result.current.loadDraft()?.description).toBe("seconda");
  });
  it("la bozza lasciata da una scheda chiusa si ritrova", () => {
    localStorage.setItem("order-draft-az-scheda-1", JSON.stringify({ ...bozza("lasciata"), version: 2, savedAt: new Date().toISOString() }));
    altraScheda("order-draft-az-scheda-1", Date.now() - 200_000);
    expect(renderHook(() => useOrderDraft("az")).result.current.loadDraft()?.description).toBe("lasciata");
  });
});

describe("azienda e titolo", () => {
  it("la scheda nuova parte dall'azienda scelta, per dodici ore e fino all'uscita", () => {
    ricordaSceltaPerLeSchede("az-2");
    expect(sceltaDalleAltreSchede()).toBe("az-2");
    expect(sceltaDalleAltreSchede(Date.now() + 13 * 3600_000)).toBeNull();
    dimenticaSceltaPerLeSchede();
    expect(sceltaDalleAltreSchede()).toBeNull();
  });
  it("dopo la scelta si torna solo a pagine dell'azienda", () => {
    expect(paginaChiesta({ da: "/azienda/ordini/1?tab=fasi" })).toBe("/azienda/ordini/1?tab=fasi");
    for (const s of [null, {}, { da: "https://altro.it" }, { da: "//altro.it" }, { da: "/admin" }]) expect(paginaChiesta(s)).toBeNull();
  });
  it("il documento sta davanti", () => {
    expect(titoloBrowser("Bagno Rossi · LAV-12", "Commesse", "Demo")).toBe("Bagno Rossi · LAV-12 · Commesse · Demo");
    expect(titoloBrowser(null, "Commesse", null)).toBe("Commesse · Edilizia in Cloud");
  });
});
