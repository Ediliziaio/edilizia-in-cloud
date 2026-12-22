type Row = {id:string;status:string;due_date:string|null;bloccata_da_task_id:string|null};
export function phaseProgress<T extends Row>(rows:T[], today:string, stage:(r:T)=>string, done:(s:string)=>boolean, waiting:(s:string)=>boolean) {
  const phases = new Map<string,{total:number;closed:number;late:number;blockedLate:number;missing:number;last:string;next?:T}>();
  const blockers=new Map<string,number>();
  for(const row of rows){
    const key=stage(row);
    const group=phases.get(key) ?? {total:0,closed:0,late:0,blockedLate:0,missing:0,last:"",next:undefined};
    phases.set(key,group);
    group.total++;
    if(done(row.status)){group.closed++;continue}
    const date=row.due_date?.slice(0,10);
    if(!date) group.missing++;
    else {
      if(date>group.last) group.last=date;
      if(date<today) {
        group.late++;
        if(waiting(row.status)) group.blockedLate++;
      }
    }
    if(waiting(row.status)){
      const id=row.bloccata_da_task_id;
      if(id) blockers.set(id,(blockers.get(id)??0)+1);
    } else if(!group.next || (date??"9999")<(group.next.due_date??"9999").slice(0,10)) group.next=row;
  }
  return {phases, blockers:rows.filter(r=>blockers.has(r.id)&&!done(r.status)).map(row=>({row,count:blockers.get(row.id)!})).sort((a,b)=>b.count-a.count)};
}
