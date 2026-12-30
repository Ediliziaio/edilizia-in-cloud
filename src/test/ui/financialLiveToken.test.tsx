// Con la libreria vera e un server finto: il primo ascolto aperto all'avvio deve partire col token
// dell'utente. Senza, il server lo registra come anonimo, rifiuta il filtro per company_id
// («invalid column for filter company_id») e la schermata non si aggiorna più in diretta.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useFinancialLive } from "@/hooks/useFinancialLive";
import { supabase } from "@/integrations/supabase/client";

const server = vi.hoisted(() => ({ token: "token-dell-utente", iscrizioni: [] as Array<{ topic: string; accessToken?: string }> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "company_admin", effectiveCompany: { id: "c1" } }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  // Il collegamento si apre subito e annota con quale token parte ogni iscrizione.
  class Collegamento {
    readyState = 0; bufferedAmount = 0;
    onopen: (() => void) | null = null; onclose: ((e: unknown) => void) | null = null;
    onmessage: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null;
    constructor(public url: string) { setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0); }
    send(dati: unknown) {
      if (typeof dati !== "string") return;
      const [, , topic, evento, contenuto] = JSON.parse(dati);
      if (evento === "phx_join") server.iscrizioni.push({ topic, accessToken: contenuto.access_token });
    }
    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  }
  // La sessione salvata arriva dopo il collegamento, come quando leggerla richiede tempo.
  const sessione = JSON.stringify({
    access_token: server.token, refresh_token: "r", token_type: "bearer", expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u1", aud: "authenticated" },
  });
  const storage = {
    getItem: (chiave: string) => new Promise<string | null>(ok => setTimeout(() => ok(chiave === "prova" ? sessione : null), 100)),
    setItem: async () => {}, removeItem: async () => {},
  };
  return { supabase: createClient("http://127.0.0.1:54321", "chiave-pubblica", {
    auth: { storage, storageKey: "prova", persistSession: true, autoRefreshToken: false },
    global: { fetch: async () => new Response("null", { headers: { "content-type": "application/json" } }) },
    realtime: { transport: Collegamento as unknown as typeof WebSocket },
  }) };
});

afterEach(async () => { cleanup(); await supabase.removeAllChannels(); await supabase.realtime.disconnect(); });

it("l'aggiornamento in diretta della finanza si iscrive col token dell'utente, non da anonimo", async () => {
  const client = new QueryClient();
  renderHook(useFinancialLive, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(server.iscrizioni).not.toHaveLength(0), { timeout: 4000 });
  expect(server.iscrizioni[0].topic).toMatch(/^realtime:finanza-live:c1:/);
  expect(server.iscrizioni[0].accessToken).toBe(server.token);
  client.clear();
});
