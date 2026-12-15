import { addDays, format, parseISO } from "date-fns";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { getTaskStatusDefinition, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { type DashboardTask } from "./dashboardTasks";
import { isTaskCompletedThisWeek } from "./statFilters";
import { fetchTaskRows, TASK_PAGE_SIZE } from "./serverPage";

export type PlatformIndex = {rows:DashboardTask[]; statuses:TaskStatusDefinition[]; version:number};
export function platformSummary(index:PlatformIndex, filters:Record<string,string>, offset:number, today:string) {
  const people=new Map<string,string>();
  const stages=new Map(index.statuses.map(s=>[s.value,s]));
  const stats={active:0,inReview:0,overdue:0,expiring:0,completedThisWeek:0};
  const day=parseISO(today), tomorrow=format(addDays(day,1),"yyyy-MM-dd");
  const needle=filters.search.trim().toLowerCase();
  const matches=index.rows.filter(row=>{
    const name=[row.assignee?.first_name,row.assignee?.last_name].filter(Boolean).join(" ");
    if(row.assigned_to && name) people.set(row.assigned_to,name);
    const stage=stages.get(row.status)?.stage ?? getTaskStatusDefinition(row.status).stage;
    const due=row.due_date?.slice(0,10);
    const active=stage!=="done", scheduled=active && stage!=="blocked" && !!due;
    const overdue=scheduled && due<today, expiring=scheduled && due>=today && due<=tomorrow;
    const completed=isTaskCompletedThisWeek(row,index.statuses,day);
    if(active) stats.active++;
    if(stage==="review") stats.inReview++;
    if(overdue) stats.overdue++;
    if(expiring) stats.expiring++;
    if(completed) stats.completedThisWeek++;
    const marketing=["marketing","contatti","opportunita"].includes(row.category??"");
    const states=new Map([["all",true],["active",active],["overdue",overdue],["expiring",expiring],["review-stage",stage==="review"],["completed-week",completed]]);
    return (states.get(filters.status) ?? (filters.status===row.status))
      && (filters.priority==="all" || filters.priority===row.priority)
      && (filters.category==="all" || filters.category===row.category)
      && (filters.assignee==="all" || filters.assignee===row.assigned_to)
      && (filters.source==="all" || filters.source===(marketing?"marketing":"cantieri"))
      && (!needle || [row.title,row.notes,name,row.order?.order_code,row.contatto?.first_name,row.contatto?.last_name,row.opportunita?.name].join(" ").toLowerCase().includes(needle));
  });
  const sortKey=(r:DashboardTask)=>{
    switch(filters.sort){
      case "title":return r.title;
      case "due_date":return r.due_date;
      case "priority":return ["bassa","normale","alta","urgente"].indexOf(r.priority??"");
      case "status":return stages.get(r.status)?.order??1000;
      case "assignee":return r.assignee?[r.assignee.last_name,r.assignee.first_name].join(" "):null;
      default:return r.sort_order;
    }
  };
  matches.sort((a,b)=>{
    const x=sortKey(a),y=sortKey(b);
    if(x==null || y==null) return Number(x==null)-Number(y==null);
    return String(x).localeCompare(String(y),"it",{numeric:true})*(filters.sort && filters.direction==="desc"?-1:1);
  });
  return {stats, total:index.rows.length,filtered_total:matches.length,ids:matches.slice(offset,offset+TASK_PAGE_SIZE).map(r=>r.id),
    statuses:[...new Set(index.rows.map(r=>r.status))],assignees:Array.from(people,([id,name])=>({id,name}))};
}
export async function platformTaskPage(index:PlatformIndex, filters:Record<string,string>, offset:number,today:string){
  const summary=platformSummary(index,filters,offset,today);
  return {...summary,tasks:await fetchTaskRows(PLATFORM_ADMIN_COMPANY_ID,summary.ids,true)};
}
