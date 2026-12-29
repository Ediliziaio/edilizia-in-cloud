// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { CreativeStudioTab } from "@/pages/azienda/marketing/AdsManagerBeta";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select() { return this; },
      eq(key: string, value: string) {
        expect([table, key, value]).toEqual(["ad_media", "company_id", "azienda"]);
        return this;
      },
      order(key: string, options: unknown) {
        expect([key, options]).toEqual(["created_at", { ascending: false }]);
        return this;
      },
      limit: read,
    }),
  },
}));
vi.mock("@/hooks/useAdsAi", () => ({ useAdsAi: () => ({}) }));
vi.mock("@/components/ads/AdMediaUploader", () => ({ AdMediaUploader: (): null => null }));
vi.mock("@/components/ads/AdVideoUploader", () => ({ AdVideoUploader: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, v: Record<string, string> = {}) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? ""),
}));

function apri(companyId = "azienda") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CreativeStudioTab companyId={companyId} /></QueryClientProvider>);
  return client;
}

function senzaRisultatiPresunti() {
  expect(screen.queryByText("Libreria vuota")).not.toBeInTheDocument();
  expect(screen.queryByText("Nessun asset ancora · genera o carica")).not.toBeInTheDocument();
  expect(screen.queryByText("QA creativo advertiser")).not.toBeInTheDocument();
}

it("mostra l’elenco vuoto solo dopo una risposta valida e segnala il limite", async () => {
  let rispondi!: () => void;
  read.mockReturnValueOnce(new Promise(resolve => { rispondi = () => resolve({ data: [] }); }));
  apri();
  expect(read).toHaveBeenCalledWith(48);
  expect(screen.getAllByText("Caricamento…").length).toBeGreaterThan(0);
  senzaRisultatiPresunti();
  rispondi();
  expect(await screen.findByText("Libreria vuota")).toBeInTheDocument();
  expect(screen.getAllByText(/48 file più recenti/).length).toBeGreaterThan(0);
});

it.each([{ error: { message: "schema cache" } }, { data: null }])("distingue gli errori e conserva i filtri alla riprova %j", async risposta => {
  read.mockResolvedValueOnce(risposta).mockResolvedValueOnce({ data: [{ id: "1", kind: "image", name: "Scatto" }] });
  apri();
  const riprova = await screen.findByRole("button", { name: "Riprova" });
  expect(screen.getByRole("alert")).toHaveTextContent("Libreria asset non disponibile.");
  senzaRisultatiPresunti();
  fireEvent.click(screen.getByRole("button", { name: /🎬 Video/ }));
  fireEvent.click(riprova);
  expect(await screen.findByText("Nessun asset con questi filtri.")).toBeInTheDocument();
  expect(screen.queryByText("Libreria vuota")).not.toBeInTheDocument();
});

it("non mostra dati precedenti se fallisce una rilettura", async () => {
  read.mockResolvedValueOnce({ data: [] }).mockRejectedValueOnce(new Error("offline"));
  const client = apri();
  await screen.findByText("Libreria vuota");
  await act(async () => { await client.invalidateQueries({ queryKey: ["ad-media-library", "azienda"] }); });
  await waitFor(senzaRisultatiPresunti);
  expect(screen.getByRole("button", { name: "Riprova" })).toBeInTheDocument();
});

it("senza azienda non interroga la libreria e non indica zero file", () => {
  read.mockClear();
  apri("");
  expect(read).not.toHaveBeenCalled();
  senzaRisultatiPresunti();
  expect(screen.getAllByText("Seleziona un’azienda.").length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Riprova" })).not.toBeInTheDocument();
});
