/** Popup dei preventivi: «Modifica» su un vinto crea una versione; gli allegati interni si caricano (28/12/2026). */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const finti = vi.hoisted(() => ({ crea: vi.fn(), carica: vi.fn(), togli: vi.fn(), inserisci: vi.fn(), errore: vi.fn() }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ intlCampo: () => "it-IT", useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v?.[k] ?? "")) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPreventivi: true }) }));
vi.mock("@/hooks/useFeatureAccess", () => ({ useFeatureAccess: () => ({ accessLevel: "enabled" }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" } }) }));
vi.mock("sonner", () => ({ toast: { error: finti.errore, success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/quotes/nuovaVersionePreventivo", () => ({ nuovaVersionePreventivo: finti.crea }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => {
    const q: Record<string, unknown> = { insert: finti.inserisci, then: (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(f) };
    for (const m of ["select", "eq", "order", "in"]) q[m] = () => q;
    return q;
  },
  storage: { from: () => ({ upload: finti.carica, remove: finti.togli }) },
} }));

import { AllegatiInterni } from "@/components/marketing/preventivi/AllegatiInterni";
import { NuovaVersioneDialog, VersioniSerie } from "@/components/marketing/preventivi/VersioniSerie";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import type { UnifiedRow } from "@/components/marketing/preventivi/UnifiedPreventiviList";

const monta = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><ConfirmProvider><MemoryRouter>
  <Routes><Route path="/" element={ui} /><Route path="/nuova" element={<p>editor aperto</p>} /></Routes>
</MemoryRouter></ConfirmProvider></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  finti.carica.mockResolvedValue({ error: null });
  finti.togli.mockResolvedValue({ error: null });
  finti.inserisci.mockResolvedValue({ error: null });
});
afterEach(cleanup);

it("un vinto: prima si spiega, poi nasce la versione e si apre", async () => {
  finti.crea.mockResolvedValue({ href: "/nuova", avviso: null });
  monta(<NuovaVersioneDialog company="a" tipo="computo" id="d" numero="OFF-1" conCommessa chiudi={() => undefined} />);
  expect(screen.getByText(/La commessa non cambia da sola/)).toBeInTheDocument();
  expect(finti.crea).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Crea la nuova versione" }));
  expect(await screen.findByText("editor aperto")).toBeInTheDocument();
  expect(finti.crea).toHaveBeenCalledWith(expect.objectContaining({ tipo: "computo", id: "d", companyId: "a", userId: "u" }));
});

it("se la creazione non riesce lo dice e si può riprovare", async () => {
  finti.crea.mockRejectedValue(new Error("no"));
  monta(<NuovaVersioneDialog company="a" tipo="bagni" id="d" numero="B-1" conCommessa={false} chiudi={() => undefined} />);
  fireEvent.click(screen.getByRole("button", { name: "Crea la nuova versione" }));
  await waitFor(() => expect(finti.errore).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Crea la nuova versione" })).toBeEnabled();
});

it("le versioni mostrano il totale di prima e aprono le altre", () => {
  const righe = [{ id: "v1", numero: "OFF-1", totale: 100 }, { id: "v2", numero: "OFF-2", totale: 150 }] as UnifiedRow[];
  const apri = vi.fn();
  monta(<VersioniSerie corrente="v2" trova={(id) => righe.find((r) => r.id === id) ?? null} apri={apri}
    versioni={[{ id: "v1", numero: 1, creataIl: null, creataDa: null }, { id: "v2", numero: 2, creataIl: "2026-12-28T10:00:00Z", creataDa: null }]} />);
  expect(screen.getByText(/prima .*100,00/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Versione 1/ }));
  expect(apri).toHaveBeenCalledWith(righe[0]);
});

const scegli = (...files: File[]) => fireEvent.change(document.querySelector("input[type=file]")!, { target: { files } });

it("carica il file nella cartella del preventivo e scrive la riga", async () => {
  monta(<AllegatiInterni company="a" tipo="computo" id="d" modifica />);
  scegli(new File(["x"], "Foto bagno.jpg", { type: "" }));
  await waitFor(() => expect(finti.inserisci).toHaveBeenCalled());
  expect(finti.carica.mock.calls[0][0]).toMatch(/^a\/computo\/d\//);
  expect(finti.inserisci.mock.calls[0][0]).toMatchObject({ company_id: "a", tipo: "computo", documento_id: "d", file_name: "Foto bagno.jpg", mime_type: "image/jpeg" });
});

it("se la riga non si scrive il file viene tolto; un formato estraneo non parte", async () => {
  finti.inserisci.mockResolvedValue({ error: { message: "no" } });
  monta(<AllegatiInterni company="a" tipo="computo" id="d" modifica />);
  scegli(new File(["x"], "a.pdf"));
  await waitFor(() => expect(finti.togli).toHaveBeenCalledWith([finti.carica.mock.calls[0][0]]));
  await waitFor(() => expect(screen.getByRole("button", { name: "Aggiungi file" })).toBeEnabled());
  scegli(new File(["x"], "virus.exe"));
  await waitFor(() => expect(finti.errore).toHaveBeenCalledTimes(2));
  expect(finti.carica).toHaveBeenCalledTimes(1);
});

it("chi guarda soltanto non può caricare", async () => {
  monta(<AllegatiInterni company="a" tipo="computo" id="d" modifica={false} />);
  expect(await screen.findByText("Nessun allegato.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Aggiungi file" })).toBeNull();
});
