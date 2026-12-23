import { useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useAccediComeUtente, ruoloDiIngresso } from "@/hooks/superadmin/useAccediComeUtente";
import { useAdminUserActions, type AdminUserRow } from "@/hooks/superadmin/useAdminUsers";
import { nomePersona } from "@/lib/admin/userDirectory";
import type { Azione } from "@/components/admin/users/UserConfirmDialog";

interface Richiesta { azione: Azione; utente: AdminUserRow; origine: HTMLElement; ripiego?: () => void }

/**
 * Azioni su un account: una strada sola per la riga dell'elenco e per la finestra,
 * sempre con conferma. `scheda` è la finestra aperta: se cambia, una conferma non resta appesa.
 */
export function useAzioniUtente(scheda: string | null) {
  const { setBlocked, revokeSessions, resetPassword, correggi, insieme } = useAdminUserActions();
  const { user: io, role } = useAuth();
  const { accedi, inCorso: entrando } = useAccediComeUtente();
  const [richiesta, setRichiesta] = useState<Richiesta | null>(null);
  const [motivo, setMotivo] = useState("");
  const invio = useRef(false);
  const ultima = useRef<Richiesta | null>(null);
  const occupato = !!(setBlocked.isPending || revokeSessions.isPending || resetPassword.isPending || correggi.isPending || entrando);

  const [perScheda, setPerScheda] = useState(scheda);
  if (perScheda !== scheda) {
    setPerScheda(scheda);
    setRichiesta(null);
    setMotivo("");
  }

  const chiedi = (azione: Azione, utente: AdminUserRow, origine: HTMLElement, ripiego?: () => void) => {
    const nuova = { azione, utente, origine, ripiego };
    ultima.current = nuova;
    setMotivo("");
    setRichiesta(nuova);
  };

  const conferma = () => {
    if (!richiesta || invio.current) return;
    const { azione, utente } = richiesta;
    invio.current = true;
    const esito = { onSuccess: () => setRichiesta(null), onSettled: () => { invio.current = false; } };
    if (azione.tipo === "blocca") setBlocked.mutate({ userId: utente.id, blocked: true, reason: motivo.trim() || "Bloccato dall'amministratore" }, esito);
    else if (azione.tipo === "sblocca") setBlocked.mutate({ userId: utente.id, blocked: false }, esito);
    else if (azione.tipo === "entra") {
      const ruolo = ruoloDiIngresso(utente.ruoli ?? []);
      if (!ruolo || !utente.email) { invio.current = false; return; }
      void accedi({ email: utente.email, nome: nomePersona(utente), ruolo }).then((entrato) => { if (entrato) setRichiesta(null); }).finally(esito.onSettled);
    }
    else if (azione.tipo === "reset") resetPassword.mutate({ userId: utente.id }, esito);
    else if (azione.tipo === "rimanda") resetPassword.mutate({ userId: utente.id, rimanda: true }, esito);
    else revokeSessions.mutate({ userId: utente.id, sessionId: azione.tipo === "chiudi-una" ? azione.sessionId : undefined }, esito);
  };

  const eProprio = (utente: AdminUserRow) => utente.id === io?.id;

  return {
    chiedi,
    occupato,
    correggi,
    insieme,
    eProprio,
    superadmin: role === "super_admin",
    finestra: {
      azione: richiesta?.azione ?? null,
      utente: richiesta?.utente ?? null,
      proprio: !!richiesta && eProprio(richiesta.utente),
      inCorso: occupato,
      motivo,
      onMotivo: setMotivo,
      onConferma: conferma,
      onAnnulla: () => { if (!invio.current) setRichiesta(null); },
      onFocusRitorno: () => {
        const da = ultima.current?.origine;
        // Dopo un blocco la riga può essere uscita dalla vista: il focus non deve perdersi.
        if (da?.isConnected && !(da as HTMLButtonElement).disabled) da.focus(); else ultima.current?.ripiego?.();
      },
    },
  };
}

export type AzioniUtente = ReturnType<typeof useAzioniUtente>;
