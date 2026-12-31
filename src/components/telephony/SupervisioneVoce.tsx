import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { Button } from "@/components/ui/button";
type Riga = {
  id: string;
  azienda: string;
  linee: number;
  verificate: number;
  controllare: number;
  agenti: number;
  attivi: number;
  ultima: string | null;
  errori: number;
  conversazioni: number;
  risposta: number | null;
  passaggi: number;
  persi: number;
  mancate: number;
  saldo: number | null;
  blocco: boolean;
  costo: number | null;
  addebiti: number | null;
  margine: number | null;
  minuto: number | null;
  media: number | null;
  appuntamenti: number;
  per_appuntamento: number | null;
};
const eur = (n: number | null) =>
  n == null
    ? "—"
    : n.toLocaleString("it-IT", {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 3,
      });
export function SupervisioneVoce() {
  const { permissions } = useSuperAdminPermissions();
  const [open, show] = useState(false);
  const [term, search] = useState("");
  const q = useQuery({
    queryKey: ["centralino-supervisione"],
    enabled: permissions.super_admin && open,
    retry: false,
    refetchInterval: open ? 60000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "centralino_supervisione" as never,
      );
      if (error) throw error;
      return (data ?? []) as unknown as Riga[];
    },
  });
  if (!permissions.super_admin) return null;
  const rows = q.data?.filter((r) =>
    r.azienda.toLowerCase().includes(term.toLowerCase()),
  );
  return (
    <details
      className="mb-3 rounded-xl border bg-card p-4 text-sm"
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">
        Telefonia aziende · ultimi 30 giorni
      </summary>
      <p className="my-2 text-xs text-muted-foreground">
        Linee attive con ultimo test positivo nel periodo. Tempi fino alla
        risposta e conversazioni dal registro AI v2. Importi dal registro
        addebiti, costo per appuntamento indicativo sui soli appuntamenti
        tracciati nel registro storico AI.
      </p>
      <input
        aria-label="Filtra aziende"
        placeholder="Cerca azienda"
        className="mb-3 rounded-md border bg-background p-2"
        value={term}
        onChange={(e) => search(e.target.value)}
      />
      {q.isError ? (
        <Button variant="outline" onClick={() => void q.refetch()}>
          Dati non disponibili · Riprova
        </Button>
      ) : q.isPending ? (
        "Caricamento…"
      ) : !rows?.length ? (
        <p>Nessuna azienda trovata</p>
      ) : (
        rows.map((r) => (
          <article
            key={r.id}
            className="grid gap-3 border-t py-3 md:grid-cols-3"
          >
            <div>
              <h3 className="font-semibold">{r.azienda}</h3>
              <p>
                {r.verificate}/{r.linee} linee verificate · {r.attivi}/
                {r.agenti} agenti attivi
              </p>
              <p className="font-medium text-orange-800 dark:text-orange-300">
                {[
                  !r.linee && "Nessuna linea attiva",
                  r.linee > r.verificate && "Ripetere prova linea",
                  !!r.controllare && "Verificare instradamento SIP",
                  r.blocco && "Credito bloccato",
                  !!r.errori && r.errori + " anomalie Telnyx",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="text-xs">
                Ultimo evento{" "}
                {r.ultima ? new Date(r.ultima).toLocaleString("it-IT") : "—"}
              </p>
            </div>
            <div>
              <p>
                {r.conversazioni} conversazioni · {r.mancate} perse con attività
              </p>
              <p>
                {r.persi} passaggi persi su {r.passaggi} · {r.appuntamenti}{" "}
                appuntamenti
              </p>
              <p>
                Risposta media {r.risposta == null ? "—" : r.risposta + " s"}
              </p>
            </div>
            <div>
              <p>
                Saldo {eur(r.saldo)} · Addebiti {eur(r.addebiti)}
              </p>
              <p>
                Costo {eur(r.costo)} · Margine {eur(r.margine)}
              </p>
              <p>
                Al minuto {eur(r.minuto)} · Per addebito {eur(r.media)} · Per
                appuntamento {eur(r.per_appuntamento)}
              </p>
              {r.saldo != null && r.addebiti != null && r.addebiti > 0 && (
                <p>
                  Autonomia stimata al ritmo attuale ·{" "}
                  {Math.max(0, Math.floor((r.saldo * 30) / r.addebiti))} giorni
                </p>
              )}
            </div>
          </article>
        ))
      )}
    </details>
  );
}
