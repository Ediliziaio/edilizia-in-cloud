import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Cerca, ElencoSalute, Vuoto } from "../platform-health/Pezzi";
import { Dettagli, Tabella, Voce } from "../platform-health/Tabella";
import { chiaveBanche, conta, momento } from "./dati";

const numero = z.number().nonnegative();
const giro = z.object({
  id: z.string(), quando: z.string(), automatico: z.boolean(), stato: z.string(),
  scaricati: numero.nullable(), nuovi: numero.nullable(), arricchiti: numero.nullable(), errore: z.string().nullable(),
});
const banca = z.object({
  id: z.string(), company_id: z.string(), azienda: z.string(), banca: z.string().nullable(), collegata: z.boolean(),
  ultima: z.string().nullable(), errore: z.string().nullable(), usati: numero, giri: numero, falliti: numero,
  scaricati: numero.nullable(), nuovi: numero.nullable(), ultimi: z.array(giro),
});
const schema = z.object({ quota: z.number().positive(), usati: numero, prima: numero, azzera: z.string(), banche: z.array(banca) });

/** La stessa soglia dell'email di avviso (SOGLIA_AVVISO in _shared/distyraArricchimento.ts). */
const soglia = 0.7;
const oppure = (v: number | null) => (v === null ? "—" : conta(v));
const esito = (g: z.infer<typeof giro>) => {
  if (g.stato === "error") return g.errore ?? "Non riuscito";
  if (g.stato === "running") return "Non concluso";
  if (g.scaricati === null) return "Riuscito, senza conteggi";
  return `${conta(g.scaricati)} scaricati · ${oppure(g.nuovi)} nuovi · ${oppure(g.arricchiti)} arricchiti`;
};

export function ConsumoBanche({ cerca, scrivi }: { cerca: string; scrivi: (valori: Record<string, string>) => void }) {
  const q = useQuery({
    queryKey: chiaveBanche, retry: 1, staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("admin_consumo_distyra" as never).abortSignal(signal);
      if (error) throw error;
      return schema.parse(data);
    },
  });
  const d = q.data;
  const guasto = q.isError && (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
      <span>{d ? "Aggiornamento non riuscito. Sono visibili gli ultimi dati letti." : "Impossibile leggere il consumo Distyra."}</span>
      <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}>Riprova</Button>
    </div>
  );
  if (!d) return guasto || <div role="status" aria-label="Caricamento del consumo Distyra" className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-32 w-full" /></div>;

  const percento = Math.floor((d.usati / d.quota) * 100);
  const finita = d.usati >= d.quota;
  const alta = d.usati >= d.quota * soglia;
  // La quota si azzera a mezzanotte UTC: in Italia è già l'1 del mese.
  const azzera = new Date(d.azzera).toLocaleDateString("it-IT", { timeZone: "UTC", day: "numeric", month: "long" });
  const termini = cerca.trim().toLocaleLowerCase("it");
  const trovate = d.banche.filter((b) => (b.azienda + " " + (b.banca ?? "")).toLocaleLowerCase("it").includes(termini));

  return (
    <div className="min-w-0 space-y-3">
      {guasto}
      <section aria-label="Quota Distyra" className="min-w-0 space-y-2 rounded-xl border bg-card p-4 shadow-sm sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold tracking-tight">Arricchimenti Distyra del mese</h2>
          <p className="text-sm tabular-nums"><strong>{conta(d.usati)}</strong> su {conta(d.quota)} gratuiti · {percento}%</p>
        </div>
        <div role="progressbar" aria-label="Quota usata" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percento)} className="h-2 overflow-hidden rounded-full bg-muted">
          <div className={"h-full " + (finita ? "bg-destructive" : alta ? "bg-orange-500" : "bg-primary")} style={{ width: Math.min(100, percento) + "%" }} />
        </div>
        <p className="text-xs text-muted-foreground">
          {finita ? "Quota finita: i movimenti continuano ad arrivare, senza arricchimento." : `Ne restano ${conta(d.quota - d.usati)}.`} Si azzera il {azzera}.
          {d.prima > 0 && ` ${conta(d.prima)} sono stati letti nel portale Distyra prima di questo conteggio e non si possono dividere per banca.`}
        </p>
      </section>

      <ElencoSalute title="Banche collegate" description="Questo mese. Apri una riga per vedere gli ultimi aggiornamenti."
        toolbar={<Cerca label="Cerca azienda" value={cerca} onChange={(v) => scrivi({ cerca: v })} />}>
        {trovate.length ? <Tabella
          titolo="Banche collegate"
          colonne={[
            { titolo: "Azienda" }, { titolo: "Banca" }, { titolo: "Arricchiti", largo: 90, numero: true },
            { titolo: "Scaricati", largo: 90, da: 460, numero: true }, { titolo: "Nuovi", largo: 76, da: 540, numero: true },
            { titolo: "Aggiornamenti", largo: 120, da: 760, numero: true }, { titolo: "Falliti", largo: 76, da: 840, numero: true },
            { titolo: "Ultimo riuscito", largo: 130, da: 940, numero: true },
          ]}
          righe={trovate.map((b) => ({
            chiave: b.id,
            nome: b.azienda + ", " + (b.banca ?? "banca rimossa"),
            celle: [
              b.azienda, (b.banca ?? "Banca rimossa") + (b.collegata || !b.banca ? "" : " (scollegata)"), conta(b.usati), oppure(b.scaricati), oppure(b.nuovi), conta(b.giri),
              <span key="f" className={b.falliti > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{conta(b.falliti)}</span>, momento(b.ultima),
            ],
            dettaglio: <>
              {b.errore && <p className="text-sm text-destructive">{b.errore}</p>}
              {b.ultimi.length > 0
                ? <Dettagli>{b.ultimi.map((g) => <Voce key={g.id} nome={momento(g.quando) + (g.automatico ? ", automatico" : ", manuale")}>{esito(g)}</Voce>)}</Dettagli>
                : <p className="text-xs text-muted-foreground">Nessun aggiornamento questo mese.</p>}
              <Link to={"/admin/aziende/" + b.company_id} className="rounded text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Apri {b.azienda}</Link>
            </>,
          }))}
        /> : <Vuoto>{d.banche.length ? "Nessuna azienda corrisponde alla ricerca." : "Nessuna banca collegata."}</Vuoto>}
        <p className="border-t px-4 py-2 text-xs text-muted-foreground sm:px-5">Il trattino indica che manca il conteggio: prima del 24 dicembre 2026 non si registrava.</p>
      </ElencoSalute>
    </div>
  );
}
