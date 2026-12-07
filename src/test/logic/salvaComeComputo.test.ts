// Il preventivo da WhatsApp salvato come computo metrico dell'azienda (07/12/2026).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { salvaPreventivoBozza } from "../../../supabase/functions/whatsapp-ai-processor/tools/ufficio/salva_preventivo_bozza";

const MSG = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
let chiamate: { fn: string; args: Record<string, unknown> }[] = [];
let rispostaRpc: { data: unknown; error: unknown } = { data: null, error: null };
const ctx = () => ({
  user_id: "utente", company_id: "azienda", kind: "admin", sourceMessageId: MSG,
  supabase: {
    from: () => { const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { impostazioni: { formatoPredefinito: "cliente", condizioni: "Validità 30 giorni" } }, error: null }) }; return q; },
    rpc: async (fn: string, args: Record<string, unknown>) => { chiamate.push({ fn, args }); return rispostaRpc; },
  },
}) as never;
const anteprima = { client_name: "Mario Bianchi", title: "Bagno", default_vat_rate: 10,
  items: [{ name: "Demolizione", quantity: 6, unit_of_measure: "mq", unit_price: 19, vat_rate: 10 }] };

beforeEach(() => { chiamate = []; vi.stubGlobal("Deno", { env: { get: () => undefined } }); });

describe("salvataggio come computo", () => {
  it("chiama whatsapp_salva_computo a nome di chi scrive, con l'id del messaggio", async () => {
    rispostaRpc = { data: { id: MSG, revision: 1, gia_salvato: false }, error: null };
    const r = await salvaPreventivoBozza(ctx(), { ...anteprima, come_computo: true, invia_pdf_qui: true });
    expect(chiamate[0].fn).toBe("whatsapp_salva_computo");
    expect(chiamate[0].args).toMatchObject({ p_utente: "utente", p_azienda: "azienda", p_id: MSG, p_totale: 125.4 });
    expect((chiamate[0].args.p_payload as Record<string, unknown>).condizioni).toBe("Validità 30 giorni");
    expect(r).toMatchObject({ ok: true, data: { computo_id: MSG, totale_eur: 125.4 } });
    expect(r.user_message).toMatch(/Computo salvato in Preventivi: «Bagno», 1 voci/);
    expect(r.user_message).toMatch(/preventivi\/computo\?bozza=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee&esistente=1/);
  });
  it("permesso negato: lo dice, niente computo", async () => {
    rispostaRpc = { data: null, error: { code: "42501" } };
    expect(await salvaPreventivoBozza(ctx(), { ...anteprima, come_computo: true })).toMatchObject({ ok: false, error: "computo_non_salvato" });
  });
  it("dati mancanti: chiede quelli, senza chiamare il database", async () => {
    const r = await salvaPreventivoBozza(ctx(), { client_name: "Mario Bianchi", items: [{ name: "X", quantity: 1, unit_price: 5 }], come_computo: true });
    expect(r).toMatchObject({ ok: false, error: "computo_da_completare" });
    expect(chiamate).toHaveLength(0);
  });
});
