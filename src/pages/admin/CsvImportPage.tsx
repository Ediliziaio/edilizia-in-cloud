import { useState, useRef, type ReactNode } from "react";
import { AvvisoArancio } from "@/components/admin/settings/AvvisoArancio";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { escapeCsvCell } from "@/lib/csvExport";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, Download, Loader2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  parseCsv,
  validatePIVA,
  validateEmail,
  useRunCsvImport,
} from "@/hooks/superadmin/useCsvImport";
import type {
  ParsedCsvData,
  ColumnMapping,
  ImportError,
} from "@/hooks/superadmin/useCsvImport";

// ─── Costanti campi target ────────────────────────────────

type CampoTarget = keyof ColumnMapping;

const CAMPI_TARGET: Array<{ campo: CampoTarget; label: string }> = [
  { campo: "ragione_sociale", label: "Ragione sociale" },
  { campo: "piva", label: "P.IVA" },
  { campo: "email", label: "Email" },
  { campo: "telefono", label: "Telefono" },
  { campo: "regione", label: "Regione" },
  { campo: "comune", label: "Comune" },
  { campo: "settore", label: "Settore" },
  { campo: "dimensione", label: "Dimensione azienda" },
];

// ─── Progress step wizard ─────────────────────────────────

const PASSI = ["File", "Colonne", "Anteprima", "Risultato"];

function ProgressStep({ stepCorrente }: { stepCorrente: number }) {
  return (
    <ol aria-label={`Step ${stepCorrente} di ${PASSI.length}`} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
      {PASSI.map((nome, i) => {
        const step = i + 1;
        return (
          <li key={nome} aria-current={step === stepCorrente ? "step" : undefined}
            className={cn("flex items-center gap-1.5", step === stepCorrente ? "font-semibold" : "text-muted-foreground")}>
            <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border text-[11px] tabular-nums", step === stepCorrente && "border-orange-300 bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-200")}>
              {step < stepCorrente ? <Check aria-hidden="true" className="h-3 w-3" /> : step}
            </span>
            {nome}
          </li>
        );
      })}
    </ol>
  );
}

/** I pulsanti in fondo a ogni passo. */
const Piede = ({ children }: { children: ReactNode }) => <div className="flex justify-end gap-2 max-sm:[&>*]:flex-1">{children}</div>;

// ─── Step 1: Upload ───────────────────────────────────────

interface Step1Props {
  onAvanti: (
    file: File,
    dati: ParsedCsvData,
    fonte: string,
    note: string
  ) => void;
}

function Step1Upload({ onAvanti }: Step1Props) {
  const [file, setFile] = useState<File | null>(null);
  const [dati, setDati] = useState<ParsedCsvData | null>(null);
  const [fonte, setFonte] = useState("");
  const [note, setNote] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

  async function elaboraFile(f: File) {
    setErrore(null);
    if (!f.name.endsWith(".csv")) {
      setErrore("Accetta solo file .csv");
      return;
    }
    if (f.size > MAX_BYTES) {
      setErrore("File troppo grande (max 10 MB)");
      return;
    }

    try {
      const testo = await f.text();
      const parsed = parseCsv(testo);

      if (parsed.headers.length === 0 || parsed.totalRows === 0) {
        setErrore("Il file CSV è vuoto o non ha righe dati");
        return;
      }

      setFile(f);
      setDati(parsed);
    } catch {
      setErrore("Errore nella lettura del file");
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void elaboraFile(f);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) void elaboraFile(f);
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return (
    <div className="space-y-3">
      {/* Anche trascinando il file, non solo col clic */}
      <button
        type="button"
        className={cn("flex w-full flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors",
          isDragOver ? "border-primary bg-primary/5" : "hover:border-primary/50")}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
      >
        <Upload aria-hidden="true" className="h-6 w-6 text-muted-foreground" />
        <span className="text-sm font-medium">Trascina qui il tuo CSV o clicca per selezionare</span>
        <span className="text-xs text-muted-foreground">Solo file .csv, max 10 MB</span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept=".csv"
        aria-label="File CSV"
        className="hidden"
        onChange={handleFileChange}
      />

      {file && dati && (
        <p className="flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium" title={file.name}>{file.name}</span>
          <span className="shrink-0 tabular-nums text-muted-foreground">{formatBytes(file.size)} · {dati.totalRows} righe · {dati.headers.length} colonne</span>
        </p>
      )}

      {errore && (
        <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errore}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="csv-fonte" className="text-xs">Fonte *</Label>
          <Input
            id="csv-fonte"
            className="h-9"
            placeholder="es. Fiera Milano 2026"
            value={fonte}
            onChange={(e) => setFonte(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="csv-note" className="text-xs">Note (opzionale)</Label>
          <Textarea
            id="csv-note"
            className="min-h-9 resize-none"
            rows={2}
            placeholder="Informazioni aggiuntive sull'import..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>

      <Piede>
        <Button
          size="sm"
          disabled={!file || !dati || !fonte.trim()}
          onClick={() => {
            if (file && dati) onAvanti(file, dati, fonte, note);
          }}
        >
          Avanti <ArrowRight aria-hidden="true" className="ml-1.5 h-3.5 w-3.5" />
        </Button>
      </Piede>
    </div>
  );
}

// ─── Step 2: Mapping colonne ──────────────────────────────

interface Step2Props {
  headers: string[];
  mapping: ColumnMapping;
  onChange: (mapping: ColumnMapping) => void;
  onIndietro: () => void;
  onAvanti: () => void;
}

function Step2Mapping({ headers, mapping, onChange, onIndietro, onAvanti }: Step2Props) {
  const NESSUNA_SELEZIONE = "__nessuna__";

  function aggiornaMapping(campo: CampoTarget, colonna: string) {
    onChange({
      ...mapping,
      [campo]: colonna === NESSUNA_SELEZIONE ? undefined : colonna,
    });
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">Mappatura colonne CSV <span className="font-normal text-muted-foreground">— associa le colonne del tuo file ai campi di destinazione</span></h3>

      <div className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
        {CAMPI_TARGET.map(({ campo, label }) => (
          <div key={campo} className="grid grid-cols-2 items-center gap-3">
            <Label htmlFor={`csv-${campo}`} className="text-xs">{label}</Label>
            <Select
              value={mapping[campo] ?? NESSUNA_SELEZIONE}
              onValueChange={(v) => aggiornaMapping(campo, v)}
            >
              <SelectTrigger id={`csv-${campo}`} className="h-8 text-xs">
                <SelectValue placeholder="— Non mappare —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NESSUNA_SELEZIONE}>— Non mappare —</SelectItem>
                {headers.map((h) => (
                  <SelectItem key={h} value={h}>
                    {h}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>

      <Piede>
        <Button variant="outline" size="sm" onClick={onIndietro}><ArrowLeft aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" /> Indietro</Button>
        <Button size="sm" onClick={onAvanti}>Avanti <ArrowRight aria-hidden="true" className="ml-1.5 h-3.5 w-3.5" /></Button>
      </Piede>
    </div>
  );
}

// ─── Step 3: Preview ──────────────────────────────────────

interface Step3Props {
  dati: ParsedCsvData;
  mapping: ColumnMapping;
  onIndietro: () => void;
  onImporta: () => void;
}

function validaRiga(
  riga: Record<string, string>,
  mapping: ColumnMapping
): Map<string, string> {
  // Map<colonnaCSV, messaggioErrore>
  const errori = new Map<string, string>();

  if (mapping.piva) {
    const piva = riga[mapping.piva] ?? "";
    if (piva && !validatePIVA(piva)) {
      errori.set(mapping.piva, "P.IVA non valida");
    }
  }

  if (mapping.email) {
    const email = riga[mapping.email] ?? "";
    if (email && !validateEmail(email)) {
      errori.set(mapping.email, "Email non valida");
    }
  }

  return errori;
}

function Step3Preview({ dati, mapping, onIndietro, onImporta }: Step3Props) {
  const anteprima = dati.rows.slice(0, 10);
  const colonneVisibili = Object.values(mapping).filter(Boolean) as string[];

  // Conta righe con errori sull'intero dataset
  let righeConErrori = 0;
  for (const riga of dati.rows) {
    if (validaRiga(riga, mapping).size > 0) righeConErrori++;
  }

  const colonne = CAMPI_TARGET.filter(({ campo }) => mapping[campo]);

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">Anteprima dati <span className="font-normal text-muted-foreground">— prime 10 righe del file con le colonne mappate</span></h3>

      {righeConErrori > 0 && (
        <AvvisoArancio>
          {righeConErrori} {righeConErrori === 1 ? "riga" : "righe"} con errori di validazione (saranno saltate)
        </AvvisoArancio>
      )}

      {colonneVisibili.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Nessuna colonna mappata. Torna indietro per configurare il mapping.
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead className="w-10">#</TableHead>
                {colonne.map(({ campo, label }) => <TableHead key={campo}>{label}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {anteprima.map((riga, idx) => {
                const errori = validaRiga(riga, mapping);
                return (
                  <TableRow key={idx} className="whitespace-nowrap">
                    <TableCell className="tabular-nums text-muted-foreground">{idx + 2}</TableCell>
                    {colonne.map(({ campo }) => {
                      const colonnaCSV = mapping[campo] as string;
                      const valore = riga[colonnaCSV] ?? "";
                      const msgErrore = errori.get(colonnaCSV);
                      return (
                        <TableCell key={campo} title={msgErrore ?? valore} className={cn("max-w-56 truncate", msgErrore && "font-medium text-destructive")}>
                          {valore || "—"}{msgErrore && <span className="font-normal"> ({msgErrore})</span>}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Piede>
        <Button variant="outline" size="sm" onClick={onIndietro}><ArrowLeft aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" /> Indietro</Button>
        <Button size="sm" onClick={onImporta}>Importa <ArrowRight aria-hidden="true" className="ml-1.5 h-3.5 w-3.5" /></Button>
      </Piede>
    </div>
  );
}

// ─── Step 4: Risultato ────────────────────────────────────

interface Step4Props {
  totalRows: number;
  importedRows: number;
  failedRows: number;
  errori: ImportError[];
  /** Perché l'import si è fermato prima di lavorare le righe. */
  motivoErrore?: string;
  inProgress: boolean;
  onNuovoImport: () => void;
}

function Step4Risultato({
  totalRows,
  importedRows,
  failedRows,
  errori,
  motivoErrore,
  inProgress,
  onNuovoImport,
}: Step4Props) {
  const percentuale = totalRows > 0 ? Math.round((importedRows / totalRows) * 100) : 0;

  function esportaErroriCsv() {
    const header = "Riga,Campo,Valore,Motivo\n";
    const righe = errori
      .map((e) =>
        [e.row, e.field, e.value, e.message]
          .map((v) => escapeCsvCell(v as string | number, ","))
          .join(","),
      )
      .join("\n");

    const blob = new Blob([header + righe], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `errori-import-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (inProgress) {
    return (
      <div className="space-y-2 py-6 text-center">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
        <p className="text-sm font-medium">Import in corso...</p>
        <p className="text-xs text-muted-foreground">Stiamo importando i tuoi dati, attendi qualche secondo</p>
        <Progress value={percentuale} className="mx-auto max-w-xs" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {motivoErrore ? (
        <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
          <AlertCircle aria-hidden="true" className="h-4 w-4" />
          <AlertTitle className="text-sm leading-snug">Import non riuscito</AlertTitle>
          <AlertDescription className="text-xs">{motivoErrore}</AlertDescription>
        </Alert>
      ) : importedRows === 0 ? (
        <AvvisoArancio titolo="Nessuna riga importata">
          {failedRows} {failedRows === 1 ? "riga saltata" : "righe saltate"}{errori.length > 0 && ": il motivo è nel dettaglio qui sotto"}.
        </AvvisoArancio>
      ) : (
        <p role="status" className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>
            <strong className="font-semibold">Import completato</strong>{" "}
            <span className="tabular-nums text-muted-foreground">
              {importedRows} {importedRows === 1 ? "riga importata" : "righe importate"}, {failedRows} {failedRows === 1 ? "saltata" : "saltate"}
            </span>
          </span>
        </p>
      )}

      {errori.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Dettaglio errori ({errori.length})</h3>
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={esportaErroriCsv}>
              <Download aria-hidden="true" />Esporta errori CSV
            </Button>
          </div>
          <div className="overflow-hidden rounded-lg border">
            <Table wrapperClassName="max-h-64">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16 text-right">Riga</TableHead>
                  <TableHead>Campo</TableHead>
                  <TableHead>Valore</TableHead>
                  <TableHead>Motivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {errori.map((e, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="text-right tabular-nums">{e.row}</TableCell>
                    <TableCell className="font-mono text-xs">{e.field}</TableCell>
                    <TableCell className="max-w-40 truncate" title={e.value}>{e.value || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{e.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <Piede><Button size="sm" onClick={onNuovoImport}>Nuovo import</Button></Piede>
    </div>
  );
}

// ─── Pagina principale ────────────────────────────────────

export default function CsvImportPage() {
  const [step, setStep] = useState(1);

  // Dati Step 1
  const [file, setFile] = useState<File | null>(null);
  const [datiCsv, setDatiCsv] = useState<ParsedCsvData | null>(null);
  const [fonte, setFonte] = useState("");
  const [note, setNote] = useState("");

  // Dati Step 2
  const [mapping, setMapping] = useState<ColumnMapping>({});

  // Dati Step 4
  const [risultato, setRisultato] = useState<{
    importedRows: number;
    failedRows: number;
    errors: ImportError[];
    motivoErrore?: string;
  } | null>(null);

  const { mutate: avviaImport, isPending: inProgress } = useRunCsvImport();

  function handleStep1Avanti(
    f: File,
    dati: ParsedCsvData,
    _fonte: string,
    _note: string
  ) {
    setFile(f);
    setDatiCsv(dati);
    setFonte(_fonte);
    setNote(_note);
    setMapping({});
    setStep(2);
  }

  function handleImporta() {
    if (!datiCsv || !file) return;
    setStep(4);

    avviaImport(
      {
        filename: file.name,
        source: fonte,
        notes: note,
        parsedData: datiCsv,
        mapping,
      },
      {
        onSuccess: (res) => {
          setRisultato(res);
        },
        onError: (err) => {
          setRisultato({ importedRows: 0, failedRows: datiCsv.totalRows, errors: [], motivoErrore: err.message });
        },
      }
    );
  }

  function resetWizard() {
    setStep(1);
    setFile(null);
    setDatiCsv(null);
    setFonte("");
    setNote("");
    setMapping({});
    setRisultato(null);
  }

  return (
    <Card>
      <CardContent className="space-y-3 p-3 sm:p-4">
        <p className="text-xs text-muted-foreground">Importa contatti e lead da file CSV in pochi passi</p>
        <ProgressStep stepCorrente={step} />

        {step === 1 && <Step1Upload onAvanti={handleStep1Avanti} />}

        {step === 2 && datiCsv && (
          <Step2Mapping
            headers={datiCsv.headers}
            mapping={mapping}
            onChange={setMapping}
            onIndietro={() => setStep(1)}
            onAvanti={() => setStep(3)}
          />
        )}

        {step === 3 && datiCsv && (
          <Step3Preview
            dati={datiCsv}
            mapping={mapping}
            onIndietro={() => setStep(2)}
            onImporta={handleImporta}
          />
        )}

        {step === 4 && (
          <Step4Risultato
            totalRows={datiCsv?.totalRows ?? 0}
            importedRows={risultato?.importedRows ?? 0}
            failedRows={risultato?.failedRows ?? 0}
            errori={risultato?.errors ?? []}
            motivoErrore={risultato?.motivoErrore}
            // Finché non c'è un esito l'import è in corso: mai un «nessuna riga» di passaggio
            inProgress={inProgress || !risultato}
            onNuovoImport={resetWizard}
          />
        )}
      </CardContent>
    </Card>
  );
}
