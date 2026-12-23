import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { andamento } from "./andamentoSpazio";
import { chiaveSpazio, conta, momento, peso, tornaAllaRicerca } from "./consumi/dati";
import { Cerca, ElencoSalute, Filtro, FineElenco, Vuoto } from "./platform-health/HealthLists";
import { Dettagli, Tabella, Voce } from "./platform-health/Tabella";

const numero = z.number().nonnegative();
const modulo = z.object({ nome: z.string(), byte: numero, numero, simili: numero });
const azienda = z.object({
  azienda: z.string(), id: z.string().nullable(), quota: z.number().nullable(),
  spazio: numero, backup: numero, simili: numero, moduli: z.array(modulo),
});
const punto = z.object({ giorno: z.string(), db: numero, file: numero });
const schema = z.object({
  rilevato: z.string(),
  serie: z.array(punto).nonempty(),
  aziende: z.array(azienda),
  tabelle: z.array(z.object({ nome: z.string(), byte: numero, indici: numero, obsolete: numero })),
  mancanti: z.array(z.object({ azienda: z.string() })),
  senza_peso: numero,
  json_grandi: numero,
  lente: z.array(z.object({ impronta: z.string(), chiamate: numero, media_ms: numero, secondi: numero })).nullable(),
});

const pagina = 30;
const decimali = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
const percento = (a: z.infer<typeof azienda>) => (a.quota && a.quota > 0 ? (100 * a.spazio) / a.quota : null);
const quasiPiena = (a: z.infer<typeof azienda>) => (percento(a) ?? 0) >= 80;
const variazione = (v: number | null) => (v !== null && v > 0 ? "+" : "") + peso(v);

export function MonitorSpazio({ cerca, modulo: scelto, quasiPiene, scrivi }: {
  cerca: string;
  modulo: string;
  quasiPiene: boolean;
  scrivi: (valori: Record<string, string>) => void;
}) {
  const [visibili, mostra] = useState(pagina);
  const q = useQuery({
    queryKey: chiaveSpazio, retry: false, staleTime: 300_000, gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("admin_monitoraggio_spazio" as never).abortSignal(signal);
      if (error) throw error;
      return schema.nullable().parse(data);
    },
  });
  const d = q.data;
  const riprova = <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}>Riprova</Button>;
  const avviso = q.isError && (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
      <span>{d ? "Aggiornamento non riuscito. Sono visibili gli ultimi dati letti." : "Impossibile leggere spazio e backup."}</span>
      {riprova}
    </div>
  );
  if (!d) {
    if (q.isError) return avviso;
    if (q.isPending) return <div role="status" aria-label="Caricamento delle misure" className="space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-32 w-full" /></div>;
    return <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">Prima rilevazione in attesa. {riprova}</div>;
  }

  const oggi = d.serie.at(-1)!;
  const piene = d.aziende.filter(quasiPiena);
  const vecchia = q.dataUpdatedAt - Date.parse(d.rilevato) > 36 * 3_600_000;
  const moduli = [...new Set(d.aziende.flatMap((a) => a.moduli.map((m) => m.nome)))].sort();
  // Con un modulo scelto la colonna conta solo quello, altrimenti il numero sembrerebbe suo.
  const file = (a: z.infer<typeof azienda>) => (scelto ? a.moduli.find((m) => m.nome === scelto)?.byte ?? 0 : a.spazio);
  const trovate = d.aziende.filter((a) =>
    a.azienda.toLocaleLowerCase("it").includes(cerca.trim().toLocaleLowerCase("it")) &&
    (!quasiPiene || quasiPiena(a)) &&
    (!scelto || a.moduli.some((m) => m.nome === scelto)))
    .sort((a, b) => file(b) - file(a));
  const somma = (k: "backup" | "simili") => d.aziende.reduce((totale, a) => totale + a[k], 0);
  const cambia = (valori: Record<string, string>) => { mostra(pagina); scrivi(valori); };

  return (
    <div className="min-w-0 space-y-3">
      {avviso}
      <p className="px-1 text-xs text-muted-foreground">Rilevazione giornaliera del {momento(d.rilevato)}, ora italiana.</p>
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {([["Database", oggi.db], ["File, backup compresi", oggi.file], ["Di cui backup", somma("backup")], ["Possibili doppioni", somma("simili")]] as const).map(([nome, valore]) => (
          <div key={nome} className="min-w-0 rounded-lg border bg-card px-3 py-2">
            <dt className="truncate text-xs text-muted-foreground">{nome}</dt>
            <dd className="text-sm font-semibold tabular-nums">{peso(valore)}</dd>
          </div>
        ))}
      </dl>

      {(piene.length > 0 || d.mancanti.length > 0 || vecchia) && (
        <div role="alert" className="space-y-1 rounded-lg border border-amber-300 bg-card p-3 text-sm dark:border-amber-800">
          {piene.length > 0 && <p><strong>Spazio usato all’80% o oltre:</strong> {piene.map((a) => a.azienda).join(", ")}</p>}
          {d.mancanti.length > 0 && <p><strong>Senza backup completo nelle ultime 48 ore:</strong> {d.mancanti.map((a) => a.azienda).join(", ")}</p>}
          {vecchia && <p>L’ultima rilevazione ha più di 36 ore: controlla il lavoro automatico che la esegue.</p>}
        </div>
      )}

      <ElencoSalute title="Crescita" description="Quanto occupiamo oggi, quanto è cambiato e dove si arriva con questo ritmo.">
        <Tabella
          titolo="Crescita"
          colonne={[
            { titolo: "Cosa" }, { titolo: "Oggi", largo: 100, numero: true }, { titolo: "In 1 giorno", largo: 105, da: 420, numero: true },
            { titolo: "In 30 giorni", largo: 105, da: 530, numero: true }, { titolo: "Tra 6 mesi", largo: 105, da: 640, numero: true }, { titolo: "Tra 12 mesi", largo: 105, da: 750, numero: true },
          ]}
          righe={([["db", "Database"], ["file", "File"]] as const).map(([campo, nome]) => {
            const [giorno, mese, sei, dodici] = andamento(d.serie, campo);
            return { chiave: campo, nome, celle: [nome, peso(oggi[campo]), variazione(giorno), variazione(mese), peso(sei), peso(dodici)] };
          })}
        />
        <p className="border-t px-4 py-2 text-xs text-muted-foreground sm:px-5">Il trattino indica dati insufficienti: le previsioni servono almeno 8 rilevazioni negli ultimi 30 giorni.</p>
      </ElencoSalute>

      <ElencoSalute
        title="File per azienda"
        description="Spazio occupato senza contare i backup. Apri una riga per vedere da quali parti del gestionale arriva."
        toolbar={<>
          <Cerca label="Cerca azienda" value={cerca} onChange={(v) => cambia({ cerca: v })} />
          <Filtro label="Modulo" value={scelto} onChange={(v) => cambia({ modulo: v })}>
            <option value="">Tutti i moduli</option>
            {moduli.map((m) => <option key={m}>{m}</option>)}
          </Filtro>
          <Filtro label="Spazio usato" value={quasiPiene ? "piene" : ""} onChange={(v) => cambia({ mostra: v })}>
            <option value="">Tutte</option>
            <option value="piene">Quasi piene</option>
          </Filtro>
        </>}
      >
        {trovate.length ? <Tabella
          titolo="File per azienda"
          colonne={[
            { titolo: "Azienda" }, { titolo: scelto || "File", largo: 96, numero: true }, { titolo: "Limite", largo: 100, da: 540, numero: true },
            { titolo: "Usato %", largo: 74, numero: true }, ...(scelto === "Backup" ? [] : [{ titolo: "Backup", largo: 96, da: 640, numero: true }]), { titolo: "Possibili doppioni", largo: 140, da: 780, numero: true },
          ]}
          righe={trovate.slice(0, visibili).map((a) => {
            const usato = percento(a);
            return {
              chiave: a.id ?? "senza",
              nome: a.azienda,
              celle: [
                a.azienda, peso(file(a)), peso(a.quota && a.quota > 0 ? a.quota : null),
                usato === null ? "—" : <span key="u" className={quasiPiena(a) ? "font-semibold text-destructive" : undefined}>{decimali.format(usato)}%</span>,
                ...(scelto === "Backup" ? [] : [peso(a.backup)]), peso(a.simili),
              ],
              dettaglio: (a.id || a.moduli.length > 0) && <>
                {a.id && <Link to={"/admin/aziende/" + a.id} className="rounded text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Apri {a.azienda}</Link>}
                <Dettagli>
                {a.moduli.filter((m) => !scelto || m.nome === scelto).map((m) => (
                  <Voce key={m.nome} nome={m.nome}>{peso(m.byte)} · {conta(m.numero)} file · doppioni {peso(m.simili)}</Voce>
                ))}
                </Dettagli>
              </>,
            };
          })}
        /> : <Vuoto>
          {d.aziende.length ? "Nessuna azienda corrisponde ai filtri." : "Nessun file registrato."}
          {d.aziende.length > 0 && <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => { cambia({ cerca: "", modulo: "", mostra: "" }); tornaAllaRicerca(); }}>Azzera</Button>}
        </Vuoto>}
        <FineElenco mostrati={visibili} totale={trovate.length} onMore={() => mostra(visibili + pagina)} />
        <p className="border-t px-4 py-2 text-xs text-muted-foreground sm:px-5">
          Doppioni: file con stesse dimensioni e stessa impronta nella stessa azienda. Controlla prima di cancellare.
          {d.senza_peso > 0 && " File di dimensione sconosciuta: " + conta(d.senza_peso) + "."}
          {d.json_grandi > 0 && " Copie dati oltre 30 MiB da verificare: " + peso(d.json_grandi) + "."}
        </p>
      </ElencoSalute>

      {d.tabelle.length > 0 && <Chiuso titolo="Tabelle più grandi" spiega="Le parti del database che occupano di più. Gli indici servono a cercare in fretta; le righe da ripulire sono vecchie versioni non ancora rimosse.">
        <Tabella
          titolo="Tabelle più grandi"
          colonne={[
            { titolo: "Tabella" }, { titolo: "Totale", largo: 96, numero: true }, { titolo: "Di cui indici", largo: 105, da: 460, numero: true }, { titolo: "Da ripulire", largo: 100, da: 560, numero: true },
          ]}
          righe={d.tabelle.map((t) => ({ chiave: t.nome, nome: t.nome, celle: [t.nome, peso(t.byte), peso(t.indici), conta(t.obsolete)] }))}
        />
      </Chiuso>}

      <Chiuso titolo="Richieste lente al database" spiega="Richieste ripetute almeno 3 volte che in media impiegano mezzo secondo o più. La sigla identifica la richiesta per chi fa assistenza.">
        {d.lente?.length ? <Tabella
          titolo="Richieste lente al database"
          colonne={[
            { titolo: "Sigla" }, { titolo: "Volte", largo: 80, da: 420, numero: true }, { titolo: "Media", largo: 100, numero: true }, { titolo: "In tutto", largo: 100, da: 520, numero: true },
          ]}
          righe={d.lente.map((l) => ({
            chiave: l.impronta, nome: l.impronta,
            celle: [l.impronta, conta(l.chiamate), decimali.format(l.media_ms / 1000) + " s", decimali.format(l.secondi) + " s"],
          }))}
        /> : <Vuoto>{d.lente ? "Nessuna richiesta lenta." : "Misure non disponibili."}</Vuoto>}
      </Chiuso>
    </div>
  );
}

function Chiuso({ titolo, spiega, children }: { titolo: string; spiega: string; children: ReactNode }) {
  return (
    <details className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5">{titolo}</summary>
      <p className="border-t px-4 py-2 text-xs text-muted-foreground sm:px-5">{spiega}</p>
      {children}
    </details>
  );
}
