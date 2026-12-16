import { UniformSelect } from "@/components/ui/uniform-select";
import { andamento } from "./andamentoSpazio";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Database, HardDrive, Copy, Archive, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const numero = z.number().nonnegative();
const modulo = z.object({
  nome: z.string(),
  byte: numero,
  numero,
  simili: numero,
});
const azienda = z.object({
  azienda: z.string(),
  id: z.string().nullable(),
  quota: z.number().nullable(),
  spazio: numero,
  backup: numero,
  simili: numero,
  moduli: z.array(modulo),
});
const punto = z.object({ giorno: z.string(), db: numero, file: numero });
const schema = z.object({
  rilevato: z.string(),
  serie: z.array(punto).nonempty(),
  aziende: z.array(azienda),
  tabelle: z.array(
    z.object({
      nome: z.string(),
      byte: numero,
      indici: numero,
      obsolete: numero,
    }),
  ),
  mancanti: z.array(z.object({ azienda: z.string() })),
  senza_peso: numero,
  json_grandi: numero,
  lente: z
    .array(
      z.object({
        impronta: z.string(),
        chiamate: numero,
        media_ms: numero,
        secondi: numero,
      }),
    )
    .nullable(),
});
const fmt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });
const peso = (n: number | null) => {
  if (n === null) return "—";
  const i = Math.min(4, Math.floor(Math.log10(Math.max(1, Math.abs(n))) / 3));
  return fmt.format(n / 1000 ** i) + " " + ["B", "KB", "MB", "GB", "TB"][i];
};
const stile =
  "overflow-x-auto rounded-xl border bg-card [&_table]:w-full [&_table]:text-sm [&_td]:p-3 [&_th]:p-3 [&_th]:text-left [&_tr]:border-b [&_thead]:bg-muted/50 [&_td]:tabular-nums [&_td]:whitespace-nowrap";
export function MonitorSpazio() {
  const [filtro, setFiltro] = useState("");
  const [allarme, setAllarme] = useState(false);
  const [categoria, setCategoria] = useState("");
  const q = useQuery({
    queryKey: ["admin-monitoraggio-spazio"],
    retry: false,
    staleTime: 300000,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .rpc("admin_monitoraggio_spazio" as never)
        .abortSignal(signal);
      if (error) throw error;
      return schema.nullable().parse(data);
    },
  });
  const d = q.data;
  if (q.isError || !d)
    return (
      <div
        className="rounded-xl border p-5"
        role={q.isError ? "alert" : "status"}
      >
        {q.isError
          ? "Monitoraggio non disponibile."
          : q.isPending
            ? "Caricamento delle misure…"
            : "Prima rilevazione in attesa."}
        {!q.isPending && (
          <Button variant="outline" onClick={() => void q.refetch()}>
            Riprova
          </Button>
        )}
      </div>
    );
  const oggi = d.serie.at(-1)!;
  const perc = (a: z.infer<typeof azienda>) =>
    a.quota && a.quota > 0 ? (100 * a.spazio) / a.quota : null;
  const allerta = (a: z.infer<typeof azienda>) => (perc(a) ?? 0) >= 80;
  const avvisi = d.aziende.filter(allerta);
  const categorie = [
    ...new Set(d.aziende.flatMap((a) => a.moduli.map((m) => m.nome))),
  ].sort();
  const aziende = d.aziende.filter(
    (a) =>
      a.azienda.toLowerCase().includes(filtro.trim().toLowerCase()) &&
      (!allarme || allerta(a)) &&
      (!categoria || a.moduli.some((m) => m.nome === categoria)),
  );
  const somma = (k: "backup" | "simili") =>
    d.aziende.reduce((tot, a) => tot + a[k], 0);
  const cards = [
    { label: "PostgreSQL", value: oggi.db, icon: Database },
    { label: "File inclusi i backup", value: oggi.file, icon: HardDrive },
    { label: "Di cui backup", value: somma("backup"), icon: Archive },
    { label: "Possibili duplicati", value: somma("simili"), icon: Copy },
  ];
  return (
    <section aria-label="Monitoraggio spazio" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>
          Rilevazione giornaliera del{" "}
          {new Date(d.rilevato).toLocaleString("it-IT", {
            timeZone: "Europe/Rome",
          })}{" "}
          · Ora italiana
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RefreshCw className="mr-2 size-4" />
          Rileggi dati
        </Button>
      </div>
      {q.dataUpdatedAt - Date.parse(d.rilevato) > 36 * 3600000 && (
        <p role="alert">
          Ultima rilevazione oltre 36 ore fa. Controlla la pianificazione.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border bg-card p-4">
            <c.icon className="mb-3 size-5 text-primary" />
            <div className="text-sm text-muted-foreground">{c.label}</div>
            <strong className="text-xl tabular-nums">{peso(c.value)}</strong>
          </div>
        ))}
      </div>
      <div className="space-y-1 rounded-xl border bg-muted/30 p-4 text-sm">
        <strong>Controlli giornalieri</strong>
        <p>
          {avvisi.length} aziende all’80% della quota o oltre.{" "}
          {d.mancanti.length} senza copia completa recente (48 ore).
        </p>
        {!!d.mancanti.length && (
          <p className="text-destructive">
            {d.mancanti.map((a) => a.azienda).join(" · ")}
          </p>
        )}
        <p>
          Backup JSON oltre 30 MiB da verificare · {peso(d.json_grandi)}. File
          senza dimensione nota · {d.senza_peso}.
        </p>
      </div>
      <h2 className="font-semibold">Crescita netta e proiezioni</h2>
      <div className={stile}>
        <table>
          <thead>
            <tr>
              {[
                "Misura",
                "Δ 1 giorno",
                "Δ 30 giorni",
                "Tra 6 mesi",
                "Tra 12 mesi",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["db", "file"] as const).map((k) => (
              <tr key={k}>
                <th>{k === "db" ? "Database" : "File"}</th>
                {andamento(d.serie, k).map((v, i) => (
                  <td key={i}>
                    {v !== null && i < 2 && v > 0 ? "+" : ""}
                    {peso(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Il trattino indica dati insufficienti. Stime lineari dopo almeno 8
        rilevazioni negli ultimi 30 giorni. Le scadenze dei backup possono
        cambiare la tendenza.
      </p>
      <h2 className="font-semibold">File per azienda e modulo</h2>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Input
          className="max-w-xs"
          aria-label="Cerca azienda"
          placeholder="Cerca azienda"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
        <UniformSelect
          aria-label="Modulo"
          className="max-w-full rounded-md border bg-background p-2"
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
        >
          <option value="">Tutti i moduli</option>
          {categorie.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </UniformSelect>
        <label>
          <input
            type="checkbox"
            checked={allarme}
            onChange={(e) => setAllarme(e.target.checked)}
          />{" "}
          Solo quote in allerta
        </label>
      </div>
      <div className={stile}>
        <table>
          <thead>
            <tr>
              {[
                "Azienda e dettaglio",
                "File esclusi backup",
                "Quota",
                "Utilizzo",
                "Backup",
                "Possibili duplicati",
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {aziende.map((a) => (
              <tr key={a.id ?? "senza"} className="align-top">
                <th>
                  <details open={!!categoria}>
                    <summary className="cursor-pointer">{a.azienda}</summary>
                    {a.moduli
                      .filter((m) => !categoria || m.nome === categoria)
                      .map((m) => (
                        <p className="mt-2 text-xs font-normal" key={m.nome}>
                          {m.nome} · {m.numero} file · {peso(m.byte)} ·
                          Possibili copie {peso(m.simili)}
                        </p>
                      ))}
                  </details>
                </th>
                <td>{peso(a.spazio)}</td>
                <td>{peso(a.quota && a.quota > 0 ? a.quota : null)}</td>
                <td className={allerta(a) ? "font-bold text-destructive" : ""}>
                  {perc(a) === null ? "—" : fmt.format(perc(a)!) + "%"}
                  {allerta(a) ? " · Allerta" : ""}
                </td>
                <td>{peso(a.backup)}</td>
                <td>{peso(a.simili)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!aziende.length && (
          <p className="p-4">Nessuna azienda per i filtri selezionati.</p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Il filtro apre la categoria e mantiene i totali aziendali. Possibili
        copie con stessa dimensione ed ETag nello stesso archivio aziendale,
        esclusi i backup. Verificare contenuto e collegamenti prima di rimuovere
        file.
      </p>
      <details className={stile}>
        <summary className="cursor-pointer p-4 font-semibold">
          Tabelle più grandi
        </summary>
        <table>
          <thead>
            <tr>
              <th>Tabella</th>
              <th>Totale</th>
              <th>Di cui indici</th>
              <th>Righe obsolete stimate</th>
            </tr>
          </thead>
          <tbody>
            {d.tabelle.map((t) => (
              <tr key={t.nome}>
                <th>{t.nome}</th>
                <td>{peso(t.byte)}</td>
                <td>{peso(t.indici)}</td>
                <td>{t.obsolete}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details className={stile}>
        <summary className="cursor-pointer p-4 font-semibold">
          Query lente · almeno 500 ms di media su 3 o più chiamate
        </summary>
        {!d.lente?.length ? (
          <p className="p-4">
            {d.lente
              ? "Nessuna query oltre soglia."
              : "Statistiche non disponibili."}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Impronta</th>
                <th>Chiamate</th>
                <th>Media (ms)</th>
                <th>Totale cumulativo (s)</th>
              </tr>
            </thead>
            <tbody>
              {d.lente.map((l) => (
                <tr key={l.impronta}>
                  <th>{l.impronta}</th>
                  <td>{l.chiamate}</td>
                  <td>{l.media_ms}</td>
                  <td>{l.secondi}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
    </section>
  );
}
