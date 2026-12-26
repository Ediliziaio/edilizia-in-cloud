import type { SilvioPageContext } from "@/hooks/useSilvioPageContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SilvioContextBar({ context, enabled, onToggle, entityLabel, companyName }: {
  context: SilvioPageContext;
  enabled: boolean;
  onToggle: () => void;
  entityLabel?: string | null;
  companyName?: string | null;
}) {
  const t = useT();
  return <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-1.5 sm:px-4">
    <div className="min-w-0 flex-1 text-xs leading-[18px]">
      <p className={enabled ? "truncate font-medium text-slate-800" : "truncate text-slate-500"}>{enabled ? `${t("Riferimento:")} ` : `${t("Riferimento disattivato:")} `}{context.route_label}
        {entityLabel ? <span title={entityLabel}> · {entityLabel}</span> : context.entity_id && <span className="ml-1 font-mono text-[11px] text-slate-500">#{context.entity_id.slice(0, 8)}</span>}
      </p>
      <p className="truncate text-slate-500">
        {companyName && <><span>{t("Azienda: {companyName}", { companyName: String(companyName ?? "") })}</span> · </>}
        <span>{t("Per la prossima domanda. La cronologia resta invariata.")}</span>
      </p>
    </div>
    <button type="button" onClick={onToggle} aria-pressed={enabled} aria-label={enabled ? t("Non usare questa pagina come riferimento") : t("Usa questa pagina come riferimento")}
      className="tap-compact min-h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
      {enabled ? t("Disattiva") : t("Usa pagina")}
    </button>
  </div>;
}
