import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useId, useState } from "react";
import { F24Entry, TRIBUTI_PREDEFINITI } from "@/hooks/useF24";
import { formatCurrency } from "@/lib/formatters";
import { fiscalAmountTotal } from "@/lib/fatturazione/fiscalWorkspace";
import {
  fiscalDate,
  fiscalDue,
  fiscalMatch,
  fiscalToday,
} from "@/lib/fatturazione/fiscalInsights";
import {
  FiscalMetric,
  FiscalSelectFilter,
} from "@/components/fatturazione/FiscalSectionLayout";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Plus, X, Save, Printer, Download, FileSpreadsheet } from "lucide-react";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { leggiIntestazioneAzienda } from "@/lib/contabilita/documentoContabile";
import {
  COLONNE_EXCEL_REGISTRO_F24, csvRegistroF24, daLiquidazioneIva, htmlRegistroF24, meseDelTributo, notaF24, pagatoInPrimaNota, righeExcelRegistroF24,
} from "@/lib/contabilita/registroF24";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type AzioneF24 = "correggi" | "annulla" | "riporta";
interface CorrezioneF24 { f24: F24Entry; azione: AzioneF24; motivo: string; importo?: number; data_scadenza?: string | null }

interface Props {
  readOnly?: boolean;
  periodMonth?: number;
  periodMonths?: number[];
  entries: F24Entry[];
  isLoading: boolean;
  onSalva: (
    data: Partial<F24Entry> & { tributo_code: string; importo: number },
    versione?: string,
  ) => Promise<void>;
  onAnteprima?: (mese: number) => Promise<string>;
  /** Segna pagato con la quietanza: senza, il dettaglio resta in sola consultazione. */
  onSegnaPagato?: (input: { id: string; data: string; quietanza: string; notePrima: string | null }) => Promise<void>;
  /** Correggere, annullare, o togliere un pagamento segnato per sbaglio. */
  onCorreggi?: (input: CorrezioneF24) => Promise<void>;
  isSalvando: boolean;
  totaleAPagare: number | null;
  scadentiProssimi30gg: F24Entry[];
  /** «Marzo 2026», «1° trimestre 2026», «Anno 2026»: la testata della stampa e il nome del file. */
  periodoEtichetta?: string;
}

const MESI = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
];

function StatoBadge({ stato }: { stato: F24Entry["stato"] }) {
  const t = useT();
  if (stato === "pagato") {
    return (
      <Badge className="bg-green-100 text-green-800 border-green-200">
        {t("Pagamento dichiarato")}
      </Badge>
    );
  }
  if (stato === "annullato") {
    return (
      <Badge className="bg-gray-100 text-gray-600 border-gray-200">
        {t("Annullato")}
      </Badge>
    );
  }
  return (
    <Badge className="bg-orange-100 text-orange-800 border-orange-200">
      {t("Da pagare")}
    </Badge>
  );
}

interface FormState {
  tributo_code: string;
  importo: string;
  data_scadenza: string;
  mese: string;
  note: string;
}

const defaultForm: FormState = {
  tributo_code: "",
  importo: "",
  data_scadenza: "",
  mese: "",
  note: "",
};

export function F24Generator({
  entries,
  isLoading,
  onSalva,
  isSalvando,
  totaleAPagare,
  readOnly = true,
  periodMonth,
  periodMonths,
  onAnteprima,
  onSegnaPagato,
  onCorreggi,
  periodoEtichetta,
}: Props) {
  const tr = useT();
  const formId = useId();
  const [stampa, setStampa] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [filter, setFilter] = useState("tutti"),
    [search, setSearch] = useState(""),
    [detail, setDetail] = useState<F24Entry | null>(null);
  const [pagamento, setPagamento] = useState({ data: "", quietanza: "" }),
    [segnando, setSegnando] = useState(false);
  const unpaid = entries.filter((entry) => entry.stato === "da_pagare");
  const overdue = unpaid.filter(
    (entry) => fiscalDue(entry.data_scadenza) === "scaduta",
  );
  const upcoming = unpaid.filter(
    (entry) => fiscalDue(entry.data_scadenza) === "prossima",
  );
  const filtered = entries.filter(
    (entry) =>
      fiscalMatch(
        search,
        entry.tributo_code,
        entry.tributo_descrizione,
        notaF24(entry.note),
      ) &&
      (filter === "tutti" ||
        filter === entry.stato ||
        (filter === "scaduti" && overdue.some((r) => r.id === entry.id)) ||
        (filter === "prossimi" && upcoming.some((r) => r.id === entry.id)) ||
        (filter === "senza_data" &&
          entry.stato === "da_pagare" &&
          fiscalDue(entry.data_scadenza) === "mancante")),
  );
  // Il registro esce dalla pagina (30/11/2026): foglio A4 e CSV di quello che si vede, filtri compresi.
  const filtrato = filter !== "tutti" || !!search.trim();
  const periodo = periodoEtichetta ?? (entries[0]?.anno ? `Anno ${entries[0].anno}` : "Registro completo");
  const nomeFile = `registro-f24-${periodo.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  const apriStampa = async () => {
    const azienda = await leggiIntestazioneAzienda(entries[0]?.company_id);
    setStampa(htmlRegistroF24({ azienda, periodo, righe: filtered, filtrato }));
  };
  /** Excel degli stessi versamenti: importi come numeri, intestazione dell'azienda sul foglio. */
  const scaricaExcel = async () => {
    const azienda = await leggiIntestazioneAzienda(entries[0]?.company_id);
    await exportXlsx({
      filename: `${nomeFile}.xlsx`,
      brand: { company_name: azienda.ragione_sociale || undefined, title: "Registro F24", subtitle: periodo },
      sheets: [{ name: "Registro F24", rows: righeExcelRegistroF24(filtered) as unknown[], columns: COLONNE_EXCEL_REGISTRO_F24 }] as never,
    });
  };
  const esportaCsv = () => {
    const url = URL.createObjectURL(new Blob(["﻿" + csvRegistroF24(filtered)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${nomeFile}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const amount = (rows: F24Entry[]) => {
    const total = fiscalAmountTotal(rows.map((entry) => entry.importo));
    return total === null ? tr("Da verificare") : formatCurrency(total);
  };
  const [form, setForm] = useState<FormState>({
    ...defaultForm,
    mese: periodMonth ? String(periodMonth) : "",
  });
  const [saveError, setSaveError] = useState("");
  const [prepared, setPrepared] = useState<{
    versione: string;
    fingerprint: string;
  } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const confirmedPreview = prepared?.fingerprint === JSON.stringify(form);
  // I codici IVA valgono per un mese preciso: nel periodo aperto si propongono solo i suoi.
  const mesi = periodMonth ? [periodMonth] : periodMonths;
  const tributi = TRIBUTI_PREDEFINITI.filter((t) => {
    const mese = meseDelTributo(t.code);
    return mese === null || !mesi || mesi.includes(mese);
  });

  const handleSalva = async () => {
    if (readOnly || !form.tributo_code || !form.importo) return;
    setSaveError("");
    try {
      const amount = Number(form.importo);
      if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        amount > 1e9 ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001
      )
        throw Error(
          "Inserisci un importo positivo con al massimo due decimali",
        );
      if (!onAnteprima || !form.mese)
        throw Error("Mese e verifica del server obbligatori");
      if (
        (periodMonth && Number(form.mese) !== periodMonth) ||
        (periodMonths && !periodMonths.includes(Number(form.mese)))
      )
        throw Error("Il mese deve appartenere al periodo selezionato");
      if (!confirmedPreview) {
        setPreparing(true);
        const fingerprint = JSON.stringify(form);
        const versione = await onAnteprima(Number(form.mese));
        setPrepared({ versione, fingerprint });
        return;
      }
      await onSalva(
        {
          tributo_code: form.tributo_code,
          importo: parseFloat(form.importo),
          data_scadenza: form.data_scadenza || null,
          mese: form.mese ? parseInt(form.mese) : undefined,
          note: form.note || undefined,
        },
        prepared!.versione,
      );
      setPrepared(null);
      setForm({ ...defaultForm, mese: periodMonth ? String(periodMonth) : "" });
      setShowForm(false);
    } catch (e) {
      setPrepared(null);
      setSaveError(
        tr("Registrazione non riuscita. {motivo} Nessun successo confermato.", { motivo: e instanceof Error ? e.message : tr("Verifica codice, importo e riferimento al documento del consulente.") }),
      );
    } finally {
      setPreparing(false);
    }
  };

  const handleCancel = () => {
    setPrepared(null);
    setSaveError("");
    setForm({ ...defaultForm, mese: periodMonth ? String(periodMonth) : "" });
    setShowForm(false);
  };

  return (
    <div className="space-y-4">
      {/* Summary row */}
      <FasciaNumeri>
        <FiscalMetric
          label={tr("Registrazioni da pagare nel periodo")}
          value={
            totaleAPagare === null
              ? "Importo da verificare"
              : formatCurrency(totaleAPagare)
          }
          description={tr("{n} registrazioni gestionali · non una delega trasmessa", { n: unpaid.length })}
          onClick={() => setFilter("da_pagare")}
          active={filter === "da_pagare"}
        />
        <FiscalMetric
          label={tr("Scadute nel periodo")}
          value={overdue.length}
          description={tr("{overdue} · scadenza precedente a oggi", { overdue: amount(overdue) })}
          onClick={() => setFilter("scaduti")}
          active={filter === "scaduti"}
          warning={overdue.length > 0}
        />
        <FiscalMetric
          label={tr("Scadenze del periodo entro 30 giorni")}
          value={upcoming.length}
          description={tr("{upcoming} · oggi incluso", { upcoming: amount(upcoming) })}
          onClick={() => setFilter("prossimi")}
          active={filter === "prossimi"}
        />
      </FasciaNumeri>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-48 flex-1"
          aria-label={tr("Cerca registrazioni F24")}
          placeholder={tr("Codice tributo, descrizione o riferimento…")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <FiscalSelectFilter
          label={tr("Filtro registrazioni F24")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "tutti", label: tr("Tutte le registrazioni") },
            { value: "da_pagare", label: tr("Da pagare · registrate") },
            { value: "scaduti", label: tr("Scadute") },
            { value: "prossimi", label: tr("Entro 30 giorni") },
            { value: "pagato", label: tr("Pagamento dichiarato") },
            { value: "annullato", label: tr("Annullate") },
            { value: "senza_data", label: tr("Senza scadenza valida") },
          ]}
        />
        {(filter !== "tutti" || search) && (
          <Button
            variant="ghost"
            onClick={() => {
              setFilter("tutti");
              setSearch("");
            }}
          >
            {tr("Azzera filtri F24")}
          </Button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => void apriStampa()}>
            <Printer className="mr-1 h-4 w-4" />{tr("Stampa registro")}
          </Button>
          <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => void scaricaExcel()}>
            <FileSpreadsheet className="mr-1 h-4 w-4" />{tr("Excel")}
          </Button>
          <Button variant="outline" size="sm" disabled={!filtered.length} onClick={esportaCsv}>
            <Download className="mr-1 h-4 w-4" />{tr("Esporta CSV")}
          </Button>
        </div>
      </div>
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa}
          title={tr("Registro F24 — anteprima di stampa")} fileName={nomeFile} soloPdf />
      )}
      <p className="text-xs text-muted-foreground">
        {tr("Riepiloghi dell’intero periodo selezionato; i filtri cambiano solo l’elenco. Pagamenti e quietanze non vengono certificati da questa vista.")}
      </p>

      {!showForm && !readOnly ? (
        <Button variant="outline" onClick={() => setShowForm(true)}>
          <Plus className="h-4 w-4 mr-2" />
          {tr("Nuovo F24")}
        </Button>
      ) : showForm && !readOnly ? (
        <div className="border rounded-lg p-4 space-y-4 bg-card">
          <h3 className="text-sm font-semibold">{tr("Nuovo F24")}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${formId}-tributo`}>{tr("Tributo")}</Label>
              <Select
                value={form.tributo_code}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, tributo_code: v, mese: String(meseDelTributo(v) ?? f.mese) }))
                }
              >
                <SelectTrigger id={`${formId}-tributo`}>
                  <SelectValue placeholder={tr("Seleziona tributo...")} />
                </SelectTrigger>
                <SelectContent>
                  {tributi.map((t) => (
                    <SelectItem key={t.code} value={t.code}>
                      {t.code} — {t.descrizione}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-importo`}>{tr("Importo (€)")}</Label>
              <Input
                id={`${formId}-importo`}
                type="number"
                step="0.01"
                min="0"
                placeholder="0,00"
                value={form.importo}
                onChange={(e) =>
                  setForm((f) => ({ ...f, importo: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-scadenza`}>{tr("Data scadenza")}</Label>
              <Input
                id={`${formId}-scadenza`}
                type="date"
                value={form.data_scadenza}
                onChange={(e) =>
                  setForm((f) => ({ ...f, data_scadenza: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-mese`}>{tr("Mese di riferimento")}</Label>
              <Select
                value={form.mese}
                disabled={!!periodMonth || meseDelTributo(form.tributo_code) !== null}
                onValueChange={(v) => setForm((f) => ({ ...f, mese: v }))}
              >
                <SelectTrigger id={`${formId}-mese`}>
                  <SelectValue placeholder={tr("Seleziona mese...")} />
                </SelectTrigger>
                <SelectContent>
                  {MESI.map(
                    (m, i) =>
                      (!periodMonths || periodMonths.includes(i + 1)) && (
                        <SelectItem key={i + 1} value={String(i + 1)}>
                          {tr(m)}
                        </SelectItem>
                      ),
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${formId}-riferimento`}>
                {tr("Riferimento al prospetto del consulente (obbligatorio)")}
              </Label>
              <Textarea
                id={`${formId}-riferimento`}
                placeholder={tr("Note aggiuntive...")}
                value={form.note}
                onChange={(e) =>
                  setForm((f) => ({ ...f, note: e.target.value }))
                }
                rows={2}
              />
            </div>
          </div>

          {confirmedPreview && (
            <div
              role="status"
              className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm"
            >
              {tr("Verifica: codice {codice} · {importo} · mese {mese}.", { codice: form.tributo_code, importo: formatCurrency(Number(form.importo)), mese: form.mese })}
              <p>{tr("Riferimento: {note}. La conferma registra questo importo, senza trasmissioni o pagamenti. Una modifica ai dati richiede una nuova anteprima.", { note: String(form.note ?? "") })}</p>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              onClick={handleSalva}
              disabled={
                isSalvando ||
                preparing ||
                !onAnteprima ||
                !form.mese ||
                !form.tributo_code ||
                !form.importo ||
                form.note.trim().length < 5
              }
              size="sm"
            >
              <Save className="h-4 w-4 mr-1.5" />
              {isSalvando || preparing
                ? tr("Verifica in corso…")
                : confirmedPreview
                  ? tr("Conferma registrazione")
                  : tr("Verifica anteprima")}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleCancel}>
              <X className="h-4 w-4 mr-1.5" />
              {tr("Annulla")}
            </Button>
          </div>
        </div>
      ) : null}
      {saveError && (
        <p role="alert" className="text-sm text-red-700">
          {saveError}
        </p>
      )}

      {/* Table — scroll orizzontale su mobile (6 colonne sfondavano il layout a 375px) */}
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr("Tributo")}</TableHead>
              <TableHead className="text-right">{tr("Importo")}</TableHead>
              <TableHead>{tr("Scadenza")}</TableHead>
              <TableHead>{tr("Mese")}</TableHead>
              <TableHead>{tr("Stato")}</TableHead>
              <TableHead className="text-right">{tr("Azioni")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <Skeleton className="h-4 w-48" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-20 ml-auto" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-16" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-8 w-16 ml-auto" />
                  </TableCell>
                </TableRow>
              ))
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center text-muted-foreground py-8"
                >
                  {entries.length
                    ? tr("Nessuna registrazione corrisponde ai filtri")
                    : tr("Nessun F24 registrato")}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell>
                    <div className="font-medium text-sm">
                      {entry.tributo_code}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {entry.tributo_descrizione}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono text-sm">
                    {fiscalAmountTotal([entry.importo]) === null
                      ? tr("Importo da verificare")
                      : formatCurrency(entry.importo)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {fiscalDate(entry.data_scadenza, tr("Non indicata"))}
                  </TableCell>
                  <TableCell className="text-sm">
                    {entry.mese ? tr(MESI[entry.mese - 1]) : "—"}
                  </TableCell>
                  <TableCell>
                    <StatoBadge stato={entry.stato} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDetail(entry);
                        setPagamento({ data: fiscalToday(), quietanza: "" });
                      }}
                    >
                      {tr("Dati e documenti")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{tr("Registrazione F24 · {tributo_code}", { tributo_code: String(detail?.tributo_code ?? "") })}</DialogTitle>
            <DialogDescription>
              {tr("Consultazione del dato registrato. Non attesta invio, addebito o validità di una quietanza.")}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="rounded-md border p-3">
              <AllegatiFattura companyId={detail.company_id} madre={{ f24Id: detail.id }} sola_lettura={readOnly} titolo={tr("Delega e quietanza")} />
            </div>
          )}
          {detail && (
            <dl className="space-y-3 text-sm">
              {[
                [tr("Importo"), amount([detail])],
                [tr("Scadenza"), fiscalDate(detail.data_scadenza, tr("Non indicata"))],
                [
                  tr("Pagamento dichiarato"),
                  fiscalDate(detail.data_pagamento, tr("Non indicato")),
                ],
                [tr("Riferimento registrato"), notaF24(detail.note) || tr("Non presente")],
                [
                  tr("Documento associato"),
                  detail.pdf_url || tr("Nessun riferimento ad allegato"),
                ],
                [
                  tr("Verifica quietanza"),
                  tr("Non disponibile: occorrono esito, identificativo e corrispondenza con questa registrazione."),
                ],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border p-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="mt-1 break-words">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {detail?.stato === "da_pagare" && !readOnly && onSegnaPagato && (
            <form
              className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setSegnando(true);
                try {
                  await onSegnaPagato({ id: detail.id, data: pagamento.data, quietanza: pagamento.quietanza, notePrima: detail.note });
                  setDetail(null);
                } catch {
                  // il messaggio lo mostra chi salva
                } finally {
                  setSegnando(false);
                }
              }}
            >
              <p className="text-sm font-medium">{tr("Segna pagato")}</p>
              <p className="text-xs text-muted-foreground">
                {tr("Con la data e il riferimento della quietanza (protocollo telematico, CRO o contabile della banca). Esce dal previsionale; se è un errore, lo riporti a «da pagare».")}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="f24-data-pagamento">{tr("Pagato il")}</Label>
                  <Input
                    id="f24-data-pagamento"
                    type="date"
                    max={fiscalToday()}
                    value={pagamento.data}
                    onChange={(e) => setPagamento((v) => ({ ...v, data: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="f24-quietanza">{tr("Riferimento quietanza")}</Label>
                  <Input
                    id="f24-quietanza"
                    value={pagamento.quietanza}
                    placeholder={tr("Protocollo o CRO")}
                    onChange={(e) => setPagamento((v) => ({ ...v, quietanza: e.target.value }))}
                  />
                </div>
              </div>
              <Button type="submit" size="sm" disabled={segnando || !pagamento.data || pagamento.quietanza.trim().length < 5}>
                {tr("Segna pagato")}
              </Button>
            </form>
          )}
          {detail && !readOnly && onCorreggi && <CorreggiF24 key={detail.id} f24={detail} onCorreggi={onCorreggi} onFatto={() => setDetail(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Una registrazione sbagliata: si corregge o si annulla finché è da pagare; segnata pagata per errore, torna da pagare. */
function CorreggiF24({ f24, onCorreggi, onFatto }: { f24: F24Entry; onCorreggi: (i: CorrezioneF24) => Promise<void>; onFatto: () => void }) {
  const tr = useT();
  const id = useId();
  const [azione, setAzione] = useState<AzioneF24 | null>(null);
  const [importo, setImporto] = useState(String(f24.importo ?? ""));
  const [scadenza, setScadenza] = useState(f24.data_scadenza ?? "");
  const [motivo, setMotivo] = useState("");
  const [salvo, setSalvo] = useState(false);
  if (f24.stato === "annullato") return null;
  if (pagatoInPrimaNota(f24)) {
    return <p className="rounded-lg border p-3 text-sm text-muted-foreground">{tr("È pagato con un movimento di Prima nota: per correggerlo elimina o storna quel movimento, e l'F24 torna da pagare.")}</p>;
  }
  const dallaLiquidazione = daLiquidazioneIva(f24);
  const testi: Record<AzioneF24, [string, string]> = {
    correggi: [tr("Correggi"), tr("Cambia l'importo o la scadenza. La correzione resta scritta nel riferimento.")],
    annulla: [tr("Annulla la registrazione"), tr("Esce dai totali e dal previsionale. Lo stesso tributo si può registrare di nuovo.")],
    riporta: [tr("Riporta a da pagare"), tr("Per un pagamento segnato per errore. La scrittura in contabilità si aggiorna al prossimo giro.")],
  };
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap gap-2">
        {(f24.stato === "pagato" ? ["riporta"] as const : dallaLiquidazione ? ["annulla"] as const : ["correggi", "annulla"] as const).map((a) => (
          <Button key={a} type="button" size="sm" variant={azione === a ? "secondary" : "outline"} aria-expanded={azione === a} onClick={() => setAzione(azione === a ? null : a)}>
            {testi[a][0]}
          </Button>
        ))}
      </div>
      {dallaLiquidazione && f24.stato === "da_pagare" && (
        <p className="text-xs text-muted-foreground">{tr("L'importo viene dalla liquidazione IVA: per cambiarlo riapri la liquidazione, correggila e confermala di nuovo.")}</p>
      )}
      {azione && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setSalvo(true);
            try {
              await onCorreggi({ f24, azione, motivo, ...(azione === "correggi" ? { importo: Number(importo), data_scadenza: scadenza || null } : {}) });
              onFatto();
            } catch {
              // il messaggio lo mostra chi salva
            } finally {
              setSalvo(false);
            }
          }}
        >
          <p className="text-xs text-muted-foreground">{testi[azione][1]}</p>
          {azione === "correggi" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`${id}-importo`}>{tr("Importo (€)")}</Label>
                <Input id={`${id}-importo`} type="number" step="0.01" min="0.01" value={importo} onChange={(e) => setImporto(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${id}-scadenza`}>{tr("Data scadenza")}</Label>
                <Input id={`${id}-scadenza`} type="date" value={scadenza} onChange={(e) => setScadenza(e.target.value)} />
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor={`${id}-motivo`}>{tr("Motivo")}</Label>
            <Input id={`${id}-motivo`} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
          <Button type="submit" size="sm" variant={azione === "annulla" ? "destructive" : "default"} disabled={salvo || motivo.trim().length < 5 || (azione === "correggi" && !(Number(importo) > 0))}>
            {testi[azione][0]}
          </Button>
        </form>
      )}
    </div>
  );
}
