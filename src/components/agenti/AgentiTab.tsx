import { useState } from "react";
import { Plus, Search, Bot, Phone, MessageSquare, Users, Megaphone, Loader2, AlertTriangle, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AgentCardUnified } from "./AgentCardUnified";
import { AgentCreateModal } from "./AgentCreateModal";
import {
  useUnifiedAgents,
  useDeleteUnifiedAgent,
  useUpdateUnifiedAgentStatus,
  useDuplicateUnifiedAgent,
} from "@/hooks/useUnifiedAgents";
import type { TipoAgente } from "@/types/unifiedAgent.types";
import { useNavigate } from "react-router-dom";
import { useAiAgentsBasePath } from "@/hooks/useAiAgentsBasePath";
import { centralinoHistoryHref } from "@/lib/centralinoNavigation";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { BOTTONE_NUOVO, RICERCA_BARRA, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";

const TIPO_CHIPS: { value: string; label: string; icon: typeof Bot }[] = [
  { value: "tutti", label: "Tutti", icon: Bot },
  { value: "vocale", label: "Vocale", icon: Phone },
  { value: "chat", label: "Chat", icon: MessageSquare },
  { value: "whatsapp", label: "WhatsApp", icon: MessageSquare },
  { value: "interno", label: "Interno", icon: Users },
  { value: "campagna", label: "Campagna", icon: Megaphone },
];

export function AgentiTab() {
  const t = useT();
  const [filtroTipo, setFiltroTipo] = useState("tutti");
  const [filtroStato, setFiltroStato] = useState("tutti");
  const [cerca, setCerca] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [tipoPreselezionato, setTipoPreselezionato] = useState<TipoAgente | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const navigate = useNavigate();
  // Telefono: gli agenti si guardano, si creano e si modificano da computer o tablet.
  const isMobile = useIsMobile();
  // Prefix dinamico: /azienda/agenti-ai OR /admin/marketing/agenti-ai in base
  // al contesto corrente, così le navigate non sbattono fuori dal SuperAdmin.
  const basePath = useAiAgentsBasePath();
  const { data: agenti = [], isLoading, isError, error, refetch, isFetching } = useUnifiedAgents({
    tipo: filtroTipo,
    stato: filtroStato,
    cerca,
  });
  const deleteAgent = useDeleteUnifiedAgent();
  const updateStatus = useUpdateUnifiedAgentStatus();
  const duplicateAgent = useDuplicateUnifiedAgent();

  const handleCrea = (tipo: TipoAgente | null = null) => {
    setTipoPreselezionato(tipo);
    setShowCreate(true);
  };

  const handleNavigate = (agente: { id: string; tipo: TipoAgente }) => {
    navigate(`${basePath}/${agente.id}`);
  };

  const handleNavigateConversations = (agente: { id: string; tipo: TipoAgente }) => {
    const calls = agente.tipo === "vocale" || agente.tipo === "campagna";
    navigate(basePath.startsWith("/azienda/") && calls
      ? centralinoHistoryHref(agente.id)
      : `${basePath}/${agente.id}?tab=conversazioni`);
  };

  const controlli = agenti.filter(a=>a.stato!=="archiviato").flatMap(a=>{
    const motivo=a.stato==="bozza"?"Completa la bozza":a.stato==="pausa"?"In pausa · verifica prima di riattivare":
      !a.system_prompt?.trim()?"Verifica le istruzioni":null;
    return motivo ? [{a,motivo}] : [];
  });
  return (
    // Da 768 niente px-6/py-6: il margine lo dà il layout (prima si sommava).
    <div className="max-md:py-3">
      {controlli.length>0 && !isError && <details className="mb-3 rounded-xl border border-orange-200 bg-orange-50/60 px-4 py-3 text-sm text-orange-950 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
        <summary className="cursor-pointer font-medium">{t("Da verificare")} · {controlli.length} {t("tra gli agenti visualizzati")}</summary>
        {controlli.map(({a,motivo})=><button key={a.id} onClick={()=>handleNavigate(a)} className="mt-2 flex w-full flex-wrap justify-between gap-2 border-t border-orange-200 pt-2 text-left">
          <span>{a.nome}</span><span className="font-medium">{t(motivo)} →</span>
        </button>)}
      </details>}
      <div className="mb-4 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
        <div className={cn(RICERCA_BARRA, "col-span-2 max-sm:w-full")}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label={t("Cerca per nome agente")} value={cerca} onChange={event => setCerca(event.target.value)}
            placeholder={t("Cerca agente…")} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={filtroTipo} onValueChange={setFiltroTipo}>
          <SelectTrigger className={cn(TENDINA_STATO_BARRA, "min-w-0 max-sm:w-full")} aria-label={t("Tipo agente")}><SelectValue /></SelectTrigger>
          <SelectContent>
            {TIPO_CHIPS.map(({ value, label }) => (
              <SelectItem key={value} value={value}>{value === "tutti" ? t("Tutti i tipi") : t(label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtroStato} onValueChange={setFiltroStato}>
          <SelectTrigger className={cn(TENDINA_STATO_BARRA, "min-w-0 max-sm:w-full")} aria-label={t("Stato agente")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">{t("Tutti gli stati")}</SelectItem>
            <SelectItem value="attivo">{t("Attivi")}</SelectItem>
            <SelectItem value="pausa">{t("In pausa")}</SelectItem>
            <SelectItem value="bozza">{t("Bozza")}</SelectItem>
            <SelectItem value="archiviato">{t("Archiviati")}</SelectItem>
          </SelectContent>
        </Select>
        {!isMobile && <Button size="sm" onClick={() => handleCrea()} className={cn(BOTTONE_NUOVO, "ml-auto")}>
          <Plus /> {t("Nuovo agente")}
        </Button>}
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/20 bg-destructive/5 py-16 text-center">
          <AlertTriangle className="mb-3 h-10 w-10 text-destructive" />
          <p className="text-lg font-semibold text-foreground">{t("Agenti non caricati")}</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {(error as Error)?.message || t("Non riesco a leggere gli agenti AI in questo momento.")}
          </p>
          <Button className="mt-4" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? (
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            {t("Riprova")}
          </Button>
        </div>
      ) : agenti.length === 0 && (cerca.trim() || filtroStato !== "tutti" || filtroTipo !== "tutti") ? (
        <div className="py-12 text-center">
          <p>{t("Nessun agente corrisponde ai filtri selezionati.")}</p>
          <Button variant="outline" className="mt-3" onClick={() => { setCerca(""); setFiltroStato("tutti"); setFiltroTipo("tutti"); }}>{t("Azzera filtri")}</Button>
        </div>
      ) : agenti.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 max-md:rounded-xl max-md:px-3 max-md:py-4">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 ring-1 ring-inset ring-slate-100 max-md:hidden">
            <Bot className="h-8 w-8 text-primary" />
          </div>
          <p className="text-lg font-semibold text-foreground max-md:text-[13px]">
            {filtroTipo !== "tutti"
              ? t("Nessun agente {tipo}", { tipo: t(TIPO_CHIPS.find((c) => c.value === filtroTipo)?.label ?? "").toLowerCase() })
              : t("Nessun agente creato")}
          </p>
          {isMobile ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t("si crea da computer o tablet")}</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground mt-1 text-center max-w-sm">
                {t("Crea il tuo primo agente AI per gestire conversazioni, qualificare lead e fissare appuntamenti.")}
              </p>
            </>
          )}

          {filtroTipo === "tutti" && !isMobile && (
            <div className="mt-8 w-full max-w-3xl">
              <p className="mb-2.5 text-center text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                {t("Oppure parti da un tipo")}
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {TIPO_CHIPS.filter((c) => c.value !== "tutti").map((chip) => {
                const Icon = chip.icon;
                return (
                  <button
                    key={chip.value}
                    onClick={() => handleCrea(chip.value as TipoAgente)}
                    className="flex flex-col items-center gap-2 rounded-xl border border-slate-300 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md"
                  >
                    <Icon className="h-6 w-6 text-primary" />
                    <span className="text-xs font-semibold text-slate-900">{t(chip.label)}</span>
                  </button>
                );
              })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="eic-stagger grid max-w-6xl grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {agenti.map((agente) => (
            <AgentCardUnified
              key={agente.id}
              agente={agente}
              soloLettura={isMobile}
              onClick={() => handleNavigate(agente)}
              onArchive={(id) => updateStatus.mutate({ id, stato: "archiviato" })}
              onDelete={(id) => setDeleteId(id)}
              onToggleStatus={(id, stato) => updateStatus.mutate({ id, stato })}
              onDuplicate={(id) => duplicateAgent.mutate(id)}
              onNavigateConversations={() => handleNavigateConversations(agente)}
              isToggling={updateStatus.isPending}
            />
          ))}
        </div>
      )}

      <AgentCreateModal
        open={showCreate}
        tipoPreselezionato={tipoPreselezionato}
        onClose={() => setShowCreate(false)}
        onSuccess={(id) => {
          setShowCreate(false);
          navigate(`${basePath}/${id}`);
        }}
      />

      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent className="eic-tinta">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare questo agente?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("L'agente verrà eliminato permanentemente. Questa azione non è reversibile.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteId) deleteAgent.mutate(deleteId);
                setDeleteId(null);
              }}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
