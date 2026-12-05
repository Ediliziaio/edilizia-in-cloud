import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AzioniInvioImportata, type FatturaDaInviare } from "@/components/fatturazione/AzioniInvioImportata";
import { StoricoEmailDocumento } from "@/components/fatturazione/StoricoEmailDocumento";
import { EmailSignatureEditor } from "@/components/integrations/EmailSignatureEditor";
import type { Permissions } from "@/hooks/usePermissions";

const state = vi.hoisted(() => ({
  decisions: {} as Record<string, boolean>, invoke: vi.fn(), rpc: vi.fn(),
  policy: undefined as Permissions["actionPolicy"],
}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({isAdmin:false,actionPolicy:state.policy})}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/contexts/ActionPermissionsContext", () => ({ useActionPermissions: () => ({
  decide: (id: string, legacy: boolean) => ({ allowed: state.decisions[id] ?? legacy, reason: "legacy" }),
}) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: state.invoke }, rpc: state.rpc,
} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const invoice: FatturaDaInviare = { id: "invoice", numero: "FT-1", tipo: "fattura", cliente: "Cliente", emailCliente: "client@example.test", dataEmissione: null, dataScadenza: null, totale: 100 };
const setup = (child: ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
};
beforeEach(() => {
  state.decisions = {};
  state.policy = undefined;
  state.invoke.mockReset().mockResolvedValue({ data: { success: true }, error: null });
  state.rpc.mockReset().mockResolvedValue({ data: [], error: null });
});
afterEach(cleanup);

it("keeps the imported invoice popup sender usable with inherited native access and no marketing check", async () => {
  setup(<AzioniInvioImportata fattura={invoice} />);
  fireEvent.click(screen.getByRole("button", { name: "Invia per e-mail" }));
  fireEvent.click(screen.getByRole("button", { name: "Invia" }));
  await waitFor(() => expect(state.invoke).toHaveBeenCalledWith("send-invoice-email", expect.objectContaining({ body: expect.objectContaining({ invoice_id: invoice.id }) })));
});
it("disables preparing a denied document email while keeping the native PDF action", () => {
  state.decisions["email_documenti.1"] = false;
  setup(<AzioniInvioImportata fattura={invoice} />);
  expect(screen.getByRole("button", { name: "Invia per e-mail" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Stampa PDF" })).toBeEnabled();
  expect(state.invoke).not.toHaveBeenCalled();
});
it("allows preparation while independently disabling denied sending", () => {
  state.decisions["email_documenti.2"] = false;
  setup(<AzioniInvioImportata fattura={invoice} />);
  fireEvent.click(screen.getByRole("button", { name: "Invia per e-mail" }));
  expect(screen.getByRole("button", { name: "Invia" })).toBeDisabled();
  expect(screen.getByPlaceholderText("cliente@esempio.it")).toBeEnabled();
});
it("hides cached document receipts immediately when reading them is revoked", () => {
  state.decisions["email_documenti.3"] = false;
  const client = new QueryClient();
  client.setQueryData(["documento-email-storico", "invoice", false, false], [{ inviata_il: "2026-01-01", destinatario: "private@example.test", stato: "sent" }]);
  setup(<StoricoEmailDocumento id="invoice" />, client);
  expect(screen.queryByText("private@example.test")).not.toBeInTheDocument();
  expect(state.rpc).not.toHaveBeenCalled();
});
it("uses the finite invoker-source receipt projection for an explicit document grant without billing or marketing",async()=>{
  state.policy={version:1,actions:{"email_documenti.3":{decision:"allow",scope:"company"}}};
  state.rpc.mockResolvedValue({data:[{inviata_il:"2026-01-01T10:00:00Z",destinatario:"allowed@example.test",stato:"sent",allegati:["invoice.pdf"]}],error:null});
  setup(<StoricoEmailDocumento id="invoice" importata />);
  await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith("authorization_document_email_history",{_kind:"invoice",_document:"invoice"}));
  expect(await screen.findByText("allowed@example.test")).toBeTruthy();
});
it("keeps the native legacy history RPC and immediately masks a denied positive-grant cache",async()=>{
  setup(<StoricoEmailDocumento id="native" />);
  await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith("documento_email_storico",{p_documento:"native"}));
  cleanup();state.rpc.mockClear();
  state.policy={version:1,actions:{"email_documenti.3":{decision:"allow",scope:"company"}}};
  state.decisions["email_documenti.3"]=false;
  const client=new QueryClient();
  client.setQueryData(["documento-email-storico","invoice",true,true],[{inviata_il:"2026-01-01",destinatario:"private-grant@example.test",stato:"sent"}]);
  setup(<StoricoEmailDocumento id="invoice" importata />,client);
  expect(screen.queryByText("private-grant@example.test")).not.toBeInTheDocument();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each([[false, true], [true, false]])("personal signature editing follows connection action %s independently of company sender action %s", (personal, company) => {
  state.decisions["email_caselle.3"] = personal;
  state.decisions["email_caselle.4"] = company;
  setup(<EmailSignatureEditor connectionId="own" initialText="Firma" />);
  const editor = screen.getByRole("textbox");
  if (personal) expect(editor).toBeEnabled();
  else expect(editor).toBeDisabled();
});
