/**
 * /commercialista/aziende — legacy route.
 *
 * La lista aziende clienti è ora in /commercialista/clienti (AccountantClients).
 * Questa rotta sopravvive per retrocompatibilità link esterni / bookmark
 * e fa redirect immediato.
 */

import { Navigate } from "react-router-dom";

export default function AccountantCompaniesList() {
  return <Navigate to="/commercialista/clienti" replace />;
}
