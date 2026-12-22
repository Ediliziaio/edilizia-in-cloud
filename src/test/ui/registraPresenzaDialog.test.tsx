import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RegistraPresenzaDialog } from "@/components/personale/RegistraPresenzaDialog";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
const state = vi.hoisted(() => ({
  rows: [] as GiornataWithProfilo[], lines: [] as object[], allowed: true, rpc: vi.fn(), saved: vi.fn(), close: vi.fn(),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "company-demo" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPersone: state.allowed, isLoading: false, solaLettura: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("@/lib/personale/readAllPages", () => ({ readAllPages: async () => [
  { id: "laura", employee_id: "op-laura", nome: "Laura", cognome: "Bianchi", reparto: "Ufficio", attivo: true, data_assunzione: "2024-01-01", data_cessazione: null as string | null },
  { id: "future", employee_id: null as string | null, nome: "Futuro", cognome: "Dipendente", attivo: true, data_assunzione: "2027-01-01", data_cessazione: null as string | null },
] }));
vi.mock("@/hooks/useDailyHours", () => ({ useDailyHours: () => ({ allowed: true, canEdit: true, loading: false, data: { orders: [{ id: "c1", name: "Villa Rossi" }], lines: state.lines } }) }));
vi.mock("@/hooks/useGiornate", () => ({ useGiornate: () => ({ data: state.rows, isPending: false, isError: false }) }));
function mount() {return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>
  <RegistraPresenzaDialog oggi="2026-12-10" dataIniziale="2026-12-10" onClose={state.close} onSaved={state.saved} />
</QueryClientProvider>);}
async function selectPerson() {
  await waitFor(() => expect(screen.getByLabelText("Persona")).not.toBeDisabled());
  changeFormControl(screen.getByLabelText("Persona"), {target:{value:"laura"}});
  await screen.findByLabelText("Ore lavorate totali");
}
beforeEach(() => { state.rows=[];state.lines=[];state.allowed=true;vi.clearAllMocks();state.rpc.mockResolvedValue({data:"day-id",error:null}); });
afterEach(cleanup);
it("records a manual day through the audited RPC without creating synthetic punches", async () => {
  mount();await selectPerson();
  changeFormControl(screen.getByLabelText("Ore lavorate totali"), {target:{value:"8"}});
  changeFormControl(screen.getByLabelText("Motivo della rettifica"), {target:{value:"Presenza confermata dall’ufficio"}});
  fireEvent.click(screen.getByRole("button",{name:"Salva giornata HR"}));
  await waitFor(()=>expect(state.saved).toHaveBeenCalledWith("2026-12-10"));
  expect(state.rpc.mock.calls.filter(c=>c[0]!=="hr_contesto_assenza_presenze")).toHaveLength(1);
  expect(state.rpc).toHaveBeenCalledWith("hr_rettifica_giornata",expect.objectContaining({p_company:"company-demo",p_profilo:"laura",p_data:"2026-12-10",p_versione:null,p_ore:8,p_entrata:null,p_uscita:null,p_stato:"presente"}));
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
it("corregge insieme il rapportino di quel giorno della persona scelta, e di nessun altro",async()=>{
  const riga=(key:string,employeeId:string)=>({key,reportId:`r-${key}`,employeeId,orderId:"c1",day:"2026-12-10",hours:8,pending:false,updatedAt:`v-${key}`});
  state.lines=[riga("1","op-laura"),riga("2","op-altro")];
  state.rows=[{id:"existing",profilo_id:"laura",data:"2026-12-10",stato:"presente",ore_previste:8,ore_lavorate:8,ore_straordinario:0,updated_at:"2026-12-10T10:00:00Z"} as GiornataWithProfilo];
  mount();await selectPerson();
  changeFormControl(screen.getByLabelText("Ore lavorate totali"),{target:{value:"6"}});
  expect(screen.getByLabelText("Villa Rossi")).toHaveValue(6);
  fireEvent.click(screen.getByRole("button",{name:"Salva giornata HR"}));
  await waitFor(()=>expect(state.saved).toHaveBeenCalled());
  expect(state.rpc).toHaveBeenCalledWith("hr_correggi_ore_giorno",expect.objectContaining({p_ore:6,p_cantieri:[{id:"r-1",versione:"v-1",ore:6}]}));
});
