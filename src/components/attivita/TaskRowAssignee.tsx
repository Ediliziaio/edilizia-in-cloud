import { useState } from "react";
import { Check, ChevronDown, UserRoundPlus } from "lucide-react";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { canReceiveTask } from "@/lib/attivita/recipients";
import { matchesTask } from "@/lib/attivita/workspace";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";

type Props = {
  company: string;
  current: string | null;
  name: string;
  title: string;
  onAssign: (id: string) => Promise<void>;
};

export function TaskRowAssignee({ company, current, name, title, onAssign }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [search, setSearch] = useState("");
  const staff = useCompanyStaffUsers(open ? company : undefined);
  const people = (staff.data ?? []).filter(canReceiveTask).map(p => ({
    id: p.id, label: [p.first_name, p.last_name].filter(Boolean).join(" ") || t("Utente"),
  })).filter(p => matchesTask(search, p.label));
  const label = t("Cambia assegnatario") + " · " + title;
  return <Popover modal open={open} onOpenChange={v => { setOpen(v); setSearch(""); }}>
    <PopoverTrigger asChild>
      <button type="button" disabled={pending} aria-busy={pending} aria-label={label} aria-description={name}
        className="flex min-h-9 w-full items-center gap-1.5 rounded-md px-1 text-start text-xs hover:bg-muted focus-visible:ring-2 disabled:opacity-50">
        {name ? <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
          {name.split(/\s+/).slice(0,2).map(s => s[0]).join("").toUpperCase()}
        </span> : <UserRoundPlus size={16} className="shrink-0"/>}
        <span className="truncate">{name || t("Da assegnare")}</span><ChevronDown size={12} className="ms-auto shrink-0 opacity-0 group-focus-within:opacity-60 group-hover:opacity-60"/>
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" aria-label={label} className="w-64 max-w-[calc(100vw-24px)] space-y-1 p-2">
      <Input type="search" aria-label={t("Cerca una persona")} placeholder={t("Cerca una persona…")}
        value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="max-h-60 overflow-y-auto">
        {staff.isError ? <button type="button" onClick={() => void staff.refetch()} className="p-2 text-sm">{t("Riprova")}</button>
          : staff.isPending ? <p role="status" className="p-2 text-sm">{t("Caricamento…")}</p>
          : !people.length ? <p role="status" className="p-2 text-sm">{t("Nessun risultato")}</p>
          : people.map(p => <button type="button" key={p.id} aria-pressed={current === p.id}
            className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md p-2 text-start text-sm hover:bg-muted aria-pressed:bg-primary/10"
            onClick={async () => {
              setOpen(false);
              if (p.id === current || pending) return;
              setPending(true);
              try { await onAssign(p.id); } finally { setPending(false); }
            }}>
            <span className="whitespace-normal [overflow-wrap:anywhere]">{p.label}</span>
            {current === p.id && <Check size={16}/>}
          </button>)}
      </div>
    </PopoverContent>
  </Popover>;
}
