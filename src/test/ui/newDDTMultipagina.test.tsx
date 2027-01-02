import "@testing-library/jest-dom/vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {TestataBolla} from "@/lib/ddt/righeBolla";
type Risposta = {data: {success: boolean; ddt: Record<string, unknown>}; error: null};
const m = vi.hoisted(() => ({prepare: vi.fn<(files: ReadonlyArray<File>, signal?: AbortSignal) => Promise<File>>(), invoke: vi.fn<(name: string, options: unknown) => Promise<Risposta>>(), create: vi.fn()}));
vi.mock("@/lib/ddt/preparaPagineBolla", () => ({preparaPagineBolla: m.prepare}));
vi.mock("@/lib/orders/documentoPopup", () => ({useNavigaDocumento: () => vi.fn(), useContestoDocumentoPopup: (): null => null}));
vi.mock("@/hooks/useImpostazioniAcquisti", () => ({useLetturaBolleTelefono: () => ({data: "ai_subito"})}));
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({effectiveCompany: {id: "azienda"}})}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({solaLettura: false, canEditWarehouse: false})}));
vi.mock("@/hooks/useWarehouses", () => ({useWarehouses: () => ({warehouses: [] as unknown[], isLoading: false, isFetched: true, error: null as null})}));
vi.mock("@/hooks/usePurchaseOrders", () => ({usePurchaseOrders: () => ({orders: [] as unknown[]})}));
vi.mock("@/hooks/useProposteTrasporto", () => ({useProposteTrasporto: () => ({data: undefined as undefined})}));
vi.mock("@/hooks/useDDTRicezione", () => ({useDDTRicezioneMutations: () => ({createDDT: {mutateAsync: m.create}}), useDDTAttachments: () => ({uploadMainDDT: {mutateAsync: vi.fn()}, uploadAttachments: {mutateAsync: vi.fn()}})}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {
  functions: {invoke: m.invoke}, from: () => {
    const q: Record<string, unknown> = {};
    Object.assign(q, {select: () => q, eq: () => q, is: () => q, order: () => q, ilike: () => q, limit: async () => ({data: [] as unknown[], error: null as null})});
    return q;
  },
}}));
vi.mock("@/components/ddt/DDTAttachmentUploader", () => ({DDTAttachmentUploader: ({title, onFilesSelected}: {title?: string; onFilesSelected: (files: {file: File; kind: "ddt"}[]) => void}) => title ? <button onClick={() => onFilesSelected([1,2].map(n => ({file: new File([String(n)], `pagina${n}.jpg`, {type: "image/jpeg"}), kind: "ddt"})))}>Due pagine</button> : null}));
vi.mock("@/components/ddt/FinestraBollaFotoRighe", () => ({
  SezioneBolla: (): null => null,
  FinestraBollaFotoRighe: ({open, testata, onTestataChange}: {open: boolean; testata: TestataBolla; onTestataChange: (p: Partial<TestataBolla>) => void}) => open ? <div><input aria-label="Data manuale" value={testata.data} onChange={e => onTestataChange({data: e.target.value})} /><output aria-label="Numero letto">{testata.numero}</output></div> : null,
}));
vi.mock("@/components/orders/SupplierSelect", () => ({SupplierSelect: (): null => null}));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({WarehouseSelect: (): null => null}));
import {NewDDTDialog} from "@/components/ddt/NewDDTDialog";

beforeEach(() => {
  m.prepare.mockReset().mockImplementation(async () => {
    const f = new File(["PDF completo"], "bolla-completa.pdf", {type: "application/pdf"});
    Object.defineProperty(f, "arrayBuffer", {value: async () => new TextEncoder().encode("PDF completo").buffer}); return f;
  });
  m.invoke.mockReset().mockResolvedValue({data: {success: true, ddt: {intestazione: {numero_ddt: "DUE-PAGINE", data_ddt: "2026-11-10"}}}, error: null}); m.create.mockReset();
});
afterEach(cleanup);
function apri() {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const ui = (open: boolean) => <QueryClientProvider client={client}><NewDDTDialog open={open} onOpenChange={vi.fn()} /></QueryClientProvider>;
  const rendered = render(ui(true));
  fireEvent.click(screen.getByRole("button", {name: "Due pagine"}));
  fireEvent.click(screen.getByRole("button", {name: "Compila ora"}));
  return {chiudi: () => rendered.rerender(ui(false))};
}
it("prepara entrambe le pagine e invia un solo PDF completo, senza salvare record aziendali", async () => {
  apri();
  await waitFor(() => expect(screen.getByLabelText("Numero letto")).toHaveTextContent("DUE-PAGINE"));
  expect(m.prepare.mock.calls[0][0].map(f => f.name)).toEqual(["pagina1.jpg", "pagina2.jpg"]);
  expect(m.invoke).toHaveBeenCalledOnce();
  expect(m.invoke.mock.calls[0]).toEqual(["ddt-ai-extract", {body: expect.objectContaining({image_base64: btoa("PDF completo"), mime_type: "application/pdf", file_name: "bolla-completa.pdf"})}]);
  expect(m.create).not.toHaveBeenCalled();
});
it.each([false, true])("la data AI riempie il default e rispetta la modifica manuale (%s)", async manuale => {
  let resolve!: (r: Risposta) => void;
  m.invoke.mockImplementationOnce(() => new Promise<Risposta>(r => {resolve = r;}));
  apri(); await waitFor(() => expect(m.invoke).toHaveBeenCalledOnce());
  if (manuale) {
    const campo = screen.getByLabelText<HTMLInputElement>("Data manuale");
    // Il 2 gennaio 2027 il valore iniziale coincide con quello scelto.
    // Una modifica intermedia garantisce un vero onChange anche quel giorno.
    fireEvent.change(campo, { target: { value: "2027-01-01" } });
    fireEvent.change(campo, { target: { value: "2027-01-02" } });
  }
  await act(async () => resolve({data: {success: true, ddt: {intestazione: {numero_ddt: "OK", data_ddt: "2026-11-10"}}}, error: null}));
  expect(screen.getByLabelText("Data manuale")).toHaveValue(manuale ? "2027-01-02" : "2026-11-10");
});
it("la chiusura durante la preparazione annulla la sessione prima della chiamata AI", async () => {
  let resolve!: (f: File) => void;
  m.prepare.mockImplementationOnce(() => new Promise<File>(r => {resolve = r;}));
  const modal = apri(), signal = m.prepare.mock.calls[0][1];
  modal.chiudi(); expect(signal?.aborted).toBe(true);
  await act(async () => resolve(new File(["pdf"], "completo.pdf", {type: "application/pdf"})));
  expect(m.invoke).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
});
