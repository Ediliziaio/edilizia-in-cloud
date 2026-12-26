import { lazy, Suspense, useState } from "react";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Activity, HardDrive, Landmark } from "lucide-react";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { MonitorSpazio } from "@/components/admin/MonitorSpazio";
import { useCanoniAziende } from "@/hooks/superadmin/useCanoniAziende";
import { Avvisi } from "@/components/admin/consumi/Avvisi";
import { ConsumoBanche } from "@/components/admin/consumi/ConsumoBanche";
import { DettaglioAzienda } from "@/components/admin/consumi/DettaglioAzienda";
import { chiaveAndamento, GraficoAndamento } from "@/components/admin/consumi/GraficoAndamento";
import {
  avvisi, chiaveBanche, chiaveSpazio, conta, costo, costoPrima, creditoFinito, disponibile, resta, tornaAllaRicerca, eCliente, euro, filtraOrdina, guadagno, momento, ordini, periodi, problemi, rigaInterna, schemaRiepilogo, somme,
  type Azienda, type Credito, type Ordine, type Riepilogo,
} from "@/components/admin/consumi/dati";
import { Cerca, ElencoSalute, Filtro, FineElenco, Vuoto } from "@/components/admin/platform-health/HealthLists";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";

const FinOpsPanel = lazy(() => import("@/components/admin/FinOpsPanel"));
const sezioni = [
  { id: "attivita", label: "Attività", icon: Activity },
  { id: "spazio", label: "Spazio e backup", icon: HardDrive },
  { id: "banche", label: "Banche", icon: Landmark },
] as const;
const chiaveConsumi = "admin-consumi-riepilogo";
const pagina = 30;

export default function ConsumiAziendePage() {
  const [finops, setFinops] = useState(false);
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const vista = sezioni.find((s) => s.id === params.get("vista"))?.id ?? "attivita";
  const giorni = [1, 7].includes(Number(params.get("giorni"))) ? Number(params.get("giorni")) as 1 | 7 : 30;
  const ordine = (Object.keys(ordini) as Ordine[]).find((o) => o === params.get("ordine")) ?? "costo";
  const cerca = params.get("cerca") ?? "";

  const query = useQuery({
    enabled: vista === "attivita", queryKey: [chiaveConsumi, giorni], staleTime: 300_000,
    refetchOnWindowFocus: false, retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_consumi_riepilogo" as never, { p_giorni: giorni } as never)
        .abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      return schemaRiepilogo.parse(data);
    },
  });
  // Il canone è mensile: si confronta solo con trenta giorni di consumi.
  const mensile = vista === "attivita" && giorni === 30;
  const canoni = useCanoniAziende(mensile);
  const soloPerdite = mensile && params.get("mostra") === "perdita";
  const chiaveVista = vista === "banche" ? chiaveBanche : chiaveSpazio;
  const vistaInLettura = useIsFetching({ queryKey: chiaveVista }) > 0;
  const inLettura = vista === "attivita" ? query.isFetching : vistaInLettura;

  const aggiorna = () => Promise.all([query.refetch(), ...(mensile ? [canoni.refetch()] : []), queryClient.invalidateQueries({ queryKey: [chiaveAndamento] }), queryClient.invalidateQueries({ queryKey: ["admin-consumi-dettaglio"] })]);

  /** Scrive nell'indirizzo; un valore vuoto (cioè quello di partenza) viene tolto. */
  function scrivi(valori: Record<string, string>) {
    setParams((prima) => {
      const nuovi = new URLSearchParams(prima);
      for (const [nome, valore] of Object.entries(valori)) {
        if (valore) nuovi.set(nome, valore);
        else nuovi.delete(nome);
      }
      return nuovi;
    }, { replace: true });
  }

  return (
    <PaginaAzienda titolo="Consumi per azienda" icona={Activity}
      azioni={<BottoneAggiorna inCorso={inLettura} onClick={() => void (vista === "attivita" ? aggiorna() : queryClient.refetchQueries({ queryKey: chiaveVista }))} />}
      schede={{ label: "Sezioni consumi", voci: sezioni, scelta: vista, onCambia: (v) => scrivi({ vista: v === "attivita" ? "" : v, cerca: "", modulo: "", mostra: "" }) }}>
      <TabsContent value={vista} className="mt-0 space-y-3">
        {vista === "attivita" && <NumeriPagina titolo="Consumi" inAttesa={query.isPending} numeri={numeri(query.data, mensile ? { canoni: canoni.data, inLettura: canoni.isPending, attivo: soloPerdite, onClick: () => scrivi({ mostra: soloPerdite ? "" : "perdita" }) } : null)} />}
        {vista === "spazio" ? <MonitorSpazio cerca={cerca} modulo={params.get("modulo") ?? ""} quasiPiene={params.get("mostra") === "piene"} scrivi={scrivi} /> : vista === "banche" ? <ConsumoBanche cerca={cerca} scrivi={scrivi} /> : <>
          {query.isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
            <span>{query.data ? "Aggiornamento non riuscito. Sono visibili gli ultimi dati letti." : "Impossibile caricare i consumi."}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>Riprova</Button>
          </div>}
          {query.data && <Avvisi avvisi={avvisi(query.data)} />}
          <Elenco dati={query.data} inAttesa={query.isPending} giorni={giorni} ordine={ordine} cerca={cerca} scrivi={scrivi} canoni={mensile ? canoni.data : undefined} mensile={mensile} soloPerdite={soloPerdite} />
        </>}
      </TabsContent>
    </PaginaAzienda>
  );
}

interface Perdite { canoni?: ReadonlyMap<string, number>; inLettura: boolean; attivo: boolean; onClick: () => void }

function numeri(dati: Riepilogo | undefined, perdite: Perdite | null) {
  const interna = dati ? rigaInterna(dati) : null;
  const t = somme([...(dati?.righe ?? []).filter((r) => r.company_id), ...(interna ? [interna] : [])]);
  const oppure = (v: string) => (dati ? v : "—");
  const inPerdita = perdite?.canoni && dati ? dati.righe.filter((r) => (guadagno(r, perdite.canoni) ?? 0) < 0) : null;
  const nonPagano = inPerdita?.filter((r) => !perdite?.canoni?.get(r.company_id ?? "")).length ?? 0;
  const variazione = t.prima > 0 ? Math.round((t.costo - t.prima) / t.prima * 100) : null;
  return [
    {
      nome: "Costo", valore: oppure(euro(t.costo)), spiega: "Quanto paghiamo ai fornitori per AI, render (stima) ed email (stima), uso interno compreso. Variazione sul periodo precedente.",
      variazione: variazione === null ? undefined : { testo: (variazione > 0 ? "+" : "") + variazione + "%", su: variazione <= 0 },
    },
    { nome: "Dal portafoglio", valore: oppure(euro(t.portafoglio)), spiega: "Uscito dal portafoglio dei clienti per l’AI" },
    { nome: "In omaggio", valore: oppure(euro(t.omaggio)), spiega: "Coperto dal credito AI regalato ogni mese col piano" },
    { nome: "Email inviate", valore: oppure(conta(t.email)) },
    { nome: "Problemi", valore: oppure(conta(t.problemi)) },
    ...(perdite ? [{
      nome: "In perdita", valore: inPerdita ? conta(inPerdita.length) : perdite.inLettura ? "…" : "—",
      dettaglio: nonPagano > 0 ? `${nonPagano} senza canone` : undefined,
      spiega: inPerdita || perdite.inLettura ? "AI ed email degli ultimi 30 giorni oltre canone e portafoglio. Tocca per vedere solo loro" : "Canoni non letti: usa Aggiorna",
      tono: inPerdita?.length ? "critico" as const : undefined, onClick: inPerdita ? perdite.onClick : undefined, attivo: perdite.attivo,
    }] : []),
  ];
}

function ValoreCredito({ credito }: { credito?: Credito }) {
  if (!credito) return <span className="text-muted-foreground">—</span>;
  return <span className={creditoFinito(credito) ? "font-semibold text-destructive" : undefined}>{euro(disponibile(credito))}</span>;
}

function Problemi({ numero }: { numero: number }) {
  return <span className={numero > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{conta(numero)}</span>;
}

function Elenco({ dati, inAttesa, giorni, ordine, cerca, scrivi, canoni, mensile, soloPerdite }: {
  dati?: Riepilogo;
  inAttesa: boolean;
  giorni: 1 | 7 | 30;
  ordine: Ordine;
  cerca: string;
  scrivi: (valori: Record<string, string>) => void;
  canoni?: ReadonlyMap<string, number>;
  mensile: boolean;
  soloPerdite: boolean;
}) {
  // «Mostra altri» riparte da capo quando cambiano i filtri, senza rimontare la barra mentre si scrive.
  const filtri = [giorni, ordine, cerca, soloPerdite].join("|");
  const [altri, mostra] = useState({ filtri, quanti: pagina });
  const visibili = altri.filtri === filtri ? altri.quanti : pagina;
  const tutte = dati?.righe.filter((r) => r.company_id) ?? [];
  // Se i canoni non arrivano il filtro non si applica: un elenco vuoto direbbe «nessuna in perdita».
  const filtraPerdite = soloPerdite && !!canoni;
  const aziende = filtraPerdite ? tutte.filter((r) => (guadagno(r, canoni) ?? 0) < 0) : tutte;
  const interna = dati && !filtraPerdite ? rigaInterna(dati) : null;
  const trovate = filtraOrdina(aziende, cerca, ordine, dati?.crediti);
  const internaTrovata = interna && filtraOrdina([interna], cerca, ordine)[0];
  const totale = somme([...trovate, ...(internaTrovata ? [internaTrovata] : [])]);
  const crediti = new Map(dati?.crediti.map((c) => [c.company_id, c]));
  // Da telefono si vede la colonna che si sta ordinando al posto del costo.
  const da = (colonna: Ordine, largo: number) => (ordine === colonna ? 0 : largo);
  const vuoto = !tutte.length && !interna;
  const canoneDi = (r: Azienda) => (eCliente(r) ? canoni?.get(r.company_id ?? "") : undefined);
  const cifraGuadagno = (r: Azienda) => { const g = guadagno(r, canoni); return g == null ? "—" : <span className={g < 0 ? "font-semibold text-destructive" : undefined}>{euro(g)}</span>; };
  const conCanone = trovate.filter((r) => canoneDi(r) != null);

  const riga = (r: Azienda) => ({
    chiave: r.company_id ?? "interno",
    nome: r.azienda,
    celle: [
      r.company_id && r.piattaforma ? r.azienda + " (piattaforma)" : r.azienda, <ValoreCredito key="c" credito={crediti.get(r.company_id ?? "")} />, euro(costo(r)), euro(costoPrima(r)),
      eCliente(r) ? euro(r.ai_portafoglio) : "—", eCliente(r) ? euro(r.ai_omaggio) : "—",
      ...(ordine === "resta" ? [eCliente(r) ? euro(resta(r)) : "—"] : []),
      ...[r.ai_richieste, r.email, r.render, r.passaggi].map((v, i) => v ? conta(v) : <span key={i} className="text-muted-foreground">0</span>),
      <Problemi key="p" numero={problemi(r)} />,
      ...(mensile ? [canoneDi(r) == null ? "—" : euro(canoneDi(r)!), <span key="g">{cifraGuadagno(r)}</span>] : []),
    ],
    dettaglio: <DettaglioAzienda azienda={r} credito={crediti.get(r.company_id ?? "")} giorni={giorni} />,
  });

  return (
    <>
      <ElencoSalute
        title="Attività"
        description="Una riga per azienda. Apri una riga per vedere da cosa dipendono costi e problemi."
        toolbar={<>
          <Cerca label="Cerca azienda" value={cerca} onChange={(v) => scrivi({ cerca: v })} />
          <Filtro label="Periodo" value={String(giorni)} onChange={(v) => scrivi({ giorni: v === "30" ? "" : v })}>
            {Object.entries(periodi).map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
          </Filtro>
          <Filtro label="Ordina per" value={ordine} onChange={(v) => scrivi({ ordine: v === "costo" ? "" : v })}>
            {Object.entries(ordini).map(([v, nome]) => <option key={v} value={v}>Per {nome[0].toLowerCase() + nome.slice(1)}</option>)}
          </Filtro>
        </>}
      >
        {inAttesa && <div role="status" aria-label="Caricamento dei consumi" className="space-y-2 p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-24 w-full" /></div>}
        {dati && vuoto && <Vuoto>
          Nessuna attività registrata in questo periodo.
          {giorni !== 30 && <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => scrivi({ giorni: "" })}>Guarda gli ultimi 30 giorni</Button>}
        </Vuoto>}
        {dati && !vuoto && !trovate.length && !internaTrovata && <Vuoto>
          {filtraPerdite && !cerca ? "Nessuna azienda costa più di quanto paga." : "Nessuna azienda corrisponde alla ricerca."}
          <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => { scrivi({ cerca: "", mostra: "" }); tornaAllaRicerca(); }}>Azzera</Button>
        </Vuoto>}
        {(trovate.length > 0 || internaTrovata) && <GraficoAndamento righe={[...trovate, ...(internaTrovata ? [internaTrovata] : [])]} giorni={giorni} className="border-b px-4 py-3 sm:px-5" />}
        {(trovate.length > 0 || internaTrovata) && <Tabella
          titolo="Consumi per azienda"
          colonne={[
            { titolo: "Azienda" }, { titolo: "Credito", largo: 90, da: da("credito", 440), numero: true },
            { titolo: "Costo", largo: 86, da: ["credito", "portafoglio", "omaggio", "resta"].includes(ordine) ? 440 : 0, numero: true },
            { titolo: "Prima", largo: 84, da: ordine === "resta" ? 1200 : 1080, numero: true }, { titolo: "Portafoglio", largo: 92, da: da("portafoglio", 600), numero: true },
            { titolo: "Omaggio", largo: 82, da: da("omaggio", 680), numero: true },
            ...(ordine === "resta" ? [{ titolo: "Resta a noi", largo: 92, numero: true }] : []), { titolo: "Richieste AI", largo: 105, da: 950, numero: true },
            { titolo: "Email", largo: 75, da: da("email", 1000), numero: true }, { titolo: "Render", largo: 75, da: 1240, numero: true },
            { titolo: "Automazioni", largo: 105, da: 1330, numero: true }, { titolo: "Problemi", largo: 70, da: 520, numero: true },
            ...(mensile ? [{ titolo: "Canone", largo: 88, da: 900, numero: true }, { titolo: "Guadagno", largo: 88, da: soloPerdite ? 0 : 720, numero: true }] : []),
          ]}
          righe={[...trovate.slice(0, visibili), ...(internaTrovata ? [internaTrovata] : [])].map(riga)}
          totale={[
            "Totale", "", euro(totale.costo), euro(totale.prima), euro(totale.portafoglio), euro(totale.omaggio), ...(ordine === "resta" ? [""] : []), conta(totale.richieste),
            conta(totale.email), conta(totale.render), conta(totale.passaggi), <Problemi key="p" numero={totale.problemi} />,
            ...(mensile ? (canoni ? [euro(conCanone.reduce((t, r) => t + canoneDi(r)!, 0)), euro(conCanone.reduce((t, r) => t + guadagno(r, canoni)!, 0))] : ["—", "—"]) : []),
          ]}
        />}
        <FineElenco mostrati={visibili} totale={trovate.length} onMore={() => mostra({ filtri, quanti: visibili + pagina })} />
      </ElencoSalute>

      {dati && <div className="px-1 text-xs text-muted-foreground">
        <p>Dal {momento(dati.dal)} al {momento(dati.al)}, ora italiana. I costi di render ed email sono stime, quelli dell’AI possono esserlo.</p>
        <details className="mt-1">
          <summary className="cursor-pointer rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Come leggere i numeri</summary>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>Costo: quanto paghiamo noi ai fornitori per AI, render ed email. Apri una riga per vederli divisi. «Prima» è lo stesso costo nel periodo precedente, di uguale durata.</li>
            <li>Grafico: lo stesso costo diviso per giorno, o per ora nelle ultime 24 ore. Segue il periodo e la ricerca. Il primo e l’ultimo giorno non sono interi.</li>
            <li>Costo dei render, stima: per i render nuovi sommiamo ogni immagine pagata, comprese quelle rifatte o scartate, col costo calcolato dai consumi reali; se il fornitore non li comunica, resta una stima. Per i vecchi usiamo il listino di OpenAI: circa 0,15 € in qualità alta, 0,04 € in standard, con gli infissi contati sempre come standard. Mancano i controlli automatici sulle immagini e le chiamate scadute senza risposta, quindi può essere più basso del vero. Le planimetrie sono già nel costo AI.</li>
            <li>Costo delle email, stima: circa 0,40 € ogni 1.000 con Resend ed Elastic. In realtà si paga un canone fisso. Le caselle proprie non costano a invio.</li>
            <li>Resta a noi: portafoglio meno costo AI. Non comprende i render, che si pagano con i loro crediti.</li>
            <li>Guadagno (solo a 30 giorni): canone pagato più portafoglio, meno il costo di AI ed email. Zero di canone per omaggi, prove e piani gratuiti. Non comprende i render, che si pagano con i loro crediti: sono in <Link to="/admin/fatturato?vista=render-economics" className="underline underline-offset-2">Costi render</Link>. Mancano database, assistenza e commissioni di Stripe.</li>
            <li>Credito: quanto l’azienda può ancora spendere adesso, portafoglio più omaggio del mese. Rosso se usa l’AI e adesso è ferma.</li>
            <li>Portafoglio e Omaggio: da dove è uscito il prezzo dell’AI. L’omaggio è il credito regalato ogni mese col piano. Il portafoglio contiene le ricariche, ma anche i 10 € di benvenuto e gli altri regali: non è tutto denaro incassato. Un lavoro fatto a credito finito non esce da nessuno dei due: diventa un importo «da saldare». Le planimetrie usano i crediti render, quindi lì è zero.</li>
            <li>Avvisi: credito finito adesso, o sotto la soglia, per chi ha usato l’AI negli ultimi 30 giorni; costo almeno raddoppiato (e cresciuto di 1 €), servizio email fermo adesso.</li>
            <li>Richieste AI: senza le ricerche automatiche, che costano quasi nulla e si vedono aprendo la riga.</li>
            <li>Automazioni: passaggi eseguiti. Problemi: errori di AI, email, automazioni e API.</li>
            <li>Non sono compresi database e traffico.</li>
          </ul>
        </details>
      </div>}
    </>
  );
}
