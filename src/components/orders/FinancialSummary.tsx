import type {PianoSalAperto} from "@/lib/orders/pianoSalAperto";
import { FinancingCostModeField } from "./FinancingCostModeField";
import { costoTrattenuto, type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { useState, useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { quotaBonificoParlante, ritenutaSuLordo, IVA_SCORPORO_BANCA } from "@/lib/orders/bonusFiscali";
import { formatCurrency } from "@/lib/formatters";
import { incassiDellaCommessa } from "@/lib/orders/incassiCommessa";
import { calculateInstallmentCollections, type VarianteDatata } from "@/lib/commissions";
// 2026-05-27: parseDecimalIT al posto di parseFloat sui campi importo —
// su iOS Safari il tasto virgola era bloccato da `type="number"` e
// parseFloat tagliava il decimale italiano (es. "1.500,50" → 1.500).
// Stesso pattern già applicato a CreateOrder/EditOrder/Cedolini/EditorRighe.
// 2026-07-25: al blur i campi importo rimandano a video il valore
// interpretato (formatDecimalIT). Prima il campo continuava a mostrare il
// testo digitato: chi scriveva "1.500" vedeva "1.500" e si portava a casa
// 1,50 € nel totale, nel PDF e in fattura senza un solo segnale.
import { parseDecimalIT, formatDecimalIT } from "@/lib/parseDecimalIT";
import { QuoteIvaMista } from "./QuoteIvaMista";
import { calcolaIvaContratto, calcolaQuoteIva, cambiaModalitaQuote, lordoPattuitoConQuote, quoteIvaVuote, IVA_MISTA, type QuoteIvaMista as QuoteIvaDraft } from "@/lib/orders/ivaMista";
import { RegistraIncassoPrimaNota, useIncassiRegistrati } from "./RegistraIncassoPrimaNota";
import { RiconciliaRateBancaDialog } from "./RiconciliaRateBancaDialog";
import type { RataDaIncassare } from "@/lib/rateBankMatch";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Euro, CalendarIcon, Check, Clock, Building2, Landmark, AlertTriangle, Link2, FileText, Plus, X } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { useT, dateFnsCampo, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { Installment } from "@/lib/orderUtils";
import {
  GRUPPI_EVENTO, eventiDelGruppo, dataAttesaRata, giorniAllEvento, statoIncassoRata,
  type DateCommessa,
} from "@/lib/orders/rateEventi";
import { TitoloRiquadro } from "@/components/orders/TitoloRiquadro";
import { BonusLinesCard } from "@/components/orders/BonusLinesCard";
import { quandoSiIncassa } from "@/lib/orders/modelliPagamento";
import { indiceSaldoFinale, importoSaldoFinale, conSaldoFinale } from "@/lib/orders/saldoFinale";
import { contractInstallmentWarning } from "@/lib/orders/contractExtract";
import {
  type BonusLine,
  type DatiCausale,
  bonusLineVuota,
} from "@/lib/orders/bonusFiscali";

export type PaymentType = 'standard' | 'financing';
export type AmountInputMode = 'net' | 'gross';

// ── DatePickerField ─────────────────────────────────────────────
function DatePickerField({ label, date, onDateChange, disabled = false }: {
  label: string;
  date?: Date;
  onDateChange: (date?: Date) => void;
  disabled?: boolean;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "justify-start text-left font-normal h-8 text-xs",
            !date && "text-muted-foreground"
          )}
          disabled={disabled}
        >
          <CalendarIcon className="h-3 w-3" />
          {date ? format(date, "dd/MM/yyyy", { locale: dateFnsCampo() }) : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={date}
          onSelect={onDateChange}
          autoFocus
          className="pointer-events-auto"
        />
      </PopoverContent>
    </Popover>
  );
}

// ── SceltaAliquotaIva ───────────────────────────────────────────
// L'aliquota si sceglie con un tocco e si legge senza aprire niente (chiesto da Florin il 25/12/2026).
function SceltaAliquotaIva({ value, onChange, conMista, disabled, nota }: {
  value: string;
  onChange: (value: string) => void;
  conMista: boolean;
  disabled: boolean;
  /** Da dove viene l'aliquota proposta. */
  nota?: string;
}) {
  const t = useT();
  const aliquote = ["0", "4", ...(value === "5" ? ["5"] : []), "10", "22", ...(conMista || value === IVA_MISTA ? [IVA_MISTA] : [])];
  const riga = !value.trim() ? t("Da confermare dal contratto")
    : value === "0" ? t("0% · da confermare il regime")
    : value === "5" ? t("5% · aliquota già impostata")
    : value === IVA_MISTA ? t("IVA mista · 10% e 22%")
    : null;
  return (
    <div className="min-w-0 flex-[2_1_17rem] space-y-2">
      <Label asChild><span className="block">{t("Aliquota IVA")}</span></Label>
      <div role="group" aria-label={t("Aliquota IVA")} className="flex h-10 gap-0.5 rounded-lg border bg-background p-0.5">
        {aliquote.map((aliquota) => {
          const scelta = value === aliquota;
          return (
            <button
              key={aliquota}
              type="button"
              aria-pressed={scelta}
              // Il 5% non si sceglie da qui: si vede solo dove era già impostato.
              disabled={disabled || aliquota === "5"}
              onClick={() => onChange(aliquota)}
              className={cn(
                "min-w-0 flex-auto whitespace-nowrap rounded-md border border-transparent px-1.5 text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                scelta
                  ? "border-orange-200 bg-orange-50 font-semibold text-orange-800 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-300"
                  : "text-muted-foreground hover:bg-muted disabled:opacity-50",
              )}
            >
              {aliquota === IVA_MISTA ? t("Mista") : `${aliquota}%`}
            </button>
          );
        })}
      </div>
      {/* L'altezza è riservata: cambiando aliquota niente si sposta. */}
      <p className={cn("min-h-4 text-xs", riga && (!value.trim() || value === "0") ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>
        {[riga, nota].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}

// ── RigaRata ────────────────────────────────────────────────────
// Nome, importo e quando si incassa su una riga; sotto, in piccolo, stato, data e preavviso.
// Le larghezze minime fanno andare a capo «quando» da sole nelle colonne strette e sul telefono.
type PaymentStatus = 'non_pagato' | 'pagato';

function RigaRata({ label, nome, importo, amount, paid, paidDate, expectedDate, onPaidChange, onPaidDateChange, onExpectedDateChange, readOnly = false,
  evento, triggerStatusId, triggerNumero, giorniPreavviso, dateCommessa, statiCommessa, onEventoChange, onTriggerStatusChange, onTriggerNumeroChange, onGiorniPreavvisoChange, nuova = false }: {
  /** Il nome della rata, per chi legge con lo schermo parlante. */
  label: string;
  nome: ReactNode;
  importo: ReactNode;
  /** Quanto si incassa: sotto zero o a zero non c'è ancora uno stato da segnare. */
  amount: number;
  paid?: boolean;
  paidDate?: Date;
  expectedDate?: Date;
  onPaidChange?: (paid: boolean) => void;
  onPaidDateChange?: (date?: Date) => void;
  onExpectedDateChange?: (date?: Date) => void;
  readOnly?: boolean;
  /** Evento del cantiere a cui la rata è agganciata. */
  evento?: string | null;
  triggerStatusId?: string | null;
  triggerNumero?: number | null;
  giorniPreavviso?: number | null;
  /** Date del cantiere: servono a mostrare quando cadrà davvero la rata. */
  dateCommessa?: DateCommessa;
  statiCommessa?: Array<{ id: string; name: string }>;
  onEventoChange?: (evento: string) => void;
  onTriggerStatusChange?: (statusId: string | null) => void;
  onTriggerNumeroChange?: (numero: number | null) => void;
  onGiorniPreavvisoChange?: (giorni: number) => void;
  /** Commessa in creazione: una rata che cade oggi non è «scaduta» (la prima rata «alla firma» nasce con la data di oggi). */
  nuova?: boolean;
}) {
  const t = useT();
  const status: PaymentStatus = paid ? 'pagato' : 'non_pagato';
  const oggi = new Date();
  oggi.setHours(0, 0, 0, 0);

  // La rata può essere agganciata a un evento del cantiere invece che a una
  // data fissa: in quel caso la scadenza la calcola il sistema e si sposta
  // da sola quando sposti i lavori.
  const eventoCorrente = evento || 'data_fissa';
  const aEvento = eventoCorrente !== 'data_fissa';
  const dataDaEvento = aEvento && dateCommessa
    ? dataAttesaRata(eventoCorrente, expectedDate?.toLocaleDateString('en-CA') ?? null, dateCommessa)
    : (expectedDate?.toLocaleDateString('en-CA') ?? null);
  const statoIncasso = statoIncassoRata({ isPaid: !!paid, dataAttesa: dataDaEvento, giorniPreavviso, oggi });
  const giorni = giorniAllEvento(dataDaEvento, oggi);
  const scaduta = statoIncasso === 'scaduta' && !(nuova && giorni === 0);
  const inPreavviso = statoIncasso === 'preavviso';

  const handleStatusChange = (newStatus: PaymentStatus) => {
    // SOLO onPaidChange: il parent (handleInstallmentPaidChange) già azzera
    // expected_date/paid_date nello STESSO update. La seconda chiamata qui
    // (onExpectedDateChange/onPaidDateChange) partiva dalla closure STALE di
    // installments e SOVRASCRIVEVA il toggle appena fatto → "Pagato" tornava
    // subito "Non pagato" e il cambio non si salvava mai (bug segnalato).
    onPaidChange?.(newStatus === 'pagato');
  };

  const conStato = amount > 0;

  return (
    <div data-testid="riga-rata" className={cn("space-y-1.5 py-2.5", scaduta && conStato && "-mx-2 rounded-md bg-red-50 px-2 dark:bg-red-950/20")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <div className="min-w-0 flex-[1_1_10rem]">{nome}</div>
        <div className="w-[7.5rem] shrink-0">{importo}</div>
        {/* Quando si incassa: l'evento del cantiere, non solo una data sul
            calendario. È il modo in cui i pagamenti si pattuiscono davvero
            ("acconto alla firma, saldo a fine lavori"). */}
        {/* Già pagata: al posto di «quando» c'è il giorno dell'incasso, così le colonne restano in fila. */}
        {paid ? (conStato && (
          <div className="min-w-0 flex-[1_1_10rem] [&>button]:h-9 [&>button]:w-full">
            <DatePickerField label={t("Data incasso")} date={paidDate} onDateChange={onPaidDateChange || (() => {})} disabled={readOnly} />
          </div>
        )) : onEventoChange && (
          <div className="min-w-0 flex-[1_1_10rem]">
            <Select value={eventoCorrente} onValueChange={onEventoChange} disabled={readOnly}>
              <SelectTrigger className="h-9 w-full text-xs" aria-label={t("Quando si incassa {label}", { label })}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {/* Raggruppati per fase del cantiere: contratto, materiali,
                    lavori, fatture. Dodici voci in fila non si leggono. */}
                {GRUPPI_EVENTO.map((g) => {
                  const voci = eventiDelGruppo(g.value)
                    .filter((e) => e.value !== "stato_commessa" || (statiCommessa?.length ?? 0) > 0);
                  if (voci.length === 0) return null;
                  return (
                    <SelectGroup key={g.value}>
                      <SelectLabel>{t(g.label)}</SelectLabel>
                      {voci.map((e) => (
                        <SelectItem key={e.value} value={e.value}>{t(e.label)}</SelectItem>
                      ))}
                    </SelectGroup>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {conStato && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted-foreground">
          <div className="inline-flex rounded-lg border bg-background p-0.5" role="radiogroup" aria-label={t("Stato pagamento {label}", { label })}>
            <button
              type="button"
              role="radio"
              aria-checked={status === 'non_pagato'}
              disabled={readOnly}
              onClick={() => handleStatusChange('non_pagato')}
              className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium transition-colors disabled:opacity-60 max-md:min-h-8 ${
                status === 'non_pagato'
                  ? 'bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              <Clock className="h-3 w-3" />
              {t("Non pagato")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={status === 'pagato'}
              disabled={readOnly}
              onClick={() => handleStatusChange('pagato')}
              className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium transition-colors disabled:opacity-60 max-md:min-h-8 ${
                status === 'pagato'
                  ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              <Check className="h-3 w-3" />
              {t("Pagato")}
            </button>
          </div>
          {!paid && (aEvento ? (
            // Agganciata a un evento: la data la calcola il sistema, e si sposta insieme al cantiere.
            // Mostrarla comunque, altrimenti non si capisce quando cade davvero.
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              {t("Scade il")}
              <span className="font-medium text-foreground">
                {dataDaEvento
                  ? format(new Date(`${dataDaEvento}T00:00:00`), "d MMM yyyy", { locale: dateFnsCampo() })
                  : t("quando accadrà")}
              </span>
            </span>
          ) : (
            <DatePickerField label={t("Data prevista")} date={expectedDate} onDateChange={onExpectedDateChange || (() => {})} disabled={readOnly} />
          ))}
          {!paid && onEventoChange && <>
          {eventoCorrente === "stato_commessa" && (statiCommessa?.length ?? 0) > 0 && (
            <Select
              value={triggerStatusId ?? ""}
              onValueChange={(v) => onTriggerStatusChange?.(v || null)}
              disabled={readOnly}
            >
              <SelectTrigger className="h-7 w-auto min-w-[150px] text-xs" aria-label={t("Stato che fa scadere {label}", { label })}>
                <SelectValue placeholder={t("scegli lo stato")} />
              </SelectTrigger>
              <SelectContent>
                {(statiCommessa ?? []).map((st) => (
                  <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {eventoCorrente === "sal_numero" && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {t("n.")}
              <Input
                type="number"
                min={1}
                max={99}
                value={triggerNumero ?? ""}
                placeholder="1"
                onChange={(e) => onTriggerNumeroChange?.(e.target.value ? Math.max(1, Number(e.target.value)) : null)}
                className="h-7 w-14 px-2 text-xs"
                disabled={readOnly}
                aria-label={t("Numero del SAL per {label}", { label })}
              />
            </span>
          )}
          {aEvento && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {t("· avvisami")}
              <Input
                type="number"
                min={0}
                max={90}
                value={giorniPreavviso ?? 7}
                onChange={(e) => onGiorniPreavvisoChange?.(Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
                className="h-7 w-14 px-2 text-xs"
                disabled={readOnly}
                aria-label={t("Giorni di preavviso per {label}", { label })}
              />
              {t("giorni prima")}
            </span>
          )}
          </>}
          {inPreavviso && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
              <AlertTriangle className="h-3 w-3" />
              {giorni !== null && giorni <= 1 ? t("Domani") : t("Tra {n} giorni", { n: String(giorni) })}
            </span>
          )}
          {scaduta && (
            <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700 dark:bg-red-900/50 dark:text-red-300">
              {t("Scaduta")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// ── FinancialSummary (editable) ─────────────────────────────────

interface FinancialSummaryProps {
  daContratto?: boolean;
  totalAmount: string;
  vatRate: string;
  vatSplit?: QuoteIvaDraft;
  salPayment?: PianoSalAperto | null;
  onVatSplitChange?: (value: QuoteIvaDraft) => void;
  paymentType: PaymentType;
  installments: Installment[];
  onInstallmentsChange: (installments: Installment[]) => void;
  numInstallments: number;
  onNumInstallmentsChange: (num: number) => void;
  onTotalAmountChange: (value: string) => void;
  onVatRateChange: (value: string) => void;
  onPaymentTypeChange: (value: PaymentType) => void;
  balance: number;
  readOnly?: boolean;
  hasLinkedInvoices?: boolean;
  invoiceLinksError?: boolean;
  /** Date del cantiere: mostrano quando cadrà davvero una rata agganciata a un evento. */
  dateCommessa?: DateCommessa;
  /** Stati commessa dell'azienda, per la rata che scade "quando arriva a…". */
  statiCommessa?: Array<{ id: string; name: string }>;
  hasBuildingBonus?: boolean;
  onHasBuildingBonusChange?: (value: boolean) => void;
  financingCost?: string;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  onFinancingCostModeChange?: (value: ModalitaCostoFinanziaria | null) => void;
  onFinancingCostChange?: (value: string) => void;
  /** Ripartizione su più agevolazioni: attiva solo per le aziende che l'hanno accesa. */
  bonusMultipliEnabled?: boolean;
  bonusLines?: BonusLine[];
  onBonusLinesChange?: (lines: BonusLine[]) => void;
  /** CF cliente / P.IVA impresa, per comporre le causali dei bonifici parlanti. */
  datiCausale?: DatiCausale;
  /** Commessa in creazione: una rata che cade oggi (per esempio «alla firma») non è ancora «scaduta». */
  nuova?: boolean;
  /** Da dove viene l'aliquota proposta, sotto il campo. */
  notaIva?: string;
  /** Azioni accanto al titolo (in creazione: «Come si paga»). */
  azioniTestata?: ReactNode;
}

export function FinancialSummary({
  totalAmount, vatRate, vatSplit, salPayment, onVatSplitChange, paymentType,
  installments, onInstallmentsChange,
  numInstallments, onNumInstallmentsChange,
  onTotalAmountChange, onVatRateChange, onPaymentTypeChange,
  balance, readOnly = false, hasLinkedInvoices = false, invoiceLinksError = false,
  hasBuildingBonus, onHasBuildingBonusChange,
  financingCost, onFinancingCostChange, financingCostMode, onFinancingCostModeChange,
  bonusMultipliEnabled = false, bonusLines = [], onBonusLinesChange,
  datiCausale, dateCommessa, statiCommessa, nuova, daContratto = false, notaIva, azioniTestata,}: FinancialSummaryProps) {
  const t = useT();
  const mista = vatRate === IVA_MISTA;
  const [inputModeState, setInputMode] = useState<AmountInputMode>(vatSplit?.mode ?? 'net');
  const inputMode = mista ? vatSplit?.mode ?? inputModeState : inputModeState;
  const [rawTotalInput, setRawTotalInput] = useState(totalAmount);
  const [rawFinancingCostInput, setRawFinancingCostInput] = useState(financingCost || "");
  const [rawAmountInputs, setRawAmountInputs] = useState<Record<number, string>>({});

  const ivaConfermata = vatRate.trim() !== "";
  const splitDraft = vatSplit ?? quoteIvaVuote(inputMode);
  const fiscal = calcolaIvaContratto(totalAmount, vatRate, vatSplit);
  const vat = mista ? fiscal.effectiveRate : ivaConfermata ? parseDecimalIT(vatRate) : 0;
  const total = parseDecimalIT(totalAmount) || 0;
  const vatAmount = fiscal.vat;
  const totalWithVat = fiscal.gross;
  const avvisoRateContratto = nuova && daContratto && !salPayment && ivaConfermata ? contractInstallmentWarning(conSaldoFinale(installments, balance, i=>!!i.amount_from_contract),totalWithVat) : null;
  useEffect(() => { if (!ivaConfermata) setInputMode('net'); }, [ivaConfermata]);

  // Sync raw total input
  useEffect(() => {
    if (inputMode === 'gross') {
      setRawTotalInput(formatDecimalIT(totalWithVat > 0 ? totalWithVat : null));
    } else {
      setRawTotalInput(totalAmount);
    }
  }, [totalAmount, inputMode, totalWithVat]);

  // Sync raw amount inputs when the installments structure OR their amounts change. Gli importi cambiano
  // da fuori quando si applica un modello di pagamento o cambia il totale: i campi li seguono. Mentre si
  // digita l'importo non cambia (si salva al blur), quindi il testo scritto non viene toccato.
  // Il saldo finale non ha un campo: è il residuo. I SAL intermedi («balance» non finali) sì.
  const posSaldoFinaleModulo = installments[indiceSaldoFinale(installments)]?.position ?? null;
  const isSaldoFinaleModulo = (i: Installment) => i.type === 'balance' && i.position === posSaldoFinaleModulo;
  const saldoFinaleModulo = installments.find(isSaldoFinaleModulo);
  const saldoVisualizzato = saldoFinaleModulo?.amount_from_contract ? saldoFinaleModulo.amount : balance;
  const installmentsStructureKey = installments
    .filter(i => !isSaldoFinaleModulo(i))
    .map(i => `${i.position}:${i.amount}`)
    .join(',');

  useEffect(() => {
    setRawAmountInputs(() => {
      const newRaw: Record<number, string> = {};
      installments.forEach(i => {
        if (!isSaldoFinaleModulo(i)) {
          // Seed in formato IT: `String(1.234)` avrebbe rimesso nel campo una
          // stringa ambigua ("1.234") che al blur successivo verrebbe riletta
          // come 1234. Il numero entra nel campo già disambiguato.
          newRaw[i.position] = i.amount > 0 ? formatDecimalIT(i.amount) : "";
        }
      });
      return newRaw;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installmentsStructureKey]);

  useEffect(() => {
    setRawFinancingCostInput(financingCost || "");
  }, [financingCost]);

  // Input mode handlers
  const handleInputModeChange = (mode: AmountInputMode) => {
    if (mista) onVatSplitChange?.(cambiaModalitaQuote(splitDraft, mode));
    setInputMode(mode);
    if (mode === 'gross') {
      setRawTotalInput(totalWithVat > 0 ? totalWithVat.toFixed(2) : "");
    } else {
      setRawTotalInput(totalAmount);
    }
  };

  const handleTotalBlur = () => {
    if (inputMode === 'gross') {
      const grossAmount = parseDecimalIT(rawTotalInput) || 0;
      const netAmount = mista ? grossAmount - fiscal.vat - fiscal.rounding : grossAmount / (1 + vat / 100);
      onTotalAmountChange(formatDecimalIT(netAmount > 0 ? netAmount : null));
      setRawTotalInput(formatDecimalIT(grossAmount > 0 ? grossAmount : null));
    } else {
      // L'eco passa dal valore PARSATO, non dal testo digitato: è l'unico
      // punto in cui l'utente può accorgersi che "1.500" è stato letto come
      // millecinquecento (o come 1,50) prima che finisca nel preventivo.
      const netAmount = parseDecimalIT(rawTotalInput);
      const echo = formatDecimalIT(netAmount > 0 ? netAmount : null);
      onTotalAmountChange(echo);
      setRawTotalInput(echo);
    }
  };

  const handleVatRateChange = (newRate: string) => {
    if (!newRate.trim() || newRate === vatRate || (newRate !== IVA_MISTA && ![0, 4, 5, 10, 22].includes(Number(newRate)))) return;
    if (newRate === IVA_MISTA) {
      onVatSplitChange?.(quoteIvaVuote(inputMode));
      onVatRateChange(newRate);
      return;
    }
    onVatRateChange(newRate);
    if (inputMode === 'gross' && rawTotalInput) {
      const newVat = newRate.trim() !== "" && Number.isFinite(Number(newRate)) ? Number(newRate) : 22;
      const newGross = total * (1 + newVat / 100);
      setRawTotalInput(newGross > 0 ? newGross.toFixed(2) : "");
    }
  };

  // Accendere il bonus con la ripartizione attiva semina subito una riga che
  // copre tutto l'imponibile: l'utente la spezza invece di partire dal vuoto.
  const handleBuildingBonusChange = (value: boolean) => {
    onHasBuildingBonusChange?.(value);
    if (value && bonusMultipliEnabled && onBonusLinesChange && bonusLines.length === 0) {
      onBonusLinesChange([bonusLineVuota(0, total)]);
    }
  };

  // Installment handlers
  const handleInstallmentAmountBlur = (position: number) => {
    const raw = rawAmountInputs[position] || "";
    const val = parseDecimalIT(raw) || 0;
    // Un importo scritto a mano non segue più la percentuale del modello di pagamento.
    const updated = installments.map(i =>
      i.position === position ? { ...i, amount: val, percent: val === i.amount ? i.percent : null } : i
    );
    onInstallmentsChange(updated);
    // Rimette nel campo il valore interpretato (vuoto se 0, per non
    // sporcare di "0,00" le rate non ancora compilate).
    setRawAmountInputs(prev => ({
      ...prev,
      [position]: val > 0 ? formatDecimalIT(val) : "",
    }));
  };

  const handleInstallmentPaidChange = (position: number, paid: boolean) => {
    const updated = installments.map(i =>
      i.position === position ? {
        ...i,
        is_paid: paid,
        // Data LOCALE (en-CA): toISOString è UTC e di sera segnava ieri
        paid_date: paid ? new Date().toLocaleDateString('en-CA') : null,
        expected_date: paid ? null : i.expected_date,
      } : i
    );
    onInstallmentsChange(updated);
  };

  /** Evento, stato agganciato e giorni di preavviso della singola rata. */
  // Il nome della rata lo scrive chi la incassa: «merce pronta», «al rogito», «SAL di marzo».
  // Prima era fabbricato dal codice (Acconto 1, Rata 2, Saldo) e non si poteva toccare.
  const handleInstallmentLabelChange = (position: number, label: string) => {
    onInstallmentsChange(installments.map((i) => (i.position === position ? { ...i, label } : i)));
  };

  // Una rata si aggiunge e si toglie da sola. Cambiare il «numero rate» rifaceva il piano
  // da capo e buttava via nomi ed eventi scritti a mano.
  const rinumera = (righe: Installment[]): Installment[] => righe.map((r, idx) => ({ ...r, position: idx }));

  const aggiungiRata = () => {
    const saldo = installments.filter((i) => i.type === 'balance');
    const prima = installments.filter((i) => i.type !== 'balance');
    const nuove = rinumera([
      ...prima,
      { position: 0, label: `Rata ${prima.length + 1}`, type: 'deposit', amount: 0, is_paid: false },
      ...saldo,
    ]);
    onInstallmentsChange(nuove);
  };

  const togliRata = (position: number) => {
    onInstallmentsChange(rinumera(installments.filter((i) => i.position !== position)));
  };

  const handleInstallmentEventoChange = (position: number, patch: Partial<Installment>) => {
    onInstallmentsChange(installments.map(i => (i.position === position ? { ...i, ...patch } : i)));
  };

  const handleInstallmentDateChange = (position: number, field: 'paid_date' | 'expected_date', date?: Date) => {
    const updated = installments.map(i =>
      i.position === position ? {
        ...i,
        // en-CA = YYYY-MM-DD LOCALE: toISOString() è UTC e di sera salvava
        // il giorno prima (bug sistemico già corretto altrove).
        [field]: date ? date.toLocaleDateString('en-CA') : null,
      } : i
    );
    onInstallmentsChange(updated);
  };

  // Render an installment amount input + payment status
  const renderInstallmentInput = (inst: Installment, labelOverride?: string) => (
    <RigaRata
      key={inst.position}
      label={labelOverride || inst.label}
      nome={labelOverride || readOnly ? (
        <span className="block text-sm font-medium">{labelOverride || inst.label}</span>
      ) : (
        <div className="flex items-center gap-1">
          <Input
            value={inst.label}
            onChange={(e) => handleInstallmentLabelChange(inst.position, e.target.value)}
            aria-label={t("Nome della rata {n}", { n: inst.position + 1 })}
            maxLength={60}
            placeholder={t("Nome della rata")}
            title={inst.label}
            className="h-9 min-w-0 border-transparent bg-transparent px-1 text-sm font-medium hover:border-input focus:border-input"
          />
          {inst.type !== 'balance' && (
            <Button type="button" variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0 text-muted-foreground hover:text-destructive"
              aria-label={t("Togli la rata {nome}", { nome: inst.label })} title={t("Togli questa rata")} onClick={() => togliRata(inst.position)}>
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )}
      importo={
        <div className="relative">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">€</span>
          <Input
            type="text" inputMode="decimal"
            value={rawAmountInputs[inst.position] ?? ""}
            onChange={(e) => setRawAmountInputs(prev => ({ ...prev, [inst.position]: e.target.value }))}
            onBlur={() => handleInstallmentAmountBlur(inst.position)}
            aria-label={t("Importo di {nome}", { nome: labelOverride || inst.label })}
            className="h-9 pl-7 pr-2 text-right tabular-nums" placeholder="0,00"
            disabled={readOnly}
          />
        </div>
      }
      amount={inst.type === "financing" && financingCostMode === "trattenuto" ? Math.max(0, inst.amount - parseDecimalIT(financingCost || "")) : inst.amount}
      paid={inst.is_paid}
      paidDate={inst.paid_date ? new Date(inst.paid_date) : undefined}
      expectedDate={inst.expected_date ? new Date(inst.expected_date) : undefined}
      onPaidChange={(paid) => handleInstallmentPaidChange(inst.position, paid)}
      onPaidDateChange={(date) => handleInstallmentDateChange(inst.position, 'paid_date', date)}
      evento={inst.trigger_evento}
      triggerStatusId={inst.trigger_status_id}
      triggerNumero={inst.trigger_numero}
      giorniPreavviso={inst.giorni_preavviso}
      nuova={nuova}
      dateCommessa={dateCommessa}
      statiCommessa={statiCommessa}
      onEventoChange={(ev) => handleInstallmentEventoChange(inst.position, { trigger_evento: ev, trigger_status_id: ev === 'stato_commessa' ? inst.trigger_status_id ?? null : null })}
      onTriggerStatusChange={(sid) => handleInstallmentEventoChange(inst.position, { trigger_status_id: sid })}
      onTriggerNumeroChange={(n) => handleInstallmentEventoChange(inst.position, { trigger_numero: n })}
      onGiorniPreavvisoChange={(g) => handleInstallmentEventoChange(inst.position, { giorni_preavviso: g })}
      onExpectedDateChange={(date) => handleInstallmentDateChange(inst.position, 'expected_date', date)}
      readOnly={readOnly}
    />
  );

  // Render balance section
  const renderBalance = (labelText: string) => {
    // Il saldo finale è l'ULTIMA rata «balance»; i SAL intermedi hanno il loro campo sopra.
    const balanceInst = installments.find(isSaldoFinaleModulo);
    const balanceShown = saldoVisualizzato;
    return (
      <div className={paymentType === "standard" ? undefined : "border-t"}>
        {balanceInst ? (
          <RigaRata
            label={t("Saldo")}
            nome={<span className="block px-1 text-sm font-semibold">{labelText}</span>}
            importo={<span className="block whitespace-nowrap pr-2 text-right text-sm font-semibold tabular-nums">{formatCurrency(balanceShown)}</span>}
            amount={balanceShown}
            paid={balanceInst.is_paid}
            paidDate={balanceInst.paid_date ? new Date(balanceInst.paid_date) : undefined}
            expectedDate={balanceInst.expected_date ? new Date(balanceInst.expected_date) : undefined}
            onPaidChange={(paid) => handleInstallmentPaidChange(balanceInst.position, paid)}
            onPaidDateChange={(date) => handleInstallmentDateChange(balanceInst.position, 'paid_date', date)}
            evento={balanceInst.trigger_evento}
            triggerStatusId={balanceInst.trigger_status_id}
            triggerNumero={balanceInst.trigger_numero}
            giorniPreavviso={balanceInst.giorni_preavviso}
            nuova={nuova}
            dateCommessa={dateCommessa}
            statiCommessa={statiCommessa}
            onEventoChange={(ev) => handleInstallmentEventoChange(balanceInst.position, { trigger_evento: ev, trigger_status_id: ev === 'stato_commessa' ? balanceInst.trigger_status_id ?? null : null })}
            onTriggerStatusChange={(sid) => handleInstallmentEventoChange(balanceInst.position, { trigger_status_id: sid })}
            onTriggerNumeroChange={(n) => handleInstallmentEventoChange(balanceInst.position, { trigger_numero: n })}
            onGiorniPreavvisoChange={(g) => handleInstallmentEventoChange(balanceInst.position, { giorni_preavviso: g })}
            onExpectedDateChange={(date) => handleInstallmentDateChange(balanceInst.position, 'expected_date', date)}
            readOnly={readOnly}
          />
        ) : (
          <div className="flex items-center justify-between py-2.5 text-base font-semibold">
            <span>{labelText}</span>
            <span className="tabular-nums">{formatCurrency(balanceShown)}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4 pb-3 sm:p-6 sm:pb-3">
        <TitoloRiquadro icona={<Euro className="h-4 w-4" />}>{t("Riepilogo Finanziario")}</TitoloRiquadro>
        {azioniTestata}
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0 sm:p-6 sm:pt-0">
        {/* Prima quanto vale il lavoro, poi come si paga: l'importo è quello che serve per salvare. */}
        <div data-silvio-passo={nuova ? "importo" : undefined} className="space-y-3">
        {/* Amount Input Mode Toggle */}
        {!readOnly && (
          <Tabs value={inputMode} onValueChange={(v) => handleInputModeChange(v as AmountInputMode)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="net">{t("Imponibile")}</TabsTrigger>
              <TabsTrigger value="gross" disabled={!ivaConfermata}>{t("IVA Inclusa")}</TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        {/* Importo e IVA affiancati se c'è posto; nelle colonne strette e sul telefono l'IVA va sotto, su una riga sua. */}
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        {/* Total Amount */}
        <div className="min-w-0 flex-[1_1_11rem] space-y-2">
          <Label htmlFor="total" className="block">
            {inputMode === 'gross' ? t("Importo Totale (IVA Inclusa)") : t("Importo Totale (Imponibile)")} *
          </Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">€</span>
            <Input
              id="total"
              type="text" inputMode="decimal"
              value={rawTotalInput}
              onChange={(e) => setRawTotalInput(e.target.value)}
              onBlur={handleTotalBlur}
              className="pl-8" placeholder={daContratto ? t("Importo di competenza da confermare") : "0.00"}
              disabled={readOnly}
            />
          </div>
        </div>

        {/* VAT Rate */}
        <SceltaAliquotaIva
          value={vatRate}
          onChange={handleVatRateChange}
          conMista={!!onVatSplitChange}
          disabled={readOnly}
          nota={notaIva}
        />
        </div>

        </div>
        {mista && onVatSplitChange && <QuoteIvaMista value={splitDraft} readOnly={readOnly} error={fiscal.error} onChange={(draft) => {
          onVatSplitChange(draft);
          if (inputMode === "gross" && rawTotalInput.trim()) {
            const next = calcolaQuoteIva(draft);
            onTotalAmountChange(formatDecimalIT(Math.max(0, parseDecimalIT(rawTotalInput) - next.vat - next.rounding)));
          }
        }} onUseTotal={() => {
          const next = calcolaQuoteIva(splitDraft);
          onTotalAmountChange(formatDecimalIT(next.net));
          setRawTotalInput(formatDecimalIT(inputMode === "gross" ? next.gross : next.net));
        }} />}

        <div className="grid items-start gap-4 sm:grid-cols-2">
        {/* Payment Type */}
        <div data-silvio-passo={nuova ? "pagamento-commessa" : undefined} className="min-w-0 space-y-2">
          <Label>{t("Tipo Pagamento")}</Label>
          <Select
            value={daContratto && installments.length === 0 ? "" : paymentType}
            onValueChange={(value) => {
              if ((value === "standard" || value === "financing") && value !== paymentType) onPaymentTypeChange(value);
            }}
            disabled={readOnly}
          >
            <SelectTrigger>
              <SelectValue placeholder={t("Condizioni da confermare")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="standard">{t("Standard (Acconti)")}</SelectItem>
              <SelectItem value="financing">{t("Finanziamento")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Building Bonus Toggle */}
        <div className="flex min-h-10 items-center justify-between gap-2 sm:self-end">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            <Label htmlFor="building-bonus" className="cursor-pointer">{t("Bonus Edilizio")}</Label>
          </div>
          <Switch
            id="building-bonus"
            checked={hasBuildingBonus || false}
            onCheckedChange={handleBuildingBonusChange}
            disabled={readOnly}
          />
        </div>
        </div>

        {/* Ripartizione su più agevolazioni (opt-in azienda): il contratto si
            divide fra due o più bonus, ognuno con la sua pratica e la sua
            causale di bonifico parlante. */}
        {hasBuildingBonus && bonusMultipliEnabled && onBonusLinesChange && (
          <BonusLinesCard
            lines={bonusLines}
            onChange={onBonusLinesChange}
            totaleCommessa={total}
            vatRate={vat}
            readOnly={readOnly}
            datiCausale={datiCausale}
          />
        )}

        {/* VAT Summary */}
        <div className="space-y-1 rounded-lg bg-muted/50 px-3 py-2">
          <div className="flex justify-between text-sm">
            <span>{t("Imponibile")}</span>
            <span>{daContratto && !totalAmount.trim() ? t("Da confermare") : formatCurrency(total)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span>{mista ? t("IVA mista (10% e 22%)") : ivaConfermata ? t("IVA ({aliquota}%)", { aliquota: vat }) : t("IVA da confermare")}</span>
            <span>{ivaConfermata ? formatCurrency(vatAmount) : "—"}</span>
          </div>
          {mista && fiscal.rounding !== 0 && <div className="flex justify-between text-sm"><span>{t("Arrotondamento")}</span><span>{formatCurrency(fiscal.rounding)}</span></div>}
          <div className="flex justify-between border-t pt-1.5 font-medium">
            <span>{t("Totale con IVA")}</span>
            <span>{ivaConfermata ? formatCurrency(totalWithVat) : t("Da definire dopo conferma IVA")}</span>
          </div>
          {hasBuildingBonus && quotaBonificoParlante(bonusLines) > 0 && (() => {
            // Il /1.22 di prima era GIUSTO: la banca non conosce l'aliquota
            // della fattura e per prassi scorpora sempre al 22% (circolare AdE
            // 40/E/2010). Sostituirlo con l'IVA vera gonfiava la trattenuta su
            // ogni lavoro al 10% o al 4%.
            // Solo la parte pagata con bonifico parlante: mobili e verde arrivano interi.
            const lordoParlante = totalWithVat * quotaBonificoParlante(bonusLines);
            const bankTaxableBase = lordoParlante / (1 + IVA_SCORPORO_BANCA);
            const bankWithholding = ritenutaSuLordo(lordoParlante);
            return (
              <div className="mt-2 space-y-1 rounded-md border bg-card p-2">
                <p className="flex items-center gap-1 text-xs font-medium">
                  <Building2 className="h-3 w-3" />
                  {t("Ritenuta Bonus Edilizio")}
                </p>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{t("Imponibile bancario (÷ {divisore})", { divisore: (1 + IVA_SCORPORO_BANCA).toFixed(2).replace(".", ",") })}</span>
                  <span className="tabular-nums">{formatCurrency(bankTaxableBase)}</span>
                </div>
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-muted-foreground">{t("Ritenuta 11%")}</span>
                  <span className="tabular-nums">{formatCurrency(bankWithholding)}</span>
                </div>
                {/* Il numero che interessa davvero: quanto entra in cassa */}
                <div className="mt-1 flex justify-between border-t pt-1 text-sm font-bold">
                  <span>{t("Incasso netto (dopo ritenuta)")}</span>
                  <span className="tabular-nums">{formatCurrency(totalWithVat - bankWithholding)}</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("Ritenuta trattenuta dalla banca — recuperabile in dichiarazione")}
                </p>
              </div>
            );
          })()}
        </div>

        {paymentType === 'standard' ? (
          <>
            {avvisoRateContratto && <p role="alert" className="rounded-md border border-orange-200 bg-card p-3 text-sm">{avvisoRateContratto}</p>}
            {/* Number of installments selector */}
            {!readOnly && !salPayment && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <Label>{t("Rate · {n}", { n: installments.length })}</Label>
                  {(() => {
                    // Sintesi a colpo d'occhio: quanto è già allocato in acconti
                    // e quanto resta a saldo, senza dover scorrere i singoli campi.
                    const deposits = installments.filter(i => i.type === 'deposit');
                    if (deposits.length === 0) return null;
                    const depositsTotal = deposits.reduce((s, d) => s + (d.amount || 0), 0);
                    return (
                      <span className="text-xs text-muted-foreground">
                        {t(deposits.length === 1 ? "{n} acconto per {importo} · Saldo {saldo}" : "{n} acconti per {importo} · Saldo {saldo}", { n: deposits.length, importo: formatCurrency(depositsTotal), saldo: formatCurrency(saldoVisualizzato) })}
                      </span>
                    );
                  })()}
                  </div>
                  {/* Col contratto importato le rate possono non esserci ancora: si dice
                      com'è, e finché ce ne sono si può tornare a «nessuna». */}
                  {daContratto && (installments.length === 0 ? (
                    <span className="text-sm text-muted-foreground">{t("Nessuna rata: da confermare dal contratto")}</span>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" onClick={() => onNumInstallmentsChange(0)}>
                      {t("Torna a nessuna rata")}
                    </Button>
                  ))}
                  {/* Una rata alla volta: il menu «numero rate» rifaceva il piano da capo e
                      buttava via nomi, importi ed eventi scritti a mano. */}
                  <Button type="button" variant="outline" size="sm" onClick={aggiungiRata}>
                    <Plus className="h-3.5 w-3.5" />{t("Aggiungi una rata")}
                  </Button>
                </div>
                {invoiceLinksError && <p role="alert" className="text-xs text-destructive">
                  {t("Non riesco a verificare i documenti collegati. Prima di cambiare il piano, controlla le fatture e le bozze in «Fatture al cliente».")}
                </p>}
                {hasLinkedInvoices && <p role="status" className="text-xs text-orange-800">
                  {t("La commessa ha documenti collegati. Cambiando numero o importi delle rate, verifica e riconcilia i collegamenti in «Fatture al cliente»: i documenti restano nell’elenco, ma non vengono ridimensionati automaticamente sul nuovo piano.")}
                </p>}
              </div>
            )}

            {/* Acconti e SAL intermedi, in ordine di posizione: ognuno col suo importo */}
            <div className="!mt-1.5 divide-y">
            {installments
              .filter(i => i.type === 'deposit' || (i.type === 'balance' && !isSaldoFinaleModulo(i)))
              .sort((a, b) => a.position - b.position)
              .map(inst => renderInstallmentInput(inst))}

            {/* Balance */}
            {salPayment ? <div role="status" className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3"><p className="text-sm font-semibold">{salPayment.mode==="advance_sal"?t("Acconto + SAL effettivi"):t("Solo SAL effettivi")}</p><div className="flex justify-between gap-3 text-sm"><span>{t("Da maturare con i lavori")}</span><strong className="tabular-nums">{formatCurrency(Math.max(0,totalWithVat-installments.reduce((sum,r)=>sum+r.amount,0)))}</strong></div><p className="text-xs text-muted-foreground">{t("È il residuo del contratto, non una rata già esigibile. Numero, importi e date dei SAL si definiscono durante i lavori. Dalla quota certificata prepari la fattura e la scadenza.")}</p></div> : installments.length > 0 ? renderBalance(t("Saldo da Pagare")) : <p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">{t("Pagamenti da confermare. Nessuna rata o scadenza generata dal contratto.")}</p>}
            </div>
          </>
        ) : (
          <>
            {/* Number of deposits selector for financing */}
            {!readOnly && (
              <div className="space-y-2">
                <Label>{t("Numero Acconti")}</Label>
                <Select
                  value={(numInstallments - 2).toString()}
                  onValueChange={(v) => {
                    const n = Number(v);
                    if (v !== "" && Number.isInteger(n) && n >= 0 && n <= 5 && n + 2 !== numInstallments) onNumInstallmentsChange(n + 2);
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 4, 5].map(n => (
                      <SelectItem key={n} value={n.toString()}>
                        {n === 0 ? t("Nessun acconto") : t(n === 1 ? "{n} Acconto bonifico" : "{n} Acconti bonifico", { n })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Deposit installments (if any) */}
            {installments.filter(i => i.type === 'deposit').map(inst =>
              renderInstallmentInput(inst, t("{nome} (opzionale)", { nome: inst.label }))
            )}

            {/* SAL intermedi, ognuno col suo importo */}
            {installments
              .filter(i => i.type === 'balance' && !isSaldoFinaleModulo(i))
              .sort((a, b) => a.position - b.position)
              .map(inst => renderInstallmentInput(inst))}

            {/* Financing amount */}
            {(() => {
              const finInst = installments.find(i => i.type === 'financing');
              return finInst ? renderInstallmentInput(finInst, t("Valore Finanziamento")) : null;
            })()}

            {/* Financing Cost */}
            <div className="space-y-2">
              <Label htmlFor="financing-cost">{t("Costo Finanziaria")}</Label>
              <p className="text-xs text-muted-foreground">{t("Costo a carico dell’azienda, trattenuto oppure pagato separatamente")}</p>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">€</span>
                <Input
                  id="financing-cost"
                  type="text" inputMode="decimal"
                  value={rawFinancingCostInput}
                  onChange={(e) => setRawFinancingCostInput(e.target.value)}
                  onBlur={() => {
                    const val = parseDecimalIT(rawFinancingCostInput);
                    const echo = val > 0 ? formatDecimalIT(val) : "";
                    setRawFinancingCostInput(echo);
                    onFinancingCostChange?.(echo);
                  }}
                  className="pl-8" placeholder="0,00"
                  disabled={readOnly}
                />
              </div>
            </div>

            {onFinancingCostModeChange && <FinancingCostModeField value={financingCostMode} onChange={onFinancingCostModeChange} disabled={readOnly} />}
            {financingCostMode && <p className="rounded-md bg-muted p-3 text-sm" aria-live="polite">
              {t("Incasso previsto dalla finanziaria:")} <strong>{formatCurrency(Math.max(0,
                installments.filter(i => i.type === "financing").reduce((sum, i) => sum + i.amount, 0)
                - (financingCostMode === "trattenuto" ? parseDecimalIT(financingCost || "") : 0)))}</strong>.
              {financingCostMode === "separato" && <> {t("Costo da registrare come uscita separata:")} <strong>{formatCurrency(parseDecimalIT(financingCost || ""))}</strong>.</>}
            </p>}
            {/* Balance */}
            {renderBalance(t("Saldo Cliente"))}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ── FinancialSummaryReadOnly ────────────────────────────────────

export interface ContestoIncassiUnificati {
  rate: Installment[];
  renderRata: (rata: Installment, dettaglioDocumento?: ReactNode) => ReactNode;
  /** L'importo della rata come la scheda lo mostra (saldo finale, finanziamento trattenuto…). */
  importoRata?: (rata: Installment) => number;
  comandiBanca: ReactNode;
  /** Ciò che cambia la lettura del piano: SAL, costo della finanziaria, IVA mista, ritenuta della banca. */
  notePiano: ReactNode;
  /** «107.583,97 € + IVA 10% 10.758,40 €»: come si compone il totale del contratto. */
  composizioneContratto?: string;
  incassatoEffettivo?: number;
  daIncassareEffettivo?: number;
  incassatoPiano: number;
  daIncassarePiano: number;
  totalePiano: number;
}

interface FinancialSummaryReadOnlyProps {
  invoiceUrl?: (id: string) => string;
  totaliIncassi?: {incassato: number; daIncassare: number};
  elencoUnificato?: (piano: ContestoIncassiUnificati) => ReactNode;
  onManageInvoice?: (installment: Installment, amount: number) => void;
  totalAmount: number;
  vatRate?: number;
  vatSplit?: QuoteIvaDraft | null;
  salPayment?: PianoSalAperto | null;
  paymentType: PaymentType;
  installments: Installment[];
  hasBuildingBonus?: boolean;
  /** La ripartizione tra i bonus: mobili e verde non passano dal bonifico parlante. */
  bonusLines?: BonusLine[];
  financingCost?: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  onInstallmentPaidToggle?: (installment: Installment, paid: boolean) => void;
  /** Se presente, le date incasso/prevista diventano modificabili inline
      (solo rate già su DB, cioè con id). */
  onInstallmentDateChange?: (installment: Installment, field: 'paid_date' | 'expected_date', date?: Date) => void;
  /** Con orderId + conPrimaNota, le rate pagate offrono "Registra incasso"
      in Prima Nota (gate: permesso canViewPrimaNota del chiamante). */
  orderId?: string;
  orderCode?: string | null;
  conPrimaNota?: boolean;
  /** Nome del cliente: aiuta il match banca↔rate (citato nella causale). */
  clienteNome?: string | null;
  /** Varianti approvate con la data: il saldo già pagato conta quelle fino al giorno del pagamento. */
  varianti?: ReadonlyArray<VarianteDatata>;
}

export function FinancialSummaryReadOnly({
  totalAmount,
  vatRate = 22,
  vatSplit,
  salPayment,
  paymentType,
  installments,
  hasBuildingBonus,
  bonusLines,
  financingCost,
  financingCostMode,
  onInstallmentPaidToggle,
  onInstallmentDateChange,
  orderId,
  orderCode,
  conPrimaNota,
  clienteNome,
  varianti,
  onManageInvoice,
  elencoUnificato,
  totaliIncassi,
  invoiceUrl,
}: FinancialSummaryReadOnlyProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  // Una query per tutta la card: quali rate hanno già la loro registrazione.
  const { data: incassiRegistrati = {} } = useIncassiRegistrati(orderId, !!conPrimaNota);
  const [riconciliaOpen, setRiconciliaOpen] = useState(false);
  const splitSummary = vatSplit ? calcolaQuoteIva(vatSplit) : null;
  const quoteValide = splitSummary && !splitSummary.error ? splitSummary : null;
  const totalWithVat = lordoPattuitoConQuote(totalAmount, vatRate, quoteValide);
  const vatAmount = totalWithVat - totalAmount - (splitSummary?.rounding ?? 0);
  const financingCostValue = paymentType === "financing" ? (financingCost || 0) : 0;

  // Piani a 3+ rate: il tipo rata conosce solo deposit/balance/financing, quindi
  // SAL intermedi e saldo arrivano ENTRAMBI come 'balance'. Solo l'ULTIMA rata
  // balance è il saldo calcolato per differenza: le intermedie valgono il LORO
  // importo. Prima ogni riga 'balance' mostrava l'intero residuo e la seconda
  // spariva dalla lista (il render faceva find() della prima e basta).
  // La regola sta in lib/orders/saldoFinale, la stessa del salvataggio.
  const posSaldoFinale = installments[indiceSaldoFinale(installments)]?.position ?? null;
  const isSaldoFinale = (i: Installment) => i.type === 'balance' && i.position === posSaldoFinale;
  const balanceAmount = importoSaldoFinale(installments, totalWithVat, financingCostValue, financingCostMode);
  // Il saldo già pagato vale quanto è entrato quel giorno: una variante approvata dopo resta da incassare.
  const incassiRate = varianti
    ? calculateInstallmentCollections({ installments, totalAmount, vatRate, totaleLordo: quoteValide ? totalWithVat : undefined, financingCost: financingCostValue, financingCostMode, includeFinancing: true, varianti })
    : null;
  const importoRata = (i: Installment) => (i.documento_quota_lorda != null ? i.documento_quota_lorda : isSaldoFinale(i)
    ? (i.is_paid && incassiRate ? incassiRate[installments.findIndex(originale => i.id ? originale.id === i.id : originale.position === i.position)] ?? balanceAmount : balanceAmount)
    : i.type === "financing" && financingCostMode === "trattenuto" ? Math.max(0, i.amount - financingCostValue) : i.amount);
  // Stessa regola di intestazione e conto economico (incassiDellaCommessa).
  const incassi = incassiDellaCommessa({ installments, totalAmount, vatRate,
    totalePattuitoLordo: quoteValide ? totalWithVat : undefined, paymentType, financingCost, financingCostMode, varianti });
  const collectedAmount = incassi.incassatoLordo;
  const dueAmount = incassi.daIncassareLordo;

  const formatPaymentDate = (dateStr?: string | null) => {
    if (!dateStr) return null;
    return format(new Date(dateStr), "dd/MM/yyyy", { locale: dateFnsCampo() });
  };

  // Ogni rata in una riga (01/11/2026, Dimora): prima lo STATO — incassata, da incassare, scaduta — poi
  // importo, fattura e data. L'azienda incassa: «Incassata», non «Pagato» (pagato è quello che dà lei).
  const oggi = new Date();
  oggi.setHours(0, 0, 0, 0);
  const giorniDa = (d: string) => Math.round((oggi.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  const renderPaymentRow = (inst: Installment, displayAmount?: number, dettaglioDocumento?: ReactNode) => {
    const amount = displayAmount ?? inst.amount;
    const partialPaid = Number(inst.fattura?.importo_pagato ?? 0);
    const quotaRipartita = inst.documento_quota_lorda != null;
    const fatturaImportata = !!inst.invoice_id;
    const incassoRegistrato = inst.id ? incassiRegistrati[inst.id] : undefined;
    const isPartial = !inst.is_paid && partialPaid > 0 && partialPaid < amount;
    if (amount <= 0 && inst.type !== 'balance') return null;

    const scaduta = !inst.is_paid && !!inst.expected_date && new Date(inst.expected_date) < oggi;
    const canEditDate = !!onInstallmentDateChange && !!inst.id;
    // La data prevista di una rata a evento è quella dell'evento (la tiene il database): non si scrive a
    // mano. La data dell'incasso, invece, si scrive come sempre.
    const aEvento = !!inst.trigger_evento && inst.trigger_evento !== 'data_fissa';
    const canEditExpected = canEditDate && !aEvento;
    const stato = inst.is_paid ? "incassata" : isPartial ? "parziale" : scaduta ? "scaduta" : "da_incassare";
    const STILE = {
      incassata: { punto: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-800 ring-emerald-200", testo: t("Incassata") },
      da_incassare: { punto: "bg-orange-400", pill: "bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:ring-orange-900", testo: t("Da incassare") },
      parziale: { punto: "bg-sky-500", pill: "bg-sky-50 text-sky-800 ring-sky-200", testo: t("Incassata in parte") },
      scaduta: { punto: "bg-red-500", pill: "bg-red-50 text-red-800 ring-red-200", testo: t("Scaduta") },
    }[stato];
    // 26/11/2026: da computer, se c'è il selettore «Da incassare / Incassata», la pastiglia
    // accanto al nome dice la stessa cosa una seconda volta (la terza è il pallino colorato).
    // Sparisce solo per questi due stati: «Scaduta» e «Incassata in parte» il selettore non
    // li sa dire, quindi lì resta. Sul telefono il selettore non c'è e la pastiglia è l'unico stato.
    const statoNelSelettore = (stato === "incassata" || stato === "da_incassare")
      && amount > 0 && !!onInstallmentPaidToggle && !quotaRipartita && !fatturaImportata;
    // La data si legge nel selettore accanto quando c'è: qui non si ripete. Resta per le scadute (con i giorni).
    const quando = inst.is_paid
      ? (inst.paid_date && (!canEditDate || incassoRegistrato) ? t("il {data}", { data: formatPaymentDate(inst.paid_date) ?? "" }) : null)
      : scaduta && inst.expected_date
        ? t("doveva entrare il {data} · da {n} giorni", { data: formatPaymentDate(inst.expected_date) ?? "", n: giorniDa(inst.expected_date) })
        : aEvento
          ? (() => {
              const valori = { quando: quandoSiIncassa(inst.trigger_evento, inst.trigger_numero), data: formatPaymentDate(inst.expected_date) ?? "" };
              if (inst.importo_da_misurare) return inst.expected_date
                ? t("Si incassa {quando}, a misura sull'avanzamento · il {data}", valori)
                : t("Si incassa {quando}, a misura sull'avanzamento · data ancora da conoscere", valori);
              return inst.expected_date ? t("Si incassa {quando} · il {data}", valori) : t("Si incassa {quando} · data ancora da conoscere", valori);
            })()
          : canEditExpected ? null : inst.expected_date ? t("prevista il {data}", { data: formatPaymentDate(inst.expected_date) ?? "" }) : t("senza data prevista");
    // Al telefono il selettore della data non c'è (si corregge dal computer): la data si legge qui.
    const dataTelefono = inst.is_paid
      ? (inst.paid_date ? t("il {data}", { data: formatPaymentDate(inst.paid_date) ?? "" }) : null)
      : inst.expected_date ? t("prevista il {data}", { data: formatPaymentDate(inst.expected_date) ?? "" }) : null;

    return (
      <li
        key={inst.position}
        className={cn(
          // Il nome ha sempre 11rem: nella finestra «Gestisci» i comandi a destra lo coprivano.
          // Telefono (01/11/2026): tre righe al massimo — nome, stato e importo; data o fattura; comandi.
          "grid gap-x-3 gap-y-1.5 px-3 py-2.5 sm:grid-cols-[minmax(11rem,1fr)_auto] sm:items-center sm:gap-y-2 sm:py-3",
          stato === "scaduta" && "bg-red-50/60 dark:bg-red-950/20",
        )}
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <span aria-hidden="true" className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", STILE.punto)} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-x-2">
              <span className="min-w-0 truncate font-medium">{inst.label}</span>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", STILE.pill, statoNelSelettore && "sm:hidden")}>{STILE.testo}</span>
              {!dettaglioDocumento && <span className={cn("ml-auto shrink-0 font-semibold tabular-nums sm:hidden", stato === "incassata" ? "text-emerald-700" : "text-foreground")}>{formatCurrency(amount)}</span>}
            </p>
            {/* Seconda riga: quando (al telefono anche la data, che al computer sta nel selettore) e fattura. */}
            {(quando || isPartial || dataTelefono || inst.fattura) && (
              <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-snug", stato === "scaduta" ? "font-medium text-red-700" : "text-muted-foreground")}>
                {quando && <span>{quando}</span>}
                {!quando && dataTelefono && <span className="sm:hidden">{dataTelefono}</span>}
                {isPartial && <span>{t("entrati {entrati}, restano {restano}", { entrati: formatCurrency(partialPaid), restano: formatCurrency(inst.quota_fattura_residua ?? Math.max(0, amount - partialPaid)) })}</span>}
                {/* La fattura interna che incassa la rata (25/09/2026): pagata l'una, pagata l'altra. */}
                {inst.fattura && !dettaglioDocumento && (
                  <Link to={fatturaImportata ? `/azienda/documenti/importata/${inst.invoice_id}` : invoiceUrl?.(inst.fattura.id) ?? `/azienda/documenti/${inst.fattura.id}/dettaglio`} className="tap-compact inline-flex items-center gap-1 font-normal text-primary hover:underline">
                    <FileText className="h-3 w-3" />
                    {inst.fattura.stato === "bozza" ? t("Fattura in bozza") : t("Fattura n. {numero}", { numero: inst.fattura.numero ?? "" })}
                  </Link>
                )}
              </p>
            )}
            {quotaRipartita && <p className="mt-1 text-xs text-muted-foreground">{Number(inst.quota_fattura_non_esigibile)>0
              ? t("Quota della fattura: {quota} · incassato {incassato} · residuo {residuo} · non da incassare ora {importo}. Gli incassi si registrano sulla fattura.", { quota: formatCurrency(inst.documento_quota_lorda!), incassato: formatCurrency(partialPaid), residuo: formatCurrency(inst.quota_fattura_residua ?? 0), importo: formatCurrency(inst.quota_fattura_non_esigibile!) })
              : t("Quota della fattura: {quota} · incassato {incassato} · residuo {residuo}. Gli incassi si registrano sulla fattura.", { quota: formatCurrency(inst.documento_quota_lorda!), incassato: formatCurrency(partialPaid), residuo: formatCurrency(inst.quota_fattura_residua ?? 0) })}</p>}
            {inst.id && onManageInvoice && <button type="button" className={cn("mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-md border bg-background px-2 text-xs font-medium text-primary hover:bg-muted", inst.documento_fiscale_id && dettaglioDocumento && "max-sm:hidden")} aria-label={t(inst.documento_fiscale_id ? "Gestisci fattura · {nome}" : "Collega fattura · {nome}", { nome: inst.label })} onClick={() => onManageInvoice(inst, amount)}><FileText className="h-3.5 w-3.5" aria-hidden />{inst.documento_fiscale_id ? t("Gestisci fattura") : t("Collega fattura")}</button>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pl-5 sm:justify-end sm:gap-2 sm:pl-0">
          {!dettaglioDocumento && <span className={cn("text-base font-semibold tabular-nums max-sm:hidden", stato === "incassata" ? "text-emerald-700" : "text-foreground")}>{formatCurrency(amount)}</span>}
          {/* Telefono: lo stato è già la pillola accanto al nome; qui solo l'azione che serve. Prima
              c'era anche l'interruttore «Da incassare / Incassata», un secondo selettore dello stesso stato. */}
          {amount > 0 && onInstallmentPaidToggle && !quotaRipartita && !fatturaImportata && !inst.is_paid && (
            <button type="button" onClick={() => onInstallmentPaidToggle(inst, true)}
              className="inline-flex min-h-8 items-center gap-1 rounded-md border bg-background px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 sm:hidden">
              <Check className="h-3.5 w-3.5" aria-hidden />{t("Segna incassata")}
            </button>
          )}
          {amount > 0 && onInstallmentPaidToggle && !quotaRipartita && !fatturaImportata && (
            <div className="inline-flex rounded-lg border bg-background p-0.5 max-sm:hidden" role="radiogroup" aria-label={t("Stato incasso {nome}", { nome: inst.label })}>
              <button
                type="button" role="radio" aria-checked={!inst.is_paid}
                disabled={!!incassoRegistrato}
                title={incassoRegistrato ? t("Per riaprire la rata, elimina l’incasso dalla Prima Nota.") : undefined}
                onClick={() => inst.is_paid && onInstallmentPaidToggle(inst, false)}
                className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:opacity-60 sm:px-2.5",
                  !inst.is_paid ? "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}
              >
                <Clock className="h-3 w-3 max-sm:hidden" />{t("Da incassare")}
              </button>
              <button
                type="button" role="radio" aria-checked={!!inst.is_paid}
                onClick={() => !inst.is_paid && onInstallmentPaidToggle(inst, true)}
                className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors sm:px-2.5",
                  inst.is_paid ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200" : "text-muted-foreground hover:bg-muted")}
              >
                <Check className="h-3 w-3 max-sm:hidden" />{t("Incassata")}
              </button>
            </div>
          )}
          {/* Data: si corregge da qui. Incassata → data dell'incasso; da incassare → data prevista. */}
          {amount > 0 && !fatturaImportata && (inst.is_paid ? canEditDate && !quotaRipartita && !incassoRegistrato : canEditExpected) && (
            <span className="max-sm:hidden"><DatePickerField
              label={inst.is_paid ? t("Data incasso") : t("Data prevista")}
              date={inst.is_paid ? (inst.paid_date ? new Date(inst.paid_date) : undefined) : (inst.expected_date ? new Date(inst.expected_date) : undefined)}
              onDateChange={(d) => onInstallmentDateChange!(inst, inst.is_paid ? 'paid_date' : 'expected_date', d)}
            /></span>
          )}
          {/* Rata incassata → un tap e la registrazione nasce in Prima Nota (solo rate su DB: senza id non
              c'e' aggancio idempotente). Con una fattura interna l'incasso lo scrive la fattura: un secondo
              sarebbe un doppione (e il database lo rifiuta). */}
          {conPrimaNota && orderId && inst.is_paid && !!inst.id && amount > 0 && !inst.documento_fiscale_id && !fatturaImportata && (
            <RegistraIncassoPrimaNota inst={inst} amount={amount} orderId={orderId} orderCode={orderCode} entryId={incassoRegistrato} />
          )}
        </div>
        {dettaglioDocumento && <div className="income-rate-invoice sm:col-span-2">{dettaglioDocumento}</div>}
      </li>
    );
  };

  const visibili = installments.filter(i => i.amount > 0 || i.type === 'balance');
  const incassate = visibili.filter(i => i.is_paid).length;
  // Rate ancora da incassare, con l'importo MOSTRATO (per il saldo quello calcolato): sono i candidati della
  // riconciliazione banca. Senza le rate con una fattura interna: il bonifico va sulla fattura, e la rata la segue.
  const daIncassare: RataDaIncassare[] = installments
    .filter(i => !i.is_paid && !!i.id && !i.documento_fiscale_id && !i.invoice_id)
    .map(i => ({ id: i.id!, label: i.label, amount: importoRata(i), expected_date: i.expected_date ?? null }))
    .filter(r => r.amount > 0);
  const prossima = installments
    .filter(i => !i.is_paid && importoRata(i) > 0)
    .sort((a, b) => String(a.expected_date ?? "9999").localeCompare(String(b.expected_date ?? "9999")))[0];
  const incassabile = totalWithVat - costoTrattenuto(financingCostValue, financingCostMode);
  const pct = incassabile > 0 ? Math.min(100, Math.round((collectedAmount / incassabile) * 100)) : 0;
  const ordinate = [
    ...installments.filter(i => i.type === 'deposit'),
    ...(paymentType === 'financing' ? installments.filter(i => i.type === 'financing') : []),
    // Rate intermedie (SAL) e saldo finale: tutte le righe 'balance' in ordine di posizione.
    ...installments.filter(i => i.type === 'balance').sort((a, b) => a.position - b.position),
  ];

  const comandiBanca = <>
          {conPrimaNota && orderId && daIncassare.length > 0 && (
            <Button
              type="button" variant="outline" size="sm" className="max-sm:hidden"
              onClick={() => setRiconciliaOpen(true)}
              title={t("Cerca fra gli accrediti bancari i bonifici che combaciano con le rate da incassare")}
            >
              <Landmark className="h-4 w-4" />
              {t("Riconcilia con banca")}
            </Button>
          )}
          {conPrimaNota && orderId && (
            <RiconciliaRateBancaDialog
              open={riconciliaOpen}
              onOpenChange={setRiconciliaOpen}
              companyId={effectiveCompany?.id}
              orderId={orderId}
              orderCode={orderCode}
              clienteNome={clienteNome}
              rateNonPagate={daIncassare}
            />
          )}
  </>;
  const conCostoFinanziaria = paymentType === 'financing' && financingCostValue > 0;
  const etichettaIva = vatSplit ? t("IVA mista 10% e 22%") : t("IVA {aliquota}%", { aliquota: vatRate });
  const composizioneContratto = `${formatCurrency(totalAmount)} + ${etichettaIva} ${formatCurrency(vatAmount)}`;
  /* Il contratto, in fondo e in piccolo: è il riferimento, non la prima cosa da leggere. */
  const rigaContratto = <p className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          <span>{t("Contratto: imponibile")} <span className="tabular-nums text-foreground">{formatCurrency(totalAmount)}</span> + {etichettaIva} <span className="tabular-nums">{formatCurrency(vatAmount)}</span></span>
          <span>{t("Totale")} <strong className="tabular-nums text-foreground">{formatCurrency(totalWithVat)}</strong> {t("IVA inclusa")}</span>
        </p>;
  const lordoParlante = hasBuildingBonus ? totalWithVat * quotaBonificoParlante(bonusLines) : 0;
  // Un piano senza rata di saldo e scritto senza IVA: le righe sommano meno del totale da incassare e va detto.
  // Negli «Acconto + SAL» il resto matura coi lavori, non è una differenza.
  const nonDivisi = salPayment || installments.length === 0 ? 0
    : Math.round((incassabile - installments.reduce((s, i) => s + importoRata(i), 0)) * 100) / 100;
  const notePiano = (salPayment || conCostoFinanziaria || vatSplit || lordoParlante > 0 || nonDivisi > 0.05) ? <div className="space-y-3">
        {nonDivisi > 0.05 && <p role="status" className="text-sm text-orange-800 dark:text-orange-300">{t("{importo} del totale con IVA non sono divisi in rate.", { importo: formatCurrency(nonDivisi) })}</p>}
        {salPayment && <p role="status" className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-sm">{t("{piano}: i pagamenti maturano dai lavori certificati. Il residuo del contratto non è una scadenza da incassare oggi.", { piano: salPayment.mode==="advance_sal"?t("Acconto + SAL"):t("Solo SAL") })}</p>}
        {conCostoFinanziaria && (
          <p className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t(financingCostMode === "trattenuto" ? "Costo della finanziaria (trattenuto)" : financingCostMode === "separato" ? "Costo della finanziaria (uscita separata)" : "Costo della finanziaria (modalità da verificare)")}</span>
            <span className="font-medium text-destructive">- {formatCurrency(financingCostValue)}</span>
          </p>
        )}

        {vatSplit && <QuoteIvaMista value={vatSplit} readOnly onChange={() => {}} />}
        {lordoParlante > 0 && (
          // Base della banca: lordo scorporato al 22% convenzionale, non con
          // l'aliquota del documento (circolare AdE 40/E/2010).
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-lg border px-3 py-2 text-xs text-orange-800 dark:text-orange-300">
            <Building2 className="h-3.5 w-3.5 shrink-0 self-center" aria-hidden />
            <strong className="font-semibold">{t("Ritenuta Bonus Edilizio")}</strong>
            <span>{t("Ritenuta 11%")} <strong className="tabular-nums">{formatCurrency(ritenutaSuLordo(lordoParlante))}</strong></span>
            <span>{t("Imponibile bancario (÷ {divisore})", { divisore: (1 + IVA_SCORPORO_BANCA).toLocaleString(intlCampo(), { minimumFractionDigits: 2 }) })} <span className="tabular-nums">{formatCurrency(lordoParlante / (1 + IVA_SCORPORO_BANCA))}</span></span>
            <span className="basis-full">{t("Importo trattenuto dalla banca — recuperabile in dichiarazione")}</span>
          </p>
        )}
  </div> : null;
  if (elencoUnificato) return <>{elencoUnificato({rate: ordinate, renderRata: (rata, dettaglio) => renderPaymentRow(rata, importoRata(rata), dettaglio), importoRata, comandiBanca, notePiano, composizioneContratto, incassatoEffettivo: totaliIncassi?.incassato, daIncassareEffettivo: totaliIncassi?.daIncassare, incassatoPiano: collectedAmount, daIncassarePiano: dueAmount, totalePiano: incassabile})}</>;

  return (
    <Card className="income-rates-card">
      <CardHeader className="space-y-3 max-sm:p-3 max-sm:pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Euro className="h-5 w-5 max-sm:h-4 max-sm:w-4" />
              {t("Incassi dal cliente")}
            </CardTitle>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {visibili.length === 0
                ? t("Nessuna rata ancora.")
                : incassate === visibili.length
                  ? t("Tutte le {n} rate incassate.", { n: visibili.length })
                  : !prossima
                    ? t("{incassate} di {totale} rate incassate.", { incassate, totale: visibili.length })
                    : prossima.expected_date
                      ? t("{incassate} di {totale} rate incassate · prossima: {nome} il {data}.", { incassate, totale: visibili.length, nome: prossima.label, data: formatPaymentDate(prossima.expected_date) ?? "" })
                      : t("{incassate} di {totale} rate incassate · prossima: {nome}.", { incassate, totale: visibili.length, nome: prossima.label })}
            </p>
          </div>
          {comandiBanca}
        </div>
        {incassabile > 0 && (
          <div className="space-y-1">
            <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t("Quanto è incassato")} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
              <span><strong className="text-emerald-700">{formatCurrency(collectedAmount)}</strong> {t("incassati · {pct}%", { pct })}</span>
              <span>{dueAmount > 0 ? <>{t("da incassare")} <strong className="text-orange-800 dark:text-orange-300">{formatCurrency(dueAmount)}</strong></> : t("niente da incassare")}</span>
            </p>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3 max-sm:p-3 max-sm:pt-0 max-sm:text-sm">
        {ordinate.length > 0 ? (
          <ul className="divide-y overflow-hidden rounded-lg border" aria-label={t("Rate del cliente")}>
            {ordinate.map(inst => renderPaymentRow(inst, importoRata(inst)))}
          </ul>
        ) : (
          <p className="text-sm font-semibold text-orange-800 dark:text-orange-300">{t("Pagamenti da confermare: nessuna rata o scadenza generata dal contratto.")}</p>
        )}

        {notePiano}
        {rigaContratto}
      </CardContent>
    </Card>
  );
}
