// src/components/orders/TabellaCronoprogramma.tsx
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { RigaTabella } from "@/lib/orders/tabellaCronoprogramma";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

const data = (d: string | null) => (d ? format(parseISO(d), "dd/MM/yyyy") : "—");
// useGrouping "always": in italiano senza, 4480 resta senza punto delle migliaia.
const euro = (n: number | null) => (n == null ? "—" : `${new Intl.NumberFormat(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" as unknown as boolean }).format(n)} €`);
const numero = (n: number | null) => (n == null ? "—" : n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }));

/**
 * Il cronoprogramma come tabella (31/10/2026): fasi e sottofasi con date, giorni,
 * persone, quantità e costi, come negli Excel dei clienti, ed esportabile.
 */
export function TabellaCronoprogramma({ righe, vediCosti, vediVenduto, onEsporta }: {
  righe: RigaTabella[];
  vediCosti: boolean;
  vediVenduto: boolean;
  onEsporta?: () => Promise<void>;
}) {
  const t = useT();
  const [esporto, setEsporto] = useState(false);
  const [errore, setErrore] = useState("");
  const esporta = async () => {
    if (!onEsporta) return;
    setEsporto(true); setErrore("");
    try { await onEsporta(); } catch { setErrore(t("Esportazione non riuscita: riprova.")); } finally { setEsporto(false); }
  };
  const tab = useTabellaAScelta<RigaTabella>("commessa_cronoprogramma", [
    { chiave: "numero", titolo: t("N."), valore: (r) => r.numero },
    { chiave: "attivita", titolo: t("Attività"), valore: (r) => r.nome },
    { chiave: "inizio", titolo: t("Inizio"), valore: (r) => r.inizio },
    { chiave: "fine", titolo: t("Fine"), valore: (r) => r.fine },
    { chiave: "giorni", titolo: t("GG"), destra: true, valore: (r) => r.giorni },
    { chiave: "giorni_lavorati", titolo: t("GG lav."), destra: true, valore: (r) => r.giorniLavorati },
    { chiave: "persone", titolo: t("Pers."), destra: true, valore: (r) => r.risorse },
    { chiave: "quantita", titolo: t("Quantità"), destra: true, valore: (r) => r.quantita },
    { chiave: "um", titolo: t("U.M."), valore: (r) => r.unita },
    ...(vediCosti ? [
      { chiave: "costo_previsto", titolo: t("Costo previsto"), destra: true, valore: (r: RigaTabella) => r.costoPrevisto },
      { chiave: "consuntivo", titolo: t("Consuntivo"), destra: true, valore: (r: RigaTabella) => r.costoConsuntivo },
    ] : []),
    ...(vediVenduto ? [{ chiave: "venduto", titolo: t("Venduto"), destra: true, valore: (r: RigaTabella) => r.venduto }] : []),
    { chiave: "avanzamento", titolo: t("Avanz."), destra: true, valore: (r) => r.avanzamento },
  ]);
  // Col clic sulla testa si ordinano le fasi fra loro e le sottofasi dentro la loro fase.
  const gruppi: { fase: RigaTabella; sotto: RigaTabella[] }[] = [];
  const orfane: RigaTabella[] = [];
  for (const r of righe) {
    if (r.livello === 0) gruppi.push({ fase: r, sotto: [] });
    else if (gruppi.length) gruppi[gruppi.length - 1].sotto.push(r);
    else orfane.push(r);
  }
  const perFase = new Map(gruppi.map((g) => [g.fase, g.sotto]));
  const ordinate = [...orfane, ...tab.ordina(gruppi.map((g) => g.fase)).flatMap((f) => [f, ...tab.ordina(perFase.get(f) ?? [])])];
  const tot = (k: "costoPrevisto" | "costoConsuntivo" | "venduto") => righe.filter((r) => r.livello === 0).reduce((s, r) => s + (r[k] ?? 0), 0);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-2">
        {errore && <span role="alert" className="text-xs text-rose-700">{errore}</span>}
        <SceltaColonne colonne={tab.scelta} compatto />
        {onEsporta && <>
        <Button size="sm" variant="outline" onClick={esporta} disabled={esporto}>
          {esporto ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}{t("Esporta Excel")}
        </Button>
        </>}
      </div>
      <div className="max-h-[max(24rem,calc(100dvh-20rem))] overflow-auto rounded-xl border">
        <table aria-label={t("Tabella del cronoprogramma")} className="w-full min-w-[860px] whitespace-nowrap text-xs">
          <thead className="sticky top-0 z-10 bg-card text-left text-[11px] text-muted-foreground shadow-[0_1px_0_hsl(var(--border))] [&_th]:bg-muted">
            <tr>{tab.teste("px-2 py-2")}</tr>
          </thead>
          <tbody>
            {ordinate.map((r) => (
              <tr key={r.id} data-testid={`riga-${r.numero}`} className={cn("border-t", r.livello === 0 ? "font-semibold" : "bg-muted/30 text-muted-foreground")}>{tab.celle({
                numero: <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{r.numero}</td>,
                attivita: <td className={cn("px-2 py-1.5", r.livello === 1 && "pl-6 font-normal")}>
                  {r.nome}{r.stimata && <span className="ml-1 text-[10px] font-normal text-sky-700">{t("stimata")}</span>}
                  {r.ritardo > 0 && <span className="ml-1 text-[10px] font-medium text-orange-800 dark:text-orange-300">+{r.ritardo} gg</span>}
                </td>,
                inizio: <td className="px-2 py-1.5 tabular-nums">{data(r.inizio)}</td>,
                fine: <td className="px-2 py-1.5 tabular-nums">{data(r.fine)}</td>,
                giorni: <td className="px-2 py-1.5 text-right tabular-nums">{r.giorni ?? "—"}</td>,
                giorni_lavorati: <td className="px-2 py-1.5 text-right tabular-nums">{r.giorniLavorati ?? ""}</td>,
                persone: <td className="px-2 py-1.5 text-right tabular-nums">{r.risorse ?? "—"}</td>,
                quantita: <td className="px-2 py-1.5 text-right tabular-nums">{numero(r.quantita)}</td>,
                um: <td className="px-2 py-1.5">{r.unita ?? "—"}</td>,
                costo_previsto: <td className="px-2 py-1.5 text-right tabular-nums">{euro(r.costoPrevisto)}</td>,
                consuntivo: <td className="px-2 py-1.5 text-right tabular-nums">{euro(r.costoConsuntivo)}</td>,
                venduto: <td className="px-2 py-1.5 text-right tabular-nums">{euro(r.venduto)}</td>,
                avanzamento: <td className="px-2 py-1.5 text-right tabular-nums">{r.avanzamento}%</td>,
              })}</tr>
            ))}
          </tbody>
          {(vediCosti || vediVenduto) && <tfoot className="border-t-2 bg-slate-50 font-semibold">
            <tr>{tab.celle({
              attivita: <td className="px-2 py-2">{t("Totale fasi")}</td>,
              costo_previsto: <td className="px-2 py-2 text-right tabular-nums">{euro(tot("costoPrevisto"))}</td>,
              consuntivo: <td className="px-2 py-2 text-right tabular-nums">{euro(tot("costoConsuntivo"))}</td>,
              venduto: <td className="px-2 py-2 text-right tabular-nums">{euro(tot("venduto"))}</td>,
            })}</tr>
          </tfoot>}
        </table>
      </div>
    </div>
  );
}
