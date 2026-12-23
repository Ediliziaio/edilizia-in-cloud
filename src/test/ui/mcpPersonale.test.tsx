import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssistenteAiPersonale } from "@/components/integrations/AssistenteAiDipendenti";

import { toast } from "sonner";
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
const db = vi.hoisted(() => ({
  role: "salesperson", ammessi: true, rpc: vi.fn(), revokeGrant: vi.fn(), eq: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: {id:"azienda"}, role:db.role, user:{id:"utente"} }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { oauth: {revokeGrant:db.revokeGrant} },
    rpc: db.rpc,
    from() {
      const q = {
        select: () => q,
        eq(k:string,v:string) { db.eq(k,v); return q; },
        maybeSingle: async () => ({ data:{ai_connettore_dipendenti:db.ammessi} }),
        is: async () => ({ data: [
          {id:"a", client_id:"claude-id", client_name:"Claude", livello:"proponi"},
          {id:"b", client_id:"gpt-id", client_name:"ChatGPT", livello:"consulente"},
        ]}),
      };
      return q;
    },
  },
}));
function connettore(assistente: "claude" | "chatgpt" = "claude") {
  render(<QueryClientProvider client={new QueryClient()}><AssistenteAiPersonale assistente={assistente} /></QueryClientProvider>);
}
describe("I propri assistenti in Integrazioni, per chi non amministra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.rpc.mockResolvedValue({data:true});
    db.revokeGrant.mockResolvedValue({error:null});
    db.ammessi=true;
    db.role="salesperson";
  });
  it("filtra per azienda e utente, revoca solo il client selezionato", async () => {
    connettore();
    const claude=await screen.findByText("Claude");
    expect(screen.queryByText("ChatGPT")).toBeNull();
    expect(db.eq).toHaveBeenCalledWith("user_id","utente");
    expect(db.eq).toHaveBeenCalledWith("company_id","azienda");
    const riga=within(claude.closest("li")!);
    expect(riga.getByText(/Proponi/)).toBeTruthy();
    fireEvent.click(riga.getByRole("button",{name:/Revoca/}));
    await waitFor(()=>expect(db.revokeGrant).toHaveBeenCalledWith({clientId:"claude-id"}));
    expect(db.rpc).toHaveBeenCalledWith("mcp_revoca_collegamento",{p_id:"a"});
    expect(db.revokeGrant).toHaveBeenCalledTimes(1);
  });
  it("se l'azienda non li ha abilitati dice a chi chiederlo", async () => {
    db.ammessi=false;
    connettore();
    expect(await screen.findByText(/Chiedi all’amministratore/)).toBeTruthy();
  });
  it("non annuncia un successo e non revoca il client se il consenso non esiste", async () => {
    db.rpc.mockResolvedValueOnce({data:false});
    connettore();
    const riga = within((await screen.findByText("Claude")).closest("li")!);
    fireEvent.click(riga.getByRole("button",{name:/Revoca/}));
    await waitFor(()=>expect(toast.error).toHaveBeenCalled());
    expect(db.revokeGrant).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("distingue la revoca EIC da un errore del provider", async () => {
    db.revokeGrant.mockResolvedValueOnce({error:new Error("offline")});
    connettore("chatgpt");
    const riga = within((await screen.findByText("ChatGPT")).closest("li")!);
    fireEvent.click(riga.getByRole("button",{name:/Revoca/}));
    await waitFor(()=>expect(toast.info).toHaveBeenCalled());
    expect(db.revokeGrant).toHaveBeenCalledWith({clientId:"gpt-id"});
    expect(toast.success).not.toHaveBeenCalled();
  });
});
