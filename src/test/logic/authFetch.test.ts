import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, isAuthSessionMissingError } from "@supabase/supabase-js";
import { creaFetchAuthConRipresa, PAUSA_RIPRESA_AUTH_MS } from "@/integrations/supabase/authFetch";

const url = "https://example.supabase.co/auth/v1/user";
const risposta = () => new Response(JSON.stringify({ id: "utente-sintetico" }), {
  headers: { "content-type": "application/json" },
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ripresa della verifica sessione nel trasporto Supabase", () => {
  it("recupera un'interruzione breve prima che il SDK la tratti come errore", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(risposta());
    const errori = vi.spyOn(console, "error");
    const client = createClient("https://example.supabase.co", "chiave-pubblica-sintetica", {
      global: { fetch: creaFetchAuthConRipresa(fetch) },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const richiesta = client.auth.getUser("token-sintetico");
    await vi.advanceTimersByTimeAsync(PAUSA_RIPRESA_AUTH_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const esito = await richiesta;
    expect(esito.error).toBeNull();
    expect(esito.data.user?.id).toBe("utente-sintetico");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[0]);
    expect(errori).not.toHaveBeenCalled();
  });

  it("mantiene l'errore quando anche il secondo tentativo fallisce, senza loop", async () => {
    const errore = new TypeError("Failed to fetch");
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(errore);
    const richiesta = creaFetchAuthConRipresa(fetch)(url);
    const verifica = expect(richiesta).rejects.toBe(errore);
    await vi.advanceTimersByTimeAsync(PAUSA_RIPRESA_AUTH_MS * 10);
    await verifica;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("non ripete eccezioni diverse dagli errori di rete", async () => {
    const errore = new Error("Errore applicativo");
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(errore);
    await expect(creaFetchAuthConRipresa(fetch)(url)).rejects.toBe(errore);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("riprende una lettura scaduta, senza cambiare il limite dei singoli tentativi", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"))
      .mockResolvedValueOnce(risposta());
    const richiesta = creaFetchAuthConRipresa(fetch)(url);
    await vi.advanceTimersByTimeAsync(PAUSA_RIPRESA_AUTH_MS);
    expect((await richiesta).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 429, 500, 503])("non ripete o modifica una risposta HTTP %s", async status => {
    const res = new Response("errore server originale", { status });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(res);
    expect(await creaFetchAuthConRipresa(fetch)(url)).toBe(res);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("una revoca dopo l'interruzione arriva intatta al SDK", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "session_not_found", message: "Session missing" }), {
        status: 403,
        headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" },
      }));
    const client = createClient("https://example.supabase.co", "chiave-pubblica-sintetica", {
      global: { fetch: creaFetchAuthConRipresa(fetch) },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const richiesta = client.auth.getUser("token-sintetico");
    await vi.advanceTimersByTimeAsync(PAUSA_RIPRESA_AUTH_MS);
    const esito = await richiesta;
    expect(isAuthSessionMissingError(esito.error)).toBe(true);
    expect(esito.data.user).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [url, "PUT"],
    [url, "POST"],
    ["https://example.supabase.co/auth/v1/token", "POST"],
    ["https://example.supabase.co/rest/v1/orders", "GET"],
    ["https://example.supabase.co/rest/v1/orders", "POST"],
    ["https://example.supabase.co/functions/v1/create-order", "POST"],
  ])("non ripete altre operazioni: %s %s", async (input, method) => {
    const errore = new TypeError("Failed to fetch");
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(errore);
    await expect(creaFetchAuthConRipresa(fetch)(input, { method })).rejects.toBe(errore);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rispetta una cancellazione durante l'attesa, anche con input Request", async () => {
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError("Failed to fetch"));
    const richiesta = creaFetchAuthConRipresa(fetch)(new Request(url, { signal: controller.signal }));
    const verifica = expect(richiesta).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await vi.advanceTimersByTimeAsync(PAUSA_RIPRESA_AUTH_MS);
    await verifica;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("non ripete richieste se la rete diventa assente durante l'attesa", async () => {
    let online = true;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    const errore = new TypeError("Failed to fetch");
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(errore);
    const richiesta = creaFetchAuthConRipresa(fetch)(new URL(url));
    const verifica = expect(richiesta).rejects.toBe(errore);
    await vi.advanceTimersByTimeAsync(0);
    online = false;
    await vi.advanceTimersByTimeAsync(PAUSA_RIPRESA_AUTH_MS);
    await verifica;
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
