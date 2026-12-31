import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate, useNavigationType, useParams, useSearchParams } from "react-router-dom";
import {
  ReactFlow, Background, BackgroundVariant, Controls, MarkerType, MiniMap, Panel, useEdgesState, useNodesState,
  type Connection, type Edge, type Node, type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AlertCircle, Loader2, Plus, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { connectionCreatesCycle } from "../../../supabase/functions/_shared/automationValidation";
import { useAutomationBuilder } from "@/hooks/useAutomationBuilder";
import { useIsAdminMarketing, useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { seedConfigDefaults, type CatalogItem } from "@/lib/flow-node-catalog";
import { idVoce, leggiAutomazione, riassuntoPasso } from "@/lib/automations/fraseAutomazione";
import type { PreviewStep } from "@/lib/automationPreview";
import type { AutomationNode } from "@/types/automationBuilder";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PrimaDiAccendere } from "@/components/automazioni/PrimaDiAccendere";
import { FraseInRiga } from "@/components/automazioni/FraseAutomazione";
import { edgeTypes, nodeTypes } from "@/components/flow-builder/nodes";
import { NodeMeasureFix } from "@/components/flow-builder/NodeMeasureFix";
import { FlowAutoLayout } from "@/components/flow-builder/FlowAutoLayout";
import { computeAutoLayout } from "@/components/flow-builder/autoLayout";
import { nomeScelto, nomeVoce } from "./catalog/nomiPassi";
import { controllaFlusso } from "./controlliFlusso";
import { disegna, fondi, puntoDellArco } from "./disegnoPassi";
import { datiDellaPartenza } from "./contattoDellaPartenza";
import { FlowBuilderHeader, type BuilderTab } from "./FlowBuilderHeader";
import { FlowBuilderSidebar, type LeftPanel } from "./FlowBuilderSidebar";
import { aggiungiPartenza, duplica, inFondo, puntoDopo, inserisci, ramiSplit, siPuoSpostare, sposta, togli, type Grafo, type Punto } from "./grafoPassi";
import { TestFlowDialog } from "./TestFlowDialog";
import { WorkflowRightPanel } from "./WorkflowRightPanel";
import { WorkflowCronologia } from "./tabs/WorkflowCronologia";
import { WorkflowImpostazioni } from "./tabs/WorkflowImpostazioni";
import { WorkflowRegistro } from "./tabs/WorkflowRegistro";
import { usePermissions } from "@/hooks/usePermissions";
import { automazioniAuthorization } from "@/lib/authorization/commercialiAccess";
import { AzioneNegataAvviso } from "@/components/authorization/AzioneNegataAvviso";

const schedaDalLink = (tab: string | null): BuilderTab | null =>
  tab === "impostazioni" || tab === "cronologia" || tab === "registro" ? tab : null;

/** Chiavi che servono solo a disegnare: non finiscono mai nel passo salvato. */
const SOLO_DISEGNO = ["hasError", "hasWarning", "validationMessage", "riassunto", "onOpenCatalog", "onAddTrigger", "onAddStep", "isEmpty"];
const VISTA = { padding: 0.22, maxZoom: 1 };
const eNota = (n: AutomationNode) => idVoce(n.config_json) === "note";
const scriveInUnCampo = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));

type PannelloDestro = null | { tipo: "partenza" } | { tipo: "aggiungi"; punto: Punto | null } | { tipo: "passo"; id: string };

/** Ogni automazione ha il suo editor: passando a un'altra non resta appeso niente di quella di prima. */
export function FlowBuilderPage() {
  const { id } = useParams<{ id?: string }>();
  const prefisso = useMarketingRoutePrefix();
  const arrivo = useNavigationType();
  // Una nuova ha il suo id da subito: quando il primo salvataggio la crea cambia l'indirizzo, non l'editor aperto.
  const [prossima, setProssima] = useState(() => ({ id: crypto.randomUUID() as string, creata: false }));
  const nuova = !id || id === "nuova";
  if (id === prossima.id && !prossima.creata) setProssima({ ...prossima, creata: true });
  if (nuova && prossima.creata) {
    // Il tasto indietro dopo averla salvata: si torna all'elenco, non a un disegno vuoto che la farebbe credere persa.
    if (arrivo === "POP") return <Navigate to={`${prefisso}/automazioni`} replace />;
    setProssima({ id: crypto.randomUUID(), creata: false });
  }
  const flowId = nuova ? prossima.id : id;
  return <Editor key={flowId} flowId={flowId} nuova={nuova} />;
}

function Schermata({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh items-center justify-center bg-background p-6"><div className="flex max-w-sm flex-col items-center gap-4 text-center">{children}</div></div>;
}

function Editor({ flowId, nuova }: { flowId: string; nuova: boolean }) {
  const tr = useT();
  const automazioniConsentite = automazioniAuthorization(usePermissions());
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const prefisso = useMarketingRoutePrefix();
  const isAdmin = useIsAdminMarketing();

  const builder = useAutomationBuilder(flowId, nuova);
  const {
    flow, nodes: passi, connections: collegamenti, isLoading, isSaving, hasUnsavedChanges, canUndo, canRedo, letto, erroreLettura,
    applica, undo, redo, saveImmediate, togglePublish, effectiveCompany, user, updateFlowMutation, daCreare,
  } = builder;
  const grafo = useMemo<Grafo>(() => ({ nodes: passi, connections: collegamenti }), [passi, collegamenti]);
  const companyId = effectiveCompany?.id;
  const ctx = useMemo(() => ({ flowId, companyId: companyId ?? "" }), [flowId, companyId]);

  // «?tab=impostazioni» arriva dalla campanella «Tocca a te approvare», «?tab=registro» dagli errori dell'elenco.
  const [activeTab, setActiveTab] = useState<BuilderTab>(() => schedaDalLink(searchParams.get("tab")) ?? "builder");
  const tabLink = searchParams.get("tab") ?? "";
  const [lastTabLink, setLastTabLink] = useState(tabLink);
  if (tabLink !== lastTabLink) {
    setLastTabLink(tabLink);
    const scheda = schedaDalLink(tabLink);
    if (scheda) setActiveTab(scheda);
  }
  const requestedPanel = searchParams.get("panel") || searchParams.get("mode");
  const [leftPanel, setLeftPanel] = useState<LeftPanel>(requestedPanel === "ai" ? "ai" : "none");
  const [lastRequestedPanel, setLastRequestedPanel] = useState(requestedPanel);
  if (lastRequestedPanel !== requestedPanel) {
    setLastRequestedPanel(requestedPanel);
    if (requestedPanel === "ai") setLeftPanel("ai");
  }

  const [pannello, setPannello] = useState<PannelloDestro>(() => (nuova ? { tipo: "partenza" } : null));
  const [simulazione, setSimulazione] = useState<{ grafo: Grafo; path: PreviewStep[] }>();
  const [scarta, setScarta] = useState(false);
  const [provaAperta, setProvaAperta] = useState(false);
  const [accendiAperta, setAccendiAperta] = useState(false);
  const [uscita, setUscita] = useState(false);
  const [archivia, setArchivia] = useState(false);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance | null>(null);
  const tela = useRef<HTMLDivElement>(null);

  // ── Il disegno discende dai passi: qui si aggiungono solo misure, posizioni a schermo e selezione ──
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const scegliPartenza = useCallback(() => setPannello({ tipo: "partenza" }), []);
  const [arcoScelto, setArcoScelto] = useState<string | null>(null);
  const disegno = useMemo(
    () => (letto ? disegna(grafo, { onAddStep: setArcoScelto, onOpenCatalog: scegliPartenza }) : null),
    [letto, grafo, scegliPartenza],
  );
  // Il «+» dà solo il nome dell'arco: il punto si legge dal disegno di adesso.
  if (arcoScelto) {
    const arco = disegno?.edges.find((e) => e.id === arcoScelto);
    setArcoScelto(null);
    if (arco) setPannello({ tipo: "aggiungi", punto: puntoDellArco(grafo, arco) });
  }
  const disegnoPrima = useRef<Node[]>([]);
  useEffect(() => {
    if (!disegno) return;
    const prima = disegnoPrima.current;
    disegnoPrima.current = disegno.nodes;
    setRfNodes((ora) => fondi(ora, prima, disegno.nodes));
    setRfEdges(disegno.edges);
  }, [disegno, setRfNodes, setRfEdges]);

  const scelto = pannello?.tipo === "passo" ? disegno?.nodes.find((n) => n.id === pannello.id) ?? null : null;
  const partenze = useMemo(() => passi.filter((n) => n.node_type === "trigger"), [passi]);
  const triggerItemId = idVoce(partenze.find((n) => idVoce(n.config_json))?.config_json) ?? undefined;

  // ── Cosa manca, cosa fa ogni passo, la frase intera ──
  const errori = useMemo(() => controllaFlusso(grafo, tr), [grafo, tr]);
  const bloccanti = useMemo(() => errori.filter((e) => e.tipo === "errore"), [errori]);
  const frase = useMemo(() => leggiAutomazione(passi, collegamenti, tr), [passi, collegamenti, tr]);
  const inPiu = useMemo(() => new Map(passi.map((n) => {
    const suoi = errori.filter((e) => e.nodeId === n.id);
    const primo = suoi.find((e) => e.tipo === "errore") ?? suoi[0];
    return [n.id, { riassunto: riassuntoPasso(n, tr), hasError: primo?.tipo === "errore", hasWarning: primo?.tipo === "avviso", validationMessage: primo?.messaggio }];
  })), [passi, errori, tr]);
  const nomePasso = useCallback((id: string | null) => {
    const n = passi.find((p) => p.id === id);
    if (!n) return null;
    const voce = idVoce(n.config_json) ?? "";
    return nomeScelto(voce, n.label) ?? tr(nomeVoce(voce));
  }, [passi, tr]);

  const percorso = simulazione?.grafo === grafo ? simulazione.path : undefined;
  const sceltoId = pannello?.tipo === "passo" ? pannello.id : undefined;
  const visual = useMemo(() => {
    const perId = percorso && new Map(percorso.map((s) => [s.nodeId, s]));
    return {
      nodes: rfNodes.map((n) => {
        const passo = perId?.get(n.id);
        const colore = passo?.status === "blocked" ? "#dc2626" : passo?.status === "unverified" ? "#ea580c" : "#2563eb";
        return {
          ...n,
          selected: n.selected || n.id === sceltoId,
          ariaLabel: nomePasso(n.id) ?? undefined,
          data: inPiu.has(n.id) ? { ...n.data, ...inPiu.get(n.id) } : n.data,
          ...(perId ? { style: { ...n.style, ...(!passo || passo.status === "skipped" ? { opacity: 0.38 } : { outline: `3px solid ${colore}`, outlineOffset: 4, borderRadius: 12 }) } } : {}),
        };
      }),
      edges: !perId ? rfEdges : rfEdges.map((e) => ({
        ...e, style: { ...e.style, ...(perId.get(e.source)?.targets?.includes(e.target) ? { stroke: "#2563eb", strokeWidth: 3 } : { opacity: 0.22 }) },
      })),
    };
  }, [percorso, rfNodes, rfEdges, inPiu, sceltoId, nomePasso]);

  // Le posizioni non fanno parte della chiave: chi trascina un passo lo lascia dove vuole.
  const topologyKey = useMemo(() => JSON.stringify([
    rfNodes.filter((n) => n.type !== "note").map((n) => [n.id, n.type]).sort(),
    rfEdges.map((e) => [e.id, e.source, e.sourceHandle, e.target]).sort(),
  ]), [rfNodes, rfEdges]);
  const applyVisualLayout = useCallback((positions: Record<string, { x: number; y: number }>) => {
    setRfNodes((nds) => nds.map((n) => (positions[n.id] ? { ...n, position: positions[n.id] } : n)));
  }, [setRfNodes]);

  // ── Gesti sui passi ──
  const avviso = useRef<string | number | undefined>(undefined);
  const cambia = useCallback((g: Grafo, gesto?: string) => {
    if (avviso.current !== undefined) { toast.dismiss(avviso.current); avviso.current = undefined; }
    applica({ nodes: g.nodes, connections: g.connections }, gesto);
  }, [applica]);
  const apriPasso = useCallback((id: string) => {
    setRfNodes((nds) => nds.map((n) => (n.selected && n.id !== id ? { ...n, selected: false } : n)));
    setPannello({ tipo: "passo", id });
  }, [setRfNodes]);
  // Il pannello non deve coprire il passo che si sta compilando: se serve, il disegno si scosta quanto basta.
  const inPannello = pannello?.tipo === "passo" ? pannello.id : undefined;
  useEffect(() => {
    if (!inPannello || !flowInstance) return;
    const attesa = window.setTimeout(() => {
      const scheda = tela.current?.querySelector(`.react-flow__node[data-id="${CSS.escape(inPannello)}"]`)?.getBoundingClientRect();
      const lato = document.getElementById("pannello-passo")?.getBoundingClientRect();
      const area = tela.current?.getBoundingClientRect();
      if (!scheda?.width || !lato || !area) return;
      const destra = Math.min(area.right, lato.left) - 16;
      const manca = scheda.right > destra ? destra - scheda.right : scheda.left < area.left + 16 ? area.left + 16 - scheda.left : 0;
      const v = flowInstance.getViewport();
      if (manca) void flowInstance.setViewport({ ...v, x: v.x + manca }, { duration: 200 });
    }, 80);
    return () => window.clearTimeout(attesa);
  }, [inPannello, flowInstance]);
  const vaiAlPasso = useCallback((id: string) => {
    setActiveTab("builder");
    apriPasso(id);
    void flowInstance?.fitView({ nodes: [{ id }], duration: 300, maxZoom: 1, padding: 0.8 });
  }, [apriPasso, flowInstance]);

  const aggiungi = useCallback((item: CatalogItem, punto: Punto | null, dove?: { x: number; y: number }) => {
    if (!companyId || !user) { toast.error(tr("L'automazione non è ancora pronta: riprova fra un attimo.")); return; }
    const adesso = new Date().toISOString();
    const config: Record<string, unknown> = { item_id: item.id, ...datiDellaPartenza(item.id, triggerItemId), ...seedConfigDefaults(item.id) };
    if (item.kind === "note") config.note_text = "";
    const nuovo: AutomationNode = {
      id: crypto.randomUUID(), flow_id: flowId, company_id: companyId,
      node_type: ["trigger", "condition", "delay", "goal", "split"].includes(item.kind) ? item.kind as AutomationNode["node_type"] : "action",
      position_x: Math.round(dove?.x ?? 300), position_y: Math.round(dove?.y ?? 80),
      config_json: config, label: item.label, created_at: adesso, updated_at: adesso,
    };
    if (item.kind === "note") cambia({ ...grafo, nodes: [...grafo.nodes, nuovo] });
    else if (item.kind === "trigger") cambia(aggiungiPartenza(grafo, nuovo, ctx));
    else cambia(inserisci(grafo, punto ?? inFondo(grafo), nuovo, ctx));
    apriPasso(nuovo.id);
  }, [flowId, companyId, user, triggerItemId, grafo, ctx, cambia, apriPasso, tr]);

  const aggiornaPasso = useCallback((id: string, dati: Record<string, any>) => {
    const pulito = Object.fromEntries(Object.entries(dati).filter(([k]) => !SOLO_DISEGNO.includes(k)));
    const prima = passi.find((n) => n.id === id);
    if (!prima) return;
    const config = prima.config_json ?? {};
    const toccati = Object.keys(pulito).filter((k) => pulito[k] !== (k === "label" ? prima.label : config[k]) && !["itemId", "nodeType", "dbNodeId"].includes(k));
    cambia({
      ...grafo,
      nodes: passi.map((n) => (n.id === id ? { ...n, config_json: { item_id: pulito.itemId, ...pulito }, label: pulito.label ?? null } : n)),
    }, `${id}:${toccati.join()}`);
  }, [grafo, passi, cambia]);

  const elimina = useCallback((ids: string[]) => {
    const veri = ids.filter((id) => passi.some((n) => n.id === id));
    if (!veri.length) return;
    let staccati = 0;
    let g: Grafo = grafo;
    for (const id of veri) { const r = togli(g, id, ctx); staccati += r.staccati; g = r; }
    cambia(g);
    setPannello(null);
    avviso.current = toast(veri.length > 1 ? tr("{n} passi eliminati", { n: veri.length }) : tr("Passo eliminato"), {
      description: staccati ? tr("Aveva più strade: i passi che stavano sotto sono rimasti staccati. Collegali dove servono.") : undefined,
      action: { label: tr("Annulla"), onClick: () => undo() },
      duration: 8000,
    });
  }, [passi, grafo, ctx, cambia, undo, tr]);

  // Canc e Backspace passano dagli stessi gesti del pannello: il disegno si aggiorna di conseguenza.
  const primaDiEliminare = useCallback(async ({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) => {
    if (nodes.length) elimina(nodes.map((n) => n.id));
    else {
      const via = new Set(edges.map((e) => e.id));
      if (collegamenti.some((c) => via.has(c.id))) cambia({ ...grafo, connections: collegamenti.filter((c) => !via.has(c.id)) });
    }
    return false;
  }, [elimina, collegamenti, grafo, cambia]);

  const collega = useCallback(({ source, target, sourceHandle }: Connection) => {
    const da = passi.find((n) => n.id === source), a = passi.find((n) => n.id === target);
    if (!da || !a || da === a || eNota(da) || eNota(a)) return;
    if (a.node_type === "trigger") { toast.error(tr("Niente può stare prima della partenza.")); return; }
    if (connectionCreatesCycle(collegamenti.map((c) => ({ source: c.from_node_id, target: c.to_node_id })), da.id, a.id)) {
      toast.error(tr("Questo collegamento tornerebbe a un passo precedente e ripeterebbe le azioni."));
      return;
    }
    const ramo = /^split_(\d)$/.exec(sourceHandle ?? "")?.[1];
    const etichetta = sourceHandle === "yes" ? "Sì" : sourceHandle === "no" ? "No" : ramo ? ramiSplit(da.config_json)[Number(ramo)] ?? null : null;
    if (collegamenti.some((c) => c.from_node_id === da.id && c.to_node_id === a.id && (c.label ?? null) === etichetta)) return;
    cambia({ ...grafo, connections: [...collegamenti, { id: crypto.randomUUID(), ...{ flow_id: ctx.flowId, company_id: ctx.companyId }, from_node_id: da.id, to_node_id: a.id, label: etichetta, created_at: new Date().toISOString() }] });
  }, [passi, collegamenti, grafo, ctx, cambia, tr]);

  const spostaA = useCallback((posizioni: Record<string, { x: number; y: number }>) => {
    const nodes = passi.map((n) => {
      const p = posizioni[n.id];
      const x = p ? Math.round(p.x) : n.position_x, y = p ? Math.round(p.y) : n.position_y;
      return x === n.position_x && y === n.position_y ? n : { ...n, position_x: x, position_y: y };
    });
    // «Fine» si trascina ma non si salva: muoverlo non lascia modifiche da salvare.
    if (nodes.some((n, i) => n !== passi[i])) cambia({ ...grafo, nodes });
  }, [grafo, passi, cambia]);

  const riordina = () => {
    const { positions, movedCount } = computeAutoLayout(rfNodes, rfEdges);
    // Niente da muovere: il flusso non diventa «da salvare» per un riordino che non sposta niente.
    if (movedCount) { applyVisualLayout(positions); spostaA(positions); }
    window.setTimeout(() => { void flowInstance?.fitView({ ...VISTA, duration: 240 }); }, 60);
    toast.success(movedCount ? tr("Passi rimessi in fila") : tr("I passi sono già in fila"));
  };

  // Il primo salvataggio l'ha creata: l'indirizzo diventa il suo e l'editor resta com'è.
  useEffect(() => {
    if (nuova && !daCreare) navigate(`${prefisso}/automazioni/${flowId}`, { replace: true });
  }, [nuova, daCreare, flowId, navigate, prefisso]);

  // ── Uscire senza perdere niente ──
  // Il tasto indietro del browser: una voce di cronologia in più fa da fermo finché ci sono modifiche.
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const ferma = () => { if (!window.history.state?.fermo) window.history.pushState({ ...window.history.state, fermo: true }, "", window.location.href); };
    ferma();
    const indietro = () => { ferma(); setUscita(true); };
    window.addEventListener("popstate", indietro);
    return () => window.removeEventListener("popstate", indietro);
  }, [hasUnsavedChanges]);

  // ── Tastiera: dentro un campo, Ctrl+Z resta quello del campo ──
  useEffect(() => {
    const premuto = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const tasto = e.key.toLowerCase();
      if (tasto === "s") { e.preventDefault(); if (hasUnsavedChanges) void saveImmediate(); return; }
      if (scriveInUnCampo(e)) return;
      if (tasto === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (tasto === "y" || tasto === "z") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", premuto);
    return () => window.removeEventListener("keydown", premuto);
  }, [undo, redo, saveImmediate, hasUnsavedChanges]);

  const { data: enrollmentCount = 0 } = useQuery({
    queryKey: ["flow-enrollment-count", flowId],
    queryFn: async () => {
      const { count } = await (supabase as any).from("automation_enrollments").select("id", { count: "exact", head: true }).eq("flow_id", flowId!);
      return count ?? 0;
    },
    enabled: !daCreare,
    refetchInterval: activeTab === "cronologia" ? false : 30000,
  });

  if (!effectiveCompany && !isLoading) {
    return (
      <Schermata>
        <AlertCircle className="h-10 w-10 text-warning" />
        <p className="text-sm font-medium text-foreground">{tr("Seleziona un'azienda")}</p>
        <p className="text-xs text-muted-foreground">{tr("Per utilizzare il builder delle automazioni devi prima selezionare un'azienda dal selettore in alto.")}</p>
        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>{tr("Torna indietro")}</Button>
      </Schermata>
    );
  }
  if (erroreLettura || (!isLoading && !flow)) {
    return (
      <Schermata>
        <AlertCircle className="h-10 w-10 text-destructive" />
        <p role="alert" className="text-sm text-muted-foreground">{tr("Non sono riuscito a leggere questa automazione.")}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate(`${prefisso}/automazioni`)}>{tr("Torna ai flussi")}</Button>
          {erroreLettura && <Button size="sm" onClick={() => void builder.rileggi()}>{tr("Riprova")}</Button>}
        </div>
      </Schermata>
    );
  }
  if (isLoading || !letto) return <Schermata><Loader2 aria-label={tr("Caricamento…")} className="h-8 w-8 animate-spin text-muted-foreground" /></Schermata>;

  const punto = pannello?.tipo === "aggiungi" ? pannello.punto ?? inFondo(grafo) : null;
  const primaDelPunto = nomePasso(punto?.da ?? null);
  const dove = !primaDelPunto ? undefined
    : punto?.etichetta ? tr("Dopo «{passo}», strada {strada}", { passo: primaDelPunto, strada: punto.etichetta }) : tr("Dopo «{passo}»", { passo: primaDelPunto });
  const accesa = flow?.status === "published";
  // Note, versioni, impostazioni e registri esistono solo per un'automazione già salvata.
  const salvata = daCreare ? undefined : flowId;
  const avvisi = errori.filter((e) => e.tipo === "avviso");

  return (
    <div className="flex h-dvh flex-col bg-background">
      <FlowBuilderHeader
        flow={flow}
        nuova={daCreare}
        isSaving={isSaving}
        hasUnsavedChanges={hasUnsavedChanges}
        canUndo={canUndo}
        canRedo={canRedo}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onPublishDraft={() => setAccendiAperta(true)}
        onSave={() => void saveImmediate()}
        onUndo={undo}
        onRedo={redo}
        onTogglePublish={() => (accesa ? void togglePublish() : setAccendiAperta(true))}
        onUpdateName={(name) => updateFlowMutation.mutate({ name })}
        onArchive={() => setArchivia(true)}
        onTest={() => setProvaAperta(true)}
        onBack={() => (hasUnsavedChanges ? setUscita(true) : navigate(`${prefisso}/automazioni`))}
        tabBadges={{ cronologia: enrollmentCount || undefined }}
      />

      {flow?.draft_graph && <div className="flex items-center justify-between gap-2 border-b bg-muted px-4 py-1 text-xs">
        <span>{accesa ? tr("Stai modificando la bozza. La versione attiva continua a lavorare.") : tr("Bozza non pubblicata. Accendendo il flusso pubblicherai questi passi.")}</span>
        <Button size="sm" variant="ghost" disabled={hasUnsavedChanges || isSaving || builder.scartaBozza.isPending}
          onClick={() => setScarta(true)}>{tr("Scarta bozza")}</Button>
      </div>}
      <AlertDialog open={scarta} onOpenChange={setScarta}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Scartare la bozza salvata?")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Perderai le modifiche alla bozza. I passi della versione precedente e lo stato dell’automazione resteranno invariati.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => { setScarta(false); builder.scartaBozza.mutate(); }}>{tr("Scarta bozza")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* La stessa frase dell'elenco, intera, che segue i passi mentre si disegna. */}
      <p aria-live="polite" className="max-h-24 shrink-0 overflow-y-auto border-b bg-card px-4 py-2 text-sm leading-6">
        {passi.length ? <FraseInRiga frase={frase} /> : <span className="text-muted-foreground">{tr("Scegli da cosa parte: qui leggerai a parole cosa farà.")}</span>}
      </p>

      <PrimaDiAccendere
        aperta={accendiAperta}
        onChiudi={() => setAccendiAperta(false)}
        nome={flow?.name ?? ""}
        frase={frase}
        mancano={bloccanti.map((e) => `${e.nodeLabel}: ${e.messaggio}`)}
        controlli={avvisi.length ? (
          <ul className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
            {avvisi.map((e, i) => <li key={i}>{e.nodeId ? `${e.nodeLabel}: ` : ""}{e.messaggio}</li>)}
          </ul>
        ) : undefined}
        etichettaModifica={bloccanti.length ? tr("Vai a completare") : tr("Torna a modificare")}
        onModifica={() => {
          setAccendiAperta(false);
          if (!bloccanti.length) return;
          setLeftPanel("errors");
          const primo = bloccanti.find((e) => e.nodeId);
          if (primo) vaiAlPasso(primo.nodeId);
          else setPannello(partenze.length ? { tipo: "aggiungi", punto: null } : { tipo: "partenza" });
        }}
        onProva={() => { setAccendiAperta(false); setProvaAperta(true); }}
        modificaAttiva={accesa}
        onAccendi={() => { setAccendiAperta(false); void togglePublish(accesa); }}
      />

      <TestFlowDialog
        open={provaAperta}
        onShowPath={(path) => { setActiveTab("builder"); setPannello(null); setSimulazione({ grafo, path }); void flowInstance?.fitView({ padding: 0.2, duration: 200 }); }}
        onClose={() => setProvaAperta(false)}
        flow={flow}
        companyId={companyId}
        nodes={disegno?.nodes ?? []}
        edges={disegno?.edges ?? []}
      />

      <AlertDialog open={uscita} onOpenChange={setUscita}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Ci sono modifiche da salvare")}</AlertDialogTitle>
            <AlertDialogDescription>{accesa
              ? tr("L'automazione è accesa e lavora ancora com'era prima delle ultime modifiche.")
              : tr("Se esci senza salvare, le ultime modifiche si perdono.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Resta qui")}</AlertDialogCancel>
            <Button variant="outline" onClick={() => navigate(`${prefisso}/automazioni`)}>{tr("Esci senza salvare")}</Button>
            <Button disabled={isSaving} onClick={async () => { if (await saveImmediate()) navigate(`${prefisso}/automazioni`); else setUscita(false); }}>{tr("Salva ed esci")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={archivia} onOpenChange={setArchivia}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Archiviare questa automazione?")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Smette di partire per i casi nuovi e passa fra quelle archiviate. I passi e la cronologia restano.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <Button onClick={() => { setArchivia(false); updateFlowMutation.mutate({ status: "archived" }, { onSuccess: () => { toast.success(tr("Automazione archiviata")); } }); }}>{tr("Archivia")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {activeTab === "builder" && (
          <FlowBuilderSidebar activePanel={leftPanel} onPanelChange={setLeftPanel} flowId={salvata} companyId={companyId} nodes={disegno?.nodes ?? []}
            onFocusNode={vaiAlPasso} errors={errori} onVersionRestored={builder.applyRestoredGraph} isSaving={isSaving} />
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeTab === "builder" && (
            <div
              className="relative flex-1"
              ref={tela}
              onKeyDown={(e) => {
                // Con Tab si passa da un passo all'altro, con Invio si apre.
                const id = e.key === "Enter" && e.target instanceof HTMLElement && e.target.classList.contains("react-flow__node") ? e.target.dataset.id : undefined;
                if (id && passi.some((n) => n.id === id)) apriPasso(id);
              }}
            >
              {percorso && (
                <div role="status" className="absolute left-1/2 top-3 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-background px-3 py-2 text-xs shadow">
                  <span className="font-medium">{tr("Percorso della prova")}</span>
                  <span className="text-blue-600 dark:text-blue-400">{tr("Lo farebbe")}</span>
                  <span className="text-orange-700 dark:text-orange-400">{tr("Dipende dai dati veri")}</span>
                  <span className="text-destructive">{tr("Da correggere")}</span>
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setSimulazione(undefined)}>{tr("Chiudi la prova")}</Button>
                </div>
              )}
              <ReactFlow
                nodes={visual.nodes}
                edges={visual.edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={collega}
                onBeforeDelete={primaDiEliminare}
                onInit={setFlowInstance}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}
                onDrop={(e) => {
                  e.preventDefault();
                  const dati = e.dataTransfer.getData("application/flow-node");
                  if (dati && flowInstance) aggiungi(JSON.parse(dati) as CatalogItem, punto, flowInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
                }}
                onNodeDragStop={(_, __, mossi) => spostaA(Object.fromEntries(mossi.map((n) => [n.id, n.position])))}
                onNodeClick={(_, n) => { if (n.data?.isEmpty) scegliPartenza(); else if (n.type !== "end") apriPasso(n.id); }}
                onPaneClick={() => { if (pannello?.tipo === "passo") setPannello(null); }}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                defaultEdgeOptions={{ type: "addStep", style: { stroke: "#64748b", strokeWidth: 2 }, markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "#64748b" } }}
                fitView
                fitViewOptions={VISTA}
                deleteKeyCode={["Backspace", "Delete"]}
                ariaLabelConfig={{
                  "controls.ariaLabel": tr("Vista del disegno"), "controls.zoomIn.ariaLabel": tr("Ingrandisci"), "controls.zoomOut.ariaLabel": tr("Rimpicciolisci"),
                  "controls.fitView.ariaLabel": tr("Mostra tutto"),
                  "node.a11yDescription.default": tr("Premi Invio per aprire il passo, Canc per eliminarlo."), "node.a11yDescription.keyboardDisabled": tr("Premi Invio per aprire il passo, Canc per eliminarlo."),
                  "edge.a11yDescription.default": tr("Premi Canc per togliere il collegamento."),
                }}
                className="bg-muted/30"
                // I comandi del disegno seguono il tema dell'app: da soli resterebbero bianchi anche nel tema scuro.
                style={{
                  "--xy-controls-button-background-color": "hsl(var(--background))", "--xy-controls-button-background-color-hover": "hsl(var(--muted))",
                  "--xy-controls-button-color": "hsl(var(--foreground))", "--xy-controls-button-color-hover": "hsl(var(--foreground))",
                  "--xy-controls-button-border-color": "hsl(var(--border))", "--xy-attribution-background-color": "transparent",
                } as CSSProperties}
              >
                {/* Forza la misurazione dei passi: senza, su React 19 le linee non vengono disegnate. */}
                <NodeMeasureFix />
                <FlowAutoLayout topologyKey={topologyKey} onLayout={applyVisualLayout} />
                <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
                <Controls showInteractive={false} fitViewOptions={VISTA} />
                <Panel position="top-left" className="flex gap-1.5">
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs shadow-sm" onClick={() => setPannello(partenze.length ? { tipo: "aggiungi", punto: null } : { tipo: "partenza" })}>
                    <Plus className="h-4 w-4" />{partenze.length ? tr("Aggiungi un passo") : tr("Scegli da cosa parte")}
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs shadow-sm" onClick={riordina} title={tr("Rimette i passi in fila, dall'alto in basso, partendo dall'inizio")}>
                    <Wand2 className="h-4 w-4" />{tr("Metti in fila")}
                  </Button>
                </Panel>
                {passi.length > 6 && <MiniMap nodeStrokeWidth={3} className="!border-border !bg-background max-lg:!hidden" maskColor="hsl(var(--muted) / 0.5)" ariaLabel={tr("Mappa del disegno")} />}
              </ReactFlow>
            </div>
          )}
          {activeTab === "impostazioni" && <WorkflowImpostazioni flowId={salvata} />}
          {activeTab === "cronologia" && (automazioniConsentite.esecuzioni ? <WorkflowCronologia flowId={salvata} /> : <AzioneNegataAvviso titolo={tr("Cronologia esecuzioni")} />)}
          {activeTab === "registro" && <WorkflowRegistro flowId={salvata} />}
        </div>

        {activeTab === "builder" && pannello && (pannello.tipo !== "passo" || scelto) && (
          <WorkflowRightPanel
            flowId={flowId}
            mode={pannello.tipo === "passo" ? "config" : "catalog"}
            catalogContext={pannello.tipo === "partenza" ? "trigger" : "action"}
            dove={dove}
            selectedNode={scelto}
            onUpdateData={aggiornaPasso}
            onDelete={(id) => elimina([id])}
            onDuplicate={scelto && duplica(grafo, scelto.id, ctx) ? (id) => { const r = duplica(grafo, id, ctx); if (r) { cambia(r); apriPasso(r.nuovo); } } : undefined}
            onMoveUp={scelto && siPuoSpostare(grafo, scelto.id, "su") ? (id) => { const r = sposta(grafo, id, "su"); if (r) cambia(r); } : undefined}
            onMoveDown={scelto && siPuoSpostare(grafo, scelto.id, "giu") ? (id) => { const r = sposta(grafo, id, "giu"); if (r) cambia(r); } : undefined}
            onAddAfter={(id) => setPannello({ tipo: "aggiungi", punto: puntoDopo(grafo, id) })}
            onClose={() => setPannello(null)}
            onSelectItem={(item) => aggiungi(item, punto)}
            problemi={scelto ? errori.filter((e) => e.nodeId === scelto.id) : []}
            companyId={companyId}
            triggerItemId={triggerItemId}
            isAdmin={isAdmin}
          />
        )}
      </div>
    </div>
  );
}
