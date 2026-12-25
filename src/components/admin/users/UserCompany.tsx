import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { differenceInCalendarDays, format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PianoCliente, StatoCliente } from "@/components/admin/company/ClientCells";
import { Riquadro } from "@/components/admin/users/UserSection";
import { useAdminUserCompanies, useAdminUserCompanyState, type StatoAzienda } from "@/hooks/superadmin/useAdminUserHistory";
import { getAdminRevenueState, getCompanyMonthlyRevenue } from "@/lib/adminRevenue";
import { clientDetailHref } from "@/lib/admin/clientNavigation";
import { nomeRuolo } from "@/lib/admin/userDirectory";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

const STATO_ACCESSO: Record<string, string> = { invited: "invitato", suspended: "sospeso" };
const COLLEGAMENTO = "text-primary underline-offset-2 hover:underline dark:text-blue-300";
const VERDE = "text-emerald-800 dark:text-emerald-300";
const AMBRA = "text-orange-800 dark:text-orange-300";
const ROSSO = "text-red-700 dark:text-red-400";

/** Stessa regola del ricavo nella pagina Clienti, detta a parole. */
function pagamento(a: StatoAzienda): { testo: string; colore?: string } {
  switch (getAdminRevenueState(a)) {
    case "platform": return { testo: "Azienda della piattaforma" };
    case "paying": return { testo: `Paga ${formatCurrency(getCompanyMonthlyRevenue(a))} al mese`, colore: VERDE };
    case "complimentary": return { testo: "Regalato: non paga", colore: AMBRA };
    case "free_plan": return { testo: "Piano gratuito" };
    default: return { testo: a.status === "trial" ? "Non ancora: è in prova" : "Non paga", colore: a.status === "trial" ? undefined : ROSSO };
  }
}

function prova(a: StatoAzienda): { testo: string; colore: string } | null {
  const fine = a.trial_ends_at ? new Date(a.trial_ends_at) : null;
  if (a.status !== "trial" || !fine || !isValid(fine)) return null;
  const data = format(fine, "d MMM yyyy", { locale: it });
  const giorni = differenceInCalendarDays(fine, new Date());
  if (fine.getTime() < Date.now()) return { testo: `Finita il ${data}`, colore: ROSSO };
  if (giorni === 0) return { testo: "Finisce oggi", colore: ROSSO };
  return { testo: `${giorni === 1 ? "Finisce domani" : `Ancora ${giorni} giorni`}, fino al ${data}`, colore: giorni < 3 ? ROSSO : giorni <= 7 ? AMBRA : VERDE };
}

function Dato({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="shrink-0 text-xs text-muted-foreground">{nome}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

function Stato({ id }: { id: string }) {
  const { data, error, isLoading, refetch } = useAdminUserCompanyState(id);
  if (isLoading) return <Skeleton className="h-20 w-full" />;
  if (error || !data) return (
    <div role="alert" className="flex items-center justify-between gap-2 text-destructive">
      <p>{error ? "Impossibile caricare piano e pagamenti." : "Piano e pagamenti non visibili con i tuoi permessi."}</p>
      {!!error && <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => void refetch()}>Riprova</Button>}
    </div>
  );
  const paga = pagamento(data);
  const fineProva = prova(data);
  return (
    <dl className="space-y-2">
      <Dato nome="Stato"><StatoCliente stato={data.status ?? ""} /></Dato>
      <Dato nome="Piano"><PianoCliente piano={data.subscription_plans} /></Dato>
      <Dato nome="Pagamento"><span className={paga.colore}>{paga.testo}</span></Dato>
      {fineProva && <Dato nome="Prova"><span className={fineProva.colore}>{fineProva.testo}</span></Dato>}
    </dl>
  );
}

/** Azienda della persona con stato, piano e pagamento, poi le altre a cui accede. */
export function UserCompany({ utente }: { utente: AdminUserRow }) {
  const aziende = useAdminUserCompanies(utente.id);
  const altre = (aziende.data ?? []).filter((a) => a.id !== utente.azienda_id);
  return (
    <Riquadro titolo="Azienda">
      <div className="space-y-2 text-sm">
        {utente.azienda_id ? (
          <>
            <Link className={cn(COLLEGAMENTO, "block break-words font-semibold")} to={clientDetailHref(utente.azienda_id, "")}>{utente.azienda_nome ?? "Apri azienda"}</Link>
            <Stato id={utente.azienda_id} />
          </>
        ) : <p className="font-medium">Senza azienda principale</p>}
        {aziende.error ? (
          <p role="alert" className="text-destructive">Impossibile caricare le altre aziende.</p>
        ) : altre.length > 0 && (
          <div className="border-t pt-2">
            <p className="text-xs text-muted-foreground">Accede anche a</p>
            <ul>
              {altre.map((a) => (
                <li key={a.id} className="font-medium">
                  <Link className={COLLEGAMENTO} to={clientDetailHref(a.id, "")}>{a.nome}</Link>
                  <span className="text-xs font-normal text-muted-foreground"> · {[nomeRuolo(a.ruolo), STATO_ACCESSO[a.stato]].filter(Boolean).join(", ")}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Riquadro>
  );
}
