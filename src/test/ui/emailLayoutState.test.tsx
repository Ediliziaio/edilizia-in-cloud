import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EmailLayout } from "@/pages/azienda/email/EmailLayout";
import type { EmailConnectionSummary } from "@/pages/azienda/email/EmailLayout";
const state = vi.hoisted(() => ({access:{read:true,messages:true,search:true,draft:true,send:true,reply:true,file:true,archive:true,sync:true,confirmDocument:true,rules:true},rows:[] as EmailConnectionSummary[], failed:false, loading:false, retry:vi.fn(), invalidate:vi.fn()}));
const client = {invalidateQueries:state.invalidate};
vi.mock("@/contexts/EmailActionsContext",()=>({useEmailActions:()=>state.access}));
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({user:{id:"me"},effectiveCompany:{id:"platform"}})}));
vi.mock("@tanstack/react-query", () => ({useQuery: () => ({data:state.rows,isError:state.failed,isLoading:state.loading,refetch:state.retry}), useQueryClient: () => client, useMutation: () => ({mutate:vi.fn(),isPending:false,isError:false})}));
vi.mock("@/integrations/supabase/client", () => {
  const channel = {on:vi.fn().mockReturnThis(),subscribe:vi.fn().mockReturnThis()};
  return {supabase:{channel: () => channel,removeChannel:vi.fn()}};
});
vi.mock("@/pages/azienda/email/components/EmailList", () => ({EmailList: ({scopedAccountIds}: {scopedAccountIds?:string[]}) => <p data-testid="messages" data-accounts={scopedAccountIds?.join(",")}>Messaggi personali</p>}));
vi.mock("@/pages/azienda/email/components/EmailSidebar", () => ({EmailSidebar: (): null => null}));
vi.mock("@/pages/azienda/email/components/EmailAiCommandCenter", () => ({EmailAiCommandCenter: (): null => null}));
vi.mock("@/pages/azienda/email/components/EmailViewer", () => ({EmailViewer: (): null => null}));
vi.mock("@/pages/azienda/email/components/EmailComposeDialog", () => ({EmailComposeDialog: (): null => null}));
vi.mock("@/pages/azienda/email/components/EmailSearchBar", () => ({EmailSearchBar: (): null => null}));
afterEach(() => {cleanup();state.rows=[];state.failed=false;state.loading=false;for(const key of Object.keys(state.access) as Array<keyof typeof state.access>)state.access[key]=true;});
describe("Caselle email e stato della lettura", () => {
  it("non presenta una casella vuota quando la verifica delle connessioni fallisce", () => {
    state.failed=true;render(<MemoryRouter><EmailLayout companyIdOverride="platform" /></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("Non è stato possibile verificare");
    expect(screen.queryByTestId("messages")).not.toBeInTheDocument();
    expect(screen.queryByText("Aggiornata")).not.toBeInTheDocument();
  });
  it("attende i metadati prima di chiedere i messaggi", () => {
    state.loading=true;render(<MemoryRouter><EmailLayout companyIdOverride="platform" /></MemoryRouter>);
    expect(screen.getByText("Caricamento caselle…")).toBeInTheDocument();
    expect(screen.queryByTestId("messages")).not.toBeInTheDocument();
  });
  it("limita la lista alle caselle del workspace e mostra un problema di sync", () => {
    state.rows=[{id:"mine",provider:"imap",email_address:"demo@example.test",status:"active",last_sync_error:"authentication failed"}];
    render(<MemoryRouter><EmailLayout companyIdOverride="platform" /></MemoryRouter>);
    expect(screen.getByTestId("messages")).toHaveAttribute("data-accounts","mine");
    expect(screen.getAllByText("Problemi di sincronizzazione").length).toBeGreaterThan(0);
  });
});

it("un rifiuto di consultazione dei messaggi non monta lettori o anteprime già in cache",()=>{
 state.access.messages=false;
 render(<MemoryRouter><EmailLayout companyIdOverride="platform" /></MemoryRouter>);
 expect(screen.queryByTestId("messages")).not.toBeInTheDocument();
 expect(screen.getByText("Non hai il permesso di consultare questa sezione.")).toBeInTheDocument();
});
it("la revoca della sincronizzazione conserva la lista leggibile e disabilita entrambi i comandi",()=>{
 state.access.sync=false;
 render(<MemoryRouter><EmailLayout companyIdOverride="platform" /></MemoryRouter>);
 expect(screen.getByTestId("messages")).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Sincronizza ora"})).toBeDisabled();
 expect(screen.getByTitle("Sincronizza ora le caselle email")).toBeDisabled();
});
