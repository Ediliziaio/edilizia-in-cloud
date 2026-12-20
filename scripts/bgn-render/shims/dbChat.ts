import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";

// Ogni render usa solo il client RLS della sua richiesta, anche con più aziende concorrenti.
export const richieste = new AsyncLocalStorage<SupabaseClient>();
export const supabase = new Proxy({} as SupabaseClient, {
  get(_, key) {
    const client = richieste.getStore();
    if (!client) throw new Error("Sessione PDF assente");
    const value = Reflect.get(client, key);
    return typeof value === "function" ? value.bind(client) : value;
  }
});
