// Il preventivo da WhatsApp salvato come computo metrico dell'azienda (07/12/2026):
// le voci passano all'edge computo-whatsapp, che applica il modello e salva a nome di chi scrive.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { salvaPreventivoBozza } from "../../../supabase/functions/whatsapp-ai-processor/tools/ufficio/salva_preventivo_bozza";

const MSG = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
let chiamate: { url: string; body: Record<string, unknown> }[] = [];
let risposta: { status: number; body: unknown } = { status: 200, body: {} };
const ctx = () => ({ user_id: "11111111-2222-4333-8444-555555555555", company_id: "d2000000-0000-4000-a000-000000000002", kind: "admin", sourceMessageId: MSG, supabase: {} }) as never;
const anteprima = { client_name: "Mario Bianchi", title: "Bagno", default_vat_rate: 10,
  items: [{ name: "Demolizione", quantity: 6, unit_of_measure: "mq", unit_price: 19, vat_rate: 10 }] };

beforeEach(() => {
  chiamate = [];
  vi.stubGlobal("Deno", { env: { get: (k: string) => ({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chiave" } as Record<string, string>)[k] } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    chiamate.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(risposta.body), { status: risposta.status });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("salvataggio come computo", () => {
  it("manda all'edge i soli campi del bot, a nome di chi scrive, con l'id del messaggio", async () => {
    risposta = { status: 200, body: { success: true, id: MSG, titolo: "Bagno", voci: 1, totale: 125.4, gia_salvato: false } };
    const r = await salvaPreventivoBozza(ctx(), { ...anteprima, come_computo: true, invia_pdf_qui: true });
    expect(chiamate[0].url).toBe("https://x.supabase.co/functions/v1/computo-whatsapp");
    expect(chiamate[0].body).toMatchObject({ azione: "crea", per_utente: "11111111-2222-4333-8444-555555555555", id: MSG });
    const parziale = chiamate[0].body.parziale as Record<string, unknown>;
    expect(Object.keys(parziale).sort()).toEqual(["committente", "ivaAliquota", "ivaModalita", "titolo", "voci"]);
    expect(r).toMatchObject({ ok: true, data: { computo_id: MSG, totale_eur: 125.4, titolo: "Bagno" } });
    expect(r.user_message).toMatch(/Computo salvato in Preventivi: «Bagno», 1 voci/);
    expect(r.user_message).toMatch(/preventivi\/computo\?bozza=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee&esistente=1/);
  });
  it("permesso negato: lo dice, niente computo", async () => {
    risposta = { status: 403, body: { success: false, error: "non_autorizzato" } };
    const r = await salvaPreventivoBozza(ctx(), { ...anteprima, come_computo: true });
    expect(r).toMatchObject({ ok: false, error: "computo_non_salvato" });
    expect(r.user_message).toMatch(/permesso/);
  });
  it("dati mancanti: chiede quelli, senza chiamare il server", async () => {
    const r = await salvaPreventivoBozza(ctx(), { client_name: "Mario Bianchi", items: [{ name: "X", quantity: 1, unit_price: 5 }], come_computo: true });
    expect(r).toMatchObject({ ok: false, error: "computo_da_completare" });
    expect(chiamate).toHaveLength(0);
  });
});
