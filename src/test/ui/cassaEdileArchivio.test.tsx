import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { CassaEdileVersamenti } from "@/pages/azienda/personale/tabs/CassaEdileVersamenti";

const db = vi.hoisted(() => ({ errore: "" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from(tabella: string) {
    const lista = tabella === "scadenze" ? [] : Array.from({length: 36}, (_, i) => ({
      id: String(i), scadenza_id: String(i), mese: 12 - Math.floor(i / 3), anno: 2026,
      cassa: "Cassa " + i, importo: 100, data_scadenza: "2026-12-20",
    }));
    let righe = lista;
    return {
      select(){return this;}, eq(){return this;}, order(){return this;}, in(){return this;},
      limit(n: number){righe = lista.slice(0,n);return this;},
      range(a: number,b: number){righe = lista.slice(a,b+1);return this;},
      then(ok: (v: unknown) => unknown){return Promise.resolve({ data: righe, error: db.errore === tabella ? new Error("offline") : null }).then(ok);},
    };
  },
}}));
afterEach(() => { cleanup(); db.errore = ""; });
function apri() {
  const client = new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  render(<MemoryRouter><QueryClientProvider client={client}><CassaEdileVersamenti companyId="a" anno="2026" mese="1" canEdit /></QueryClientProvider></MemoryRouter>);
}
it("mostra anche gennaio con tre casse al mese",async () => {
  apri();
  expect(await screen.findByText(/Cassa 35 gennaio 2026/i)).toBeInTheDocument();
});
it.each(["cassa_edile_versamenti","scadenze"])("se fallisce %s non dichiara l'archivio vuoto",async tabella => {
  db.errore = tabella;
  apri();
  expect(await screen.findByRole("alert")).toHaveTextContent("Riprova");
  expect(screen.queryByText(/Nessun versamento registrato/)).toBeNull();
});
