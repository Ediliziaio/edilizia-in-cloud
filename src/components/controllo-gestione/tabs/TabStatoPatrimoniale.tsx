import { useMemo, useState } from "react";
import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle2, Scale } from "lucide-react";
import {
  useStatoPatrimoniale,
  useSPMultiAnno,
  type SPResult,
} from "@/hooks/controlloGestione/useStatoPatrimoniale";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Risposta } from "@/components/controllo-gestione/ui/Risposta";
import { SPColumns } from "@/components/controllo-gestione/ui/SPColumns";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { EmptyState } from "@/components/controllo-gestione/ui/EmptyState";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { Link } from "react-router-dom";
import { indiziQuadratura, vociSenzaFonte } from "@/lib/controlloGestione/statoPatrimoniale";
import { cn } from "@/lib/utils";
import { ExportButton } from "@/components/controllo-gestione/ui/ExportButton";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { Printer } from "lucide-react";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { htmlStatoPatrimoniale, vociAttivo, vociPassivo } from "@/lib/contabilita/stampaBilancio";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Button, Card, CardContent, CardHeader, CardTitle, RIGA_TOTALE, TABELLA, ToggleGroup, ToggleGroupItem } from "@/components/controllo-gestione/ui/stile";

interface TabStatoPatrimonialeProps {
  anno: number;
}

type Vista = "anno" | "confronto";

export function TabStatoPatrimoniale({ anno }: TabStatoPatrimonialeProps) {
  const t = useT();
  const [vista, setVista] = useState<Vista>("anno");

  const ViewSwitcher = (
    <ToggleGroup
      type="single"
      value={vista}
      onValueChange={(v) => v && setVista(v as Vista)}
      className="justify-start"
    >
      <ToggleGroupItem value="anno" variant="outline" size="sm">
        {t("Bilancio anno")}
      </ToggleGroupItem>
      <ToggleGroupItem value="confronto" variant="outline" size="sm">
        {t("Confronto multi-anno")}
      </ToggleGroupItem>
    </ToggleGroup>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {ViewSwitcher}
        <div className="flex items-center gap-2">
          <SPStampaButton anno={anno} />
          <SPExportButton anno={anno} />
          <EsportaMenu anno={anno} sezioni={["sp"]} titolo="Stato patrimoniale" />
        </div>
      </div>
      {vista === "anno" ? (
        <SPSingleAnnoView anno={anno} />
      ) : (
        <SPConfrontoView anno={anno} />
      )}
    </div>
  );
}

/**
 * Stampa lo stato patrimoniale su A4 (09/11/2026). Prima si poteva solo
 * scaricarlo in Excel o dentro il «Pacchetto banca», che è un documento per
 * la banca: chi voleva portarlo al commercialista non aveva un foglio.
 */
function SPStampaButton({ anno }: { anno: number }) {
  const t = useT();
  const sp = useStatoPatrimoniale(anno);
  const anagrafica = useAnagraficaAzienda();
  const [html, setHtml] = useState<string | null>(null);
  if (!sp.data) return null;
  const a = anagrafica.data;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          setHtml(
            htmlStatoPatrimoniale({
              azienda: {
                ragione_sociale: a?.ragione_sociale ?? "",
                partita_iva: a?.partita_iva ?? null,
                codice_fiscale: a?.codice_fiscale ?? null,
                indirizzo_via: a?.indirizzo_via ?? null,
                indirizzo_numero_civico: a?.indirizzo_numero_civico ?? null,
                indirizzo_cap: a?.indirizzo_cap ?? null,
                indirizzo_comune: a?.indirizzo_comune ?? null,
                indirizzo_provincia: a?.indirizzo_provincia ?? null,
                logo_url: a?.logo_url ?? null,
              },
              attivo: vociAttivo(sp.data!.attivo as unknown as Record<string, number>),
              passivo: vociPassivo(sp.data!.passivo as unknown as Record<string, number>),
              anno,
              dataRiferimento: sp.data!.meta?.data_riferimento ?? null,
              quadratura: sp.data!.quadratura,
            }),
          )
        }
      >
        <Printer className="mr-2 h-4 w-4" />{t("Stampa")}
      </Button>
      {html && (
        <PrintPreviewModal
          open
          onOpenChange={(v) => { if (!v) setHtml(null); }}
          htmlContent={html}
          title={t("Stato patrimoniale — anteprima di stampa")}
          fileName={`stato-patrimoniale-${anno}`}
          soloPdf
        />
      )}
    </>
  );
}

function SPExportButton({ anno }: { anno: number }) {
  const sp = useStatoPatrimoniale(anno);
  if (!sp.data) return null;
  const { attivo, passivo } = sp.data;

  const formatRows = () => {
    const rows: { codice: string; label: string; valore: number; tipo: string }[] = [];
    // ATTIVO
    rows.push({ codice: "A", label: "ATTIVO", valore: 0, tipo: "subtot_grasso" });
    rows.push({ codice: "01", label: "Imm. immateriali", valore: attivo.imm_immateriali, tipo: "voce" });
    rows.push({ codice: "02", label: "Imm. materiali", valore: attivo.imm_materiali, tipo: "voce" });
    rows.push({ codice: "03", label: "Imm. finanziarie", valore: attivo.imm_finanziarie, tipo: "voce" });
    rows.push({ codice: "AF", label: "Attivo fisso TOT", valore: attivo.attivo_fisso, tipo: "subtot" });
    rows.push({ codice: "04", label: "Rimanenze", valore: attivo.rimanenze, tipo: "voce" });
    rows.push({ codice: "04b", label: "Lavori in corso", valore: attivo.lavori_in_corso ?? 0, tipo: "voce" });
    rows.push({ codice: "05", label: "Crediti clienti", valore: attivo.crediti_clienti, tipo: "voce" });
    rows.push({ codice: "06", label: "Crediti tributari", valore: attivo.crediti_tributari, tipo: "voce" });
    rows.push({ codice: "07", label: "Anticipi fornitori", valore: attivo.anticipi_fornitori, tipo: "voce" });
    rows.push({ codice: "LD", label: "Liq. differite TOT", valore: attivo.liquidita_differite, tipo: "subtot" });
    rows.push({ codice: "08", label: "Cassa", valore: attivo.cassa, tipo: "voce" });
    rows.push({ codice: "09", label: "Banche +", valore: attivo.banche_positive, tipo: "voce" });
    rows.push({ codice: "LI", label: "Liq. immediate TOT", valore: attivo.liquidita_immediate, tipo: "subtot" });
    rows.push({ codice: "AC", label: "Attivo Circ. TOT", valore: attivo.attivo_circolante, tipo: "subtot" });
    rows.push({ codice: "TA", label: "TOTALE ATTIVO", valore: attivo.totale, tipo: "subtot_grasso" });
    // PASSIVO
    rows.push({ codice: "P", label: "PASSIVO", valore: 0, tipo: "subtot_grasso" });
    rows.push({ codice: "10", label: "Capitale", valore: passivo.capitale_sociale, tipo: "voce" });
    rows.push({ codice: "11", label: "Riserve", valore: passivo.riserve, tipo: "voce" });
    rows.push({ codice: "12", label: "Utile esercizio", valore: passivo.utile_esercizio, tipo: "voce" });
    rows.push({ codice: "MP", label: "Mezzi propri TOT", valore: passivo.mezzi_propri, tipo: "subtot" });
    rows.push({ codice: "13", label: "TFR", valore: passivo.fondo_tfr, tipo: "voce" });
    rows.push({ codice: "14", label: "Fondi rischi", valore: passivo.fondi_rischi, tipo: "voce" });
    rows.push({ codice: "15", label: "Mutui oltre 12 mesi", valore: passivo.mutui_mlt, tipo: "voce" });
    rows.push({ codice: "PC", label: "Pas. Consol. TOT", valore: passivo.pas_consolidato, tipo: "subtot" });
    rows.push({ codice: "16", label: "Banche -", valore: passivo.banche_negative, tipo: "voce" });
    rows.push({ codice: "16b", label: "Mutui entro 12 mesi", valore: passivo.mutui_breve ?? 0, tipo: "voce" });
    rows.push({ codice: "17", label: "Debiti forn.", valore: passivo.debiti_fornitori, tipo: "voce" });
    rows.push({ codice: "18", label: "Debiti trib.", valore: passivo.debiti_tributari, tipo: "voce" });
    rows.push({ codice: "19", label: "Debiti pers.", valore: passivo.debiti_personale, tipo: "voce" });
    rows.push({ codice: "20", label: "Debiti prev.", valore: passivo.debiti_previdenziali, tipo: "voce" });
    rows.push({ codice: "PR", label: "Pas. Corrente TOT", valore: passivo.pas_corrente, tipo: "subtot" });
    rows.push({ codice: "TP", label: "TOTALE PASSIVO", valore: passivo.totale, tipo: "subtot_grasso" });
    return rows;
  };

  return (
    <ExportButton
      onExport={async () => {
        await exportXlsx({
          filename: `stato_patrimoniale_${anno}.xlsx`,
          brand: { title: "Stato Patrimoniale Riclassificato", subtitle: `Esercizio ${anno}` },
          sheets: [{
            name: `SP ${anno}`,
            columns: [
              { header: "Cod", key: "codice", width: 6 },
              { header: "Voce", key: "label", width: 30 },
              { header: "Importo", key: "valore", width: 18, type: "number" },
            ],
            rows: formatRows(),
            rowStyle: (row) => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const t = (row as any).tipo as string;
              if (t === "subtot_grasso") return "total";
              if (t === "subtot") return "subtot";
              return "normal";
            },
          }],
        });
      }}
    />
  );
}

function SPSingleAnnoView({ anno }: { anno: number }) {
  const t = useT();
  const sp = useStatoPatrimoniale(anno);

  if (sp.isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-[500px] rounded-xl" />
        <Skeleton className="h-[500px] rounded-xl" />
      </div>
    );
  }
  if (sp.isError) return <ErrorBlock onRetry={() => sp.refetch()} />;
  if (!sp.data) return null;

  const { attivo, passivo, quadratura } = sp.data;

  if (attivo.totale === 0 && passivo.totale === 0) {
    return (
      <EmptyState
        title={t("Stato patrimoniale vuoto")}
        description={t("Non ho dati patrimoniali per il {anno}. Carica i cespiti e il patrimonio netto per popolare l'attivo fisso e i mezzi propri.", { anno: String(anno ?? "") })}
      />
    );
  }

  const manuali = vociSenzaFonte(sp.data);
  const indizi = quadratura.quadrato ? [] : indiziQuadratura(attivo, passivo, quadratura.differenza, manuali);

  return (
    <div className="space-y-4">
      <Risposta
        tono={passivo.mezzi_propri < 0 ? "male" : quadratura.quadrato ? "bene" : "attenzione"}
        frase={passivo.mezzi_propri < 0
          ? t("I debiti superano quello che l'azienda possiede di {importo}.", { importo: formatCurrency(-passivo.mezzi_propri) })
          : t("Tolti i debiti, nell'azienda ci sono {importo} tuoi.", { importo: formatCurrency(passivo.mezzi_propri) })}
        perche={quadratura.quadrato ? undefined : t("Il numero non è ancora definitivo: mancano dei dati.")}
      />
      <FasciaNumeri>
        <Dato nome={t("Quello che hai")} valore={formatCurrency(attivo.totale)} nota={t("Totale attivo")} />
        <Dato nome={t("Soldi in cassa e in banca")} valore={formatCurrency(attivo.liquidita_immediate)} nota={t("Saldo contabile. In «Cassa» c'è il disponibile")} />
        <Dato nome={t("Da incassare dai clienti")} valore={formatCurrency(attivo.crediti_clienti)} />
        <Dato nome={t("Debiti entro 12 mesi")} valore={formatCurrency(passivo.pas_corrente)} />
        <Dato nome={t("Debiti oltre 12 mesi")} valore={formatCurrency(passivo.pas_consolidato)} />
        <Dato nome={t("Soldi tuoi (mezzi propri)")} valore={formatCurrency(passivo.mezzi_propri)} />
      </FasciaNumeri>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="text-muted-foreground">{t("Al {data_riferimento}", { data_riferimento: formatDate(sp.data.meta.data_riferimento) })}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
            quadratura.quadrato
              ? "bg-card text-emerald-700 ring-border dark:text-emerald-400"
              : "bg-muted text-foreground ring-border",
          )}
        >
          {quadratura.quadrato ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <Scale className="h-3.5 w-3.5" aria-hidden />}
          {quadratura.quadrato
            ? t("Impieghi e fonti quadrano")
            : t("Differenza da spiegare: {valore}", { valore: formatCurrency(Math.abs(quadratura.differenza)) })}
        </span>
      </div>
      {!quadratura.quadrato && indizi.length > 0 && (
        <details className="rounded-lg border bg-card p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            {t("Cosa manca ({n}):", { n: indizi.length })} {quadratura.differenza > 0 ? t("fonti non registrate") : t("impieghi non registrati")}
          </summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-muted-foreground">
            {indizi.map((i) => (
              <li key={i.testo}>
                {i.testo}
                {i.href && i.cta && (
                  <>
                    {" "}
                    <Link to={i.href} className="font-medium text-foreground underline underline-offset-2">{i.cta}</Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <SPColumns attivo={attivo} passivo={passivo} vociManuali={manuali} differenza={quadratura.differenza} />
    </div>
  );
}

// ── Vista Confronto Multi-Anno ─────────────────────────────────────────────

type LivelloRiga = "voce" | "subtot" | "totale";

interface RigaConfronto {
  label: string;
  livello: LivelloRiga;
  /** Estrae il valore dal SPResult per la sezione interessata. */
  pick: (sp: SPResult) => number;
  /**
   * Per le voci di DEBITO/passività un aumento è NEGATIVO: il delta va colorato
   * al contrario (aumento = rosso, calo = verde). Il patrimonio netto e l'attivo
   * seguono la logica normale (aumento = verde). Prima ogni aumento era verde
   * anche sui debiti → un mutuo che cresce sembrava "buono".
   */
  higherIsWorse?: boolean;
}

const RIGHE_ATTIVO: RigaConfronto[] = [
  { label: "Imm. immateriali", livello: "voce", pick: (sp) => sp.attivo.imm_immateriali },
  { label: "Imm. materiali", livello: "voce", pick: (sp) => sp.attivo.imm_materiali },
  { label: "Imm. finanziarie", livello: "voce", pick: (sp) => sp.attivo.imm_finanziarie },
  { label: "Attivo fisso TOT", livello: "subtot", pick: (sp) => sp.attivo.attivo_fisso },
  { label: "Rimanenze", livello: "voce", pick: (sp) => sp.attivo.rimanenze },
  { label: "Lavori in corso", livello: "voce", pick: (sp) => sp.attivo.lavori_in_corso ?? 0 },
  { label: "Crediti clienti", livello: "voce", pick: (sp) => sp.attivo.crediti_clienti },
  { label: "Crediti tributari", livello: "voce", pick: (sp) => sp.attivo.crediti_tributari },
  { label: "Anticipi fornitori", livello: "voce", pick: (sp) => sp.attivo.anticipi_fornitori },
  { label: "Liq. differite TOT", livello: "subtot", pick: (sp) => sp.attivo.liquidita_differite },
  { label: "Cassa", livello: "voce", pick: (sp) => sp.attivo.cassa },
  { label: "Banche +", livello: "voce", pick: (sp) => sp.attivo.banche_positive },
  { label: "Liq. immediate TOT", livello: "subtot", pick: (sp) => sp.attivo.liquidita_immediate },
  { label: "Attivo Circ. TOT", livello: "subtot", pick: (sp) => sp.attivo.attivo_circolante },
  { label: "TOTALE ATTIVO", livello: "totale", pick: (sp) => sp.attivo.totale },
];

const RIGHE_PASSIVO: RigaConfronto[] = [
  // Patrimonio netto: aumento = buono (verde).
  { label: "Capitale", livello: "voce", pick: (sp) => sp.passivo.capitale_sociale },
  { label: "Riserve", livello: "voce", pick: (sp) => sp.passivo.riserve },
  { label: "Utile esercizio", livello: "voce", pick: (sp) => sp.passivo.utile_esercizio },
  { label: "Mezzi propri TOT", livello: "subtot", pick: (sp) => sp.passivo.mezzi_propri },
  // Debiti/passività: aumento = negativo (rosso).
  { label: "TFR", livello: "voce", pick: (sp) => sp.passivo.fondo_tfr, higherIsWorse: true },
  { label: "Fondi rischi", livello: "voce", pick: (sp) => sp.passivo.fondi_rischi, higherIsWorse: true },
  { label: "Mutui oltre 12 mesi", livello: "voce", pick: (sp) => sp.passivo.mutui_mlt, higherIsWorse: true },
  { label: "Pas. Consol. TOT", livello: "subtot", pick: (sp) => sp.passivo.pas_consolidato, higherIsWorse: true },
  { label: "Banche -", livello: "voce", pick: (sp) => sp.passivo.banche_negative, higherIsWorse: true },
  { label: "Mutui entro 12 mesi", livello: "voce", pick: (sp) => sp.passivo.mutui_breve ?? 0, higherIsWorse: true },
  { label: "Debiti forn.", livello: "voce", pick: (sp) => sp.passivo.debiti_fornitori, higherIsWorse: true },
  { label: "Debiti trib.", livello: "voce", pick: (sp) => sp.passivo.debiti_tributari, higherIsWorse: true },
  { label: "Debiti pers.", livello: "voce", pick: (sp) => sp.passivo.debiti_personale, higherIsWorse: true },
  { label: "Debiti prev.", livello: "voce", pick: (sp) => sp.passivo.debiti_previdenziali, higherIsWorse: true },
  { label: "Pas. Corrente TOT", livello: "subtot", pick: (sp) => sp.passivo.pas_corrente, higherIsWorse: true },
  // Totale passivo = totale attivo per costruzione: neutro, nessun segnale buono/cattivo.
  { label: "TOTALE PASSIVO", livello: "totale", pick: (sp) => sp.passivo.totale },
];

function calcDeltaPct(curr: number, prev: number): number | null {
  if (prev === 0) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

function formatPctDelta(delta: number): string {
  const sign = delta >= 0 ? "+" : "";
  return `${sign}${new Intl.NumberFormat(intlCampo(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(delta)}%`;
}

function SPConfrontoView({ anno }: { anno: number }) {
  const t = useT();
  const anni = useMemo(() => [anno - 2, anno - 1, anno], [anno]);
  const q = useSPMultiAnno(anni);

  if (q.isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 16 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  if (q.isError) return <ErrorBlock onRetry={() => q.refetch()} />;
  if (!q.data) return null;

  const dataMap = new Map<number, SPResult | null>();
  for (const r of q.data) dataMap.set(r.anno, r.data);

  const mancanti = q.data.filter(r => !r.data).map(r => r.anno);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Confronto Stato Patrimoniale · {da} → {a}", { da: anni[0], a: anni[2] })}</CardTitle>
        {mancanti.length > 0 && (
          <div role="alert" className="flex items-center gap-3 text-sm text-orange-800">
            {t("Dati non disponibili per {anniIndisponibili}.", { anniIndisponibili: mancanti.join(", ") })}
            <button type="button" className="underline" disabled={q.isFetching} onClick={() => void q.refetch()}>{t("Riprova")}</button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        <div className={TABELLA}>
          <table className="w-full border-collapse text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="min-w-[200px] px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                  {t("Voce")}
                </th>
                {anni.map((a) => (
                  <th
                    key={a}
                    className="px-3 py-2 text-right text-xs font-medium text-muted-foreground"
                  >
                    {a}
                  </th>
                ))}
                <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                  {t("Variazione sull'anno prima")}
                </th>
              </tr>
            </thead>
            <tbody>
              <SezioneHeader titolo="ATTIVO" colSpan={anni.length + 2} />
              {RIGHE_ATTIVO.map((r) => (
                <RigaConfrontoRow
                  key={`a-${r.label}`}
                  riga={r}
                  anni={anni}
                  dataMap={dataMap}
                />
              ))}
              <SezioneHeader titolo={t("PASSIVO")} colSpan={anni.length + 2} />
              {RIGHE_PASSIVO.map((r) => (
                <RigaConfrontoRow
                  key={`p-${r.label}`}
                  riga={r}
                  anni={anni}
                  dataMap={dataMap}
                />
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function SezioneHeader({ titolo, colSpan }: { titolo: string; colSpan: number }) {
  return (
    <tr className="border-t">
      <td
        colSpan={colSpan}
        className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground"
      >
        {titolo}
      </td>
    </tr>
  );
}

function RigaConfrontoRow({
  riga,
  anni,
  dataMap,
}: {
  riga: RigaConfronto;
  anni: number[];
  dataMap: Map<number, SPResult | null>;
}) {
  const t = useT();
  const valori = anni.map((a) => {
    const sp = dataMap.get(a);
    return sp ? riga.pick(sp) : null;
  });
  const corr = valori[2];
  const prec = valori[1];
  const delta =
    corr !== null && prec !== null ? calcDeltaPct(corr, prec) : null;

  // Colore del delta: sui debiti/passività un aumento è NEGATIVO → invertiamo
  // (aumento rosso, calo verde). Attivo e patrimonio netto: logica normale
  // (aumento verde). Variazione nulla = neutro (né verde né rosso).
  const deltaColorClass =
    delta === null || delta === 0
      ? "text-muted-foreground"
      : (riga.higherIsWorse ? delta < 0 : delta > 0)
        ? "text-emerald-700 dark:text-emerald-400"
        : "text-red-700 dark:text-red-400";

  const isSub = riga.livello === "subtot";
  const isTot = riga.livello === "totale";

  return (
    <tr
      className={cn(
        "border-t",
        isSub && "font-semibold",
        isTot && RIGA_TOTALE,
      )}
    >
      <td className="px-3 py-1.5">{t(riga.label)}</td>
      {valori.map((v, i) => (
        <td
          key={i}
          className={cn(
            "px-3 py-1.5 text-right tabular-nums",
            v !== null && v < 0 && "text-destructive",
          )}
        >
          {v === null ? "—" : formatCurrency(v)}
        </td>
      ))}
      <td
        className={cn(
          "px-3 py-1.5 text-right tabular-nums text-xs font-medium",
          deltaColorClass,
        )}
      >
        {delta === null ? "—" : formatPctDelta(delta)}
      </td>
    </tr>
  );
}

export default TabStatoPatrimoniale;
