import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { UniformSelect } from "@/components/ui/uniform-select";
import { ListiniModuliDaPortare } from "@/components/listino/ListiniModuliDaPortare";
import { createContext, useContext, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useListinoAuthorization } from "@/hooks/useListinoAuthorization";
import { useIsMobile } from "@/hooks/use-mobile";
import { useVertical, type Vertical } from "@/hooks/useVertical";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/formatters";
import { invalidateAllTariffe } from "@/lib/tariffeQueryKeys";
import { areePerTariffe, tariffaNellArea, type FiltroAreaTariffe } from "@/lib/tariffe/areeTariffe";
import { AREE_STANDARD, areaDiVerticale, nomeArea } from "@/lib/listino/areeStandard";
import { lavorazioneStandardDaCompletare } from "@/lib/listino/statoCatalogoStandard";
import {
  Plus, Pencil, Trash2, Zap, Search, Copy, MoreVertical, Calculator,
  Percent, Package, Activity, Archive, RotateCcw, Info,
  Building2, Layers3, Wallet, CheckCircle2, Paintbrush, AlertTriangle,
  FileSpreadsheet, ChevronDown, Download, FilterX, X, Link2,
  Library,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CampoCapitolo } from "@/components/listino/CampoCapitolo";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { useTableSort } from "@/hooks/useTableSort";
import { TariffaProdottiCollegati } from "@/components/listino/TariffaProdottiCollegati";
import { TariffaVariantiEditor } from "@/components/settings/TariffaVariantiEditor";
import { useUserPermissions } from "@/hooks/useUserPermissions";
// MP-IMP-001 Fase 4 — sezioni estratte in cartella dedicata
import type {
  TipoTariffa, UnitaFatturazione, Tariffa, TipoDef, PresetId, TariffaSeed,
} from "./SettingsTariffe/types";
import {
  STANDARD_TARIFFE, PRESET_CATALOGHI, getDefaultPresetForVerticalTariffe,
} from "./SettingsTariffe/presets";
import { ImportPrezziarioDialog } from "./SettingsTariffe/ImportPrezziarioDialog";
import { ImportaPrezzarioRegionaleDialog } from "./SettingsTariffe/ImportaPrezzarioRegionaleDialog";
import { buildTariffeExportCsv } from "@/lib/tariffe/prezziarioImport";
import { countTariffaUsage, totalTariffaUsage, countTariffaUsageBulk } from "@/lib/tariffe/tariffaUsage";
import { BulkPriceAdjustDialog } from "@/components/settings/BulkPriceAdjustDialog";
import { PrezzoDalCostoDialog, type ModoPrezzoDalCosto } from "@/components/settings/PrezzoDalCostoDialog";
import { TariffaUsageDialog } from "@/components/settings/TariffaUsageDialog";
import { AnalisiPrezzoDialog } from "@/components/listino/AnalisiPrezzoDialog";
import { costoTariffa, unitaTariffa } from "@/lib/listino/costoTariffa";
import { incidenzaFrazione } from "@/lib/listino/analisiPrezzo";
import ListinoManutenzione from "@/pages/azienda/settings/ListinoManutenzione";
import { CostoLavorazioneEditor, type DipendenteCostoLavorazione } from "@/components/settings/CostoLavorazioneEditor";
import { calcolaCostoLavorazione, campiConCostoLavorazione, costoLavorazioneModificato, GRUPPI_LAVORAZIONE, gruppoLavorazione, leggiCostoLavorazione, MODALITA_COSTO_LABEL, numeroCosto, oggettoCampi, type GruppoLavorazione } from "@/lib/tariffe/costoLavorazione";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { testoErrore } from "@/lib/impostazioni/testoErrore";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { parametroDaScheda, schedaDaParametro } from "./SettingsTariffe/schede";
import { NotaMargine } from "./SettingsTariffe/NotaMargine";
import { campiConCapitoloListino, capitoloDellaTariffa, LISTINI_MODULO, listinoModuloDellaTariffa, moduloDiArea } from "@/lib/tariffe/listinoModulo";
import { costoTariffaConosciuto, formatPrezzoUnitario, prezzoMinimoPerMargine, semaforoMargineTariffa as margineSemaforo } from "@/lib/tariffe/economiaTariffa";
import { dipendentePerCostoLavorazione } from "@/lib/tariffe/costoDipendente";
import { leggiParametriCosto } from "@/hooks/useParametriCostoPersonale";
import { useRegolePrezzo } from "@/hooks/useRegolePrezzo";
import { arrotondaPercento, costoPieno, formatRicarico, margineDaRicarico, prezzoDaRiallineare, prezzoDaRicarico, RICARICO_MASSIMO, ricaricoDaMargine, ricaricoDaPrezzo } from "@/lib/tariffe/prezzoDalCosto";
import { useCostoUfficiale } from "@/lib/prezzario/manodopera";
import type { CostoUfficiale } from "@/lib/prezzario/manodoperaPerProvincia";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";


// ─── Constants ────────────────────────────────────────────────────────────────
/**
 * Gruppi semantici per i tab. Riduciamo da 15 tab "piatti" a 6 gruppi
 * concettuali: lavorazione (posa + manodopera sul campo), logistica (trasporto,
 * tiro, smaltimento), servizi tecnici (sopralluogo, progettazione, pratica),
 * noli/ponteggi, finiture (lattoneria, sigillatura, contorno, falso_telaio),
 * altro. Il gruppo "finiture" include tutti gli accessori perimetrali del
 * serramento — evitiamo l'etichetta "Serramento" perché ambigua rispetto al
 * vertical aziendale.
 */

// Fallback STABILE per gruppi vuoti: senza, `byGroup[g] ?? []` creava un nuovo
// array ad ogni render → l'effect di reset selezione (dep su tariffeForActiveGroup)
// ri-scattava all'infinito → "Maximum update depth exceeded" (#185) quando un
// filtro svuotava il tab attivo. Vedi system_health_metrics /impostazioni/tariffe.
const EMPTY_TARIFFE: Tariffa[] = [];
const EMPTY_SELECTED_IDS = new Set<string>();

const TIPO_DEFS: TipoDef[] = [
  { value: "posa", label: "Posa", group: "lavorazione", hint: "Installazione prodotti (finestre, porte, pavimenti)" },
  { value: "manodopera", label: "Manodopera", group: "lavorazione", hint: "Lavorazione generica a ore o a corpo" },
  { value: "trasporto", label: "Trasporto", group: "logistica", hint: "Consegna in cantiere, fisso o al km" },
  { value: "tiro_piano", label: "Tiro piano", group: "logistica", hint: "Movimentazione ai piani superiori" },
  { value: "smaltimento", label: "Smaltimento", group: "logistica", hint: "Rimozione materiale dismesso" },
  { value: "sopralluogo", label: "Sopralluogo", group: "servizi", hint: "Rilievo e misurazioni in cantiere" },
  { value: "progettazione", label: "Progettazione", group: "servizi", hint: "Disegni, capitolati, pratiche tecniche" },
  { value: "pratica", label: "Pratica", group: "servizi", hint: "Pratiche edilizie e bonus fiscali" },
  { value: "nolo", label: "Nolo", group: "nolo", hint: "Noleggio attrezzature (trabattello, ponteggio)" },
  { value: "ponteggio", label: "Ponteggio", group: "nolo", hint: "Ponteggio completo + montaggio" },
  { value: "lattoneria", label: "Lattoneria", group: "finiture", hint: "Scossaline, gocciolatoi, canali" },
  { value: "sigillatura", label: "Sigillatura", group: "finiture", hint: "Silicone perimetrale, schiuma" },
  { value: "contorno", label: "Contorno", group: "finiture", hint: "Rivestimento/finitura perimetrale" },
  { value: "falso_telaio", label: "Falso telaio", group: "finiture", hint: "Predisposizione controtelaio" },
  { value: "altro", label: "Altro", group: "altro", hint: "Servizi non classificati altrove" },
];

const GROUP_DEFS: { value: TipoDef["group"] | "all"; label: string; icon: typeof Package }[] = [
  { value: "all", label: "Tutte", icon: Layers3 },
  { value: "lavorazione", label: "Lavorazione", icon: Activity },
  { value: "logistica", label: "Logistica", icon: Package },
  { value: "servizi", label: "Servizi", icon: Building2 },
  { value: "nolo", label: "Nolo", icon: Wallet },
  { value: "finiture", label: "Finiture", icon: Paintbrush },
  { value: "altro", label: "Altro", icon: Info },
];

/** Unità di fatturazione canoniche FASE 6 — la UM è FISSA alla creazione. */
const UM_FATTURAZIONE: { value: UnitaFatturazione; label: string; hint: string }[] = [
  { value: "pz", label: "pz", hint: "Al pezzo" },
  { value: "mq", label: "mq", hint: "Al metro quadro (L×H)" },
  { value: "ml", label: "ml", hint: "Al metro lineare" },
  { value: "mc", label: "mc", hint: "Al metro cubo" },
  { value: "kg", label: "kg", hint: "Al chilo" },
  { value: "gg", label: "gg", hint: "A giornata lavorativa" },
  { value: "mese", label: "mese", hint: "Canone mensile × numero di mesi" },
  { value: "h", label: "h", hint: "All'ora" },
  { value: "a_corpo", label: "a corpo", hint: "Importo fisso totale" },
  { value: "km", label: "km", hint: "Al chilometro" },
  { value: "piano", label: "piano", hint: "Per piano di installazione" },
];

/** Suggerimento iniziale di UM per tipo (l'utente può cambiare). */
const UM_DEFAULT_BY_TIPO: Record<string, UnitaFatturazione> = {
  posa: "pz",
  manodopera: "h",
  trasporto: "a_corpo",
  tiro_piano: "piano",
  smaltimento: "pz",
  nolo: "gg",
  sopralluogo: "a_corpo",
  progettazione: "a_corpo",
  ponteggio: "a_corpo",
  lattoneria: "ml",
  sigillatura: "ml",
  contorno: "ml",
  falso_telaio: "pz",
  pratica: "a_corpo",
  altro: "pz",
};

/**
 * Mappa unita_fatturazione → colonna legacy `unita` (CHECK: pz/mq/ml/mc/h/piano/km/fisso).
 * La conversione perde informazione (gg→h, kg→pz): chi legge l'unità deve
 * usare unita_fatturazione e ripiegare su `unita` solo se manca, altrimenti
 * un prezzo a giornata sembra a ore (vedi unitaTariffa, 05/10/2026).
 */
function legacyUnitaFrom(u: UnitaFatturazione): string {
  switch (u) {
    case "pz": case "mq": case "ml": case "mc": case "h": case "km": case "piano":
      return u;
    case "a_corpo": return "fisso";
    case "gg": return "h";
    case "kg": return "pz";
    case "mese": return "fisso";
  }
}

function tipoLabel(tipo: string): string {
  return TIPO_DEFS.find((t) => t.value === tipo)?.label ?? tipo;
}
function tipoHint(tipo: string): string {
  return TIPO_DEFS.find((t) => t.value === tipo)?.hint ?? "";
}



/**
 * Catalogo tariffe standard pre-compilato. Ogni riga ha uno o più tag `presets`
 * che permettono all'admin di importare in blocco solo le tariffe coerenti con
 * il proprio mestiere. I prezzi sono riferimenti di mercato IT 2025 al netto
 * IVA — ogni azienda dovrà calibrarli.
 */

/**
 * Definizione dei cataloghi pronti (`PRESET_CATALOGHI`). Ogni catalogo raggruppa
 * tariffe coerenti con un mestiere/profilo aziendale tipico. L'admin può
 * importare uno o più cataloghi (con un click) oppure scegliere le singole voci.
 */

function tipoBadgeClass(tipo: string) {
  const map: Record<string, string> = {
    posa: "bg-green-100 text-green-700",
    manodopera: "bg-emerald-100 text-emerald-700",
    trasporto: "bg-blue-100 text-blue-700",
    tiro_piano: "bg-tinta-purple-100 text-tinta-purple-700",
    smaltimento: "bg-orange-100 text-orange-700",
    nolo: "bg-yellow-100 text-yellow-700",
    sopralluogo: "bg-cyan-100 text-cyan-700",
    progettazione: "bg-tinta-indigo-100 text-tinta-indigo-700",
    ponteggio: "bg-orange-100 text-orange-700",
    lattoneria: "bg-slate-100 text-slate-700",
    sigillatura: "bg-rose-100 text-rose-700",
    contorno: "bg-lime-100 text-lime-700",
    falso_telaio: "bg-teal-100 text-teal-700",
    pratica: "bg-pink-100 text-pink-700",
    altro: "bg-gray-100 text-gray-700",
  };
  return map[tipo] ?? map.altro;
}

/** Margine sul prezzo di vendita. */
/**
 * Margine % sul prezzo, sul COSTO PIENO: costo diretto più le spese generali di
 * «Prezzo e margini». Prima il listino le ignorava e il margine mostrato era
 * più alto di quello che resta davvero (con l'8% di spese generali, un 16,7%
 * diventa circa il 10%).
 */
function calcMargine(pv: number, pa: number, speseGenerali = 0) {
  if (!pv) return 0;
  return ((pv - (costoPieno(pa, speseGenerali) ?? pa)) / pv) * 100;
}

/** Le spese generali dell'azienda, per ogni calcolo di margine della pagina. */
const SpeseGeneraliContext = createContext(0);
const useSpeseGenerali = () => useContext(SpeseGeneraliContext);

/** «dal costo +30%» sotto il prezzo, o il ricarico di fatto di un prezzo libero. */
function RicaricoVoce({ t, pv, pc, sg, inRiga = false }: { t: Tariffa; pv: number; pc: number | null; sg: number; inRiga?: boolean }) {
  const tr = useT();
  const forma = inRiga ? "block truncate text-xs" : "block text-[10px]";
  if (t.prezzo_modo === "dal_costo" && t.ricarico_pct != null) {
    const daAggiornare = prezzoDaRiallineare(t, pc, sg);
    return (
      <span className={`${forma} ${daAggiornare ? "font-semibold text-orange-700" : "text-blue-700"}`} title={daAggiornare ? tr("Il costo è cambiato: il prezzo non segue più il ricarico. Usa «Ricalcola dai costi».") : tr("Prezzo calcolato dal costo")}>
        {tr("dal costo")} {formatRicarico(Number(t.ricarico_pct))}{daAggiornare ? ` ${tr("· da aggiornare")}` : ""}
      </span>
    );
  }
  const r = pc != null && pc > 0 && pv > 0 ? ricaricoDaPrezzo(pv, costoPieno(pc, sg)) : null;
  return r != null ? <span className={`${forma} text-muted-foreground`}>{inRiga ? formatRicarico(r) : tr("ricarico {r}", { r: formatRicarico(r) })}</span> : null;
}

/**
 * Sezione varianti costo: wrapper che si monta solo se l'utente ha
 * can_view_costs. Gating doppio (role check + permission) per evitare
 * anche solo un flash della UI in caso di ruolo non-admin.
 */
function TariffaVariantiSection({
  tariffaId, costoDefault, tariffaSquadraId,
}: { tariffaId: string; costoDefault: number | null; tariffaSquadraId?: string | null }) {
  const { data: perms } = useUserPermissions();
  if (!perms.can_view_costs) return null;
  return (
    <TariffaVariantiEditor
      tariffaId={tariffaId}
      costoDefault={costoDefault}
      tariffaSquadraId={tariffaSquadraId}
    />
  );
}

// ─── Riga dei numeri ──────────────────────────────────────────────────────────
/**
 * Una riga sola: quante voci ci sono, il margine medio, quante stanno sotto soglia e, se ce n'è, le basi standard da
 * completare con il pulsante per arrivarci. Prima erano due blocchi uno sopra l'altro (la striscia dei numeri e un avviso
 * blu a parte): la prima voce dell'elenco partiva più in basso per niente.
 */
function RigaNumeri({
  tariffe, isAdmin, soglia, onShowSottoSoglia, onCompletaBasi, onDaCompletare, onRicalcola,
}: {
  tariffe: Tariffa[]; isAdmin: boolean; soglia: number;
  onShowSottoSoglia?: () => void; onCompletaBasi?: () => void;
  onDaCompletare?: (filtro: "senza-costo" | "senza-prezzo") => void;
  /** apre «Ricalcola dai costi» sulle voci dal costo il cui costo è cambiato */
  onRicalcola?: () => void;
}) {
  const tr = useT();
  const idSpiegazioneBasi = useId();
  const sg = useSpeseGenerali();
  const kpi = useMemo(() => {
    const totali = tariffe.length;
    const attive = tariffe.filter((t) => t.attivo !== false).length;
    const basi = tariffe.filter(lavorazioneStandardDaCompletare).length;
    const archiviate = totali - attive - basi;
    // Media semplice dei margini delle voci che hanno sia prezzo sia costo.
    let sumMarg = 0;
    let countMarg = 0;
    let sottoSoglia = 0; // #49 — voci con margine calcolabile sotto la soglia di Approvazioni
    let senzaCosto = 0; let senzaPrezzo = 0; let daAggiornare = 0;
    for (const t of tariffe) {
      if (t.attivo === false) continue;
      if (prezzoDaRiallineare(t, costoTariffaConosciuto(t), sg)) daAggiornare++;
      const pv = t.prezzo_vendita ?? 0;
      const costoNoto = costoTariffaConosciuto(t);
      const pc = costoNoto ?? 0;
      if (costoNoto == null) senzaCosto++;
      if (pv <= 0) senzaPrezzo++;
      if (pv > 0 && costoNoto != null) {
        const m = calcMargine(pv, pc, sg);
        sumMarg += m;
        countMarg += 1;
        if (m < soglia) sottoSoglia += 1;
      }
    }
    const margineMedio = countMarg > 0 ? sumMarg / countMarg : 0;
    return { totali, attive, archiviate, basi, margineMedio, countMarg, sottoSoglia, senzaCosto, senzaPrezzo, daAggiornare };
  }, [tariffe, soglia, sg]);

  const spiegazioneBasi = tr("Apri una voce, controlla cosa comprende e imposta i tuoi prezzi. Le basi non sono attive nei preventivi.");

  // Striscia unica al posto di 4 card da 130px: stessi numeri, un decimo dello
  // spazio. Il "tipo più usato" (vanity) è uscito; il conteggio per tipo vive
  // già nei tab gruppo. I bottoni (sotto soglia, completa le basi) sono i soli KPI azionabili.
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-card px-3 py-1.5 text-sm">
      <div className="flex items-baseline gap-1.5">
        <span className="text-base font-bold leading-none tabular-nums">{kpi.totali}</span>
        <span className="text-muted-foreground">{tr("voci")}</span>
        <span className="text-xs text-muted-foreground">
          · {kpi.attive} {tr("attive")}{kpi.archiviate > 0 ? tr(" · {archiviate} archiviate", { archiviate: String(kpi.archiviate ?? "") }) : ""}
        </span>
      </div>
      {isAdmin && (
        <>
          <div className="hidden h-4 w-px bg-border sm:block" aria-hidden />
          <div className="flex items-baseline gap-1.5">
            <span className="text-muted-foreground">{tr("Margine medio")}</span>
            <span className={`text-base font-bold leading-none tabular-nums ${kpi.countMarg > 0 ? margineSemaforo(kpi.margineMedio, soglia).text : "text-muted-foreground"}`}>
              {kpi.countMarg > 0 ? `${kpi.margineMedio.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—"}
            </span>
            {kpi.countMarg > 0 && (
              <span className="text-xs text-muted-foreground">{tr("su {countMarg} attive con costi", { countMarg: String(kpi.countMarg ?? "") })}</span>
            )}
          </div>
        </>
      )}
      {isAdmin && kpi.sottoSoglia > 0 && (
        <button
          type="button"
          onClick={onShowSottoSoglia}
          title={tr("Filtra le voci con margine sotto la soglia minima del {soglia}%", { soglia: String(soglia ?? "") })}
          className="inline-flex items-center gap-1 rounded-full segno-avviso bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-700 transition-colors hover:bg-orange-200 dark:bg-orange-950/40 dark:text-orange-400 dark:hover:bg-orange-950/70"
        >
          <AlertTriangle className="h-3 w-3" aria-hidden />
          {kpi.sottoSoglia} {tr("sotto soglia (")}{soglia}%)
        </button>
      )}
      {isAdmin && kpi.daAggiornare > 0 && (
        <button
          type="button"
          onClick={onRicalcola}
          title={tr("Voci «dal costo» il cui costo è cambiato: il prezzo non segue più il ricarico")}
          className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-200"
        >
          {kpi.daAggiornare} {kpi.daAggiornare === 1 ? tr("prezzo da ricalcolare") : tr("prezzi da ricalcolare")} {tr("dal costo")}
        </button>
      )}
      {isAdmin && kpi.senzaCosto > 0 && <button type="button" onClick={() => onDaCompletare?.("senza-costo")} className="rounded-full border segno-avviso border-orange-200 bg-orange-50 px-2 py-0.5 text-xs text-orange-800 hover:bg-orange-100 dark:bg-orange-950 dark:text-orange-200">{tr("{n} senza costo", { n: String(kpi.senzaCosto ?? "") })}</button>}
      {kpi.senzaPrezzo > 0 && <button type="button" onClick={() => onDaCompletare?.("senza-prezzo")} className="rounded-full border segno-avviso border-orange-200 bg-orange-50 px-2 py-0.5 text-xs text-orange-800 hover:bg-orange-100 dark:bg-orange-950 dark:text-orange-200">{tr("{n} senza prezzo", { n: String(kpi.senzaPrezzo ?? "") })}</button>}
      {/* Le basi da completare: un bottone come gli altri (prima una frase con un pulsante dentro, che andava a capo). */}
      {kpi.basi > 0 && (
        <>
          <span id={idSpiegazioneBasi} className="sr-only">{spiegazioneBasi}</span>
          <button
            type="button"
            onClick={onCompletaBasi}
            title={spiegazioneBasi}
            aria-describedby={idSpiegazioneBasi}
            className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200"
          >
            {kpi.basi === 1 ? tr("Completa 1 lavorazione standard") : tr("Completa {n} lavorazioni standard", { n: kpi.basi })}
          </button>
        </>
      )}
    </div>
  );
}

// ─── Tariffa Dialog ───────────────────────────────────────────────────────────
/** Da telefono i campi sono alti 44 px (bersaglio da dito); dal tablet in su restano compatti. */
const CAMPO_DA_DITO = "max-md:h-11";

/**
 * La finestra di una voce. L'ordine è quello in cui si ragiona: prima le due scelte che decidono (il tipo di lavoro e
 * l'unità), poi il nome, il COSTO e il prezzo che ne nasce (ricarico ⇄ margine), oppure un prezzo libero. Tutto il resto (codice,
 * descrizione, listino di, area, gruppo, stato, incidenza della manodopera, fonte) sta in «Altri dati», chiuso.
 * Tipo e unità partono come sempre da «Posa» e «pz».
 */
export function TariffaDialog({
  open, onClose, editing, companyId, isAdmin, currentVertical, onSaved, squadre = [], dipendenti = [], erroreDipendenti = false, costoUfficiale, mancaProvincia = false, gruppoIniziale = "posa", sogliaMinima = 15,
  speseGenerali = 0, ricaricoObiettivo = 33.33, regolePronte = true,
}: {
  open: boolean; onClose: () => void; editing: Tariffa | null;
  companyId: string; isAdmin: boolean;
  currentVertical: string | null;
  onSaved: () => void;
  /** Squadre/subappaltatori per "di chi e' questo listino". */
  squadre?: Array<{ id: string; name: string | null }>;
  dipendenti?: DipendenteCostoLavorazione[];
  erroreDipendenti?: boolean;
  costoUfficiale?: CostoUfficiale | null;
  mancaProvincia?: boolean;
  gruppoIniziale?: GruppoLavorazione;
  sogliaMinima?: number;
  /** spese generali % di «Prezzo e margini»: costo pieno = costo × (1 + sg) */
  speseGenerali?: number;
  /** ricarico di partenza per una voce nuova «dal costo»: quello del margine obiettivo */
  ricaricoObiettivo?: number;
  /** false finché «Prezzo e margini» non è letto: un prezzo dal costo verrebbe senza spese generali */
  regolePronte?: boolean;
}) {
  const tr = useT();
  // Un id per campo, perché l'etichetta lo nomini per chi usa il lettore di schermo.
  const idBase = useId();
  const idDi = (campo: string) => `${idBase}-${campo}`;
  // L'unità di fatturazione resta fissa solo per una voce già usata: se non è collegata a niente si corregge.
  // Senza conteggio (in caricamento o non leggibile) l'unità resta bloccata: è il caso prudente.
  const [uso, setUso] = useState<{ id: string; totale: number } | null>(null);
  const usoVoce = uso && uso.id === editing?.id ? uso.totale : null;
  useEffect(() => {
    if (!open || !editing?.id) return;
    let vivo = true;
    const id = editing.id;
    countTariffaUsage(editing.id)
      .then((righe) => { if (vivo) setUso({ id, totale: totalTariffaUsage(righe) }); })
      .catch(() => { /* resta bloccata */ });
    return () => { vivo = false; };
  }, [open, editing?.id]);
  const unitaBloccata = !!editing && (usoVoce == null || usoVoce > 0);
  const [nome, setNome] = useState(editing?.nome ?? "");
  const [codice, setCodice] = useState(editing?.codice ?? "");
  const [descrizione, setDescrizione] = useState(editing?.descrizione ?? "");
  const [tipo, setTipo] = useState<TipoTariffa>(editing?.tipo ?? "posa");
  // FASE 6: unita_fatturazione è la nuova UM canonica (fissa alla creazione).
  // unitaTariffa e non unita_fatturazione grezza: sulle voci scritte solo
  // nella legacy `unita` è rimasto il «pz» di default, il campo è bloccato e
  // salvando l'unità vera (mq, h, km…) si perdeva (05/10/2026).
  const [unitaFatturazione, setUnitaFatturazione] = useState<UnitaFatturazione>(
    editing
      ? (unitaTariffa(editing, UM_DEFAULT_BY_TIPO[editing.tipo] ?? "pz") as UnitaFatturazione)
      : (UM_DEFAULT_BY_TIPO.posa ?? "pz"),
  );
  const [prezzoVendita, setPrezzoVendita] = useState(testoDelNumero(editing?.prezzo_vendita));
  // Come nasce il prezzo. Le voci esistenti restano come sono (libero, salvo
  // chi le ha già portate «dal costo»); una voce nuova parte dal costo, con il
  // ricarico del margine obiettivo. Chi non vede i costi non può farlo.
  // Chi non vede i costi non sceglie il modo: una voce nuova sua nasce libera,
  // una «dal costo» resta tale e il suo prezzo non si scrive a mano (lo
  // riscriverebbe il prossimo «Ricalcola dai costi»).
  const [prezzoModo, setPrezzoModo] = useState<"libero" | "dal_costo">(
    editing ? (editing.prezzo_modo === "dal_costo" ? "dal_costo" : "libero") : isAdmin ? "dal_costo" : "libero",
  );
  const ricaricoIniziale = editing?.ricarico_pct != null ? Number(editing.ricarico_pct) : ricaricoObiettivo;
  const [ricaricoTesto, setRicaricoTesto] = useState(testoDelNumero(arrotondaPercento(ricaricoIniziale)));
  // Il ricarico ESATTO per il calcolo; il campo ne mostra due decimali. Da un
  // margine del 40% il ricarico è 66,666…%: arrotondato a 66,67 il prezzo di
  // 60 € di costo veniva 100,002 € invece di 100 €.
  const [ricaricoEsatto, setRicaricoEsatto] = useState<number | null>(ricaricoIniziale);
  const [margineTesto, setMargineTesto] = useState(testoDelNumero(arrotondaPercento(margineDaRicarico(ricaricoIniziale) ?? 0)));
  // costoTariffa, non costo_interno ?? prezzo_costo: costo_interno nasce a 0
  // (DEFAULT) e nascondeva il costo vero rimasto in prezzo_costo; salvando,
  // quello 0 finiva su tutte e tre le colonne e il costo andava perso (05/10/2026).
  const [costoInterno, setCostoInterno] = useState(testoDelNumero(costoTariffaConosciuto(editing)));
  const [verticalAssociato, setVerticalAssociato] = useState<string>(
    editing ? (editing.vertical_associato ?? "") : (currentVertical ?? ""),
  );
  // Il capitolo del listino lavorazioni del modulo (Ristrutturazione, Bagni…): solo per le aree di modulo.
  const [capitoloListino, setCapitoloListino] = useState(editing ? listinoModuloDellaTariffa(editing)?.capitolo ?? "" : "");
  const moduloDellArea = moduloDiArea(verticalAssociato);
  // I capitoli già usati nel listino del modulo, da suggerire (senza la cache delle query: la
  // finestra si apre anche fuori dalla pagina).
  const [capitoliModulo, setCapitoliModulo] = useState<string[]>([]);
  useEffect(() => {
    if (!open || !moduloDellArea || !companyId) return;
    let annullato = false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void Promise.resolve((supabase as any)
        .from(`${moduloDellArea}_listino_capitoli`).select("nome").eq("company_id", companyId).order("ordine"))
        .then(({ data }: { data: { nome: string }[] | null }): void => {
          if (!annullato) setCapitoliModulo([...new Set((data ?? []).map((c) => c.nome))]);
        }, (): void => undefined);
    } catch {
      // I suggerimenti sono un aiuto: senza, il capitolo si scrive a mano.
    }
    return () => { annullato = true; };
  }, [open, moduloDellArea, companyId]);
  const [pianoBase, setPianoBase] = useState(String(editing?.piano_base ?? "1"));
  const [prezzoPianoAgg, setPrezzoPianoAgg] = useState(testoDelNumero(editing?.prezzo_piano_aggiuntivo));
  const [fonte, setFonte] = useState(editing?.fonte ?? "");
  // Due decimali, non l'intero: l'analisi prezzi salva p.es. 0,3162 e
  // riaprire-e-salvare non deve arrotondarla a 32% (05/10/2026).
  const [incidenzaMdoPct, setIncidenzaMdoPct] = useState(
    editing?.incidenza_manodopera_pct != null
      ? testoDelNumero(Math.round(editing.incidenza_manodopera_pct * 10000) / 100)
      : "",
  );
  const [attivo, setAttivo] = useState<boolean>(editing?.attivo !== false);
  /** "" = listino aziendale generico; altrimenti id squadra. */
  const [externalTeamId, setExternalTeamId] = useState<string>(editing?.external_team_id ?? "");
  const [saving, setSaving] = useState(false);
  // Sul computo la tastiera non copre niente: chi crea una voce scrive subito il nome. Su telefono no (salirebbe da sola).
  const [focusSulNome] = useState(() => !editing && typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches);
  const costoSalvato = leggiCostoLavorazione(editing?.custom_field_values);
  const costoModificato = costoLavorazioneModificato(costoSalvato, costoTariffa(editing) ?? 0);
  const [configCosto, setConfigCosto] = useState(() => ({ ...costoSalvato, modalita: costoModificato ? "manuale" as const : costoSalvato.modalita }));
  const [gruppo, setGruppo] = useState<GruppoLavorazione>(() => editing ? gruppoLavorazione(editing) : gruppoIniziale);
  const calcoloCosto = calcolaCostoLavorazione(configCosto, numeroCosto(costoInterno) ?? (configCosto.modalita === "manuale" ? 0 : null));
  // «Altri dati» si apre a mano. Da solo si apre solo quando lì c'è da correggere qualcosa: il listino di una squadra
  // non va d'accordo con la squadra interna (vedi sotto).
  const [altriAperti, setAltriAperti] = useState(false);
  const squadraConSquadraInterna = isAdmin && configCosto.modalita === "interna" && !!externalTeamId;
  const mostraAltri = altriAperti || squadraConSquadraInterna;
  const riepilogoAltri = [
    externalTeamId ? tr("Listino di una squadra") : tr("Listino aziendale"),
    ...(incidenzaMdoPct.trim() ? [tr("manodopera {n}%", { n: incidenzaMdoPct.trim() })] : []),
    ...(fonte.trim() ? [fonte.trim()] : []),
  ].join(" · ");

  // Costo → costo pieno (con le spese generali) → prezzo. Ricarico e margine
  // sono calcolati sul costo pieno, come nel preventivo.
  const ciNum = calcoloCosto.applicato ?? 0;
  const costoNoto = configCosto.modalita === "manuale" ? costoInterno.trim() !== "" && numeroCosto(costoInterno) != null : calcoloCosto.applicato != null;
  const cpNum = costoPieno(ciNum, speseGenerali) ?? ciNum;
  const ricaricoNum = ricaricoEsatto;
  const prezzoCalcolato = prezzoModo === "dal_costo" && costoNoto ? prezzoDaRicarico(cpNum, ricaricoNum) : null;
  const pvNum = prezzoModo === "dal_costo"
    ? (isAdmin ? (prezzoCalcolato ?? 0) : Number(editing?.prezzo_vendita ?? 0))
    : (numeroCosto(prezzoVendita) ?? 0);
  const marginePerc = pvNum > 0 ? ((pvNum - cpNum) / pvNum) * 100 : 0;
  const guadagnoUnit = pvNum - cpNum;
  const ricaricoDiFatto = costoNoto ? ricaricoDaPrezzo(pvNum, cpNum) : null;
  const semMargine = margineSemaforo(costoNoto && pvNum > 0 ? marginePerc : null, sogliaMinima);
  // Per eccesso, per restare sopra la soglia: al centesimo da 1 € in su; sotto, a quattro decimali (0,0125 €/kg).
  const prezzoMinimoEsatto = costoNoto ? prezzoMinimoPerMargine(cpNum, sogliaMinima) : null;
  const passoMinimo = prezzoMinimoEsatto != null && prezzoMinimoEsatto >= 1 ? 100 : 10_000;
  const prezzoMinimo = prezzoMinimoEsatto != null && Number.isFinite(prezzoMinimoEsatto) ? Math.ceil(prezzoMinimoEsatto * passoMinimo - 1e-6) / passoMinimo : prezzoMinimoEsatto;
  const ricaricoMinimo = ricaricoDaMargine(sogliaMinima);
  const importiInvariati = !!editing && pvNum === (editing.prezzo_vendita ?? 0) && ciNum === (costoTariffa(editing) ?? 0)
    && prezzoModo === (editing.prezzo_modo === "dal_costo" ? "dal_costo" : "libero");
  // ricarico e margine si scrivono tutti e due: cambiando uno si aggiorna l'altro
  const cambiaRicarico = (v: string, esatto?: number) => {
    setRicaricoTesto(v);
    const r = esatto ?? numeroCosto(v);
    setRicaricoEsatto(r);
    const m = r != null ? margineDaRicarico(r) : null;
    setMargineTesto(m != null ? testoDelNumero(arrotondaPercento(m)) : "");
  };
  const cambiaMargine = (v: string) => {
    setMargineTesto(v);
    const m = numeroCosto(v);
    const r = m != null ? ricaricoDaMargine(m) : null;
    setRicaricoEsatto(r);
    setRicaricoTesto(r != null ? testoDelNumero(arrotondaPercento(r)) : "");
  };
  const passaAModo = (modo: "libero" | "dal_costo") => {
    if (modo === prezzoModo) return;
    if (modo === "libero") {
      // il prezzo calcolato diventa il punto di partenza del prezzo libero
      if (prezzoCalcolato != null) setPrezzoVendita(testoDelNumero(prezzoCalcolato));
    } else if (ricaricoDiFatto != null && ricaricoDiFatto >= 0) {
      // da un prezzo libero: si parte dal ricarico che ha già, il prezzo non salta
      cambiaRicarico(testoDelNumero(arrotondaPercento(ricaricoDiFatto)), ricaricoDiFatto);
    }
    setPrezzoModo(modo);
  };

  // Validazioni soft (non bloccanti — warning in UI). Sul costo PIENO, come il
  // margine: con le spese generali un prezzo appena sopra il costo diretto è
  // già in perdita (costo 100, spese 10%, prezzo 105: margine −4,8%).
  const conSpeseGenerali = speseGenerali > 0;
  // Un numero che non si legge ferma il salvataggio, anche quello della modalità di costo non scelta: si salva pure lui.
  const illeggibile = ([
    [prezzoModo === "libero" ? numeroScritto(prezzoVendita) : null, tr("Prezzo di vendita")],
    [tipo === "tiro_piano" ? numeroScritto(prezzoPianoAgg) : null, tr("Prezzo piano aggiuntivo €")],
    [numeroScritto(incidenzaMdoPct), tr("Incidenza manodopera %")],
    ...(isAdmin ? [
      [configCosto.subappalto, tr("Costo subappalto")],
      [configCosto.altri_costi_interni, tr("Altri costi interni")],
      ...configCosto.risorse.flatMap((r, i) => [
        [r.ore, tr("Ore per operatore {index}", { index: i + 1 })],
        [r.costo_orario, tr("Costo orario operatore {index}", { index: i + 1 })],
      ]),
    ] : []),
  ] as [number | null, string][]).find(([n]) => Number.isNaN(n))?.[1];
  const warnings: string[] = [];
  if (isAdmin && pvNum > 0 && cpNum > 0 && cpNum >= pvNum) warnings.push(conSpeseGenerali
    ? tr("Il costo pieno, con le spese generali, è uguale o più alto del prezzo di vendita: il margine è zero o negativo.")
    : tr("Il costo è uguale o più alto del prezzo di vendita: il margine è zero o negativo."));
  if (pvNum === 0 && editing && !illeggibile) warnings.push(tr("Prezzo di vendita a zero — la voce non genererà importo in preventivo."));

  // Validazioni HARD — bloccano il submit
  // M1 (audit): evitare di persistere margini negativi o tariffe nuove senza prezzo.
  //   - Per tariffe esistenti lasciamo passare prezzo=0 (archive di fatto)
  //   - Per nuove tariffe forziamo prezzo>0 (non ha senso creare una tariffa a zero)
  //   - Gli importi modificati con costo uguale o maggiore del prezzo bloccano;
  //     le correzioni descrittive possono mantenere gli importi esistenti.
  const blockReason: string | null = (() => {
    if (illeggibile) return tr("{label} deve essere un numero positivo o zero", { label: illeggibile });
    if (isAdmin && configCosto.modalita === "manuale" && costoInterno.trim() && numeroCosto(costoInterno) == null) return tr("Inserisci un costo diretto valido, maggiore o uguale a zero.");
    if (isAdmin && prezzoModo === "dal_costo" && !(costoNoto && ciNum > 0)) return tr("Per un prezzo dal costo serve un costo maggiore di zero: scrivilo sopra, oppure scegli «Prezzo libero».");
    if (isAdmin && prezzoModo === "dal_costo" && !regolePronte) return tr("Le spese generali di «Prezzo e margini» non sono ancora lette: senza, il prezzo verrebbe più basso. Riprova tra un attimo.");
    if (isAdmin && prezzoModo === "dal_costo" && ricaricoNum == null) return tr("Scrivi il ricarico (o un margine sotto il 100%) per calcolare il prezzo.");
    if (isAdmin && prezzoModo === "dal_costo" && ricaricoNum != null && ricaricoNum > RICARICO_MASSIMO) return tr("Il ricarico è troppo alto: al massimo 9.999% (un margine del 99%).");
    if (isAdmin && calcoloCosto.applicato == null) return tr("Completa il costo della modalità scelta: ore, operatori e costo orario oppure importo del subappalto.");
    if (squadraConSquadraInterna) return tr("Una squadra interna non può usare un listino riservato al subappaltatore: in «Altri dati» scegli Listino aziendale (generico).");
    if (isAdmin && !importiInvariati && pvNum > 0 && cpNum > 0 && cpNum >= pvNum) {
      return conSpeseGenerali
        ? tr("Il costo pieno, con le spese generali, è uguale o più alto del prezzo di vendita. Correggi prima di salvare.")
        : tr("Il costo è uguale o più alto del prezzo di vendita. Correggi prima di salvare.");
    }
    if (!editing && pvNum <= 0) {
      return tr("Il prezzo di vendita deve essere maggiore di 0 per una nuova voce.");
    }
    return null;
  })();

  const [confermaVendita, setConfermaVendita] = useState<number | null>(null);
  const handleSave = async (confermato?: number) => {
    if (!nome.trim()) { toast.error(tr("Il nome è obbligatorio")); return; }
    if (!companyId) { toast.error(tr("Azienda non disponibile")); return; }
    if (blockReason) { toast.error(blockReason); return; }
    setSaving(true);
    try {
      const parseNonNegativeInt = (value: string, label: string, fallback: number): number => {
        const trimmed = value.trim();
        if (!trimmed) return fallback;
        const parsed = Number.parseInt(trimmed, 10);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new Error(tr("{label} deve essere un numero intero positivo o zero", { label: tr(label) }));
        }
        return parsed;
      };

      // «dal costo»: si salva il prezzo calcolato, nella colonna che leggono tutti
      // (preventivatori, computi, Silvio): nessun lettore deve sapere come è nato
      // chi non vede i costi non ricalcola: per lui una voce «dal costo» tiene il prezzo salvato
      const prezzoVenditaValue = prezzoModo === "dal_costo"
        ? (isAdmin ? prezzoCalcolato : (editing?.prezzo_vendita ?? null))
        : numeroScritto(prezzoVendita);
      const nuovaVendita = Math.round((prezzoVenditaValue ?? 0) * 10000) / 10000;
      if (editing && nuovaVendita !== Number(editing.prezzo_vendita ?? 0) && confermato !== nuovaVendita) {
        setConfermaVendita(nuovaVendita);
        return;
      }
      const costoInternoValue = isAdmin ? calcoloCosto.applicato! : (costoTariffa(editing) ?? 0);
      const pianoBaseValue = parseNonNegativeInt(pianoBase, "Il piano base", 1);

      // Incidenza manodopera: input in % (0..100) → frazione 0..1 in DB. null se vuoto o zero.
      const incidenzaMdo = incidenzaFrazione(numeroScritto(incidenzaMdoPct) ?? 0) || null;

      const payload: Record<string, unknown> = {
        company_id: companyId,
        nome: nome.trim(),
        codice: codice.trim() || null,
        descrizione: descrizione.trim() || null,
        tipo,
        // Backward-compat: popoliamo anche la vecchia colonna `unita` con mapping
        unita: legacyUnitaFrom(unitaFatturazione),
        unita_fatturazione: unitaFatturazione,
        vertical_associato: verticalAssociato.trim() || null,
        prezzo_vendita: prezzoVenditaValue,
        fonte: fonte.trim() || null,
        incidenza_manodopera_pct: incidenzaMdo,
        attivo,
        attiva: attivo,
        // Listino per squadra: "" = generico (NULL)
        external_team_id: externalTeamId || null,
        piano_base: tipo === "tiro_piano" ? pianoBaseValue : null,
        prezzo_piano_aggiuntivo: tipo === "tiro_piano" ? numeroScritto(prezzoPianoAgg) : null,
        custom_field_values: { ...oggettoCampi(editing?.custom_field_values), _gruppo_lavorazione: gruppo },
      };
      const opzioniCapitolo = {
        area: verticalAssociato.trim() || null,
        nuova: !editing,
        areaCambiata: !!editing && (editing.vertical_associato ?? "") !== verticalAssociato.trim(),
        capitolo: capitoloListino,
      };
      // costo_interno only visible/writable by admins
      if (isAdmin) {
        payload.prezzo_modo = prezzoModo;
        // quattro decimali come la colonna: 66,6667 ridà 100,0000 € da 60 € di costo
        payload.ricarico_pct = prezzoModo === "dal_costo" && ricaricoNum != null ? Math.round(ricaricoNum * 1e4) / 1e4 : null;
        payload.costo_interno = costoInternoValue;
        payload.costo_default = costoInternoValue;
        // Manteniamo il legacy prezzo_costo allineato finché esiste la colonna
        payload.prezzo_costo = costoInternoValue;
        payload.custom_field_values = campiConCostoLavorazione(editing?.custom_field_values, { ...configCosto, ...(configCosto.modalita === "manuale" ? { costo_diretto_impostato: costoInterno.trim() !== "" } : {}) }, costoInternoValue, gruppo);
      }
      payload.custom_field_values = campiConCapitoloListino(oggettoCampi(payload.custom_field_values), opzioniCapitolo);

      const tbl = supabase.from("tariffe_aziendali");
      if (editing) {
        // Il valore confermato deve ancora coincidere con quello mostrato all’apertura.
        const update = tbl.update(payload as never).eq("id", editing.id).eq("company_id", companyId);
        const stessaVendita = editing.prezzo_vendita == null
          ? update.is("prezzo_vendita", null)
          : update.eq("prezzo_vendita", editing.prezzo_vendita);
        const { data, error } = await stessaVendita.select("id").single();
        if (error?.code === "PGRST116" && confermato !== undefined) {
          throw new Error(tr("Il prezzo è cambiato o la voce non è più modificabile. Riapri la voce e verifica il prezzo."));
        }
        if (error) throw error;
        if (!data) throw new Error(tr("Voce non aggiornata: verifica i permessi e riprova."));
      } else {
        const { error } = await tbl.insert(payload as never);
        if (error) throw error;
      }
      toast.success(editing ? tr("Voce aggiornata") : tr("Voce creata"));
      onSaved(); onClose();
    } catch (err) {
      toast.error(testoErrore(err, tr("Voce non salvata.")));
    } finally {
      setSaving(false);
    }
  };

  const umLabel = UM_FATTURAZIONE.find((u) => u.value === unitaFatturazione)?.label ?? unitaFatturazione;

  return (
    <Dialog open={open} onOpenChange={v => { if (!v && !saving) onClose(); }}>
      <DialogContent
        className="flex max-w-3xl lg:max-w-6xl max-h-[92vh] flex-col gap-0 overflow-hidden p-0"
        // Escape con la tendina del capitolo aperta chiude la tendina, non la finestra (e le modifiche fatte).
        onEscapeKeyDown={(e) => {
          const el = document.activeElement;
          if (el?.getAttribute("role") === "combobox" && el.getAttribute("aria-expanded") === "true") e.preventDefault();
        }}
      >
        <DialogHeader className="shrink-0 border-b px-6 py-5 pr-12">
          <DialogTitle>{editing ? tr("Modifica voce") : tr("Nuova voce")}</DialogTitle>
          <DialogDescription>
            {editing
              ? tr("Modifica i dati della voce. Le voci salvate mantengono l'unità di misura originale.")
              : tr("Scegli che lavoro è e come si misura, poi il nome, il costo e come ne nasce il prezzo.")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
            <div className="min-w-0 space-y-4">
          {/* Le due scelte che decidono: tipo di lavoro e unità. Partono da «Posa» e «pz». */}
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={idDi("tipo")}>{tr("Tipo")}</Label>
              <Select value={tipo} onValueChange={(v) => {
                setTipo(v as TipoTariffa);
                // Suggerisci UM di default per il tipo, ma solo se stiamo creando
                if (!editing) {
                  setUnitaFatturazione(UM_DEFAULT_BY_TIPO[v] ?? "pz");
                }
              }}>
                <SelectTrigger id={idDi("tipo")} aria-describedby={idDi("tipo-aiuto")} className={`mt-1.5 ${CAMPO_DA_DITO}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TIPO_DEFS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id={idDi("tipo-aiuto")} className="mt-1 text-xs text-muted-foreground">
                <Info className="inline h-3 w-3 mr-1" aria-hidden />{tr(tipoHint(tipo))}
              </p>
            </div>

            <div>
              <Label htmlFor={idDi("unita")}>
                {tr("Unità di fatturazione")}
                {unitaBloccata && (
                  <span className="ml-1 text-xs text-muted-foreground" title={tr("La voce è già usata in preventivi, commesse o listini: per un'unità diversa duplicala")}>
                    {tr("(fissa: voce già usata)")}
                  </span>
                )}
              </Label>
              <Select
                value={unitaFatturazione}
                disabled={unitaBloccata}
                onValueChange={(v) => setUnitaFatturazione(v as UnitaFatturazione)}
              >
                <SelectTrigger id={idDi("unita")} className={`mt-1.5 ${CAMPO_DA_DITO}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {UM_FATTURAZIONE.map((u) => (
                    <SelectItem key={u.value} value={u.value}>
                      <span className="font-medium">{tr(u.label)}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{tr(u.hint)}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Nome */}
          <div>
            <Label htmlFor={idDi("nome")}>{tr("Nome *")}</Label>
            <Input
              id={idDi("nome")}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder={tr("Es. Posa finestra media (100×120)")}
              aria-required="true"
              autoFocus={focusSulNome}
              className={`mt-1.5 ${CAMPO_DA_DITO}`}
            />
          </div>

          {/* Dove sta la voce: sempre in vista, è quello che si cerca e si corregge più spesso. */}
          <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor={idDi("codice")}>{tr("Codice")}</Label>
                <Input
                  id={idDi("codice")}
                  value={codice}
                  onChange={(e) => setCodice(e.target.value)}
                  placeholder={tr("Es. LOM241.1C.00.010")}
                  aria-describedby={idDi("codice-aiuto")}
                  className={`mt-1.5 font-mono ${CAMPO_DA_DITO}`}
                />
                <p id={idDi("codice-aiuto")} className="mt-1 text-xs text-muted-foreground">
                  {tr("Codice articolo/voce. Opzionale.")}
                </p>
              </div>
              <div>
                <Label htmlFor={idDi("area")}>{tr("Area di lavoro")}</Label>
                <Select
                  value={verticalAssociato || "__none__"}
                  onValueChange={(v) => setVerticalAssociato(v === "__none__" ? "" : v)}
                >
                  <SelectTrigger id={idDi("area")} aria-describedby={idDi("area-aiuto")} className={`mt-1.5 ${CAMPO_DA_DITO}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tr("Comune / nessuna area")}</SelectItem>
                    {AREE_STANDARD.map((area) => <SelectItem key={area.chiave} value={area.verticale}>{area.nome}</SelectItem>)}
                    {[...new Set(["generico", "edile", "impiantistica", verticalAssociato])]
                      .filter((v) => v && !AREE_STANDARD.some((a) => a.verticale === v))
                      .map((v) => <SelectItem key={v} value={v}>{tr(nomeArea(areaDiVerticale(v) ?? "generale"))} ({v})</SelectItem>)}
                  </SelectContent>
                </Select>
                <p id={idDi("area-aiuto")} className="mt-1 text-xs text-muted-foreground">{tr("Organizza la voce nel listino. Le voci comuni restano senza un'area specifica.")}</p>
              </div>
              {moduloDellArea && (
                <div>
                  <Label htmlFor={idDi("capitolo")}>{tr("Capitolo")}</Label>
                  <div className="mt-1.5">
                    <CampoCapitolo
                      id={idDi("capitolo")}
                      value={capitoloListino}
                      onChange={setCapitoloListino}
                      capitoli={capitoliModulo}
                      placeholder={tr("Altre lavorazioni")}
                      aria-describedby={idDi("capitolo-aiuto")}
                      className={CAMPO_DA_DITO}
                    />
                  </div>
                  <p id={idDi("capitolo-aiuto")} className="mt-1 text-xs text-muted-foreground">
                    {tr("Nel preventivo {area} la voce compare in questo capitolo.", { area: tr(LISTINI_MODULO[moduloDellArea].nome) })}
                  </p>
                </div>
              )}
              <div>
                <Label htmlFor={idDi("gruppo")}>{tr("Gruppo di lavorazioni")}</Label>
                <UniformSelect
                  id={idDi("gruppo")}
                  aria-describedby={idDi("gruppo-aiuto")}
                  value={gruppo}
                  onChange={e => setGruppo(e.target.value as GruppoLavorazione)}
                  className={`mt-1.5 h-10 w-full rounded-md border bg-background px-3 text-sm ${CAMPO_DA_DITO}`}
                >
                  {GRUPPI_LAVORAZIONE.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}
                </UniformSelect>
                <p id={idDi("gruppo-aiuto")} className="mt-1 text-xs text-muted-foreground">{tr("All'interno dell'area, organizza la voce per fase o tipo di lavoro.")}</p>
              </div>
              <div>
                <Label htmlFor={idDi("stato")}>{tr("Stato")}</Label>
                <div className="mt-1.5 flex items-center gap-2 rounded-md border px-3 py-2">
                  <Switch id={idDi("stato")} aria-describedby={idDi("stato-testo")} checked={attivo} onCheckedChange={setAttivo} />
                  <span id={idDi("stato-testo")} className="text-sm">
                    {attivo ? tr("Attiva (selezionabile in preventivo)") : tr("Archiviata")}
                  </span>
                </div>
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor={idDi("descrizione")}>{tr("Descrizione")}</Label>
                <Input
                  id={idDi("descrizione")}
                  value={descrizione}
                  onChange={(e) => setDescrizione(e.target.value)}
                  placeholder={tr("Dettagli visibili ai colleghi (es. include smontaggio)")}
                  className={`mt-1.5 ${CAMPO_DA_DITO}`}
                />
              </div>
          </div>
            </div>
            <div className="min-w-0 space-y-4">
          {/* Prima il costo: il prezzo, di solito, nasce da lì */}
          {isAdmin && <CostoLavorazioneEditor value={configCosto} onChange={setConfigCosto} costoManuale={costoInterno} onCostoManuale={setCostoInterno} unita={umLabel} dipendenti={dipendenti} erroreDipendenti={erroreDipendenti} costoModificato={costoModificato} costoUfficiale={tipo === "posa" || tipo === "manodopera" ? costoUfficiale : null} mancaProvincia={mancaProvincia && (tipo === "posa" || tipo === "manodopera")} />}

          {/* Poi il prezzo: dal costo (ricarico o margine) oppure libero */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{tr("Come nasce il prezzo")}</p>
              {isAdmin && (
                <div className="flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label={tr("Come nasce il prezzo")}>
                  {([["dal_costo", "Dal costo"], ["libero", "Prezzo libero"]] as const).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={prezzoModo === v}
                      onClick={() => passaAModo(v)}
                      className={`rounded-md px-3 py-1 text-xs font-medium ${prezzoModo === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {tr(label)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {isAdmin && speseGenerali > 0 && costoNoto && (
              <p className="text-xs text-muted-foreground">{tr("Costo pieno {cpNum} / {umLabel}: costo {ciNum} + spese generali {speseGenerali}%.", { cpNum: formatPrezzoUnitario(cpNum), umLabel: String(umLabel ?? ""), ciNum: formatPrezzoUnitario(ciNum), speseGenerali: speseGenerali.toLocaleString(intlCampo()) })}</p>
            )}
            {prezzoModo === "dal_costo" && !isAdmin ? (
              <div>
                <Label htmlFor={idDi("prezzo")}>{tr("Prezzo di vendita (€ per {umLabel})", { umLabel: String(umLabel ?? "") })}</Label>
                <Input id={idDi("prezzo")} readOnly value={formatPrezzoUnitario(pvNum)} className={`mt-1.5 bg-muted/40 font-semibold ${CAMPO_DA_DITO}`} aria-describedby={idDi("prezzo-aiuto")} />
                <p id={idDi("prezzo-aiuto")} className="mt-1 text-xs text-muted-foreground">{tr("Il prezzo nasce dal costo: lo cambia chi vede i costi.")}</p>
              </div>
            ) : prezzoModo === "dal_costo" ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor={idDi("ricarico")}>{tr("Ricarico sul costo %")}</Label>
                  <CampoNumeroIT id={idDi("ricarico")} testo={ricaricoTesto} onTesto={cambiaRicarico} className={`mt-1.5 ${CAMPO_DA_DITO}`} />
                </div>
                <div>
                  <Label htmlFor={idDi("margine")}>{tr("oppure margine %")}</Label>
                  <CampoNumeroIT id={idDi("margine")} testo={margineTesto} onTesto={cambiaMargine} className={`mt-1.5 ${CAMPO_DA_DITO}`} />
                </div>
                <div>
                  <Label htmlFor={idDi("prezzo")}>{tr("Prezzo di vendita (€ per {umLabel})", { umLabel: String(umLabel ?? "") })}</Label>
                  <Input id={idDi("prezzo")} readOnly value={prezzoCalcolato != null ? formatPrezzoUnitario(prezzoCalcolato) : "—"} className={`mt-1.5 bg-muted/40 font-semibold ${CAMPO_DA_DITO}`} aria-describedby={idDi("prezzo-aiuto")} />
                </div>
                <p id={idDi("prezzo-aiuto")} className="text-xs text-muted-foreground sm:col-span-3">
                  {costoNoto
                    ? tr("Costo pieno × (1 + ricarico). Un ricarico del {valore}% è un margine del {valore2}%. Se il costo cambia, il prezzo si ricalcola.", { valore: (ricaricoNum ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 2 }), valore2: (margineDaRicarico(ricaricoNum ?? 0) ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })
                    : tr("Scrivi il costo sopra: il prezzo si calcola da lì.")}
                </p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-end">
                <div>
                  <Label htmlFor={idDi("prezzo")}>{tr("Prezzo di vendita (€ per {umLabel})", { umLabel: String(umLabel ?? "") })}</Label>
                  <CampoNumeroIT
                    id={idDi("prezzo")}
                    testo={prezzoVendita}
                    onTesto={setPrezzoVendita}
                    placeholder="0,00"
                    className={`mt-1.5 ${CAMPO_DA_DITO}`}
                  />
                </div>
                {isAdmin && (
                  <p className="text-xs text-muted-foreground">
                    {ricaricoDiFatto != null && pvNum > 0
                      ? tr("Il prezzo scritto a mano dà un ricarico del {valore} sul costo pieno. Non segue il costo: se cambia, il prezzo resta questo.", { valore: formatRicarico(ricaricoDiFatto).replace("+", "") })
                      : tr("Il prezzo scritto a mano (prezzo di mercato, prezzario) non segue il costo.")}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Anteprima economica */}
          {(pvNum > 0 || (isAdmin && ciNum > 0)) && (
            <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Calculator className="h-4 w-4" aria-hidden />
                {tr("Anteprima economica — 1")} {umLabel}
              </div>
              <div className="grid gap-2 text-sm sm:grid-cols-3">
                {isAdmin && (
                  <div className="rounded-md bg-background p-2 border">
                    <div className="text-xs text-muted-foreground">{speseGenerali > 0 ? tr("Costo pieno") : tr("Costo")}</div>
                    <div className="font-semibold text-rose-600">{costoNoto ? formatPrezzoUnitario(cpNum) : tr("Da impostare")}</div>
                  </div>
                )}
                <div className="rounded-md bg-background p-2 border">
                  <div className="text-xs text-muted-foreground">{tr("Vendita")}</div>
                  <div className="font-semibold">{formatPrezzoUnitario(pvNum)}</div>
                </div>
                {isAdmin && (
                  <div className="rounded-md bg-background p-2 border">
                    <div className="text-xs text-muted-foreground">{tr("Guadagno")}</div>
                    <div className={`font-semibold ${semMargine.text}`}>
                      {costoNoto ? formatPrezzoUnitario(guadagnoUnit) : tr("Da calcolare")}
                      {costoNoto && pvNum > 0 && (
                        <span className="ml-1 text-xs font-normal">
                          {tr("(margine")} {marginePerc.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%{ricaricoDiFatto != null ? tr(" · ricarico {ricaricoDiFatto}", { ricaricoDiFatto: formatRicarico(ricaricoDiFatto) }) : ""})
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {isAdmin && pvNum > 0 && (
                <div className="flex items-center justify-between rounded-md bg-background px-3 py-2 text-xs border">
                  <span className="text-muted-foreground">
                    {tr("Giudizio margine:")}
                  </span>
                  <span className={`font-semibold ${semMargine.text}`}>
                    {semMargine.label}
                  </span>
                </div>
              )}
              {isAdmin && prezzoMinimo != null && pvNum < prezzoMinimo && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 dark:bg-orange-950 dark:text-orange-200">
                  <span>
                    {tr("Per il margine minimo del")} {sogliaMinima}%{ricaricoMinimo != null ? tr(" serve un ricarico di almeno {ricaricoMinimo}", { ricaricoMinimo: formatRicarico(ricaricoMinimo) }) : ""}: {formatPrezzoUnitario(prezzoMinimo)} / {umLabel}.
                  </span>
                  {prezzoModo === "dal_costo" && ricaricoMinimo != null ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => cambiaRicarico(testoDelNumero(Math.ceil(ricaricoMinimo * 100) / 100))}>{tr("Usa il ricarico minimo")}</Button>
                  ) : (
                    <Button type="button" size="sm" variant="outline" onClick={() => setPrezzoVendita(testoDelNumero(prezzoMinimo))}>{tr("Usa questo prezzo")}</Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tiro piano specifico */}
          {tipo === "tiro_piano" && (
            <div className="rounded-lg bg-purple-50 border border-purple-200 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-purple-800">
                <Info className="h-4 w-4" aria-hidden />
                {tr("Formula \"Tiro al piano\"")}
              </div>
              <p className="text-xs text-purple-700">
                <strong>{tr("Piano 0 → base:")}</strong> {tr("prezzo vendita base × quantità.")}
                <br />
                <strong>{tr("Piani ≥")} {pianoBase || "1"}:</strong> {tr("base + (piano − soglia) × prezzo piano aggiuntivo.")}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor={idDi("piano-base")}>{tr("Piano base (soglia)")}</Label>
                  <Input
                    id={idDi("piano-base")}
                    type="number"
                    min="0"
                    value={pianoBase}
                    onChange={(e) => setPianoBase(e.target.value)}
                    placeholder="1"
                    className={`mt-1.5 ${CAMPO_DA_DITO}`}
                  />
                </div>
                <div>
                  <Label htmlFor={idDi("piano-extra")}>{tr("Prezzo piano aggiuntivo €")}</Label>
                  <CampoNumeroIT
                    id={idDi("piano-extra")}
                    testo={prezzoPianoAgg}
                    onTesto={setPrezzoPianoAgg}
                    placeholder="0,00"
                    className={`mt-1.5 ${CAMPO_DA_DITO}`}
                  />
                </div>
              </div>
              {/* Preview per 1/3/5 piani */}
              {pvNum > 0 && (
                <div className="mt-2 grid gap-2 sm:grid-cols-3 text-xs">
                  {[1, 3, 5].map((piano) => {
                    const soglia = parseInt(pianoBase || "1", 10);
                    const extra = numeroScritto(prezzoPianoAgg) || 0;
                    const excess = Math.max(0, piano - soglia);
                    const totale = pvNum + excess * extra;
                    return (
                      <div key={piano} className="rounded-md bg-background border p-2">
                        <div className="text-muted-foreground">{tr("Piano {piano}", { piano: String(piano ?? "") })}</div>
                        <div className="font-semibold">{formatCurrency(totale)}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Warnings */}
          {warnings.length > 0 && (
            <div className="rounded-lg bg-orange-50 border border-orange-200 p-3">
              <ul className="space-y-1 text-xs text-orange-800">
                {warnings.map((w, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

            </div>
          </div>

          {/* Quello che serve di rado, chiuso: di chi è il listino, incidenza della manodopera, fonte. */}
          <details
            open={mostraAltri}
            onToggle={(e) => setAltriAperti(e.currentTarget.open)}
            className="group rounded-lg border"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span>{tr("Altri dati")}</span>
                <span className="truncate text-xs font-normal text-muted-foreground">{riepilogoAltri}</span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="grid gap-3 border-t p-3 sm:grid-cols-2">
              {squadre.length > 0 && (
                <div className="sm:col-span-2">
                  <Label htmlFor={idDi("listino-di")}>{tr("Listino di")}</Label>
                  <Select value={externalTeamId || "generico"} onValueChange={(v) => setExternalTeamId(v === "generico" ? "" : v)}>
                    <SelectTrigger id={idDi("listino-di")} aria-describedby={idDi("listino-di-aiuto")} className={`mt-1.5 ${CAMPO_DA_DITO}`}>
                      <SelectValue placeholder={tr("Listino aziendale (generico)")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="generico">{tr("Listino aziendale (generico)")}</SelectItem>
                      {squadre.map((sq) => (
                        <SelectItem key={sq.id} value={sq.id}>{sq.name ?? tr("Squadra")}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p id={idDi("listino-di-aiuto")} className="mt-1 text-xs text-muted-foreground">
                    {tr("Lascia il listino aziendale se la voce vale per tutti. Scegli una squadra se è riservata a lei.")}
                  </p>
                </div>
              )}
              <div>
                <Label htmlFor={idDi("incidenza")}>{tr("Incidenza manodopera %")}</Label>
                <CampoNumeroIT
                  id={idDi("incidenza")}
                  testo={incidenzaMdoPct}
                  onTesto={setIncidenzaMdoPct}
                  placeholder={tr("Es. 35")}
                  aria-describedby={idDi("incidenza-aiuto")}
                  className={`mt-1.5 ${CAMPO_DA_DITO}`}
                />
                <p id={idDi("incidenza-aiuto")} className="mt-1 text-xs text-muted-foreground">
                  {tr("Quota di manodopera sul prezzo (obbligo base d'asta nei lavori pubblici). Opzionale.")}
                </p>
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor={idDi("fonte")}>{tr("Fonte")}</Label>
                <Input
                  id={idDi("fonte")}
                  value={fonte}
                  onChange={(e) => setFonte(e.target.value)}
                  placeholder={tr("Es. Prezzario Regione Lombardia 2024")}
                  aria-describedby={idDi("fonte-aiuto")}
                  className={`mt-1.5 ${CAMPO_DA_DITO}`}
                />
                <p id={idDi("fonte-aiuto")} className="mt-1 text-xs text-muted-foreground">
                  {tr("Prezzario di provenienza (se importata).")}
                </p>
              </div>
            </div>
          </details>

          {/* Sprint B — Varianti Costo Manodopera: visibile solo su tariffe esistenti e solo admin */}
          {isAdmin && editing && (
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">{tr("Varianti per commesse e squadre (avanzato)")}</summary>
              <p className="my-2 text-xs text-muted-foreground">{tr("Il calcolo sopra imposta il costo base del listino. Nei margini delle commesse, assegnazioni già bloccate e varianti predefinite hanno precedenza. Non vengono cambiate da questo salvataggio.")}</p>
            <TariffaVariantiSection
              tariffaId={editing.id}
              costoDefault={costoTariffa(editing)}
              tariffaSquadraId={externalTeamId || null}
            />
            </details>
          )}

          {/* Reverse panel: prodotti del listino che usano questa tariffa */}
          {editing && (
            <div className="mt-4 pt-4 border-t">
              <h3 className="text-sm font-semibold mb-2">
                {tr("Prodotti collegati a questa voce")}
              </h3>
              <TariffaProdottiCollegati
                tariffaId={editing.id}
                tariffaName={editing.nome}
              />
            </div>
          )}
        </div>
        <DialogFooter className="shrink-0 border-t bg-background px-6 py-4">
          {/* Il risultato resta sempre in vista, mentre si scrive in qualunque punto della finestra. */}
          {!blockReason && isAdmin && (pvNum > 0 || costoNoto) && (
            <dl aria-label={tr("Riepilogo della voce")} className="mr-auto flex flex-wrap items-baseline gap-x-4 gap-y-1 self-center text-sm">
              <div className="flex items-baseline gap-1">
                <dt className="text-xs text-muted-foreground">{speseGenerali > 0 ? tr("Costo pieno") : tr("Costo")}</dt>
                <dd className="font-medium tabular-nums">{costoNoto ? formatPrezzoUnitario(cpNum) : "—"}</dd>
              </div>
              <div className="flex items-baseline gap-1">
                <dt className="text-xs text-muted-foreground">{tr("Vendita")}</dt>
                <dd className="font-medium tabular-nums">{pvNum > 0 ? formatPrezzoUnitario(pvNum) : "—"}<span className="text-xs font-normal text-muted-foreground"> / {umLabel}</span></dd>
              </div>
              <div className="flex items-baseline gap-1">
                <dt className="text-xs text-muted-foreground">{tr("Margine")}</dt>
                <dd className={`font-semibold tabular-nums ${costoNoto && pvNum > 0 ? semMargine.text : ""}`}>
                  {costoNoto && pvNum > 0 ? `${marginePerc.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—"}
                </dd>
              </div>
            </dl>
          )}
          {blockReason && (
            <div id={idDi("blocco")} className="mr-auto flex items-start gap-1.5 self-center text-xs text-rose-600">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{blockReason}</span>
            </div>
          )}
          <Button variant="outline" disabled={saving} onClick={onClose}>{tr("Annulla")}</Button>
          <Button onClick={() => void handleSave()} disabled={saving || !!blockReason} aria-describedby={blockReason ? idDi("blocco") : undefined}>
            {saving ? tr("Salvataggio...") : tr("Salva")}
          </Button>
        </DialogFooter>
        {editing && confermaVendita !== null && (
          <AlertDialog open onOpenChange={v => { if (!v) setConfermaVendita(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tr("Confermi il nuovo prezzo di vendita?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {tr("La modifica aggiorna la voce in Manodopera e servizi per tutta l’azienda. Il nuovo prezzo verrà proposto nei prossimi preventivi. Il prezzo concordato con la ditta resta invariato.")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
                <strong className="break-words">{nome.trim()}</strong>
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <span>{tr("Vendita cliente")} / {umLabel}</span>
                  <span>{editing.prezzo_vendita ? formatPrezzoUnitario(editing.prezzo_vendita) : tr("Non impostato")} → <strong>{confermaVendita ? formatPrezzoUnitario(confermaVendita) : tr("Non impostato")}</strong></span>
                </div>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>{tr("Torna alla modifica")}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void handleSave(confermaVendita)}>{tr("Conferma e salva")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Standard Tariffe Picker Dialog ───────────────────────────────────────────
/**
 * Dialog di import catalogo standard. Offre due modalità d'uso:
 *   1. PRESET: card cliccabili che toggleano in blocco le tariffe del preset.
 *      L'admin clicca "Serramentista completo" e tutte le tariffe serramentista
 *      diventano pre-selezionate. Click di nuovo → si deselezionano.
 *   2. PICKER FINE: lista raggruppata per tipo con checkbox singole, per chi
 *      vuole scegliere una per una.
 * Le tariffe già esistenti (match per nome) sono disabilitate e non duplicabili.
 */
function StandardTariffeDialog({
  open, onClose, existing, companyId, onCreated, vertical,
}: {
  open: boolean; onClose: () => void; existing: Tariffa[];
  companyId: string; onCreated: () => void;
  /** Vertical dell'azienda — guida la pre-selezione del preset al first-run. */
  vertical: Vertical;
}) {
  const tr = useT();
  const existingNames = useMemo(
    () => new Set(existing.map((t) => t.nome.trim().toLowerCase())),
    [existing],
  );
  const isExistingName = (nome: string) => existingNames.has(nome.trim().toLowerCase());

  // Default: se l'azienda è "vuota", pre-seleziona il preset coerente col
  // vertical dell'azienda (caduta su "essenziale" se vertical non mappa a
  // niente di specifico — è il comportamento storico pre-FASE 1.2).
  const [selected, setSelected] = useState<Set<string>>(() => {
    if (existing.length === 0) {
      const presetId = getDefaultPresetForVerticalTariffe(vertical);
      const presetRows = STANDARD_TARIFFE
        .filter((d) => d.presets.includes(presetId))
        .map((d) => d.nome);
      return new Set(presetRows);
    }
    return new Set();
  });
  const [creating, setCreating] = useState(false);

  const toggle = (nome: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(nome)) next.delete(nome);
      else next.add(nome);
      return next;
    });
  };

  /** Toggle preset: se tutte le tariffe selezionabili del preset sono già
   *  selezionate → deseleziona le sole voci di quel preset; altrimenti aggiunge
   *  quelle mancanti (senza toccare il resto della selezione). */
  const togglePreset = (presetId: PresetId) => {
    const items = STANDARD_TARIFFE.filter((d) => d.presets.includes(presetId) && !isExistingName(d.nome));
    const allSelected = items.length > 0 && items.every((d) => selected.has(d.nome));
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const d of items) next.delete(d.nome);
      } else {
        for (const d of items) next.add(d.nome);
      }
      return next;
    });
  };

  /** Quante voci di questo preset sono attualmente selezionate (sul totale importabile). */
  const presetStats = (presetId: PresetId) => {
    const all = STANDARD_TARIFFE.filter((d) => d.presets.includes(presetId));
    const importabili = all.filter((d) => !isExistingName(d.nome));
    const sel = importabili.filter((d) => selected.has(d.nome)).length;
    return { total: all.length, importabili: importabili.length, selected: sel };
  };

  const selectAll = () =>
    setSelected(new Set(STANDARD_TARIFFE.filter((d) => !isExistingName(d.nome)).map((d) => d.nome)));
  const selectNone = () => setSelected(new Set());

  const toCreate = STANDARD_TARIFFE.filter((d) => selected.has(d.nome) && !isExistingName(d.nome));

  const handleCreate = async () => {
    if (toCreate.length === 0) {
      toast.info(tr("Nessuna voce selezionata"));
      return;
    }
    if (!companyId) {
      toast.error(tr("Azienda non disponibile"));
      return;
    }
    setCreating(true);
    try {
      const payload = toCreate.map((d) => {
        // Il campo `presets` è solo client-side — non lo mandiamo al DB.
        const { presets: _presets, ...rest } = d;
        return {
          ...rest,
          company_id: companyId,
          // Allineiamo anche il campo legacy `unita` al nuovo unita_fatturazione
          unita: d.unita_fatturazione ? legacyUnitaFrom(d.unita_fatturazione) : "pz",
          // Il costo nelle tre colonne, come il salvataggio della voce
          // (prima costo_default restava vuoto, 05/10/2026).
          prezzo_costo: d.costo_interno,
          costo_default: d.costo_interno,
          attivo: true,
        };
      });
      const { error } = await supabase.from("tariffe_aziendali").insert(payload as never);
      if (error) throw error;
      toast.success(tr("{n} voci create", { n: toCreate.length }));
      onCreated();
      onClose();
    } catch (err) {
      toast.error(testoErrore(err, tr("Voci non create.")));
    } finally {
      setCreating(false);
    }
  };

  // Raggruppa per tipo per la lista fine
  const groups = useMemo(() => {
    const g = new Map<string, TariffaSeed[]>();
    for (const d of STANDARD_TARIFFE) {
      const arr = g.get(d.tipo) ?? [];
      arr.push(d);
      g.set(d.tipo, arr);
    }
    // Ordina per ordine tipo definito in TIPO_DEFS
    const tipoOrder = TIPO_DEFS.map((t) => t.value as string);
    return [...g.entries()].sort(
      (a, b) => tipoOrder.indexOf(a[0]) - tipoOrder.indexOf(b[0]),
    );
  }, []);

  const importabiliCount = STANDARD_TARIFFE.filter((d) => !isExistingName(d.nome)).length;
  const giaPresentiCount = STANDARD_TARIFFE.length - importabiliCount;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tr("Catalogo manodopera e servizi standard")}</DialogTitle>
          <DialogDescription>
            {tr("Scegli un catalogo adatto al tuo mestiere per importare in blocco, oppure scegli le singole voci. Le voci già presenti (stesso nome) sono disabilitate.")}
            {giaPresentiCount > 0 && (
              <span className="ml-1 text-muted-foreground">{tr("({giaPresentiCount} di {n} già presenti)", { giaPresentiCount: String(giaPresentiCount ?? ""), n: STANDARD_TARIFFE.length })}</span>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* ─── CATALOGHI PRONTI ──────────────────────────────────────────── */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tr("Cataloghi pronti")}
          </h3>
          <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
            {PRESET_CATALOGHI.map((preset) => {
              const stats = presetStats(preset.id);
              const Icon = preset.icon;
              const fullySelected = stats.importabili > 0 && stats.selected === stats.importabili;
              const partially = stats.selected > 0 && stats.selected < stats.importabili;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => togglePreset(preset.id)}
                  aria-pressed={fullySelected}
                  disabled={stats.importabili === 0}
                  className={`text-left rounded-lg border p-3 transition-colors ${
                    fullySelected
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : partially
                        ? "border-primary/50 bg-primary/[0.02]"
                        : "hover:bg-muted/40"
                  } ${stats.importabili === 0 ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className={`rounded-md p-1.5 shrink-0 ${preset.iconClass}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{preset.nome}</span>
                        {fullySelected && (
                          <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                        {preset.descrizione}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">{tr("{coperte}/{totale} voci", { coperte: String(stats.importabili ?? ""), totale: String(stats.total ?? "") })}</Badge>
                        {stats.selected > 0 && (
                          <span className="text-primary font-medium">{tr("{n} selezionate", { n: String(stats.selected ?? "") })}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* ─── RIEPILOGO + AZIONI BULK ───────────────────────────────────── */}
        <div className="flex items-center justify-between py-2 border-t border-b">
          <div className="text-sm">
            <span className="font-semibold">{toCreate.length}</span>
            <span className="text-muted-foreground"> {tr("voci da importare")}</span>
            <span className="text-muted-foreground text-xs ml-2">{tr("(su {importabiliCount} disponibili)", { importabiliCount: String(importabiliCount ?? "") })}</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={selectAll} disabled={importabiliCount === 0}>
              {tr("Seleziona tutte")}
            </Button>
            <Button size="sm" variant="ghost" onClick={selectNone} disabled={selected.size === 0}>
              {tr("Azzera")}
            </Button>
          </div>
        </div>

        {/* ─── LISTA FINE PER TIPO ───────────────────────────────────────── */}
        <div className="space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tr("Tutte le voci")}
          </h3>
          {groups.map(([tipo, items]) => (
            <div key={tipo}>
              <div className="flex items-center gap-2 mb-2">
                <span className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${tipoBadgeClass(tipo)}`}>
                  {tr(tipoLabel(tipo))}
                </span>
                <span className="text-xs text-muted-foreground">{tr("{n} voci", { n: items.length })}</span>
              </div>
              <div className="space-y-1">
                {items.map((d) => {
                  const alreadyExists = isExistingName(d.nome);
                  const isChecked = selected.has(d.nome);
                  return (
                    <label
                      key={d.nome}
                      className={`flex items-start gap-3 rounded-md border p-2.5 ${
                        alreadyExists ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:bg-muted/30"
                      } ${isChecked && !alreadyExists ? "border-primary/40 bg-primary/[0.02]" : ""}`}
                    >
                      <Checkbox
                        checked={isChecked && !alreadyExists}
                        disabled={alreadyExists}
                        onCheckedChange={() => !alreadyExists && toggle(d.nome)}
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm">{d.nome}</span>
                          {alreadyExists && (
                            <Badge variant="secondary" className="text-xs">{tr("Già presente")}</Badge>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {d.unita_fatturazione ?? d.unita} · {formatCurrency(d.prezzo_vendita ?? 0)}
                            {d.costo_interno != null && (
                              <span className="ml-1 text-muted-foreground/70">{tr("(costo {costo_interno})", { costo_interno: formatCurrency(d.costo_interno) })}</span>
                            )}
                          </span>
                        </div>
                        {d.descrizione && (
                          <div className="text-xs text-muted-foreground mt-0.5">{d.descrizione}</div>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {d.presets.map((p) => (
                            <Badge key={p} variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                              {PRESET_CATALOGHI.find((x) => x.id === p)?.nome ?? p}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr("Annulla")}</Button>
          <Button onClick={handleCreate} disabled={creating || toCreate.length === 0}>
            {creating ? tr("Creazione...") : tr("Crea {n} voci", { n: toCreate.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Filtri che si ripiegano da telefono ──────────────────────────────────────
/**
 * I filtri oltre alla ricerca. Sul computo stanno in riga con la ricerca (nessun cambiamento); da telefono, chiusi sotto
 * «Filtri»: cinque campi uno sopra l'altro portavano la prima voce oltre metà schermo. Quanti ne sono attivi lo dice la
 * scritta, e ogni filtro attivo ha comunque il suo cartellino sotto la barra.
 */
function FiltriRipiegabili({ daTelefono, attivi, children }: { daTelefono: boolean; attivi: number; children: ReactNode }) {
  const t = useT();
  if (!daTelefono) return <>{children}</>;
  return (
    <details className="group rounded-md border bg-background">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span>{t("Filtri")}{attivi > 0 ? ` (${attivi})` : ""}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-2 border-t p-2">{children}</div>
    </details>
  );
}

// ─── Pezzi di una voce: gli stessi nella tabella e nella scheda da telefono ───
/**
 * L'interruttore «attiva / archiviata». Ha un nome per chi usa il lettore di schermo: «Archivia Posa finestra».
 * `aDito`: nella scheda da telefono l'area che si tocca arriva a 44 px d'altezza (l'interruttore ne è alto 24).
 */
function InterruttoreStato({
  t, isAdmin, onToggleAttivo, aDito = false,
}: { t: Tariffa; isAdmin: boolean; onToggleAttivo: (t: Tariffa) => void; aDito?: boolean }) {
  const tr = useT();
  const isAttivo = t.attivo !== false;
  const nomeInterruttore = isAdmin
    ? (isAttivo ? tr("Archivia {nome}", { nome: t.nome }) : tr("Riattiva {nome}", { nome: t.nome }))
    : (isAttivo ? tr("{nome}: attiva", { nome: t.nome }) : tr("{nome}: archiviata", { nome: t.nome }));
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center">
            <Switch
              checked={isAttivo}
              disabled={!isAdmin}
              aria-label={nomeInterruttore}
              onCheckedChange={() => onToggleAttivo(t)}
              className={aDito ? "relative before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-['']" : undefined}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>
          {!isAdmin ? (isAttivo ? tr("Attiva") : tr("Archiviata")) : isAttivo ? tr("Archivia voce") : tr("Riattiva voce")}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Il menu ⋮ di una voce. Chi può solo consultare ha soltanto «Dove è usata». */
function AzioniVoce({
  t, isAdmin, onEdit, onDelete, onToggleAttivo, onDuplica, onShowUsage, onAnalisi,
}: {
  t: Tariffa; isAdmin: boolean;
  onEdit: (t: Tariffa) => void; onDelete: (id: string) => void; onToggleAttivo: (t: Tariffa) => void;
  onDuplica: (t: Tariffa) => void; onShowUsage: (t: Tariffa) => void; onAnalisi: (t: Tariffa) => void;
}) {
  const tr = useT();
  const isAttivo = t.attivo !== false;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Azioni per {nome}", { nome: String(t.nome ?? "") })}>
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {isAdmin && (
          <>
            <DropdownMenuItem onClick={() => onEdit(t)}>
              <Pencil className="h-4 w-4 mr-2" />{tr("Modifica")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onDuplica(t)}>
              <Copy className="h-4 w-4 mr-2" />{tr("Duplica")}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onClick={() => onShowUsage(t)}>
          <Link2 className="h-4 w-4 mr-2" />{tr("Dove è usata")}
        </DropdownMenuItem>
        {isAdmin && (
          <>
            <DropdownMenuItem onClick={() => onAnalisi(t)}>
              <Calculator className="h-4 w-4 mr-2" />{tr("Analisi prezzo")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onToggleAttivo(t)}>
              {isAttivo ? (
                <><Archive className="h-4 w-4 mr-2" />{tr("Archivia")}</>
              ) : (
                <><RotateCcw className="h-4 w-4 mr-2" />{tr("Riattiva")}</>
              )}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => onDelete(t.id)}
            >
              <Trash2 className="h-4 w-4 mr-2" />{tr("Elimina")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Nome, codice e cartellini di una voce. Nella tabella una riga sola per il nome e una per i cartellini (tagliati se
 * lunghi); nella scheda da telefono vanno a capo.
 */
function NomeVoce({
  t, squadraName, aCapo = false,
}: { t: Tariffa; squadraName?: Record<string, string>; aCapo?: boolean }) {
  const tr = useT();
  return (
    <>
      <div className={`flex min-w-0 gap-1.5 font-medium ${aCapo ? "flex-wrap items-center gap-y-0.5" : "items-center"}`}>
        {t.codice && (
          <Badge variant="outline" title={t.codice} className="h-4 max-w-32 shrink-0 truncate px-1.5 font-mono text-[10px] font-normal">
            {t.codice}
          </Badge>
        )}
        <span className={aCapo ? "min-w-0 break-words" : "truncate"} title={t.nome}>{t.nome}</span>
        {lavorazioneStandardDaCompletare(t) && (
          <Badge variant="secondary" title={tr("Base standard senza prezzo: non è attiva nei preventivi.")} className="shrink-0 text-[10px]">{tr("Da completare")}</Badge>
        )}
      </div>
      <div className={`mt-0.5 flex min-w-0 gap-1.5 ${aCapo ? "flex-wrap items-center" : "items-center"}`}>
        <span className={`inline-flex h-4 shrink-0 items-center rounded px-1.5 text-[10px] font-medium ${tipoBadgeClass(t.tipo)}`}>
          {tr(tipoLabel(t.tipo))}
        </span>
        {t.external_team_id ? (
          <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px] font-normal">
            {squadraName?.[t.external_team_id] ?? tr("Squadra")}
          </Badge>
        ) : t.subappaltatore_id ? (
          <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px] font-normal">
            {tr("Voce di un subappaltatore")}
          </Badge>
        ) : null}
        {t.vertical_associato && (
          <Badge variant="outline" className="h-4 shrink-0 px-1.5 text-[10px] font-normal">
            {t.vertical_associato}
          </Badge>
        )}
        <Badge variant="outline" className="h-4 shrink-0 px-1.5 text-[10px] font-normal">{tr(GRUPPI_LAVORAZIONE.find(g => g.id === gruppoLavorazione(t))?.nome ?? "")}</Badge>
        {capitoloDellaTariffa(t) && (
          <Badge
            variant="outline"
            title={listinoModuloDellaTariffa(t)
              ? `${tr("Compare nel preventivo {area}", { area: tr(LISTINI_MODULO[listinoModuloDellaTariffa(t)!.modulo].nome) })} · ${capitoloDellaTariffa(t)}`
              : `${t.fonte ?? tr("Prezziario")} · ${capitoloDellaTariffa(t)}`}
            className="h-4 max-w-52 shrink-0 truncate px-1.5 text-[10px] font-normal"
          >
            {capitoloDellaTariffa(t)}
          </Badge>
        )}
        {t.tipo === "tiro_piano" && t.prezzo_piano_aggiuntivo != null && (
          <span className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground">
            +{formatCurrency(t.prezzo_piano_aggiuntivo)}{tr("/piano oltre il")} {t.piano_base ?? 1}°
          </span>
        )}
        {t.descrizione && (
          <span className={`min-w-0 text-xs text-muted-foreground ${aCapo ? "break-words" : "truncate"}`} title={t.descrizione}>
            {t.descrizione}
          </span>
        )}
      </div>
    </>
  );
}

/** L'unità di una voce come si legge nella scheda da telefono, dove c'è posto: «a corpo», non «a_corpo». */
function unitaDellaVoce(t: Tariffa): string {
  // Voce portata da un listino lavorazioni: l'unità scritta lì («m²», «100 kg»), finché non la si cambia.
  const daListino = listinoModuloDellaTariffa(t)?.unita;
  if (daListino) return daListino;
  const unita = unitaTariffa(t, "");
  if (!unita) return "—";
  return UM_FATTURAZIONE.find((u) => u.value === unita)?.label ?? unita;
}

/** L'area di lavoro di una voce, col nome che si legge nel filtro («Ristrutturazioni»), o null se è di tutte. */
function areaDellaVoce(t: Tariffa): string | null {
  const chiave = areaDiVerticale(t.vertical_associato);
  return chiave ? nomeArea(chiave) : null;
}

/** Chi esegue la voce, quando non è l'azienda: la squadra esterna o il subappaltatore. */
function esecutoreDellaVoce(t: Tariffa, squadraName: Record<string, string> | undefined, tr: (s: string) => string): string | null {
  if (t.external_team_id) return squadraName?.[t.external_team_id] ?? tr("Squadra");
  if (t.subappaltatore_id) return tr("Subappaltatore");
  return null;
}

/** Una cella di testo su una riga sola: quello che non ci sta si legge passandoci sopra. */
function CellaTesto({ testo, className = "" }: { testo: string | null | undefined; className?: string }) {
  if (!testo) return <span className="text-muted-foreground/60">—</span>;
  return <span className={`block truncate ${className}`} title={testo}>{testo}</span>;
}

/** Come è stato calcolato il costo di una voce («Costo diretto», «Squadra interna», «Subappalto»). */
function modalitaCostoVoce(t: Tariffa, costo: number): string {
  const config = leggiCostoLavorazione(t.custom_field_values);
  return MODALITA_COSTO_LABEL[costoLavorazioneModificato(config, costo) ? "manuale" : config.modalita];
}

/** Il margine con il suo pallino: il colore dice poco a chi non vede, quindi c'è anche la parola (per il lettore di schermo). */
function MargineConSemaforo({ margine, sem }: { margine: number; sem: ReturnType<typeof margineSemaforo> }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center justify-end gap-1.5">
            <span className={`h-2 w-2 rounded-full shrink-0 ${sem.dot}`} aria-hidden />
            <span className={`text-sm font-semibold tabular-nums ${sem.text}`}>
              {margine.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
            </span>
            <span className="sr-only">{sem.label}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{sem.label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function NessunaVoceTrovata({ isAdmin }: { isAdmin: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-2 text-muted-foreground">
      <Layers3 className="h-8 w-8 opacity-40" aria-hidden />
      <p className="text-sm">{t("Nessuna voce trovata.")}</p>
      <p className="text-xs">{isAdmin ? t("Prova a cambiare filtro o crea una nuova voce.") : t("Prova a cambiare filtro.")}</p>
    </div>
  );
}

// ─── TariffeTable ────────────────────────────────────────────────────────────
function TariffeTable({
  items, isAdmin, soglia, selectedIds, onToggleSelect, onToggleSelectAll,
  onEdit, onDelete, onToggleAttivo, onDuplica, onShowUsage, onAnalisi, squadraName,
}: {
  items: Tariffa[];
  /** id squadra → nome, per il badge "listino di chi". */
  squadraName?: Record<string, string>;
  /** Amministratore o permesso di modificare il listino: vede costi e margini
   *  e modifica le voci. Chi ha solo il permesso di vederlo le consulta: il
   *  database gli rifiuterebbe ogni modifica (dal 26/09/2026). */
  isAdmin: boolean;
  /** Margine minimo delle commesse (Approvazioni) per il semaforo. */
  soglia: number;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (ids: string[], checked: boolean) => void;
  onEdit: (t: Tariffa) => void;
  onDelete: (id: string) => void;
  onToggleAttivo: (t: Tariffa) => void;
  onDuplica: (t: Tariffa) => void;
  onShowUsage: (t: Tariffa) => void;
  onAnalisi: (t: Tariffa) => void;
}) {
  const tr = useT();
  const isMobile = useIsMobile();
  const sg = useSpeseGenerali();
  // Accessori per il sort ("tipo" è ordinabile dai tab gruppo, non serve qui)
  const accessors = useMemo(() => ({
    nome: (t: Tariffa) => t.nome.toLowerCase(),
    unita: (t: Tariffa) => unitaTariffa(t, ""),
    prezzo_vendita: (t: Tariffa) => t.prezzo_vendita ?? 0,
    costo: (t: Tariffa) => costoTariffa(t) ?? 0,
    margine: (t: Tariffa) => {
      const pv = t.prezzo_vendita ?? 0;
      const pc = costoTariffaConosciuto(t);
      return pv > 0 && pc != null ? calcMargine(pv, pc, sg) : -Infinity;
    },
    attivo: (t: Tariffa) => (t.attivo !== false ? 1 : 0),
    codice: (t: Tariffa) => (t.codice ?? "").toLowerCase(),
    tipo: (t: Tariffa) => tipoLabel(t.tipo).toLowerCase(),
    area: (t: Tariffa) => (areaDellaVoce(t) ?? "").toLowerCase(),
    gruppo: (t: Tariffa) => (GRUPPI_LAVORAZIONE.find(g => g.id === gruppoLavorazione(t))?.nome ?? "").toLowerCase(),
    capitolo: (t: Tariffa) => (capitoloDellaTariffa(t) ?? "").toLowerCase(),
    esecutore: (t: Tariffa) => (esecutoreDellaVoce(t, squadraName, (x) => x) ?? "").toLowerCase(),
  }), [sg, squadraName]);

  const { sortConfig, toggleSort, sortedItems } = useTableSort(items, accessors);

  // Le colonne che nessuna voce usa non si mostrano: niente colonne di soli trattini.
  const conCodice = items.some((t) => !!t.codice);
  const conEsecutore = items.some((t) => !!t.external_team_id || !!t.subappaltatore_id);
  const conCapitolo = items.some((t) => !!capitoloDellaTariffa(t));
  const colCount = 9 + (isAdmin ? 3 : 0) + (conCodice ? 1 : 0) + (conEsecutore ? 1 : 0) + (conCapitolo ? 1 : 0);
  const visibleIds = sortedItems.map((t) => t.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someSelected = visibleIds.some((id) => selectedIds.has(id));
  const headerChecked: boolean | "indeterminate" = allSelected ? true : someSelected ? "indeterminate" : false;

  /** Tutta la riga apre Modifica — tranne i controlli veri (switch, menu, checkbox). */
  const rowClick = (t: Tariffa) => (e: React.MouseEvent) => {
    if (!isAdmin) return;
    const el = e.target as HTMLElement;
    if (el.closest('button, a, input, [role="checkbox"], [role="switch"], [role="menu"], [role="menuitem"]')) return;
    onEdit(t);
  };

  const azioni = { onEdit, onDelete, onToggleAttivo, onDuplica, onShowUsage, onAnalisi };

  // Da telefono (sotto i 768 px) una tabella da 820 px obbligava a scorrere di lato per leggere il prezzo: ogni voce
  // diventa una scheda, con nome, prezzo, costo e margine uno sotto l'altro. Le colonne si ordinano dal computer.
  if (isMobile) {
    return (
      <div className="space-y-2">
        {isAdmin && sortedItems.length > 0 && (
          <label className="flex min-h-11 items-center gap-3 px-1 text-sm text-muted-foreground">
            <Checkbox
              checked={headerChecked}
              onCheckedChange={(v) => onToggleSelectAll(visibleIds, v === true)}
            />
            {tr("Seleziona tutte le voci visibili")}
          </label>
        )}
        <ul className="divide-y rounded-md border" aria-label={tr("Elenco delle voci")}>
          {sortedItems.length === 0 ? (
            <li className="px-3 py-10 text-center"><NessunaVoceTrovata isAdmin={isAdmin} /></li>
          ) : sortedItems.map((t) => {
            const pv = t.prezzo_vendita ?? 0;
            const costoNoto = costoTariffaConosciuto(t);
            const pc = costoNoto ?? 0;
            const hasBoth = pv > 0 && costoNoto != null;
            const margine = calcMargine(pv, pc, sg);
            const sem = margineSemaforo(hasBoth ? margine : null, soglia);
            const isAttivo = t.attivo !== false;
            const isSelected = selectedIds.has(t.id);
            return (
              <li
                key={t.id}
                data-state={isSelected ? "selected" : undefined}
                onClick={rowClick(t)}
                className={`flex items-start gap-2 p-3 data-[state=selected]:bg-muted ${isAdmin ? "cursor-pointer" : ""} ${!isAttivo ? "opacity-60" : ""}`}
              >
                {isAdmin && (
                  // la casella è alta 16 px: l'area che si tocca arriva a 44
                  <Checkbox
                    className="relative mt-1 shrink-0 before:absolute before:-inset-3.5 before:content-['']"
                    checked={isSelected}
                    onCheckedChange={() => onToggleSelect(t.id)}
                    aria-label={tr("Seleziona {nome}", { nome: String(t.nome ?? "") })}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <NomeVoce t={t} squadraName={squadraName} aCapo />
                  <dl className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
                    <div className="flex items-baseline gap-1">
                      <dt className="text-xs text-muted-foreground">{tr("Vendita")}</dt>
                      <dd className="font-medium tabular-nums">
                        {pv ? formatPrezzoUnitario(pv) : <span className="text-muted-foreground">—</span>}
                        <span className="text-xs font-normal text-muted-foreground"> / {unitaDellaVoce(t)}</span>
                      </dd>
                    </div>
                    {isAdmin && (
                      <div className="flex items-baseline gap-1">
                        <dt className="text-xs text-muted-foreground">{tr("Costo")}</dt>
                        <dd className="tabular-nums">
                          {costoNoto != null ? formatPrezzoUnitario(pc) : <span className="text-muted-foreground">—</span>}
                          {pc > 0 && <span className="text-xs text-muted-foreground"> · {modalitaCostoVoce(t, pc)}</span>}
                        </dd>
                      </div>
                    )}
                    {isAdmin && (
                      <div className="flex items-baseline gap-1">
                        <dt className="text-xs text-muted-foreground">{tr("Margine")}</dt>
                        <dd>{hasBoth ? <MargineConSemaforo margine={margine} sem={sem} /> : <span className="text-muted-foreground">—</span>}<RicaricoVoce t={t} pv={pv} pc={costoNoto} sg={sg} /></dd>
                      </div>
                    )}
                  </dl>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <InterruttoreStato t={t} isAdmin={isAdmin} onToggleAttivo={onToggleAttivo} aDito />
                  <AzioniVoce t={t} isAdmin={isAdmin} {...azioni} />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  // Una voce, una riga: ogni informazione nella sua colonna, come in un foglio di calcolo.
  // Il nome ha la larghezza che resta (almeno 260 px); quello che non ci sta si legge passandoci sopra.
  const larghezzaMinima = 36 + 52 + 260 + 96 + 112 + 140 + 56 + 92 + 44 + (isAdmin ? 92 + 84 + 104 : 0)
    + (conCodice ? 104 : 0) + (conEsecutore ? 124 : 0) + (conCapitolo ? 168 : 0);
  const testa = (column: string, label: string, className: string) => (
    <SortableTableHead column={column} label={label} sortConfig={sortConfig} onSort={toggleSort} className={className} />
  );
  return (
    <div className="rounded-md border overflow-x-auto">
      <Table
        className="table-fixed text-[13px] [&_thead_th]:h-9 [&_thead_th]:px-2 [&_thead_th]:text-xs [&_thead_th]:whitespace-nowrap [&_tbody_td]:px-2 [&_tbody_td]:py-1.5"
        style={{ minWidth: larghezzaMinima }}
      >
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow>
            <TableHead className="w-[36px]">
              {isAdmin && (
                <Checkbox
                  checked={headerChecked}
                  onCheckedChange={(v) => onToggleSelectAll(visibleIds, v === true)}
                  aria-label={tr("Seleziona tutte le voci visibili")}
                />
              )}
            </TableHead>
            {testa("attivo", tr("Stato"), "w-[52px]")}
            {conCodice && testa("codice", tr("Codice"), "w-[104px]")}
            {testa("nome", tr("Nome"), "")}
            {testa("tipo", tr("Tipo"), "w-[96px]")}
            {testa("area", tr("Area"), "w-[112px]")}
            {testa("gruppo", tr("Gruppo"), "w-[140px]")}
            {conCapitolo && testa("capitolo", tr("Capitolo"), "w-[168px]")}
            {conEsecutore && testa("esecutore", tr("Chi la esegue"), "w-[124px]")}
            {testa("unita", "UM", "w-[56px]")}
            {testa("prezzo_vendita", tr("Vendita"), "text-right w-[92px]")}
            {isAdmin && testa("costo", tr("Costo"), "text-right w-[92px]")}
            {isAdmin && testa("margine", tr("Margine"), "text-right w-[84px]")}
            {isAdmin && <TableHead className="w-[104px] text-right">{tr("Ricarico")}</TableHead>}
            <TableHead className="w-[44px]"><span className="sr-only">{tr("Azioni")}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedItems.length === 0 ? (
            <TableRow>
              <TableCell colSpan={colCount} className="text-center py-10">
                <NessunaVoceTrovata isAdmin={isAdmin} />
              </TableCell>
            </TableRow>
          ) : sortedItems.map((t) => {
            const pv = t.prezzo_vendita ?? 0;
            const costoNoto = costoTariffaConosciuto(t);
            const pc = costoNoto ?? 0;
            const hasBoth = pv > 0 && costoNoto != null;
            const margine = calcMargine(pv, pc, sg);
            const sem = margineSemaforo(hasBoth ? margine : null, soglia);
            const isAttivo = t.attivo !== false;
            const isSelected = selectedIds.has(t.id);
            const modulo = listinoModuloDellaTariffa(t);
            const capitolo = capitoloDellaTariffa(t);
            const titoloNome = [t.nome, t.descrizione,
              t.tipo === "tiro_piano" && t.prezzo_piano_aggiuntivo != null
                ? `+${formatCurrency(t.prezzo_piano_aggiuntivo)}${tr("/piano oltre il")} ${t.piano_base ?? 1}°` : null,
            ].filter(Boolean).join("\n");
            return (
              <TableRow
                key={t.id}
                data-state={isSelected ? "selected" : undefined}
                onClick={rowClick(t)}
                className={`${isAdmin ? "cursor-pointer" : ""} ${!isAttivo ? "opacity-60" : ""}`}
              >
                <TableCell>
                  {isAdmin && (
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => onToggleSelect(t.id)}
                      aria-label={tr("Seleziona {nome}", { nome: String(t.nome ?? "") })}
                    />
                  )}
                </TableCell>
                <TableCell>
                  <InterruttoreStato t={t} isAdmin={isAdmin} onToggleAttivo={onToggleAttivo} />
                </TableCell>
                {conCodice && (
                  <TableCell><CellaTesto testo={t.codice} className="font-mono text-xs text-muted-foreground" /></TableCell>
                )}
                <TableCell>
                  <div className="flex min-w-0 items-center gap-1.5" title={titoloNome}>
                    <span className="truncate font-medium">{t.nome}</span>
                    {lavorazioneStandardDaCompletare(t) && (
                      <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px]">{tr("Da completare")}</Badge>
                    )}
                    {t.descrizione && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{t.descrizione}</span>}
                  </div>
                </TableCell>
                <TableCell>
                  <span className={`inline-flex max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${tipoBadgeClass(t.tipo)}`}>{tr(tipoLabel(t.tipo))}</span>
                </TableCell>
                <TableCell><CellaTesto testo={areaDellaVoce(t) ?? tr("Tutte")} className={areaDellaVoce(t) ? "" : "text-muted-foreground"} /></TableCell>
                <TableCell><CellaTesto testo={tr(GRUPPI_LAVORAZIONE.find(g => g.id === gruppoLavorazione(t))?.nome ?? "")} /></TableCell>
                {conCapitolo && (
                  <TableCell>
                    {capitolo ? (
                      <span
                        className="block truncate"
                        title={modulo
                          ? `${tr("Compare nel preventivo {area}", { area: tr(LISTINI_MODULO[modulo.modulo].nome) })} · ${capitolo}`
                          : `${t.fonte ?? tr("Prezziario")} · ${capitolo}`}
                      >
                        {capitolo}
                      </span>
                    ) : <span className="text-muted-foreground/60">—</span>}
                  </TableCell>
                )}
                {conEsecutore && <TableCell><CellaTesto testo={esecutoreDellaVoce(t, squadraName, tr)} /></TableCell>}
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  <CellaTesto testo={unitaDellaVoce(t)} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                  {pv ? formatPrezzoUnitario(pv) : <span className="text-muted-foreground/60">—</span>}
                </TableCell>
                {isAdmin && (
                  <TableCell className="whitespace-nowrap text-right tabular-nums" title={costoNoto != null ? modalitaCostoVoce(t, pc) : undefined}>
                    {costoNoto != null ? formatPrezzoUnitario(pc) : <span className="text-muted-foreground/60">—</span>}
                  </TableCell>
                )}
                {isAdmin && (
                  <TableCell className="whitespace-nowrap text-right">
                    {hasBoth ? <MargineConSemaforo margine={margine} sem={sem} /> : <span className="text-muted-foreground/60">—</span>}
                  </TableCell>
                )}
                {isAdmin && (
                  <TableCell className="text-right">
                    <RicaricoVoce t={t} pv={pv} pc={costoNoto} sg={sg} inRiga />
                  </TableCell>
                )}
                <TableCell className="text-right">
                  <AzioniVoce t={t} isAdmin={isAdmin} {...azioni} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
type StatoFilter = "all" | "attive" | "archiviate" | "standard";
type VerticalFilter = FiltroAreaTariffe;
/** Filtro per redditività (solo admin): tutte / sotto la soglia minima / in perdita. */
type MargineFilter = "all" | "sotto-soglia" | "perdita" | "senza-costo" | "senza-prezzo" | "dal-costo" | "prezzo-libero" | "da-aggiornare";

function useRisorseVoce(companyId: string | undefined, dialogOpen: boolean, isAdmin: boolean) {
  const permissions = usePermissions();
  // Squadre/subappaltatori: servono per il filtro, il badge in tabella e il
  // select nel form ("ogni squadra col suo listino").
  const { data: squadre = [] } = useQuery({
    queryKey: ["external-teams-tariffe", companyId],
    enabled: !!companyId,
    staleTime: 300_000,
    queryFn: async (): Promise<Array<{ id: string; name: string | null }>> => {
      const { data } = await supabase
        .from("external_teams")
        .select("id, name")
        .eq("company_id", companyId!)
        .order("name");
      return data ?? [];
    },
  });
  const { data: dipendenti = [], isError: erroreDipendenti } = useQuery({
    queryKey: ["dipendenti-costo-lavorazione", companyId],
    enabled: !!companyId && dialogOpen && isAdmin && permissions.canViewEmployees && permissions.canViewCosts,
    staleTime: 60_000,
    queryFn: async () => {
      const data = await loadCatalogPages<DipendenteCostoLavorazione & { gross_salary?: number | null; monthly_hours?: number | null; inps_rate?: number | null; profilo_costo?: string | null; role_type?: string | null; qualifica?: string | null; area?: string | null }>((from, to) => supabase.from("employees")
        .select("id, first_name, last_name, costo_orario, gross_salary, monthly_hours, inps_rate, profilo_costo, role_type, qualifica, area").eq("company_id", companyId!).eq("is_active", true).order("last_name").order("id").range(from, to));
      const parametri = await leggiParametriCosto(companyId!);
      return data.map((d) => dipendentePerCostoLavorazione(d, parametri));
    },
  });

  return { squadre, dipendenti, erroreDipendenti };
}

/** Stesso editor, stessa tariffa aziendale e stessi permessi anche dalla pagina della ditta. */
export function ModificaVoceDitta({ voce, companyId, onClose, onSaved }: {
  voce: Tariffa; companyId: string; onClose: () => void; onSaved: () => void;
}) {
  const tr = useT();
  const azioni = useListinoAuthorization();
  const permessi = usePermissions();
  const abilitato = voce.company_id === companyId && azioni.read && azioni.modifica &&
    permessi.canViewCosts && permessi.canEditSettingsPricing && !permessi.solaLettura;
  const risorse = useRisorseVoce(companyId, true, abilitato);
  const { data: regole } = useRegolePrezzo(companyId);
  const { data: confronto } = useCostoUfficiale(companyId, abilitato);
  if (azioni.loading) return <p role="status">{tr("Caricamento…")}</p>;
  if (!abilitato) return <p role="alert">{tr("Non hai il permesso di modificare questa voce.")} <Button onClick={onClose}>{tr("Chiudi")}</Button></p>;
  return <TariffaDialog open editing={voce} companyId={companyId} isAdmin currentVertical={null}
    {...risorse} dipendenti={permessi.canViewEmployees ? risorse.dipendenti : []}
    sogliaMinima={regole?.margineMinimoPct} speseGenerali={regole?.speseGeneraliPct}
    ricaricoObiettivo={regole?.ricaricoObiettivoPct} regolePronte={!!regole}
    costoUfficiale={confronto?.ufficiale} mancaProvincia={confronto?.mancaProvincia}
    onSaved={onSaved} onClose={onClose} />;
}

export default function SettingsTariffe() {
  const tr = useT();
  const { effectiveCompany, role } = useAuth();
  const { vertical: currentVertical } = useVertical();
  const permissions = usePermissions();
  // 13/7/2026: la pagina rispetta il permesso Impostazioni dedicato (prima solo ruolo admin,
  // e il toggle dato dall'admin non apriva nulla). Modifica ⇒ tutte le azioni; Visualizza ⇒ accesso.
  // Le azioni di «Listino e prezzi»: un «nega» toglie la pagina (consultare) o le modifiche.
  const azioniListino = useListinoAuthorization();
  const isAdmin = (role === "company_admin" || role === "super_admin" || permissions.canEditSettingsPricing) && azioniListino.modifica;
  const canView = (isAdmin || permissions.canViewSettingsPricing || role === "company_admin" || role === "super_admin" || permissions.canEditSettingsPricing) && azioniListino.read;
  const companyId = effectiveCompany?.id as string | undefined;
  const { data: confrontoCosto } = useCostoUfficiale(companyId, isAdmin);
  const queryClient = useQueryClient();

  // «Margine minimo delle commesse» di Approvazioni (#40): editor, riepilogo,
  // tabella e filtro redditività condividono la stessa soglia.
  // Fallback sicuro ai default anche se la tabella non è ancora applicata.
  // Margine minimo, obiettivo e spese generali da «Prezzo e margini», come il
  // preventivo. Prima qui valeva la soglia di «Approvazioni» (un'altra
  // impostazione con lo stesso nome), e le spese generali non c'erano.
  const { data: regole } = useRegolePrezzo(companyId);
  // senza le regole lette, ogni prezzo «dal costo» si farebbe con spese generali 0%:
  // i conteggi «da aggiornare» e le scritture aspettano
  const soglia = regole?.margineMinimoPct ?? 15;
  const speseGenerali = regole?.speseGeneraliPct ?? 0;

  const [activeGroup, setActiveGroup] = useState<TipoDef["group"] | "all">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Tariffa | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [standardOpen, setStandardOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importRegionaleOpen, setImportRegionaleOpen] = useState(false);
  const [search, setSearch] = useState("");
  // ?area=ristrutturazione arriva dal listino lavorazioni del modulo («Apri in Manodopera e servizi»).
  const [verticalFilter, setVerticalFilter] = useState<VerticalFilter>(() => {
    const area = new URLSearchParams(window.location.search).get("area");
    return area ? (`area:${area}` as VerticalFilter) : "all";
  });
  const [statoFilter, setStatoFilter] = useState<StatoFilter>("attive");
  /** Filtro listino: "tutte" | "generico" | id squadra. */
  const [squadraFilter, setSquadraFilter] = useState<string>("tutte");
  const [margineFilter, setMargineFilter] = useState<MargineFilter>("all");
  const [lavorazioneFilter, setLavorazioneFilter] = useState<GruppoLavorazione | "all">("all");
  const [categoriaRegionaleFilter, setCategoriaRegionaleFilter] = useState("all");
  const [usageTariffa, setUsageTariffa] = useState<Tariffa | null>(null);
  const [analisiTariffa, setAnalisiTariffa] = useState<Tariffa | null>(null);
  // Selezione multipla per azioni in blocco
  const [selezioneTabella, setSelezioneTabella] = useState<{ ambito: string; dati: Tariffa[]; ids: Set<string> }>({ ambito: "", dati: EMPTY_TARIFFE, ids: EMPTY_SELECTED_IDS });
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [priceAdjustOpen, setPriceAdjustOpen] = useState(false);
  // «Applica ricarico» sulle selezionate, o «Ricalcola dai costi» su tutte
  const [prezzoDalCosto, setPrezzoDalCosto] = useState<{ modo: ModoPrezzoDalCosto; items: Tariffa[] } | null>(null);
  const daTelefono = useIsMobile();

  // Una sola fila di schede (Manodopera e servizi | Impianti | Interventi | Prezzi di manutenzione), sincronizzata su ?tab.
  // La pagina "Listino Manutenzione" è stata accorpata qui: ?tab=manutenzione (l'indirizzo di prima) apre gli impianti.
  const [urlParams, setUrlParams] = useSearchParams();
  const [slotAzioni, setSlotAzioni] = useState<HTMLDivElement | null>(null);
  const scheda = schedaDaParametro(urlParams.get("tab"));
  const setScheda = (v: string) => {
    const nuova = schedaDaParametro(v);
    const next = new URLSearchParams(urlParams);
    const parametro = parametroDaScheda(nuova);
    if (parametro) next.set("tab", parametro);
    else next.delete("tab");
    setUrlParams(next, { replace: true });
  };

  // `= EMPTY_TARIFFE` e non `= []`: un array nuovo a ogni render faceva ripartire a vuoto la selezione (l'effect qui sotto)
  // di continuo finché il listino si caricava: la pagina girava a vuoto, e in prova non finiva mai di disegnarsi.
  const { data: tariffe = EMPTY_TARIFFE, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["tariffe-aziendali-full", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      return loadCatalogPages<Tariffa>(async (from, to) => {
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .select("id, company_id, nome, descrizione, tipo, unita, unita_fatturazione, prezzo_vendita, prezzo_costo, costo_interno, costo_default, vertical_associato, piano_base, prezzo_piano_aggiuntivo, attivo, external_team_id, subappaltatore_id, codice, fonte, incidenza_manodopera_pct, custom_field_values, prezzo_modo, ricarico_pct")
        .eq("company_id", companyId)
        .order("nome").order("id").range(from, to);
        return { data: data as unknown as Tariffa[], error };
      });
    },
  });

  // La selezione vale solo per questi filtri e questi dati: cambiandoli si
  // azzera subito, senza un effect che provochi un secondo rendering.
  const ambitoSelezione = JSON.stringify([companyId, activeGroup, search, statoFilter, verticalFilter, margineFilter, lavorazioneFilter, categoriaRegionaleFilter, squadraFilter]);
  const selectedIds = selezioneTabella.ambito === ambitoSelezione && selezioneTabella.dati === tariffe ? selezioneTabella.ids : EMPTY_SELECTED_IDS;
  const setSelectedIds = (valore: Set<string> | ((prima: Set<string>) => Set<string>)) => setSelezioneTabella(prima => {
    const ids = prima.ambito === ambitoSelezione && prima.dati === tariffe ? prima.ids : EMPTY_SELECTED_IDS;
    return { ambito: ambitoSelezione, dati: tariffe, ids: typeof valore === "function" ? valore(ids) : valore };
  });

  const { squadre, dipendenti, erroreDipendenti } = useRisorseVoce(companyId, dialogOpen, isAdmin);
  const squadraName = useMemo(() => {
    const m: Record<string, string> = {};
    for (const sq of squadre) m[sq.id] = sq.name ?? tr("Squadra");
    return m;
  }, [squadre, tr]);

  // #50 — Guardia anti-eliminazione: quando si apre la conferma di delete per
  // UNA voce, conta i riferimenti per avvisare l'admin (consigliando
  // l'archiviazione). Riusa la stessa queryKey del dialog "Dove è usata", così
  // se l'utente ha appena aperto "Dove è usata" il conteggio è già in cache.
  const deleteTariffa = useMemo(
    () => (deleteId ? tariffe.find((t) => t.id === deleteId) ?? null : null),
    [deleteId, tariffe],
  );
  const { data: deleteUsage, isLoading: deleteUsageLoading } = useQuery({
    queryKey: ["tariffa-usage", deleteId],
    enabled: !!deleteId,
    staleTime: 30_000,
    queryFn: () => countTariffaUsage(deleteId as string),
  });
  const deleteUsageTotal = useMemo(
    () => (deleteUsage ? totalTariffaUsage(deleteUsage) : 0),
    [deleteUsage],
  );

  // #51 — Guardia per l'eliminazione in blocco: conteggio aggregato dei
  // riferimenti verso le voci selezionate (chiave stabile = id ordinati).
  const selectedIdsKey = useMemo(() => [...selectedIds].sort().join(","), [selectedIds]);
  const { data: bulkUsageTotal = 0, isLoading: bulkUsageLoading } = useQuery({
    queryKey: ["tariffa-usage-bulk", selectedIdsKey],
    enabled: bulkDeleteOpen && selectedIds.size > 0,
    staleTime: 30_000,
    queryFn: () => countTariffaUsageBulk([...selectedIds]),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error(tr("Azienda non disponibile"));
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .delete()
        .eq("id", id)
        .eq("company_id", companyId)
        .select("id");
      if (error) {
        // Assegnata come manodopera a un preventivo: il database non la lascia cancellare.
        if ((error as { code?: string }).code === "23503")
          throw new Error(tr("La voce è assegnata come manodopera a uno o più preventivi: non si può eliminare. Archiviala."));
        throw error;
      }
      if (!data?.length) throw new Error(tr("Voce non eliminata: non hai il permesso o è già stata tolta."));
    },
    onSuccess: () => {
      invalidateAllTariffe(queryClient);
      toast.success(tr("Voce eliminata"));
      setDeleteId(null);
    },
    onError: (err: unknown) => {
      toast.error(testoErrore(err, tr("Voce non eliminata.")));
    },
  });

  const toggleAttivoMutation = useMutation({
    mutationFn: async (t: Tariffa) => {
      if (!companyId) throw new Error(tr("Azienda non disponibile"));
      const next = !(t.attivo !== false);
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .update({ attivo: next, attiva: next } as never)
        .eq("id", t.id)
        .eq("company_id", companyId)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(tr("Voce non aggiornata: non hai il permesso o è stata tolta."));
      return next;
    },
    onSuccess: (next) => {
      invalidateAllTariffe(queryClient);
      toast.success(next ? tr("Voce riattivata") : tr("Voce archiviata"));
    },
    onError: (err: unknown) => {
      toast.error(testoErrore(err, tr("Stato della voce non cambiato.")));
    },
  });

  const duplicaMutation = useMutation({
    mutationFn: async (t: Tariffa) => {
      if (!companyId) throw new Error(tr("Azienda non disponibile"));
      const payload: Record<string, unknown> = {
        company_id: companyId,
        nome: `${t.nome} (copia)`,
        descrizione: t.descrizione ?? null,
        tipo: t.tipo,
        // Unità come costi: la copia nasce con le due colonne coerenti.
        unita: legacyUnitaFrom(unitaTariffa(t) as UnitaFatturazione),
        unita_fatturazione: unitaTariffa(t),
        vertical_associato: t.vertical_associato ?? null,
        prezzo_vendita: t.prezzo_vendita ?? null,
        // Lo stesso costo nelle tre colonne: la copia nasce coerente anche
        // quando l'originale le aveva disallineate (05/10/2026).
        costo_interno: costoTariffa(t) ?? 0,
        costo_default: costoTariffa(t) ?? 0,
        prezzo_costo: costoTariffa(t) ?? 0,
        piano_base: t.piano_base ?? null,
        prezzo_piano_aggiuntivo: t.prezzo_piano_aggiuntivo ?? null,
        attivo: t.attivo !== false,
        attiva: t.attivo !== false,
        external_team_id: t.external_team_id ?? null,
        subappaltatore_id: t.subappaltatore_id ?? null,
        fonte: t.fonte ?? null,
        incidenza_manodopera_pct: t.incidenza_manodopera_pct ?? null,
        custom_field_values: t.custom_field_values ?? {},
        // la copia di una voce «dal costo» segue il costo come l'originale
        prezzo_modo: t.prezzo_modo === "dal_costo" ? "dal_costo" : "libero",
        ricarico_pct: t.prezzo_modo === "dal_costo" ? t.ricarico_pct ?? null : null,
      };
      const { error } = await supabase.from("tariffe_aziendali").insert(payload as never);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateAllTariffe(queryClient);
      toast.success(tr("Voce duplicata"));
    },
    onError: (err: unknown) => {
      toast.error(testoErrore(err, tr("Voce non duplicata.")));
    },
  });

  // ─── Azioni in blocco ─────────────────────────────────────────────────────
  const bulkSetAttivoMutation = useMutation({
    mutationFn: async ({ ids, attivo }: { ids: string[]; attivo: boolean }) => {
      if (!companyId) throw new Error(tr("Azienda non disponibile"));
      if (ids.length === 0) return { count: 0, attivo };
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .update({ attivo, attiva: attivo } as never)
        .in("id", ids)
        .eq("company_id", companyId)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(tr("Nessuna voce aggiornata: non hai il permesso o sono già state tolte."));
      return { count: data.length, attivo };
    },
    onSuccess: ({ count, attivo }) => {
      invalidateAllTariffe(queryClient);
      setSelectedIds(new Set());
      toast.success(
        attivo
          ? tr(count === 1 ? "{n} voce riattivata" : "{n} voci riattivate", { n: count })
          : tr(count === 1 ? "{n} voce archiviata" : "{n} voci archiviate", { n: count }),
      );
    },
    onError: (err: unknown) => {
      toast.error(testoErrore(err, tr("Stato delle voci non cambiato.")));
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!companyId) throw new Error(tr("Azienda non disponibile"));
      if (ids.length === 0) return 0;
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .delete()
        .in("id", ids)
        .eq("company_id", companyId)
        .select("id");
      if (error) {
        if ((error as { code?: string }).code === "23503")
          throw new Error(tr("Almeno una voce è assegnata come manodopera a un preventivo: nessuna è stata eliminata. Archivia quelle voci."));
        throw error;
      }
      if (!data?.length) throw new Error(tr("Nessuna voce eliminata: non hai il permesso o sono già state tolte."));
      return data.length;
    },
    onSuccess: (count) => {
      invalidateAllTariffe(queryClient);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
      toast.success(tr(count === 1 ? "{n} voce eliminata" : "{n} voci eliminate", { n: count }));
    },
    onError: (err: unknown) => {
      toast.error(testoErrore(err, tr("Voci non eliminate.")));
    },
  });

  const openNew = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (t: Tariffa) => { setEditing(t); setDialogOpen(true); };

  // Filtri combinati
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tariffe.filter((t) => {
      // stato
      if (statoFilter === "attive" && t.attivo === false) return false;
      if (statoFilter === "archiviate" && (t.attivo !== false || lavorazioneStandardDaCompletare(t))) return false;
      if (statoFilter === "standard" && !lavorazioneStandardDaCompletare(t)) return false;
      // listino per squadra
      // Una voce propria di un subappaltatore (sulla sua anagrafica) non è del listino generico.
      if (squadraFilter === "generico" && (t.external_team_id || t.subappaltatore_id)) return false;
      if (squadraFilter !== "tutte" && squadraFilter !== "generico" && t.external_team_id !== squadraFilter) return false;
      // vertical
      if (!tariffaNellArea(t.vertical_associato, verticalFilter, currentVertical)) return false;
      if (lavorazioneFilter !== "all" && gruppoLavorazione(t) !== lavorazioneFilter) return false;
      if (categoriaRegionaleFilter !== "all" && capitoloDellaTariffa(t) !== categoriaRegionaleFilter) return false;
      // search — nome, descrizione, tipo, unità di fatturazione e vertical
      if (q) {
        const haystack = `${t.nome} ${t.descrizione ?? ""} ${t.codice ?? ""} ${t.fonte ?? ""} ${capitoloDellaTariffa(t) ?? ""} ${tipoLabel(t.tipo)} ${unitaTariffa(t, "")} ${unitaDellaVoce(t)} ${t.vertical_associato ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      // margine (redditività) — solo per voci con margine calcolabile
      if (margineFilter === "dal-costo") {
        if (t.prezzo_modo !== "dal_costo") return false;
      } else if (margineFilter === "prezzo-libero") {
        if (t.prezzo_modo === "dal_costo") return false;
      } else if (margineFilter === "da-aggiornare") {
        if (!prezzoDaRiallineare(t, costoTariffaConosciuto(t), speseGenerali)) return false;
      } else if (margineFilter === "senza-costo") {
        if (costoTariffaConosciuto(t) != null) return false;
      } else if (margineFilter === "senza-prezzo") {
        if ((t.prezzo_vendita ?? 0) > 0) return false;
      } else if (margineFilter !== "all") {
        const pv = t.prezzo_vendita ?? 0;
        const costoNoto = costoTariffaConosciuto(t);
        const pc = costoNoto ?? 0;
        const hasBoth = pv > 0 && costoNoto != null;
        if (!hasBoth) return false;
        const m = calcMargine(pv, pc, speseGenerali);
        if (margineFilter === "perdita" && !(m < 0)) return false;
        if (margineFilter === "sotto-soglia" && !(m < soglia)) return false;
      }
      return true;
    });
  }, [tariffe, statoFilter, squadraFilter, verticalFilter, currentVertical, search, margineFilter, soglia, speseGenerali, lavorazioneFilter, categoriaRegionaleFilter]);

  // Raggruppamento per group (per i tab)
  const byGroup = useMemo(() => {
    const m: Record<string, Tariffa[]> = {};
    for (const t of filtered) {
      const def = TIPO_DEFS.find((x) => x.value === t.tipo);
      const g = def?.group ?? "altro";
      m[g] ??= [];
      m[g].push(t);
    }
    return m;
  }, [filtered]);

  const tariffeForActiveGroup = useMemo(
    () => (activeGroup === "all" ? filtered : byGroup[activeGroup] ?? EMPTY_TARIFFE),
    [activeGroup, filtered, byGroup],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = (ids: string[], checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) ids.forEach((id) => next.add(id));
      else ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  // Conteggio per stato delle voci selezionate → mostriamo "Archivia"/"Riattiva"
  // solo quando hanno effetto reale sulla selezione.
  const selectedItems = useMemo(
    () => tariffeForActiveGroup.filter((t) => selectedIds.has(t.id)),
    [tariffeForActiveGroup, selectedIds],
  );
  const selectedAttiveCount = selectedItems.filter((t) => t.attivo !== false).length;
  const selectedArchiviateCount = selectedItems.length - selectedAttiveCount;
  const bulkBusy = bulkSetAttivoMutation.isPending || bulkDeleteMutation.isPending;

  // Filtri attivi → mostra conteggio + "Azzera filtri" e gestisci lo stato "nessun risultato".
  const hasActiveFilters =
    search.trim() !== "" ||
    statoFilter !== "attive" ||
    verticalFilter !== "all" ||
    lavorazioneFilter !== "all" || categoriaRegionaleFilter !== "all" || squadraFilter !== "tutte" ||
    margineFilter !== "all" ||
    activeGroup !== "all";

  const resetFilters = () => {
    setSearch("");
    setStatoFilter("attive");
    setVerticalFilter("all");
    setMargineFilter("all");
    setActiveGroup("all");
    setLavorazioneFilter("all");
    setCategoriaRegionaleFilter("all");
    setSquadraFilter("tutte");
  };

  // #48 — Filtri attivi come "chip" rimovibili singolarmente. Lo stato "attive"
  // è il default e non conta come filtro; activeGroup è già evidente dai tab
  // gruppo, quindi non viene mostrato come chip.
  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    const q = search.trim();
    if (categoriaRegionaleFilter !== "all") chips.push({ key: "categoria-regionale", label: tr("Capitolo: {categoria}", { categoria: categoriaRegionaleFilter }), onRemove: () => setCategoriaRegionaleFilter("all") });
    if (lavorazioneFilter !== "all") chips.push({ key: "lavorazione", label: tr("Lavorazioni: {gruppo}", { gruppo: tr(GRUPPI_LAVORAZIONE.find(g => g.id === lavorazioneFilter)?.nome ?? "") }), onRemove: () => setLavorazioneFilter("all") });
    if (q) chips.push({ key: "search", label: tr("Cerca: \"{q}\"", { q }), onRemove: () => setSearch("") });
    if (statoFilter !== "attive")
      chips.push({
        key: "stato",
        label: statoFilter === "standard" ? tr("Stato: basi da completare") : statoFilter === "archiviate" ? tr("Stato: archiviate") : tr("Stato: tutte"),
        onRemove: () => setStatoFilter("attive"),
      });
    if (verticalFilter !== "all")
      chips.push({
        key: "vertical",
        label:
          verticalFilter === "current"
            ? tr("Area: {area}", { area: tr(nomeArea(areaDiVerticale(currentVertical) ?? "generale")) })
            : verticalFilter === "global" ? tr("Area: comuni / non assegnate") : tr("Area: {area}", { area: tr(nomeArea(verticalFilter.slice(5))) }),
        onRemove: () => setVerticalFilter("all"),
      });
    if (margineFilter !== "all")
      chips.push({
        key: "margine",
        label: margineFilter === "perdita" ? tr("Redditività: in perdita") : margineFilter === "senza-costo" ? tr("Prezzi e costi: costo da impostare") : margineFilter === "senza-prezzo" ? tr("Prezzi e costi: prezzo da impostare") : margineFilter === "dal-costo" ? tr("Prezzo: dal costo") : margineFilter === "prezzo-libero" ? tr("Prezzo: libero") : margineFilter === "da-aggiornare" ? tr("Prezzo: dal costo, da aggiornare") : tr("Redditività: sotto soglia"),
        onRemove: () => setMargineFilter("all"),
      });
    return chips;
  }, [search, statoFilter, verticalFilter, margineFilter, currentVertical, lavorazioneFilter, categoriaRegionaleFilter, tr]);

  // Esporta in CSV ciò che è attualmente filtrato (round-trip con l'import).
  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.info(tr("Nessuna voce da esportare con i filtri attuali"));
      return;
    }
    // Costo e unità esportati sono quelli che la pagina mostra (costoTariffa,
    // unitaTariffa), non le colonne grezze: per molte voci costo_interno è lo
    // 0 di default e unita_fatturazione il «pz» di default (05/10/2026).
    const csv = buildTariffeExportCsv(
      filtered.map((t) => ({ ...t, costo_interno: costoTariffa(t) ?? undefined, unita_fatturazione: unitaTariffa(t, "") || undefined })),
      { includeCosto: isAdmin },
    );
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `manodopera-servizi-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(tr("Esportate {n} voci in CSV", { n: filtered.length }));
  };

  if (!companyId || !canView) return null;

  return (
    <SpeseGeneraliContext.Provider value={speseGenerali}>
    <div className="space-y-4">
      {/* Una sola testata: il titolo «Listino» e le sue schede le mette già il layout. Qui una fila sola di schede
          (la manodopera e, accanto, le tre parti di Manutenzione) e, a destra, i pulsanti della manodopera. */}
      <Tabs value={scheda} onValueChange={setScheda}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <TabsList
            aria-label={tr("Manodopera e servizi, manutenzione impianti")}
            className="h-auto w-full justify-start gap-1 overflow-x-auto sm:w-auto"
          >
            <TabsTrigger value="manodopera" className="shrink-0">{tr("Manodopera e servizi")}</TabsTrigger>
            <TabsTrigger value="manutenzione" className="shrink-0">{tr("Manutenzione impianti")}</TabsTrigger>
          </TabsList>
          {scheda === "manodopera" && (
            <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto [&>*]:max-sm:flex-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-orange-200 hover:bg-orange-50 hover:border-orange-300 hover:text-orange-700 dark:border-orange-900/50 dark:hover:bg-orange-950/40"
                  >
                    <Layers3 className="h-4 w-4 mr-1.5" aria-hidden />
                    {isAdmin ? tr("Importa / Esporta") : tr("Esporta")}
                    <ChevronDown className="h-4 w-4 ml-1 opacity-60" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  {/* Aggiungere voci è modificare il listino: chi lo vede e basta esporta soltanto. */}
                  {isAdmin && (
                    <>
                      <DropdownMenuLabel>Aggiungi in blocco</DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => setStandardOpen(true)} className="gap-2 cursor-pointer">
                        <Zap className="h-4 w-4 text-orange-500 shrink-0" />
                        <div className="flex flex-col">
                          <span>{tr("Catalogo standard")}</span>
                          <span className="text-xs text-muted-foreground">{tr("Voci tipiche del tuo settore")}</span>
                        </div>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setImportOpen(true)} className="gap-2 cursor-pointer">
                        <FileSpreadsheet className="h-4 w-4 text-orange-500 shrink-0" />
                        <div className="flex flex-col">
                          <span>{tr("Importa prezziario")}</span>
                          <span className="text-xs text-muted-foreground">{tr("Carica un CSV o Excel")}</span>
                        </div>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setImportRegionaleOpen(true)} className="gap-2 cursor-pointer">
                        <Library className="h-4 w-4 text-orange-500 shrink-0" />
                        <div className="flex flex-col">
                          <span>{tr("Importa da prezzario regionale")}</span>
                          <span className="text-xs text-muted-foreground">{tr("Voci dai prezzari ufficiali regionali")}</span>
                        </div>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuLabel>{tr("Esporta")}</DropdownMenuLabel>
                  <DropdownMenuItem
                    onClick={exportCsv}
                    disabled={tariffe.length === 0}
                    className="gap-2 cursor-pointer"
                  >
                    <Download className="h-4 w-4 text-orange-500 shrink-0" />
                    <div className="flex flex-col">
                      <span>{tr("Esporta in CSV")}</span>
                      <span className="text-xs text-muted-foreground">{tr("Scarica il listino filtrato")}</span>
                    </div>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {isAdmin && (
                <NuovoInTestata sempre dati={{ etichetta: tr("Nuova voce"), onClick: openNew }}>
                  <Button size="sm" onClick={openNew}><Plus className="h-4 w-4 mr-1.5" aria-hidden />{tr("Nuova voce")}</Button>
                </NuovoInTestata>
              )}
            </div>
          )}
          {/* Le parti di Manutenzione mettono qui i loro pulsanti (createPortal): stesso posto di quelli della manodopera. */}
          {scheda !== "manodopera" && (
            <div ref={setSlotAzioni} className="flex w-full shrink-0 items-center gap-2 sm:w-auto [&>*]:max-sm:flex-1" />
          )}
        </div>

        <TabsContent value="manodopera" className="mt-4 space-y-4">
      <h2 className="sr-only">{tr("Manodopera e servizi")}</h2>

      {!isAdmin && (
        <Alert>
          <AlertDescription>
            {tr("Stai consultando il listino: le voci le modifica chi ha il permesso «Listino & Prezzi» in modifica.")}
          </AlertDescription>
        </Alert>
      )}

      {isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <h2 className="mb-1 font-medium leading-none tracking-tight">{tr("Manodopera e servizi non caricati")}</h2>
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{testoErrore(error, tr("Non riesco a leggere le voci."))}</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              {tr("Riprova")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Voci rimaste nei vecchi listini lavorazioni dei moduli: un clic le porta qui. */}
      <ListiniModuliDaPortare companyId={companyId} puoModificare={isAdmin} />

      {/* I numeri e l'avviso delle basi da completare, in una riga sola. */}
      <RigaNumeri
        tariffe={tariffe}
        isAdmin={isAdmin}
        soglia={soglia}
        onRicalcola={() => setPrezzoDalCosto({ modo: "ricalcola", items: tariffe.filter((t) => t.attivo !== false) })}
        onShowSottoSoglia={() => {
          resetFilters();
          setMargineFilter("sotto-soglia");
          setActiveGroup("all");
        }}
        onCompletaBasi={() => {
          setStatoFilter("standard"); setActiveGroup("all"); setSearch("");
          setVerticalFilter("all"); setSquadraFilter("tutte"); setMargineFilter("all"); setLavorazioneFilter("all");
          setCategoriaRegionaleFilter("all");
        }}
        onDaCompletare={filtro => { resetFilters(); setMargineFilter(filtro); }}
      />

      {/* Filter bar — senza Card: bordo e padding non aggiungevano niente,
          solo ~40px in più prima della tabella. Una riga sola su desktop.
          L'area di lavoro si sceglie qui, una volta sola (prima c'era anche una griglia di 13 pulsanti
          che cambiava lo stesso filtro). */}
      <div className="space-y-2">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
          <div className="relative min-w-[120px] flex-1 md:!w-auto md:!flex-[1_1_140px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr("Cerca per nome, tipo, unità o area…")}
              aria-label={tr("Cerca tra le voci")}
              className="h-9 pl-9 max-md:h-11 md:h-8 md:text-xs"
            />
          </div>
          <FiltriRipiegabili
            daTelefono={daTelefono}
            attivi={[statoFilter !== "attive", verticalFilter !== "all", lavorazioneFilter !== "all", categoriaRegionaleFilter !== "all", squadraFilter !== "tutte", margineFilter !== "all"].filter(Boolean).length}
          >
          <Select value={statoFilter} onValueChange={(v) => setStatoFilter(v as StatoFilter)}>
            <SelectTrigger aria-label={tr("Filtra per stato della voce")} className="h-9 w-full gap-1 md:h-8 md:w-auto md:max-w-[132px] md:px-2 md:text-xs xl:max-w-[180px] max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="attive">{tr("Solo attive")}</SelectItem>
              <SelectItem value="standard">{tr("Basi da completare")}</SelectItem>
              <SelectItem value="archiviate">{tr("Solo archiviate")}</SelectItem>
              <SelectItem value="all">{tr("Tutte")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={verticalFilter} onValueChange={(v) => setVerticalFilter(v as VerticalFilter)}>
            <SelectTrigger aria-label={tr("Filtra per area di lavoro")} className="h-9 w-full gap-1 md:h-8 md:w-auto md:max-w-[132px] md:px-2 md:text-xs xl:max-w-[180px] max-md:h-11">
              <SelectValue placeholder={tr("Filtra per area")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Tutte le aree")}</SelectItem>
              <SelectItem value="global">{tr("Comuni / non assegnate")}</SelectItem>
              {areePerTariffe(tariffe).map((area) => (
                <SelectItem key={area.chiave} value={`area:${area.chiave}`}>{area.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <UniformSelect aria-label={tr("Filtra per gruppo di lavorazioni")} value={lavorazioneFilter} onChange={e => { setLavorazioneFilter(e.target.value as GruppoLavorazione | "all"); setActiveGroup("all"); }} className="h-9 w-full rounded-md border bg-background px-3 text-sm md:h-8 md:w-[136px] md:px-2 md:text-xs xl:w-[162px] max-md:h-11">
            <option value="all">{tr("Tutte le lavorazioni")}</option>
            {/* Solo i gruppi che l'azienda usa: a un serramentista non servono le strutture. */}
            {GRUPPI_LAVORAZIONE.filter(g => g.id === lavorazioneFilter || tariffe.some(t => gruppoLavorazione(t) === g.id)).map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </UniformSelect>
          {tariffe.some(t => capitoloDellaTariffa(t)) && <UniformSelect aria-label={tr("Filtra per capitolo")} value={categoriaRegionaleFilter} onChange={e => { setCategoriaRegionaleFilter(e.target.value); setActiveGroup("all"); }} className="h-9 w-full rounded-md border bg-background px-3 text-sm md:h-8 md:w-[124px] md:px-2 md:text-xs xl:w-[140px] max-md:h-11">
            <option value="all">{tr("Tutti i capitoli")}</option>
            {[...new Set(tariffe.flatMap(t => capitoloDellaTariffa(t) ? [capitoloDellaTariffa(t)!] : []))].sort().map(c => <option key={c} value={c}>{c}</option>)}
          </UniformSelect>}
          {squadre.length > 0 && (
            <Select value={squadraFilter} onValueChange={setSquadraFilter}>
              <SelectTrigger aria-label={tr("Filtra per listino")} className="h-9 w-full gap-1 md:h-8 md:w-auto md:max-w-[132px] md:px-2 md:text-xs xl:max-w-[180px] max-md:h-11">
                <SelectValue placeholder={tr("Listino")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tutte">{tr("Tutti i listini")}</SelectItem>
                <SelectItem value="generico">{tr("Listino aziendale (generico)")}</SelectItem>
                {squadre.map((sq) => (
                  <SelectItem key={sq.id} value={sq.id}>{sq.name ?? tr("Squadra")}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {isAdmin && (
            <Select value={margineFilter} onValueChange={(v) => setMargineFilter(v as MargineFilter)}>
              <SelectTrigger aria-label={tr("Filtra per redditività")} className="h-9 w-full gap-1 md:h-8 md:w-auto md:max-w-[132px] md:px-2 md:text-xs xl:max-w-[180px] max-md:h-11">
                <SelectValue placeholder={tr("Redditività")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr("Tutti i margini")}</SelectItem>
                <SelectItem value="sotto-soglia">{tr("Sotto soglia (<{soglia}%)", { soglia: String(soglia ?? "") })}</SelectItem>
                <SelectItem value="perdita">{tr("In perdita (<0%)")}</SelectItem>
                <SelectItem value="senza-costo">{tr("Costo da impostare")}</SelectItem>
                <SelectItem value="senza-prezzo">{tr("Prezzo da impostare")}</SelectItem>
                <SelectItem value="dal-costo">{tr("Prezzo dal costo")}</SelectItem>
                <SelectItem value="prezzo-libero">{tr("Prezzo libero")}</SelectItem>
                <SelectItem value="da-aggiornare">{tr("Dal costo, da aggiornare")}</SelectItem>
              </SelectContent>
            </Select>
          )}
          </FiltriRipiegabili>
        </div>
        {(activeFilterChips.length > 0 || (tariffe.length > 0 && hasActiveFilters)) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {activeFilterChips.map((c) => (
              <Badge
                key={c.key}
                variant="secondary"
                className="gap-1 py-0.5 pl-2 pr-1 font-normal"
              >
                <span className="max-w-[200px] truncate">{c.label}</span>
                <button
                  type="button"
                  onClick={c.onRemove}
                  aria-label={tr("Rimuovi filtro: {label}", { label: String(c.label ?? "") })}
                  className="ml-0.5 rounded-sm p-0.5 hover:bg-muted-foreground/20"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            <span className="ml-1">
              <span className="font-medium text-foreground">{tariffeForActiveGroup.length}</span>{" "}
              {tariffeForActiveGroup.length === 1 ? tr("voce") : tr("voci")}
              {tariffeForActiveGroup.length !== tariffe.length && tr(" su {n} totali", { n: tariffe.length })}
            </span>
            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={resetFilters}>
              <FilterX className="h-3.5 w-3.5 mr-1" />{tr("Azzera filtri")}
            </Button>
          </div>
        )}
      </div>

      {/* Tabs per gruppo + conteggio. I gruppi a zero voci spariscono (prima
          "Nolo" e "Altro" vuoti facevano andare la barra a capo su due righe
          centrate); "Tutte" resta sempre, e resta anche il gruppo attivo se un
          filtro lo svuota — così il tab selezionato non sparisce sotto i piedi. */}
      <Tabs value={activeGroup} onValueChange={(v) => setActiveGroup(v as typeof activeGroup)}>
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto">
          {GROUP_DEFS.filter((g) => {
            if (g.value === "all" || g.value === activeGroup) return true;
            return (byGroup[g.value]?.length ?? 0) > 0;
          }).map((g) => {
            const count = g.value === "all" ? filtered.length : (byGroup[g.value]?.length ?? 0);
            const Icon = g.icon;
            return (
              <TabsTrigger key={g.value} value={g.value} className="shrink-0 gap-1.5">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {tr(g.label)}
                {count > 0 && (
                  <Badge variant="secondary" className="ml-1 text-xs">
                    {count}
                  </Badge>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value={activeGroup} className="mt-4">
          {isLoading ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                {tr("Caricamento…")}
              </CardContent>
            </Card>
          ) : tariffe.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <div className="mx-auto h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                  <Layers3 className="h-6 w-6" aria-hidden />
                </div>
                <div>
                  <h2 className="font-semibold">{tr("Nessuna voce ancora")}</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    {isAdmin
                      ? tr("Inizia creando le voci standard del tuo settore o aggiungine una nuova.")
                      : tr("Le voci le aggiunge chi ha il permesso di modificare il listino.")}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex justify-center gap-2 flex-wrap">
                    <Button variant="outline" onClick={() => setStandardOpen(true)}>
                      <Zap className="h-4 w-4 mr-2" />{tr("Usa il catalogo standard")}
                    </Button>
                    <Button variant="outline" onClick={() => setImportOpen(true)}>
                      <FileSpreadsheet className="h-4 w-4 mr-2" />{tr("Importa prezziario")}
                    </Button>
                    <Button variant="outline" onClick={openNew}>
                      <Plus className="h-4 w-4 mr-2" />{tr("Nuova voce")}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : tariffeForActiveGroup.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <div className="mx-auto h-12 w-12 rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                  <Search className="h-6 w-6" aria-hidden />
                </div>
                <div>
                  <h2 className="font-semibold">{tr("Nessun risultato")}</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    {tr("Nessuna voce corrisponde ai filtri o alla ricerca attuali.")}
                  </p>
                  {verticalFilter.startsWith("area:") && (
                    <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
                      {tr("Le voci senza area sono in «Comuni / non assegnate». Puoi aprirle e scegliere l'area di lavoro: il nome della lavorazione, da solo, non la assegna automaticamente.")}
                    </p>
                  )}
                </div>
                <div className="flex justify-center">
                  <Button variant="outline" onClick={resetFilters}>
                    <FilterX className="h-4 w-4 mr-2" />{tr("Azzera filtri")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {selectedIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 dark:border-orange-900/50 dark:bg-orange-950/30">
                  <span className="text-sm font-medium text-orange-900 dark:text-orange-200">
                    {selectedIds.size} {selectedIds.size === 1 ? tr("voce selezionata") : tr("voci selezionate")}
                  </span>
                  <div className="flex-1" />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={bulkBusy || !regole}
                    onClick={() => setPriceAdjustOpen(true)}
                  >
                    <Percent className="h-4 w-4 mr-1.5" />
                    {tr("Adegua prezzi")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={bulkBusy || !regole}
                    onClick={() => setPrezzoDalCosto({ modo: "applica", items: selectedItems })}
                    title={tr("Le voci selezionate passano a «dal costo» con un ricarico")}
                  >
                    <Calculator className="h-4 w-4 mr-1.5" />
                    {tr("Prezzo dal costo")}
                  </Button>
                  {selectedArchiviateCount > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={bulkBusy}
                      onClick={() =>
                        bulkSetAttivoMutation.mutate({ ids: selectedItems.filter((t) => t.attivo === false).map((t) => t.id), attivo: true })
                      }
                    >
                      <RotateCcw className="h-4 w-4 mr-1.5" />
                      {tr("Riattiva")}{selectedArchiviateCount !== selectedIds.size ? ` (${selectedArchiviateCount})` : ""}
                    </Button>
                  )}
                  {selectedAttiveCount > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={bulkBusy}
                      onClick={() =>
                        bulkSetAttivoMutation.mutate({ ids: selectedItems.filter((t) => t.attivo !== false).map((t) => t.id), attivo: false })
                      }
                    >
                      <Archive className="h-4 w-4 mr-1.5" />
                      {tr("Archivia")}{selectedAttiveCount !== selectedIds.size ? ` (${selectedAttiveCount})` : ""}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={bulkBusy}
                    onClick={() => setBulkDeleteOpen(true)}
                  >
                    <Trash2 className="h-4 w-4 mr-1.5" />
                    {tr("Elimina")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={bulkBusy} onClick={clearSelection}>
                    <X className="h-4 w-4 mr-1.5" />
                    {tr("Deseleziona")}
                  </Button>
                </div>
              )}
              <TariffeTable
                squadraName={squadraName}
                items={tariffeForActiveGroup}
                isAdmin={isAdmin}
                soglia={soglia}
                selectedIds={selectedIds}
                onToggleSelect={toggleSelect}
                onToggleSelectAll={toggleSelectAll}
                onEdit={openEdit}
                onDelete={setDeleteId}
                onToggleAttivo={(t) => toggleAttivoMutation.mutate(t)}
                onDuplica={(t) => duplicaMutation.mutate(t)}
                onShowUsage={setUsageTariffa}
                onAnalisi={setAnalisiTariffa}
              />
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Come si legge il margine — m2 (audit): visibile anche al first-run, non solo quando l'utente ha già
          creato voci. Serve a spiegare il margine PRIMA che popoli il listino. */}
      {isAdmin && regole && (
        <NotaMargine regole={regole} puoCambiare={permissions.isAdmin || permissions.canViewCosts} />
      )}

        </TabsContent>

        {scheda !== "manodopera" && (
          <TabsContent value={scheda} className="mt-4">
            <ListinoManutenzione slotAzioni={slotAzioni} />
          </TabsContent>
        )}
      </Tabs>

      {/* Dialogs */}
      {dialogOpen && (
        <TariffaDialog
            squadre={squadre}
          key={editing?.id ?? "new"}
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          editing={editing}
          companyId={companyId}
          isAdmin={isAdmin}
          currentVertical={verticalFilter.startsWith("area:") ? (AREE_STANDARD.find(a => a.chiave === verticalFilter.slice(5))?.verticale ?? verticalFilter.slice(5)) : verticalFilter === "global" ? null : currentVertical}
          gruppoIniziale={lavorazioneFilter === "all" ? "posa" : lavorazioneFilter}
          sogliaMinima={soglia}
          speseGenerali={speseGenerali}
          ricaricoObiettivo={regole?.ricaricoObiettivoPct ?? 100 / 3}
          regolePronte={!!regole}
          dipendenti={permissions.canViewEmployees && permissions.canViewCosts ? dipendenti : []}
          erroreDipendenti={erroreDipendenti}
          costoUfficiale={confrontoCosto?.ufficiale}
          mancaProvincia={confrontoCosto?.mancaProvincia}
          onSaved={() => invalidateAllTariffe(queryClient)}
        />
      )}

      {standardOpen && (
        <StandardTariffeDialog
          open={standardOpen}
          onClose={() => setStandardOpen(false)}
          existing={tariffe}
          companyId={companyId}
          onCreated={() => invalidateAllTariffe(queryClient)}
          vertical={currentVertical ?? "generico"}
        />
      )}

      {importOpen && (
        <ImportPrezziarioDialog
          open={importOpen}
          onClose={() => setImportOpen(false)}
          existing={tariffe}
          companyId={companyId}
          isAdmin={isAdmin}
          onImported={() => invalidateAllTariffe(queryClient)}
        />
      )}

      {importRegionaleOpen && (
        <ImportaPrezzarioRegionaleDialog
          open={importRegionaleOpen}
          onOpenChange={setImportRegionaleOpen}
          companyId={companyId}
          isAdmin={isAdmin}
          existing={tariffe}
          onImported={() => invalidateAllTariffe(queryClient)}
        />
      )}

      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("Elimina")} {deleteTariffa ? `«${deleteTariffa.nome}»` : tr("voce")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Questa azione è irreversibile. Se preferisci puoi archiviare la voce: non sarà più selezionabile nei nuovi preventivi ma potrai riattivarla in qualsiasi momento.")}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {/* #50 — Guardia: avvisa se la voce è ancora collegata. */}
          {deleteUsageLoading ? (
            <div className="text-xs text-muted-foreground">{tr("Verifica dei collegamenti in corso…")}</div>
          ) : deleteUsageTotal > 0 ? (
            <div className="rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900/50 dark:bg-orange-950/40 dark:text-orange-300">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  <span className="font-medium">
                    {tr("Questa voce è collegata in")} {deleteUsageTotal}{" "}
                    {deleteUsageTotal === 1 ? tr("punto") : tr("punti")}.
                  </span>{" "}
                  {tr("Eliminandola, preventivi e commesse tengono il testo ma perdono il collegamento alla voce; da pacchetti e alias viene tolta, e si perdono analisi prezzi e varianti di costo. Ti consigliamo di")} <span className="font-medium">{tr("archiviarla")}</span> {tr("invece di eliminarla.")}
                </div>
              </div>
            </div>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            {deleteTariffa && deleteTariffa.attivo !== false && (
              <Button
                variant="outline"
                onClick={() => {
                  toggleAttivoMutation.mutate(deleteTariffa);
                  setDeleteId(null);
                }}
              >
                <Archive className="h-4 w-4 mr-2" />{tr("Archivia invece")}
              </Button>
            )}
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              disabled={deleteUsageLoading || deleteMutation.isPending}
              onClick={() => deleteId && deleteMutation.mutate(deleteId)}
            >
              {tr("Elimina definitivamente")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {prezzoDalCosto && regole && (
        <PrezzoDalCostoDialog
          open
          onClose={() => setPrezzoDalCosto(null)}
          modo={prezzoDalCosto.modo}
          items={prezzoDalCosto.items}
          companyId={companyId}
          speseGenerali={speseGenerali}
          sogliaMinima={soglia}
          ricaricoObiettivo={regole?.ricaricoObiettivoPct ?? 100 / 3}
          onApplied={clearSelection}
        />
      )}

      {priceAdjustOpen && regole && (
        <BulkPriceAdjustDialog
          open={priceAdjustOpen}
          onClose={() => setPriceAdjustOpen(false)}
          items={selectedItems}
          isAdmin={isAdmin}
          companyId={companyId}
          sogliaMinima={soglia}
          speseGenerali={speseGenerali}
          onApplied={clearSelection}
        />
      )}

      {usageTariffa && (
        <TariffaUsageDialog
          open={!!usageTariffa}
          onClose={() => setUsageTariffa(null)}
          tariffa={usageTariffa}
        />
      )}

      <AnalisiPrezzoDialog
        tariffa={analisiTariffa}
        onClose={() => setAnalisiTariffa(null)}
      />

      <AlertDialog open={bulkDeleteOpen} onOpenChange={(v) => !v && setBulkDeleteOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("Elimina")} {selectedIds.size} {selectedIds.size === 1 ? tr("voce") : tr("voci")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Questa azione è irreversibile ed elimina definitivamente le voci selezionate. Se preferisci puoi archiviarle: non saranno più selezionabili nei nuovi preventivi ma potrai riattivarle in qualsiasi momento.")}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {/* #51 — Guardia: avvisa se le voci selezionate sono ancora collegate. */}
          {bulkUsageLoading ? (
            <div className="text-xs text-muted-foreground">{tr("Verifica dei collegamenti in corso…")}</div>
          ) : bulkUsageTotal > 0 ? (
            <div className="rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900/50 dark:bg-orange-950/40 dark:text-orange-300">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  <span className="font-medium">
                    {tr("Le voci selezionate sono collegate complessivamente in")} {bulkUsageTotal}{" "}
                    {bulkUsageTotal === 1 ? tr("punto") : tr("punti")}.
                  </span>{" "}
                  {tr("Eliminandole, preventivi e commesse tengono il testo ma perdono il collegamento; da pacchetti e alias vengono tolte. Ti consigliamo di")} <span className="font-medium">{tr("archiviarle")}</span> {tr("invece di eliminarle.")}
                </div>
              </div>
            </div>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            {selectedAttiveCount > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  bulkSetAttivoMutation.mutate({
                    ids: selectedItems.filter((t) => t.attivo !== false).map((t) => t.id),
                    attivo: false,
                  });
                  setBulkDeleteOpen(false);
                }}
              >
                <Archive className="h-4 w-4 mr-2" />{tr("Archivia invece")}
              </Button>
            )}
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              disabled={bulkUsageLoading || bulkDeleteMutation.isPending}
              onClick={() => bulkDeleteMutation.mutate([...selectedIds])}
            >
              {tr("Elimina definitivamente")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </SpeseGeneraliContext.Provider>
  );
}
