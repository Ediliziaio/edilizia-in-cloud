import {it,expect} from "vitest";
import {phaseProgress} from "@/lib/attivita/phaseProgress";
it("separa fasi, arretrato bloccato, prossima azione e date assenti",()=>{
  const row=(id:string,status:string,due_date:string|null,dep:string|null=null)=>({id,status,due_date,bloccata_da_task_id:dep});
  const rows=[row("a","open",null),row("b","wait","2026-01-01","a"),row("c","done","2026-01-01"),row("d","open","2026-01-03"),row("e","wait",null,"hidden")];
  const {phases,blockers}=phaseProgress(rows,"2026-01-03",r=>r.id==="e"?"B":"A",s=>s==="done",s=>s==="wait");
  expect(phases.get("A")).toMatchObject({total:4,closed:1,blockedLate:1,late:1,next:rows[3],missing:1});
  expect(phases.get("B")?.next).toBeUndefined();
  expect(blockers).toEqual([{row:rows[0],count:1}]);
});
