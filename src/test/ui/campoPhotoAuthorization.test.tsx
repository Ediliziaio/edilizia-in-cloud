import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CampoAvanzamento from "@/pages/campo/CampoAvanzamento";

const m = vi.hoisted(() => ({ decision: "deny" as "deny" | "allow" | "inherit", pending: false, rpc: vi.fn(), upload: vi.fn(), command: vi.fn(), error: vi.fn(), success: vi.fn() }));
const A = "a0000000-0000-4000-8000-000000000001", U = "10000000-0000-4000-8000-000000000002", O = "af190000-0000-4000-8000-000000000001", F = "af190000-0000-4000-8000-000000000004";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: U }, profile: { company_id: A }, effectiveCompany: { id: A }, role: "employee" }) }));
// Mixed field/office actor: native editing cannot bypass an explicit photo denial.
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false, canEditOrders: true, isLoading: false, actionPermissionsRevision: 1,
  actionPolicy: m.decision === "inherit" ? undefined : { version: 1, actions: { "trasversale.5.6": { decision: m.decision, scope: "assigned" } } } }) }));
vi.mock("@/hooks/useCommessaCampoSync", () => ({ useCommessaCampoSync: (): void => {} }));
vi.mock("@/hooks/campo/useCampoWorkDay", () => ({ useCampoWorkDay: () => "2026-12-05" }));
vi.mock("@/hooks/campo/useSchedaCantiere", () => ({ useCantieriTecnici: () => ({ data: [] as { id: string }[], isError: false }) }));
vi.mock("@/lib/campo/sottofasiCommessa", () => ({ leggiSottofasiAvanzamento: async () => [] as unknown[] }));
vi.mock("@/lib/orders/refreshCommessaCampoQueries", () => ({ refreshCommessaCampoQueries: async (): Promise<void> => {} }));
vi.mock("@/components/campo/PianoSchedaCantiere", () => ({ faseInRitardo: () => false, periodoFase: () => "Date native", testoRitardo: () => "" }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string, args?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (_all, key: string) => String(args?.[key] ?? key)), intlCampo: () => "it-IT" }));
vi.mock("@/lib/authorization/api", () => ({
  fetchAuthorizationFieldProgress: async (): Promise<{ rows: Record<string, string | number | string[] | null>[]; next: null }> => ({ rows: [{ id: F, order_id: O, name: "Assigned phase", position: 0, status: "da_iniziare", percentuale: 0, notes: null, foto_urls: [], completata_il: null, start_date: null, end_date: null }], next: null }),
  fetchAuthorizationFieldSiteHeaders: async (): Promise<Record<string, string | null>[]> => [{ id: O, order_code: "LAB", description: "Native assigned site", indirizzo_lavori: null }],
  updateAuthorizationFieldPhotos: (...args: unknown[]) => m.command(...args), updateAuthorizationFieldState: async () => true,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => m.rpc(...args), storage: { from: () => ({ upload: (...args: unknown[]) => m.upload(...args), getPublicUrl: (path: string) => ({ data: { publicUrl: `https://local.example.test/${path}` } }) }) } } }));
vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error } }));
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();m.decision = "deny";m.pending = false;
  m.rpc.mockImplementation((name: string): unknown => name === "authorization_field_photo_permissions" ? { abortSignal: (): Promise<unknown> => m.pending ? new Promise(() => {}) : Promise.resolve({ data: { actor: U, company: A, phases: [{ id: F, allowed: true }] }, error: null }) } : Promise.resolve({ data: "tutti", error: null }));
  m.upload.mockImplementation(async (path: string): Promise<{ data: { path: string }; error: null }> => ({ data: { path }, error: null }));m.command.mockResolvedValue({ id: F, added: 1, removed: 0, photo_count: 1 });
});
afterEach(() => { cleanup();client?.clear(); });
const draw = async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><CampoAvanzamento /></MemoryRouter></QueryClientProvider>);
  await screen.findByText("Assigned phase");return document.querySelector<HTMLInputElement>('input[type="file"]')!;
};
it("keeps mixed-actor denial before upload and never creates Storage data", async () => {
  const input = await draw();expect(input).toBeDisabled();
  fireEvent.change(input, { target: { files: [new File(["native"], "photo.jpg", { type: "image/jpeg" })] } });
  expect(m.upload).not.toHaveBeenCalled();expect(m.command).not.toHaveBeenCalled();
  expect(m.rpc.mock.calls.map(([name]) => name)).not.toContain("authorization_field_photo_permissions");
});
it("keeps a positive photo grant disabled until its real server explanation arrives", async () => {
  m.decision = "allow";m.pending = true;const input = await draw();expect(input).toBeDisabled();
  expect(m.upload).not.toHaveBeenCalled();expect(m.command).not.toHaveBeenCalled();
});
it("runs the actual page upload and atomic metadata command after positive verification", async () => {
  m.decision = "allow";const input = await draw();await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { files: [new File(["native"], "photo.jpg", { type: "image/jpeg" })] } });
  await waitFor(() => expect(m.upload).toHaveBeenCalledOnce());await waitFor(() => expect(m.command).toHaveBeenCalledOnce());
  expect(m.upload.mock.calls[0][0]).toMatch(new RegExp(`^${A}/${O}/fasi/${F}/[0-9]+_[a-z0-9]+[.]jpg$`));
});
it("preserves inherited controls without an additional permission RPC", async () => {
  m.decision = "inherit";const input = await draw();expect(input).toBeEnabled();
  expect(m.rpc.mock.calls.map(([name]) => name)).not.toContain("authorization_field_photo_permissions");
});
