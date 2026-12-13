import { Navigate, useLocation, useParams } from "react-router-dom";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { idComputoValido } from "@/lib/computo/percorsiComputo";

const QuoteBuilder = lazy(
  () => import("@/pages/azienda/marketing/QuoteBuilder"),
);

export function ModificaPreventivoStorico() {
  const { id } = useParams();
  return id && idComputoValido(id) ? (
    <QuoteBuilder />
  ) : (
    <NuovoPreventivoUnificato />
  );
}

export function NuovoPreventivoUnificato() {
  const { search } = useLocation();
  return (
    <Navigate
      replace
      to={{ pathname: "/azienda/marketing/preventivi/nuovo", search }}
    />
  );
}
