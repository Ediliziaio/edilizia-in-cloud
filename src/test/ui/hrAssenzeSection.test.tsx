import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { HrAssenzeSection } from "@/components/hr/HrAssenzeSection";

/** Gli hook veri, con un database finto: così si vede quanti avvisi partono davvero. */
const stato = vi.hoisted(() => ({
  readOnly: false,
  eventi: { data: [] as unknown[], error: null as Error | null },
  richieste: { data: [] as unknown[], error: null as Error | null },
  scrittura: { error: null as Error | null },
  salvate: [] as Record<string, unknown>[],
  ordine: [] as string[],
  filtri: [] as string[],
  toastError: vi.fn(),
  toastOk: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    let azione = "leggi";
    const q: Record<string, unknown> = {};
    for (const metodo of ["select", "order", "in"]) q[metodo] = () => q;
    q.eq = (colonna: string, valore: string) => { stato.filtri.push(`${tabella}.${colonna}=${valore}`); return q; };
    q.or = (filtro: string) => { stato.filtri.push(`${tabella}.or=${filtro}`); return q; };
    q.update = (riga: Record<string, unknown>) => { azione = "scrivi"; stato.salvate.push(riga); return q; };
    q.delete = () => { azione = "elimina"; return q; };
    q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => {
      let esito: unknown;
      if (azione === "leggi") esito = tabella === "hr_richieste" ? stato.richieste : stato.eventi;
      else {
        stato.ordine.push(azione === "elimina" ? "riga" : "salva");
        esito = { data: stato.scrittura.error ? null : [{ id: "e1" }], error: stato.scrittura.error };
      }
      return Promise.resolve(esito).then(ok, ko);
    };
    return q;
  };
  return { supabase: { from: catena, storage: { from: () => ({ remove: async () => { stato.ordine.push("file"); return { error: null as Error | null }; } }) } } };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/useHrDocumenti", () => ({ uploadHrFile: vi.fn(), getHrFileUrl: vi.fn() }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, solaLettura: stato.readOnly, isAdmin: true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, p?: Record<string, string>) => s.replace(/\{([^}]+)\}/g, (_, k: string) => p?.[k] ?? k) }));
vi.mock("sonner", () => ({ toast: { error: stato.toastError, success: stato.toastOk } }));

const malattia = { id: "e1", tipo: "malattia", data_inizio: "2026-03-02", data_fine: "2026-03-04", giorni: 3, certificato_path: "azienda/persona/c.pdf" };
const ferie = { id: "r1", tipo: "ferie", stato: "approvata", data_inizio: "2026-08-03", data_fine: "2026-08-14", ore_richieste: null as number | null };

beforeEach(() => {
  vi.clearAllMocks();
  stato.readOnly = false;
  stato.eventi = { data: [{ ...malattia }], error: null };
  stato.richieste = { data: [{ ...ferie }], error: null };
  stato.scrittura.error = null;
  stato.salvate.length = 0; stato.ordine.length = 0; stato.filtri.length = 0;
});

const monta = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter><HrAssenzeSection profiloId="persona" companyId="azienda" /></MemoryRouter>
  </QueryClientProvider>,
);

it("mostra insieme ferie dalle Richieste e malattie, con stato e collegamento", async () => {
  monta();
  expect(await screen.findByText("Ferie")).toBeInTheDocument();
  expect(screen.getByText("Approvata")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Gestisci in Richieste" })).toHaveAttribute("href", "/azienda/personale?tab=richieste");
  const testo = document.body.textContent ?? "";
  expect(testo.indexOf("03/08/2026")).toBeLessThan(testo.indexOf("02/03/2026"));
  // Modifica ed elimina solo sulla malattia, non sulla richiesta.
  expect(screen.getAllByRole("button", { name: "Modifica" })).toHaveLength(1);
  expect(stato.filtri).toEqual(expect.arrayContaining(["hr_richieste.company_id=azienda", "hr_richieste.or=profilo_id.eq.persona"]));
});

it("se una lettura fallisce mostra l'altra e l'errore, mai «nessuna assenza»", async () => {
  stato.eventi = { data: [], error: new Error("no") };
  monta();
  expect(await screen.findByRole("alert")).toHaveTextContent("Malattie e congedi non caricati");
  expect(await screen.findByText("Ferie")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna assenza registrata.")).not.toBeInTheDocument();
});

it("con l'errore e l'altra lettura vuota non dice che non ci sono assenze, e si può riprovare", async () => {
  stato.eventi = { data: [], error: null };
  stato.richieste = { data: [], error: new Error("no") };
  monta();
  await screen.findByRole("alert");
  expect(screen.queryByText("Nessuna assenza registrata.")).not.toBeInTheDocument();
  stato.richieste = { data: [], error: null };
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Nessuna assenza registrata.")).toBeInTheDocument();
});

it("in sola lettura non ci sono bottoni di scrittura, il certificato resta", async () => {
  stato.readOnly = true;
  monta();
  await screen.findByText("Ferie");
  for (const name of ["Aggiungi", "Modifica", "Elimina"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Certificato" })).toBeInTheDocument();
});

it("un salvataggio non riuscito dà un solo avviso e il dialogo resta aperto", async () => {
  stato.scrittura.error = new Error("Salvataggio rifiutato");
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Modifica" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(stato.toastError).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled());
  expect(stato.toastError).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("un doppio tocco su Salva scrive una volta sola", async () => {
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Modifica" }));
  const salva = screen.getByRole("button", { name: "Salva" });
  fireEvent.click(salva);
  fireEvent.click(salva);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(stato.ordine).toEqual(["salva"]);
});

it("cambiando le date ricalcola i giorni", async () => {
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Modifica" }));
  fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2026-03-06" } });
  expect(screen.getByLabelText("Giorni")).toHaveValue(5);
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(stato.salvate[0]).toMatchObject({ data_fine: "2026-03-06", giorni: 5 }));
});

it("i giorni scritti a mano non vengono sostituiti", async () => {
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Modifica" }));
  fireEvent.change(screen.getByLabelText("Giorni"), { target: { value: "2.5" } });
  fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2026-03-06" } });
  expect(screen.getByLabelText("Giorni")).toHaveValue(2.5);
});

it("elimina prima la riga e poi il certificato", async () => {
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Elimina" }));
  fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
  await waitFor(() => expect(stato.ordine).toEqual(["riga", "file"]));
});

it("se la riga non si elimina il certificato resta", async () => {
  stato.scrittura.error = new Error("no");
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Elimina" }));
  fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
  await waitFor(() => expect(stato.toastError).toHaveBeenCalledTimes(1));
  expect(stato.ordine).toEqual(["riga"]);
});
