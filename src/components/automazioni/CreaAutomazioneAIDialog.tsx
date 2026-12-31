/**
 * CreaAutomazioneAIDialog — genera una bozza di automazione da una descrizione
 * in linguaggio naturale (audit AI 2026-06: prima il bottone "Crea tramite AI"
 * apriva solo un pannello guidato).
 *
 * Flusso: descrizione → edge function ai-genera-automazione (vincolata al
 * catalogo trigger/azioni passato dal client) → bozza flow + nodi + connessioni
 * (stesso pattern di AutomazioniTemplateGallery, con rollback su errore).
 */
import { usePermissions } from "@/hooks/usePermissions";
import { automazioniAuthorization } from "@/lib/authorization/commercialiAccess";
import { useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { seedConfigDefaults, campiObbligatoriMancanti, TRIGGER_CATALOG_ITEMS, ACTION_CATALOG_ITEMS, TRIGGER_MAP } from "@/lib/flow-node-catalog";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface GeneratedNode {
  id: string;
  nodeType: "trigger" | "action" | "delay" | "condition";
  configJson: Record<string, unknown>;
  label: string;
  posX: number;
  posY: number;
}
interface GeneratedConnection {
  fromId: string;
  toId: string;
  label?: string | null;
}

type Piano = { success: boolean; name: string; nodes: GeneratedNode[]; connections: GeneratedConnection[]; error?: string };
const ESEMPI = [
  "Quando invio un preventivo, attendi 3 giorni e se è ancora aperto crea un’attività per il commerciale",
  "Quando arriva un nuovo lead, assegnalo a un agente e crea un task di chiamata urgente",
  "Quando un preventivo viene accettato, crea l'ordine e invia email di conferma al cliente",
  "Quando una fattura scade, manda un sollecito email e crea un task di recupero crediti",
];

export function CreaAutomazioneAIDialog({ open, onOpenChange }: Props) {
  const tr = useT();
  const navigate = useNavigate();
  const routePrefix = useMarketingRoutePrefix();
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const { user } = auth;
  const permessi = usePermissions();
  const abilitato = open && companyId && user?.id && companyId === auth.effectiveCompany?.id &&
    !auth.isLoading && !auth.viewAsRole && !auth.viewAsUserId && !permessi.isLoading && !permessi.loadError &&
    !permessi.solaLettura && permessi.canViewMarketingAutomations && automazioniAuthorization(permessi).crea;
  const contesto = abilitato ? companyId + "/" + user?.id : "";
  const correnteRef = useRef("");
  useLayoutEffect(() => {
    correnteRef.current = contesto;
    return () => { correnteRef.current = ""; };
  }, [contesto]);
  const queryClient = useQueryClient();

  const [descrizione, setDescrizione] = useState("");
  const [loading, setLoading] = useState(false);

  const wa = useCompanyWhatsappLocale(companyId, open && companyId !== PLATFORM_ADMIN_COMPANY_ID);
  const locale = wa.data?.enabled === true && !wa.data.record_only;
  const [proposta, setProposta] = useState<{ azienda: string; richiesta: string; piano: Piano } | null>(null);
  const corrente = proposta && proposta.azienda === companyId ? proposta : null;
  const [revisione, setRevisione] = useState("");
  const azzera = () => { setProposta(null); setRevisione(""); setDescrizione(""); };
  const handleGenera = async (salva = false) => {
    if (!abilitato || !companyId || !user?.id) {
      toast.error(tr("Verifica l’azienda e i permessi di creazione."));
      return;
    }
    const desc = corrente ? corrente.richiesta + (revisione.trim() ? "\nModifica richiesta: " + revisione.trim() : "") : descrizione.trim();
    if (desc.length > 2000) { toast.error(tr("Accorcia la richiesta o ricomincia da una nuova descrizione.")); return; }
    if (salva && (!corrente || revisione.trim())) return;
    if (desc.length < 10) {
      toast.error(tr("Descrivi l'automazione in modo più completo"));
      return;
    }

    const verifica = () => {
      if (correnteRef.current !== contesto) throw new Error(tr("Azienda o autorizzazioni cambiate."));
    };
    setLoading(true);
    let createdFlowId: string | null = null;
    try {
      // Catalogo compatto (id+label+description) passato all'edge function:
      // l'AI può scegliere SOLO tra questi → nessuna azione inventata.
      // Gli item 'piattaforma' sono esclusi fuori dal contesto platform-admin:
      // il motore li rifiuterebbe a runtime (flusso rotto in silenzio).
      const isPlatformCtx = companyId === PLATFORM_ADMIN_COMPANY_ID;
      const triggers = TRIGGER_CATALOG_ITEMS
        .filter((t) => isPlatformCtx || t.category !== "piattaforma")
        // L'assistente non propone punti di partenza che il database non emette ancora.
        .filter((t) => !TRIGGER_MAP[t.id]?.inArrivo && (locale || t.id !== "whatsapp_locale_azienda_ricevuto"))
        .map((t) => ({ id: t.id, label: t.label, description: t.description }));
      const actions = ACTION_CATALOG_ITEMS
        .filter((a) => (locale || a.id !== "invia_whatsapp_locale_azienda") && a.kind === "action" && (isPlatformCtx || a.category !== "piattaforma"))
        .map((a) => ({ id: a.id, label: a.label, description: a.description }));

      if (!salva) {
        const { data, error } = await supabase.functions.invoke("ai-genera-automazione", {
          body: { graph_version: 2, company_id: companyId, descrizione: desc, triggers, actions,
            precedente: corrente?.piano },
        });
        if (error) {
          const info = await error.context?.json?.().catch((): null => null);
          throw new Error(info?.error || error.message);
        }
        verifica();
        const piano = data as Piano;
        if (!piano?.success || !piano.nodes?.length || !Array.isArray(piano.connections))
          throw new Error(piano?.error || tr("Generazione non riuscita"));
        setProposta({ azienda: companyId, richiesta: desc, piano });
        setRevisione("");
        return;
      }
      const result = corrente!.piano;
      if (result.nodes.some(n => n.nodeType === "trigger" ? !triggers.some(t => t.id === n.configJson.trigger_type)
        : n.nodeType === "action" && !actions.some(a => a.id === n.configJson.action_type)))
        throw new Error(tr("Una funzione della bozza non è disponibile. Aggiorna la proposta."));
      // Validazione difensiva dei nodi generati dall'AI (non bloccante: la
      // bozza si rifinisce nel builder e validateForPublish blocca comunque la
      // pubblicazione). Segnala: azioni senza action_type/item_id, email senza
      // oggetto/corpo, SMS senza testo. Campi = id italiani del catalogo
      // (oggetto/corpo/testo) con alias inglesi legacy normalizzati dall'engine.
      const hasText = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;
      const azioniDaCompletare = result.nodes.some((n) => {
        if (n.nodeType === "condition") return true;
        if (n.nodeType !== "action") return false;
        const cfg = n.configJson ?? {};
        const actionId = String(cfg.action_type ?? cfg.item_id ?? cfg.itemId ?? "");
        if (!actionId) return true; // azione senza tipo: da configurare nel builder
        if (actionId.includes("email")) {
          const hasSubject = hasText(cfg.oggetto) || hasText(cfg.email_subject) || hasText(cfg.subject);
          const hasBody = hasText(cfg.corpo) || hasText(cfg.email_body) || hasText(cfg.body);
          if (!hasSubject || !hasBody) return true;
        }
        if (actionId.includes("sms")) {
          const hasMessage = hasText(cfg.testo) || hasText(cfg.sms_body) || hasText(cfg.message);
          if (!hasMessage) return true;
        }
        return false;
      });

      // Crea bozza flow (stesso pattern dei template, con rollback su errore).
      // NB: lo status è SEMPRE "draft" — un'automazione generata dall'AI non
      // deve mai nascere già pubblicata.
      const { data: flow, error: flowErr } = await supabase
        .from("automation_flows")
        .insert({
          name: result.name || "Automazione AI",
          company_id: companyId,
          status: "draft",
          description: desc.slice(0, 280),
          created_by: user.id,
          // Categoria dal trigger scelto dall'AI (prima finiva sempre in
          // "Generale" e il filtro categoria della lista non lo trovava).
          category: TRIGGER_CATALOG_ITEMS.find((t) =>
            result.nodes?.some((n) => n.nodeType === "trigger" && (n.configJson?.item_id === t.id || n.configJson?.trigger_type === t.id)),
          )?.category ?? "generale",
          config_json: { generated_by: "ai", prompt: desc.slice(0, 500) },
        } as never)
        .select("id")
        .single();
      if (flowErr || !flow) throw flowErr ?? new Error(tr("Impossibile creare il flusso"));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const flowId = (flow as any).id as string;
      createdFlowId = flowId;
      verifica();

      const nodeInserts = result.nodes.map((n) => ({
        id: crypto.randomUUID(),
        flow_id: flowId,
        company_id: companyId,
        node_type: n.nodeType,
        position_x: n.posX,
        position_y: n.posY,
        config_json: { ...seedConfigDefaults(String(n.configJson.trigger_type ?? n.configJson.action_type ?? n.configJson.item_id)), ...n.configJson },
        label: n.label,
      }));
      const idMap: Record<string, string> = {};
      result.nodes.forEach((n, i) => { idMap[n.id] = nodeInserts[i].id; });

      const { error: nodesErr } = await supabase.from("automation_nodes").insert(nodeInserts as never[]);
      if (nodesErr) throw nodesErr;

      verifica();
      if (result.connections?.length) {
        const connInserts = result.connections
          .map((c) => ({
            id: crypto.randomUUID(),
            flow_id: flowId,
            company_id: companyId,
            from_node_id: idMap[c.fromId],
            to_node_id: idMap[c.toId],
            label: c.label ?? null,
          }))
          .filter((c) => c.from_node_id && c.to_node_id);
        if (connInserts.length !== result.connections.length) throw new Error(tr("Collegamento incompleto nella bozza."));
        if (connInserts.length) {
          const { error: connErr } = await supabase.from("automation_connections").insert(connInserts as never[]);
          if (connErr) throw connErr;
        }
      }

      createdFlowId = null;
      verifica();
      void queryClient.invalidateQueries({ queryKey: ["automation-flows"] });
      void queryClient.invalidateQueries({ queryKey: ["automation-overview-stats"] });
      void queryClient.invalidateQueries({ queryKey: ["automation-node-summaries"] });

      toast.success(tr("Bozza generata! Apro il builder per rifinirla…"));
      if (azioniDaCompletare) {
        toast.warning(tr("Completa i criteri dei bivi e i dati mancanti prima di pubblicare"));
      }
      onOpenChange(false);
      azzera();
      navigate(`${routePrefix}/automazioni/${flowId}`);
    } catch (err: unknown) {
      console.error("[CreaAutomazioneAIDialog]", err);
      if (createdFlowId && correnteRef.current === contesto) {
        try {
          // Creazione a metà: si toglie davvero (nodi e collegamenti vanno
          // via a cascata). Una DELETE semplice ora finirebbe nel cestino.
          await supabase.rpc("automazione_elimina_definitivamente", { p_flow_id: createdFlowId });
        } catch { /* best-effort */ }
      }
      // Il messaggio dell'edge function (es. carta mancante, descrizione vaga)
      // è già parlante: mostralo quando presente.
      const msg = (err as { message?: string })?.message;
      toast.error(msg && msg.length < 160 ? msg : tr("Non sono riuscito a generare l'automazione. Riprova con una descrizione più precisa."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!loading) { if (!o) azzera(); onOpenChange(o); } }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-orange-500" />
            {tr("Crea automazione con l'AI")}
          </DialogTitle>
          <DialogDescription>
            {tr("Descrivi cosa deve fare l'automazione. L’AI prepara azioni, attese e bivi. Scegli tu i criteri e i destinatari prima di pubblicare.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {corrente ? <>
            <h3 className="font-semibold">{corrente.piano.name}</h3>
            <p className="whitespace-pre-line text-sm text-muted-foreground">{corrente.richiesta}</p>
            <ol className="space-y-2 rounded-lg border p-3 text-sm" aria-live="polite">
              {corrente.piano.nodes.map((n,i)=>{
                const c=n.configJson;
                const ramo=corrente.piano.connections.find(e=>e.toId===n.id)?.label;
                const id=String(c.trigger_type ?? c.action_type ?? c.item_id);
                const dati={...seedConfigDefaults(id),...c};
                const mancanti=campiObbligatoriMancanti(id,dati).map(f=>tr(f.label));
                if(n.nodeType==="condition") mancanti.push(tr("Criterio da confermare"));
                return <li key={n.id}>
                  <strong>{i+1}. {ramo && ramo+" · "}</strong>{n.label}
                  {n.nodeType==="delay" && <span> · {String(c.delay_durata)} {String(c.delay_unita)}</span>}
                  {!!c.titolo && <p>{String(c.titolo)}</p>}
                  {!!mancanti.length && <p className="text-xs text-orange-800 dark:text-orange-200">{tr("Da completare")} · {mancanti.join(", ")}</p>}
                </li>;
              })}
            </ol>
            <Textarea value={revisione} disabled={loading} onChange={e=>setRevisione(e.target.value)}
              placeholder={tr("Cosa vuoi cambiare? Es. aspetta cinque giorni invece di tre")} aria-label={tr("Modifica la proposta")} />
            <p className="text-xs text-muted-foreground">{tr("Ogni revisione usa l’AI. Finché non salvi, il flusso non viene creato.")}</p>
          </> : <>
          <Textarea
            value={descrizione}
            onChange={(e) => setDescrizione(e.target.value)}
            placeholder={tr("Es: quando arriva un nuovo lead dal sito, assegnalo a un agente e crea un task di chiamata entro un'ora")}
            rows={4}
            maxLength={2000}
            disabled={loading}
            className="resize-none"
          />
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{tr("Esempi:")}</p>
            <div className="flex flex-col gap-1">
              {ESEMPI.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  disabled={loading}
                  onClick={() => setDescrizione(ex)}
                  className="text-left text-xs text-muted-foreground hover:text-foreground rounded border bg-muted/40 px-2 py-1 transition-colors disabled:opacity-50"
                >
                  {tr(ex)}
                </button>
              ))}
            </div>
          </div>
          </>}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => { azzera(); onOpenChange(false); }} disabled={loading}>
            {tr("Annulla")}
          </Button>
          {corrente && <Button variant="outline" disabled={loading} onClick={azzera}>{tr("Ricomincia")}</Button>}
          <Button onClick={() => void handleGenera(!!corrente && !revisione.trim())} disabled={!abilitato || loading || descrizione.trim().length < 10}>
            {loading ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1.5" />}
            {loading ? tr("Attendi…") : corrente ? revisione.trim() ? tr("Aggiorna proposta") : tr("Salva bozza") : tr("Genera proposta")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
