import { useState, useCallback, memo } from "react";
import { Plus, Trash2, ChevronDown, PackageSearch, Copy, GripVertical, AlertTriangle, Calculator, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectGroup, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useArticoliNative } from "@/hooks/useArticoliNative";
import { createEmptyRiga } from "./useEditorState";
import {
  altrePrestazioniDalleRighe, causaliConValoreBeni, contoDalTotaleConcordato, contoDalValoreBeni, righeConBeniSignificativi,
  type ContoDalTotale,
} from "@/lib/fatturazione/beniSignificativi";
import { numeriIlleggibili, numeroDelCampo } from "@/lib/fatturazione/numeriIlleggibili";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { numeroConSegno, numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { NATURE_IVA } from "@/types/fatturazione";
import type { RigaDocumento, ArticoloNative } from "@/types/fatturazione";
import type { EditorState, Action } from "./useEditorState";

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<Action>;
  disabled?: boolean;
}

/** Calcolo inverso: dato il prezzo lordo (IVA inclusa) e l'aliquota, ritorna il netto */
function calcoloInverso(prezzoLordo: number, aliquotaStr: string): number {
  const aliquota = parseFloat(aliquotaStr) || 0;
  if (aliquota === 0) return prezzoLordo;
  return Math.round((prezzoLordo / (1 + aliquota / 100)) * 10000) / 10000;
}

/** Il lordo di un netto tenuto a quattro decimali: 7,377 al 22% viene da 9, non da 8,9999. */
function lordoDi(netto: number, aliquotaStr: string): number {
  const aliquota = parseFloat(aliquotaStr) || 0;
  if (aliquota === 0) return netto;
  const lordo = netto * (1 + aliquota / 100);
  const tondo = (parti: number) => Math.round(lordo * parti) / parti;
  return [100, 1000].map(tondo).find((x) => calcoloInverso(x, aliquotaStr) === netto) ?? tondo(10000);
}

// «a corpo» (16/11/2026, chiesto da un'azienda mentre emetteva una fattura): in edilizia è la
// forma più comune dopo i pezzi — una prestazione a forfait, non misurata. L'XML della fattura
// elettronica accetta l'unità di misura come testo libero, quindi passa così com'è.
const UNITA_MISURA = ["pz", "a corpo", "h", "gg", "mese", "km", "kg", "l", "m", "m²", "m³", "kWh", "%"];
/** Le aliquote che un'impresa edile usa tutti i giorni: un clic, senza aprire l'elenco. */
const ALIQUOTE_RAPIDE = ["22", "10", "4"];
const IVA_RATES = ["22", "10", "5", "4", "0"];

// IVA options combining aliquote + nature codes for the combined dropdown
// Elenco completo codici IVA come da normativa italiana vigente (DPR 633/72 e successive modifiche)
const IVA_COMBINED_OPTIONS: { value: string; label: string; group: string; aliquota: string; natura?: string }[] = [
  // ═══ Aliquote IVA ordinarie e ridotte ═══
  { value: "22", label: "22% – Aliquota ordinaria", group: "Aliquote IVA", aliquota: "22" },
  { value: "10", label: "10% – Aliquota ridotta", group: "Aliquote IVA", aliquota: "10" },
  { value: "5", label: "5% – Aliquota ridotta (Tab. A, Parte II-bis)", group: "Aliquote IVA", aliquota: "5" },
  { value: "4", label: "4% – Aliquota minima (Tab. A, Parte II)", group: "Aliquote IVA", aliquota: "4" },

  // ═══ N1 – Escluse ex art. 15 DPR 633/72 ═══
  { value: "0_N1", label: "N1 – Escluse ex art. 15 DPR 633/72", group: "Escluse (N1)", aliquota: "0", natura: "N1" },

  // ═══ N2 – Non soggette ad IVA ═══
  { value: "0_N2_1", label: "N2.1 – Non sogg. artt. da 7 a 7-septies DPR 633/72", group: "Non soggette (N2)", aliquota: "0", natura: "N2_1" },
  { value: "0_N2_2", label: "N2.2 – Non soggette – altri casi", group: "Non soggette (N2)", aliquota: "0", natura: "N2_2" },

  // ═══ N3 – Non imponibili ═══
  { value: "0_N3_1", label: "N3.1 – Esportazioni (art. 8 co.1 lett. a/b)", group: "Non imponibili (N3)", aliquota: "0", natura: "N3_1" },
  { value: "0_N3_2", label: "N3.2 – Cessioni intracomunitarie (art. 41 DL 331/93)", group: "Non imponibili (N3)", aliquota: "0", natura: "N3_2" },
  { value: "0_N3_3", label: "N3.3 – Cessioni verso San Marino (art. 71)", group: "Non imponibili (N3)", aliquota: "0", natura: "N3_3" },
  { value: "0_N3_4", label: "N3.4 – Op. assimilate alle esportazioni (art. 8-bis, 9, 72)", group: "Non imponibili (N3)", aliquota: "0", natura: "N3_4" },
  { value: "0_N3_5", label: "N3.5 – Dichiarazioni d'intento (art. 8 co.1 lett. c)", group: "Non imponibili (N3)", aliquota: "0", natura: "N3_5" },
  { value: "0_N3_6", label: "N3.6 – Altre operazioni non imponibili", group: "Non imponibili (N3)", aliquota: "0", natura: "N3_6" },

  // ═══ N4 – Esenti art. 10 DPR 633/72 ═══
  { value: "0_N4", label: "N4 – Esenti art. 10 DPR 633/72", group: "Esenti (N4)", aliquota: "0", natura: "N4" },

  // ═══ N5 – Regime del margine ═══
  { value: "0_N5", label: "N5 – Regime del margine (artt. 36-40 DL 41/95)", group: "Regime del margine (N5)", aliquota: "0", natura: "N5" },

  // ═══ N6 – Inversione contabile (Reverse Charge) ═══
  { value: "0_N6_1", label: "N6.1 – Rottami e materiali di recupero (art. 74 co.7-8)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_1" },
  { value: "0_N6_2", label: "N6.2 – Oro e argento puro (art. 17 co.5)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_2" },
  { value: "0_N6_3", label: "N6.3 – Subappalto edile (art. 17 co.6 lett. a)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_3" },
  { value: "0_N6_4", label: "N6.4 – Cessione fabbricati (art. 17 co.6 lett. a-bis)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_4" },
  { value: "0_N6_5", label: "N6.5 – Telefoni cellulari (art. 17 co.6 lett. b)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_5" },
  { value: "0_N6_6", label: "N6.6 – Prodotti elettronici (art. 17 co.6 lett. c)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_6" },
  { value: "0_N6_7", label: "N6.7 – Edile e settori connessi (art. 17 co.6 lett. a-ter)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_7" },
  { value: "0_N6_8", label: "N6.8 – Settore energetico (art. 17 co.6 lett. d-bis/ter/quater)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_8" },
  { value: "0_N6_9", label: "N6.9 – Inversione contabile altri casi (art. 17)", group: "Inversione contabile (N6)", aliquota: "0", natura: "N6_9" },

  // ═══ N7 – IVA assolta in altro Stato UE ═══
  { value: "0_N7", label: "N7 – IVA assolta in altro Stato membro UE", group: "IVA in altro Stato UE (N7)", aliquota: "0", natura: "N7" },
];

/** Build the "value" key from a riga's aliquota + natura */
function ivaValueFromRiga(riga: RigaDocumento): string {
  const aliq = riga.aliquota_iva ?? "22";
  if (parseFloat(aliq) > 0) return aliq;
  if (riga.natura_iva) return `0_${riga.natura_iva}`;
  return "0";
}

/** Display label for a given IVA value */
function ivaDisplayLabel(riga: RigaDocumento): string {
  const aliq = riga.aliquota_iva ?? "22";
  if (parseFloat(aliq) > 0) return `${aliq}%`;
  if (riga.natura_iva) {
    const code = riga.natura_iva.replace("_", ".");
    return code;
  }
  return "0%";
}

// ─── Sortable Row ────────────────────────────────────────────
// Memoizzato — evita re-render di TUTTE le righe quando UNA cambia.
// Con 10+ righe questo era il principale costo di re-render durante typing.
// Handlers stabili tramite useCallback nel parent (vedi EditorRigheSection).

interface SortableRowProps {
  riga: RigaDocumento;
  index: number;
  disabled?: boolean;
  onUpdate: (index: number, field: keyof RigaDocumento, value: unknown) => void;
  onRemove: (index: number) => void;
  onDuplicate: (index: number) => void;
  prezziLordi?: boolean;
  provenienzaDdt?: string;
  /** Il documento ha la ritenuta d'acconto: la riga può dire se ne fa parte. */
  /** Riga aperta in modifica, o chiusa come una riga di riepilogo (come in Fatture in Cloud). */
  aperta: boolean;
  onToggle: (id: string) => void;
  conRitenuta?: boolean;
  ritenutaSuTutte?: boolean;
  onRitenuta?: (index: number, applica: boolean) => void;
}

function SortableRowImpl({
  riga,
  index,
  disabled,
  onUpdate,
  onRemove,
  onDuplicate,
  prezziLordi,
  provenienzaDdt,
  aperta,
  onToggle,
  conRitenuta,
  ritenutaSuTutte,
  onRitenuta,
}: SortableRowProps) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: riga.id,
    disabled,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const needsNatura = (parseFloat(riga.aliquota_iva) || 0) === 0 && !riga.natura_iva;

  function scegliIva(v: string) {
    const opt = IVA_COMBINED_OPTIONS.find((o) => o.value === v);
    onUpdate(index, "aliquota_iva", opt?.aliquota ?? v);
    onUpdate(index, "natura_iva", opt?.natura);
  }

  // "Articolo non imponibile (anticipazione)" = aliquota 0% + natura N1
  const isAnticipazione = (parseFloat(riga.aliquota_iva) || 0) === 0 && riga.natura_iva === "N1";

  const [nome, ...resto] = (riga.descrizione ?? "").split("\n");
  const dettaglio = resto.join(" ").trim();
  // Chiusa la riga, il campo da correggere non si vede: lo dice lei.
  const daCorreggere = [riga.quantita, riga.prezzo_unitario, riga.sconto_percentuale].some((n) => Number.isNaN(n));

  if (!aperta) {
    return (
      <div ref={setNodeRef} style={style} data-riga={index}>
        <div
          className={`flex items-center gap-2 border-b px-2 py-2 transition-colors hover:bg-accent/40 sm:gap-3 sm:px-3 ${isDragging ? "bg-muted/40" : ""}`}
        >
          <button className="cursor-grab text-muted-foreground/40 hover:text-muted-foreground" {...attributes} {...listeners} aria-label={t("Trascina riga")}>
            <GripVertical className="h-4 w-4" />
          </button>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onToggle(riga.id)} aria-label={t("Modifica la riga {index}", { index: index + 1 })}>
            <span className="w-5 shrink-0 text-[11px] font-medium text-muted-foreground/60">{index + 1}</span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-sm font-semibold ${nome.trim() ? "" : "text-muted-foreground/60"}`}>
                {nome.trim() || t("Articolo senza nome")}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {/* Al telefono l'importo sta sotto il nome: in colonna il nome restava di tre lettere. */}
                {daCorreggere
                  ? <span className="font-semibold text-destructive sm:hidden">{t("Numero non valido")} · </span>
                  : <span className="font-semibold tabular-nums text-foreground sm:hidden">{formatCurrency(riga.imponibile ?? riga.totale_riga)} · </span>}
                {riga.codice_articolo ? `${riga.codice_articolo} · ` : ""}{provenienzaDdt ? `${provenienzaDdt} · ` : ""}{dettaglio || t("Nessuna descrizione")}
              </span>
            </span>
            {daCorreggere
              ? <span className="hidden shrink-0 text-xs text-destructive sm:block">{t("Numero non valido")}</span>
              : <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground sm:block">
                {testoDelNumero(riga.quantita)} {riga.unita_misura} · {riga.prezzo_da_definire ? t("Prezzo da definire") : formatCurrency(riga.prezzo_unitario)}
              </span>}
            <span className="hidden w-14 shrink-0 text-right text-xs text-muted-foreground sm:block">{ivaDisplayLabel(riga)} IVA</span>
            <span className="hidden w-24 shrink-0 text-right text-sm font-semibold tabular-nums sm:block">{riga.prezzo_da_definire || daCorreggere ? "—" : formatCurrency(riga.imponibile ?? riga.totale_riga)}</span>
          </button>
          {!disabled && (
            <div className="flex shrink-0 items-center">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onDuplicate(index)} aria-label={t("Duplica")}><Copy className="h-3.5 w-3.5 text-muted-foreground" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onRemove(index)} aria-label={t("Elimina")}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div ref={setNodeRef} style={style} data-riga={index}>
        {/* Card grande con 2 colonne interne — replica Fatture in Cloud:
            LEFT col: Codice + Nome prodotto + Descrizione + Categoria
            RIGHT col: Qtà + U.M. + Prezzo netto + Sc.% + IVA + Importo totale
            FOOTER: ☐ Articolo non imponibile (anticipazione)
            Actions (espandi/duplica/cestino) in alto a destra orizzontali. */}
        <div
          className={`group border-b transition-colors ${isDragging ? "bg-muted/40" : "bg-muted/20"}`}
        >
          <div className="flex gap-2 px-2 py-3 sm:gap-3 sm:px-3">
            {/* Drag handle a sinistra */}
            <div className="flex shrink-0 flex-col items-center gap-1 pt-2 max-sm:hidden">
              <button
                className="cursor-grab text-muted-foreground/40 hover:text-muted-foreground transition"
                {...attributes}
                {...listeners}
                aria-label={t("Trascina riga")}
              >
                <GripVertical className="h-4 w-4" />
              </button>
              <span className="text-[11px] font-medium text-muted-foreground/60">{index + 1}</span>
            </div>

            {/* Contenuto principale — grid stabile, no flex-wrap */}
            <div className="flex-1 min-w-0 space-y-3">
              {riga.prezzo_da_definire && <p className="mb-2 text-xs text-orange-700 dark:text-orange-300">{t("Prezzo da definire: la bozza si salva. Completa il prezzo prima di emettere la fattura.")}</p>}
              {riga.origine_ddt_id && <p className="mb-2 text-xs text-muted-foreground">{provenienzaDdt || t("Riga importata da DDT")}. {t("Quantità e unità devono corrispondere alla consegna.")}</p>}
              {/* Prima cos'è, poi il conto in una riga (quantità, prezzo, IVA, sconto), poi i dettagli. */}
              <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Codice")}</Label>
                  <Input
                    value={riga.codice_articolo ?? ""}
                    onChange={(e) => onUpdate(index, "codice_articolo", e.target.value)}
                    className="h-8 text-sm"
                    disabled={disabled}
                  />
                </div>
                <div className="min-w-0 space-y-1 max-sm:order-last max-sm:col-span-2">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Nome prodotto")}</Label>
                  <Input
                    value={riga.descrizione.split("\n")[0] ?? ""}
                    onChange={(e) => {
                      const lines = riga.descrizione.split("\n");
                      lines[0] = e.target.value;
                      onUpdate(index, "descrizione", lines.join("\n"));
                    }}
                    className="h-8 text-sm w-full"
                    disabled={disabled}
                  />
                </div>
                {/* Azioni all'altezza dei campi, ferme anche quando sotto un campo compare «Numero non valido». */}
                <div className="mt-[1.375rem] flex h-8 items-center justify-end gap-0.5 self-start">
                  <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" onClick={() => onToggle(riga.id)} aria-label={t("Chiudi riga")} title={t("Chiudi la riga")}>
                    <ChevronDown className="h-4 w-4 rotate-180 text-muted-foreground" />
                  </Button>
                  {!disabled && (
                    <>
                      <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" onClick={() => onDuplicate(index)} aria-label={t("Duplica")}>
                        <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" onClick={() => onRemove(index)} aria-label={t("Elimina")}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 md:grid-cols-[5rem_5.5rem_6.5rem_minmax(12rem,1fr)_4.5rem_6.5rem]">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Quantità")}</Label>
                  {/* Un type="number" svuotava il campo al punto di «1.250» (23/12/2026): arrivava
                      250, salvato da solo dopo due secondi e poi inviato allo SDI. */}
                  <CampoDecimale
                    value={riga.quantita}
                    onCommit={(...letto) => onUpdate(index, "quantita", numeroDelCampo(...letto))}
                    className="h-8 px-2 text-sm text-right tabular-nums"
                    aria-label={t("Quantità")}
                    disabled={disabled}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-normal">U.M.</Label>
                  <Select
                    value={riga.unita_misura || "pz"}
                    onValueChange={(v) => onUpdate(index, "unita_misura", v)}
                    disabled={disabled}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UNITA_MISURA.map((u) => (
                        <SelectItem key={u} value={u} className="text-xs">{t(u)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-normal">{prezziLordi ? t("Lordo") : t("Prezzo")}</Label>
                  <CampoDecimale
                    value={riga.prezzo_da_definire ? null : prezziLordi ? lordoDi(riga.prezzo_unitario, riga.aliquota_iva) : riga.prezzo_unitario}
                    onCommit={(v, nonSiLegge) => {
                      const prezzo = numeroDelCampo(v, nonSiLegge);
                      onUpdate(index, "prezzo_da_definire", v === null && !nonSiLegge);
                      onUpdate(index, "prezzo_unitario", prezziLordi ? calcoloInverso(prezzo, riga.aliquota_iva) : prezzo);
                    }}
                    className="h-8 px-2 text-sm text-right tabular-nums"
                    aria-label={prezziLordi ? t("Lordo") : t("Prezzo")}
                    disabled={disabled}
                  />
                </div>
                {/* Le aliquote di tutti i giorni a un clic; nature ed esenzioni nell'elenco accanto. */}
                <div className="space-y-1 max-md:col-span-3">
                  <Label className="text-[11px] text-muted-foreground font-normal">IVA</Label>
                  <div role="group" aria-label={t("Aliquota IVA della riga")} className="flex gap-1">
                    {ALIQUOTE_RAPIDE.map((a) => (
                      <Button key={a} type="button" size="sm" disabled={disabled}
                        variant={ivaValueFromRiga(riga) === a ? "scelta" : "outline"} aria-pressed={ivaValueFromRiga(riga) === a}
                        title={IVA_COMBINED_OPTIONS.find((o) => o.value === a)?.label}
                        className="h-8 flex-1 px-0 text-xs font-semibold tabular-nums"
                        onClick={() => scegliIva(a)}>
                        {a}%
                      </Button>
                    ))}
                    <Select value={ivaValueFromRiga(riga)} onValueChange={scegliIva} disabled={disabled}>
                      <SelectTrigger aria-label={t("Altre aliquote e nature IVA")}
                        className={`h-8 min-w-0 flex-[1.4] px-2 text-xs ${needsNatura ? "border-destructive text-destructive" : ALIQUOTE_RAPIDE.includes(ivaValueFromRiga(riga)) ? "" : "border-orange-200 bg-orange-50 font-semibold text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"}`}>
                        <span className="flex min-w-0 items-center gap-1 truncate">
                          {needsNatura && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
                          {ALIQUOTE_RAPIDE.includes(ivaValueFromRiga(riga)) ? t("Altro") : ivaDisplayLabel(riga)}
                        </span>
                      </SelectTrigger>
                      <SelectContent className="max-h-96 w-[22rem] max-w-[92vw]">
                        {[
                          "Aliquote IVA",
                          "Escluse (N1)",
                          "Non soggette (N2)",
                          "Non imponibili (N3)",
                          "Esenti (N4)",
                          "Regime del margine (N5)",
                          "Inversione contabile (N6)",
                          "IVA in altro Stato UE (N7)",
                        ].map((group) => {
                          const items = IVA_COMBINED_OPTIONS.filter((o) => o.group === group);
                          if (items.length === 0) return null;
                          return (
                            <SelectGroup key={group}>
                              <SelectLabel className="text-[11px] font-semibold text-muted-foreground">{group}</SelectLabel>
                              {items.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1 max-md:col-span-1">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Sconto %")}</Label>
                  <CampoDecimale
                    value={riga.sconto_percentuale}
                    onCommit={(...letto) => onUpdate(index, "sconto_percentuale", numeroDelCampo(...letto))}
                    className="h-8 px-2 text-sm text-right tabular-nums"
                    aria-label={t("Sconto %")}
                    placeholder="0"
                    disabled={disabled}
                  />
                </div>
                <div className="space-y-1 max-md:col-span-2">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Importo totale")}</Label>
                  <div className="flex h-8 items-center justify-end rounded-md bg-muted/50 px-2 text-sm font-semibold tabular-nums">
                    {daCorreggere ? "—" : formatCurrency(riga.totale_riga)}
                  </div>
                </div>
              </div>
                <div className="space-y-1 min-w-0">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Descrizione")}</Label>
                  <Textarea
                    value={riga.descrizione.split("\n").slice(1).join("\n")}
                    onChange={(e) => {
                      const firstLine = riga.descrizione.split("\n")[0] ?? "";
                      const extra = e.target.value;
                      onUpdate(index, "descrizione", extra ? `${firstLine}\n${extra}` : firstLine);
                    }}
                    className="text-xs resize-y min-h-[4rem] w-full"
                    placeholder={t("Note aggiuntive sulla riga…")}
                    rows={2}
                    disabled={disabled}
                  />
                </div>

              {/* Natura IVA hint */}
              {riga.natura_iva && (parseFloat(riga.aliquota_iva) || 0) === 0 && !isAnticipazione && (
                <span className="text-[11px] text-muted-foreground block">
                  {riga.natura_iva.replace("_", ".")} – {NATURE_IVA[riga.natura_iva as keyof typeof NATURE_IVA] ?? ""}
                </span>
              )}

              {/* FOOTER ROW — grid 2 col: checkbox (auto) | Categoria (1fr) */}
              <div className="flex flex-wrap items-end gap-x-5 gap-y-2 [&>*:last-child]:flex-1 [&>*:last-child]:min-w-[10rem]">
                <label className="flex items-center gap-2 text-xs cursor-pointer select-none pb-2">
                  <input
                    type="checkbox"
                    checked={isAnticipazione}
                    onChange={(e) => {
                      if (e.target.checked) {
                        onUpdate(index, "aliquota_iva", "0");
                        onUpdate(index, "natura_iva", "N1");
                      } else {
                        onUpdate(index, "aliquota_iva", "22");
                        onUpdate(index, "natura_iva", undefined);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded border-input"
                    disabled={disabled}
                  />
                  <span className="text-muted-foreground whitespace-nowrap">{t("Articolo non imponibile (anticipazione)")}</span>
                </label>
                {conRitenuta && (
                  <label className="flex items-center gap-2 text-xs cursor-pointer select-none pb-2">
                    <input
                      type="checkbox"
                      checked={ritenutaSuTutte ? true : riga.ritenuta === true}
                      onChange={(e) => onRitenuta?.(index, e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-input"
                      disabled={disabled}
                    />
                    <span className="text-muted-foreground whitespace-nowrap">{t("Applica ritenuta")}</span>
                  </label>
                )}
                <div className="space-y-1 min-w-0">
                  <Label className="text-[11px] text-muted-foreground font-normal">{t("Categoria")}</Label>
                  <Input
                    value={riga.categoria ?? ""}
                    onChange={(e) => onUpdate(index, "categoria", e.target.value)}
                    className="h-8 text-sm w-full"
                    placeholder="—"
                    disabled={disabled}
                  />
                </div>
              </div>

            </div>

          </div>
        </div>
    </div>
  );
}

/**
 * SortableRow — wrapped in memo per skip render quando le props non cambiano.
 * Custom equality: ignora il riferimento di `riga` se i campi rilevanti sono
 * uguali (l'autosave nel reducer ricrea sempre l'array, ma molti dei suoi
 * elementi restano identici a livello di valori).
 */
const SortableRow = memo(SortableRowImpl, (prev, next) => {
  if (prev.index !== next.index) return false;
  if (prev.disabled !== next.disabled) return false;
  if (prev.aperta !== next.aperta || prev.onToggle !== next.onToggle) return false;
  if (prev.prezziLordi !== next.prezziLordi || prev.provenienzaDdt !== next.provenienzaDdt) return false;
  if (prev.conRitenuta !== next.conRitenuta || prev.ritenutaSuTutte !== next.ritenutaSuTutte) return false;
  if (prev.onRitenuta !== next.onRitenuta) return false;
  if (prev.onUpdate !== next.onUpdate) return false;
  if (prev.onRemove !== next.onRemove) return false;
  if (prev.onDuplicate !== next.onDuplicate) return false;
  // Riga è oggetto: confronta i campi chiave (escludendo proprietà interne)
  const a = prev.riga;
  const b = next.riga;
  return (
    a.id === b.id &&
    a.codice_articolo === b.codice_articolo &&
    a.descrizione === b.descrizione &&
    a.quantita === b.quantita &&
    a.unita_misura === b.unita_misura &&
    a.prezzo_unitario === b.prezzo_unitario &&
    a.prezzo_da_definire === b.prezzo_da_definire &&
    a.sconto_percentuale === b.sconto_percentuale &&
    a.aliquota_iva === b.aliquota_iva &&
    a.natura_iva === b.natura_iva &&
    a.totale_riga === b.totale_riga &&
    a.categoria === b.categoria &&
    a.imponibile === b.imponibile &&
    a.codice_articolo === b.codice_articolo &&
    a.ritenuta === b.ritenuta &&
    a.riferimento_amministrazione === b.riferimento_amministrazione
  );
});
SortableRow.displayName = "SortableRow";

// ─── Main Component ──────────────────────────────────────────

export function EditorRigheSection({ state, dispatch, disabled }: Props) {
  const t = useT();
  const righe = state.righe ?? [];
  const { data: articoli } = useArticoliNative();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [usePrezziLordi, setUsePrezziLordi] = useState(false);
  const [calcoloInversoOpen, setCalcoloInversoOpen] = useState(false);
  const [calcoloLordo, setCalcoloLordo] = useState("");
  const [calcoloAliquota, setCalcoloAliquota] = useState("22");
  const calcoloLordoNum = numeroConSegno(calcoloLordo) ?? Number.NaN;
  const calcoloNetto = Number.isNaN(calcoloLordoNum) ? null : calcoloInverso(calcoloLordoNum, calcoloAliquota);
  // Beni significativi (IVA 10% in manutenzione, DM 29/12/1999): vedi lib/fatturazione/beniSignificativi.ts
  // Si parte dal prezzo concordato (IVA inclusa), come si fa in cantiere: il valore dei beni ne risulta.
  const [bsOpen, setBsOpen] = useState(false);
  const [bsModo, setBsModo] = useState<"totale" | "valore">("totale");
  const [bsBeni, setBsBeni] = useState("");
  const [bsTotale, setBsTotale] = useState("");
  const [bsValoreBeni, setBsValoreBeni] = useState("");
  const [bsAltro, setBsAltro] = useState("");
  const [bsRigaInfo, setBsRigaInfo] = useState(true);
  const bsTotaleNum = numeroScritto(bsTotale) || 0;
  const bsBeniNum = numeroScritto(bsValoreBeni) || 0;
  const bsAltroManuale = numeroScritto(bsAltro) || 0;
  // «8oo» non è «nessun'altra prestazione», e una riga da correggere conterebbe zero: il conto
  // uscirebbe sbagliato, quindi non si fa.
  const bsRigaDaCorreggere = numeriIlleggibili({ righe })[0]?.message;
  const bsFermo = !!bsRigaDaCorreggere || Number.isNaN(numeroScritto(bsAltro));
  // Le altre prestazioni sono righe vere della fattura: il conto le legge da lì.
  // Se non ci sono ancora, si scrivono qui e diventano una riga.
  const bsAltreDalleRighe = altrePrestazioniDalleRighe(righe);
  const bsAltre = { al10: bsAltreDalleRighe.al10 + bsAltroManuale, al22: bsAltreDalleRighe.al22 };
  const bsConto: ContoDalTotale | null =
    bsFermo ? null
      : bsModo === "totale"
      ? (bsTotaleNum > 0 ? contoDalTotaleConcordato(bsTotaleNum, bsAltre) : null)
      : (bsBeniNum > 0 ? contoDalValoreBeni(bsBeniNum, bsAltre) : null);
  const bsCompleto = !!bsBeni.trim() && !!bsConto;
  const bsRighe = (bsConto && bsBeni.trim()
    ? righeConBeniSignificativi({
        beni: bsBeni,
        conto: bsConto,
        righeEsistenti: [
          ...righe,
          ...(bsAltroManuale > 0 ? [{ id: "bs-altro", numero_linea: 0, descrizione: "x", quantita: 1, unita_misura: "pz", prezzo_unitario: bsAltroManuale, aliquota_iva: "10", imponibile: 0, imposta: 0, totale_riga: 0 } as RigaDocumento] : []),
        ],
        primoNumero: righe.length + (bsAltroManuale > 0 ? 2 : 1),
        totaleConcordato: bsModo === "totale" ? bsTotaleNum : undefined,
        conRigaCorrispettivo: bsRigaInfo,
      })
    : null);
  const [catalogSearch, setCatalogSearch] = useState("");
  // Righe aperte in modifica: le nuove e quelle ancora senza nome; le altre stanno chiuse
  // come righe di riepilogo (si riaprono con un clic), come in Fatture in Cloud.
  const [aperte, setAperte] = useState<Set<string>>(() => new Set((state.righe ?? []).filter((r) => !r.descrizione?.trim()).map((r) => r.id)));
  const toggleRiga = useCallback((id: string) => {
    setAperte((prima) => {
      const dopo = new Set(prima);
      if (dopo.has(id)) dopo.delete(id); else dopo.add(id);
      return dopo;
    });
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  function addBlankRow() {
    const riga = createEmptyRiga(righe.length + 1);
    if (state.tipo === "ddt") riga.prezzo_da_definire = true;
    dispatch({ type: "ADD_RIGA", riga });
    setAperte((prima) => new Set(prima).add(riga.id));
  }

  function addDescriptiveRow() {
    const riga = createEmptyRiga(righe.length + 1);
    riga.quantita = 0;
    riga.prezzo_unitario = 0;
    dispatch({ type: "ADD_RIGA", riga });
    setAperte((prima) => new Set(prima).add(riga.id));
  }

  function addBeniSignificativi() {
    if (!bsCompleto || !bsConto || !bsRighe) return;
    let numero = righe.length + 1;
    // Altre prestazioni scritte qui: una riga vera, al 10%.
    if (bsAltroManuale > 0) {
      dispatch({
        type: "ADD_RIGA",
        riga: {
          id: crypto.randomUUID(), numero_linea: numero++, descrizione: "Manodopera e altre prestazioni", quantita: 1,
          unita_misura: "pz", prezzo_unitario: bsAltroManuale, aliquota_iva: "10", imponibile: 0, imposta: 0, totale_riga: 0,
        } as RigaDocumento,
      });
    }
    for (const riga of bsRighe.righe) dispatch({ type: "ADD_RIGA", riga: { ...riga, numero_linea: numero++ } });
    // La fattura deve dire il valore dei beni (art. 1 c. 19 L. 205/2017): oltre alla riga
    // informativa, la frase in Causale, che è il testo libero che arriva nell'XML allo SDI.
    dispatch({ type: "SET_FIELD", field: "causale", value: causaliConValoreBeni(state.causale as string[] | undefined, bsConto.valoreBeni) });
    setBsOpen(false);
    setBsBeni("");
    setBsTotale("");
    setBsValoreBeni("");
    setBsAltro("");
  }

  function addFromCatalog(art: ArticoloNative) {
    const riga: RigaDocumento = {
      id: crypto.randomUUID(),
      numero_linea: righe.length + 1,
      codice_articolo: art.codice ?? undefined,
      descrizione: art.descrizione,
      quantita: 1,
      unita_misura: art.unita_misura,
      prezzo_unitario: art.prezzo_vendita,
      aliquota_iva: art.aliquota_iva,
      natura_iva: art.natura_iva as RigaDocumento["natura_iva"],
      imponibile: 0,
      imposta: 0,
      totale_riga: 0,
    };
    dispatch({ type: "ADD_RIGA", riga });
    setCatalogOpen(false);
    setCatalogSearch("");
  }

  // Handlers stabili — dipendono solo da `dispatch` (stable di useReducer) e
  // righe (per remove/duplicate). Stabilizzati per consentire a SortableRow
  // (memoizzato) di skippare i re-render quando le props non cambiano.
  const updateField = useCallback(
    (index: number, field: keyof RigaDocumento, value: unknown) => {
      dispatch({ type: "UPDATE_RIGA", index, riga: { [field]: value } });
    },
    [dispatch],
  );

  const removeRiga = useCallback(
    (index: number) => dispatch({ type: "REMOVE_RIGA", index }),
    [dispatch],
  );

  const duplicateRiga = useCallback(
    (index: number) => dispatch({ type: "DUPLICATE_RIGA", index }),
    [dispatch],
  );

  // «Applica ritenuta» per riga: finché nessuna è segnata la ritenuta vale per tutte
  // (così la legge l'XML). Togliere una riga segna tutte le altre; rimetterle tutte la azzera.
  const ritenutaSuTutte = !righe.some((r) => r.ritenuta === true);
  const impostaRitenuta = useCallback(
    (index: number, applica: boolean) => {
      const nuove = righe.map((r, i) => ({
        ...r,
        ritenuta: ritenutaSuTutte ? i !== index : i === index ? applica : r.ritenuta === true,
      }));
      const tutte = nuove.every((r) => r.ritenuta);
      dispatch({ type: "REORDER_RIGHE", righe: nuove.map((r) => ({ ...r, ritenuta: tutte ? undefined : r.ritenuta })) });
    },
    [righe, ritenutaSuTutte, dispatch],
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = righe.findIndex((r) => r.id === active.id);
    const newIndex = righe.findIndex((r) => r.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const newRighe = [...righe];
    const [removed] = newRighe.splice(oldIndex, 1);
    newRighe.splice(newIndex, 0, removed);
    dispatch({ type: "REORDER_RIGHE", righe: newRighe });
  }

  const matchingArticoli = (articoli ?? []).filter(
    (a) =>
      !catalogSearch ||
      a.descrizione.toLowerCase().includes(catalogSearch.toLowerCase()) ||
      (a.codice && a.codice.toLowerCase().includes(catalogSearch.toLowerCase()))
  );
  const filteredArticoli = matchingArticoli.slice(0, 10);
  const articoliNascosti = matchingArticoli.length - filteredArticoli.length;

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold text-foreground">{t("Articoli e prestazioni")}</Label>
        {!disabled && (
          <Popover open={catalogOpen} onOpenChange={setCatalogOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 text-xs px-2.5">
                <PackageSearch className="h-3.5 w-3.5 mr-1" />
                {t("Da catalogo")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-2" align="end">
              <Input
                placeholder={t("Cerca articolo...")}
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                className="h-7 text-xs mb-2"
              />
              <div className="max-h-48 overflow-auto space-y-0.5">
                {filteredArticoli.map((art) => (
                  <button
                    key={art.id}
                    className="w-full text-left px-2 py-1.5 hover:bg-accent rounded text-xs"
                    onClick={() => addFromCatalog(art)}
                  >
                    <div className="font-medium truncate">{art.descrizione}</div>
                    <div className="text-[11px] text-muted-foreground">{t("{prezzo_vendita} · IVA {aliquota_iva}%", { prezzo_vendita: formatCurrency(art.prezzo_vendita), aliquota_iva: String(art.aliquota_iva ?? "") })}</div>
                  </button>
                ))}
                {filteredArticoli.length === 0 && (
                  <p className="text-[11px] text-muted-foreground text-center py-3">{t("Nessun articolo trovato")}</p>
                )}
                {articoliNascosti > 0 && (
                  <p className="text-[11px] text-muted-foreground text-center py-1.5 border-t">{t("+{articoliNascosti} altri risultati — affina la ricerca", { articoliNascosti: String(articoliNascosti ?? "") })}</p>
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {righe.length === 0 ? (
        <p className="rounded-md bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          {disabled ? t("Nessuna voce: aggiungi il primo articolo o prestazione.") : t("Nessuna voce: aggiungi il primo articolo o prestazione qui sotto, o prendilo «Da catalogo».")}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border [&>*:last-child>div]:border-b-0">
          {/* Sortable rows */}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={righe.map((r) => r.id)} strategy={verticalListSortingStrategy}>
              {righe.map((riga, i) => (
                <SortableRow
                  key={riga.id}
                  riga={riga}
                  index={i}
                  provenienzaDdt={(() => {
                    const ref = riga.origine_ddt_id ? ((state.riferimenti_ddt || []) as {id_ddt?: string; numero?: string; data?: string}[]).find(d => d.id_ddt === riga.origine_ddt_id) : undefined;
                    return ref?.numero ? `DDT ${ref.numero}${ref.data ? ` · ${formatDateShort(ref.data)}` : ""}` : undefined;
                  })()}
                  disabled={disabled}
                  onUpdate={updateField}
                  onRemove={removeRiga}
                  onDuplicate={duplicateRiga}
                  prezziLordi={usePrezziLordi}
                  aperta={aperte.has(riga.id)}
                  onToggle={toggleRiga}
                  conRitenuta={!!(state.ritenuta_acconto || state.altra_ritenuta)}
                  ritenutaSuTutte={ritenutaSuTutte}
                  onRitenuta={impostaRitenuta}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}

      {/* Footer buttons — stile Fatture in Cloud */}
      {!disabled && (
        <div className="flex gap-2 flex-wrap items-center justify-between">
          <div className="flex gap-2 flex-wrap items-center">
            <Button variant="outline" size="sm" className="h-8 border-primary/50 text-xs font-semibold text-primary" onClick={addBlankRow}>
              <Plus className="h-3 w-3 mr-1" />
              {t("Aggiungi voce")}
            </Button>
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={addDescriptiveRow}>
              {t("+ Riga descrittiva")}
            </Button>
            {/* Scorciatoie come in Fatture in Cloud: sconto sul totale e bollo a carico del cliente
                (le stesse impostazioni di «Opzioni avanzate»). */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={`h-8 text-xs ${Number.isNaN(state.sconto_globale_percentuale) ? "border-destructive text-destructive" : ""}`}>{t("+ Sconto sul totale{valore}", { valore: state.sconto_globale_percentuale ? ` (${testoDelNumero(state.sconto_globale_percentuale)}%)` : "" })}</Button>
              </PopoverTrigger>
              <PopoverContent className="w-56 p-3 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto" align="start" collisionPadding={8}>
                <label className="text-[11px] text-muted-foreground">{t("Sconto % sul totale")}</label>
                <CampoDecimale
                  value={state.sconto_globale_percentuale}
                  onCommit={(v, nonSiLegge) => dispatch({
                    type: "SET_FIELD", field: "sconto_globale_percentuale",
                    value: v === null && !nonSiLegge ? undefined : Math.min(100, Math.max(0, numeroDelCampo(v, nonSiLegge))),
                  })}
                  className="h-7 text-xs mt-0.5"
                  aria-label={t("Sconto % sul totale")}
                  placeholder="0"
                />
              </PopoverContent>
            </Popover>
            <Button
              variant={state.bollo_virtuale ? "scelta" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                dispatch({ type: "SET_FIELD", field: "_bolloToltoAMano", value: !!state.bollo_virtuale });
                dispatch({ type: "SET_FIELD", field: "bollo_virtuale", value: !state.bollo_virtuale });
              }}
            >
              {["integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue"].includes(state.tipo)
                ? <>{state.bollo_virtuale ? "✓ " : "+ "}{t("Bollo virtuale")}</>
                : state.bollo_virtuale ? t("✓ Bollo a carico del cliente") : t("+ Bollo a carico del cliente")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            {/* UX-04: Checkbox prezzi lordi */}
            <label className="mr-2 flex h-8 items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={usePrezziLordi}
                onChange={(e) => setUsePrezziLordi(e.target.checked)}
                className="h-3.5 w-3.5 rounded"
              />
              <span className="text-xs text-muted-foreground">{t("Prezzi lordi (IVA inclusa)")}</span>
            </label>
            {/* Beni significativi: IVA 10% fino al valore del resto, 22% sull'eccedenza */}
            <Popover open={bsOpen} onOpenChange={setBsOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs text-muted-foreground">
                  <Scale className="h-3 w-3" />
                  {t("Beni significativi (IVA 10%)")}
                </Button>
              </PopoverTrigger>
              {/* Col conto la finestrella è più alta di uno schermo da portatile: resta nello spazio libero e scorre. */}
              <PopoverContent className="w-96 p-3 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto" align="end" collisionPadding={8}>
                <p className="text-xs font-medium">{t("Manutenzione con beni significativi")}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5 mb-2">
                  {t("Infissi, caldaie, condizionatori, sanitari…: al 10% solo fino al valore del resto dell'intervento, l'eccedenza al 22% (DM 29/12/1999). Inserisci prima le altre voci (manodopera, materiali…): il conto le legge dalle righe.")}
                </p>
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-0.5 text-[11px]">
                    <button type="button" className={`rounded px-2 py-1 ${bsModo === "totale" ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`} onClick={() => setBsModo("totale")}>{t("Ho il prezzo concordato")}</button>
                    <button type="button" className={`rounded px-2 py-1 ${bsModo === "valore" ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`} onClick={() => setBsModo("valore")}>{t("Ho il valore dei beni")}</button>
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">{t("Beni significativi forniti")}</label>
                    <Input value={bsBeni} onChange={(e) => setBsBeni(e.target.value)} placeholder={t("es. Caldaia a condensazione 25 kW")} className="h-7 text-xs mt-0.5" />
                  </div>
                  {bsModo === "totale" ? (
                    <div>
                      <label className="text-[11px] text-muted-foreground">{t("Totale concordato, IVA inclusa (€)")}</label>
                      <CampoNumeroIT testo={bsTotale} onTesto={setBsTotale} placeholder="27.500,00" className="h-7 text-xs mt-0.5" />
                    </div>
                  ) : (
                    <div>
                      <label className="text-[11px] text-muted-foreground">{t("Valore dei beni (€)")}</label>
                      <CampoNumeroIT testo={bsValoreBeni} onTesto={setBsValoreBeni} placeholder="2.000,00" className="h-7 text-xs mt-0.5" />
                    </div>
                  )}
                  <div>
                    <label className="text-[11px] text-muted-foreground">{t("Altre prestazioni al 10%: {al10} dalle righe già inserite", { al10: formatCurrency(bsAltreDalleRighe.al10) })}</label>
                    <CampoNumeroIT testo={bsAltro} onTesto={setBsAltro} placeholder="800,00" className="h-7 text-xs mt-0.5" />
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{t("Solo se non le hai ancora inserite: le aggiungo come riga «Manodopera e altre prestazioni».")}</p>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input type="checkbox" checked={bsRigaInfo} onChange={(e) => setBsRigaInfo(e.target.checked)} />
                    {t("Riga informativa «corrispettivo imponibile pattuito»")}
                  </label>
                  {bsConto && (
                    <div className="bg-muted/50 rounded p-2 text-[11px] tabular-nums space-y-0.5">
                      <div className="flex justify-between"><span>{t("Valore dei beni significativi")}</span><span>{formatCurrency(bsConto.valoreBeni)}</span></div>
                      <div className="flex justify-between"><span>{t("Beni al 10% (fino al valore del resto)")}</span><span>{formatCurrency(bsRighe?.righe.find((x) => x.aliquota_iva === "10" && x.prezzo_unitario > 0)?.prezzo_unitario ?? bsConto.quota10)}</span></div>
                      <div className="flex justify-between"><span>{t("Beni al 22% (eccedenza)")}</span><span>{formatCurrency(bsRighe?.righe.find((x) => x.aliquota_iva === "22")?.prezzo_unitario ?? bsConto.quota22)}</span></div>
                      {bsRighe && <div className="flex justify-between border-t pt-0.5 font-medium"><span>{t("Totale della fattura")}</span><span>{formatCurrency(bsRighe.totale)}</span></div>}
                      {bsModo === "totale" && bsRighe && Math.abs(bsRighe.totale - bsTotaleNum) > 0.001 && (
                        <p className="text-orange-700 dark:text-orange-300">{t("Il totale non torna esatto al prezzo concordato: controlla le altre righe.")}</p>
                      )}
                    </div>
                  )}
                  {bsRigaDaCorreggere && <p className="text-[11px] text-destructive">{bsRigaDaCorreggere}</p>}
                  {bsModo === "totale" && bsTotaleNum > 0 && !bsConto && !bsFermo && (
                    <p className="text-[11px] text-orange-700 dark:text-orange-300">{t("Il totale non basta nemmeno per le altre prestazioni: controlla gli importi.")}</p>
                  )}
                  <Button size="sm" className="w-full h-7 text-xs" disabled={!bsCompleto} onClick={addBeniSignificativi}>
                    {t("Aggiungi le righe")}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            {/* UX-03: Calcolo inverso */}
            <Popover open={calcoloInversoOpen} onOpenChange={setCalcoloInversoOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs text-muted-foreground">
                  <Calculator className="h-3 w-3" />
                  {t("Calcolo inverso")}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-3 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto" align="end" collisionPadding={8}>
                <p className="text-xs font-medium mb-2">{t("Da prezzo lordo a netto")}</p>
                <div className="space-y-2">
                  <div>
                    <label className="text-[11px] text-muted-foreground">{t("Prezzo IVA inclusa (€)")}</label>
                    <CampoNumeroIT
                      placeholder={t("es. 122,00")}
                      testo={calcoloLordo}
                      onTesto={setCalcoloLordo}
                      leggi={numeroConSegno}
                      className="h-7 text-xs mt-0.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">{t("Aliquota IVA (%)")}</label>
                    <Select value={calcoloAliquota} onValueChange={setCalcoloAliquota}>
                      <SelectTrigger className="h-7 text-xs mt-0.5">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {IVA_RATES.map((r) => <SelectItem key={r} value={r}>{r}%</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {calcoloNetto !== null && (
                    <div className="bg-muted/50 rounded p-2 text-center">
                      <p className="text-[11px] text-muted-foreground">{t("Prezzo netto")}</p>
                      <p className="text-base font-bold tabular-nums">{calcoloNetto.toLocaleString(intlCampo(), { minimumFractionDigits: 4, maximumFractionDigits: 4, useGrouping: true })} €</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        IVA {calcoloAliquota}% = {formatCurrency(calcoloLordoNum - calcoloNetto)}
                      </p>
                    </div>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      )}
    </div>
  );
}
