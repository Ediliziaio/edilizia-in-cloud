/**
 * Tab PFN & Debiti — Posizione Finanziaria Netta + CRUD mutui + Aging.
 *
 * Sezioni:
 *  A. KPI PFN + componenti
 *  B. Mutui MLT (cg_loans) editabili
 *  C. Aging crediti / debiti (scadenze open per fascia)
 */

import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { EmptyState } from "@/components/controllo-gestione/ui/EmptyState";
import {
  usePFN, useLoans, useAging, useContiPFN,
  useUpsertLoan, useDeleteLoan,
  type Loan, type AgingFasce,
} from "@/hooks/controlloGestione/usePFN";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { percIt } from "@/lib/controlloGestione/formatoCG";
import { erroreFinanziamento } from "@/lib/controlloGestione/finanziamenti";
import { cn } from "@/lib/utils";
import {
  Building2, Plus, Trash2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button, Card, CardContent, CardHeader, CardTitle, StrisciaNumeri, TABELLA, ToggleGroup, ToggleGroupItem } from "@/components/controllo-gestione/ui/stile";

interface Props {
  anno: number;
}

export function TabPFNDebiti({ anno }: Props) {
  return (
    <div className="space-y-4">
      <PFNSection anno={anno} />
      <LoansSection />
      <AgingSection />
    </div>
  );
}

// ── A. PFN Section ──────────────────────────────────────────────────────────

function PFNSection({ anno }: { anno: number }) {
  const t = useT();
  const q = usePFN(anno);
  const conti = useContiPFN();
  const esporta = <EsportaMenu anno={anno} sezioni={["pfn", "aging_crediti", "aging_debiti"]} titolo="Posizione finanziaria e scadenzario" />;

  // Senza la posizione finanziaria «Scarica» resta: contiene anche lo scadenzario.
  if (!q.data) {
    return (
      <div className="space-y-2">
        <div className="flex justify-end">{esporta}</div>
        {q.isLoading && <Skeleton className="h-32 w-full rounded-xl" />}
        {q.isError && <ErrorBlock onRetry={() => q.refetch()} />}
      </div>
    );
  }

  const { pfn, componenti } = q.data;
  const indebitamento = componenti.mutui_mlt + componenti.banche_negative;
  const liquidita = componenti.cassa + componenti.banche_positive;
  const annoCorrente = new Date().getFullYear();
  const dataRif = q.data.meta?.data_riferimento ? formatDate(q.data.meta.data_riferimento) : "oggi";
  // Il Previsionale parte dal disponibile dichiarato dalla banca (o dal saldo se manca).
  const disponibileTotale = conti.data?.reduce((s, c) => s + (c.disponibile ?? c.saldo), 0) ?? null;
  const saldoContabile = componenti.banche_positive - componenti.banche_negative;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="py-1.5">{t("Posizione finanziaria netta (PFN)")}</CardTitle>
          {esporta}
        </div>
        <p className="text-xs text-muted-foreground">
          {t("Debiti finanziari meno liquidità, al {data}. Negativa: hai più liquidità che debiti.", { data: dataRif })}
          {q.data.meta?.mutui_di_oggi && ` ${t("I mutui sono al capitale residuo di oggi.")}`}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <StrisciaNumeri fuori="rounded-lg" className="grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground">{t("PFN al {dataRif}", { dataRif: String(dataRif ?? "") })}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xl font-semibold tabular-nums">
              {formatCurrency(pfn)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {pfn > 0 ? t("Indebitamento netto") : t("Cassa netta")}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground">{t("Debiti finanziari")}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {formatCurrency(indebitamento)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {componenti.mutui_breve != null
                ? <>{t("Mutui entro 12 mesi {mutui_breve}, oltre {valore}", { mutui_breve: formatCurrency(componenti.mutui_breve), valore: formatCurrency(componenti.mutui_oltre ?? componenti.mutui_mlt - componenti.mutui_breve) })}</>
                : <>{t("Mutui {mutui_mlt}", { mutui_mlt: formatCurrency(componenti.mutui_mlt) })}</>}
              {componenti.banche_negative > 0 && <>{t(", conti in rosso {banche_negative}", { banche_negative: formatCurrency(componenti.banche_negative) })}</>}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground">{t("Liquidità")}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {formatCurrency(liquidita)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Conti in attivo {importo}", { importo: formatCurrency(componenti.banche_positive) })}
              {componenti.cassa !== 0 && ` ${t("+ cassa {cassa}", { cassa: formatCurrency(componenti.cassa) })}`}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-muted-foreground">{t("Copertura dei debiti")}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {indebitamento > 0 ? percIt((liquidita / indebitamento) * 100) : "—"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Liquidità ÷ debiti finanziari.")}
            </p>
          </div>
        </StrisciaNumeri>

        {/* I saldi dei singoli conti sono quelli di oggi: per un anno chiuso non si mostrano. */}
        {anno === annoCorrente && conti.data && conti.data.length > 0 && (
          <details className="rounded-xl border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Da quali conti viene (saldo contabile e disponibile)")}</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">{t("Conti attivi con saldo contabile e disponibile")}</caption>
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-1.5 pr-3 text-left font-medium">{t("Conto")}</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t("Saldo contabile (PFN)")}</th>
                    <th scope="col" className="py-1.5 text-right font-medium">{t("Disponibile (Previsionale)")}</th>
                  </tr>
                </thead>
                <tbody>
                  {conti.data.map((c) => (
                    <tr key={c.id} className="border-t">
                      <td className="py-1.5 pr-3">{c.nome}</td>
                      <td className={cn("whitespace-nowrap py-1.5 pr-3 text-right tabular-nums", c.saldo < 0 && "font-medium")}>{formatCurrency(c.saldo)}</td>
                      <td className="whitespace-nowrap py-1.5 text-right tabular-nums text-muted-foreground">
                        {c.disponibile == null ? <span title={t("La banca non dichiara un disponibile: si usa il saldo")}>{formatCurrency(c.saldo)}*</span> : formatCurrency(c.disponibile)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t font-semibold">
                    <td className="py-1.5 pr-3">{t("Totale")}</td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums">{formatCurrency(saldoContabile)}</td>
                    <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{disponibileTotale == null ? "—" : formatCurrency(disponibileTotale)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {t("Saldi da aggiornare?")} <Link to="/azienda/tesoreria" className="font-medium text-primary underline">{t("Tesoreria")}</Link>.
              {conti.data.some((c) => c.disponibile == null) && ` ${t("* conto senza disponibile: vale il saldo.")}`}
            </p>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

// ── B. Loans (Mutui MLT) ────────────────────────────────────────────────────

type LoanForm = Omit<Loan, "id" | "company_id" | "created_at" | "updated_at">;

/** Giorno di calendario locale (toISOString è in UTC: dopo mezzanotte dava il giorno prima). */
const oggiLocale = () => new Date().toLocaleDateString("en-CA");

const loanVuoto = (): LoanForm => ({
  banca: "",
  descrizione: "",
  capitale_iniziale: 0,
  capitale_residuo: 0,
  tasso_pct: 0,
  rata_mensile: 0,
  durata_mesi: 0,
  rate_pagate: 0,
  data_inizio: oggiLocale(),
  data_fine: oggiLocale(),
  is_active: true,
  note: "",
});

/** Messaggio dell'errore in parole semplici (mai «[object Object]»). */
function messaggioErrore(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Riprova tra poco.";
}

function LoansSection() {
  const t = useT();
  const q = useLoans();
  const upsert = useUpsertLoan();
  const del = useDeleteLoan();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Loan | null>(null);
  // Ogni apertura rimonta il modulo: prima «Nuovo mutuo» dopo una modifica
  // ripartiva dai dati (e dall'id) del mutuo appena aperto e lo sovrascriveva.
  const [aperture, setAperture] = useState(0);

  const handleNew = () => {
    setEditing(null);
    setAperture((n) => n + 1);
    setEditorOpen(true);
  };

  const handleEdit = (loan: Loan) => {
    setEditing(loan);
    setAperture((n) => n + 1);
    setEditorOpen(true);
  };

  const handleDelete = async (loan: Loan) => {
    const ok = await confirm({
      title: t("Eliminare il finanziamento «{banca}»?", { banca: String(loan.banca ?? "") }),
      description: t("Esce da PFN, Stato patrimoniale e indici. L'operazione non si annulla."),
      confirmLabel: t("Elimina"),
      variant: "destructive",
    });
    if (!ok) return;
    try {
      await del.mutateAsync(loan.id);
      toast({ title: t("Finanziamento eliminato") });
    } catch (e) {
      toast({ title: t("Finanziamento non eliminato"), description: t(messaggioErrore(e)), variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle>{t("Mutui & Finanziamenti MLT")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("Capitale ancora da restituire e rata di ogni finanziamento.")}</p>
        </div>
        <Button size="sm" onClick={handleNew} className="shrink-0">
          <Plus className="mr-2 h-4 w-4" />
          {t("Nuovo finanziamento")}
        </Button>
      </CardHeader>
      <CardContent>
        {q.isLoading && <Skeleton className="h-24 w-full" />}
        {q.isError && <ErrorBlock onRetry={() => q.refetch()} />}
        {q.data && q.data.length === 0 && (
          <EmptyState
            title={t("Nessun finanziamento registrato")}
            description={t("Aggiungi mutui e finanziamenti a medio-lungo termine: senza, la PFN considera solo i conti correnti.")}
          />
        )}
        {q.data && q.data.length > 0 && (
          <div className={TABELLA}>
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{t("Banca / descrizione")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Cap. residuo")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Rata")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Tasso")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Rate residue")}</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Fine")}</th>
                  <th className="w-20 px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Azioni")}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.map((l) => {
                  const residue = Math.max(0, l.durata_mesi - l.rate_pagate);
                  return (
                    <tr key={l.id} className="border-t">
                      <td className="px-3 py-2">
                        <div className="flex items-start gap-2">
                          <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                          <div>
                            <p className="font-medium">{l.banca}</p>
                            {l.descrizione && (
                              <p className="text-xs text-muted-foreground">{l.descrizione}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {formatCurrency(l.capitale_residuo)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(l.rata_mensile)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-xs text-muted-foreground">
                        {percIt(Number(l.tasso_pct), 2)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-xs">
                        {residue}/{l.durata_mesi}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-xs text-muted-foreground">
                        {formatDate(l.data_fine)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7"
                            onClick={() => handleEdit(l)}
                          >
                            {t("Modifica")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDelete(l)}
                            aria-label={t("Elimina finanziamento")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <LoanEditor
        key={`${editing?.id ?? "nuovo"}-${aperture}`}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        loan={editing}
        saving={upsert.isPending}
        onSubmit={async (input) => {
          const problema = erroreFinanziamento(input);
          if (problema) {
            toast({ title: t("Controlla i dati"), description: problema, variant: "destructive" });
            return;
          }
          try {
            await upsert.mutateAsync(editing ? { ...input, id: editing.id } : input);
            toast({ title: editing ? t("Finanziamento aggiornato") : t("Finanziamento aggiunto") });
            setEditorOpen(false);
          } catch (e) {
            toast({ title: t("Finanziamento non salvato"), description: t(messaggioErrore(e)), variant: "destructive" });
          }
        }}
      />
    </Card>
  );
}

function LoanEditor({
  open, onOpenChange, loan, onSubmit, saving,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  loan: Loan | null;
  saving: boolean;
  onSubmit: (input: LoanForm) => Promise<void>;
}) {
  const t = useT();
  // Il componente si rimonta a ogni apertura (key nel genitore): lo stato parte sempre giusto.
  const [form, setForm] = useState<LoanForm>(() => {
    if (!loan) return loanVuoto();
    const { id: _id, company_id: _c, created_at: _cr, updated_at: _u, ...campi } = loan;
    return campi;
  });

  const handle = <K extends keyof typeof form>(k: K, v: typeof form[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{loan ? t("Modifica finanziamento") : t("Nuovo finanziamento")}</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          <div>
            <Label className="text-xs">{t("Banca *")}</Label>
            <Input
              value={form.banca}
              onChange={(e) => handle("banca", e.target.value)}
              placeholder={t("es. Banca Intesa")}
            />
          </div>
          <div>
            <Label className="text-xs">{t("Descrizione")}</Label>
            <Input
              value={form.descrizione ?? ""}
              onChange={(e) => handle("descrizione", e.target.value)}
              placeholder={t("es. Mutuo capannone Via Verdi")}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">{t("Capitale iniziale (€) *")}</Label>
              <Input
                type="number"
                value={form.capitale_iniziale}
                onChange={(e) => handle("capitale_iniziale", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Capitale residuo (€) *")}</Label>
              <Input
                type="number"
                value={form.capitale_residuo}
                onChange={(e) => handle("capitale_residuo", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Tasso annuo (%)")}</Label>
              <Input
                type="number"
                step="0.001"
                value={form.tasso_pct}
                onChange={(e) => handle("tasso_pct", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Rata mensile (€) *")}</Label>
              <Input
                type="number"
                value={form.rata_mensile}
                onChange={(e) => handle("rata_mensile", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Durata totale (mesi)")}</Label>
              <Input
                type="number"
                value={form.durata_mesi}
                onChange={(e) => handle("durata_mesi", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Rate già pagate")}</Label>
              <Input
                type="number"
                value={form.rate_pagate}
                onChange={(e) => handle("rate_pagate", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Data inizio")}</Label>
              <Input
                type="date"
                value={form.data_inizio}
                onChange={(e) => handle("data_inizio", e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">{t("Data fine")}</Label>
              <Input
                type="date"
                value={form.data_fine}
                onChange={(e) => handle("data_fine", e.target.value)}
              />
            </div>
          </div>
          <Button
            className="w-full"
            disabled={saving}
            onClick={() => onSubmit(form)}
          >
            {loan ? t("Salva le modifiche") : t("Aggiungi finanziamento")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ── C. Aging Section ────────────────────────────────────────────────────────

const FASCE_LABELS: Record<keyof AgingFasce, string> = {
  a_scadere: "A scadere",
  sc_30: "Scaduto 1-30g",
  sc_60: "Scaduto 31-60g",
  sc_90: "Scaduto 61-90g",
  sc_oltre: "Scaduto >90g",
  senza_data: "Senza data",
};

const FASCE_COLORS: Record<keyof AgingFasce, string> = {
  a_scadere: "bg-muted/40",
  sc_30:     "bg-muted/40",
  sc_60:     "bg-muted/40",
  sc_90:     "bg-muted/40",
  sc_oltre:  "bg-muted/40",
  senza_data: "bg-muted/40",
};

/** `null` = importo che chi guarda non può vedere; una fascia assente vale zero. */
const euroOTrattino = (n: number | null | undefined) => n === null ? "—" : formatCurrency(n ?? 0);

function AgingSection() {
  const t = useT();
  const [direction, setDirection] = useState<"out" | "in">("out");
  const q = useAging(direction);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{t("Scadenze aperte per anzianità")}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {direction === "out"
                ? t("Pagamenti aperti nello scadenzario, per ritardo.")
                : t("Incassi aperti nello scadenzario, per ritardo.")}
              {q.data && ` ${t("Totale aperto {totale} su {n_aperte} posizioni.", { totale: euroOTrattino(q.data.totale), n_aperte: q.data.n_aperte })}`}
            </p>
          </div>
          <ToggleGroup
            type="single"
            value={direction}
            onValueChange={(v) => v && setDirection(v as "out" | "in")}
          >
            <ToggleGroupItem value="out" variant="outline" size="sm">
              {t("Debiti")}
            </ToggleGroupItem>
            <ToggleGroupItem value="in" variant="outline" size="sm">
              {t("Crediti")}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </CardHeader>
      <CardContent>
        {q.isLoading && <Skeleton className="h-24 w-full" />}
        {q.isError && <ErrorBlock onRetry={() => q.refetch()} />}
        {q.data && (
          <>
            {/* Top fasce */}
            <StrisciaNumeri fuori="rounded-lg" className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
              {(Object.keys(FASCE_LABELS) as Array<keyof AgingFasce>).map((k) => (
                <div
                  key={k}
                  className={cn(
                    "px-3 py-2.5",
                  )}
                >
                  <p className="text-xs text-muted-foreground">{t(FASCE_LABELS[k])}</p>
                  <p className="mt-0.5 text-base font-semibold tabular-nums">
                    {euroOTrattino(q.data.fasce[k])}
                  </p>
                </div>
              ))}
            </StrisciaNumeri>

            {(q.data.totale_scaduto === null || q.data.totale_scaduto > 0) && (
              <p className="mt-3 text-sm text-muted-foreground">
                {t("Scaduto:")} <strong className="tabular-nums text-foreground">{euroOTrattino(q.data.totale_scaduto)}</strong> {t("su {n} posizioni.", { n: q.data.n_scadute })}
              </p>
            )}

            {/* Lista righe */}
            {q.data.righe.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                {t("Nessuna scadenza aperta.")}
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-xl border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr>
                      <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{t("Descrizione")}</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{t("Controparte")}</th>
                      <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Scadenza")}</th>
                      <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Residuo")}</th>
                      <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">{t("Fascia")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.righe.slice(0, 50).map((r) => (
                      <tr key={r.id} className="border-t">
                        <td className="px-3 py-2 text-sm">
                          <Link to="/azienda/scadenzario" className="hover:text-primary hover:underline">
                            {r.descrizione || t("Scadenza senza descrizione")}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">
                          {r.controparte ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-right text-xs tabular-nums">
                          {r.due_date ? formatDate(r.due_date) : t("Da pianificare")}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums font-medium">
                          {euroOTrattino(r.residuo)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Badge variant="outline" className={cn("text-[10px]", FASCE_COLORS[r.fascia])}>
                            {t(FASCE_LABELS[r.fascia])}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t bg-muted/20 p-2 text-center text-xs text-muted-foreground">
                  {q.data.righe.length > 50 ? `${t("Le prime 50 di {n}, dalla più vecchia.", { n: q.data.righe.length })} ` : ""}
                  <Link to="/azienda/scadenzario" className="font-medium text-primary underline">{t("Apri lo scadenzario")}</Link> {t("per segnarle pagate o cambiarne la data.")}
                </p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default TabPFNDebiti;
