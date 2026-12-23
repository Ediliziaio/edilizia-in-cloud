import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { spedisciAvvisoDatabase } from "../../../supabase/functions/ops-canarino/avvisoDatabase.ts";

/**
 * «Edilizia in Cloud non risponde» parte dal database e deve uscire da Elastic
 * (da Resend solo gli accessi, 23/12/2026) anche quando il database non accetta
 * connessioni: quindi senza leggere niente.
 */
const corpo = { oggetto: "Edilizia in Cloud non risponde", html: "<p>x</p>", destinatari: ["uno@example.com", "UNO@example.com ", "due@example.com"] };
const riuscito = () => vi.fn().mockResolvedValue({ ok: true, status: 200, body: {} });

describe("gli avvisi scritti dal database", () => {
  it("escono da Elastic come email di servizio, col mittente di chi chiama", async () => {
    const invia = riuscito();
    const r = await spedisciAvvisoDatabase({ ...corpo, da: "Prova <noreply@mkt.example.com>" }, "chiave", invia);
    expect(r).toEqual({ stato: 200, esito: { ok: true, destinatari: 2 } });
    expect(invia).toHaveBeenCalledWith(
      "elastic_email",
      "chiave",
      { from: "Prova <noreply@mkt.example.com>", to: ["uno@example.com", "due@example.com"], subject: corpo.oggetto, html: corpo.html },
      { stream: "marketing", elasticTransactionalClass: true, disableNativeTracking: true },
    );
  });

  it("senza mittente usa il dominio che Elastic accetta", async () => {
    const invia = riuscito();
    await spedisciAvvisoDatabase(corpo, "chiave", invia);
    expect(invia.mock.calls[0][2].from).toMatch(/@mkt\.eic-mail\.com>$/);
  });

  it("richiesta incompleta o chiave mancante: lo dice, non spedisce", async () => {
    const invia = riuscito();
    expect((await spedisciAvvisoDatabase({ ...corpo, destinatari: ["non-un-indirizzo"] }, "chiave", invia)).stato).toBe(400);
    expect((await spedisciAvvisoDatabase({ ...corpo, oggetto: "" }, "chiave", invia)).stato).toBe(400);
    expect((await spedisciAvvisoDatabase(corpo, "", invia)).stato).toBe(500);
    expect(invia).not.toHaveBeenCalled();
  });

  it("se Elastic rifiuta, il motivo resta scritto nella risposta", async () => {
    const invia = vi.fn().mockResolvedValue({ ok: false, status: 400, body: { Error: "Your plan expired" } });
    const r = await spedisciAvvisoDatabase(corpo, "chiave", invia);
    expect(r.stato).toBe(502);
    expect(r.esito.error).toContain("Your plan expired");
  });

  it("non tocca il database: né qui né nel ramo che lo chiama", () => {
    const modulo = readFileSync("supabase/functions/ops-canarino/avvisoDatabase.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(modulo).not.toMatch(/supabase-js|createClient|getPlatformSetting|sendEmailUnified/);
    const indice = readFileSync("supabase/functions/ops-canarino/index.ts", "utf8");
    const ramo = indice.slice(indice.indexOf('if (modo === "avviso")'), indice.indexOf('if (modo === "credito-ai")'));
    expect(ramo).toContain("spedisciAvvisoDatabase(");
    expect(ramo).not.toMatch(/supabase\b|getPlatformSetting|destinatariSuperAdmin/);
  });
});
