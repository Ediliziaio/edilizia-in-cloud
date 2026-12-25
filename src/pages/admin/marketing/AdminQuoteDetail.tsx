/** Come in azienda (`ApriPreventivo`): il preventivo non ha più una pagina sua, l'indirizzo apre l'elenco col suo popup. */
import { Navigate, useLocation, useParams } from "react-router-dom";

export default function AdminQuoteDetail() {
  const { id } = useParams();
  const { state } = useLocation();
  return <Navigate replace to={`/admin/marketing/preventivi?apri=${encodeURIComponent(id ?? "")}`} state={state} />;
}
