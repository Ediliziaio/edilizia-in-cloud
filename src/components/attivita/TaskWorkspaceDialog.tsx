import {useState,type ReactNode} from "react";
import {Link2, Maximize2, Minimize2} from "lucide-react";
import {Dialog, DialogContent} from "@/components/ui/dialog";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {cn} from "@/lib/utils";
import {useRitornoFuoco} from "./useRitornoFuoco";
import "@/components/tasks/task-editor-dialog.css";

export function TaskWorkspaceDialog({open,onOpenChange,editing=true,create,expanded,chat,closed,children}:{
  /** Creazione nella pagina Attività: il contenuto porta i propri margini. */
  create?:boolean; closed?:boolean; open:boolean; onOpenChange:(open:boolean)=>void; editing?:boolean;
  expanded:boolean; chat:boolean; children:ReactNode;
}){
  const ritorno=useRitornoFuoco(open);
  // La scheda che prende il posto della sua sagoma non rifà l'animazione: sembrerebbe chiudersi e riaprirsi.
  const [subito]=useState(()=>!!document.querySelector("[data-scheda-attesa]"));
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent {...ritorno} overlayClassName={subito?"data-[state=open]:!animate-none":undefined} ampiezza={editing?"spazio":"modulo"} struttura="scorrevole"
      className={cn("task-editor-dialog gap-4",editing?"task-workspace-dialog":create&&"task-create-dialog",expanded&&"task-expanded",editing&&chat&&"task-chat-open",editing&&closed&&"task-panel-closed",subito&&"data-[state=open]:!animate-none")}>
      {children}
    </DialogContent>
  </Dialog>;
}

export function TaskWindowTools({onCopy,menu,dialogExpanded,setExpanded,collaboration,setCollaboration}:{
  onCopy:()=>void;menu?:ReactNode;dialogExpanded:boolean;setExpanded:(value:boolean)=>void;
  collaboration:boolean;setCollaboration:(value:boolean)=>void;
}){
  const tr=useT();
  return <>
            <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted"
              onClick={() => onCopy()}>
              <Link2 size={16} aria-hidden /><span className="max-sm:sr-only">{tr("Copia link")}</span>
            </button>
            {menu}
            <button type="button" aria-label={dialogExpanded?tr("Riduci"):tr("Espandi")} title={dialogExpanded?tr("Riduci"):tr("Espandi")}
              className="hidden size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted lg:grid" onClick={()=>setExpanded(!dialogExpanded)}>
              {dialogExpanded ? <Minimize2 size={16} aria-hidden/> : <Maximize2 size={16} aria-hidden/>}
            </button>
            <div className="task-tabs flex gap-1 rounded-xl bg-muted p-1 lg:hidden">{["Dettagli","Collaborazione"].map((label,i)=><button type="button" key={label} aria-pressed={!!i===collaboration} className="min-h-11 flex-1 rounded-lg text-muted-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm aria-pressed:font-semibold" onClick={()=>setCollaboration(!!i)}>{tr(label==="Collaborazione"?"Collaborazione ·":label).replace(/ ·$/, "")}</button>)}</div>
  </>;
}
