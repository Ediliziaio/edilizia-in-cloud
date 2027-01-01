import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { specializzazione } from "@/lib/moduli-vendita/settori";
import { isSport } from "@/lib/moduli-vendita/sportCatalog";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useRstTemplatePdf } from "@/hooks/useRistrutturazioneProgetto";
import { RistrutturazioneTemplateEditor } from "./RistrutturazioneTemplateEditor";
import type { RstTemplatePdf } from "@/types/ristrutturazione";
import { createFullRstTemplate, RST_MODULE_TITLES, type FullRstModuleId } from "@/lib/moduli-vendita/fullRstModules";
import { loadLocalRstTemplate, saveLocalRstTemplate } from "@/lib/moduli-vendita/localRstTemplates";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RstModuleTemplatePanel({ moduleId }: { moduleId: FullRstModuleId }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const { data: base, isLoading, isError } = useRstTemplatePdf();
  if (!companyId || isLoading) return <p role="status">{t("Caricamento modello Ristrutturazioni…")}</p>;
  if (isError || !base) return <p role="alert">{t("Impossibile leggere il modello aziendale. Riprova prima di preparare la copia.")}</p>;
  return <Workspace key={`${companyId}:${moduleId}`} companyId={companyId} moduleId={moduleId} base={base} />;
}
function Workspace({ companyId, moduleId, base }: { companyId: string; moduleId: FullRstModuleId; base: RstTemplatePdf }) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const settoreIntervento = SALES_AREAS.find(a => a.sourceModule === "ristrutturazione" && a.id !== "ristrutturazioni" &&
    a.interventions.some(m => m.id === moduleId));
  const [initial] = useState(() => {
    try { const record = loadLocalRstTemplate(companyId, moduleId); return { record, template: record?.template ?? createFullRstTemplate(base, moduleId), error: "" }; }
    catch (error) { return { record: null, template: null, error: String(error) }; }
  });
  const revision = useRef(initial.record?.savedAt ?? null);
  const dirtyRef = useRef(false);
  const [leaveTarget, setLeaveTarget] = useState<HTMLElement | null>(null);
  const onDirtyChange = useCallback((value: boolean) => { dirtyRef.current = value; }, []);
  useEffect(() => {
    const guard = (event: MouseEvent) => {
      const el = event.target instanceof Element ? event.target : null;
      if (el?.closest('[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]')) return;
      if (!dirtyRef.current || !el?.closest("a,button,[role=tab]") || el.closest("[data-rst-module-editor]")) return;
      const target = el.closest<HTMLElement>("a,button,[role=tab]");
      if (!target) return;
      event.preventDefault(); event.stopPropagation();
      setLeaveTarget(target);
    };
    document.addEventListener("click", guard, true);
    return () => { document.removeEventListener("click", guard, true); };
  }, []);
  const spec = specializzazione(moduleId);
  const navigate = (previous: boolean) => {
    const next = new URLSearchParams(params);
    next.delete("section");
    if (spec) next.set("area", spec.area.id);
    if (isSport(moduleId)) next.set("area", "sport");
    if (settoreIntervento) next.set("area", settoreIntervento.id);
    if (previous) next.set("edizione", "precedente");
    else { next.delete("modello"); next.delete("edizione"); }
    setParams(next);
  };
  if (!initial.template) return <p role="alert">{initial.error}</p>;
  return <section className="space-y-4">
    <AlertDialog open={!!leaveTarget} onOpenChange={open => { if (!open) setLeaveTarget(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{t("Uscire senza salvare?")}</AlertDialogTitle><AlertDialogDescription>{t("Le modifiche non salvate di questo modulo andranno perse. La copia salvata e il modello online resteranno invariati.")}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>{t("Resta nel modulo")}</AlertDialogCancel><AlertDialogAction onClick={() => { const target = leaveTarget; setLeaveTarget(null); dirtyRef.current = false; target?.click(); }}>{t("Esci senza salvare")}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <div className="flex flex-wrap justify-between gap-2"><Button variant="outline" onClick={() => navigate(false)}>{spec ? "← "+spec.area.title : isSport(moduleId) ? "← Sport" : settoreIntervento ? "← " + t(settoreIntervento.title) : t("← Moduli Ristrutturazioni")}</Button><Button variant="ghost" onClick={() => navigate(true)}>{t("Apri la bozza precedente")}</Button></div>
    <div><p className="text-xs font-semibold uppercase tracking-wider text-orange-700">{spec ? spec.area.title : isSport(moduleId) ? t("Impianto sportivo") : settoreIntervento ? t(settoreIntervento.title) : t("Area Ristrutturazioni · Modulo PDF")}</p><h2 className="text-2xl font-semibold">{RST_MODULE_TITLES[moduleId]}</h2><p className="text-sm text-muted-foreground">{t("Le pagine del modello originale, con testi e immagini dedicati a questo intervento.")}</p></div>
    <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950"><strong>{t("Modello dell'azienda.")}</strong> {import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === "1" ? t("Copia di prova. Salva modello aggiorna solo i tuoi preventivi locali. Per condividere testi e grafica usa Modifica pagine → Versioni.") : t("La squadra userà questo modello per i nuovi preventivi di questo intervento. Il modello generale e la bozza precedente restano invariati.")}</p>
    <div data-rst-module-editor><RistrutturazioneTemplateEditor embedded localModule={{ id: moduleId, template: initial.template, saved: !!initial.record, onDirtyChange,
      save: template => { revision.current = saveLocalRstTemplate(companyId, moduleId, template, revision.current).savedAt; },
    }} /></div>
  </section>;
}
