import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CaricaDocumentiDialog } from "@/components/orders/CaricaDocumentiDialog";
import { IndicatoreCaricamenti } from "@/components/shared/caricamento/IndicatoreCaricamenti";
import { fermaTuttiICaricamenti } from "@/lib/caricamenti/registro";

const m = vi.hoisted(() => ({ upload: vi.fn(), insert: vi.fn(), elimina: vi.fn(), remove: vi.fn(), esistenti: [] as unknown[] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, profile: {}, effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({}) }));
vi.mock("@/lib/commesse/caricaAllegatoConProgresso", async (originale) => ({
  ...await originale<typeof import("@/lib/commesse/caricaAllegatoConProgresso")>(),
  caricaAllegatoConProgresso: (_b: string, _p: string, file: File, su: (n: number) => void, segnale?: AbortSignal) => m.upload(file, su, segnale),
}));
vi.mock("@/hooks/useSpazioArchiviazione", () => ({ useSpazioArchiviazione: () => ({}), byteLiberi: (): null => null, chiaveSpazio: () => ["s"] }));
vi.mock("@/lib/commesse/riduciFoto", () => ({ riduciFile: async (file: File) => ({ file, ridotta: false }), fotoDaRidurre: () => false }));
vi.mock("@/lib/commesse/riduciPdf", () => ({ pdfDaValutare: () => false }));
vi.mock("@/lib/commesse/miniatura", () => ({ caricaMiniatura: async (): Promise<null> => null }));
vi.mock("@/lib/commercial/storage", () => ({ stageCommercialUpload: async (): Promise<null> => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: (): undefined => undefined } } }) },
  storage: { from: () => ({ remove: m.remove }) },
  from: () => ({
    insert: m.insert,
    select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: m.esistenti, error: null as null }) }) }) }),
    delete: () => ({ eq: (_c: string, id: string) => ({ eq: () => ({ select: async () => { m.elimina(id); return { data: [{ id }], error: null as null }; } }) }) }),
  }),
} }));

const pdf = (nome: string) => new File(["x"], nome, { type: "application/pdf" });
const albero = (files: File[] | null) => <QueryClientProvider client={client}>
  <IndicatoreCaricamenti />
  {files && <CaricaDocumentiDialog open onOpenChange={() => undefined} orderId="c" filesIniziali={files} cartelle={[]} cartellaPredefinita={null} />}
</QueryClientProvider>;
let client: QueryClient;
beforeEach(() => { vi.clearAllMocks(); m.esistenti = []; client = new QueryClient(); m.insert.mockResolvedValue({ error: null }); m.remove.mockResolvedValue({}); });
afterEach(() => { cleanup(); act(() => fermaTuttiICaricamenti()); });

it("chiuso il pop-up il file continua nell'indicatore e viene registrato", async () => {
  let arriva = () => undefined as void;
  m.upload.mockImplementation((_f: File, su: (n: number) => void) => new Promise<void>((ok) => { su(40); arriva = ok; }));
  const vista = render(albero([pdf("POS.pdf")]));
  fireEvent.click(screen.getByRole("button", { name: "Carica 1 file" }));
  await waitFor(() => expect(m.upload).toHaveBeenCalled());
  expect(screen.queryByText("1 file in caricamento")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continua in sottofondo" })).toBeEnabled();
  vista.rerender(albero(null));
  fireEvent.click(await screen.findByText("1 file in caricamento"));
  expect(screen.getByText("POS.pdf")).toBeInTheDocument();
  await act(async () => arriva());
  await screen.findByText("Caricamento completato");
  expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({ file_name: "POS.pdf", order_id: "c" }));
});

it("un file fallito a pop-up chiuso si riprova dall'indicatore", async () => {
  let fallisci = (_e: Error) => undefined as void;
  m.upload.mockImplementationOnce(() => new Promise<void>((_, no) => { fallisci = no; })).mockResolvedValue(undefined);
  const vista = render(albero([pdf("POS.pdf")]));
  fireEvent.click(screen.getByRole("button", { name: "Carica 1 file" }));
  await waitFor(() => expect(m.upload).toHaveBeenCalled());
  vista.rerender(albero(null));
  await act(async () => fallisci(new Error("Network error")));
  fireEvent.click(await screen.findByText("1 file non caricati"));
  fireEvent.click(screen.getByRole("button", { name: "Riprova: POS.pdf" }));
  await screen.findByText("Caricamento completato");
  expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({ file_name: "POS.pdf" }));
});

it("doppione: di suo tiene entrambi, «Sostituisci» toglie il vecchio solo a caricamento riuscito", async () => {
  m.esistenti = [{ id: "vecchio", file_name: "pos.PDF", file_url: "orders/c/1.pdf", thumb_path: null }];
  m.upload.mockRejectedValueOnce(new Error("Network error")).mockResolvedValue(undefined);
  render(albero([pdf("POS.pdf")]));
  await screen.findByText("Esiste già un file con questo nome");
  expect(screen.getByRole("button", { name: "Tieni entrambi" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Sostituisci" }));
  fireEvent.click(screen.getByRole("button", { name: "Carica 1 file" }));
  const riprova = await screen.findByRole("button", { name: "Riprova 1 file" });
  expect(m.elimina).not.toHaveBeenCalled();
  fireEvent.click(riprova);
  await screen.findByText("Caricamento completato");
  expect(m.elimina).toHaveBeenCalledExactlyOnceWith("vecchio");
  expect(m.remove).toHaveBeenCalledWith(["orders/c/1.pdf"]);
});

it("il file appena salvato non viene scambiato per il vecchio da sostituire", async () => {
  const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
  m.esistenti = [{ id: "00000000-0000-4000-8000-000000000001", file_name: "POS.pdf", file_url: "orders/c/n.pdf", thumb_path: null }];
  m.upload.mockResolvedValue(undefined);
  render(albero([pdf("POS.pdf")]));
  fireEvent.click(await screen.findByRole("button", { name: "Sostituisci" }));
  fireEvent.click(screen.getByRole("button", { name: "Carica 1 file" }));
  await screen.findByText("Caricamento completato");
  expect(m.elimina).not.toHaveBeenCalled();
  uuid.mockRestore();
});
