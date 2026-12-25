/** I pezzi che i report Meta e Google hanno in comune: il periodo, i numeri, gli avvisi e i colori degli stati. */
import type { ReactNode } from "react";
import { endOfDay, format, startOfDay, startOfMonth, endOfMonth, subDays, subMonths } from "date-fns";
import { AlertTriangle, FileSignature, Megaphone, Target, UserPlus } from "lucide-react";
import { NumeroChiave } from "@/components/dashboard/PezziCruscotti";
import { SceltaPeriodoReport, numeroReport } from "@/components/reporting/PezziReport";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

type Intervallo = { from: Date; to: Date };
/** Ogni voce conta i giorni di calendario, oggi compreso: «Ultimi 7 giorni» sono sette. */
const PRESET = [
  { id: "oggi", nome: "Oggi", giorni: (o: Date) => ({ from: startOfDay(o), to: o }) },
  { id: "ieri", nome: "Ieri", giorni: (o: Date) => ({ from: startOfDay(subDays(o, 1)), to: endOfDay(subDays(o, 1)) }) },
  { id: "7g", nome: "Ultimi 7 giorni", giorni: (o: Date) => ({ from: startOfDay(subDays(o, 6)), to: o }) },
  { id: "30g", nome: "Ultimi 30 giorni", giorni: (o: Date) => ({ from: startOfDay(subDays(o, 29)), to: o }) },
  { id: "90g", nome: "Ultimi 90 giorni", giorni: (o: Date) => ({ from: startOfDay(subDays(o, 89)), to: o }) },
  { id: "mese", nome: "Mese corrente", giorni: (o: Date) => ({ from: startOfMonth(o), to: o }) },
  { id: "mese_prec", nome: "Mese scorso", giorni: (o: Date) => ({ from: startOfMonth(subMonths(o, 1)), to: endOfMonth(subMonths(o, 1)) }) },
] as const;
type IdPreset = (typeof PRESET)[number]["id"];
const giorno = (d: Date) => format(d, "yyyy-MM-dd");

export function PeriodoCampagne({ intervallo, onScegli }: { intervallo: Intervallo; onScegli: (r: Intervallo) => void }) {
  const oggi = new Date();
  const scelta = PRESET.find((p) => { const r = p.giorni(oggi); return giorno(r.from) === giorno(intervallo.from) && giorno(r.to) === giorno(intervallo.to); });
  return (
    <SceltaPeriodoReport<IdPreset> voci={PRESET} scelta={scelta?.id ?? null} da={intervallo.from} a={intervallo.to}
      onScegli={(id) => onScegli(PRESET.find((p) => p.id === id)!.giorni(new Date()))} onGiorni={(from, to) => onScegli({ from, to })} />
  );
}

/** Gli stessi giorni per i riquadri del CRM: prima contavano sempre all'indietro da oggi, anche guardando il mese scorso. */
export const finestraCampagne = ({ from, to }: Intervallo) => ({ da: startOfDay(from).toISOString(), a: endOfDay(to).toISOString() });

export const euroCampagne = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 2, useGrouping: "always" }).format(n);

export interface ValoreCampagne { ora: number; prima?: number | null; piuEMeglio?: boolean }
export interface AltroNumero { nome: string; valore: string; aiuto?: string; tono?: "fare" }

/** Quanto è cambiato, in percentuale; niente quando prima non c'era niente. */
const pct = ({ ora, prima }: ValoreCampagne) => (prima ? ((ora - prima) / prima) * 100 : null);

export function NumeriCampagne({ spesa, risultati, nomeRisultati, notaRisultati, crm, altri, attesa, attesaCrm }: {
  spesa: ValoreCampagne & { nota: string };
  /** Quello che conta la piattaforma: lead su Meta, conversioni su Google. */
  risultati: ValoreCampagne;
  nomeRisultati: string;
  notaRisultati: string;
  crm: { lead: number; costoLead: number; trattative: number; contratti: number; costoContratto: number; valore: number; spesa: number };
  altri: AltroNumero[];
  attesa: boolean;
  attesaCrm: boolean;
}) {
  const t = useT();
  const nota = t("Rispetto al periodo precedente di pari durata");
  return (
    <div className="space-y-3">
      <FasciaNumeri label={t("Numeri delle campagne")}>
        {/* Spendere di più non è un bene né un male: la variazione si scrive senza colore. */}
        <NumeroChiave icona={Megaphone} tinta="blu" nome={t("Spesa")} valore={euroCampagne(spesa.ora)} nota={spesa.nota} attesa={attesa}
          variazione={spesa.prima ? { pct: null, prima: euroCampagne(spesa.prima), nota } : undefined} />
        <NumeroChiave icona={Target} tinta="cielo" nome={nomeRisultati} valore={numeroReport(risultati.ora)} nota={notaRisultati} attesa={attesa}
          variazione={risultati.prima != null ? { pct: pct(risultati), prima: numeroReport(risultati.prima), nota } : undefined} />
        <NumeroChiave icona={UserPlus} tinta="arancio" nome={t("Lead nel CRM")} valore={numeroReport(crm.lead)} attesa={attesaCrm}
          nota={crm.lead > 0 ? t("{importo} l'uno · {n} trattative", { importo: euroCampagne(crm.costoLead), n: numeroReport(crm.trattative) }) : t("nessuno nel periodo")} />
        <NumeroChiave icona={FileSignature} tinta="acqua" nome={t("Contratti")} valore={numeroReport(crm.contratti)} attesa={attesaCrm}
          nota={crm.contratti > 0 ? t("{importo} l'uno", { importo: euroCampagne(crm.costoContratto) }) : t("ancora nessuno")} />
        <NumeroChiave icona={Megaphone} tinta="oro" nome={t("Venduto per ogni euro speso")} attesa={attesaCrm}
          valore={crm.valore > 0 && crm.spesa > 0 ? euroCampagne(crm.valore / crm.spesa) : "—"} nota={crm.valore > 0 ? t("{importo} di contratti", { importo: euroCampagne(crm.valore) }) : undefined} />
      </FasciaNumeri>
      <FasciaNumeri label={t("Dettagli delle campagne")} className="max-sm:hidden">
        {altri.map((a) => <Dato key={a.nome} nome={a.nome} valore={a.valore} spiega={a.aiuto} tono={a.tono} inAttesa={attesa} />)}
      </FasciaNumeri>
    </div>
  );
}

/** Una riga d'avviso: arancio se manca qualcosa, rossa se non è arrivato niente. */
export function AvvisoCampagne({ grave, titolo, righe = [] }: { grave?: boolean; titolo: ReactNode; righe?: string[] }) {
  return (
    <div role={grave ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-xl border px-3 py-2 text-xs", grave
      ? "border-destructive/30 bg-destructive/5 text-destructive"
      : "border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200")}>
      <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <div><p className={cn(righe.length > 0 && "font-semibold")}>{titolo}</p>{righe.map((r) => <p key={r}>{r}</p>)}</div>
    </div>
  );
}

/** Gli stati nelle tabelle delle campagne. Il «giallo» del modello si vede arancio, come ogni avviso. */
export const TONI_CAMPAGNE = {
  verde: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300",
  grigio: "bg-muted text-muted-foreground hover:bg-muted",
  giallo: "bg-orange-100 text-orange-700 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300",
  rosso: "bg-red-100 text-red-700 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-300",
};

/** Verde sotto l'80% della media, rosso sopra il 130%: i costi da guardare. */
export function tonoCosto(valore: number, media: number): string {
  if (!(valore > 0) || !(media > 0)) return "";
  if (valore < media * 0.8) return "font-medium text-emerald-700 dark:text-emerald-400";
  return valore > media * 1.3 ? "font-medium text-red-600 dark:text-red-400" : "";
}
