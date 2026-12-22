import { expect,it } from "vitest";
import { platformSummary } from "@/lib/attivita/platformTaskPage";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";

const rows=Array.from({length:53},(_,n)=>({
  id:String(n), title:"Richiamo "+n, status:n===0?"completata":n===1?"in_attesa":"da_fare",
  priority:"alta",category:"contatti",due_date:"2026-12-10",completed_at:n===0?"2026-12-15T10:00:00Z":null,
  assigned_to:"a",assignee:{first_name:"Anna",last_name:"Rossi"},
} as DashboardTask));
const page=(status:string,offset=0,search="")=>platformSummary({rows,statuses,version:1},
  {status,search,priority:"all",category:"all",source:"marketing",assignee:"a"},offset,"2026-12-15");
it("conta gli stati e distingue le attività in attesa dalle scadute",()=>{
  expect(page("active").stats).toMatchObject({active:52,overdue:51,completedThisWeek:1});
  expect(page("completed-week").ids).toEqual(["0"]);
  expect(page("overdue").ids).not.toContain("1");
});
it("filtra su tutto il team prima di impaginare",()=>{
  expect(page("all",50).ids).toEqual(["50","51","52"]);
  expect(page("active",0,"Richiamo 52").ids).toEqual(["52"]);
  expect(page("active",0,"rossi").filtered_total).toBe(52);
});
it("le schede rispettano la ricerca prima di applicare lo stato",()=>{
  expect(page("active",0,"Richiamo 52").stats.active).toBe(1);
});
