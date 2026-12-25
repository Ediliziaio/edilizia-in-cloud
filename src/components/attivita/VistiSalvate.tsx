/**
 * Viste salvate della Regia attività: un insieme di filtri con un nome.
 *
 * Prima ogni mattina si rifaceva a mano la stessa selezione ("le mie, scadute,
 * commessa X"), e al ricaricamento della pagina priorità, categoria e ricerca
 * si perdevano perché nell'indirizzo finivano solo quattro filtri su sette.
 * Una vista si può tenere per sé o condividerla con i colleghi.
 */
import { useUfficiAttivi } from "@/hooks/useUffici";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bookmark, BookmarkPlus, Trash2, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useRitornoFuoco } from "./useRitornoFuoco";
import { tendina } from "./taskViewStyles";

/** I filtri che compongono una vista. Deliberatamente piatto: finisce in jsonb. */
export interface FiltriVista {
  vista?: string;
  dal?: string;
  al?: string;
  stato?: string;
  priorita?: string;
  categoria?: string;
  fonte?: string;
  assegnatario?: string;
  ricerca?: string;
  ordina?: { col: string; dir: "asc" | "desc" } | null;
}

interface VistaSalvata {
  id: string;
  name: string;
  filters: FiltriVista;
  is_shared: boolean;
  user_id: string;
}

interface Props {
  companyId: string | null | undefined;
  userId: string | null | undefined;
  /** Filtri attualmente impostati: è quello che si salva. */
  filtriCorrenti: FiltriVista;
  /** Applica una vista scelta dall'elenco. */
  onApplica: (filtri: FiltriVista) => void;
}

function Audience({company,value,change}:{company:string;value:string;change:(s:string)=>void}){
 const t=useT();
 const ready=useQuery({queryKey:["task-view-audience",company],retry:false,queryFn:async()=>{
 const {error}=await supabase.from("task_saved_views").select("shared_profile,shared_office",{head:true}).eq("company_id",company).limit(1);
 if(error)throw error;
 return true;
 }});
 const offices=useUfficiAttivi(company);
 const {data:staff=[]}=useCompanyStaffUsers(company);
 if(!ready.data)return <p className="text-xs text-muted-foreground">{t(ready.isError?"Condivisione mirata non disponibile. La vista resta personale.":"Verifica condivisione…")}</p>;
 return <label className="block text-sm">{t("Destinatario della vista")}<select className={tendina + " mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm"} value={value} onChange={e=>change(e.target.value)}>
 <option value="">{t("Solo io")}</option><optgroup label={t("Uffici")}>{offices.data.map(o=><option key={o.id} value={"o"+o.id}>{o.nome}</option>)}</optgroup>
 <optgroup label={t("Persone")}>{staff.map(u=><option key={u.id} value={"p"+u.id}>{u.first_name} {u.last_name}</option>)}</optgroup></select></label>
}
export function VistiSalvate({ companyId, userId, filtriCorrenti, onApplica }: Props) {
  const t = useT();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [dialogAperto, setDialogAperto] = useState(false);
  const ritorno = useRitornoFuoco(dialogAperto);
  const [nome, setNome] = useState("");
  const [condivisa, setCondivisa] = useState(false);
  const [target,select]=useState("");
  const chiave = ["task-saved-views", companyId,userId];

  const { data: viste = [] } = useQuery<VistaSalvata[]>({
    queryKey: chiave,
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_saved_views")
        .select("id, name, filters, is_shared, user_id")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as VistaSalvata[];
    },
  });

  const salva = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("task_saved_views").insert({
        company_id: companyId!,
        user_id: userId!,
        name: nome.trim(),
        filters: filtriCorrenti as never,
        is_shared: condivisa,
        ...(!condivisa&&target?(target.startsWith("o")?{shared_office:target.slice(1)}:{shared_profile:target.slice(1)}):{}),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(condivisa ? t("Vista \"{nome}\" salvata e condivisa", { nome: nome.trim() }) : t("Vista \"{nome}\" salvata", { nome: nome.trim() }));
      queryClient.invalidateQueries({ queryKey: chiave });
      setDialogAperto(false);
      setNome("");
      setCondivisa(false);select("");
    },
    onError: (e: Error) => toast.error(t("Vista non salvata"), { description: e.message }),
  });

  const elimina = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("task_saved_views").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Vista eliminata"));
      queryClient.invalidateQueries({ queryKey: chiave });
    },
    onError: (e: Error) => toast.error(t("Eliminazione non riuscita"), { description: e.message }),
  });

  const chiediEElimina = async (vista: VistaSalvata) => {
    if (await confirm({ title: t("Eliminare la vista \"{nome}\"?", { nome: vista.name }), confirmLabel: t("Elimina"), variant: "destructive",
      description: t(vista.is_shared ? "Sparisce anche per i colleghi con cui è condivisa." : "I filtri salvati non si potranno recuperare.") })) elimina.mutate(vista.id);
  };

  if (!companyId || !userId) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" aria-label={t("Viste salvate")}>
            <Bookmark aria-hidden className="size-3.5" />
            {t("Viste salvate")}{viste.length > 0 && ` (${viste.length})`}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>{t("Viste salvate")}</DropdownMenuLabel>
          {viste.length === 0 && (
            <div className="px-2 py-3 text-xs text-muted-foreground">
              {t("Nessuna vista. Imposta i filtri che usi tutti i giorni e salvali qui.")}
            </div>
          )}
          {viste.map((v) => (
            <DropdownMenuItem
              key={v.id}
              className="flex items-center gap-2"
              onSelect={(e) => { e.preventDefault(); onApplica(v.filters ?? {}); toast.success(t("Vista \"{nome}\"", { nome: v.name })); }}
            >
              <span className="flex-1 truncate">{v.name}</span>
              {v.is_shared && <Users className="h-3 w-3 text-muted-foreground" aria-label={t("condivisa")} />}
              {v.user_id === userId && (
                <button
                  type="button"
                  className="tap-compact -my-1 grid size-7 place-items-center rounded text-muted-foreground hover:text-destructive"
                  aria-label={t("Elimina la vista {nome}", { nome: v.name })}
                  onClick={(e) => { e.stopPropagation(); void chiediEElimina(v); }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialogAperto(true)}>
            <BookmarkPlus className="mr-2 h-4 w-4" />
            {t("Salva i filtri di adesso")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialogAperto} onOpenChange={open=>{setDialogAperto(open);if(!open){select("");setCondivisa(false)}}}>
        <DialogContent {...ritorno} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Salva la vista")}</DialogTitle>
            <DialogDescription>
              {t("I filtri impostati adesso si riaprono con un click, anche domani.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="nome-vista">{t("Nome")}</Label>
              <Input
                id="nome-vista"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder={t("Es. Le mie scadute")}
                maxLength={60}
                onKeyDown={(e) => { if (e.key === "Enter" && nome.trim()) salva.mutate(); }}
              />
            </div>
            <div className="flex items-center justify-between rounded-md border p-3">
              <div>
                <Label htmlFor="vista-condivisa" className="text-sm">{t("Condividi con il team")}</Label>
                <p className="text-xs text-muted-foreground">{t("La vedono tutti, la modifichi solo tu.")}</p>
              </div>
              <Switch id="vista-condivisa" checked={condivisa} onCheckedChange={checked=>{setCondivisa(checked);select("")}} />
            </div>
          </div>
          {!condivisa&&companyId&&dialogAperto&&<Audience company={companyId} value={target} change={select}/>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogAperto(false)}>{t("Annulla")}</Button>
            <Button onClick={() => salva.mutate()} disabled={!nome.trim() || salva.isPending}>
              {t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
