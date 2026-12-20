// Voce del conto economico del cantiere: la tendina dei conti di costo, la colonna «Voce di cantiere»
// e la riga «Costi da classificare» del conto economico. Senza tabella delle scelte: proposta di serie.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ risposta: { data: null as unknown, error: null as unknown } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "d2000000-0000-4000-a000-000000000002" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order"]) q[k] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(m.risposta).then(ok);
  return { supabase: { from: () => q } };
});

import { useVociCantiereAzienda } from "@/hooks/useVociCantiereAzienda";
import { SceltaVoceCantiere } from "@/components/costi/SceltaVoceCantiere";
import { VoceCantiereDelCosto } from "@/components/costi/VoceCantiereDelCosto";
import { ContoEconomicoMacroVoci } from "@/components/orders/ContoEconomicoMacroVoci";
import { contoEconomicoCommessa } from "@/lib/orders/contoEconomicoCommessa";
import { mappaContoVoce } from "@/lib/orders/vociCantierePerConto";

const conClient = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

afterEach(cleanup);

it("tabella non ancora creata (PGRST205): nessuna scelta, nessun errore", async () => {
  m.risposta = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.conti_costo_voce_cantiere' in the schema cache" } };
  const { result } = renderHook(() => useVociCantiereAzienda(), { wrapper: conClient() });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.isError).toBe(false);
  expect(result.current.tabellaPresente).toBe(false);
  expect(result.current.mappa.size).toBe(0);
});

it("tabella presente: le scelte dell'azienda diventano la mappa", async () => {
  m.risposta = { data: [{ id: "1", company_id: "d2", conto: "Trasporti_noleggi", chiave: "trasporti noleggi", voce: "cantiere" }], error: null };
  const { result } = renderHook(() => useVociCantiereAzienda(), { wrapper: conClient() });
  await waitFor(() => expect(result.current.tabellaPresente).toBe(true));
  expect(result.current.mappa.get("trasporti noleggi")).toBe("cantiere");
});

it("la tendina mostra la proposta di serie e resta spenta finché la tabella non c'è", () => {
  const { container } = render(<SceltaVoceCantiere conto="Materiali edili" mappa={new Map()} modifica tabellaPresente={false} onSalva={async () => undefined} />);
  // UniformSelect tiene la <select> nativa come fonte e disegna il menu sopra.
  const tendina = container.querySelector("select")!;
  expect(screen.getByRole("combobox", { name: /Materiali edili/ })).toBeTruthy();
  expect(tendina.disabled).toBe(true);
  expect(tendina.value).toBe("");
  expect(tendina.options[0].textContent).toBe("Proposta: Materiali e articoli");
  // La proposta non si ripete fra le scelte.
  expect([...tendina.options].map((o) => o.value)).not.toContain("materiali");
});

it("con la scelta salvata la tendina la mostra; un conto senza proposta è «Da scegliere»", () => {
  const mappa = mappaContoVoce([{ conto: "utenze", voce: "cantiere" }]);
  const { container } = render(<>
    <SceltaVoceCantiere conto="Utenze" mappa={mappa} modifica tabellaPresente onSalva={async () => undefined} />
    <SceltaVoceCantiere conto="Finestre Legno-Alluminio" mappa={mappa} modifica tabellaPresente onSalva={async () => undefined} />
  </>);
  const [utenze, finestre] = [...container.querySelectorAll("select")];
  expect(utenze.value).toBe("cantiere");
  expect(utenze.disabled).toBe(false);
  expect(finestre.options[0].textContent).toBe("Da scegliere");
});

it("la colonna «Voce di cantiere» e la riga «Costi da classificare» del conto", () => {
  m.risposta = { data: [], error: null };
  const Client = conClient();
  render(<Client><VoceCantiereDelCosto costo={{ category: "materiali", amount: 1200, ripartizione_categorie: [{ categoria: "materiali", importo: 1000 }, { categoria: "trasporti", importo: 200 }] }} mappa={new Map()} /></Client>);
  expect(screen.getByText("Materiali +1")).toBeTruthy();
  const conto = contoEconomicoCommessa({
    ricavi: 50000, avanzamentoPct: 40, previsto: null, struttura: { mensile: null, mesiPrevisti: null, mesiMaturati: null },
    consuntivo: { acquisti: 1000, magazzino: 0, manodopera: 0, persone: 0, provvigioni: 0, rimborsi: 0, errori: 0, diretti: 700, direttiPerTipo: {}, direttiPerVoce: { da_classificare: 300, struttura: 400 } },
  });
  render(<ContoEconomicoMacroVoci conto={conto} mostraMargini={false} />);
  expect(screen.getByText("Costi da classificare")).toBeTruthy();
  expect(screen.getByText("Costi di struttura sulla commessa")).toBeTruthy();
});
