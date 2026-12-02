import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutosavePos } from "@/components/sicurezza/pos/useAutosavePos";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const base = () => ({ scope: "azienda-a/pos-1/0/bozza", snapshot: "contenuto iniziale", modificato: true,
  automaticoAbilitato: true, manualeAbilitato: true, salva: vi.fn(async (_automatico: boolean) => true) });
function sospesa<T>() { let risolvi!: (valore: T) => void; const promessa = new Promise<T>(resolve => { risolvi = resolve; }); return { promessa, risolvi }; }

describe("autosalvataggio POS seriale e sospendibile", () => {
  it("aspetta la pausa, salva automaticamente e non riscrive il medesimo snapshot", async () => {
    const o = base(); const h = renderHook(() => useAutosavePos(o));
    await tick(2999); expect(o.salva).not.toHaveBeenCalled();
    await tick(1); expect(o.salva).toHaveBeenCalledExactlyOnceWith(true);
    await tick(30000); expect(o.salva).toHaveBeenCalledTimes(1);
    expect(h.result.current.errore).toBeNull();
  });
  it("scrivere continuamente non rinvia il salvataggio oltre l’attesa massima", async () => {
    const o = base(); const h = renderHook(({ snapshot }) => useAutosavePos({ ...o, snapshot }), { initialProps: { snapshot: "0" } });
    for (let n = 1; n <= 7; n++) { await tick(2000); h.rerender({ snapshot: String(n) }); }
    expect(o.salva).not.toHaveBeenCalled();
    await tick(1000); expect(o.salva).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("timer e Salva manuale condividono la stessa coda, senza scritture concorrenti", async () => {
    const o = base(), attesa = sospesa<boolean>(); o.salva.mockReturnValue(attesa.promessa);
    const h = renderHook(() => useAutosavePos(o));
    await tick(3000); expect(h.result.current.automaticoInCorso).toBe(true);
    await act(async () => { expect(await h.result.current.salvaOra()).toBe(false); });
    await tick(30000); expect(o.salva).toHaveBeenCalledTimes(1);
    await act(async () => attesa.risolvi(true));
    expect(h.result.current.occupato).toBe(false);
  });
  it("una nuova modifica durante il salvataggio viene ripresa dopo l’esito, senza perdere lo snapshot nuovo", async () => {
    const o = base(), attesa = sospesa<boolean>(); o.salva.mockReturnValueOnce(attesa.promessa);
    const h = renderHook(({ snapshot }) => useAutosavePos({ ...o, snapshot }), { initialProps: { snapshot: "prima" } });
    await tick(3000); h.rerender({ snapshot: "seconda" }); await tick(9000);
    expect(o.salva).toHaveBeenCalledTimes(1);
    await act(async () => attesa.risolvi(false));
    await tick(3000); expect(o.salva).toHaveBeenCalledTimes(2);
  });
  it("risalva A se durante la scrittura di B si torna ad A già salvato in precedenza", async () => {
    const o = base(), attesaB = sospesa<boolean>();
    o.salva.mockResolvedValueOnce(true).mockReturnValueOnce(attesaB.promessa).mockResolvedValue(true);
    const h = renderHook(({ snapshot }) => useAutosavePos({ ...o, snapshot }), { initialProps: { snapshot: "A" } });
    await tick(3000); expect(o.salva).toHaveBeenCalledTimes(1); expect(h.result.current.salvato).toBe(true);
    h.rerender({ snapshot: "B" }); await tick(3000); expect(o.salva).toHaveBeenCalledTimes(2);
    h.rerender({ snapshot: "A" }); await act(async () => attesaB.risolvi(false));
    expect(h.result.current.salvato).toBe(false);
    await tick(2999); expect(o.salva).toHaveBeenCalledTimes(2);
    await tick(1); expect(o.salva).toHaveBeenCalledTimes(3);
  });
  it.each(["Connessione interrotta", "Versione modificata da un altro utente", "Permesso negato"])("dopo %s non ritenta mentre si scrive o torna la rete", async errore => {
    const o = base(); o.salva.mockRejectedValueOnce(new Error(errore));
    const h = renderHook(({ snapshot }) => useAutosavePos({ ...o, snapshot }), { initialProps: { snapshot: "prima" } });
    await tick(3000); expect(h.result.current.errore).toBe(errore);
    h.rerender({ snapshot: "seconda" }); act(() => window.dispatchEvent(new Event("online")));
    await tick(60000); expect(o.salva).toHaveBeenCalledTimes(1);
    await act(async () => { await h.result.current.riprova(); });
    expect(o.salva).toHaveBeenCalledTimes(2); expect(h.result.current.errore).toBeNull();
  });
  it("anche l’errore di Salva manuale sospende il timer automatico", async () => {
    const o = base(); o.salva.mockRejectedValueOnce(new Error("Salvataggio manuale rifiutato"));
    const h = renderHook(() => useAutosavePos(o));
    await act(async () => { expect(await h.result.current.salvaOra()).toBe(false); });
    await tick(30000); expect(o.salva).toHaveBeenCalledExactlyOnceWith(false);
    await act(async () => { expect(await h.result.current.salvaOra()).toBe(true); });
    expect(h.result.current.errore).toBeNull();
  });
  it("revocando il permesso prima del timer non scrive, neppure con Riprova o Salva", async () => {
    const o = base(); const h = renderHook(({ permesso }) => useAutosavePos({ ...o, automaticoAbilitato: permesso, manualeAbilitato: permesso }), { initialProps: { permesso: true } });
    await tick(2000); h.rerender({ permesso: false }); await tick(30000);
    await act(async () => { await h.result.current.riprova(); await h.result.current.salvaOra(); });
    expect(o.salva).not.toHaveBeenCalled();
  });
  it("non salva automaticamente approvati, iter e documenti senza modifiche", async () => {
    const o = base(); renderHook(() => useAutosavePos({ ...o, automaticoAbilitato: false }));
    const p = base(); renderHook(() => useAutosavePos({ ...p, modificato: false }));
    await tick(30000); expect(o.salva).not.toHaveBeenCalled(); expect(p.salva).not.toHaveBeenCalled();
  });
  it("cambiando POS/azienda cancella il vecchio timer e usa solo il salvataggio del nuovo contesto", async () => {
    const vecchio = base(), nuovo = base();
    const h = renderHook(({ altro }) => useAutosavePos(altro ? { ...nuovo, scope: "azienda-b/pos-2/0/bozza" } : vecchio), { initialProps: { altro: false } });
    await tick(2000); h.rerender({ altro: true }); await tick(2999);
    expect(vecchio.salva).not.toHaveBeenCalled(); expect(nuovo.salva).not.toHaveBeenCalled();
    await tick(1); expect(nuovo.salva).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("non trasporta l’errore di una richiesta già partita nel nuovo POS e poi libera la coda", async () => {
    const vecchio = base(), nuovo = base(), attesa = sospesa<boolean>(); vecchio.salva.mockReturnValueOnce(attesa.promessa);
    const h = renderHook(({ altro }) => useAutosavePos(altro ? { ...nuovo, scope: "azienda-b/pos-2/0/bozza" } : vecchio), { initialProps: { altro: false } });
    await tick(3000); h.rerender({ altro: true }); await tick(5000); expect(nuovo.salva).not.toHaveBeenCalled();
    await act(async () => attesa.risolvi(true)); await tick(3000);
    expect(nuovo.salva).toHaveBeenCalledExactlyOnceWith(true); expect(h.result.current.errore).toBeNull();
  });
  it("lo smontaggio prima del debounce non genera scritture e non promette recupero", async () => {
    const o = base(); const h = renderHook(() => useAutosavePos(o));
    await tick(2000); h.unmount(); await tick(30000); expect(o.salva).not.toHaveBeenCalled();
  });
});
