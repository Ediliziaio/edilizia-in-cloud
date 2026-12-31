import { controllaFlusso } from "@/components/flow-builder/controlliFlusso";
import type { Grafo } from "@/components/flow-builder/grafoPassi";
import type { AutomationFlow } from "@/types/automationBuilder";
import { verificaPubblicazione } from "@/lib/automations/verificaPubblicazione";
import { GuidaModello, richiedePersona } from "./GuidaModello";
import { seedConfigDefaults } from "@/lib/flow-node-catalog";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { automazioniAuthorization } from "@/lib/authorization/commercialiAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Loader2, Power } from "lucide-react";
import { leggiAutomazione } from "@/lib/automations/fraseAutomazione";
import { FraseInRiga } from "./FraseAutomazione";
import { PrimaDiAccendere } from "./PrimaDiAccendere";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { automationTemplateInScope } from "@/lib/automationTemplateScope";
import {
  FLOW_TEMPLATES,
  TEMPLATE_CATEGORIES,
  TEMPLATES_BY_CATEGORY,
  type FlowTemplate,
} from "@/lib/flow-templates";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { OPERATIONS_CATALOG, createOperationsPreset, type OperationsCatalogEntry } from "@/lib/automations/operationsCatalog";

const nodiDelModello = (m: FlowTemplate) => m.nodes.map(n => ({ id: n.id, node_type: n.nodeType, label: n.label, config_json: n.configJson as Record<string, unknown> }));
const collegamentiDelModello = (m: FlowTemplate) => m.connections.map(c => ({ from_node_id: c.fromId, to_node_id: c.toId, label: c.label ?? null }));

interface Props {
  categoriaFiltro?: string | null;
  /** Ricerca e livello arrivano dalla barra filtri della pagina (una riga sola). */
  cerca?: string;
  livello?: string | null;
}

export function AutomazioniTemplateGallery({ categoriaFiltro, cerca = "", livello: difficoltaFiltro = null }: Props) {
  const tr = useT();
  const navigate = useNavigate();
  const routePrefix = useMarketingRoutePrefix();
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const { user } = auth;
  const permissions = usePermissions();
  const permessi = automazioniAuthorization(permissions);
  const canCreate = permessi.crea && !!companyId && auth.effectiveCompany?.id === companyId && !!user?.id && !auth.isLoading
    && !permissions.isLoading && !permissions.loadError && !!permissions.canViewMarketingAutomations
    && !permissions.solaLettura && !auth.viewAsRole && !auth.viewAsUserId;
  const authority = JSON.stringify([companyId, user?.id, auth.role, auth.viewAsRole, auth.viewAsUserId, permissions]);
  const currentAuthority = useRef("");
  useLayoutEffect(() => { currentAuthority.current = canCreate ? authority : ""; return () => { currentAuthority.current = ""; }; }, [canCreate, authority]);
  const queryClient = useQueryClient();

  const [guida, setGuida] = useState<{ modello: FlowTemplate; azienda: string } | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  // «Attiva subito» non accende al volo: prima si vede chi riceve cosa.
  const [daAccendere, setDaAccendere] = useState<FlowTemplate | null>(null);
  const frasi = useMemo(() => new Map(FLOW_TEMPLATES.map(m => [m.id, leggiAutomazione(nodiDelModello(m), collegamentiDelModello(m), tr)])), [tr]);

  // Filter templates
  const baseList = categoriaFiltro && categoriaFiltro !== "tutte"
    ? (TEMPLATES_BY_CATEGORY[categoriaFiltro] ?? [])
    : FLOW_TEMPLATES;

  const filtered = baseList.filter(t => {
    if (!automationTemplateInScope(t, companyId === PLATFORM_ADMIN_COMPANY_ID)) return false;
    if (difficoltaFiltro && t.difficolta !== difficoltaFiltro) return false;
    if (!cerca) return true;
    const q = cerca.toLowerCase();
    return t.nome.toLowerCase().includes(q) || t.descrizione.toLowerCase().includes(q);
  });

  // 07/12/2026: only the operational cases you can really create, as normal cards in their
  // category. The cases still in preparation are no longer shown here (they stay in the documents).
  const operationalEntries = companyId === PLATFORM_ADMIN_COMPANY_ID || (difficoltaFiltro && difficoltaFiltro !== "base") ? [] : OPERATIONS_CATALOG.filter(entry => {
    if (entry.availability !== "configurable") return false;
    if (categoriaFiltro && categoriaFiltro !== "tutte" && entry.category !== categoriaFiltro) return false;
    const query = cerca.trim().toLocaleLowerCase("it-IT");
    return !query || `${entry.title} ${entry.when} ${entry.proposes}`.toLocaleLowerCase("it-IT").includes(query);
  });

  // Group by category for display
  const showCategories = !categoriaFiltro || categoriaFiltro === "tutte";
  // A construction company starts from jobs and tasks: those categories first.
  const ordine = ["cantieri", "task"];
  const categorie = [...TEMPLATE_CATEGORIES].sort((a, b) => (ordine.indexOf(a.value) === -1 ? 99 : ordine.indexOf(a.value)) - (ordine.indexOf(b.value) === -1 ? 99 : ordine.indexOf(b.value)));
  const groups: { label: string; templates: FlowTemplate[]; operational: OperationsCatalogEntry[] }[] = showCategories
    ? categorie
        .map(cat => ({
          label: cat.label,
          templates: filtered.filter(t => t.categoria === cat.value),
          operational: operationalEntries.filter(e => e.category === cat.value),
        }))
        .filter(g => g.templates.length + g.operational.length > 0)
    : [{ label: '', templates: filtered, operational: operationalEntries }];

  // publish=true → "Attiva subito": il flusso nasce già PUBLISHED e operativo
  // (solo per template prontoAllUso, completi senza campi da scegliere).
  const handleUseTemplate = async (template: FlowTemplate, publish = false, initialConfig: Record<string, unknown> = {}) => {
    if (!canCreate || (publish && !permessi.attiva) || !companyId || !user?.id) {
      toast.error(tr("Creazione non disponibile con le autorizzazioni attuali."));
      return;
    }
    if (!automationTemplateInScope(template, companyId === PLATFORM_ADMIN_COMPANY_ID)) {
      toast.error(tr("Questo modello non appartiene a quest’area."));
      return;
    }

    if (Object.hasOwn(initialConfig, "operations_policy") && publish) {
      toast.error(tr("Le automazioni operative si preparano prima come bozze disattivate."));
      return;
    }
    setActivatingId(template.id);
    // Tracciato fuori dal try: se gli insert di nodi/connessioni falliscono
    // DOPO la creazione del flow, il catch lo ripulisce — prima restava una
    // bozza fantasma vuota ("0 trigger · 0 step") nella lista.
    let createdFlowId: string | null = null;
    const expectedAuthority = authority;
    const assertCurrent = () => { if (currentAuthority.current !== expectedAuthority) throw new Error("Azienda o autorizzazioni cambiate: creazione interrotta."); };
    try {
      assertCurrent();
      // 1. Create flow
      const { data: flow, error: flowErr } = await supabase
        .from("automation_flows")
        .insert({
          name: template.nome,
          company_id: companyId,
          status: "draft", // Never expose a published half-built graph to the worker.
          description: template.descrizione,
          created_by: user.id,
          // Prima la categoria del template non veniva salvata → tutti i
          // flussi finivano in "Generale" e il filtro categoria non li trovava.
          category: template.categoria || "generale",
          config_json: { ...initialConfig, template_id: template.id, template_icona: template.icona },
        } as never)
        .select("*")
        .single();

      if (flowErr || !flow) throw flowErr ?? new Error("Impossibile creare il flow");

      const flowId = (flow as any).id as string;
      createdFlowId = flowId;
      assertCurrent();

      // 2. Insert nodes
      const nodeInserts = template.nodes.map(n => ({
        id: crypto.randomUUID(),
        flow_id: flowId,
        company_id: companyId,
        node_type: n.nodeType,
        position_x: n.posX,
        position_y: n.posY,
        config_json: n.nodeType === "trigger" ? { ...seedConfigDefaults(template.triggerTipo), ...n.configJson } : n.configJson,
        label: n.label,
      }));

      // Build id mapping (template node id → real uuid)
      const idMap: Record<string, string> = {};
      template.nodes.forEach((n, i) => {
        idMap[n.id] = nodeInserts[i].id;
      });

      const { error: nodesErr } = await supabase
        .from("automation_nodes")
        .insert(nodeInserts as never[]);
      if (nodesErr) throw nodesErr;

      assertCurrent();
      // 3. Insert connections
      const connInserts = template.connections.map(c => ({
          id: crypto.randomUUID(),
          flow_id: flowId,
          company_id: companyId,
          from_node_id: idMap[c.fromId],
          to_node_id: idMap[c.toId],
          label: c.label ?? null,
        }));

      if (connInserts.length > 0) {
        const { error: connErr } = await supabase
          .from("automation_connections")
          .insert(connInserts as never[]);
        if (connErr) throw connErr;
      }

      // Il grafo è completo. Un conflitto di pubblicazione deve lasciare intatta la bozza.
      createdFlowId = null;
      assertCurrent();
      if (publish) {
        if (!template.prontoAllUso) throw new Error("Questo template richiede configurazione prima della pubblicazione");
        const graph = { nodes: nodeInserts, connections: connInserts } as unknown as Grafo;
        if (controllaFlusso(graph, tr).some(issue => issue.tipo === "errore"))
          throw new Error(tr("Apri il modello in bozza per completare i dati mancanti."));
        await verificaPubblicazione(graph.nodes, flow as unknown as AutomationFlow);
        assertCurrent();
        const { data: published, error: publishError } = await supabase.from("automation_flows")
          .update({ status: "published" }).eq("id", flowId).eq("company_id", companyId).eq("status", "draft").eq("updated_at", flow.updated_at).select("id").single();
        if (publishError || !published) throw publishError ?? new Error("Pubblicazione template non completata");
      }
      assertCurrent();
      // Senza invalidation, tornando alla lista il nuovo flusso non appariva
      // per tutto lo staleTime (5 min) e i KPI restavano al conteggio vecchio.
      void queryClient.invalidateQueries({ queryKey: ["automation-flows"] });
      void queryClient.invalidateQueries({ queryKey: ["automation-overview-stats"] });
      void queryClient.invalidateQueries({ queryKey: ["automation-node-summaries"] });
      void queryClient.invalidateQueries({ queryKey: ["automation-enrollment-counts"] });

      if (publish) {
        toast.success(tr("«{nome}» è accesa", { nome: String(template.nome ?? "") }), {
          description: tr("L'automazione è attiva: partirà al prossimo evento. Puoi modificarla quando vuoi."),
        });
      } else {
        toast.success(tr("Automazione \"{nome}\" creata: la apro per modificarla…", { nome: String(template.nome ?? "") }));
      }
      navigate(`${routePrefix}/automazioni/${flowId}`);
    } catch (err: any) {
      console.error("Errore attivazione template:", err);
      // Rollback best-effort della bozza orfana (nodi/connessioni inclusi).
      if (createdFlowId && currentAuthority.current === expectedAuthority) {
        try {
          // Creazione a metà: si toglie davvero (nodi e collegamenti vanno
          // via a cascata). Una DELETE semplice ora finirebbe nel cestino.
          await supabase.rpc("automazione_elimina_definitivamente", { p_flow_id: createdFlowId });
        } catch {
          /* best-effort: se anche il cleanup fallisce, resta la bozza ma l'utente è avvisato dall'errore */
        }
      }
      toast.error(tr("Errore nella creazione dell'automazione"));
    } finally {
      setActivatingId(null);
    }
  };

  const handleUseOperational = (id: string) => {
    if (!canCreate || !user?.id || activatingId) return;
    try {
      const preset = createOperationsPreset(id, user.id);
      void handleUseTemplate(preset.template, false, preset.initialConfig);
    } catch (error) {
      toast.error(messaggioErrore(error, tr("Bozza non disponibile.")));
    }
  };

  return (
    <div className="space-y-4">
      {/* Grouped grid */}
      {groups.map(group => (
        <div key={group.label || 'flat'} className="space-y-3">
          {group.label && (
            <h3 className="text-sm font-semibold text-foreground">
              {tr(group.label)} <span className="font-normal text-muted-foreground">{group.templates.length + group.operational.length}</span>
            </h3>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {group.operational.map(entry => (
              <div key={entry.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                <h4 className="text-sm font-semibold leading-snug">{tr(entry.title)}</h4>
                <p className="text-[13px] leading-snug text-foreground/80">{tr(entry.when)} {tr(entry.proposes)}</p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-muted-foreground" title={tr(entry.needs)}>{tr("Nasce spenta, con approvazioni")}</span>
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleUseOperational(entry.id)} disabled={activatingId !== null || !canCreate}>
                    {tr("Crea bozza disattivata")}
                  </Button>
                </div>
              </div>
            ))}
            {group.templates.map(template => {
              const isActivating = activatingId === template.id;
              const frase = frasi.get(template.id)!;
              return (
                <div key={template.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                  <h4 className="text-sm font-semibold leading-snug" title={template.descrizione}>{tr(template.nome)}</h4>
                  <FraseInRiga frase={frase} className="line-clamp-4 text-[13px] leading-snug text-foreground/80" />
                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {template.prontoAllUso ? tr("Pronto così com'è") : tr("Da completare")}
                    </span>
                    <div className="flex shrink-0 gap-1.5">
                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => companyId && richiedePersona(template) ? setGuida({ modello: template, azienda: companyId }) : void handleUseTemplate(template)} disabled={activatingId !== null || !canCreate}>
                        {isActivating && !daAccendere && <Loader2 className="animate-spin" />}{template.prontoAllUso ? tr("Personalizza") : tr("Usa e completa")}
                      </Button>
                      {template.prontoAllUso && (
                        <Button size="sm" variant="scelta" className="h-8 text-xs" onClick={() => setDaAccendere(template)} disabled={activatingId !== null || !canCreate || !permessi.attiva}>
                          <Power />{tr("Accendi")}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {guida && guida.azienda === companyId && canCreate && <GuidaModello modello={guida.modello} azienda={companyId}
        chiudi={() => setGuida(null)} crea={m => { setGuida(null); void handleUseTemplate(m); }} />}
      <PrimaDiAccendere
        aperta={!!daAccendere}
        onChiudi={() => setDaAccendere(null)}
        nome={daAccendere ? tr(daAccendere.nome) : ""}
        frase={daAccendere ? frasi.get(daAccendere.id)! : null}
        inCorso={activatingId !== null}
        onAccendi={() => { if (daAccendere) void handleUseTemplate(daAccendere, true).finally(() => setDaAccendere(null)); }}
        onModifica={() => { if (daAccendere) void handleUseTemplate(daAccendere).finally(() => setDaAccendere(null)); }}
        etichettaModifica={tr("Personalizza")}
      />

      {filtered.length === 0 && operationalEntries.length === 0 && (
        <div className="text-center py-6 text-muted-foreground text-sm">
          {tr("Nessun modello trovato")}{cerca ? tr(" per \"{cerca}\"", { cerca: String(cerca ?? "") }) : ""}.
        </div>
      )}
    </div>
  );
}
