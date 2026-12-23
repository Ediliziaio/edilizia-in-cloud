import { addDays, format, parseISO } from "date-fns";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { getTaskStatusDefinition, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { type DashboardTask } from "./dashboardTasks";
import { isTaskCompletedThisWeek } from "./statFilters";
import { type TaskReport, fetchTaskRows, TASK_PAGE_SIZE } from "./serverPage";

export type PlatformIndex = {rows:DashboardTask[]; statuses:TaskStatusDefinition[]; version:number};
export function platformSummary(index:PlatformIndex, filters:Record<string,string>, offset:number, today:string, size=TASK_PAGE_SIZE) {
  const people=new Map<string,string>();
  const stages=new Map(index.statuses.map(s=>[s.value,s]));
  const stats={active:0,inReview:0,overdue:0,expiring:0,completedThisWeek:0};
  const day=parseISO(today), tomorrow=format(addDays(day,1),"yyyy-MM-dd");
  const needle=filters.search.trim().toLowerCase();
  const report: TaskReport | null = filters.report==="true" ? {
    total:0, completed:0, sample:0, avgHours:null,
    days:Object.create(null), statuses:Object.create(null), categories:Object.create(null), priorities:Object.create(null),
  } : null;
  let hours=0;
  const count = (map:Record<string,number>,key:string) => { map[key]=(map[key]??0)+1; };
  const columns: Record<string,number> = Object.create(null);
  const matches=index.rows.filter(row=>{
    const name=[row.assignee?.first_name,row.assignee?.last_name].filter(Boolean).join(" ");
    if(row.assigned_to && name) people.set(row.assigned_to,name);
    const stage=stages.get(row.status)?.stage ?? getTaskStatusDefinition(row.status).stage;
    const due=row.due_date?.slice(0,10);
    const active=stage!=="done", scheduled=active && stage!=="blocked" && !!due;
    const overdue=scheduled && due<today, expiring=scheduled && due>=today && due<=tomorrow;
    const completed=isTaskCompletedThisWeek(row,index.statuses,day);
    const marketing=["marketing","contatti","opportunita"].includes(row.category??"");
    if (!((filters.priority==="all" || filters.priority===row.priority)
      && (filters.category==="all" || filters.category===row.category)
      && (filters.assignee==="all" || filters.assignee===row.assigned_to)
      && (filters.source==="all" || filters.source===(marketing?"marketing":"cantieri"))
      && (!needle || [row.title,row.notes,name,row.order?.order_code,row.contatto?.first_name,row.contatto?.last_name,row.opportunita?.name].join(" ").toLowerCase().includes(needle)))) return false;
    if (filters.fromDay && (!due || due<filters.fromDay)) return false;
    if (filters.toDay && (!due || due>filters.toDay)) return false;
    if (report) {
      report.total++;
      count(report.statuses,row.status);
      count(report.categories,row.category??"generale");
      count(report.priorities,row.priority??"normale");
      if (!active) {
        report.completed++;
        if (row.completed_at) {
          const end=parseISO(row.completed_at);
          if (Number.isFinite(end.getTime())) count(report.days,format(end,"yyyy-MM-dd"));
          const duration=end.getTime()-Date.parse(row.created_at??"");
          if (duration>=0) { hours+=duration/3600000; report.sample++; }
        }
      }
    }
    if(active) stats.active++;
    if(stage==="review") stats.inReview++;
    if(overdue) stats.overdue++;
    if(expiring) stats.expiring++;
    if(completed) stats.completedThisWeek++;
    const states=new Map([["blocked-overdue",stage==="blocked" && !!due && due<today],["undated",!due],["all",true],["active",active],["overdue",overdue],["expiring",expiring],["review-stage",stage==="review"],["completed-week",completed]]);
    const match = (states.get(filters.status) ?? (filters.status===row.status));
    if (match) count(columns,row.status);
    return match;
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
  if (report?.sample) report.avgHours=Math.round(hours/report.sample);
  return {stats, report, columns, total:index.rows.length,filtered_total:matches.length,ids:matches.slice(offset,offset+size).map(r=>r.id),
    statuses:[...new Set(index.rows.map(r=>r.status))],assignees:Array.from(people,([id,name])=>({id,name}))};
}
export async function platformTaskPage(index:PlatformIndex, filters:Record<string,string>, offset:number,today:string,size=TASK_PAGE_SIZE){
  const summary=platformSummary(index,filters,offset,today,size);
  return {...summary,tasks:await fetchTaskRows(PLATFORM_ADMIN_COMPANY_ID,summary.ids,true)};
}
