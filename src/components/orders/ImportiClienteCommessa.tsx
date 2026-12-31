import type { ReactNode } from "react";
import { ClipboardCheck, FileText } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import type { ImportiCliente } from "@/lib/orders/importiClienteCommessa";
import { NotaRiquadro, RiquadroNumero } from "./RiquadroNumero";

/** Stessi riquadri in panoramica e nel conto. Le aliquote del cliente non si applicano ai costi. */
export function ImportiClienteCommessa({ importi, children }: { importi: ImportiCliente; children?: ReactNode }) {
  const t = useT();
  return <div className="grid min-w-0 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
    {(["contratto", "sal"] as const).map(k => {
      const r = importi[k];
      if (!r) return null;
      return <RiquadroNumero key={k} icona={k === "contratto" ? FileText : ClipboardCheck}
        label={k === "contratto" ? t("Contratto") : t("Ultimo SAL confermato")}
        value={formatCurrency(r.netto)} aside={t("Imponibile")}>
        <NotaRiquadro>{r.lordo == null || r.iva == null ? t("Importo da verificare") :
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
            <span>{t("IVA")} {formatCurrency(r.iva)}</span>
            <strong className="text-foreground">{t("Con IVA")} {r.media ? "≈ " : ""}{formatCurrency(r.lordo)}</strong>
            {r.media && <span>{t("IVA alla media del contratto")}</span>}
          </span>}</NotaRiquadro>
      </RiquadroNumero>;
    })}
    {children}
  </div>;
}
