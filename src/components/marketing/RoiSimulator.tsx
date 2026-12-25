/**
 * RoiSimulator — il cuore del Simulatore ROI di vendita, montato da RoiSimulatorPage.
 *
 * La proposta di valore è ancorata alle funzioni reali di EdiliziaInCloud: la leva
 * dominante è il **margine recuperato** (% del fatturato). A sinistra i dati del
 * cliente in sezioni; a destra il guadagno annuo con ROI, payback e costo
 * dell'inazione, il confronto prima/dopo e «Da dove arriva il valore» (`results.leve[]`).
 *
 * - Input controllati con useState; ricalcolo live via useMemo (niente
 *   setState-in-effect). Modello di calcolo in `@/lib/roiSimulator`.
 * - Espone `value`/`onChange` (controlled opzionale), `onSave` e gli agganci
 *   per l'export PDF/email. Numeri it-IT EUR, mai NaN.
 */
import { useMemo, useState } from "react";
import {
  computeRoi,
  DEFAULT_INPUTS,
  type RoiInputs,
  type RoiResults,
} from "@/lib/roiSimulator";
import { formatCurrency } from "@/lib/formatters";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ResellerPlan } from "@/hooks/useResellerPlans";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Cell,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import {
  TrendingUp,
  Building2,
  Clock,
  AlertTriangle,
  Settings2,
  ChevronDown,
  Loader2,
  Save,
  FileDown,
  Mail,
  Timer,
  Gauge,
  Wallet,
  ShieldCheck,
  Rocket,
  BarChart3,
  type LucideIcon,
} from "lucide-react";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
const COLORE_EIC = "hsl(var(--chart-1))";
const COLORE_RESTARE = "hsl(var(--chart-3))";

/** Icona per ciascuna leva del breakdown. */
const LEVA_ICONS: Record<RoiResults["leve"][number]["key"], React.ReactNode> = {
  margine: <Gauge aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />,
  tempo: <Clock aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />,
  rischio: <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />,
  software: <Wallet aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />,
  crescita: <Rocket aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />,
};

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  icon?: React.ReactNode;
  suffix?: string;
  step?: number;
  hint?: string;
}

function NumberField({ label, value, onChange, icon, suffix, step = 1, hint }: NumberFieldProps) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
        {icon}
        {label}
      </Label>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          aria-label={label}
          min={0}
          step={step}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => {
            const next = parseFloat(e.target.value);
            onChange(Number.isFinite(next) && next >= 0 ? next : 0);
          }}
          className="h-9 pr-16"
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
      {hint && <p className="text-[11px] text-muted-foreground/80">{hint}</p>}
    </div>
  );
}

interface IntegerFieldProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  icon?: React.ReactNode;
  suffix?: string;
  hint?: string;
}

/**
 * Campo per interi "grandi" (fatturato, errori, valore preventivo, abbonamenti)
 * con separatore delle migliaia it-IT mentre si digita ("100.000"), per una
 * percezione visiva migliore in trattativa. Input testuale (inputMode numeric):
 * mostra il valore formattato, salva solo le cifre. Placeholder quando = 0.
 */
function IntegerField({ label, value, onChange, icon, suffix, hint }: IntegerFieldProps) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
        {icon}
        {label}
      </Label>
      <div className="relative">
        <Input
          type="text"
          inputMode="numeric"
          aria-label={label}
          value={value > 0 ? new Intl.NumberFormat("it-IT").format(value) : ""}
          placeholder="0"
          onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "")) || 0)}
          className="h-9 pr-16 tabular-nums"
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
      {hint && <p className="text-[11px] text-muted-foreground/80">{hint}</p>}
    </div>
  );
}

/** Titoletto di sezione del pannello input. */
function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
      {icon}
      {children}
    </div>
  );
}

/** Un numero del risultato: su telefono nome e valore sulla stessa riga. */
function Statistica({ icona: Icona, nome, nota, children }: { icona: LucideIcon; nome: string; nota: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0 max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-baseline max-sm:gap-x-3">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icona aria-hidden="true" className="h-3.5 w-3.5" />
        {nome}
      </dt>
      <dd className="text-xl font-bold tabular-nums max-sm:text-lg">{children}</dd>
      <dd className="text-xs text-muted-foreground max-sm:col-span-2">{nota}</dd>
    </div>
  );
}

interface RoiSimulatorProps {
  /** Scenario controllato (opzionale). Se assente, il componente è autonomo. */
  value?: RoiInputs;
  onChange?: (inputs: RoiInputs) => void;
  /** Valore iniziale quando il componente è non-controllato. */
  initialInputs?: RoiInputs;
  /** Nome cliente mostrato e salvato (pre-compilato dal deal). */
  clientName?: string;
  onClientNameChange?: (name: string) => void;
  /** Referente (persona di contatto), opzionale — solo display/export, non salvato. */
  referente?: string;
  onReferenteChange?: (v: string) => void;
  /** Callback "Salva simulazione". Riceve inputs+results calcolati. */
  onSave?: (payload: { inputs: RoiInputs; results: RoiResults; clientName: string }) => void;
  saving?: boolean;
  /** Mostra il campo "Nome cliente" in testa (default true). */
  showClientName?: boolean;
  /** Agganci export PDF/email. Se passati, i bottoni si attivano. */
  onExportPdf?: (payload: { inputs: RoiInputs; results: RoiResults; clientName: string; referente: string }) => void;
  onSendEmail?: (payload: { inputs: RoiInputs; results: RoiResults; clientName: string; referente: string }) => void;
  /** Piani disponibili per il selettore canone (da useResellerPlans). */
  plans?: ResellerPlan[];
}

export function RoiSimulator({
  value,
  onChange,
  initialInputs,
  clientName: clientNameProp,
  onClientNameChange,
  referente = "",
  onReferenteChange,
  onSave,
  saving = false,
  showClientName = true,
  onExportPdf,
  onSendEmail,
  plans = [],
}: RoiSimulatorProps) {
  const t = useT();
  const isMobile = useIsMobile();
  // Stato non-controllato (fallback) se il parent non passa value/onChange.
  // default-merge: tollera scenari salvati legacy/parziali (campi nuovi mancanti).
  const [internalInputs, setInternalInputs] = useState<RoiInputs>(
    () => ({ ...structuredClone(DEFAULT_INPUTS), ...(initialInputs ?? {}) }),
  );
  const [internalName, setInternalName] = useState(clientNameProp ?? "");
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Merge difensivo anche sul value controllato: una sim salvata prima di questo
  // round non ha i campi nuovi (fatturato, %margine, crescita…) → riempiamo i buchi.
  const inputs: RoiInputs = useMemo(
    () => ({ ...DEFAULT_INPUTS, ...(value ?? internalInputs) }),
    [value, internalInputs],
  );
  const clientName = clientNameProp ?? internalName;

  const setInputs = (updater: (prev: RoiInputs) => RoiInputs) => {
    const next = updater(inputs);
    if (onChange) onChange(next);
    else setInternalInputs(next);
  };
  const setClientName = (name: string) => {
    if (onClientNameChange) onClientNameChange(name);
    else setInternalName(name);
  };

  // Ricalcolo LIVE — pura funzione, niente effetti.
  const results = useMemo(() => computeRoi(inputs), [inputs]);

  const guadagna = results.guadagnoNettoAnnuo > 0;

  const chartData = useMemo(
    () => [
      { label: t("Restare com'è"), value: Math.round(results.costoInazioneAnnuo), fill: COLORE_RESTARE },
      { label: t("Con EdiliziaInCloud"), value: Math.round(results.canoneAnno), fill: COLORE_EIC },
    ],
    [results.costoInazioneAnnuo, results.canoneAnno],
  );

  return (
    <>
      <ComandiPagina
        azioni={<>
          {/* Niente export su telefono. */}
          {!isMobile && (
            <Button
              variant="outline"
              size="sm"
              className={BOTTONE_SECONDARIO}
              disabled={!onExportPdf}
              title={onExportPdf ? undefined : t("In arrivo: report PDF per il cliente")}
              onClick={() => onExportPdf?.({ inputs, results, clientName, referente })}
            >
              <FileDown aria-hidden="true" /> {t("Esporta PDF")}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className={BOTTONE_SECONDARIO}
            disabled={!onSendEmail}
            title={onSendEmail ? undefined : t("In arrivo: invio email al cliente")}
            onClick={() => onSendEmail?.({ inputs, results, clientName, referente })}
          >
            <Mail aria-hidden="true" /> {t("Invia via email")}
          </Button>
        </>}
        nuovo={onSave && (
          <Button size="sm" className={BOTTONE_NUOVO} disabled={saving} onClick={() => onSave({ inputs, results, clientName })}>
            {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Save aria-hidden="true" />} {t("Salva simulazione")}
          </Button>
        )}
      />
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* ───────────────── Colonna INPUT ───────────────── */}
        <Card>
          <CardHeader className="space-y-0.5 p-3 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Settings2 aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
              {t("La situazione attuale")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {t("Compila i dati del cliente: il calcolo si aggiorna in tempo reale.")}
            </p>
          </CardHeader>
          <CardContent className="space-y-3 p-3 pt-0">
            {showClientName && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t("Nome cliente")}</Label>
                  <Input
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder={t("Es. Edil Rossi S.r.l.")}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t("Referente (opzionale)")}</Label>
                  <Input
                    value={referente}
                    onChange={(e) => onReferenteChange?.(e.target.value)}
                    placeholder={t("Es. Mario Rossi")}
                    className="h-9"
                  />
                </div>
              </div>
            )}

            {/* 1 ── La tua azienda ── */}
            <div className="space-y-3">
              <SectionTitle icon={<Building2 aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />}>{t("La tua azienda")}</SectionTitle>
              <IntegerField
                label={t("Fatturato annuo")}
                value={inputs.fatturatoAnnuo}
                onChange={(v) => setInputs((p) => ({ ...p, fatturatoAnnuo: v }))}
                suffix="€/anno"
                hint={t("Base del margine recuperato col controllo di gestione.")}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label={t("Margine medio attuale")}
                  value={inputs.marginePct}
                  onChange={(v) => setInputs((p) => ({ ...p, marginePct: v }))}
                  suffix="%"
                  step={1}
                />
                <IntegerField
                  label={t("Strumenti e abbonamenti oggi")}
                  value={inputs.softwareMensile}
                  onChange={(v) => setInputs((p) => ({ ...p, softwareMensile: v }))}
                  suffix="€/mese"
                  hint={t("Gestionale, marketing, email/SMS/WhatsApp, CRM, timbrature, call center…")}
                />
              </div>
            </div>

            <Separator />

            {/* 2 ── Tempo perso ogni settimana ── */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <SectionTitle icon={<Clock aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />}>
                  {t("Tempo perso ogni settimana")}
                </SectionTitle>
                <span className="text-xs tabular-nums text-muted-foreground">{t("{n} h totali", { n: results.oreSettimana.toLocaleString(intlCampo()) })}</span>
              </div>
              <div className="grid grid-cols-2 items-end gap-x-3 gap-y-2 xl:grid-cols-3">
                {(
                  [
                    ["oreFatturazione", "Fatturazione & DDT"],
                    ["orePreventivi", "Preventivi"],
                    ["oreCantieri", "Gestione cantieri"],
                    ["oreRicercaDocumenti", "Ricerca documenti"],
                    ["oreDoppieImmissioni", "Doppie immissioni"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">{t(label)}</Label>
                    <div className="relative">
                      <Input
                        type="number"
                        inputMode="decimal"
                        aria-label={t(label)}
                        min={0}
                        step={0.5}
                        value={inputs[key]}
                        onChange={(e) => {
                          const next = parseFloat(e.target.value);
                          const safe = Number.isFinite(next) && next >= 0 ? next : 0;
                          setInputs((p) => ({ ...p, [key]: safe }));
                        }}
                        className="h-8 pr-7 text-sm"
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                        h
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <Separator />

            {/* 3 ── Costi e rischi ── */}
            <div className="space-y-3">
              <SectionTitle icon={<AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />}>
                {t("Costi e rischi")}
              </SectionTitle>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label={t("Costo orario medio")}
                  value={inputs.costoOrario}
                  onChange={(v) => setInputs((p) => ({ ...p, costoOrario: v }))}
                  suffix="€/h"
                  step={1}
                />
                <IntegerField
                  label={t("Errori, sanzioni, ritardi")}
                  value={inputs.erroriAnnui}
                  onChange={(v) => setInputs((p) => ({ ...p, erroriAnnui: v }))}
                  suffix="€/anno"
                />
              </div>
            </div>

            <Separator />

            {/* 4 ── Investimento ── */}
            <div className="space-y-3">
              <SectionTitle icon={<Wallet aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />}>
                {t("Investimento")}
              </SectionTitle>
              {plans.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t("Piano EdiliziaInCloud")}</Label>
                  <Select
                    value={plans.find((pl) => pl.price_monthly === inputs.abbonamentoMensile)?.id ?? "custom"}
                    onValueChange={(id) => {
                      const plan = plans.find((pl) => pl.id === id);
                      if (plan) setInputs((p) => ({ ...p, abbonamentoMensile: plan.price_monthly }));
                    }}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder={t("Scegli un piano")} />
                    </SelectTrigger>
                    <SelectContent>
                      {plans.map((plan) => (
                        <SelectItem key={plan.id} value={plan.id}>
                          {plan.name} · {t("{importo}/mese", { importo: formatCurrency(plan.price_monthly) })}
                        </SelectItem>
                      ))}
                      <SelectItem value="custom">{t("Importo personalizzato")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <NumberField
                label={t("Canone EdiliziaInCloud")}
                value={inputs.abbonamentoMensile}
                onChange={(v) => setInputs((p) => ({ ...p, abbonamentoMensile: v }))}
                suffix="€/mese"
                step={10}
                hint={
                  plans.length > 0
                    ? t("Scegli un piano sopra oppure inserisci un importo personalizzato.")
                    : t("Pre-compilato col piano reale; modificabile in trattativa.")
                }
              />
            </div>

            <Separator />

            {/* 5 ── Crescita (opzionale, dietro switch) ── */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionTitle icon={<Rocket aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />}>
                  {t("Crescita (opzionale)")}
                </SectionTitle>
                <Switch
                  checked={inputs.abilitaCrescita}
                  onCheckedChange={(v) => setInputs((p) => ({ ...p, abilitaCrescita: v }))}
                  aria-label={t("Abilita la leva crescita")}
                />
              </div>
              {inputs.abilitaCrescita && (
                <div className="grid grid-cols-2 items-end gap-3">
                  <NumberField
                    label={t("Preventivi al mese")}
                    value={inputs.preventiviMese}
                    onChange={(v) => setInputs((p) => ({ ...p, preventiviMese: v }))}
                    suffix="n."
                    step={1}
                  />
                  <IntegerField
                    label={t("Valore medio preventivo")}
                    value={inputs.valoreMedioPreventivo}
                    onChange={(v) => setInputs((p) => ({ ...p, valoreMedioPreventivo: v }))}
                    suffix="€"
                  />
                  <NumberField
                    label={t("Tasso di chiusura")}
                    value={inputs.tassoChiusuraPct}
                    onChange={(v) => setInputs((p) => ({ ...p, tassoChiusuraPct: v }))}
                    suffix="%"
                    step={5}
                  />
                  <NumberField
                    label={t("Più preventivi con EiC")}
                    value={inputs.upliftPreventiviPct}
                    onChange={(v) => setInputs((p) => ({ ...p, upliftPreventiviPct: v }))}
                    suffix="%"
                    step={5}
                  />
                </div>
              )}
            </div>

            {/* 6 ── Assunzioni avanzate (collassabile) ── */}
            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center justify-between rounded-md px-1 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <Settings2 className="h-3.5 w-3.5" />
                    {t("Assunzioni avanzate")}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${advancedOpen ? "rotate-180" : ""}`}
                  />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-4 pt-3">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    {t("Settimane lavorative / anno")}
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    max={52}
                    step={1}
                    value={inputs.settimaneAnno}
                    onChange={(e) => {
                      const next = parseInt(e.target.value, 10);
                      const safe = Number.isFinite(next) && next > 0 ? Math.min(next, 52) : 1;
                      setInputs((p) => ({ ...p, settimaneAnno: safe }));
                    }}
                    className="h-8 w-24 text-sm"
                  />
                </div>
                <PctSlider
                  label={t("Tempo recuperato con EdiliziaInCloud")}
                  value={inputs.pctTempoRecuperato}
                  onChange={(v) => setInputs((p) => ({ ...p, pctTempoRecuperato: v }))}
                />
                <PctSlider
                  label={t("Errori / sanzioni / ritardi evitati")}
                  value={inputs.pctRischioEvitato}
                  onChange={(v) => setInputs((p) => ({ ...p, pctRischioEvitato: v }))}
                />
                <PctSlider
                  label={t("Margine recuperato sul fatturato")}
                  value={inputs.pctMargineRecuperato}
                  onChange={(v) => setInputs((p) => ({ ...p, pctMargineRecuperato: v }))}
                  max={10}
                  step={0.5}
                  decimals={1}
                  hint={t("Tipicamente 1–3% del fatturato grazie al controllo in tempo reale.")}
                />
              </CollapsibleContent>
            </Collapsible>
          </CardContent>
        </Card>

        {/* ───────────────── Colonna RISULTATO ───────────────── */}
        <div className="min-w-0 space-y-3">
          <Card>
            <CardContent className="p-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <TrendingUp aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                {t("Con EdiliziaInCloud guadagni")}
              </h2>
              <p className="mt-1 text-3xl font-bold tabular-nums text-primary">
                {formatCurrency(Math.max(0, results.guadagnoNettoAnnuo))}
                <span className="text-base font-semibold text-muted-foreground"> {t("/ anno")}</span>
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {guadagna ? (
                  <>
                    {t("Sono")} <strong className="text-foreground">{t("{importo} al mese", { importo: formatCurrency(results.guadagnoNettoMensile) })}</strong> {t("che oggi escono dalla tua cassa senza che te ne accorgi. EdiliziaInCloud non è un costo: te li restituisce.")}
                  </>
                ) : (
                  t("Aumenta fatturato, ore perse o costi attuali per vedere il guadagno reale.")
                )}
              </p>
              <dl className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-3">
                <Statistica icona={Gauge} nome="ROI" nota={t("su ogni euro investito")}>
                  {results.roiMultiplo > 0 ? `${results.roiMultiplo.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×` : "—"}
                </Statistica>
                <Statistica icona={Timer} nome={t("Payback")} nota={t("si ripaga in")}>
                  {results.paybackGiorni > 0 ? `${results.paybackGiorni.toLocaleString(intlCampo())} ${t("gg")}` : "—"}
                </Statistica>
                <Statistica
                  icona={AlertTriangle}
                  nome={t("Inazione")}
                  nota={guadagna ? <>{t("ogni giorno che rimandi butti")} <strong className="text-orange-700 dark:text-orange-400">{formatCurrency(results.guadagnoNettoGiornaliero)}</strong></> : t("restare com'è ti costa /anno")}
                >
                  {formatCurrency(results.costoInazioneAnnuo)}
                </Statistica>
              </dl>
            </CardContent>
          </Card>

          {/* Barre prima/dopo */}
          <Card>
            <CardContent className="p-4">
              <h2 className="mb-2 text-sm font-semibold">
                {t("Restare com'è oggi vs investire in EdiliziaInCloud")}
              </h2>
              <div className="h-[150px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 22, right: 8, left: 8, bottom: 0 }}>
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    />
                    <YAxis hide />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={90}>
                      {chartData.map((d) => (
                        <Cell key={d.label} fill={d.fill} />
                      ))}
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(v: number) => formatCurrency(v)}
                        style={{ fontSize: 12, fontWeight: 600, fill: "hsl(var(--foreground))" }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Breakdown "Da dove arriva il valore" — enumera results.leve */}
          <Card>
            <CardHeader className="p-4 pb-1">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <BarChart3 aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                {t("Da dove arriva il valore")}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <ul className="divide-y">
                {results.leve.map((leva) => (
                  <li key={leva.key} className="flex items-center gap-3 py-2">
                    {LEVA_ICONS[leva.key]}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium leading-tight">
                        {t(leva.label)}
                        {leva.key === "margine" && <span className="text-xs font-normal text-muted-foreground"> · {t("principale")}</span>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground" title={t(leva.funzione)}>{t(leva.funzione)}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(leva.valore)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between gap-3 border-t pt-2 text-sm">
                <span className="font-medium text-muted-foreground">{t("Valore totale generato")}</span>
                <span className="font-bold tabular-nums">
                  {formatCurrency(results.valoreGeneratoAnnuo + results.softwareEliminato)}
                </span>
              </div>
              {guadagna && (
                <p className="pt-1 text-xs leading-snug text-muted-foreground">
                  {t("Non stai comprando un software: stai smettendo di perdere")}{" "}
                  <strong className="text-foreground">
                    {formatCurrency(results.guadagnoNettoAnnuo)}
                  </strong>{" "}
                  {t("ogni anno.")}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

interface PctSliderProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  /** Massimo della percentuale (default 100). */
  max?: number;
  /** Passo dello slider (default 5). */
  step?: number;
  /** Decimali mostrati a fianco (default 0). */
  decimals?: number;
  hint?: string;
}

/** Slider per una percentuale espressa in 0..max (non 0..1). */
function PctSlider({ label, value, onChange, max = 100, step = 5, decimals = 0, hint }: PctSliderProps) {
  const t = useT();
  const safe = Number.isFinite(value) ? Math.min(Math.max(value, 0), max) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label className="text-[11px] text-muted-foreground">{t(label)}</Label>
        <span className="text-xs font-medium tabular-nums">{safe.toFixed(decimals)}%</span>
      </div>
      <Slider
        value={[safe]}
        min={0}
        max={max}
        step={step}
        onValueChange={(vals) => onChange(vals[0] ?? 0)}
      />
      {hint && <p className="text-[11px] text-muted-foreground/80">{hint}</p>}
    </div>
  );
}

export default RoiSimulator;
