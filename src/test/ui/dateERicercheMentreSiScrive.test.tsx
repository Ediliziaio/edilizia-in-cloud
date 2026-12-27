import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampoDataSalvata } from "@/components/orders/CampoDataSalvata";
import { useTestoNellIndirizzo } from "@/hooks/useTestoNellIndirizzo";
import { dataScrittaPerIntero } from "@/lib/dataScritta";
import { percentualiFasi } from "@/lib/orders/percentualiFasi";
import { editorReducer } from "@/pages/azienda/fatturazione/editor/useEditorState";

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

it("righe di fattura salvate senza id: ognuna ne riceve uno suo", () => {
  const riga = { descrizione: "Posa", quantita: 1, prezzo_unitario: 10 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = editorReducer({} as any, { type: "INIT", payload: { stato: "inviata", righe: [riga, { ...riga, id: "x" }, riga] } as any });
  const id = s.righe.map((r) => r.id);
  expect(new Set(id).size).toBe(3); expect(id[1]).toBe("x"); expect(id.every(Boolean)).toBe(true);
});
