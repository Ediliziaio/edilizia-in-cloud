import { memo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Mail, Phone } from "lucide-react";
import { differenceInDays, format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { CanoneCliente } from "@/components/admin/company/ClientCells";
import { CompanyTagsCell } from "@/components/admin/company/CompanyTagsCell";
import { NotaRapida } from "@/components/admin/company/NotaRapida";
import { Riquadro, UltimoAccesso } from "@/components/admin/users/UserBadges";
import { useAdminUsers } from "@/hooks/superadmin/useAdminUsers";
import { useAnagraficaCliente } from "@/hooks/superadmin/useAnagraficaCliente";
import type { ServerHealthScore } from "@/hooks/useHealthScores";
import { clientDetailHref } from "@/lib/admin/clientNavigation";
import { cosaFareAzienda } from "@/lib/admin/cosaFareAzienda";
import { nomePersona, nomeRuolo } from "@/lib/admin/userDirectory";
import type { AdminRevenueCompanyLike } from "@/lib/adminRevenue";
import { companyHealthFactors } from "@/lib/companyHealthConsistency";
import { getOnboardingPct } from "@/lib/companyUtils";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface Props {
  company: AdminRevenueCompanyLike & { id: string; name?: string | null; email?: string | null; status?: string | null; payment_method?: string | null; trial_ends_at?: string | null };
  /** Filtri dell'elenco, per tornarci dalla scheda. */
  lista?: string;
  orderStats?: { count: number; totalValue: number; lastOrderDate: string | null };
  ordersAvailable?: boolean;
  activityAvailable?: boolean;
  staffCount?: number | null;
  /** Clienti finali con un account nel portale. */
  portalCount?: number | null;
  healthData?: { score: number; order_count: number; user_count: number; has_customers: boolean; has_staff: boolean; serverHealth?: ServerHealthScore };
  planLimits?: { max_orders: number | null; max_users: number | null };
  planInfo?: { name: string; price_monthly: number; monthly_revenue?: number; counts_as_revenue?: boolean };
  /** null = nessuno è mai entrato, undefined = non si sa. */
  lastAccess?: string | null;
  latestNote?: { content: string; created_at: string; authorName: string };
  tags: Array<{ id: string; tag: string; color: string }>;
}

const PAGAMENTI: Record<string, string> = {
  stripe: "Carta (Stripe)", bank_transfer: "Bonifico", bonifico: "Bonifico", sepa_debit: "Addebito SEPA", other: "Altro",
  comped: "Regalato", complimentary: "Regalato", comp: "Regalato", gift: "Regalato", gifted: "Regalato", omaggio: "Regalato", gratis: "Regalato", manual_free: "Regalato",
  none: "Non impostato", "": "Non impostato", free: "Non impostato", trial: "Non impostato",
};
const PRIORITA = {
  high: "border-red-300 bg-red-50 text-red-900 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-100",
  medium: "border-orange-300 bg-orange-50 text-orange-950 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-100",
  low: "border-sky-300 bg-sky-50 text-sky-950 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100",
};
const FATTORI: Record<string, string> = { Login: "Accessi", Ordini: "Commesse", Team: "Squadra", Engagement: "Uso costante" };
const LINK = "text-xs font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300";

function Riquadri({ titolo, colore, lato, children }: { titolo: string; colore: string; lato?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={titolo} className={cn("min-w-0 rounded-md border border-t-[3px] bg-card px-3 py-2", colore)}>
      <div className="mb-1.5 flex items-center justify-between gap-2"><h3 className="text-[13px] font-semibold">{titolo}</h3>{lato}</div>
      {children}
    </section>
  );
}

function Voce({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-xs text-muted-foreground">{nome}</dt>
      <dd className="min-w-0 truncate text-right text-[13px] font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** Quanto resta del limite: un limite mancante non è «illimitato». */
function Uso({ usati, limite }: { usati: number | null; limite: number | null | undefined }) {
  const testo = limite === -1 ? "Illimitati" : limite === 0 ? "0 · bloccati" : limite == null ? "Limite non specificato" : limite.toLocaleString("it-IT");
  const quota = usati !== null && limite != null && limite > 0 ? usati / limite : 0;
  return (
    <span className={quota >= 0.9 ? "text-red-700 dark:text-red-400" : quota >= 0.7 ? "text-orange-800 dark:text-orange-300" : undefined}>
      {usati?.toLocaleString("it-IT") ?? "N/D"} <span className="text-xs font-normal opacity-80">/ {testo}</span>
    </span>
  );
}

function Persone({ azienda, staff, clienti }: { azienda: string; staff?: number | null; clienti?: number | null }) {
  const { data, isLoading, error, refetch } = useAdminUsers({ companyId: azienda, pageSize: 4 });
  return (
    <Riquadri titolo="Persone" colore="border-t-sky-500" lato={data && data.total > 0 && <Link className={LINK} to={`/admin/utenti?azienda=${azienda}`}>{data.total > 4 ? `Tutte (${data.total})` : "Apri in Utenti"}</Link>}>
      {staff != null && clienti != null && staff + clienti > 0 && <p className="mb-1 text-xs text-muted-foreground"><span className="font-semibold text-foreground">{staff}</span> staff, <span className="font-semibold text-foreground">{clienti}</span> {clienti === 1 ? "cliente" : "clienti"} del portale</p>}
      {isLoading ? <p className="text-xs text-muted-foreground">Carico le persone…</p>
        : error ? <p className="text-xs text-muted-foreground">Persone non disponibili. <button type="button" className={LINK} onClick={() => void refetch()}>Riprova</button></p>
        : !data?.rows.length ? <p className="text-xs text-muted-foreground">Nessun account: qui non può entrare nessuno.</p>
        : (
          <ul className="space-y-1">
            {data.rows.map(u => (
              <li key={u.id}>
                <Link to={`/admin/utenti?azienda=${azienda}&utente=${u.id}`} title={u.email ?? undefined} className="-mx-1 flex items-center gap-2 rounded px-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Riquadro utente={u} />
                  <span className="min-w-0 flex-1 truncate text-[13px]"><span className="font-medium">{nomePersona(u)}</span> <span className="text-xs text-muted-foreground">{u.ruoli?.[0] ? nomeRuolo(u.ruoli[0]) : "Nessun ruolo"}</span></span>
                  <span className="shrink-0"><UltimoAccesso utente={u} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </Riquadri>
  );
}

/**
 * Dettaglio che si apre sotto la riga di un cliente. Non ripete quello che la
 * riga dice già (stato, salute, date): mostra cosa fare, chi c'è dentro e i contatti.
 */
export const CompanyExpandedRow = memo(function CompanyExpandedRow({
  company, lista = "", orderStats, healthData, planLimits, planInfo, latestNote, tags, ordersAvailable = true, activityAvailable = true, staffCount, portalCount, lastAccess,
}: Props) {
  const anagrafica = useAnagraficaCliente(company.id);
  const scheda = (tab?: string) => clientDetailHref(company.id, lista, tab);
  const ultima = ordersAvailable && orderStats?.lastOrderDate ? new Date(orderStats.lastOrderDate) : null;
  const ultimaCommessa = ultima && isValid(ultima) ? ultima : null;
  const avvio = activityAvailable && healthData ? getOnboardingPct(healthData) : null;
  const metodo = (company.payment_method ?? "").trim().toLowerCase();
  const voci = companyHealthFactors(healthData?.serverHealth);
  // Un punteggio con tutte le voci a zero vuol dire voci non salvate, non zero attività.
  const fattori = healthData?.score && voci.every(v => !v.score) ? [] : voci;
  const azioni = cosaFareAzienda({
    id: company.id,
    status: company.status || "trial",
    trialEndsAt: company.trial_ends_at ?? null,
    onboardingPct: avvio,
    daysSinceLastOrder: ultimaCommessa ? differenceInDays(new Date(), ultimaCommessa) : null,
    paymentMethod: metodo,
    stripeStatus: company.stripe_subscription_status,
    lastAccess,
  });
  const a = anagrafica.data;
  const sede = a && [a.legal_address, [a.legal_postal_code, a.legal_city, a.legal_province && `(${a.legal_province})`].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const contatti = a ? [
    { nome: "Ragione sociale", valore: a.business_name }, { nome: "Telefono", valore: a.phone }, { nome: "P. IVA", valore: a.vat_number },
    { nome: "Cod. fiscale", valore: a.fiscal_code !== a.vat_number ? a.fiscal_code : null }, { nome: "PEC", valore: a.pec },
    { nome: "Codice SDI", valore: a.sdi_code }, { nome: "Sede", valore: sede }, { nome: "Sito", valore: a.website },
  ].filter(v => v.valore) : [];
  // Senza questi non si può chiamare o fatturare. Per la fattura basta uno tra PEC e codice SDI.
  const mancano = a ? [!a.phone && "telefono", !a.vat_number && "partita IVA", !a.pec && !a.sdi_code && "PEC o codice SDI", !a.legal_city && "sede"].filter(Boolean) : [];

  return (
    <div className="space-y-2 whitespace-normal" onClick={e => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2">
        {azioni.length > 0 ? (
          <ul aria-label="Cosa fare" className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {azioni.map(({ icon: Icona, message, priority, tab }) => (
              <li key={message}>
                <Link to={scheda(tab)} className={cn("flex min-h-8 items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", PRIORITA[priority])}>
                  <Icona aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />{message}
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="flex flex-1 items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"><CheckCircle2 aria-hidden="true" className="h-4 w-4" />Niente da fare adesso</p>}
        <div className="flex shrink-0 gap-1.5">
          {a?.phone && <Button asChild variant="outline" size="sm" className="h-8 gap-1.5"><a href={`tel:${a.phone.replace(/[^\d+]/g, "")}`}><Phone className="h-3.5 w-3.5" />Chiama</a></Button>}
          {company.email && <Button asChild variant="outline" size="sm" className="h-8 gap-1.5"><a href={`mailto:${company.email}`} title={company.email}><Mail className="h-3.5 w-3.5" />Email</a></Button>}
          <Button asChild size="sm" className="h-8 gap-1.5"><Link to={scheda()}>Apri scheda<ArrowRight className="h-3.5 w-3.5" /></Link></Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Riquadri titolo="Abbonamento" colore="border-t-violet-500" lato={<Link className={LINK} to={scheda("abbonamento")}>Gestisci</Link>}>
          <dl className="space-y-1">
            <Voce nome="Entra al mese">{planInfo ? <CanoneCliente azienda={company} importo={planInfo.monthly_revenue ?? planInfo.price_monthly} conta={!!planInfo.counts_as_revenue} /> : "Nessun piano"}</Voce>
            {planInfo && !planInfo.counts_as_revenue && planInfo.price_monthly > 0 && <Voce nome="Prezzo del piano">{formatCurrency(planInfo.price_monthly)}</Voce>}
            <Voce nome="Pagamento">{PAGAMENTI[metodo] ?? company.payment_method}</Voce>
            <Voce nome="Staff"><Uso usati={staffCount !== undefined ? staffCount : activityAvailable && healthData ? healthData.user_count : null} limite={planLimits?.max_users} /></Voce>
            <Voce nome="Commesse"><Uso usati={ordersAvailable ? orderStats?.count ?? 0 : null} limite={planLimits?.max_orders} /></Voce>
          </dl>
        </Riquadri>

        <Riquadri titolo="Quanto la usa" colore="border-t-emerald-500" lato={avvio !== null && <Link className={LINK} to={scheda("onboarding")}>Avvio {avvio}%</Link>}>
          {fattori.length > 0 ? (
            <dl className="space-y-1">
              {fattori.map(f => (
                <div key={f.label} className="flex items-center gap-2 text-xs">
                  <dt className="w-24 shrink-0 text-muted-foreground">{FATTORI[f.label] ?? f.label}</dt>
                  <dd className="flex flex-1 items-center gap-2 tabular-nums">
                    <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", f.color)} style={{ width: `${(f.score / f.maxScore) * 100}%` }} /></span>
                    <span className="w-10 text-right font-medium">{f.score}/{f.maxScore}</span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : <p className="text-xs text-muted-foreground">{voci.length ? "Il dettaglio del punteggio non è disponibile." : "Punteggio non ancora calcolato per questa azienda."}</p>}
          <dl className="mt-1.5 space-y-1 border-t pt-1.5">
            <Voce nome="Valore commesse">{ordersAvailable ? formatCurrency(orderStats?.totalValue ?? 0) : "N/D"}</Voce>
            <Voce nome="Ultima commessa">{!ordersAvailable ? "N/D" : ultimaCommessa ? format(ultimaCommessa, "d MMM yyyy", { locale: it }) : "Nessuna"}</Voce>
          </dl>
        </Riquadri>

        <Persone azienda={company.id} staff={staffCount} clienti={portalCount} />

        <Riquadri titolo="Contatti e fatturazione" colore="border-t-orange-500" lato={<Link className={LINK} to={scheda("dettagli")}>{mancano.length ? "Completa" : "Modifica"}</Link>}>
          {anagrafica.isLoading ? <p className="text-xs text-muted-foreground">Carico i contatti…</p>
            : anagrafica.error ? <p className="text-xs text-muted-foreground">Contatti non disponibili. <button type="button" className={LINK} onClick={() => void anagrafica.refetch()}>Riprova</button></p>
            : (
              <dl className="space-y-1">
                {company.email && <Voce nome="Email"><span title={company.email}>{company.email}</span></Voce>}
                {contatti.map(v => <Voce key={v.nome} nome={v.nome}><span title={v.valore!}>{v.valore}</span></Voce>)}
              </dl>
            )}
          {mancano.length > 0 && <p className="mt-1.5 rounded bg-orange-50 px-2 py-1 text-xs text-orange-950 dark:bg-orange-950 dark:text-orange-100"><span className="font-semibold">Mancano:</span> {mancano.join(", ")}</p>}
        </Riquadri>
      </div>

      <div className="flex flex-wrap items-start gap-x-4 gap-y-1.5 rounded-md border bg-card px-3 py-1.5 text-xs">
        <NotaRapida azienda={{ id: company.id, name: company.name ?? "questa azienda" }} note={scheda("note")} ultima={latestNote} />
        <div className="flex items-center gap-2"><span className="text-muted-foreground">Etichette</span><CompanyTagsCell companyId={company.id} tags={tags} /></div>
      </div>
    </div>
  );
});
