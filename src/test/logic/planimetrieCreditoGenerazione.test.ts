import { describe, expect, it, vi } from "vitest";
import { leggiRispostaAI } from "@/components/planimetrie/editor/generazione";
import { deductRenderCreditSafe, refundRenderCreditSafe } from "../../../supabase/functions/_shared/renderCreditDeduct";
import { statoCreditoDopoRimborso } from "../../../supabase/functions/planimetria-genera/credito";

const richiesta = { companyId: "azienda", sessionId: "tentativo" };

describe("Credito della generazione planimetria", () => {
  it.each([
    [{ status: "refunded", refunded: 1 }, "rimborsato"],
    [{ status: "refunded" }, "rimborsato"],
    [{ status: "already_refunded" }, "rimborsato"],
    [{ status: "refunded", refunded: 0 }, "non_addebitato"],
    [{ status: "no_consume" }, "incerto"],
    [{ status: "skipped" }, "incerto"],
  ])("interpreta il risultato della RPC di rimborso %j", async (data, credito) => {
    const rpc = vi.fn().mockResolvedValue({ data, error: null });
    const rimborso = await refundRenderCreditSafe({ rpc }, richiesta);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("refund_render_credit_v1", expect.objectContaining({
      _company_id: richiesta.companyId, _session_id: richiesta.sessionId,
    }));
    const risposta = leggiRispostaAI({
      success: false, messaggio: "Tavola non leggibile.", stato_credito: statoCreditoDopoRimborso(rimborso),
    }, 422);
    expect(risposta).toMatchObject({ ok: false, motivo: "non_riuscita", credito });
  });

  it("un addebito legacy riuscito può non avere un movimento per la sessione", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ error: { message: "v3 non disponibile" } })
      .mockResolvedValueOnce({ data: { status: "ok" }, error: null })
      .mockResolvedValueOnce({ data: { status: "no_consume" }, error: null });
    const addebito = await deductRenderCreditSafe({ rpc }, richiesta);
    expect(addebito).toMatchObject({ status: "ok", version: "v2", ledger_id: null });
    expect(statoCreditoDopoRimborso(await refundRenderCreditSafe({ rpc }, richiesta))).toBe("incerto");
  });

  it("mantiene l’esito contabile su errori HTTP e non promette rimborsi senza conferma", () => {
    expect(leggiRispostaAI({ errore: "Server", stato_credito: "rimborsato" }, 500))
      .toMatchObject({ ok: false, motivo: "non_risponde", credito: "rimborsato" });
    expect(leggiRispostaAI({ codice: "crediti", stato_credito: "non_addebitato" }, 402))
      .toMatchObject({ ok: false, motivo: "crediti", credito: "non_addebitato" });
    expect(leggiRispostaAI(null, null)).toMatchObject({ ok: false, credito: "incerto" });
    expect(leggiRispostaAI({ stato_credito: "sconosciuto" }, 422)).toMatchObject({ ok: false, credito: "incerto" });
  });
});
