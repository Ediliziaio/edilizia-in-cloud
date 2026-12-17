import {expect,it,vi} from "vitest";
import {documentiConStato} from "@/types/mezzi";
import {caricaFileMezzo,useSalvaDocumentoMezzo as mockedMutationFactory} from "@/hooks/useMezzi";
const db=vi.hoisted(()=>({upload:vi.fn(),update:vi.fn(),eq:vi.fn(),one:vi.fn()}));
vi.mock("@tanstack/react-query",()=>({useMutation:(m:unknown)=>m,useQueryClient:()=>({}),useQuery:vi.fn()}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"azienda"}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  storage:{from:()=>({upload:db.upload})},from:()=>({update:db.update})
}}));
const save=()=> (mockedMutationFactory("mezzo") as unknown as {mutationFn:(v:unknown)=>Promise<void>}).mutationFn;
it("modifica la polizza già in elenco con PDF senza inviare stato o campi di sistema",async()=>{
  db.upload.mockResolvedValue({error:null});
  const file=new File(["%PDF-1.4"],"polizza 2026.pdf",{type:"application/pdf"});
  const up=await caricaFileMezzo("azienda","mezzo",file);
  expect(up.path).toMatch(/^azienda\/mezzo\/.+-polizza_2026.pdf$/);
  const [doc]=documentiConStato([{id:"1",categoria:"assicurazione",data_scadenza:"2026-12-01",alert_giorni_prima:30,created_by:"autore",company_id:"azienda"}],"2026-12-17");
  expect(doc.stato).toBe("scaduto");
  const q={eq:db.eq,select:()=>q,maybeSingle:db.one};
  db.eq.mockReturnValue(q);db.update.mockReturnValue(q);
  db.one.mockResolvedValueOnce({data:{id:"1"},error:null});
  await save()({...doc,file_path:up.path,file_name:up.name});
  expect(db.update.mock.calls[0][0]).toEqual({categoria:"assicurazione",data_scadenza:"2026-12-01",alert_giorni_prima:30,file_path:up.path,file_name:file.name});
  expect(db.eq.mock.calls).toEqual([["id","1"],["company_id","azienda"],["mezzo_id","mezzo"]]);
  db.one.mockResolvedValueOnce({data:null,error:null});
  await expect(save()(doc)).rejects.toThrow("Documento non disponibile");
});
