import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { differenceInDays, format, isPast, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { Badge } from "@/components/ui/badge";
import { TableHead } from "@/components/ui/table";
import { formatCurrency } from "@/lib/formatters";
import { getAdminRevenueState } from "@/lib/adminRevenue";
import { metodoValido } from "@/lib/admin/effettiAzienda";
import type { CosaFare } from "@/lib/admin/cosaFareAzienda";
import { statusConfig } from "@/lib/companyUtils";
import { cn } from "@/lib/utils";

const VERDE = "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200";
const CIELO = "border-sky-300 bg-sky-100 text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-200";
const AMBRA = "border-orange-300 bg-orange-100 text-orange-900 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-200";
const ROSSO = "border-red-300 bg-red-100 text-red-900 dark:border-red-700 dark:bg-red-950 dark:text-red-200";
const VIOLA = "border-violet-200 bg-violet-100 text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200";
const GRIGIO = "border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200";
const ETICHETTA = "max-w-full text-[11px] font-semibold leading-4 px-2";

export function StatoCliente({ stato }: { stato: string }) {
  const stile: Record<string, string> = { active: VERDE, trial: CIELO, free: CIELO, suspended: AMBRA, expired: ROSSO };
  const testo = statusConfig[stato as keyof typeof statusConfig]?.label ?? stato;
  return <Badge variant="outline" className={cn(ETICHETTA, "whitespace-nowrap", stile[stato] ?? GRIGIO)}>{testo}</Badge>;
}

export function PianoCliente({ piano }: { piano: { name: string; price_monthly: number } | null }) {
  if (!piano) return <span className="text-xs text-muted-foreground">Nessuno</span>;
  return <Badge variant="outline" title={piano.name} className={cn(ETICHETTA, "font-medium", piano.price_monthly > 0 ? VIOLA : GRIGIO)}><span className="truncate">{piano.name}</span></Badge>;
}

/** L'importo compare solo se entra davvero: altrimenti si dice perché non si conta. */
export function CanoneCliente({ azienda, importo, conta }: { azienda: Parameters<typeof getAdminRevenueState>[0]; importo: number; conta: boolean }) {
  if (conta) return <span className="text-sm font-semibold tabular-nums text-emerald-800 dark:text-emerald-300">{formatCurrency(importo)}</span>;
  if (importo <= 0) return <span className="text-xs text-muted-foreground">—</span>;
  const stato = getAdminRevenueState(azienda);
  return (
    <span className="text-xs font-medium text-orange-800 dark:text-orange-300" title={`Prezzo del piano ${formatCurrency(importo)} al mese, escluso dal ricavo`}>
      {/* «Regalato» solo se lo è: senza metodo di pagamento l'azienda è bloccata. */}
      {stato === "complimentary" && metodoValido(azienda.payment_method) ? "Regalato" : "Non paga"}
    </span>
  );
}

const PRIORITA: Record<CosaFare["priority"], string> = { high: "text-destructive", medium: "text-orange-800 dark:text-orange-300", low: "text-muted-foreground" };
/** La cosa più urgente da fare; le altre si leggono passandoci sopra. */
export function DaFareCliente({ cose, indirizzo }: { cose: CosaFare[]; indirizzo: (tab: string) => string }) {
  const prima = cose[0];
  if (!prima) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <Link to={indirizzo(prima.tab)} onClick={(e) => e.stopPropagation()} title={cose.map((c) => c.message).join("\n")}
      className={cn("flex min-w-0 items-center gap-1 rounded text-xs font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", PRIORITA[prima.priority])}>
      <prima.icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{prima.breve}</span>
      {cose.length > 1 && <span className="shrink-0 font-normal text-muted-foreground">+{cose.length - 1}</span>}
    </Link>
  );
}

const SALUTE = { healthy: { testo: "In salute", stile: VERDE }, at_risk: { testo: "A rischio", stile: AMBRA }, critical: { testo: "Critico", stile: ROSSO } };
export function SaluteCliente({ salute }: { salute: { health: string; score: number } | undefined }) {
  const voce = salute && SALUTE[salute.health as keyof typeof SALUTE];
  if (!salute || !voce) return <span className="text-xs text-muted-foreground">—</span>;
  return <Badge variant="outline" title={`${voce.testo}: ${salute.score} punti`} className={cn(ETICHETTA, "whitespace-nowrap tabular-nums", voce.stile)}>{voce.testo} {salute.score}</Badge>;
}

const RIQUADRI = ["bg-tinta-blue-700", "bg-tinta-violet-700", "bg-teal-700", "bg-orange-700", "bg-pink-700", "bg-tinta-sky-700", "bg-emerald-700", "bg-tinta-indigo-700"];
/** Logo, oppure iniziali su un colore che dipende dall'id: la stessa azienda ha sempre lo stesso. */
export function LogoCliente({ azienda, grande = false }: { azienda: { id: string; name: string; logo_url?: string | null }; grande?: boolean }) {
  const misura = grande ? "h-8 w-8 rounded-lg text-xs" : "h-6 w-6 rounded-md text-[10px]";
  if (azienda.logo_url) return <img width={32} height={32} loading="lazy" src={azienda.logo_url} alt="" className={cn("shrink-0 border bg-white object-contain", misura)} />;
  const indice = [...azienda.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 0) % RIQUADRI.length;
  const parole = azienda.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 place-items-center font-semibold uppercase text-white", misura, RIQUADRI[indice])}>
      {parole.length > 1 ? parole[0][0] + parole[1][0] : (parole[0] ?? "?").slice(0, 2)}
    </span>
  );
}

export function DataCliente({ azienda }: { azienda: { status: string; trial_ends_at: string | null; created_at: string } }) {
  const fine = azienda.trial_ends_at ? new Date(azienda.trial_ends_at) : null;
  if (azienda.status === "trial" && fine && isValid(fine)) {
    const giorni = differenceInDays(fine, new Date());
    const scaduta = isPast(fine);
    const colore = scaduta || giorni < 3 ? "text-red-700 dark:text-red-400" : giorni <= 7 ? "text-orange-800 dark:text-orange-300" : "text-green-700 dark:text-green-400";
    return <span className={cn("text-xs font-semibold", colore)} title={`La prova finisce il ${format(fine, "d MMMM yyyy", { locale: it })}`}>{scaduta ? "Prova finita" : giorni === 0 ? "Scade oggi" : `Prova ${giorni}gg`}</span>;
  }
  const dal = new Date(azienda.created_at);
  return <span className="text-xs tabular-nums text-muted-foreground">{isValid(dal) ? format(dal, "dd/MM/yyyy", { locale: it }) : "Data assente"}</span>;
}

/** Titolo di colonna: se si può ordinare è un pulsante, raggiungibile anche da tastiera. */
export function TitoloColonna<K extends string>({ children, campo, attivo, verso, onOrdina, larghezza, centro = false, title, className }: {
  children: ReactNode; campo?: K; attivo?: K | null; verso?: "asc" | "desc"; onOrdina?: (campo: K) => void; larghezza?: number; centro?: boolean; title?: string; className?: string;
}) {
  const usato = !!campo && attivo === campo;
  const Icona = !usato ? ArrowUpDown : verso === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead style={larghezza ? { width: larghezza } : undefined} title={title} className={cn(centro && "text-center", className)}
      aria-sort={usato ? (verso === "asc" ? "ascending" : "descending") : undefined}>
      {campo && onOrdina ? (
        <button type="button" onClick={() => onOrdina(campo)} className={cn("inline-flex items-center rounded uppercase tracking-wide hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", usato && "text-foreground")}>
          {children}<Icona aria-hidden="true" className={cn("ml-1 h-3 w-3 shrink-0", !usato && "opacity-40")} />
        </button>
      ) : children}
    </TableHead>
  );
}
