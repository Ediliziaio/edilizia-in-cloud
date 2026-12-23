import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { euro, schemaAndamento, serieAndamento, type Azienda } from "./dati";

export const chiaveAndamento = "admin-consumi-andamento";
const roma = { timeZone: "Europe/Rome" } as const;
const giorno = new Intl.DateTimeFormat("it-IT", { ...roma, day: "numeric", month: "short" });
const giornoIntero = new Intl.DateTimeFormat("it-IT", { ...roma, weekday: "long", day: "numeric", month: "long" });
const ora = new Intl.DateTimeFormat("it-IT", { ...roma, hour: "2-digit", minute: "2-digit" });
const asse = { fill: "hsl(var(--muted-foreground))", fontSize: 11 };

/** Costo (AI, render, email) giorno per giorno delle righe indicate; di ora in ora per le ultime 24 ore. */
export function GraficoAndamento({ righe, giorni, className }: { righe: Azienda[]; giorni: number; className?: string }) {
  const [conDati, mostraDati] = useState(false);
  const idDati = useId();
  const q = useQuery({
    queryKey: [chiaveAndamento, giorni], staleTime: 300_000, retry: 1, refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_consumi_andamento" as never, { p_giorni: giorni } as never)
        .abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      return schemaAndamento.parse(data);
    },
  });

  if (q.isPending) return <div role="status" aria-label="Caricamento dell’andamento" className={className}><Skeleton className="h-36 w-full" /></div>;
  if (!q.data) return <div role="alert" className={className}>
    <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      Non riesco a leggere l’andamento.
      <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Riprova</Button>
    </div>
  </div>;

  const { dal, al } = q.data;
  const serie = serieAndamento(q.data, righe);
  if (!serie.some((s) => s.costo || s.portafoglio || s.omaggio)) return null;
  const aOre = giorni === 1;
  const titolo = aOre ? "Costo ora per ora" : "Costo giorno per giorno";
  const breve = (iso: string) => (aOre ? ora : giorno).format(new Date(iso));
  // Il periodo comincia e finisce a metà giornata: il primo e l'ultimo giorno non sono interi.
  const parziale = (iso: string) => aOre ? "" : iso === serie[0].momento ? ", dalle " + ora.format(new Date(dal))
    : iso === serie[serie.length - 1].momento ? ", fino alle " + ora.format(new Date(al)) : "";
  const voci = ([["AI", "ai"], ["Render, stima", "render"], ["Email, stima", "email"]] as const).map(([nome, campo]) => ({ nome, valore: serie.reduce((t, s) => t + s[campo], 0) }));
  const massimo = serie.reduce((a, b) => (b.costo > a.costo ? b : a));

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 text-xs text-muted-foreground">
          <h3 className="text-sm font-semibold text-foreground">{titolo}</h3>
          {massimo.costo > 0 && <p className="flex flex-wrap gap-x-3">{voci.filter((v) => v.valore > 0).map((v) => <span key={v.nome} className="whitespace-nowrap">{v.nome} {euro(v.valore)}</span>)}</p>}
          {massimo.costo > 0 && <p>Il più alto: {breve(massimo.momento)}, {euro(massimo.costo)}</p>}
        </div>
        <Button type="button" variant="ghost" size="sm" className="shrink-0" aria-expanded={conDati} aria-controls={idDati} onClick={() => mostraDati(!conDati)}>
          {conDati ? "Nascondi i dati" : "Mostra i dati"}
        </Button>
      </div>
      <div role="img" aria-label={titolo + ". I valori sono in «Mostra i dati»."} className="mt-1">
        <ResponsiveContainer width="100%" height={120}>
          <BarChart data={serie} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="momento" tickFormatter={breve} tickLine={false} axisLine={false} minTickGap={24} tick={asse} height={20} />
            <YAxis tickFormatter={(v: number) => v.toLocaleString("it-IT") + " €"} tickCount={3} tickLine={false} axisLine={false} width={52} tick={asse} />
            <Tooltip cursor={{ fill: "hsl(var(--muted))" }} isAnimationActive={false} content={({ active, payload }) => {
              const s = active ? payload?.[0]?.payload as (typeof serie)[number] | undefined : undefined;
              return s ? <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md">
                <p className="mb-1 text-muted-foreground">{aOre ? "Ore " + breve(s.momento) : giornoIntero.format(new Date(s.momento)) + parziale(s.momento)}</p>
                {([["Costo", s.costo], ["· AI", s.ai], ["· Render, stima", s.render], ["· Email, stima", s.email], ["Portafoglio", s.portafoglio], ["Omaggio", s.omaggio]] as const).map(([nome, valore]) =>
                  <p key={nome} className="flex justify-between gap-4"><span className="text-muted-foreground">{nome}</span><strong className="tabular-nums">{euro(valore)}</strong></p>)}
              </div> : null;
            }} />
            <Bar dataKey="costo" fill="hsl(var(--chart-1))" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div id={idDati} hidden={!conDati} className="mt-2 max-h-72 overflow-auto rounded-lg border">
        {conDati && <Tabella
          titolo={titolo}
          colonne={[{ titolo: aOre ? "Ora" : "Giorno" }, { titolo: "Costo", largo: 80, numero: true }, { titolo: "AI", largo: 80, da: 640, numero: true }, { titolo: "Render", largo: 80, da: 640, numero: true }, { titolo: "Email", largo: 80, da: 640, numero: true }, { titolo: "Portafoglio", largo: 92, da: 420, numero: true }, { titolo: "Omaggio", largo: 82, da: 420, numero: true }]}
          righe={[...serie].reverse().map((s) => ({
            chiave: s.momento, nome: breve(s.momento),
            celle: [<span key="g" className="whitespace-normal">{breve(s.momento) + parziale(s.momento)}</span>, euro(s.costo), euro(s.ai), euro(s.render), euro(s.email), euro(s.portafoglio), euro(s.omaggio)],
          }))}
        />}
      </div>
    </div>
  );
}
