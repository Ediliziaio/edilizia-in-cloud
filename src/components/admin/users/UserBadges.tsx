import { Ban, CheckCircle2, CircleDashed, Clock, ShieldAlert, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { dataCompleta, giorniDa, giorniDiAttesa, iniziali, nomeMotivo, nomeRuolo, statoUtente, testoAttesa, type StatoUtente } from "@/lib/admin/userDirectory";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

const STATI: Record<StatoUtente, { stile: string; icona: LucideIcon }> = {
  bloccato: { stile: "border-transparent bg-red-700 text-white", icona: Ban },
  temporaneo: { stile: "border-transparent bg-orange-700 text-white", icona: Clock },
  tentativi: { stile: "border-orange-300 bg-orange-100 text-orange-900 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-200", icona: ShieldAlert },
  mai: { stile: "border-slate-300 bg-slate-200 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200", icona: CircleDashed },
  attivo: { stile: "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200", icona: CheckCircle2 },
};

export function StatoBadge({ utente }: { utente: AdminUserRow }) {
  const { testo, stato } = statoUtente(utente);
  const { stile, icona: Icona } = STATI[stato];
  return (
    <Badge variant="outline" className={cn("gap-1 whitespace-nowrap px-2 text-[11px] font-semibold leading-4", stile)}>
      <Icona aria-hidden="true" className="h-3 w-3 shrink-0" />{testo}
    </Badge>
  );
}

/** Nella vista «Da controllare» il motivo prende il posto dello stato. */
export function MotivoBadge({ motivi }: { motivi: string[] }) {
  const urgente = motivi[0] === "bloccato_collegato" || motivi[0] === "troppi_tentativi";
  return (
    <span className="flex items-center gap-1" title={motivi.map((m) => nomeMotivo(m).spiega).join(" ")}>
      <Badge variant="outline" className={cn("gap-1 whitespace-nowrap px-2 text-[11px] font-semibold leading-4", urgente ? STATI.bloccato.stile : STATI.tentativi.stile)}>
        <ShieldAlert aria-hidden="true" className="h-3 w-3 shrink-0" />{nomeMotivo(motivi[0]).breve}
      </Badge>
      {motivi.length > 1 && <span className="text-xs font-medium text-muted-foreground">+{motivi.length - 1}</span>}
    </span>
  );
}

const TINTE = {
  blu: "border-blue-200 bg-blue-100 text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200",
  viola: "border-violet-200 bg-violet-100 text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  arancio: "border-orange-200 bg-orange-100 text-orange-900 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-200",
  verde: "border-teal-200 bg-teal-100 text-teal-900 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-200",
  rosa: "border-pink-200 bg-pink-100 text-pink-900 dark:border-pink-800 dark:bg-pink-950 dark:text-pink-200",
  cielo: "border-sky-200 bg-sky-100 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  ambra: "border-orange-200 bg-orange-100 text-orange-900 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-200",
  grigio: "border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",
};
const TINTA_RUOLO: Record<string, keyof typeof TINTE> = {
  super_admin: "rosa", company_admin: "blu", company_staff: "cielo", employee: "cielo", worker: "arancio",
  subcontractor: "arancio", salesperson: "viola", call_center: "viola", referrer: "viola", customer: "verde",
  accountant: "ambra", produttore_admin: "ambra", multi_company_user: "rosa",
};

export function RuoloBadge({ ruolo }: { ruolo: string }) {
  return (
    <Badge variant="outline" className={cn("max-w-full text-[11px] font-medium leading-4", TINTE[TINTA_RUOLO[ruolo] ?? "grigio"])}>
      <span className="truncate">{nomeRuolo(ruolo)}</span>
    </Badge>
  );
}

/** Un ruolo e «+N»: la riga dell'elenco resta una sola. */
export function RuoliInRiga({ ruoli }: { ruoli: string[] }) {
  if (ruoli.length === 0) return <span className="text-xs text-muted-foreground">Nessun ruolo</span>;
  return (
    <span className="flex min-w-0 items-center gap-1" title={ruoli.map(nomeRuolo).join(", ")}>
      <RuoloBadge ruolo={ruoli[0]} />
      {ruoli.length > 1 && <span className="shrink-0 text-xs font-medium text-muted-foreground">+{ruoli.length - 1}</span>}
    </span>
  );
}

const RIQUADRI = [
  "bg-tinta-blue-700", "bg-tinta-violet-700", "bg-teal-700", "bg-orange-700", "bg-pink-700", "bg-tinta-sky-700", "bg-emerald-700", "bg-tinta-indigo-700",
];

/** Il colore dipende dall'id: la stessa persona ha sempre lo stesso. */
export function Riquadro({ utente, piccolo = false, grande = false }: { utente: AdminUserRow; piccolo?: boolean; grande?: boolean }) {
  const indice = [...utente.id].reduce((somma, c) => (somma * 31 + c.charCodeAt(0)) >>> 0, 0) % RIQUADRI.length;
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 place-items-center font-semibold text-white", grande ? "h-12 w-12 rounded-xl text-base" : piccolo ? "h-6 w-6 rounded-md text-[10px]" : "h-8 w-8 rounded-lg text-xs", RIQUADRI[indice])}>
      {iniziali(utente)}
    </span>
  );
}

/** Stesso pallino di «Ultimo accesso» della pagina Clienti, con la data intera al passaggio. */
export function UltimoAccesso({ utente }: { utente: AdminUserRow }) {
  const iso = utente.ultimo_accesso;
  if (!iso) {
    const attesa = giorniDiAttesa(utente);
    if (attesa === null) return <span className="text-xs text-muted-foreground" title="Non è mai entrato">Mai</span>;
    const colore = attesa <= 7 ? "text-muted-foreground" : attesa <= 30 ? "text-orange-800 dark:text-orange-300" : "text-red-700 dark:text-red-400";
    return (
      <span className={cn("whitespace-nowrap text-xs font-medium", colore)} title={`Non è mai entrato: ${testoAttesa(attesa)}. Account creato il ${dataCompleta(utente.creato_il)}`}>
        {attesa === 0 ? "Mai, da oggi" : `Mai, da ${attesa}gg`}
      </span>
    );
  }
  const giorni = giorniDa(iso);
  if (giorni === null) return <span className="text-xs text-muted-foreground">Data non disponibile</span>;
  const testo = giorni <= 7 ? "text-green-700 dark:text-green-400" : giorni <= 30 ? "text-orange-700 dark:text-orange-300" : "text-red-700 dark:text-red-400";
  const punto = giorni <= 7 ? "bg-green-500" : giorni <= 30 ? "bg-orange-500" : "bg-red-500";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={dataCompleta(iso)}>
      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", punto)} />
      <span className={cn("text-xs font-medium", testo)}>{giorni === 0 ? "Oggi" : `${giorni}gg fa`}</span>
    </span>
  );
}
