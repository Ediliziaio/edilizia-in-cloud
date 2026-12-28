import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
import type { DocumentoFiscale } from "@/types/fatturazione";

const salva = vi.fn(async (_: unknown) => ({ version: 2 }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useUpdateDocumento: () => ({ mutateAsync: salva, isPending: false }) }));

// Difetto 48: aprire «Nuovo documento» e uscire lasciava una bozza vuota.
const nata = "2026-12-29T00:00:00Z";
const bozza = { id: "d1", tipo: "fattura", stato: "bozza", righe: [], version: 1, created_at: nata, updated_at: nata } as unknown as DocumentoFiscale;
const passa = () => act(async () => { await vi.advanceTimersByTimeAsync(2500); });

describe("bozza appena aperta", () => {
  beforeEach(() => { vi.useFakeTimers(); salva.mockClear(); });
  afterEach(() => { vi.useRealTimers(); });

  it("le proposte del programma su una bozza vuota non la salvano", async () => {
    const { result } = renderHook(() => useEditorState(bozza));
    act(() => result.current.dispatch({ type: "SET_FIELD", field: "metodo_pagamento_codice", value: "MP05" }));
    await passa();
    expect(salva).not.toHaveBeenCalled();
  });

  it("appena c'è qualcosa si salva da sola", async () => {
    const { result } = renderHook(() => useEditorState(bozza));
    act(() => result.current.dispatch({ type: "SET_FIELD", field: "note_documento", value: "Prova" }));
    await passa();
    expect(salva).toHaveBeenCalledTimes(1);
  });

  it("a mano si salva anche vuota", async () => {
    const { result } = renderHook(() => useEditorState(bozza));
    await act(async () => { await result.current.saveNow(); });
    expect(salva).toHaveBeenCalledTimes(1);
  });
});
