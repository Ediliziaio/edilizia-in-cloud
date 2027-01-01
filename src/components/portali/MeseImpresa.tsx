import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";

function Firme() {
  const accesso = useFeatureAccess("firma_fea");
  const p = usePermissions();
  return accesso.isEnabled && p.canViewFirmaElettronica ? (
    <Link className="block py-2 text-sm underline" to="/azienda/firma-elettronica">
      Apri le richieste di firma elettronica
    </Link>
  ) : null;
}
type Mese = {
  dal: string;
  al: string;
  emesse: number;
  ricevute: number;
  ricavi: number | null;
  acquisti: number | null;
};
export function MeseImpresa({ azienda, studio }: { azienda: string; studio: string }) {
  const { user } = useAuth();
  const [aperto, apri] = useState(false);
  const q = useQuery({
    queryKey: ["portali", "mese", user?.id, studio, azienda, giornoIso(new Date()).slice(0, 7)],
    enabled: aperto,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "portale_mese" as never,
        { p_azienda: azienda, p_studio: studio } as never,
      );
      if (error) throw error;
      return data as Mese;
    },
  });
  const m = q.data;
  return (
    <details onToggle={(e) => apri(e.currentTarget.open)} className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Ultimo mese e firme</summary>
      {aperto && <Firme />}
      {q.isError ? (
        (q.error as { code?: string }).code === "PGRST202" ? (
          <p>Riepilogo mensile non attivo su questo server.</p>
        ) : (
          <Button variant="outline" onClick={() => void q.refetch()}>
            Riprova a leggere il mese
          </Button>
        )
      ) : !m ? (
        <p>Caricamento…</p>
      ) : (
        <>
          <p className="my-2">
            {dataBreve(m.dal)} – {dataBreve(m.al)}
          </p>
          <dl>
            {(
              [
                ["Fatturato", m.emesse, m.ricavi],
                ["Acquisti", m.ricevute, m.acquisti],
              ] as const
            ).map(([nome, n, v]) => (
              <div key={nome} className="flex flex-wrap justify-between gap-2 border-t py-2">
                <dt>
                  {nome} · {n} documenti
                </dt>
                <dd className="font-semibold">{v === null ? "—" : formatCurrency(v)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            Riepilogo automatico sugli imponibili registrati, al netto delle note di credito. I dati possono
            cambiare durante la revisione.
          </p>
        </>
      )}
    </details>
  );
}
