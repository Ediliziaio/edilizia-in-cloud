import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import EmailTriagePage from "@/pages/azienda/EmailTriagePage";

const finto = vi.hoisted(() => ({ leggi: vi.fn(), mobile: false, azienda: "azienda" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => finto.mobile }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: finto.azienda } }) }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, v?: { n: number }) => s.replace("{n}", String(v?.n)),
  intlCampo: () => "it-IT",
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      then(ok: (value: unknown) => void, ko: (e: unknown) => void) {
        return finto.leggi(tabella, this).then(ok, ko);
      },
    }),
  },
}));

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(<QueryClientProvider client={client}><EmailTriagePage /></QueryClientProvider>);
  return client;
}
afterEach(() => {
  cleanup();
  finto.leggi.mockReset();
  finto.mobile = false;
  finto.azienda = "azienda";
});

const vuoto = "Nessuna email per questo filtro.";
const errore = { error: { message: "Dettaglio riservato" } };
const email = { id: "m", from_name: "Prova", subject: "Preventivo", received_at: "2026-01-02T08:30:00Z" };

it.each([false, true])("distingue errore ed elenco vuoto e rilegge senza invii (telefono %s)", async mobile => {
  finto.mobile = mobile;
  finto.leggi.mockResolvedValueOnce(errore).mockResolvedValueOnce({ data: [] });
  apri();
  expect(screen.queryByText(vuoto)).toBeNull();
  expect(screen.queryByText("Tutte (0)")).toBeNull();
  expect((await screen.findByRole("alert")).textContent).toContain("Impossibile caricare i messaggi.");
  expect(screen.queryByText(vuoto)).toBeNull();
  expect(screen.queryByText("Tutte (0)")).toBeNull();
  expect(screen.queryByText("Dettaglio riservato")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText(vuoto);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(finto.leggi).toHaveBeenCalledTimes(2);
});

it("rifiuta dati mancanti anziché interpretarli come zero messaggi", async () => {
  finto.leggi.mockResolvedValueOnce({ data: null });
  apri();
  await screen.findByRole("alert");
  expect(screen.queryByText(vuoto)).toBeNull();
});

it("non mostra zero mentre manca l'azienda e non legge dati", () => {
  finto.azienda = "";
  apri();
  expect(screen.queryByText(vuoto)).toBeNull();
  expect(screen.queryByText("Tutte (0)")).toBeNull();
  expect(finto.leggi).not.toHaveBeenCalled();
});

it.each([["Da triagiare", "ai_category", "pending"], ["⚠️ Alta priorità", "ai_priority", "alta"]])(
  "riprova nel filtro %s senza trasferirne il conteggio a Tutte", async (nome, chiave, valore) => {
    finto.leggi.mockResolvedValueOnce({ data: [email] }).mockResolvedValueOnce(errore).mockResolvedValueOnce({ data: [] });
    apri();
    await screen.findByText("Preventivo");
    fireEvent.keyDown(screen.getByRole("tab", { name: nome }), { key: "Enter" });
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Riprova"));
    await screen.findByText(vuoto);
    expect(screen.queryByText("Tutte (0)")).toBeNull();
    expect(screen.getByRole("tab", { name: nome }).getAttribute("aria-selected")).toBe("true");
    const [tabella, richiesta] = finto.leggi.mock.calls[2];
    expect(tabella).toBe("email_inbox");
    expect(richiesta.eq).toHaveBeenCalledWith("company_id", "azienda");
    expect(richiesta.eq).toHaveBeenCalledWith(chiave, valore);
    expect(richiesta.limit).toHaveBeenCalledWith(100);
  },
);

it("se fallisce l'aggiornamento della lista prima vuota, segnala l'errore", async () => {
  finto.leggi.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce(errore);
  const client = apri();
  await screen.findByText(vuoto);
  await act(async () => { await client.invalidateQueries({ queryKey: ["email-inbox"] }); });
  await screen.findByRole("alert");
  expect(screen.queryByText(vuoto)).toBeNull();
  expect(screen.queryByText("Tutte (0)")).toBeNull();
});

it("non deduce il totale della casella da una pagina piena", async () => {
  finto.leggi.mockResolvedValueOnce({ data: Array.from({ length: 100 }, (_, i) => ({ ...email, id: String(i) })) });
  apri();
  expect(await screen.findAllByText("Preventivo")).toHaveLength(100);
  expect(screen.getByRole("tab", { name: "Tutte" })).toBeTruthy();
});

it("mantiene il conteggio e la casella vuota fino all'arrivo del primo messaggio", async () => {
  let termina!: (risposta: unknown) => void;
  finto.leggi.mockResolvedValueOnce({ data: [] }).mockReturnValueOnce(new Promise(resolve => { termina = resolve; }));
  const client = apri();
  const avviso = await screen.findByText(vuoto);
  const rinnovo = client.invalidateQueries({ queryKey: ["email-inbox"] });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(screen.getByText(vuoto)).toBe(avviso);
  expect(screen.getByText("Tutte (0)")).toBeVisible();
  await act(async () => { termina({ data: [email] }); await rinnovo; });
  expect(await screen.findByText("Preventivo")).toBeVisible();
  expect(screen.getByText("Tutte (1)")).toBeVisible();
});
