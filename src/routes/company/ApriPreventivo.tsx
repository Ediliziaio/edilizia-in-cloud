/**
 * `/azienda/marketing/preventivi/:id` non è più una pagina (25/12/2026, richiesta del titolare): apre l'elenco con
 * il popup di quel preventivo. L'indirizzo resta buono perché lo usano notifiche, email, commesse e segnalibri.
 */
import { Navigate, useLocation, useParams } from "react-router-dom";

export default function ApriPreventivo() {
  const { id } = useParams();
  const { state } = useLocation();
  return <Navigate replace to={`/azienda/marketing/preventivi?apri=${encodeURIComponent(id ?? "")}`} state={state} />;
}
