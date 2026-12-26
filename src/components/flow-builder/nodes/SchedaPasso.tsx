import type { ReactNode } from "react";
import { createElement } from "react";
import { Handle, Position } from "@xyflow/react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { getCatalogItem, type FlowNodeKind } from "@/lib/flow-node-catalog";
import { nomeScelto, nomeVoce } from "@/components/flow-builder/catalog/nomiPassi";
import { getNodeColors } from "./nodeStyles";
import { getNodeIcon } from "./nodeIcons";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export const PUNTO = "!h-3 !w-3 !border-2 !border-background !bg-muted-foreground";

/**
 * La scheda di un passo: che cosa è, come si chiama, cosa farà e, se manca qualcosa, che cosa.
 * Una riga per cosa, sempre alta uguale: scrivendo nel pannello il disegno non si sposta.
 */
export function SchedaPasso({ data, selected, tipo, colore, uscite, children }: {
  data: Record<string, unknown>;
  selected?: boolean;
  tipo: FlowNodeKind;
  /** La parola sopra il nome: «Quando», «Se», «Fai». */
  colore?: { iconBg: string; text: string };
  uscite?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const id = String(data.itemId ?? "");
  const tinta = colore ?? getNodeColors(getCatalogItem(id)?.category);
  const parola = tipo === "trigger" ? t("Quando") : tipo === "condition" ? t("Se") : tipo === "delay" ? t("Aspetta") : tipo === "goal" ? t("Fermati quando") : tipo === "split" ? t("Dividi") : t("Fai");
  const errore = data.hasError ? String(data.validationMessage ?? "") : "";
  const avviso = !errore && data.hasWarning ? String(data.validationMessage ?? "") : "";
  const suo = nomeScelto(id, data.label);
  // «Se città è Verona», «Aspetta 3 giorni»: qui il riassunto è già il nome, e sopra c'è la parola che lo introduce.
  const riassunto = String(data.riassunto ?? "");
  const siLegge = !suo && !errore && !avviso && !!riassunto && (tipo === "condition" || tipo === "delay" || tipo === "goal");
  const riga = errore || avviso || (siLegge ? "" : riassunto);
  return (
    <div className={cn("w-[300px] rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md",
      errore || avviso ? "border-orange-400 dark:border-orange-500/70" : "border-border", selected && "ring-2 ring-primary ring-offset-1 ring-offset-background")}>
      {tipo !== "trigger" && <Handle type="target" position={Position.Top} className={PUNTO} />}
      <div className="flex items-center gap-3 px-3 py-3">
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tinta.iconBg, tinta.text)}>
          {createElement(getNodeIcon(id, tipo), { className: "h-[18px] w-[18px]" })}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs leading-4 text-muted-foreground">{parola}</p>
          <p title={siLegge ? riassunto : undefined} className="truncate text-sm font-semibold leading-5 text-foreground">{siLegge ? riassunto : suo ?? t(nomeVoce(id))}</p>
          <p title={riga || undefined} className={cn("flex h-4 items-center gap-1 text-xs leading-4", errore || avviso ? "text-orange-700 dark:text-orange-400" : "text-muted-foreground")}>
            {(errore || avviso) && <AlertTriangle className="h-3 w-3 shrink-0" />}
            <span className="truncate">{riga || " "}</span>
          </p>
        </div>
      </div>
      {children}
      {uscite ?? <Handle type="source" position={Position.Bottom} className={PUNTO} />}
    </div>
  );
}
