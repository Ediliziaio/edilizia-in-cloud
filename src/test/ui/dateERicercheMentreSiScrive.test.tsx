import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampoDataSalvata } from "@/components/orders/CampoDataSalvata";
import { useTestoNellIndirizzo } from "@/hooks/useTestoNellIndirizzo";
import { dataScrittaPerIntero } from "@/lib/dataScritta";
import { ricercaCommesse } from "@/lib/orders/ricercaCommesse";
import { percentualiFasi } from "@/lib/orders/percentualiFasi";

describe("la data si salva quando è intera", () => {
  it("un anno a metà non è una data", () => {
    expect(["0002-01-11", "0202-01-11", "2027-02-30", ""].map(dataScrittaPerIntero)).toEqual([false, false, false, false]);
    expect(dataScrittaPerIntero("2027-01-11")).toBe(true);
  });
  it("mentre si scrive non salva; all'uscita salva una volta", () => {
    const salva = vi.fn();
    render(<CampoDataSalvata aria-label="Inizio" valore="2027-01-05" onSalva={salva} />);
    const campo = screen.getByLabelText("Inizio");
    fireEvent.change(campo, { target: { value: "0002-01-11" } });
    fireEvent.change(campo, { target: { value: "2027-01-11" } });
    expect(salva).not.toHaveBeenCalled();
    fireEvent.blur(campo);
    expect(salva).toHaveBeenCalledTimes(1); expect(salva).toHaveBeenCalledWith("2027-01-11");
  });
  it("incompleta o rifiutata torna quella di prima; svuotata salva nulla", () => {
    const salva = vi.fn((): boolean | void => false);
    render(<CampoDataSalvata aria-label="Fine" valore="2027-01-05" onSalva={salva} />);
    const campo = screen.getByLabelText("Fine");
    fireEvent.change(campo, { target: { value: "0202-01-11" } }); fireEvent.blur(campo);
    expect(salva).not.toHaveBeenCalled(); expect(campo).toHaveValue("2027-01-05");
    fireEvent.change(campo, { target: { value: "2027-01-11" } }); fireEvent.blur(campo);
    expect(campo).toHaveValue("2027-01-05");
    salva.mockReturnValue(undefined);
    fireEvent.change(campo, { target: { value: "" } }); fireEvent.blur(campo);
    expect(salva).toHaveBeenLastCalledWith(null);
  });
});

it("chiudendo con la data scritta (Esc) si salva lo stesso, una volta sola", () => {
  const salva = vi.fn();
  const { unmount } = render(<CampoDataSalvata aria-label="Inizio" valore={null} onSalva={salva} />);
  fireEvent.change(screen.getByLabelText("Inizio"), { target: { value: "2027-01-11" } });
  unmount();
  expect(salva).toHaveBeenCalledTimes(1); expect(salva).toHaveBeenCalledWith("2027-01-11");
  const altra = render(<CampoDataSalvata aria-label="Inizio" valore={null} onSalva={salva} />);
  fireEvent.change(screen.getByLabelText("Inizio"), { target: { value: "0202-01-11" } });
  altra.unmount();
  expect(salva).toHaveBeenCalledTimes(1);
  // Cambiata da fuori mentre si scriveva: nel campo c'è la nuova, e la vecchia scrittura non parte.
  const terza = render(<CampoDataSalvata aria-label="Inizio" valore={null} onSalva={salva} />);
  fireEvent.change(screen.getByLabelText("Inizio"), { target: { value: "2027-01-11" } });
  terza.rerender(<CampoDataSalvata aria-label="Inizio" valore="2027-02-01" onSalva={salva} />);
  terza.unmount();
  expect(salva).toHaveBeenCalledTimes(1);
});

it("la ricerca delle commesse guarda anche il cliente collegato, parola per parola", () => {
  const chiamate: unknown[][] = [];
  const q = { or(...a: unknown[]) { chiamate.push(a); return this; } };
  const r = ricercaCommesse("Mario Conti", ["order_code"]);
  expect(r.colonne).toBe(",cerca_cliente_0:profiles!orders_customer_id_fkey(),cerca_cliente_1:profiles!orders_customer_id_fkey()");
  r.applica(q);
  expect(chiamate).toHaveLength(4);
  expect(chiamate[1][0]).toContain("cerca_cliente_0.not.is.null");
  expect(chiamate[2]).toEqual([expect.stringContaining("business_name.ilike.%"), { referencedTable: "cerca_cliente_1" }]);
  expect(ricercaCommesse("", ["order_code"]).colonne).toBe("");
});

describe("la ricerca non perde le lettere", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it("l'indirizzo in ritardo non riscrive il campo, un cambio da fuori sì", () => {
    const scrivi = vi.fn();
    const { result, rerender } = renderHook(({ url }) => useTestoNellIndirizzo(url, scrivi), { initialProps: { url: "" } });
    act(() => result.current[1]("L")); act(() => { vi.advanceTimersByTime(300); });
    expect(scrivi).toHaveBeenCalledWith("L");
    act(() => result.current[1]("La"));
    rerender({ url: "L" });
    expect(result.current[0]).toBe("La");
    act(() => { vi.advanceTimersByTime(300); }); rerender({ url: "La" });
    expect(scrivi).toHaveBeenLastCalledWith("La"); expect(result.current[0]).toBe("La");
    rerender({ url: "" });
    expect(result.current[0]).toBe("");
  });
});

it("la percentuale della fase col suo nome", () => {
  expect(percentualiFasi([{ phase_id: "a", percentuale: 40 }, { phase_id: "b", percentuale: 0 }], new Map([["a", "Scavi"]]), "fase")).toEqual([{ nome: "Scavi", percentuale: 40 }]);
});
