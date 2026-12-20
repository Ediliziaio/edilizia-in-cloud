import type { Plugin } from "vite";

// Vale per il server di sviluppo. Le build pubblicate mantengono la loro destinazione.
export function verificaSupabaseLocale(url: string | undefined, consenso?: string) {
  if (!url || consenso === "1") return;
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  if (host === "rsbrguhkodgnqfomrevo.supabase.co") {
    throw new Error("Il server locale punta a Supabase di produzione. Configura VITE_SUPABASE_URL e la relativa chiave di prova in .env.development.local. Solo per una diagnosi autorizzata avvia il comando con EIC_CONSENTI_PRODUZIONE_LOCALE=1.");
  }
}

export function supabaseLocale(): Plugin {
  return {
    name: "eic-supabase-locale",
    apply: "serve",
    configureServer(server) {
      verificaSupabaseLocale(server.config.env.VITE_SUPABASE_URL, process.env.EIC_CONSENTI_PRODUZIONE_LOCALE);
    },
  };
}
