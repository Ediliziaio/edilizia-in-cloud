import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { Dettagli, Tabella, Voce } from "@/components/admin/platform-health/Tabella";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { GraficoAndamento } from "./GraficoAndamento";
import { conta, euro, momento, eCliente, nomeCompito, problemiChiari, resta, schemaDettaglio, type Azienda, type Credito } from "./dati";

/** Montato solo a riga aperta: il dettaglio si legge quando serve. */
export function DettaglioAzienda({ azienda, credito, giorni }: { azienda: Azienda; credito?: Credito; giorni: number }) {
  const id = azienda.company_id;
  const q = useQuery({
    queryKey: ["admin-consumi-dettaglio", id, giorni], staleTime: 300_000, retry: 1, refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_consumi_dettaglio" as never, { p_azienda: id, p_giorni: giorni } as never)
        .abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      return schemaDettaglio.parse(data);
    },
  });
  const d = q.data;

  return (
    <div className="space-y-3 border-t pt-2">
      {id && <Link to={"/admin/aziende/" + id} className="inline-flex items-center gap-1 rounded text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Apri {azienda.azienda} <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      </Link>}
      <Dettagli>
        <Voce nome="Costo AI">{euro(azienda.ai_costo)}</Voce>
        <Voce nome="Costo render, stima">{euro(azienda.render_costo)}</Voce>
        <Voce nome="Costo email, stima">{euro(azienda.email_costo)}</Voce>
        {eCliente(azienda) && <>
          <Voce nome="Portafoglio meno costo AI"><span className={resta(azienda) < 0 ? "text-destructive" : undefined}>{euro(resta(azienda))}</span></Voce>
          {credito && <Voce nome="Credito adesso">{euro(credito.portafoglio)} nel portafoglio + {euro(credito.omaggio)} omaggio del mese</Voce>}
          {credito && credito.debito > 0 && <Voce nome="Da saldare"><span className="text-destructive">{euro(credito.debito)}</span></Voce>}
        </>}
        <Voce nome="Ricerche automatiche">{conta(azienda.ai_interne)}</Voce>
        <Voce nome="Richieste API">{conta(azienda.api)}</Voce>
        <Voce nome="Ultima attività">{momento(azienda.ultima)}</Voce>
      </Dettagli>
      <GraficoAndamento righe={[azienda]} giorni={giorni} className="rounded-lg border bg-card p-3 sm:px-5" />
      {q.isPending && <div role="status" aria-label="Caricamento del dettaglio"><Skeleton className="h-16 w-full" /></div>}
      {q.isError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
        Non riesco a leggere il dettaglio.
        <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Riprova</Button>
      </div>}
      {d && !d.compiti.length && !d.problemi.length && <p className="text-sm text-muted-foreground">Nessun uso dell’AI da dettagliare e nessun problema in questo periodo.</p>}
      {!!d?.compiti.length && <div className="overflow-hidden rounded-lg border bg-card">
        <h3 className="border-b px-4 py-2 text-sm font-semibold sm:px-5">Per cosa usa l’AI</h3>
        <Tabella
          titolo="Per cosa usa l’AI"
          colonne={[
            { titolo: "Compito" }, { titolo: "Richieste", largo: 90, da: 420, numero: true },
            { titolo: "Costo", largo: 90, numero: true }, { titolo: "Prezzo", largo: 90, da: 500, numero: true },
          ]}
          righe={d.compiti.map((c) => ({
            chiave: c.compito,
            nome: nomeCompito(c.compito, c.etichetta),
            celle: [nomeCompito(c.compito, c.etichetta), conta(c.richieste), euro(c.costo), eCliente(azienda) ? euro(c.prezzo) : "—"],
          }))}
        />
      </div>}
      {!!d?.problemi.length && <div className="overflow-hidden rounded-lg border bg-card">
        <h3 className="border-b px-4 py-2 text-sm font-semibold sm:px-5">Problemi</h3>
        <Tabella
          titolo="Problemi"
          colonne={[
            { titolo: "Dove" }, { titolo: "Motivo", da: 560 },
            { titolo: "Volte", largo: 70, numero: true }, { titolo: "Ultima volta", largo: 130, da: 440 },
          ]}
          righe={problemiChiari(d).map((p) => ({
            chiave: p.chiave, nome: p.dove,
            celle: [p.dove, <span key="m" className="block whitespace-normal break-words">{p.motivo}</span>, conta(p.volte), momento(p.ultimo)],
          }))}
        />
      </div>}
      {d && Math.max(d.compiti.length, d.problemi.length) >= 40 && <p className="text-xs text-muted-foreground">Sono mostrate al massimo 40 voci per elenco.</p>}
    </div>
  );
}
