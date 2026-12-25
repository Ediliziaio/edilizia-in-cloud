import { AlertCircle, AlertTriangle, CheckCircle, ChevronRight } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface WorkflowError {
  nodeId: string;
  nodeLabel: string;
  tipo: "errore" | "avviso";
  messaggio: string;
  /** Un campo vuoto: il pannello del passo lo dice già sotto al campo. */
  mancante?: boolean;
}

/** Cosa manca, passo per passo: un clic porta al passo. */
export function WorkflowErrorsPanel({ errors, onFocusNode }: { errors: WorkflowError[]; onFocusNode?: (id: string) => void }) {
  const t = useT();
  if (!errors.length) {
    return (
      <p className="flex gap-2 p-4 text-sm"><CheckCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t("Non manca niente: si può accendere.")}</p>
    );
  }
  const ordinati = [...errors].sort((a, b) => Number(a.tipo === "avviso") - Number(b.tipo === "avviso"));
  const blocca = errors.some((e) => e.tipo === "errore");
  return (
    <div className="flex-1 overflow-y-auto">
      <p className="px-4 pb-1 pt-3 text-xs text-muted-foreground">{blocca ? t("Da sistemare prima di accendere.") : t("Si può accendere. Queste cose sono da controllare.")}</p>
      <ul className="divide-y">
        {ordinati.map((e, i) => {
          const Icona = e.tipo === "errore" ? AlertCircle : AlertTriangle;
          const riga = (
            <>
              <Icona aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${e.tipo === "errore" ? "text-destructive" : "text-orange-600"}`} />
              <span className="min-w-0 flex-1 break-words"><span className="block text-sm font-medium">{e.nodeLabel}</span><span className="block text-xs text-muted-foreground">{e.messaggio}</span></span>
            </>
          );
          return (
            <li key={i}>
              {e.nodeId && onFocusNode ? (
                <button type="button" onClick={() => onFocusNode(e.nodeId)} className="flex w-full gap-2 px-4 py-2.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  {riga}<ChevronRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              ) : <div className="flex gap-2 px-4 py-2.5">{riga}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
