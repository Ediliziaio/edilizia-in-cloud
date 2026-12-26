import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { ElencoTabella, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Valori } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina, type NumeroPagina } from "@/components/admin/NumeriPagina";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda, PaginaIncorporata } from "@/components/shared/PaginaAzienda";
import { GoogleOrganicoChart } from "@/components/admin/site-traffic/GoogleOrganicoChart";
import {
  DOMINIO_EIC, dominioSito, PERIODI_TRAFFICO, periodoTraffico, periodoConfrontoGoogle,
  useSitiGoogleMetriche, useConfrontoGoogle, useGoogleOrganicoGiornaliero,
} from "@/hooks/useSitiGoogleMetriche";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { BarChart3, CalendarDays, Compass, FileText, Globe, Inbox, LogIn, type LucideIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { format } from "date-fns";
import { it } from "date-fns/locale";

const SitiGooglePage = lazy(() => import("@/pages/admin/SitiGooglePage"));

interface Riepilogo {
  pagine_viste: number;
  sessioni: number;
  visitatori: number;
  pagine_per_sessione: number | null;
  sessioni_una_pagina: number;
  tempo_tipico_pagina_s: number | null;
  tempo_medio_pagina_s: number | null;
  viste_con_tempo: number;
  crescita_viste_pct: number | null;
  crescita_sessioni_pct: number | null;
  crescita_visitatori_pct: number | null;
  richieste: number;
  tasso_richiesta_pct: number | null;
}

interface Pagina {
  pagina: string; titolo: string | null; viste: number; visitatori: number;
  tempo_tipico_s: number | null; tempo_medio_s: number | null; misurate: number;
  uscite: number; uscite_pct: number | null;
}

interface Ingresso {
  pagina: string; ingressi: number; senza_seguito: number; senza_seguito_pct: number | null;
}

interface Fonte { fonte: string; sessioni: number; visitatori: number; richieste: number }

interface Richiesta {
  quando: string; nome: string | null; fonte: string; ingresso: string; pagine: number | null;
}

interface Giorno { giorno: string; viste: number; sessioni: number; visitatori: number }

interface Traffico {
  riepilogo: Riepilogo;
  pagine: Pagina[];
  ingressi: Ingresso[];
  fonti: Fonte[];
  richieste: Richiesta[];
  giorni: Giorno[];
  calcolato_il: string;
}

function durata(secondi: number | null | undefined): string {
  if (secondi === null || secondi === undefined) return "—";
  if (secondi < 60) return `${Math.round(secondi)}s`;
  return `${Math.floor(secondi / 60)}m ${Math.round(secondi % 60)}s`;
}

/** "2028-09-15" letto come giorno locale: a mezzogiorno nessun fuso lo sposta. */
function giornoLocale(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

const numero = new Intl.NumberFormat("it-IT");
const ora = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

function confronto(pct: number | null): string {
  if (pct === null) return "Senza confronto con il periodo precedente";
  if (pct === 0) return "Come il periodo precedente";
  return `${pct > 0 ? "+" : ""}${numero.format(pct)}% sul periodo precedente`;
}

/** Un numero col confronto sul periodo precedente. */
function conConfronto(nome: string, valore: number, pct: number | null): NumeroPagina {
  return { nome, valore: numero.format(valore), spiega: confronto(pct), variazione: pct ? { testo: `${pct > 0 ? "+" : ""}${numero.format(pct)}%`, su: pct > 0 } : undefined };
}

const METRICHE = {
  visitatori: "Visitatori",
  sessioni: "Visite",
  viste: "Pagine viste",
} as const;
type Metrica = keyof typeof METRICHE;

const SCHEDE = [
  { id: "andamento", label: "Andamento", icon: CalendarDays },
  { id: "pagine", label: "Pagine", icon: FileText },
  { id: "fonti", label: "Fonti", icon: Compass },
  { id: "richieste", label: "Richieste", icon: Inbox },
  { id: "google", label: "Siti e Google", icon: Globe },
] as const;
type Scheda = (typeof SCHEDE)[number]["id"];

/** Da 80% in su la percentuale si nota. */
const alta = (pct: number | null) => (pct === null ? "—" : <span className={pct >= 80 ? "font-medium text-orange-700 dark:text-orange-300" : undefined}>{pct}%</span>);
const percorso = (p: string) => <span className="break-all font-mono text-xs md:break-normal">{p}</span>;

const COLONNE_GIORNI: ColonnaElenco<Giorno>[] = [
  { titolo: "Giorno", cella: (g) => format(giornoLocale(g.giorno), "EEE d MMM", { locale: it }) },
  { titolo: "Visitatori", numero: true, cella: (g) => g.visitatori },
  { titolo: "Visite", numero: true, cella: (g) => g.sessioni },
  { titolo: "Pagine", numero: true, cella: (g) => g.viste },
];
const COLONNE_RICHIESTE: ColonnaElenco<Richiesta>[] = [
  { titolo: "Quando", cella: (q) => format(new Date(q.quando), "d MMM, HH:mm", { locale: it }) },
  { titolo: "Chi", cella: (q) => q.nome ?? "—" },
  { titolo: "Da dove", cella: (q) => q.fonte },
  { titolo: "Entrato da", cella: (q) => percorso(q.ingresso) },
  { titolo: "Pagine viste", numero: true, cella: (q) => q.pagine ?? "—" },
];
const COLONNE_PAGINE: ColonnaElenco<Pagina>[] = [
  { titolo: "Pagina", cella: (p) => percorso(p.pagina) },
  { titolo: "Titolo", telefono: "intera", classe: "max-w-md truncate", suggerimento: (p) => p.titolo, cella: (p) => p.titolo ?? "—" },
  { titolo: "Viste", numero: true, cella: (p) => p.viste },
  { titolo: "Visitatori", numero: true, cella: (p) => p.visitatori },
  { titolo: "Tempo tipico", numero: true, cella: (p) => durata(p.tempo_tipico_s) },
  { titolo: "Uscite", numero: true, cella: (p) => alta(p.uscite_pct) },
];
const COLONNE_INGRESSI: ColonnaElenco<Ingresso>[] = [
  { titolo: "Prima pagina", cella: (i) => percorso(i.pagina) },
  { titolo: "Ingressi", numero: true, cella: (i) => i.ingressi },
  { titolo: "Senza seguito", numero: true, cella: (i) => alta(i.senza_seguito_pct) },
];
const COLONNE_FONTI: ColonnaElenco<Fonte>[] = [
  { titolo: "Fonte", cella: (f) => f.fonte },
  { titolo: "Visite", numero: true, cella: (f) => f.sessioni },
  { titolo: "Visitatori", numero: true, cella: (f) => f.visitatori },
  { titolo: "Richieste", numero: true, cella: (f) => <span className={f.richieste > 0 ? "font-medium" : "text-muted-foreground"}>{f.richieste}</span> },
];

/** Una tabella della pagina col suo titolo, la spiegazione e la frase per quando è vuota. */
function Elenco<T>({ titolo, icona, nota, vuoto, ...tabella }: {
  titolo: string; icona: LucideIcon; nota: string; vuoto: string;
  colonne: ColonnaElenco<T>[]; righe: T[]; chiave: (riga: T) => string;
}) {
  return (
    <Riquadro titolo={titolo} icona={icona} nota={nota} pieno>
      {tabella.righe.length === 0
        ? <p className="p-4 text-center text-sm text-muted-foreground">{vuoto}</p>
        : <ElencoTabella nome={titolo} {...tabella} />}
    </Riquadro>
  );
}

function DatiGoogleTraffico({ giorni }: { giorni: number }) {
  const [mostraTabella, setMostraTabella] = useState(false);
  const { data, isLoading, isError, refetch } = useSitiGoogleMetriche(giorni);
  const sito = data?.siti.find(s => dominioSito(s.dominio) === DOMINIO_EIC);
  const conEntrambeLeFonti = !!(sito?.ga4_property_id && sito?.gsc_site_url);
  const organico = useConfrontoGoogle(giorni, conEntrambeLeFonti);
  const confronto = sito && organico.data?.[sito.id];
  const andamento = useGoogleOrganicoGiornaliero(conEntrambeLeFonti ? sito?.id : undefined, giorni);
  const ga4ConDati = sito && (sito.sessioni > 0 || sito.visualizzazioni > 0 || sito.utenti > 0);
  const gscConDati = sito && (sito.impressioni > 0 || sito.clic > 0);
  const statoFonte = (proprieta: string | null | undefined, conDati: boolean | undefined) =>
    !proprieta ? "Proprietà da associare" : conDati ? undefined : "Nessun dato per il periodo";
  return (
    <Riquadro titolo={`Google giorno per giorno · ${DOMINIO_EIC}`} icona={Globe} nota="GA4 misura le visite. Search Console mostra la visibilità nella ricerca Google.">
        {isLoading && <Skeleton className="h-24 w-full" />}
        {isError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          Impossibile aggiornare i dati Google.
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>
        </div>}
        {data && !data.chiave_google && <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          L’account di servizio Google va configurato: i passi sono qui sopra.
        </p>}
        {data && !sito && <p className="text-sm text-muted-foreground">Il sito va aggiunto con «Aggiungi sito».</p>}
        {sito?.ga4_property_id && sito?.gsc_site_url && (
          <section className="rounded-lg border p-3" aria-label="Confronto Google organico">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold">Google organico</h4>
              {confronto && <p className="text-xs text-muted-foreground">{periodoConfrontoGoogle(confronto)}</p>}
            </div>
            {organico.isLoading && <Skeleton className="mt-3 h-14 w-full" />}
            {organico.isError && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" role="alert">
              Impossibile aggiornare il confronto organico.
              <Button size="sm" variant="outline" onClick={() => void organico.refetch()}>Riprova confronto</Button>
            </div>}
            {!confronto && !organico.isLoading && !organico.isError && (
              <p className="mt-1.5 text-sm text-muted-foreground">Nessun giorno in comune nel periodo selezionato.</p>
            )}
            {confronto && (
              <Valori className="mt-2" voci={[
                { nome: "Clic Search Console", valore: numero.format(confronto.clic) },
                { nome: "Sessioni organiche GA4", valore: numero.format(confronto.sessioni) },
              ]} />
            )}
            {andamento.isLoading && <Skeleton className="mt-4 h-64 w-full" />}
            {andamento.error?.code === "PGRST202" ? (
              <p className="mt-3 text-sm text-muted-foreground">La serie giornaliera richiede un aggiornamento del servizio dati.</p>
            ) : andamento.isError && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="alert">
                Impossibile caricare i dati giornalieri.
                <Button size="sm" variant="outline" onClick={() => void andamento.refetch()}>Riprova grafico</Button>
              </div>
            )}
            {andamento.data && (
              <GoogleOrganicoChart serie={andamento.data} giorni={giorni} mostraTabella={mostraTabella}
                onMostraTabella={() => setMostraTabella(valore => !valore)} />
            )}
          </section>
        )}
        {sito && (
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {[
              { label: "GA4 · Tutti i canali", stato: statoFonte(sito.ga4_property_id, ga4ConDati), valori: [{ label: "Visite", valore: sito.sessioni }, { label: "Pagine viste", valore: sito.visualizzazioni }] },
              { label: "Search Console", stato: statoFonte(sito.gsc_site_url, gscConDati), valori: [{ label: "Clic dalla ricerca", valore: sito.clic }, { label: "Impressioni", valore: sito.impressioni }] },
            ].map(fonte => (
              <section key={fonte.label} className="rounded-lg border p-3">
                <h4 className="text-sm font-semibold">{fonte.label}</h4>
                {fonte.stato ? <p className="mt-1 text-sm text-muted-foreground">{fonte.stato}</p>
                  : <Valori className="mt-1.5" voci={fonte.valori.map(({ label, valore }) => ({ nome: label, valore: numero.format(valore) }))} />}
              </section>
            ))}
          </div>
        )}
        {sito?.ultimo_errore && <p className="break-words text-sm text-destructive">{sito.ultimo_errore}</p>}
    </Riquadro>
  );
}

export default function SiteTrafficPage() {
  const [parametri, setParametri] = useSearchParams();
  const queryClient = useQueryClient();
  const giorni = periodoTraffico(parametri.get("giorni"), 30);
  const scheda: Scheda = SCHEDE.find((s) => s.id === parametri.get("scheda"))?.id ?? "andamento";
  const google = scheda === "google";
  // Restano solo i giorni: gli altri filtri nell'indirizzo sono dell'elenco dei siti.
  const setScheda = (id: string) => setParametri((prima) => {
    const dopo = new URLSearchParams();
    if (id !== "andamento") dopo.set("scheda", id);
    if (prima.has("giorni")) dopo.set("giorni", prima.get("giorni")!);
    return dopo;
  }, { replace: true });
  const [metrica, setMetrica] = useState<Metrica>("visitatori");
  const [mostraNumeriGiorni, setMostraNumeriGiorni] = useState(false);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-sito-traffico", giorni],
    queryFn: async () => {
      // La funzione non è nei tipi generati (rigenerati di rado): il cast
      // evita un errore di compilazione senza spegnere i tipi altrove.
      const { data, error } = await supabase.rpc("admin_sito_traffico" as never, { p_giorni: giorni } as never);
      if (error) throw error;
      if (!data) throw new Error("Dati del traffico non disponibili.");
      return data as unknown as Traffico;
    },
    staleTime: 60_000,
    retry: retryAuthorizedRead,
  });

  const r = data?.riepilogo;
  const pagine = data?.pagine ?? [];
  const ingressi = data?.ingressi ?? [];
  const fonti = data?.fonti ?? [];
  const richieste = data?.richieste ?? [];
  const serie = data?.giorni ?? [];

  const unaPaginaPct = r && r.sessioni > 0
    ? Math.round((100 * r.sessioni_una_pagina) / r.sessioni) : null;

  // Con 7 giorni si leggono tutte le date; con 90 si tiene un'etichetta ogni
  // settimana circa, altrimenti l'asse diventa una riga di numeri sovrapposti.
  const intervalloEtichette = serie.length > 45 ? 13 : serie.length > 14 ? 4 : 0;

  return (
    <PaginaAzienda titolo="Traffico del sito" icona={BarChart3}
      azioni={!google && <>
        {data?.calcolato_il && <span className="text-xs text-muted-foreground max-sm:hidden">Aggiornato alle {ora.format(new Date(data.calcolato_il))}</span>}
        <BottoneAggiorna etichetta="Aggiorna traffico" inCorso={isFetching} onClick={() => {
          void refetch();
          void queryClient.invalidateQueries({ queryKey: ["admin-siti-metriche", giorni] });
          void queryClient.invalidateQueries({ queryKey: ["admin-siti-confronto-google", giorni] });
          void queryClient.invalidateQueries({ queryKey: ["admin-sito-google-organico-giornaliero"] });
        }} />
      </>}
      schede={{ label: "Dettaglio del traffico", voci: SCHEDE, scelta: scheda, onCambia: setScheda }}>
      {error && !google && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
          <span className="text-destructive">Impossibile aggiornare i dati del traffico.</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>Riprova</Button>
        </div>
      )}
      {!google && <NumeriPagina titolo="Traffico" inAttesa={isLoading}
        destra={<VisteElenco label="Periodo del traffico" valore={String(giorni)} viste={PERIODI_TRAFFICO.map((g) => ({ id: String(g), nome: `${g} giorni` }))}
          onCambia={(g) => setParametri((prev) => {
            const next = new URLSearchParams(prev);
            next.set("giorni", g);
            return next;
          }, { replace: true })} />}
        numeri={r ? [
          conConfronto("Visitatori", r.visitatori, r.crescita_visitatori_pct),
          conConfronto("Visite", r.sessioni, r.crescita_sessioni_pct),
          conConfronto("Pagine viste", r.pagine_viste, r.crescita_viste_pct),
          { nome: "Pagine a visita", valore: r.pagine_per_sessione === null ? "—" : numero.format(r.pagine_per_sessione) },
          { nome: "Richieste", valore: numero.format(r.richieste), spiega: r.tasso_richiesta_pct !== null ? `${numero.format(r.tasso_richiesta_pct)} richieste ogni 100 visite` : "nessuna visita nel periodo" },
          { nome: "Tempo tipico", valore: durata(r.tempo_tipico_pagina_s), spiega: `Tempo tipico su una pagina: ${r.viste_con_tempo > 0 ? `metà delle letture dura meno · su ${r.viste_con_tempo} viste` : "nessuna vista ancora misurata"}` },
          { nome: "Una pagina sola", valore: unaPaginaPct === null ? "—" : `${unaPaginaPct}%`, spiega: `Visite di una pagina sola: ${r.sessioni_una_pagina} visite su ${r.sessioni}`, tono: unaPaginaPct !== null && unaPaginaPct > 70 ? "attenzione" : undefined },
        ] : ["Visitatori", "Visite", "Pagine viste", "Richieste"].map((nome) => ({ nome, valore: "—" }))} />}

      <TabsContent value={scheda} className="mt-0 min-w-0 space-y-3">
        {scheda === "andamento" && serie.length > 1 && (
          <Riquadro titolo="Andamento giornaliero" icona={CalendarDays} nota="Giorni in ora italiana." azioni={<>
            <VisteElenco label="Metrica del grafico" valore={metrica} onCambia={setMetrica} viste={(Object.keys(METRICHE) as Metrica[]).map((id) => ({ id, nome: METRICHE[id] }))} />
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-expanded={mostraNumeriGiorni} onClick={() => setMostraNumeriGiorni((v) => !v)}>
              {mostraNumeriGiorni ? "Nascondi i numeri" : "Mostra i numeri"}
            </Button>
          </>}>
            <div role="img"
                 aria-label={`${METRICHE[metrica]} al giorno negli ultimi ${giorni} giorni, in ora italiana`}>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={serie} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}
                          barCategoryGap={serie.length > 45 ? 1 : 2}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="giorno" tickLine={false} axisLine={false}
                         interval={intervalloEtichette}
                         tickFormatter={(g: string) => format(giornoLocale(g), "d MMM", { locale: it })}
                         tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40}
                         tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                  <Tooltip
                    cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    labelFormatter={(g: string) => format(giornoLocale(g), "EEEE d MMMM", { locale: it })}
                    formatter={(_valore: number, _nome: string, voce: { payload?: Giorno }) => [
                      `${voce.payload?.visitatori ?? 0} visitatori · ${voce.payload?.sessioni ?? 0} visite · ${voce.payload?.viste ?? 0} pagine`,
                      "",
                    ]}
                    separator=""
                    contentStyle={{
                      backgroundColor: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey={metrica} fill="hsl(var(--primary))" radius={[4, 4, 0, 0]}
                       maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {mostraNumeriGiorni && <div className="-mx-3 -mb-3 border-t sm:-mx-4"><ElencoTabella nome="Numeri giorno per giorno" colonne={COLONNE_GIORNI} righe={[...serie].reverse()} chiave={(g) => g.giorno} /></div>}
          </Riquadro>
        )}
        {scheda === "richieste" && r && (
          <Elenco titolo="Richieste dal sito" icona={Inbox} nota="Le richieste sono ordinate per data di invio del modulo." vuoto="Nessuna richiesta arrivata dal sito nel periodo"
            colonne={COLONNE_RICHIESTE} righe={richieste} chiave={(q) => `${q.quando}-${richieste.indexOf(q)}`} />
        )}
        {scheda === "pagine" && r && (
          <Elenco titolo="Pagine più viste" icona={FileText} vuoto="Nessuna pagina vista nel periodo"
            nota="«Tempo tipico» indica la mediana delle visualizzazioni misurate. «Uscite» indica quante volte la pagina è stata l’ultima della visita."
            colonne={COLONNE_PAGINE} righe={pagine} chiave={(p) => p.pagina} />
        )}
        {scheda === "fonti" && r && (
          <div className="grid min-w-0 items-start gap-3 xl:grid-cols-2">
            <Elenco titolo="Pagine di ingresso" icona={LogIn} nota="«Senza seguito» indica le visite terminate sulla pagina di ingresso." vuoto="Nessun ingresso nel periodo"
              colonne={COLONNE_INGRESSI} righe={ingressi} chiave={(i) => i.pagina} />
            <Elenco titolo="Origine delle visite" icona={Compass} nota="La fonte è rilevata all’ingresso. «Diretto» include anche le visite senza fonte riconoscibile." vuoto="Nessuna visita nel periodo"
              colonne={COLONNE_FONTI} righe={fonti} chiave={(f) => f.fonte} />
          </div>
        )}
        {google && <>
          <PaginaIncorporata><Suspense fallback={<Skeleton className="h-48 w-full" />}><SitiGooglePage /></Suspense></PaginaIncorporata>
          <DatiGoogleTraffico giorni={giorni} />
        </>}
      </TabsContent>
    </PaginaAzienda>
  );
}
