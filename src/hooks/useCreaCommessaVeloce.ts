/**
 * Crea la commessa dalla Programmazione, in una volta sola (29/11/2026).
 *
 * Prima il cliente, se è nuovo (edge `create-customer`, senza portale e senza
 * email di benvenuto: serve la sola anagrafica), poi `create_order_atomic`.
 * Il tentativo ha un suo identificativo: un secondo invio non crea una seconda
 * commessa, la RPC restituisce quella di prima (`gia_creata`).
 */
import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { useAuth } from "@/contexts/AuthContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { usePermissions } from "@/hooks/usePermissions";
import { createAuthorizedOrder } from "@/lib/authorization/orders";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { companyCustomersKeys } from "@/hooks/useCompanyCustomers";
import {
  commessaDaRiga,
  SELECT_COMMESSA,
  type RigaCommessa,
} from "@/hooks/useProgrammazioneGiornata";
import type { CommessaGiorno } from "@/lib/programmazione/giornata";
import {
  controllaCommessaVeloce,
  payloadCommessaVeloce,
  spezzaNome,
  type DatiCommessaVeloce,
  type ErroriCommessaVeloce,
  type EsitoCommessaVeloce,
} from "@/lib/orders/commessaVeloce";

export type FaseCreazione = "ferma" | "cliente" | "commessa";

function messaggioEdge(
  error: unknown,
  dati: { error?: string } | null,
): string {
  if (dati?.error) return dati.error;
  const e = error as { message?: string } | null;
  return e?.message || "Il cliente non è stato creato.";
}

export function useCreaCommessaVeloce() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const userId = user?.id;
  const access = useOrderAuthorization();
  const permissions = usePermissions();
  const qc = useQueryClient();
  const [fase, setFase] = useState<FaseCreazione>("ferma");
  const [errori, setErrori] = useState<ErroriCommessaVeloce | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  // Lo stesso tentativo per tutta la vita del modulo: il secondo invio non duplica.
  const tentativo = useRef<string>(crypto.randomUUID());

  const crea = useCallback(
    async (
      d: DatiCommessaVeloce,
    ): Promise<{
      esito: EsitoCommessaVeloce;
      commessa: CommessaGiorno;
    } | null> => {
      setErrore(null);
      const sbagliati = controllaCommessaVeloce(d);
      setErrori(sbagliati);
      if (sbagliati) return null;
      if (!companyId) {
        setErrore("Azienda non trovata.");
        return null;
      }
      // Refuse before creating a customer: a denied job must not leave an
      // unrelated new customer behind. Customer creation retains its own right.
      if (!access.create) {
        setErrore("Non hai il permesso di creare commesse.");
        return null;
      }
      if (
        !d.clienteId &&
        !permissions.canEditCustomers &&
        !permissions.canEditOrders
      ) {
        setErrori({
          cliente:
            "Scegli un cliente esistente: non hai il permesso di crearne uno nuovo.",
        });
        return null;
      }

      try {
        let clienteId = d.clienteId;
        if (!clienteId) {
          setFase("cliente");
          const { first_name, last_name } = spezzaNome(d.clienteNuovo ?? "");
          const { data, error } = await supabase.functions.invoke(
            "create-customer",
            {
              body: {
                company_id: companyId,
                is_business: false,
                first_name,
                last_name,
                create_portal_account: false,
                send_welcome_email: false,
              },
            },
          );
          const risposta = data as {
            error?: string;
            customer?: { id?: string };
            user_id?: string;
            customer_id?: string;
          } | null;
          if (error || risposta?.error) {
            setErrori({ cliente: messaggioEdge(error, risposta) });
            return null;
          }
          clienteId =
            risposta?.customer?.id ??
            risposta?.user_id ??
            risposta?.customer_id ??
            null;
          if (!clienteId) {
            setErrori({ cliente: "Il cliente non è stato creato." });
            return null;
          }
          void qc.invalidateQueries({
            queryKey: companyCustomersKeys.byCompany(companyId),
          });
        }

        setFase("commessa");
        const payload = payloadCommessaVeloce(
          d,
          companyId,
          clienteId,
          tentativo.current,
        );
        const { data, error } = access.scoped
          ? {
              data: await createAuthorizedOrder({
                companyId,
                data: payload,
                items: [],
                installments: [],
              }),
              error: null,
            }
          : await supabase.rpc("create_order_atomic", {
              p_order_data: payload as Json,
              p_items: [],
              p_installments: [],
            p_user_id: userId,
            });
        if (error) {
          setErrore(error.message);
          return null;
        }
        const risposta = data as {
          id?: string;
          success?: boolean;
          gia_creata?: boolean;
        } | null;
        if (!risposta?.id) {
          setErrore("La commessa non è stata creata.");
          return null;
        }

        // Si rilegge la riga vera: così l'intervento nasce col codice assegnato
        // dal trigger, l'indirizzo e le coordinate.
        const { data: riga } = await supabase
          .from("orders")
          .select(SELECT_COMMESSA)
          .eq("id", risposta.id)
          .maybeSingle();
        const commessa = riga
          ? commessaDaRiga(riga as unknown as RigaCommessa)
          : ({
              id: risposta.id,
              codice: null,
              cliente: d.clienteNuovo ?? null,
              descrizione: d.descrizione,
              indirizzo: d.indirizzo,
              inizio: null,
              dal: d.dal,
              al: d.al,
              punto:
                typeof d.lat === "number" && typeof d.lng === "number"
                  ? { lat: d.lat, lng: d.lng }
                  : null,
            } satisfies CommessaGiorno);

        void qc.invalidateQueries({ queryKey: ["programmazione", "cerca"] });
        void qc.invalidateQueries({ queryKey: ["programmazione", "commesse"] });
        void qc.invalidateQueries({ queryKey: ["orders"] });
        return {
          esito: { orderId: risposta.id, giaCreata: !!risposta.gia_creata },
          commessa,
        };
      } catch (e) {
        setErrore(
          messaggioErrore(e, "La commessa non è stata creata. Riprova."),
        );
        return null;
      } finally {
        setFase("ferma");
      }
    },
    [
      companyId,
      qc,
      userId,
      access.create,
      access.scoped,
      permissions.canEditCustomers,
      permissions.canEditOrders,
    ],
  );

  return { crea, fase, errori, errore };
}
