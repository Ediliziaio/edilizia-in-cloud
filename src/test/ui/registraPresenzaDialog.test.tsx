import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RegistraPresenzaDialog } from "@/components/personale/RegistraPresenzaDialog";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
const state = vi.hoisted(() => ({
  rows: [] as GiornataWithProfilo[], allowed: true, rpc: vi.fn(), saved: vi.fn(), close: vi.fn(),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "company-demo" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPersone: state.allowed, isLoading: false, solaLettura: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("@/lib/personale/readAllPages", () => ({ readAllPages: async () => [
  { id: "laura", nome: "Laura", cognome: "Bianchi", reparto: "Ufficio", attivo: true, data_assunzione: "2024-01-01", data_cessazione: null as string | null },
  { id: "future", nome: "Futuro", cognome: "Dipendente", attivo: true, data_assunzione: "2027-01-01", data_cessazione: null as string | null },
] }));
vi.mock("@/hooks/useGiornate", () => ({ useGiornate: () => ({ data: state.rows, isPending: false, isError: false }) }));
function mount() {return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>
  <RegistraPresenzaDialog oggi="2026-12-10" dataIniziale="2026-12-10" onClose={state.close} onSaved={state.saved} />
</QueryClientProvider>);}
async function selectPerson() {
  await waitFor(() => expect(screen.getByLabelText("Persona")).not.toBeDisabled());
  changeFormControl(screen.getByLabelText("Persona"), {target:{value:"laura"}});
  await screen.findByLabelText("Ore lavorate totali");
}
beforeEach(() => { state.rows=[];state.allowed=true;vi.clearAllMocks();state.rpc.mockResolvedValue({data:"day-id",error:null}); });
afterEach(cleanup);
it("records a manual day through the audited RPC without creating synthetic punches", async () => {
  mount();await selectPerson();
  changeFormControl(screen.getByLabelText("Ore lavorate totali"), {target:{value:"8"}});
  changeFormControl(screen.getByLabelText("Motivo della rettifica"), {target:{value:"Presenza confermata dall’ufficio"}});
  fireEvent.click(screen.getByRole("button",{name:"Salva giornata HR"}));
  await waitFor(()=>expect(state.saved).toHaveBeenCalledWith("2026-12-10"));
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith("hr_rettifica_giornata",expect.objectContaining({p_company:"company-demo",p_profilo:"laura",p_data:"2026-12-10",p_versione:null,p_ore:8,p_entrata:null,p_uscita:null,p_stato:"presente"}));
});
it("loads an existing day and preserves the concurrency version instead of adding another day", async () => {
  state.rows=[{id:"existing",profilo_id:"laura",data:"2026-12-10",stato:"presente",ore_lavorate:6,updated_at:"2026-12-10T10:00:00Z"} as GiornataWithProfilo];
  mount();await selectPerson();expect(screen.getByLabelText("Ore lavorate totali")).toHaveValue(6);
  changeFormControl(screen.getByLabelText("Motivo della rettifica"),{target:{value:"Correzione motivata"}});
  state.rpc.mockResolvedValue({data:null,error:{message:"Mese HR chiuso"}});
  fireEvent.click(screen.getByRole("button",{name:"Salva giornata HR"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("Mese HR chiuso");
  expect(state.saved).not.toHaveBeenCalled();
  expect(state.rpc).toHaveBeenCalledWith("hr_rettifica_giornata",expect.objectContaining({p_versione:"2026-12-10T10:00:00Z",p_ore:6}));
});
it("does not offer writes without edit permission",()=>{state.allowed=false;mount();expect(screen.queryByRole("dialog")).toBeNull();expect(state.rpc).not.toHaveBeenCalled();});
