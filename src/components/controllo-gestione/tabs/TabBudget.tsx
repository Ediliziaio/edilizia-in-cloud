/**
 * Tab Budget — budget contro consuntivo e previsione di fine anno.
 *
 * Il consuntivo è lo STESSO conto economico della scheda CE, sui mesi chiusi
 * (al 22 ottobre: gennaio-settembre). La previsione di fine anno è il
 * consuntivo ÷ mesi chiusi × 12. I totali (Valore della produzione, EBITDA,
 * utile…) hanno anche il budget, calcolato dalle voci.
 */

import { Dato } from "@/components/shared/FasciaNumeri";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { Risposta } from "@/components/controllo-gestione/ui/Risposta";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { useBudgetConfronto, useUpsertBudget } from "@/hooks/controlloGestione/useBudget";
import { etichettaMesiChiusi, type RigaBudget } from "@/lib/controlloGestione/budgetCE";
import { formatEuroRiquadro, formatPct, leggiImporto, messaggioErrore } from "@/lib/controlloGestione/formatCG";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { Pencil } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { ExportButton } from "@/components/controllo-gestione/ui/ExportButton";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button, Card, CardContent, CardHeader, CardTitle, RIGA_FORTE, RIGA_TOTALE, StrisciaNumeri, TABELLA } from "@/components/controllo-gestione/ui/stile";

interface Props {
  anno: number;
}

const SEM_BG = {
  verde:  "text-emerald-700 dark:text-emerald-400",
  giallo: "text-orange-700 dark:text-orange-400",
  rosso:  "text-red-700 dark:text-red-400",
  grigio: "bg-muted/40 text-muted-foreground",
} as const;

/** Colore dello scostamento in euro: verde se migliora, rosso se peggiora. */
function coloreScostamento(r: RigaBudget): string {
  if (r.scostamento === 0) return "text-muted-foreground";
  const migliora = r.piuEMeglio ? r.scostamento > 0 : r.scostamento < 0;
  return migliora ? "text-emerald-700" : "font-semibold";
}

export function TabBudget({ anno }: Props) {
  const tr = useT();
  const q = useBudgetConfronto(anno);
  const [editor, setEditor] = useState<RigaBudget | null>(null);

  if (q.isLoading) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (q.isError)   return <ErrorBlock onRetry={() => q.refetch()} />;
  if (!q.data) return null;

  const { righe, mesiChiusi, haBudget, ricavi, costi, utile, utileConfrontabile } = q.data;
  const periodo = etichettaMesiChiusi(mesiChiusi);
  const annoChiuso = mesiChiusi === 12;
  const primaVoce = righe.find((v) => v.codice === "01") ?? righe.find((v) => v.tipo === "voce");
  // Budget ricavi sotto un terzo della previsione: quasi certamente un budget
  // vecchio o di prova. Lo diciamo invece di mostrare +500% in verde.
  const budgetSospetto = haBudget && ricavi.budget > 0 && ricavi.previsione > ricavi.budget * 3;

  return (
    <div className="space-y-4">
      {!haBudget ? (
        <div className="flex flex-wrap items-center gap-3">
          <Risposta tono="manca" frase={tr("Per il {anno} non c'è ancora un obiettivo.", { anno })}
            perche={tr("Comincia dai ricavi che ti aspetti, poi aggiungi i costi voce per voce con la matita.")} />
          {primaVoce && <Button size="sm" onClick={() => setEditor(primaVoce)}>{tr("Inserisci i ricavi previsti")}</Button>}
        </div>
      ) : (
        <>
        <Risposta {...(ricavi.definito && !ricavi.incompleto && mesiChiusi > 0
          ? ricavi.previsione >= ricavi.budget
            ? { tono: "bene" as const, frase: tr("Sui ricavi sì: {previsione} contro un obiettivo di {budget}.", { previsione: formatCurrency(ricavi.previsione), budget: formatCurrency(ricavi.budget) }) }
            : { tono: "attenzione" as const, frase: tr("Sui ricavi no: {previsione} contro un obiettivo di {budget}.", { previsione: formatCurrency(ricavi.previsione), budget: formatCurrency(ricavi.budget) }) }
          : { tono: "manca" as const, frase: tr("Non si può ancora dire: manca l'obiettivo dei ricavi o un mese chiuso.") })} />
        <StrisciaNumeri>
          <RiquadroConfronto titolo={tr("Ricavi")} budget={ricavi.budget} definito={ricavi.definito} incompleto={ricavi.incompleto} previsione={ricavi.previsione} piuEMeglio annoChiuso={annoChiuso} />
          <RiquadroConfronto titolo={tr("Costi")} budget={costi.budget} definito={costi.definito} incompleto={costi.incompleto} previsione={costi.previsione} piuEMeglio={false} annoChiuso={annoChiuso} />
          <RiquadroConfronto titolo={tr("Utile netto")} budget={utile.budget} definito={utile.definito} previsione={utile.previsione} piuEMeglio annoChiuso={annoChiuso} incompleto={!utileConfrontabile} />
        </StrisciaNumeri>
        </>
      )}
      {budgetSospetto && (
        <p className="text-sm text-muted-foreground">
          {tr("Il budget dei ricavi è meno di un terzo della previsione: è ancora quello giusto?")}
        </p>
      )}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>{tr("Budget e consuntivo · {anno}", { anno: String(anno ?? "") })}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {mesiChiusi === 0
                ? tr("Nessun mese ancora chiuso: il consuntivo e la previsione compaiono dalla fine del primo mese.")
                : annoChiuso
                  ? tr("Anno chiuso: la previsione coincide con il consuntivo dell'anno, dallo stesso conto economico della scheda CE.")
                  : tr("Consuntivo {periodo} · previsione = consuntivo ÷ {mesiChiusi} × 12 (le variazioni di scorte restano quelle registrate).", { periodo: String(periodo ?? ""), mesiChiusi: String(mesiChiusi ?? "") })}
            </p>
          </div>
          <ExportButton
            onExport={async () => {
              await exportXlsx({
                filename: `budget_consuntivo_${anno}.xlsx`,
                brand: { title: "Budget e consuntivo", subtitle: `Esercizio ${anno} · consuntivo ${periodo}` },
                sheets: [{
                  name: `Budget ${anno}`,
                  columns: [
                    { header: "Cod", key: "codice", width: 6 },
                    { header: "Voce", key: "label", width: 30 },
                    { header: "Budget", key: "budget", width: 14, type: "number" },
                    { header: `Consuntivo ${periodo}`, key: "consuntivo", width: 18, type: "number" },
                    { header: "Previsione fine anno", key: "previsione", width: 18, type: "number" },
                    { header: "Scostamento €", key: "scostamento", width: 14, type: "number" },
                    { header: "Scostamento %", key: "scostamento_pct", width: 14 },
                  ],
                  rows: righe.map((v) => ({
                    ...v,
                    budget: v.budgetDefinito ? v.budget : null,
                    scostamento: v.confrontoDisponibile ? v.scostamento : null,
                    scostamento_pct: formatPct(v.scostamentoPct, 1, true),
                  })),
                  rowStyle: (row) => {
                    const t = (row as Pick<RigaBudget, "tipo">).tipo;
                    if (t === "subtot_grasso") return "total";
                    if (t === "subtot") return "subtot";
                    return "normal";
                  },
                }],
              });
            }}
          />
        </CardHeader>
        <CardContent>
          <div className={TABELLA}>
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="min-w-[180px] px-3 py-2 text-left text-xs font-medium text-muted-foreground">{tr("Voce")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{tr("Budget anno")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{tr("Consuntivo {periodo}", { periodo: String(periodo ?? "") })}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{tr("Previsione fine anno")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{tr("Scostamento")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">%</th>
                  <th className="w-12 px-2 py-2"><span className="sr-only">{tr("Modifica")}</span></th>
                </tr>
              </thead>
              <tbody>
                {righe.map((v) => {
                  const isSub = v.tipo !== "voce";
                  return (
                    <tr
                      key={v.codice}
                      className={cn(
                        "border-t",
                        isSub && "font-semibold",
                        v.tipo === "subtot_grasso" && RIGA_FORTE,
                        v.codice === righe[righe.length - 1].codice && RIGA_TOTALE,
                      )}
                    >
                      <td className="px-3 py-1">{v.label}</td>
                      <td className="px-3 py-1 text-right tabular-nums">
                        {v.budgetDefinito ? formatCurrency(v.budget) : <span className="text-muted-foreground">{tr("Da definire")}</span>}
                      </td>
                      <td className="px-3 py-1 text-right tabular-nums">
                        {v.consuntivo !== 0 ? formatCurrency(v.consuntivo) : "—"}
                      </td>
                      <td className="px-3 py-1 text-right tabular-nums font-medium">
                        {v.previsione !== 0 ? formatCurrency(v.previsione) : "—"}
                      </td>
                      <td className={cn("px-3 py-1 text-right tabular-nums", coloreScostamento(v))}>
                        {v.confrontoDisponibile ? (
                          <span className={cn(v.budget === 0 && v.semaforo === "rosso" && "font-medium", v.budget === 0 && v.semaforo === "rosso" && SEM_BG.rosso)}>
                            {formatCurrency(v.scostamento)}
                            {v.budget === 0 && v.semaforo === "rosso" && !v.piuEMeglio && <span className="ml-1 text-xs">{tr("non previsti")}</span>}
                          </span>
                        ) : v.budgetIncompleto && v.budgetDefinito
                          ? <span className="text-xs text-muted-foreground" title={tr("Alcune voci di questo totale hanno un consuntivo ma nessun budget")}>{tr("budget incompleto")}</span>
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {v.scostamentoPct !== null ? (
                          <span className={cn("text-xs font-medium tabular-nums", SEM_BG[v.semaforo])}>
                            {formatPct(v.scostamentoPct, 1, true)}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {!isSub && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground"
                            onClick={() => setEditor(v)}
                            aria-label={tr("Modifica budget {label}", { label: String(v.label ?? "") })}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {editor && (
        <BudgetEditor
          key={editor.codice}
          anno={anno}
          voce={editor}
          notaIniziale={q.note[editor.codice] ?? ""}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  );
}

function RiquadroConfronto({
  titolo, budget, definito, previsione, piuEMeglio, annoChiuso, incompleto = false,
}: {
  titolo: string;
  budget: number;
  definito: boolean;
  previsione: number;
  piuEMeglio: boolean;
  annoChiuso: boolean;
  /** Budget senza alcune voci che hanno un consuntivo: niente confronto. */
  incompleto?: boolean;
}) {
  const t = useT();
  const scost = previsione - budget;
  const pct = budget !== 0 && !incompleto ? (scost / Math.abs(budget)) * 100 : null;
  const migliora = piuEMeglio ? scost >= 0 : scost <= 0;
  return (
    <Dato
      nome={titolo}
      valore={formatEuroRiquadro(previsione)}
      spiega={`${formatCurrency(previsione)} · ${t("budget {budget}", { budget: formatCurrency(budget) })}`}
      extra={pct !== null && <span className={cn("font-semibold", migliora && "text-emerald-700 dark:text-emerald-300")}>{formatPct(pct, 1, true)}</span>}
      nota={<>{annoChiuso ? t("Consuntivo") : t("Previsione fine anno")} · {incompleto && definito ? t("budget incompleto") : definito ? t("budget {budget}", { budget: formatEuroRiquadro(budget) }) : t("budget da definire")}</>}
    />
  );
}

function BudgetEditor({
  anno, voce, notaIniziale, onClose,
}: {
  anno: number;
  voce: RigaBudget;
  notaIniziale: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const upsert = useUpsertBudget();
  const { toast } = useToast();
  // Montato con key = voce: lo stato parte già dai valori della voce.
  const [importo, setImporto] = useState(() => (voce.budgetDefinito ? String(voce.budget).replace(".", ",") : ""));
  const [note, setNote] = useState(() => notaIniziale ?? "");

  const handleSave = async (rimuovi = false) => {
    const num = leggiImporto(importo);
    if (!rimuovi && (importo.trim() === "" || num === null || num < 0)) {
      toast({ title: t("Importo non valido"), description: t("Scrivi l’importo annuo. Inserisci 0 per confermare un budget pari a zero."), variant: "destructive" });
      return;
    }
    try {
      await upsert.mutateAsync({
        anno,
        codice: voce.codice,
        importo: rimuovi ? null : num,
        note: note.trim() || null,
      });
      toast({ title: rimuovi ? t("Budget da definire") : t("Budget salvato") });
      onClose();
    } catch (e) {
      toast({ title: t("Budget non salvato"), description: messaggioErrore(e), variant: "destructive" });
    }
  };

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t("Budget {anno} — {label}", { anno: String(anno ?? ""), label: String(voce.label ?? "") })}</SheetTitle>
          <SheetDescription>{t("Quanto prevedi per tutto l'anno, IVA esclusa.")}</SheetDescription>
        </SheetHeader>
        <div className="mt-6 space-y-4">
          <div>
            <Label htmlFor="budget-importo" className="text-xs">{t("Importo annuo (€)")}</Label>
            <Input
              id="budget-importo"
              inputMode="decimal"
              value={importo}
              onChange={(e) => setImporto(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handleSave(); }}
              placeholder={t("es. 120.000")}
              autoFocus
            />
            <p className="mt-1 text-xs text-muted-foreground">{t("Consuntivo finora: {consuntivo} · previsione fine anno: {previsione}", { consuntivo: formatCurrency(voce.consuntivo), previsione: formatCurrency(voce.previsione) })}</p>
          </div>
          <div>
            <Label htmlFor="budget-note" className="text-xs">{t("Note")}</Label>
            <Input
              id="budget-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("es. +12% sul 2025")}
            />
          </div>
          <Button className="w-full" onClick={() => void handleSave()} disabled={upsert.isPending}>
            {t("Salva budget")}
          </Button>
          {voce.budgetDefinito && <Button className="w-full" variant="ghost" onClick={() => void handleSave(true)} disabled={upsert.isPending}>
            {t("Rimuovi budget e nota")}
          </Button>}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default TabBudget;
