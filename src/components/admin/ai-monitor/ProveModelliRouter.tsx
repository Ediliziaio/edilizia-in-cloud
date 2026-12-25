/**
 * «Prove modelli» (15/11/2026): il traffico vero del router AI, compito per compito, con la catena
 * configurata, il lavoro di ogni modello e i segnali da guardare. I dati arrivano da
 * admin_ai_prove_modelli (solo super admin); le regole dei segnali stanno in lib/ai/proveModelli.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import {
  compitiFermi, nomeCompito, nomeModello, segnaliDaGuardare,
  type CompitoAI, type Gravita, type ModelloDelCompito, type ProveModelli,
} from "@/lib/ai/proveModelli";

const PERIODI = [7, 30, 90] as const;

const TONO_SEGNALE: Record<Gravita, TonoNumero> = { rosso: "critico", giallo: "attenzione", info: "neutro" };

const RUOLI: Record<ModelloDelCompito["ruolo"], string> = { principale: "Principale", riserva: "Riserva", fuori_catena: "Fuori catena" };

const usd = (v: number | null | undefined, cifre = 2) => (v == null ? "—" : `${Number(v).toFixed(cifre).replace(".", ",")} $`);
const secondi = (ms: number | null | undefined) => (ms == null ? "—" : ms >= 1000 ? `${(ms / 1000).toFixed(1).replace(".", ",")} s` : `${ms} ms`);
const intero = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("it-IT"));
const quando = (iso: string) => new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function ProveModelliRouter() {
  const [giorni, setGiorni] = useState<(typeof PERIODI)[number]>(30);
  const [cerca, setCerca] = useState("");
  const [soloAttivi, setSoloAttivi] = useState(true);
  const [aperti, setAperti] = useState<Set<string>>(new Set());

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-ai-prove-modelli", giorni],
    staleTime: 60_000,
    queryFn: async (): Promise<ProveModelli> => {
      const { data, error } = await (supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(
        "admin_ai_prove_modelli", { p_giorni: giorni });
      if (error) throw new Error(error.message);
      return data as ProveModelli;
    },
  });

  const segnali = useMemo(() => (data ? segnaliDaGuardare(data) : []), [data]);
  const fermi = useMemo(() => (data ? compitiFermi(data) : []), [data]);
  const compiti = useMemo(() => {
    if (!data) return [];
    const q = cerca.trim().toLowerCase();
    return data.compiti.filter((c) =>
      (!soloAttivi || c.chiamate > 0)
      && (!q || [c.task_key, c.etichetta ?? "", c.principale ?? "", ...c.riserve, ...c.modelli.map((m) => m.modello)].some((t) => t.toLowerCase().includes(q))));
  }, [data, cerca, soloAttivi]);

  const apri = (k: string) => setAperti((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const vaiA = (k: string) => {
    setSoloAttivi(false); setCerca("");
    setAperti((s) => new Set(s).add(k));
    // La stessa riga c'è due volte (elenco da telefono, tabella dal tablet): si va a quella che si vede.
    requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>(`[data-riga="${CSS.escape(k)}"]`)].find((e) => e.offsetParent)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  const t = data?.totali;
  const errori = (c: CompitoAI) => c.modelli.reduce((s, m) => s + m.errori, 0);
  const daRiserva = (c: CompitoAI) => c.modelli.reduce((s, m) => s + m.da_riserva, 0);
  const quota = (c: CompitoAI) => {
    const q = t?.costo ? (100 * c.costo) / t.costo : 0;
    return q >= 0.5 ? `${Math.round(q)}%` : q > 0 ? "<1%" : "—";
  };

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />} />
      {error ? <Avviso critico>Non riesco a leggere le prove dei modelli: {(error as Error).message}</Avviso> : <>
      <NumeriPagina titolo="Traffico vero" inAttesa={isLoading}
        destra={<VisteElenco<string> label="Periodo" valore={String(giorni)} onCambia={(g) => setGiorni(Number(g) as (typeof PERIODI)[number])} viste={PERIODI.map((g) => ({ id: String(g), nome: `${g} giorni` }))} />}
        numeri={[
          { nome: "Costo", valore: usd(t?.costo), spiega: "Solo le chiamate che passano dal router" },
          { nome: "Chiamate", valore: intero(t?.chiamate) },
          { nome: "Per chiamata", valore: t?.chiamate ? usd((t.costo ?? 0) / t.chiamate, 4) : "—" },
          { nome: "Dalla cache", valore: t?.cache_pct == null ? "—" : `${String(t.cache_pct).replace(".", ",")}%`, spiega: "Quota dei token in ingresso già pronti" },
          { nome: "Errori", valore: t?.chiamate ? `${((100 * t.errori) / t.chiamate).toFixed(1).replace(".", ",")}%` : "—", spiega: `${t?.errori ?? 0} chiamate fallite`, tono: t?.errori ? "attenzione" : "neutro" },
          { nome: "Dalla riserva", valore: intero(t?.da_riserva), spiega: "Risposte date da un modello diverso dal principale" },
        ]} />

      {data && (
        <Riquadro titolo={<>Da guardare {segnali.length > 0 && <span className="font-normal text-muted-foreground">({segnali.length})</span>}</>} pieno={segnali.length > 0}>
          {segnali.length === 0 ? (
            <p className="text-sm text-muted-foreground">Niente di strano in questo periodo: nessun modello che fallisce, nessuna riserva usata spesso, nessun allarme aperto.</p>
          ) : (
            <ul className="divide-y">
              {segnali.map((s, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2 text-xs sm:px-4">
                  <div className="min-w-0 flex-1 space-y-0.5 xl:flex xl:items-baseline xl:gap-3 xl:space-y-0">
                    <Stato tono={TONO_SEGNALE[s.gravita]} className="whitespace-normal xl:shrink-0">{s.titolo}</Stato>
                    <p className="min-w-0 break-words text-muted-foreground">{s.dettaglio}</p>
                  </div>
                  {s.task_key && <Button variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-xs" onClick={() => vaiA(s.task_key!)}>Vedi</Button>}
                </li>
              ))}
            </ul>
          )}
        </Riquadro>
      )}

      <BarraElenco label="Filtra i compiti">
        <CampoRicerca etichetta="Cerca un compito o un modello" placeholder="Compito o modello…" valore={cerca} onCambia={setCerca} />
        <div className="flex h-8 shrink-0 items-center gap-2">
          <Switch id="prove-solo-attivi" checked={soloAttivi} onCheckedChange={setSoloAttivi} />
          <Label htmlFor="prove-solo-attivi" className="text-xs font-normal">Solo con chiamate</Label>
        </div>
      </BarraElenco>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : compiti.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Nessun compito {cerca ? `per «${cerca}»` : "in questo periodo"}.</p>
          ) : (
            <ElencoTabella
              nome="Compiti e modelli"
              righe={compiti}
              chiave={(c) => c.task_key}
              aperte={aperti}
              onApri={apri}
              onRiga={(c) => apri(c.task_key)}
              colonne={[
                { titolo: "Compito", cella: (c) => nomeCompito(c) },
                { titolo: "Stato", cella: (c) => <Stato tono={c.configurato && c.abilitato ? "buono" : "spento"}>{!c.configurato ? "Senza configurazione" : c.abilitato ? "Attivo" : "Spento"}</Stato>, telefono: "destra" },
                { titolo: "Modello", cella: (c) => c.principale ? <span title={c.principale}>{nomeModello(c.principale)}</span> : "Ripiego del router" },
                { titolo: "Riserve", cella: (c) => c.riserve.map(nomeModello).join(", ") || "—", classe: "max-w-72 truncate", suggerimento: (c) => c.riserve.join(", ") },
                { titolo: "Chiamate", numero: true, cella: (c) => intero(c.chiamate) },
                { titolo: "Errori", numero: true, cella: (c) => errori(c) > 0 ? <span className="text-red-700">{errori(c)}</span> : 0 },
                { titolo: "Dalla riserva", numero: true, cella: (c) => daRiserva(c) > 0 ? <span className="text-orange-700">{daRiserva(c)}</span> : 0 },
                { titolo: "Costo", numero: true, cella: (c) => usd(c.costo) },
                { titolo: "Quota", numero: true, cella: quota },
                { titolo: "Codice", cella: (c) => c.task_key, classe: "text-xs text-muted-foreground", telefono: "no" },
              ]}
              dettaglio={(c) => c.modelli.length === 0 ? <p className="text-xs text-muted-foreground">Nessuna chiamata nel periodo.</p> : <ModelliDelCompito c={c} />}
            />
          )}
          {soloAttivi && fermi.length > 0 && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">
              {fermi.length} compiti configurati non hanno fatto chiamate in {giorni} giorni.{" "}
              <button type="button" className="underline underline-offset-2" onClick={() => setSoloAttivi(false)}>Mostrali</button>
            </p>
          )}
        </CardContent>
      </Card>

      {data && data.diretti.length > 0 && (
        <Riquadro titolo="Chiamate dirette ai fornitori" nota="Fuori dal router." pieno>
          <ElencoTabella
            nome="Chiamate dirette ai fornitori"
            righe={data.diretti}
            chiave={(d) => `${d.provider}-${d.modello}`}
            colonne={[
              { titolo: "Modello", cella: (d) => <span title={d.modello}>{nomeModello(d.modello)}</span> },
              { titolo: "Fornitore", cella: (d) => d.provider },
              { titolo: "Chiamate", numero: true, cella: (d) => intero(d.chiamate) },
              { titolo: "Errori", numero: true, cella: (d) => d.errori > 0 ? <span className="text-red-700">{intero(d.errori)}</span> : 0 },
              { titolo: "Costo", numero: true, cella: (d) => usd(d.costo) },
              { titolo: "Ultima", cella: (d) => quando(d.ultima) },
            ]}
          />
        </Riquadro>
      )}
      </>}
    </>
  );
}

function ModelliDelCompito({ c }: { c: CompitoAI }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-background">
      <ElencoTabella
        nome={`Modelli usati per ${nomeCompito(c)}`}
        righe={c.modelli}
        chiave={(m) => m.modello}
        colonne={[
          { titolo: "Modello", cella: (m) => <span title={m.modello}>{nomeModello(m.modello)}</span> },
          { titolo: "Ruolo", cella: (m) => <Stato tono={m.ruolo === "fuori_catena" ? "attenzione" : m.ruolo === "principale" ? "neutro" : "spento"}>{RUOLI[m.ruolo]}</Stato>, telefono: "destra" },
          { titolo: "Chiamate", numero: true, cella: (m) => intero(m.chiamate) },
          { titolo: "Errori", numero: true, cella: (m) => m.errori > 0 ? <span className="text-red-700">{intero(m.errori)}</span> : 0 },
          { titolo: "Da riserva", numero: true, cella: (m) => intero(m.da_riserva) },
          { titolo: "Per chiamata", numero: true, cella: (m) => usd(m.costo_medio, 4) },
          { titolo: "Tempo tipico", numero: true, cella: (m) => secondi(m.p50_ms) },
          { titolo: "Tempo lento", numero: true, cella: (m) => secondi(m.p95_ms) },
          { titolo: "Cache", numero: true, cella: (m) => m.cache_pct == null ? "—" : `${String(m.cache_pct).replace(".", ",")}%` },
          { titolo: "Token in", numero: true, cella: (m) => intero(m.token_in) },
          { titolo: "Token out", numero: true, cella: (m) => intero(m.token_out) },
          { titolo: "Aziende", numero: true, cella: (m) => intero(m.aziende) },
          { titolo: "Ultima", cella: (m) => quando(m.ultima) },
          { titolo: "Ultimo errore", cella: (m) => m.ultimo_errore ? <span className="text-red-700"><TestoLungo testo={m.ultimo_errore} /></span> : "—" },
        ]}
      />
    </div>
  );
}
