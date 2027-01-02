/**
 * Le quattro domande di chi guida l'azienda, una volta sola (25/12/2026): quanto vale la commessa, quanto ho
 * incassato e quanto manca, quanto ho speso, quanto guadagno. Prima ricavi, costi e margine erano scritti in
 * quattro celle, in un grafico e nella tabella; l'incassato non c'era. Qui non si calcola niente: i numeri
 * arrivano dalla previsione e dagli incassi della commessa. Ogni voce apre la sua riga.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import type { IndicatoriCommessa } from "./StrumentiPrevisione";

const perc = (parte: number | null | undefined, intero: number | null | undefined) =>
  parte == null || !intero || intero <= 0 ? null : `${((100 * parte) / intero).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;

export function SintesiCommessa({ p, vista, dati, stimato, margine, apri }: {
  p: PrevisioneAFinire;
  vista: "oggi" | "fine";
  dati: IndicatoriCommessa;
  /** Il maturato è una stima sull'avanzamento, non un SAL confermato. */
  stimato: boolean;
  /** `null` per chi non vede i margini. */
  margine: { titolo: string; budget: number | null; oggi: number | null; finale: number | null; massimo: number } | null;
  apri: (riga: "ricavi" | "costi" | "margine") => void;
}) {
  const t = useT();
  const fine = vista === "fine";
  const costi = p.costiDiretti;
  const costoChiuso = costi.finale != null;
  const guadagno = !margine ? null : fine ? margine.finale ?? margine.massimo : margine.oggi;
  const soloMassimo = fine && margine?.finale == null;
  const voci: Array<{ nome: string; valore: ReactNode; nota?: ReactNode; tono?: string; apri?: () => void; a?: string }> = [
    {
      nome: t("Contratto"), valore: formatCurrency(p.ricavi.finale), apri: () => apri("ricavi"),
      nota: <>
        <span className="sm:hidden">{t("Senza IVA")}{dati.avanzamento != null && " · " + Math.round(dati.avanzamento) + "%"}</span>
        <span className="hidden sm:inline">{[
        p.ricavi.consuntivo == null ? t("maturato da confermare") : t(stimato ? "maturati {importo} (stima)" : "maturati {importo}", { importo: formatCurrency(p.ricavi.consuntivo) }),
        dati.avanzamento != null ? t("lavori al {n}%", { n: Math.round(dati.avanzamento) }) : null,
      ].filter(Boolean).join(" · ")}</span></>,
    },
    ...(dati.incassi ? [{
      nome: t("Incassato"), valore: formatCurrency(dati.incassi.incassato), a: dati.incassi.a,
      nota: <>{dati.incassi.manca > 0.005 ? t("mancano {importo}", { importo: formatCurrency(dati.incassi.manca) }) + " · " : <span className="hidden sm:inline">{t("tutto incassato")} · </span>}{t("IVA inclusa")}</>,
    }] : []),
    {
      nome: fine ? t("Costi a fine lavori") : t("Speso"), apri: () => apri("costi"),
      valore: fine ? (costoChiuso ? formatCurrency(costi.finale!) : `≥ ${formatCurrency(p.costiFinaliNoti)}`) : costi.consuntivo == null ? "—" : formatCurrency(costi.consuntivo),
      nota: dati.parziale ? t("Budget") + " · " + t("{importo} · Parziale", {importo:formatCurrency(dati.parziale.costi)})
        : dati.budgetIncompleto || costi.budget == null ? t("budget incompleto")
        : fine ? t("previsti {importo}", { importo: formatCurrency(costi.budget) })
          : `${perc(costi.consuntivo, costi.budget) ?? "—"} ${t("dei {importo} previsti", { importo: formatCurrency(costi.budget) })}`,
      tono: !dati.budgetIncompleto && costi.budget != null && (fine ? (costi.finale ?? p.costiFinaliNoti) : costi.consuntivo ?? 0) > costi.budget ? "text-orange-800 dark:text-orange-300" : undefined,
    },
    ...(margine ? [{
      nome: fine ? t("Guadagno a fine lavori") : t("Guadagno ad oggi"), apri: () => apri("margine"),
      valore: guadagno == null ? "—" : `${soloMassimo ? "≤ " : ""}${formatCurrency(guadagno)}`,
      nota: !fine && p.ricavi.consuntivo == null ? t("maturato da confermare") : [perc(guadagno, fine ? p.ricavi.finale : p.ricavi.consuntivo), margine.titolo.toLowerCase()].filter(Boolean).join(" · "),
      tono: guadagno == null ? undefined : guadagno < 0 ? "text-red-700 dark:text-red-400" : soloMassimo ? "text-orange-800 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-400",
    }] : []),
  ];
  return (
    <div role="group" aria-label={t("La commessa in breve")}
      className={cn("mt-3 grid grid-cols-2 overflow-hidden rounded-xl border tabular-nums [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*+*]:border-l lg:[&>*]:!border-t-0",
        voci.length === 4 ? "lg:grid-cols-4" : voci.length === 3 ? "lg:grid-cols-3" : "")}>
      {voci.map((v) => {
        const corpo = <>
          <span className="block text-xs text-muted-foreground">{v.nome}</span>
          <strong className={cn("block text-base font-bold leading-6 sm:text-lg", v.tono ?? "text-primary")}>{v.valore}</strong>
          {v.nota && <span className="block text-[11px] leading-4 text-muted-foreground">{v.nota}</span>}
        </>;
        const classe = "min-w-0 px-3 py-2 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
        return v.a ? <Link key={v.nome} to={v.a} className={classe}>{corpo}</Link>
          : <button key={v.nome} type="button" className={classe} onClick={v.apri}>{corpo}</button>;
      })}
    </div>
  );
}
