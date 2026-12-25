/**
 * Contabilità generale: la vista «Fine anno e chiusura» si apre con dati finti, mostra
 * ammortamenti e TFR dall'anteprima, l'utile della chiusura, e chiude solo dopo la conferma.
 * Con l'esercizio chiuso dice che è bloccato e chiede il motivo per riaprirlo.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  precedenteAperto: null as number | null,
  mancantiTfr: [] as string[],
  puoScrivere: true,
  ivaANuovo: 0,
  esercizio: null as null | { anno: number; chiuso_il: string | null; stampato_fino_al: string | null; stampe: unknown[] },
}));

const conti = [
  { id: "banca", codice: "06.01", descrizione: "Banca", natura: "attivo", sezione_cee: "SPA", voce_cee: "C.IV.1", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "06.01" },
  { id: "ricavi", codice: "20.01", descrizione: "Ricavi delle prestazioni", natura: "ricavo", sezione_cee: "CE", voce_cee: "A.1", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "20.01" },
];

function builder(table: string) {
  let singola = false;
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "range", "limit", "in", "is", "single", "not", "gte", "lte"]) b[m] = () => b;
  b.maybeSingle = () => { singola = true; return b; };
  b.then = (ok: (v: unknown) => unknown) => {
    const dati = table === "contabilita_conti" ? conti
      : table === "contabilita_esercizi" ? (singola ? state.esercizio : state.esercizio ? [state.esercizio] : [])
      : [];
    return Promise.resolve({ data: dati, error: null }).then(ok);
  };
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => builder(t),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args });
      if (fn === "contabilita_puo_scrivere") return { data: state.puoScrivere, error: null as { message: string } | null };
      if (fn === "contabilita_fine_anno") {
        return {
          data: {
            totale_ammortamenti: 2000, retribuzioni: 27000, tfr: 2000, ammortamenti_registrati: false, tfr_registrato: false, registrate: [] as string[],
            conti_mancanti_tfr: state.mancantiTfr,
          },
          error: null as { message: string } | null,
        };
      }
      // Il registro dei cespiti ha la sua anteprima (RegistroCespiti).
      if (fn === "contabilita_ammortamenti") {
        return {
          data: {
            quote: [{ id: "c1", cespite: "Escavatore finto", codice: "C01", categoria: "materiale", costo: 10000, aliquota: 20,
              fondo_inizio: 1000, fondo_stimato: true, quota: 2000, residuo: 7000, conto_bene: null as string | null, conto_fondo: null as string | null, conto_ammortamento: null as string | null }],
            totale: 2000, registrati: false, da_aggiornare: false, conti_mancanti: [] as string[],
          },
          error: null as { message: string } | null,
        };
      }
      if (fn === "contabilita_chiudi_esercizio") {
        return { data: { utile: 1234.5, conti_economici: 7, conti_patrimoniali: 9, apertura_gia_presente: false, apertura_registrata: true, esercizio_precedente_aperto: state.precedenteAperto, iva_non_liquidata: 0, iva_a_nuovo: state.ivaANuovo }, error: null as { message: string } | null };
      }
      return { data: null, error: null as { message: string } | null };
    },
  },
}));
const permessi = vi.hoisted(() => ({ isAdmin: true, solaLettura: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-finta" } }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: { ragione_sociale: "Prova srl" } }) }));

import ContabilitaGenerale from "@/components/contabilita/ContabilitaGenerale";

function apri() {
  return render(
    <MemoryRouter initialEntries={["/?anno=2026&vista=fine"]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ContabilitaGenerale />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** Dal 25/12/2026 i passi si guardano uno per volta: la barra in cima porta a quello che serve. */
async function passo(nome: string) {
  const barra = await screen.findByRole("navigation", { name: "Passi di fine anno" });
  fireEvent.click(within(barra).getByRole("button", { name: new RegExp(`${nome}$`) }));
}

beforeEach(() => {
  state.rpc = [];
  state.esercizio = null;
  state.precedenteAperto = null;
  state.mancantiTfr = [];
  state.puoScrivere = true;
  state.ivaANuovo = 0;
});
afterEach(cleanup);

it("fine anno: anteprime di ammortamenti, TFR e chiusura; si chiude solo dopo la conferma", async () => {
  apri();
  expect(await screen.findByText("Escavatore finto")).toBeTruthy();
  expect(screen.getByText(/1\. Ammortamenti e TFR al 31\/12\/2026/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Registra" }) as HTMLButtonElement).disabled).toBe(false);
  await passo("Chiusura");
  expect(await screen.findByText(/7 conti economici da chiudere/)).toBeTruthy();
  expect(screen.queryByText("Escavatore finto")).toBeNull();
  // Solo anteprime finché nessuno conferma.
  expect(state.rpc.filter((c) => c.args.p_anteprima !== undefined && c.args.p_anteprima !== true)).toEqual([]);

  fireEvent.click(screen.getByRole("button", { name: "Chiudi l'esercizio 2026" }));
  expect(await screen.findByText("Chiudere l'esercizio 2026?")).toBeTruthy();
  expect(state.rpc.some((c) => c.fn === "contabilita_chiudi_esercizio" && c.args.p_anteprima === false)).toBe(false);
  fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Chiudi" }).find((b) => b.textContent === "Chiudi")!);
  await waitFor(() =>
    expect(state.rpc.some((c) => c.fn === "contabilita_chiudi_esercizio" && c.args.p_anteprima === false && c.args.p_anno === 2026)).toBe(true));
});

it("senza i conti del TFR chiede quali usare", async () => {
  state.mancantiTfr = ["30.12", "12.01"];
  apri();
  expect(await screen.findByRole("combobox", { name: /Conto per: Accantonamento TFR/ })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: /Conto per: Fondo TFR/ })).toBeTruthy();
});

it("con l'anno prima ancora aperto la chiusura lo dice e non si fa", async () => {
  state.precedenteAperto = 2025;
  apri();
  // Lo si legge già dal primo passo, e un clic porta all'anno da chiudere.
  expect(await screen.findByRole("button", { name: "chiudere prima il 2025" })).toBeTruthy();
  await passo("Chiusura");
  expect(await screen.findByText(/L'esercizio 2025 è ancora aperto/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Chiudi l'esercizio 2026" }) as HTMLButtonElement).disabled).toBe(true);
});

it("esercizio chiuso: lo dice, non registra e per riaprire chiede il motivo", async () => {
  state.esercizio = { anno: 2026, chiuso_il: "2027-02-15T10:00:00Z", stampato_fino_al: null, stampe: [] };
  apri();
  expect(await screen.findByText(/Esercizio 2026 chiuso il 15\/02\/2027/)).toBeTruthy();
  await passo("Ammortamenti e TFR");
  expect(await screen.findByText("Escavatore finto")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Registra" }) as HTMLButtonElement).disabled).toBe(true);
  // Con l'anno chiuso l'anteprima della chiusura non si chiede.
  expect(state.rpc.some((c) => c.fn === "contabilita_chiudi_esercizio")).toBe(false);

  await passo("Chiusura");
  fireEvent.click(await screen.findByRole("button", { name: "Riapri l'esercizio" }));
  const riapri = await screen.findByRole("button", { name: "Riapri" });
  expect((riapri as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByPlaceholderText("Fattura arrivata dopo la chiusura"), { target: { value: "Fattura di dicembre arrivata tardi" } });
  expect((riapri as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(riapri);
  await waitFor(() => expect(state.rpc.some((c) => c.fn === "contabilita_riapri_esercizio"
    && c.args.p_motivo === "Fattura di dicembre arrivata tardi")).toBe(true));
});

// 22/12/2026: con una fattura di dicembre arrivata a gennaio la sua IVA restava sui conti e l'anno non si chiudeva mai.
it("l'IVA che si detrae l'anno dopo non blocca la chiusura, e si dice quanta ne passa", async () => {
  state.ivaANuovo = 220;
  apri();
  await passo("Chiusura");
  expect(await screen.findByText(/Restano 220,00.€ di IVA che si liquida l'anno dopo/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Chiudi l'esercizio 2026" }) as HTMLButtonElement).disabled).toBe(false);
});

it("chi può solo leggere vede i numeri di fine anno senza i pulsanti", async () => {
  state.puoScrivere = false;
  apri();
  expect(await screen.findByText("Escavatore finto")).toBeTruthy();
  expect(await screen.findByText(/Hai la sola consultazione/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Registra" })).toBeNull();
  await passo("Chiusura");
  expect(await screen.findByText(/7 conti economici da chiudere/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Chiudi l'esercizio 2026" })).toBeNull();
  await passo("Ratei e risconti");
  expect(await screen.findByRole("button", { name: "Registra ratei e risconti" })).toHaveProperty("disabled", true);
});

it("un esercizio chiuso dopo mezzanotte porta la data italiana", async () => {
  state.esercizio = { anno: 2026, chiuso_il: "2027-02-15T23:30:00Z", stampato_fino_al: null, stampe: [] };
  apri();
  expect(await screen.findByText(/Esercizio 2026 chiuso il 16\/02\/2027/)).toBeTruthy();
});
