import { commercialValueVisible } from '@/lib/commercial/access';
import { useState, useMemo, useRef, useEffect, memo } from "react";
import { format } from "date-fns";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { OpportunityDetailDialog } from "./OpportunityDetailDialog";
import { LossReasonDialog } from "./LossReasonDialog";
import { DealHealthBadge } from "./DealHealthBadge";
import { azioneScaduta } from "./OpportunityStatsStrip";
import { RichiestaRipetutaBadge } from "./RichiestaRipetutaBadge";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/formatters";
import { STATUS_MAP, hashColor, inferOpportunityStatusFromStage } from "@/types/opportunities";
import type { OpportunityStage } from "@/types/opportunities";
import { useUpdateOpportunityStage, usePipelines, type RiepilogoOpportunita } from "@/hooks/useOpportunitiesData";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { GruppoFiltri, RigaMobile, SceltaFiltro } from "@/components/mobile/FiltriMobile";
import { toast } from "sonner";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// La testata e le righe virtuali condividono le stesse larghezze.
const COLONNE = [
  ["", 62], ["Nome opportunità", 256], ["Contatto", 208], ["Fase", 268],
  ["Telefono", 162], ["Prossima azione", 220], ["Scadenza azione", 148],
  ["Valore", 128], ["Stato", 110], ["Venditore", 190], ["Salute", 84],
  ["Città", 166], ["Email", 250], ["Chiusura prevista", 152], ["Etichette", 200],
  ["Fonte", 160], ["Creato il", 132], ["Aggiornato", 132],
] as const;
const griglia = { gridTemplateColumns: COLONNE.map(([, w]) => w + "px").join(" ") };
const larghezza = COLONNE.reduce((tot, [, w]) => tot + w, 0);
const riga = "grid items-center whitespace-nowrap [&>div]:min-w-0 [&>div]:px-3 [&>div]:truncate";
const fissa = "sticky z-10 flex h-full items-center bg-inherit";
const nomeFisso = cn(fissa, "border-r shadow-[3px_0_6px_-4px_rgba(15,23,42,0.22)]");
const altezzaRiga = 44;

function dataBreve(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? value + "T12:00:00" : value);
  return Number.isNaN(date.getTime()) ? "—" : format(date, "dd MMM yyyy", { locale: dateFnsCampo() });
}

interface ListProps {
  stages: OpportunityStage[];
  /** Le righe caricate finora (a pagine, dal database). */
  opportunities: any[];
  /** Conteggi per fase e totale, dal database: tutte, non solo le caricate. */
  riepilogo: RiepilogoOpportunita | null | undefined;
  isLoading?: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  /** Fase scelta nelle schede in alto su mobile: filtra sul database. */
  mobileStageId: string | null;
  onMobileStageChange: (stageId: string | null) => void;
  selectedIds: Set<string>;
  onSelect: (id: string, selected: boolean) => void;
  onSelectMany?: (ids: string[], selected: boolean) => void;
  /** «Seleziona per fase»: tutte le opportunità della fase, anche non caricate. */
  onSelectStage?: (stageId: string, selected: boolean) => void;
  canEdit?: boolean;
}

export const OpportunityListView = memo(function OpportunityListView({
  stages,
  opportunities,
  riepilogo,
  isLoading = false,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  mobileStageId,
  onMobileStageChange,
  selectedIds,
  onSelect,
  onSelectMany,
  onSelectStage,
  canEdit = true,
}: ListProps) {
  const t = useT();
  const isMobile = useIsMobile();
  const [selectedOpp, setSelectedOpp] = useState<any>(null);
  const setMobileStageId = onMobileStageChange;
  // Quick-move: opportunità per cui mostrare il selettore di fase (Sheet bottom)
  const [moveOpp, setMoveOpp] = useState<any>(null);
  // Pipeline scelta nel pannello «Sposta»: di solito quella dell'opportunità,
  // ma si può spostare in un'altra (es. da «DVS Pipeline» a «2° Fase»).
  const [movePipelineId, setMovePipelineId] = useState<string | null>(null);
  // Spostamento verso una fase persa/abbandonata: resta in sospeso finché non
  // arriva il motivo, come nel kanban (prima dalla lista si segnava persa senza
  // chiedere niente e i report dei motivi restavano vuoti).
  const [perditaInSospeso, setPerditaInSospeso] = useState<{
    opp: any; stageId: string; status: string; pipelineId: string | null;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const updateStage = useUpdateOpportunityStage();
  const { data: pipelines = [] } = usePipelines();

  const pipelineCorrente = useMemo(() => {
    if (!moveOpp) return null;
    return pipelines.find((p: any) => p.id === moveOpp.pipeline_id)
      ?? pipelines.find((p: any) => (p.marketing_pipeline_stages || []).some((s: any) => s.id === moveOpp.stage_id))
      ?? null;
  }, [moveOpp, pipelines]);

  const pipelineScelta = useMemo(
    () => pipelines.find((p: any) => p.id === (movePipelineId ?? pipelineCorrente?.id)) ?? null,
    [pipelines, movePipelineId, pipelineCorrente],
  );

  // Le fasi da mostrare: quelle della pipeline scelta. Senza pipeline caricate
  // restano quelle della pipeline aperta, come prima.
  const fasiDaMostrare = useMemo(() => {
    const dellaPipeline = (pipelineScelta?.marketing_pipeline_stages || []) as Array<{ id: string; name: string; auto_status?: string | null }>;
    return dellaPipeline.length > 0 ? dellaPipeline : stages;
  }, [pipelineScelta, stages]);

  const apriSpostamento = (opp: any) => {
    if(opp.commercial_access?.move===false)return;
    setMoveOpp(opp);
    setMovePipelineId(null);
  };

  const handleQuickMove = (targetStageId: string) => {
    if (!moveOpp || !canEdit || moveOpp.commercial_access?.move===false) return;
    const cambiaPipeline = !!pipelineScelta && !!pipelineCorrente && pipelineScelta.id !== pipelineCorrente.id;
    if (moveOpp.stage_id === targetStageId && !cambiaPipeline) {
      setMoveOpp(null);
      return;
    }
    const targetStage = fasiDaMostrare.find((s) => s.id === targetStageId);
    const nextStatus = inferOpportunityStatusFromStage(targetStage, "open");
    if (nextStatus === "lost" || nextStatus === "abandoned") {
      setPerditaInSospeso({
        opp: moveOpp,
        stageId: targetStageId,
        status: nextStatus,
        pipelineId: cambiaPipeline ? pipelineScelta.id : null,
      });
      setMoveOpp(null);
      setMovePipelineId(null);
      return;
    }
    updateStage.mutate(
      {
        id: moveOpp.id,
        stage_id: targetStageId,
        auto_status: nextStatus,
        ...(cambiaPipeline ? { pipeline_id: pipelineScelta.id } : {}),
      },
      {
        onSuccess: () => {
          toast.success(
            cambiaPipeline
              ? t("Spostata in \"{pipeline}\" — {fase}", { pipeline: pipelineScelta.name, fase: targetStage?.name ?? t("fase") })
              : t("Spostata in \"{fase}\"", { fase: targetStage?.name ?? t("fase") }),
          );
          setMoveOpp(null);
          setMovePipelineId(null);
        },
        onError: (e: Error) => toast.error(e.message),
      },
    );
  };

  const stageMap = useMemo(() => {
    const m: Record<string, string> = {};
    stages.forEach((s) => { m[s.id] = s.name; });
    return m;
  }, [stages]);

  // Su mobile la fase scelta filtra già sul database; qui resta come
  // sicurezza per la scheda appena spostata in un'altra fase.
  const mobileOpportunities = useMemo(() => {
    if (!mobileStageId) return opportunities;
    return opportunities.filter((o: any) => o.stage_id === mobileStageId);
  }, [opportunities, mobileStageId]);

  const allSelected = opportunities.length > 0 && opportunities.every((o: any) => selectedIds.has(o.id));
  const someSelected = opportunities.some((o: any) => selectedIds.has(o.id)) && !allSelected;

  const selectAllRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = selectAllRef.current;
    if (el) {
      const input = el.querySelector("input") || el;
      if (input instanceof HTMLInputElement) {
        input.indeterminate = someSelected;
      }
    }
  }, [someSelected]);

  const selectMany = (ids: string[], sel: boolean) => {
    if (onSelectMany) onSelectMany(ids, sel);
    else ids.forEach((id) => onSelect(id, sel));
  };

  const handleSelectAll = () => {
    selectMany(opportunities.map((o: any) => o.id), !allSelected);
  };

  // Conteggio e valore per fase dal database: il menu «seleziona per fase» e
  // la striscia mobile contano tutte le opportunità, non le righe caricate.
  const { stageAgg, totaleTutte } = useMemo(() => {
    const agg: Record<string, { count: number; value: number }> = {};
    for (const [faseId, v] of Object.entries(riepilogo?.per_fase ?? {})) {
      agg[faseId] = { count: v.n, value: v.valore };
    }
    return { stageAgg: agg, totaleTutte: riepilogo?.totale ?? opportunities.length };
  }, [riepilogo, opportunities.length]);

  const virtualizer = useVirtualizer({
    count: opportunities.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => altezzaRiga,
    overscan: 10,
  });

  // Scorrendo verso il fondo arrivano le righe successive.
  const righeVisibili = virtualizer.getVirtualItems();
  const ultimaRiga = righeVisibili.length > 0 ? righeVisibili[righeVisibili.length - 1].index : -1;
  useEffect(() => {
    if (isMobile || ultimaRiga < 0) return;
    if (ultimaRiga >= opportunities.length - 10 && hasMore && !isLoadingMore) onLoadMore?.();
  }, [isMobile, ultimaRiga, opportunities.length, hasMore, isLoadingMore, onLoadMore]);

  return (
    <>
      {/* ── MOBILE: righe con filtro per fase ──
          Solo su mobile (prima c'erano entrambe e una delle due nascosta dal
          CSS: su desktop centinaia di schede invisibili nella pagina).
          Il selettore nativo mostra il nome e il conteggio di ogni fase.
          Nelle righe ci sono nome, fase e
          contatto a sinistra, valore e stato a destra. Via le schede da
          quattro righe con etichette, iniziali del venditore e tag: tutto
          nella scheda che si apre col tocco. */}
      {isMobile && (
      <div className="flex flex-col gap-2">
        <GruppoFiltri>
          <SceltaFiltro
            titolo={t("Fase")}
            valore={mobileStageId ?? "all"}
            onScegli={(value) => setMobileStageId(value === "all" ? null : value)}
            scelte={[
              { value: "all", label: `Tutte (${formatCount(totaleTutte)})` },
              ...stages.map(({ id, name }) => ({ value: id, label: `${name} (${formatCount(stageAgg[id]?.count ?? 0)})` })),
            ]}
          />
        </GruppoFiltri>

        {isLoading && mobileOpportunities.length === 0 ? (
          <div className="divide-y divide-border overflow-hidden rounded-lg border bg-card" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2.5 px-3 py-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <Skeleton className="h-3.5 w-2/5" />
                  <Skeleton className="h-3 w-3/5" />
                </div>
                <Skeleton className="h-4 w-14 shrink-0" />
              </div>
            ))}
          </div>
        ) : mobileOpportunities.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-muted-foreground">
            {t("Nessuna opportunità in questa fase")}
          </p>
        ) : (
          <>
          <div className="elenco-telefono divide-y divide-border overflow-hidden rounded-lg border bg-card">
            {mobileOpportunities.map((opp: any) => {
              const contact = opp.marketing_contacts;
              const fullName = contact
                ? `${contact.first_name || ""} ${contact.last_name || ""}`.trim()
                : "";
              // Due righe con l'essenziale (segnalazione del founder, 23/11/2026): il titolo spesso è
              // «Lavoro — Cliente» e da telefono si tagliava; sopra il lavoro, sotto cliente, città e
              // da quanto è ferma (giorni dall'ultimo aggiornamento).
              const nomeIntero = opp.name || fullName || t("Senza nome");
              const separato = fullName && nomeIntero.includes(" — ") && nomeIntero.toLocaleLowerCase("it-IT").endsWith(fullName.toLocaleLowerCase("it-IT"));
              const titolo = separato ? nomeIntero.slice(0, nomeIntero.lastIndexOf(" — ")) : nomeIntero;
              const giorniFermo = opp.updated_at ? Math.floor((Date.now() - new Date(opp.updated_at).getTime()) / 86_400_000) : null;
              const statusInfo = STATUS_MAP[opp.status] || STATUS_MAP.open;
              const coloreStato =
                opp.status === "won" ? "text-green-700" : opp.status === "lost" ? "text-red-600" : "text-muted-foreground";
              return (
                <RigaMobile
                  key={opp.id}
                  onClick={() => setSelectedOpp(opp)}
                  sinistra={
                    opp.status === "open"
                      ? <DealHealthBadge opportunity={opp} compact className="shrink-0" />
                      : undefined
                  }
                  titolo={titolo}
                  sottotitolo={[
                    mobileStageId ? null : stageMap[opp.stage_id],
                    fullName && !titolo.toLocaleLowerCase("it-IT").includes(fullName.toLocaleLowerCase("it-IT")) ? fullName : null,
                    contact?.city || null,
                    giorniFermo == null ? null : giorniFermo === 0 ? "oggi" : giorniFermo === 1 ? "ieri" : `${giorniFermo} gg fa`,
                  ].filter(Boolean).join(" · ") || undefined}
                  // formatCount: punto delle migliaia anche a 4 cifre («6.800», non «6800»).
                  valore={commercialValueVisible(opp) ? (Number(opp.value) ? `€ ${formatCount(Math.round(Number(opp.value)))}` : undefined) : t("Valore riservato")}
                  stato={opp.status !== "open" ? <span className={coloreStato}>{t(statusInfo.label)}</span> : undefined}
                />
              );
            })}
          </div>
          {(hasMore || isLoadingMore) && (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full text-sm"
              disabled={isLoadingMore}
              onClick={() => onLoadMore?.()}
            >
              {isLoadingMore
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("Carico altre…")}</>
                : <>{t("Mostra altre · {n} di {totale}", { n: formatCount(mobileOpportunities.length), totale: formatCount(mobileStageId ? (stageAgg[mobileStageId]?.count ?? 0) : totaleTutte) })}</>}
            </Button>
          )}
          </>
        )}
      </div>
      )}

      {/* ── Quick-move Sheet (mobile + desktop) ── */}
      <Sheet open={moveOpp != null} onOpenChange={(v) => { if (!v) { setMoveOpp(null); setMovePipelineId(null); } }}>
        <SheetContent side="bottom" className="max-h-[70vh] flex flex-col">
          <SheetHeader>
            <SheetTitle>{t("Sposta opportunità")}</SheetTitle>
            <SheetDescription className="text-xs">
              {t("{nome} — scegli la pipeline e la fase di destinazione", { nome: moveOpp?.name ?? "" })}
            </SheetDescription>
          </SheetHeader>
          {pipelines.length > 1 && (
            <div className="mt-3 space-y-1">
              <Label className="text-xs font-medium">{t("Pipeline")}</Label>
              <Select
                value={pipelineScelta?.id ?? ""}
                onValueChange={(v) => setMovePipelineId(v)}
                disabled={updateStage.isPending}
              >
                <SelectTrigger className="h-9 text-sm"><SelectValue placeholder={t("Pipeline")} /></SelectTrigger>
                <SelectContent>
                  {pipelines.map((p: any) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}{p.id === pipelineCorrente?.id ? ` ${t("(attuale)")}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex-1 overflow-y-auto mt-3 space-y-1.5 pb-4">
            {fasiDaMostrare.map((s) => {
              const isCurrent = moveOpp?.stage_id === s.id && pipelineScelta?.id === pipelineCorrente?.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleQuickMove(s.id)}
                  disabled={updateStage.isPending}
                  className={cn(
                    "w-full flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors",
                    isCurrent
                      ? "border-primary bg-primary/5 text-primary font-semibold"
                      : "hover:bg-accent active:bg-accent",
                  )}
                >
                  <span className="text-sm">{s.name}</span>
                  {isCurrent ? (
                    <Check className="h-4 w-4 text-primary shrink-0" />
                  ) : (
                    <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      <LossReasonDialog
        key={perditaInSospeso?.opp?.id ?? "chiuso"}
        open={!!perditaInSospeso}
        titolo={perditaInSospeso?.opp?.name}
        inCorso={updateStage.isPending}
        onClose={() => setPerditaInSospeso(null)}
        onConfirm={(esito) => {
          if (!perditaInSospeso) return;
          updateStage.mutate(
            {
              id: perditaInSospeso.opp.id,
              stage_id: perditaInSospeso.stageId,
              auto_status: perditaInSospeso.status,
              ...(perditaInSospeso.pipelineId ? { pipeline_id: perditaInSospeso.pipelineId } : {}),
              perdita: esito,
            },
            {
              onSuccess: () => { toast.success(t("Opportunità segnata come persa")); setPerditaInSospeso(null); },
              onError: (e: Error) => toast.error(e.message),
            },
          );
        }}
      />

      {!isMobile && (
        <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
          <div ref={scrollRef} role="region" aria-label={t("Elenco opportunità")} tabIndex={0}
            className="min-h-0 flex-1 overflow-auto overscroll-contain focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-primary">
            <div style={{ minWidth: larghezza }}>
              <div style={griglia} className={cn(riga, "sticky top-0 z-20 h-10 border-b bg-muted text-xs font-medium text-muted-foreground")}>
                <div className={cn(fissa, "left-0 gap-0.5")}>
              <Checkbox
                aria-label={t("Seleziona le opportunità caricate")}
                ref={selectAllRef}
                checked={allSelected || (someSelected ? "indeterminate" : false)}
                onCheckedChange={handleSelectAll}
                className="h-4 w-4"
              />
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={t("Seleziona per fase")}
                      className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    <DropdownMenuLabel className="text-xs">{t("Seleziona per fase")}</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {stages.map((s) => {
                      const count = stageAgg[s.id]?.count ?? 0;
                      return (
                        <DropdownMenuItem
                          key={s.id}
                          disabled={count === 0}
                          // Tutte quelle della fase, anche le righe non ancora caricate.
                          onSelect={() => onSelectStage
                            ? onSelectStage(s.id, true)
                            : selectMany(opportunities.filter((o: any) => o.stage_id === s.id).map((o: any) => o.id), true)}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate">{s.name}</span>
                          <span className="text-muted-foreground shrink-0 tabular-nums">{formatCount(count)}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            {COLONNE.slice(1).map(([label]) => (
              <div key={label} className={cn(label === "Nome opportunità" && nomeFisso, label === "Valore" && "text-right")}
                style={label === "Nome opportunità" ? { left: COLONNE[0][1] } : undefined}>
                {t(label)}
              </div>
            ))}
          </div>
          {isLoading && opportunities.length === 0 ? (
            <div className="space-y-1 p-2" aria-busy="true">
              {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-11 w-full rounded-md" />)}
            </div>
          ) : opportunities.length === 0 ? (
            <div className="sticky left-0 w-fit px-6 text-muted-foreground py-12 text-sm">
              {t("Nessuna opportunità trovata")}
            </div>
          ) : (
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const opp = opportunities[virtualRow.index];
                const contact = opp.marketing_contacts;
                const fullName = contact
                  ? `${contact.first_name || ""} ${contact.last_name || ""}`.trim()
                  : opp.name;
                const fase = stageMap[opp.stage_id] || "—";
                const valore = commercialValueVisible(opp)
                  ? Number(opp.value) ? Number(opp.value).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" }) : "—"
                  : t("Valore riservato");

                // Venditore prima; se manca, il call center (come nella scheda kanban).
                const profile = opp.assigned_profile ?? opp.call_center_profile;
                const ownerName = profile
                  ? `${profile.first_name || ""} ${profile.last_name || ""}`.trim()
                  : null;
                const ownerInitials = profile
                  ? `${profile.first_name?.[0] || ""}${profile.last_name?.[0] || ""}`.toUpperCase()
                  : null;

                const tags: string[] = opp.tags || [];
                const statusInfo = STATUS_MAP[opp.status] || STATUS_MAP.open;
                const isSelected = selectedIds.has(opp.id);

                return (
                  <div
                    key={opp.id}
                    data-index={virtualRow.index}
                    className={cn(riga, "border-b text-[13px] cursor-pointer hover:bg-muted",
                      isSelected ? "bg-accent" : "bg-card")}
                    style={{
                      ...griglia,
                      height: altezzaRiga,
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    onClick={() => setSelectedOpp(opp)}
                  >
                    {/* Checkbox */}
                    <div className={cn(fissa, "left-0")} onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        aria-label={t("Seleziona opportunità: {displayName}", { displayName: opp.name || fullName || "—" })}
                        checked={isSelected}
                        onCheckedChange={(checked) => onSelect(opp.id, !!checked)}
                        className="h-4 w-4"
                      />
                    </div>
                    <div className={cn(nomeFisso, "gap-1.5")} style={{ left: COLONNE[0][1] }}>
                      <button type="button" className="truncate text-left font-medium hover:underline" title={opp.name || fullName}>
                        {opp.name || fullName || "—"}
                      </button>
                      <RichiestaRipetutaBadge dati={opp.richiesta_ripetuta} compatta />
                    </div>
                    {/* Contatto */}
                    <div title={fullName}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="shrink-0 h-6 w-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold"
                          style={{ backgroundColor: hashColor(fullName || "?") }}
                        >
                          {(fullName?.[0] || "?").toUpperCase()}
                        </span>
                        <span className="truncate">{fullName || "—"}</span>
                      </div>
                    </div>
                    {/* Fase — clickable per quick-move */}
                    <div title={fase} onClick={canEdit ? (e) => e.stopPropagation() : undefined}>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => apriSpostamento(opp)}
                          className="inline-flex max-w-full items-center gap-1 rounded-md border border-dashed border-primary/40 px-2 py-0.5 text-xs font-medium text-primary hover:bg-primary/5 transition-colors whitespace-nowrap"
                          title={fase + " · " + t("Sposta in un'altra fase")}
                        >
                          <span className="truncate">{fase}</span>
                          <ArrowRight className="h-3 w-3 shrink-0" />
                        </button>
                      ) : fase}
                    </div>
                    {/* Le colonne per lavorare la trattativa stanno vicino al nome: chi chiamare, cosa fare, entro quando. */}
                    <div className="tabular-nums" title={contact?.phone}>
                      {contact?.phone
                        ? <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{contact.phone}</a>
                        : "—"}
                    </div>
                    <div title={opp.next_action}>{opp.next_action || "—"}</div>
                    <div className={cn(azioneScaduta(opp) && "font-semibold text-red-600")}>{dataBreve(opp.next_action_date)}</div>
                    <div className="text-right font-medium tabular-nums" title={valore}>{valore}</div>
                    <div>
                      <Badge className={cn("text-[10px] font-medium border-0", statusInfo.className)}>
                        {t(statusInfo.label)}
                      </Badge>
                    </div>
                    {/* Venditore */}
                    <div title={ownerName ?? undefined}>
                      {ownerName ? (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="shrink-0 h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-[9px] font-bold">
                            {ownerInitials}
                          </span>
                          <span className="truncate">{ownerName}</span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                    {/* Salute */}
                    <div>
                      {opp.status === "open" ? (
                        <DealHealthBadge opportunity={opp} />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                    <div title={contact?.city}>{contact?.city || "—"}</div>
                    <div title={contact?.email}>{contact?.email || "—"}</div>
                    <div>{dataBreve(opp.expected_close_date)}</div>
                    {/* Etichette */}
                    <div title={tags.join(", ")}>
                      {tags.length > 0 ? (
                        <div className="flex items-center gap-1 min-w-0">
                          <Badge variant="secondary" className="min-w-0 text-[10px]"><span className="truncate">{tags[0]}</span></Badge>
                          {tags.length > 1 && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Badge variant="outline" className="text-[10px] cursor-default shrink-0">
                                  +{tags.length - 1}
                                </Badge>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs">
                                {tags.slice(1).join(", ")}
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                    <div title={opp.source}>{opp.source || "—"}</div>
                    <div>{dataBreve(opp.created_at)}</div>
                    <div>{dataBreve(opp.updated_at)}</div>
                  </div>
                );
              })}
            </div>
          )}
          {isLoadingMore && (
            <div className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("Carico altre…")}
            </div>
          )}
            </div>
          </div>
          {opportunities.length > 0 && (
            <div className="flex items-center gap-2 shrink-0 border-t bg-muted/20 px-3 py-1 text-[11px] text-muted-foreground tabular-nums">
              {t("{n} di {totale}", { n: formatCount(opportunities.length), totale: formatCount(totaleTutte) })}
              {hasMore && !isLoadingMore && (
                <button type="button" onClick={() => onLoadMore?.()} className="ml-2 underline-offset-2 hover:text-foreground hover:underline">
                  {t("mostra altre")}
                </button>
              )}
              <div className="ml-auto flex items-center gap-1">
                {([-1, 1] as const).map(dir => (
                  <Button key={dir} type="button" size="icon" variant="outline" className="h-7 w-8"
                    aria-label={dir < 0 ? t("Colonne precedenti") : t("Colonne successive")}
                    onClick={() => {
                      const el = scrollRef.current;
                      if (el) el.scrollBy({ left: dir * Math.max(240, el.clientWidth - COLONNE[0][1] - COLONNE[1][1] - 48), behavior: "smooth" });
                    }}>
                    {dir < 0 ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <OpportunityDetailDialog
        opportunity={selectedOpp}
        open={!!selectedOpp}
        onOpenChange={(open) => { if (!open) setSelectedOpp(null); }}
        stages={stages}
        canEdit={canEdit}
      />
    </>
  );
});
