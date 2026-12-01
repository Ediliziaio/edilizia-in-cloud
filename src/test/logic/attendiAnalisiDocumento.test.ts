import { describe, expect, it, vi } from "vitest";
import { attendiAnalisiDocumento } from "@/lib/documenti/attendiAnalisiDocumento";

function banco(status: string[] = ["processing", "success"]) {
  let tempo = 0;
  const invoca = vi.fn().mockResolvedValueOnce({ data: { status: "processing", analysis_id: "own-analysis", retry_after_seconds: 3 }, error: null })
    .mockResolvedValue({ data: { status: "success", analysis_id: "own-analysis", doc_type: "ddt", cached: true }, error: null });
  const leggiStato = vi.fn(async (id: string): Promise<{ status: string | null; error: unknown; errorMessage?: string | null }> => {
    if (id !== "own-analysis") throw new Error("Lettura fuori scope");
    return { status: status.shift() ?? "processing", error: null };
  });
  const aspetta = vi.fn(async (ms: number) => { tempo += ms; });
  return { invoca, leggiStato, aspetta, ora: () => tempo };
}
describe("attesa analisi OCR condivisa", () => {
  it("202: controlla la riga senza riavviare AI o riscaricare file a ogni attesa", async () => {
    const b = banco();
    const r = await attendiAnalisiDocumento(b);
    expect(r.data).toMatchObject({ cached: true, doc_type: "ddt" });
    expect(b.invoca).toHaveBeenCalledTimes(2);
    expect(b.invoca.mock.calls).toEqual([[], ["own-analysis"]]);
    expect(b.leggiStato.mock.calls).toEqual([["own-analysis"], ["own-analysis"]]);
  });
  it("mantiene la risposta legacy pronta senza polling", async () => {
    const b = banco(); b.invoca.mockReset().mockResolvedValue({ data: { doc_type: "ddt" }, error: null });
    expect((await attendiAnalisiDocumento(b)).data).toEqual({ doc_type: "ddt" });
    expect(b.leggiStato).not.toHaveBeenCalled();
  });
  it("mantiene errori 402/409 del server senza retry automatici", async () => {
    const b = banco(), errore = { message: "analysis_reconciliation_required", context: {} };
    b.invoca.mockReset().mockResolvedValue({ data: null, error: errore });
    expect((await attendiAnalisiDocumento(b)).error).toBe(errore);
    expect(b.invoca).toHaveBeenCalledTimes(1);
  });
  it("si ferma su failed senza nuova chiamata AI", async () => {
    const b = banco(["failed"]);
    await expect(attendiAnalisiDocumento(b)).rejects.toMatchObject({ motivo: "analisi_fallita" });
    expect(b.invoca).toHaveBeenCalledTimes(1);
  });
  it("rispetta deadline e mantiene solo il polling limitato", async () => {
    const b = banco([]);
    await expect(attendiAnalisiDocumento({ ...b, durataMassimaMs: 6500 })).rejects.toMatchObject({ motivo: "scaduta" });
    expect(b.ora()).toBe(6500);
    expect(b.invoca).toHaveBeenCalledTimes(1);
    expect(b.leggiStato).toHaveBeenCalledTimes(2);
  });
  it("annullare/chiudere la sessione impedisce ulteriori invii", async () => {
    const b = banco(); let attiva = true;
    b.aspetta.mockImplementation(async () => { attiva = false; });
    await expect(attendiAnalisiDocumento({ ...b, attiva: () => attiva })).rejects.toMatchObject({ motivo: "annullata" });
    expect(b.invoca).toHaveBeenCalledTimes(1);
    expect(b.leggiStato).not.toHaveBeenCalled();
  });
  it("errore di lettura RLS/rete non scatena una nuova analisi", async () => {
    const b = banco(); b.leggiStato.mockResolvedValue({ status: null, error: new Error("network") });
    await expect(attendiAnalisiDocumento(b)).rejects.toMatchObject({ motivo: "stato_non_disponibile" });
    expect(b.invoca).toHaveBeenCalledTimes(1);
  });
  it("si ferma subito su esito provider incerto senza attendere o riavviare AI", async () => {
    const b = banco();
    b.leggiStato.mockResolvedValue({ status: "processing", error: null, errorMessage: "analysis_outcome_uncertain" });
    await expect(attendiAnalisiDocumento(b)).rejects.toMatchObject({ motivo: "riconciliazione_richiesta" });
    expect(b.invoca).toHaveBeenCalledTimes(1);
    expect(b.leggiStato).toHaveBeenCalledTimes(1);
  });
  it("non segue analysis_id diversi nella risposta finale", async () => {
    const b = banco(["review_required"]);
    b.invoca.mockReset().mockResolvedValueOnce({ data: { status: "processing", analysis_id: "own-analysis" }, error: null })
      .mockResolvedValue({ data: { status: "success", analysis_id: "other" }, error: null });
    await expect(attendiAnalisiDocumento(b)).rejects.toMatchObject({ motivo: "risposta_non_valida" });
    expect(b.invoca).toHaveBeenCalledTimes(2);
  });
});
