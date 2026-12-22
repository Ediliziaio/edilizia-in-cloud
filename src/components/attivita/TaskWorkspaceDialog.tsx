import type {ReactNode} from "react";
import {Link2, Maximize2, Minimize2} from "lucide-react";
import {Dialog, DialogContent} from "@/components/ui/dialog";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {cn} from "@/lib/utils";
import "@/components/tasks/task-editor-dialog.css";

export function TaskWorkspaceDialog({open,onOpenChange,editing=true,expanded,chat,children}:{
  open:boolean; onOpenChange:(open:boolean)=>void; editing?:boolean;
  expanded:boolean; chat:boolean; children:ReactNode;
}){
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ampiezza={editing?"spazio":"modulo"} struttura="scorrevole"
      className={cn("task-editor-dialog gap-4",editing&&"task-workspace-dialog",expanded&&"task-expanded",editing&&chat&&"task-chat-open")}>
      {children}
    </DialogContent>
  </Dialog>;
}

export function TaskWindowTools({onCopy,dialogExpanded,setExpanded,collaboration,setCollaboration}:{
  onCopy:()=>void;dialogExpanded:boolean;setExpanded:(value:boolean)=>void;
  collaboration:boolean;setCollaboration:(value:boolean)=>void;
}){
  const tr=useT();
  return <>
            <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted"
              onClick={() => onCopy()}>
              <Link2 size={15} aria-hidden />{tr("Copia link")}
            </button>
            <button type="button" className="ms-2 hidden items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-muted lg:flex" onClick={()=>setExpanded(!dialogExpanded)}>
              {dialogExpanded ? <Minimize2 size={14} aria-hidden/> : <Maximize2 size={14} aria-hidden/>}
              {dialogExpanded?tr("Riduci"):tr("Espandi")}
            </button>
            <div className="flex w-full gap-1 rounded-xl bg-muted p-1 lg:hidden">{["Dettagli","Collaborazione"].map((label,i)=><button type="button" key={label} aria-pressed={!!i===collaboration} className="min-h-11 flex-1 rounded-lg text-muted-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm aria-pressed:font-semibold" onClick={()=>setCollaboration(!!i)}>{tr(label==="Collaborazione"?"Collaborazione ·":label).replace(/ ·$/, "")}</button>)}</div>
  </>;
}
