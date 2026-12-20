import { useState, lazy, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiLotti, type Lotto } from "@/lib/subappaltatori/quadroCantiere";
import { TabellaLotti } from "./QuadroCantiere";
import { ConfrontoSubappalto } from "./ConfrontoSubappalto";
const Fattura = lazy(() =>
  import("@/components/fatturazione/RiepilogoFatturaRicevuta").then((m) => ({
    default: m.RiepilogoFatturaRicevuta,
  })),
);
export function LottiCommessa({
  orderId,
  modifica,
}: {
  orderId: string;
  modifica: boolean;
}) {
  const { user, effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  const [fattura, apriFattura] = useState<string | null>(null);
  const [attivo, set] = useState<Lotto | null>(null);
  const [aperto, apri] = useState(false);
  const q = useQuery({
    queryKey: [
      "order-supplier-payments",
      "lotti-ce",
      azienda,
      orderId,
      user?.id,
    ],
    enabled: !!azienda && !!user && aperto,
    queryFn: () => leggiLotti(supabase, azienda!, orderId),
    staleTime: 30000,
    retry: 1,
  });
  if (!azienda || !user) return null;
  const id = [azienda, user.id].join("-");
  return (
    <details className="rounded-lg border px-3 py-2" onToggle={(e) => apri(e.currentTarget.open)}>
      <summary className="font-semibold">Confronta i subappalti</summary>
      {aperto &&
        (q.isError ? (
          <button type="button" onClick={() => void q.refetch()}>
            Confronto non disponibile · Riprova
          </button>
        ) : q.isLoading ? (
          <p role="status">Caricamento contratti…</p>
        ) : !q.data?.length ? (
          <p>Nessun contratto presente.</p>
        ) : (
          <TabellaLotti
            key={id}
            preferenze={id}
            lotti={q.data}
            apri={set}
            fattura={apriFattura}
          />
        ))}
      {fattura &&
        q.data?.some((r) => r.daClassificare.some((x) => x.id === fattura)) && (
          <Suspense fallback={<p role="status">Apertura fattura…</p>}>
            <Fattura
              companyId={azienda}
              fatturaId={fattura}
              onClose={() => {
                apriFattura(null);
                void q.refetch();
              }}
            />
          </Suspense>
        )}
      {attivo && q.data?.some((r) => r.id === attivo.id) && (
        <ConfrontoSubappalto
          titolo={attivo.nome}
          modifica={modifica}
          contrattoId={attivo.id}
          companyId={azienda}
          orderId={orderId}
          chiudi={() => set(null)}
        />
      )}
    </details>
  );
}
