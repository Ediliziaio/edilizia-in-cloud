import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { HardHat, Users } from "lucide-react";
import { isPast } from "date-fns";
import { Button } from "@/components/ui/button";
import { CanoneCliente, DataCliente, LogoCliente, PianoCliente, SaluteCliente, StatoCliente } from "@/components/admin/company/ClientCells";
import { dividiAziende, type DividiPer } from "@/components/admin/company/pipelineGroups";
import { formatCurrency } from "@/lib/formatters";
import { getAdminRevenueState, getCompanyMonthlyRevenue, isRevenueEligibleCompany } from "@/lib/adminRevenue";
import { cn } from "@/lib/utils";

export interface PipelineCompany {
  id: string;
  name: string;
  email?: string | null;
  status: string;
  created_at: string;
  trial_ends_at: string | null;
  logo_url: string | null;
  subscription_plans: { name: string; price_monthly: number; price_yearly?: number | null } | null;
  // Campi billing: stessa fonte dell'elenco, così i due totali non possono divergere.
  payment_method?: string | null;
  stripe_customer_id?: string | null;
  stripe_subscription_status?: string | null;
  is_platform_admin_company?: boolean | null;
}

interface CompanyPipelineViewProps<C extends PipelineCompany> {
  companies: C[];
  /** Quante aziende corrispondono in tutto: se sono di più si dice, non si tace. */
  totale: number;
  healthScores: Record<string, { score: number; health: string }>;
  /** null finché il dato non è letto: mai uno zero inventato. */
  staff: (id: string) => number | null;
  commesse: (id: string) => number | null;
  per?: DividiPer;
  accessi?: Record<string, string | null | undefined> | null;
  accesso: (id: string) => ReactNode;
  indirizzo: (id: string) => string;
  azioni: (company: C) => ReactNode;
}

const BORDO_SALUTE: Record<string, string> = { healthy: "border-l-emerald-500", at_risk: "border-l-orange-500", critical: "border-l-red-500" };
/** Schede disegnate per volta in ogni colonna: con centinaia di aziende la pagina resta scorrevole. */
const PER_VOLTA = 40;

function Numero({ icona: Icona, valore, nome }: { icona: typeof Users; valore: number | null; nome: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 tabular-nums" title={valore === null ? `${nome}: dato non disponibile` : `${nome}: ${valore}`}>
      <Icona aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" /><span className="sr-only">{nome}: </span>{valore ?? "N/D"}
    </span>
  );
}

function riassunto(aziende: PipelineCompany[], salute: Record<string, { health: string }>) {
  const voci: string[] = [];
  const pagano = aziende.filter(isRevenueEligibleCompany).length;
  const regalate = aziende.filter(c => getAdminRevenueState(c) === "complimentary").length;
  const finite = aziende.filter(c => c.status === "trial" && c.trial_ends_at && isPast(new Date(c.trial_ends_at))).length;
  const daSeguire = aziende.filter(c => ["at_risk", "critical"].includes(salute[c.id]?.health ?? "")).length;
  if (pagano) voci.push(pagano === 1 ? "1 paga" : `${pagano} pagano`);
  if (regalate) voci.push(regalate === 1 ? "1 regalata" : `${regalate} regalate`);
  if (finite) voci.push(finite === 1 ? "1 prova finita" : `${finite} prove finite`);
  if (daSeguire) voci.push(`${daSeguire} da seguire`);
  return voci.join(" · ") || "Niente da segnalare";
}

/** Clienti in colonne, divisi per stato o per un altro dato (vedi pipelineGroups). Ogni scheda ha gli stessi dati della riga dell'elenco. */
export function CompanyPipelineView<C extends PipelineCompany>({ companies, totale, healthScores, staff, commesse, per = "stato", accessi = null, accesso, indirizzo, azioni }: CompanyPipelineViewProps<C>) {
  const [mostrate, setMostrate] = useState<Record<string, number>>({});
  const colonne = useMemo(() => dividiAziende(companies, per, { salute: healthScores, accessi }), [companies, per, healthScores, accessi]);
  const sola = colonne.length === 1;
  // Sugli schermi larghi la colonna più piena prende il posto di due, se le altre sono molto più corte.
  const piena = [...colonne].sort((a, b) => b.aziende.length - a.aziende.length)[0];
  const doppia = piena && piena.aziende.length > 8 && piena.aziende.length > companies.length / 2 ? piena.key : null;
  const misure = {
    // Oltre quattro colonne si scorre comunque: tanto vale che i nomi si leggano.
    "--minima": colonne.length > 4 ? "270px" : "235px",
    "--colonne": `repeat(${colonne.length}, minmax(var(--minima), 1fr))`,
    "--colonne-larghe": colonne.map(c => (c.key === doppia ? "minmax(500px, 2fr)" : "minmax(var(--minima), 1fr)")).join(" "),
  } as CSSProperties;

  return (
    <div className="space-y-2">
      {totale > companies.length && <p role="note" className="text-xs text-orange-800 dark:text-orange-300">Mostro le prime {companies.length} aziende di {totale.toLocaleString("it-IT")}: usa la ricerca o i filtri per vedere le altre.</p>}
      <div style={misure} className="flex snap-x gap-3 overflow-x-auto pb-1 xl:grid xl:grid-cols-[var(--colonne)] min-[1600px]:grid-cols-[var(--colonne-larghe)]">
        {colonne.map(({ key, label, testata, numero, aziende }) => {
          const canone = aziende.reduce((s, c) => s + (isRevenueEligibleCompany(c) ? getCompanyMonthlyRevenue(c) : 0), 0);
          const blocco = `${per}:${key}`;
          const quante = mostrate[blocco] ?? PER_VOLTA;
          return (
            <section key={key} aria-label={`${label}: ${aziende.length} aziende`} className={cn("snap-start xl:w-auto xl:max-w-none", sola ? "w-full" : "w-[82vw] max-w-[300px] shrink-0")}>
              <header className={cn("mb-2 rounded-lg border border-t-4 px-2.5 py-1.5", testata)}>
                <div className="flex items-center gap-2">
                  <h2 title={label} className="min-w-0 truncate text-sm font-semibold">{label}</h2>
                  <span className={cn("shrink-0 rounded-full px-1.5 text-[11px] font-semibold leading-5 tabular-nums", numero)}>{aziende.length}</span>
                  {canone > 0 && <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-emerald-800 dark:text-emerald-300" title="Somma di quello che entra davvero ogni mese">{formatCurrency(canone)}<span className="text-xs font-normal">/mese</span></span>}
                </div>
                <p className="truncate text-xs text-muted-foreground">{riassunto(aziende, healthScores)}</p>
              </header>
              <div className="overflow-y-auto overscroll-y-auto max-md:max-h-[65dvh] md:max-h-[calc(100dvh-17.5rem)]">
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-1.5">
                  {aziende.slice(0, quante).map(c => (
                    <li key={c.id} data-scheda={c.id} className={cn("relative min-w-0 space-y-1 rounded-lg border border-l-4 bg-card py-1.5 pl-2 pr-1.5 transition-colors hover:bg-muted/50 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring", BORDO_SALUTE[healthScores[c.id]?.health] ?? "border-l-slate-300")}>
                      <div className="flex items-center gap-1.5">
                        <LogoCliente azienda={c} />
                        <Link to={indirizzo(c.id)} title={[c.name, c.email].filter(Boolean).join(" · ")}
                          className="min-w-0 flex-1 truncate text-sm font-semibold outline-none after:absolute after:inset-0 after:content-['']">{c.name}</Link>
                        <span className="relative z-10 flex shrink-0 items-center">{azioni(c)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0"><PianoCliente piano={c.subscription_plans} /></span>
                        <span className="shrink-0"><CanoneCliente azienda={c} importo={getCompanyMonthlyRevenue(c)} conta={isRevenueEligibleCompany(c)} /></span>
                        <span className="ml-auto shrink-0">{per === "stato" ? healthScores[c.id] && <SaluteCliente salute={healthScores[c.id]} /> : <StatoCliente stato={c.status} />}</span>
                      </div>
                      <div className="flex items-center gap-2.5 text-xs">
                        <Numero icona={Users} valore={staff(c.id)} nome="Staff" />
                        <Numero icona={HardHat} valore={commesse(c.id)} nome="Commesse" />
                        <span className="min-w-0 truncate" title="Ultimo accesso">{accesso(c.id)}</span>
                        <span className="ml-auto shrink-0"><DataCliente azienda={c} /></span>
                      </div>
                    </li>
                  ))}
                </ul>
                {aziende.length > quante && (
                  <Button type="button" variant="outline" size="sm" className="mt-1.5 w-full" onClick={() => setMostrate(m => ({ ...m, [blocco]: quante + PER_VOLTA }))}>
                    Mostra altre {Math.min(PER_VOLTA, aziende.length - quante)}
                  </Button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
