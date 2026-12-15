import {it,expect} from "vitest";
import {duplicateCandidates,planDraft} from "@/lib/attivita/adminQueue";
import type { AdminTask } from "@/lib/adminTasks";
const row: AdminTask ={id:"1",title:"📞 Richiama Mario",company_id:"a",task_type:"manual",status:"open",assigned_to:null,priority:"medium",due_date:"2026-12-01",completed_at:null,created_at:"2026-10-01",description:"privato"};
it("isola i possibili duplicati per azienda, data, incaricato e stato",()=>{
  expect([...duplicateCandidates([row,{...row,id:"2",title:"richiama   Mario"}, {...row,id:"3",company_id:"b"},{...row,id:"4",assigned_to:"b"},{...row,id:"5",status:"completed"},{...row,id:"6",due_date:null}])]).toEqual(["1","2"]);
});
it("prepara solo una bozza con le priorità aperte senza descrizioni",()=>{
 const draft=planDraft("Piano",[row,{...row,title:"Urgente",priority:"high"},{...row,title:"Finita",status:"completed"}],"2026-12-15");
 expect(draft.indexOf("Urgente")).toBeLessThan(draft.indexOf("Richiama"));
 expect(draft).not.toMatch(/privato|Finita/);
});
