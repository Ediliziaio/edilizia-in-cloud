import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnteprimaHub } from "@/components/marketing/preventivi/AnteprimaHub";
import type { UnifiedRow } from "@/components/marketing/preventivi/UnifiedPreventiviList";

const finti = vi.hoisted(() => ({ righe: {} as Record<string, unknown>, permessi: {} as Record<string, boolean>, genera: vi.fn(), apri: vi.fn() }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ intlCampo: () => "it-IT", useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v?.[k] ?? "") }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => finti.permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "a" } }) }));
vi.mock("@/components/marketing/preventivi/CronologiaInvii", () => ({ CronologiaInvii: (): null => null }));
vi.mock("@/components/tasks/LinkedTasks", () => ({ LinkedTasks: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const riga = finti.righe[tabella] ?? null;
  const lista = { data: riga ? [riga] : [], error: null as null };
  const q: Record<string, unknown> = { maybeSingle: () => Promise.resolve({ data: riga, error: null }), then: (f: (v: unknown) => unknown) => Promise.resolve(lista).then(f) };
  for (const m of ["select", "eq", "is", "in", "or", "order", "limit", "range"]) q[m] = () => q;
  return q;
} } }));

vi.mock("@/lib/preventivi/pdfDalPopup", async (vero) => ({ ...(await vero<object>()), generaPdfDalPopup: finti.genera }));
vi.mock("@/components/orders/filePreviewUtils", () => ({ openAttachmentInTab: finti.apri }));

const computo: UnifiedRow = {
  id: "d", tipo: "computo", numero: "OFF-1", cliente: "Rossi", commerciale_id: null, commerciale_nome: null,
  stato_unif: "bozza", stato_raw: "bozza", totale: 100, data: "2026-12-22", href: "/computo",
};
const sposta = vi.fn(() => Promise.resolve());
const monta = (r: UnifiedRow) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <AnteprimaHub r={r} company="a" chiudi={() => undefined} sposta={sposta} targaStato={{ label: "Vinto", className: "" }} />
</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  finti.permessi = { canEditPreventivi: true, canViewMarketingContacts: true, canViewMarketingOpportunities: true, canViewCustomers: true, canViewOrders: true };
  finti.righe = {
    computo_preventivo_drafts: { contatto: "c1", cliente: "", opportunita: "o1", indirizzo: "Via Roma 1" },
    marketing_contacts: { id: "c1", first_name: "Mario", last_name: "Rossi", company_name: "Rossi Srl", phone: "333", email: null },
    marketing_opportunities: { id: "o1", name: "Tetto Rossi", value: 5000, contact_id: "c1", stage: { name: "Trattativa" } },
  };
});
afterEach(cleanup);

it("contatto, opportunità e telefono del computo si vedono e si aprono", async () => {
  monta(computo);
  expect(await screen.findByRole("link", { name: /Mario Rossi · Rossi Srl/ })).toHaveAttribute("href", "/azienda/marketing/contatti/c1");
  expect(screen.getByRole("link", { name: /Tetto Rossi/ })).toHaveAttribute("href", "/azienda/marketing/opportunita?apri=o1");
  expect(screen.getByText(/Opportunità · Trattativa/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "333" })).toHaveAttribute("href", "tel:333");
});

it("chi non può aprire le schede vede il nome, senza un collegamento morto", async () => {
  finti.permessi = { canEditPreventivi: false };
  monta(computo);
  expect(await screen.findByText(/Mario Rossi · Rossi Srl/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Mario Rossi|Tetto Rossi/ })).toBeNull();
});

it("un computo vinto a mano si riapre dal popup, agendo sul documento del cliente", async () => {
  finti.righe.quotes = { id: "q1", status: "accettata", signed_at: null, refused_at: null, total: 100 };
  monta({ ...computo, stato_unif: "vinto", stato_raw: "accettata", senzaFirma: true });
  const menu = await screen.findByRole("button", { name: "Stato commerciale: Vinta (Senza Firma digitale)" });
  await waitFor(() => expect(menu).toBeEnabled());
  fireEvent.keyDown(menu, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Riapri il preventivo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Conferma" }));
  await waitFor(() => expect(sposta).toHaveBeenCalledWith(
    expect.objectContaining({ id: "q1", tipo: "classico" }), "in_corso", expect.objectContaining({ tabella: "quotes", da: "accettata", a: "bozza" })));
});

const firmata = { id: "q1", status: "accettata", signed_at: "2026-12-20T11:00:00Z", signed_by_name: "Mario Rossi", total: 100 };

it("il contratto caricato resta nel popup, si riapre, e il preventivo è «senza firma digitale»", async () => {
  finti.righe.quotes = { ...firmata, firma_modo: "carta", contratto_firmato: { bucket: "quote-pdfs", path: "a/contratti-carta/q1/1-c.pdf", name: "c.pdf" } };
  monta({ ...computo, stato_unif: "vinto", stato_raw: "accettata" });
  fireEvent.click(await screen.findByRole("button", { name: "Apri il contratto firmato" }));
  expect(finti.apri).toHaveBeenCalledWith("a/contratti-carta/q1/1-c.pdf", "quote-pdfs");
  expect(screen.getByText("Firmato su carta")).toBeInTheDocument();
  expect(screen.getByText("Vinta (Senza Firma digitale)")).toBeInTheDocument();
});

it("la firma fatta dal link si chiama «con Firma digitale»", async () => {
  finti.righe.quotes = { ...firmata, firma_modo: "digitale" };
  monta({ ...computo, stato_unif: "vinto", stato_raw: "accettata" });
  expect(await screen.findByText("Vinta con Firma digitale")).toBeInTheDocument();
});

it("serramento firmato ma documento non leggibile: mai dichiarata una firma digitale", async () => {
  finti.righe = { sr_progetti: { id: "s", firmato_il: "2026-11-21", stato: "accettato" } };
  monta({ ...computo, id: "s", tipo: "serramenti", stato_unif: "vinto", stato_raw: "accettato" });
  expect(await screen.findByText("21/11/2026")).toBeInTheDocument();
  expect(screen.getByText("Vinta (Senza Firma digitale)")).toBeInTheDocument();
  expect(screen.queryByText("Vinta con Firma digitale")).toBeNull();
});

it("«Stampa PDF» offre le versioni e mostra quella scelta", async () => {
  finti.genera.mockResolvedValue({ blob: new Blob(["%PDF-"]), nomeFile: "x.pdf" });
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
  monta(computo);
  fireEvent.keyDown(await screen.findByRole("button", { name: "Stampa PDF" }), { key: "Enter" });
  expect(await screen.findAllByRole("menuitem")).toHaveLength(5);
  fireEvent.click(screen.getByRole("menuitem", { name: /Computo senza prezzi/ }));
  expect(await screen.findByTitle("Anteprima PDF")).toHaveAttribute("src", expect.stringMatching(/^blob:x/));
  expect(screen.getByRole("button", { name: "Stampa" })).toBeInTheDocument();
  expect(finti.genera).toHaveBeenCalledWith(expect.objectContaining({ tipo: "computo", id: "d", versione: "senza-prezzi" }));
});
