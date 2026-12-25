/**
 * «Torna indietro» dalle impostazioni del superadmin riporta alla pagina da cui si è entrati, non sempre alla
 * dashboard. La ricorda AdminLayout a ogni pagina fuori dalle impostazioni.
 *
 * I vecchi indirizzi che rimandano da soli nelle impostazioni (es. /admin/marketing/lead-forms → Integrazioni col
 * popup Facebook aperto) NON sono pagine: ricordarli faceva riaprire il popup a ogni «Torna indietro» (22/12/2026).
 */
import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// «:2»: chi aveva già in memoria uno di quegli indirizzi riparte pulito.
const CHIAVE = "admin:prima-delle-impostazioni:2";

export function paginaPrimaDelleImpostazioni(): string {
  try {
    const p = sessionStorage.getItem(CHIAVE);
    return p && p.startsWith("/admin") && !p.startsWith("/admin/impostazioni") ? p : "/admin";
  } catch {
    return "/admin";
  }
}

export function useRicordaPrimaDelleImpostazioni() {
  const { pathname, search } = useLocation();
  const tipo = useNavigationType();
  // Che cosa c'era in memoria prima dell'ultima pagina segnata; null = si è già nelle impostazioni.
  const sostituita = useRef<{ valore: string | null } | null>(null);
  useEffect(() => {
    try {
      if (!pathname.startsWith("/admin/impostazioni")) {
        const inMemoria = sessionStorage.getItem(CHIAVE);
        if (inMemoria === pathname + search) return;
        sostituita.current = { valore: inMemoria };
        sessionStorage.setItem(CHIAVE, pathname + search);
        return;
      }
      // Entrati per sostituzione: l'indirizzo appena segnato era un rimando, si rimette quello di prima.
      if (tipo === "REPLACE" && sostituita.current) {
        const { valore } = sostituita.current;
        if (valore === null) sessionStorage.removeItem(CHIAVE);
        else sessionStorage.setItem(CHIAVE, valore);
      }
      sostituita.current = null;
    } catch { /* senza storage si torna a /admin */ }
  }, [pathname, search, tipo]);
}
