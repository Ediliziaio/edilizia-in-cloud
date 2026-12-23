/** Nel gestionale del cliente, per chi ci è entrato dall'area agenzia: per chi sta lavorando, e la strada per tornare. */
import { ArrowLeft, Megaphone } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { leggiIngresso } from "@/lib/agenzia/ingresso";

export function FasciaAgenzia() {
  const { effectiveCompany } = useAuth();
  const ingresso = leggiIngresso();
  if (!ingresso || !effectiveCompany || ingresso.companyId !== effectiveCompany.id) return null;
  const cliente = effectiveCompany.name || ingresso.cliente;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-sky-200 bg-sky-50 px-4 py-1.5 text-xs text-sky-950 print:hidden dark:border-sky-900 dark:bg-sky-950 dark:text-sky-100">
      <Megaphone aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">Stai lavorando per <b className="font-semibold">{cliente}</b>{ingresso.operatore && <> come <b className="font-semibold">{ingresso.operatore}</b></>}, dall&apos;area agenzia.</span>
      <Link to={ingresso.ritorno} className="inline-flex min-h-8 items-center gap-1 font-semibold underline-offset-2 hover:underline lg:min-h-6"><ArrowLeft aria-hidden="true" className="size-3.5" /> Torna all&apos;area agenzia</Link>
    </div>
  );
}
