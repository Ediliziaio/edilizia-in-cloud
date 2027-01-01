import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StatoCommercialeModulo } from "@/components/moduli/StatoCommercialeModulo";
import { pianoRiaperturaComputo } from "@/lib/preventivi/spostamentoPipeline";

const finti = vi.hoisted(() => ({ quote: null as Record<string, unknown> | null, update: vi.fn(), eq: vi.fn() }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v?.[k] ?? "") }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPreventivi: true, solaLettura: false }) }));
vi.mock("@/hooks/useLossReasons", () => ({ useLossReasons: () => ({ motivi: [{ value: "prezzo", label: "Prezzo troppo alto", predefinito: true }] }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => () => Promise.resolve(true) }));
vi.mock("@/components/marketing/preventivi/FaseCommerciale", () => ({
  useFasiCommerciali: () => ({ data: new Map(), isLoading: false }), useSalvaFaseCommerciale: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/moduli/quoteBridge", () => ({ getModuleQuote: () => Promise.resolve(finti.quote) }));
vi.mock("@/integrations/supabase/client", () => {
  const lettura = { eq: () => lettura, maybeSingle: () => Promise.resolve({ data: finti.quote ? { total: finti.quote.total } : null, error: null }) };
  const q = { update: (v: unknown) => { finti.update(v); return q; }, eq: (...a: unknown[]) => { finti.eq(...a); return q; }, is: () => q,
    select: (c: string) => c === "total" ? lettura : Promise.resolve({ data: [{ id: "q" }], error: null }) };
  return { supabase: { from: () => q } };
});

const base = { id: "q", status: "bozza", signed_at: null as string | null, sent_at: null as string | null, refused_at: null as string | null };
const prepara = vi.fn(() => Promise.resolve("nuovo"));
const monta = (totale?: number) => render(<QueryClientProvider client={new QueryClient()}>
  <StatoCommercialeModulo companyId="a" modulo="computo" progettoId="d" prepara={prepara} totale={totale} />
</QueryClientProvider>);
const scegli = async (stato: string, voce: string) => {
  const bottone = await screen.findByRole("button", { name: `Stato commerciale: ${stato}` });
  await waitFor(() => expect(bottone).toBeEnabled());
  fireEvent.keyDown(bottone, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
};
beforeEach(() => { vi.clearAllMocks(); finti.quote = null; });
afterEach(cleanup);

it("vinto senza un documento del cliente: prima lo crea, poi segna quello", async () => {
  monta();
  await scegli("Bozza", "Segna come vinto (anche senza firma)");
  await waitFor(() => expect(finti.update).toHaveBeenCalledWith({ status: "accettata" }));
  expect(prepara).toHaveBeenCalledTimes(1);
  expect(finti.eq).toHaveBeenCalledWith("id", "nuovo");
  expect(finti.eq).toHaveBeenCalledWith("status", "bozza");
});
it("col documento già pronto non ne crea un altro", async () => {
  finti.quote = { ...base, status: "inviata", sent_at: "2026-12-20" };
  monta();
  await scegli("Inviato al cliente", "Segna come perso");
  expect(finti.update).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Prezzo troppo alto" }));
  fireEvent.click(screen.getByRole("button", { name: "Segna come perso" }));
  await waitFor(() => expect(finti.update).toHaveBeenCalledWith({ status: "rifiutata" }));
  expect(prepara).not.toHaveBeenCalled();
  expect(finti.eq).toHaveBeenCalledWith("id", "q");
});
it("sconto messo dopo l'invio: prima di vincere il documento prende il totale di adesso", async () => {
  finti.quote = { ...base, status: "inviata", sent_at: "2026-12-20", total: 1220 };
  prepara.mockResolvedValueOnce("q");
  monta(1098);
  await scegli("Inviato al cliente", "Segna come vinto (anche senza firma)");
  await waitFor(() => expect(finti.update).toHaveBeenCalledWith({ status: "accettata" }));
  expect(prepara).toHaveBeenCalledTimes(1);
  expect(prepara.mock.invocationCallOrder[0]).toBeLessThan(finti.update.mock.invocationCallOrder[0]);
  expect(finti.eq).toHaveBeenCalledWith("status", "inviata");
});
it("inviato e non cambiato: vince il documento che il cliente ha ricevuto, senza riscriverlo", async () => {
  finti.quote = { ...base, status: "inviata", sent_at: "2026-12-20", total: 1098 };
  monta(1098);
  await scegli("Inviato al cliente", "Segna come vinto (anche senza firma)");
  await waitFor(() => expect(finti.update).toHaveBeenCalledWith({ status: "accettata" }));
  expect(prepara).not.toHaveBeenCalled();
});
it("se il documento non si aggiorna, il preventivo non diventa vinto", async () => {
  finti.quote = { ...base, status: "inviata", sent_at: "2026-12-20", total: 1220 };
  prepara.mockRejectedValueOnce(new Error("rete"));
  monta(1098);
  await scegli("Inviato al cliente", "Segna come vinto (anche senza firma)");
  await waitFor(() => expect(prepara).toHaveBeenCalled());
  await Promise.resolve();
  expect(finti.update).not.toHaveBeenCalled();
});
it("il vinto senza firma si riapre dal menu", async () => {
  finti.quote = { ...base, status: "accettata" };
  monta();
  await scegli("Vinta (Senza Firma digitale)", "Riapri il preventivo");
  await waitFor(() => expect(finti.update).toHaveBeenCalledWith({ status: "bozza" }));
});
it("riaprire: torna in bozza, mai un firmato, una commessa o un rifiuto del cliente", () => {
  expect(pianoRiaperturaComputo({ ...base, status: "rifiutata" })?.a).toBe("bozza");
  for (const q of [{ status: "accettata", signed_at: "x" }, { status: "convertita" }, { status: "rifiutata", refused_at: "x" }, { status: "bozza" }])
    expect(pianoRiaperturaComputo({ ...base, ...q })).toBeNull();
  expect(pianoRiaperturaComputo(null)).toBeNull();
});
