/** /agenzia/lead — i lead di tutti i clienti in un'unica lista, prima quelli che aspettano. */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Phone, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AVVISO, Attesa, BENE, Errore, Esporta, FILTRO, GRAVE, NessunCliente, Pillole, Riquadro, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { leggiLead, useLeadAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { CANALI, PERIODI_LEAD, STATI_LEAD, intervalloLead, linkAttivita, nomeCanale, perche, type LeadAgenzia, type StatoLead } from "@/lib/agenzia/lavoro";
import { formatCount, formatDateTime } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { creaCsv, dataBreve } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const PER_PAGINA = 50, TETTO_CSV = 1000;
const COLORE: Record<StatoLead, string> = { senza_risposta: GRAVE, nuovo: "text-blue-700 dark:text-blue-300", fermo: AVVISO, in_lavorazione: "text-muted-foreground", vinto: BENE, perso: "text-muted-foreground" };
const nomeStato = (s: StatoLead) => ({ senza_risposta: "Senza risposta", nuovo: "Nuovo", fermo: "Fermo", in_lavorazione: "In lavorazione", vinto: "Vinto", perso: "Perso" })[s];

export default function AgenziaLead() {
  useSEO({ title: "Lead dei clienti", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const { periodo, dal, al } = intervalloLead(leggi("periodo"));
  const stato = STATI_LEAD.find((s) => s.value === leggi("stato"))?.value ?? "";
  const canale = CANALI.find((c) => c.value === leggi("canale"))?.value ?? "";
  const pagina = Math.max(1, Math.trunc(Number(leggi("pagina"))) || 1);
  // L'indirizzo comanda: si scrive lì quando si smette di digitare, e se cambia da fuori il campo lo segue.
  const cerca = leggi("q");
  const [testo, setTesto] = useState(cerca);
  const [letto, setLetto] = useState(cerca);
  if (letto !== cerca) { setLetto(cerca); if (testo.trim() !== cerca) setTesto(cerca); }
  const attesa = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(attesa.current), []);
  const scrivi = (v: string) => {
    setTesto(v);
    clearTimeout(attesa.current);
    attesa.current = setTimeout(() => cambia({ q: v.trim(), pagina: "" }), 350);
  };

  const filtri = { dal, al, azienda: leggi("cliente"), stato, canale, cerca };
  const { data, error, isPending, isFetching, refetch } = useLeadAgenzia(filtri, PER_PAGINA, (pagina - 1) * PER_PAGINA);
  const { apri, inApertura } = useApriCliente();
  const [esporta, setEsporta] = useState(false);

  async function scarica() {
    setEsporta(true);
    try {
      const tutti = await leggiLead(filtri, TETTO_CSV);
      scaricaCsv(`lead-agenzia-${dal}-${al}.csv`, creaCsv(
        ["Cliente", "Nome", "Telefono", "Email", "Città", "Arrivato il", "Canale", "Campagna", "Stato", "Perché", "Fase", "Lo segue"],
        tutti.righe.map((l) => [l.azienda, l.nome, l.telefono, l.email, l.citta, formatDateTime(l.creato), nomeCanale(l.canale), l.campagna, nomeStato(l.stato), perche(l), l.fase, l.assegnato])));
      if (tutti.totale > TETTO_CSV) toast.warning(`Nel file ci sono i primi ${formatCount(TETTO_CSV)} lead su ${formatCount(tutti.totale)}: restringi i filtri per gli altri.`);
    } catch (e) { toast.error(messaggioErrore(e, "File non creato. Riprova.")); } finally { setEsporta(false); }
  }

  const pagine = data ? Math.max(1, Math.ceil(data.totale / PER_PAGINA)) : 1;
  const tuttiGliStati = data ? Object.values(data.per_stato).reduce((t, n) => t + (n ?? 0), 0) : undefined;
  const colonne: Colonna<LeadAgenzia>[] = [
    { titolo: "Lead", posto: "testa", classe: "min-w-48", cella: (l) => <><p className="break-words font-semibold">{l.nome}</p>{(!filtri.azienda || l.citta) && <p className="break-words text-xs text-muted-foreground">{[filtri.azienda ? null : l.azienda, l.citta].filter(Boolean).join(" · ")}</p>}</> },
    { titolo: "Stato", posto: "testa", classe: "min-w-44", cella: (l) => <><p className={cn("font-medium", COLORE[l.stato])}>{nomeStato(l.stato)}</p><p className="text-xs text-muted-foreground">{perche(l)}</p></> },
    { titolo: "Contatti", posto: "riga", classe: "max-w-56", cella: (l) => !l.telefono && !l.email ? <span className="text-xs text-muted-foreground">Nessun recapito</span> : <div className="flex flex-wrap items-center gap-x-3 lg:block">
      {l.telefono && <a href={`tel:${l.telefono.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 whitespace-nowrap font-medium underline-offset-2 hover:underline max-lg:py-1"><Phone aria-hidden="true" className="size-3 shrink-0" />{l.telefono}</a>}{l.email && <p className="break-all text-xs text-muted-foreground">{l.email}</p>}</div> },
    { titolo: "Provenienza", posto: "riga", classe: "max-w-60", cella: (l) => <><p>{nomeCanale(l.canale)}</p>{l.campagna && <p className="break-words text-xs text-muted-foreground">{l.campagna}</p>}</> },
    { titolo: "Arrivato", posto: "riga", classe: "whitespace-nowrap", cella: (l) => <span className="text-xs tabular-nums text-muted-foreground">{formatDateTime(l.creato)}</span> },
    { titolo: "Trattativa", posto: "riga", cella: (l) => <><p className={cn(!l.fase && "text-muted-foreground")}>{l.fase ?? "Senza opportunità"}</p><p className="text-xs text-muted-foreground">{l.assegnato ?? "Non assegnato"}</p></> },
    { titolo: "Azioni", posto: "azioni", cella: (l) => <>
      <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs max-lg:h-10 max-lg:text-sm" disabled={inApertura !== null} aria-label={`Apri la scheda di ${l.nome}`} onClick={() => void apri(l.company_id, `/azienda/marketing/contatti/${l.contact_id}`)}>{inApertura === l.company_id ? "Apertura…" : "Apri scheda"}</Button>
      <Button asChild size="sm" variant="outline" className="h-8 px-2.5 text-xs max-lg:h-10 max-lg:text-sm"><Link aria-label={`Crea attività per ${l.nome}`} to={linkAttivita(l.company_id, `Sentire il cliente sul lead ${l.nome}`, filtri.azienda)}>Crea attività</Link></Button></> },
  ];
  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Lead" azioni={<Esporta disabled={!data?.totale || esporta} onClick={() => void scarica()}>{esporta ? "Preparo il file…" : "Esporta per Excel"}</Esporta>} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-72 max-w-full max-sm:w-full"><Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Cerca lead" placeholder="Nome o telefono" className="h-8 pl-8 text-xs max-lg:h-10 max-lg:text-sm" value={testo} onChange={(e) => scrivi(e.target.value)} /></div>
        <select aria-label="Periodo" className={cn(FILTRO, "max-sm:flex-1")} value={periodo} onChange={(e) => cambia({ periodo: e.target.value, pagina: "" })}>{PERIODI_LEAD.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
        <select aria-label="Canale" className={cn(FILTRO, "max-sm:flex-1")} value={canale} onChange={(e) => cambia({ canale: e.target.value, pagina: "" })}><option value="">Tutti i canali</option>{CANALI.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <span className="text-xs tabular-nums text-muted-foreground max-sm:w-full">{dataBreve(dal)} – {dataBreve(al)}</span>
      </div>
      <Pillole etichetta="Stato" scelta={stato} onChange={(v) => cambia({ stato: v, pagina: "" })}
        voci={[{ value: "", label: "Tutti", n: tuttiGliStati }, ...STATI_LEAD.map((s) => ({ ...s, n: data ? data.per_stato[s.value] ?? 0 : undefined }))]} />

      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei lead…</Attesa>
        : data.per_azienda.length === 0 && data.senza_permesso.length === 0 ? <NessunCliente /> : (
          <Riquadro titolo="Elenco dei lead" conto={formatCount(data.totale)} className={cn(isFetching && "opacity-70")}
            destra={!filtri.azienda && data.per_azienda.filter((a) => a.lead > 0).length > 1 && <span className="hidden truncate text-xs text-muted-foreground xl:block">{[...data.per_azienda].filter((a) => a.lead > 0).sort((a, b) => b.lead - a.lead).slice(0, 4).map((a) => `${a.nome} ${formatCount(a.lead)}`).join(" · ")}</span>}
            nota={data.senza_permesso.length > 0 && !filtri.azienda ? `Lead non visibili per ${data.senza_permesso.map((a) => a.nome).join(", ")}: serve il permesso «Contatti» di Marketing.` : undefined}>
            {data.righe.length === 0 ? <Vuoto>{data.senza_permesso.some((a) => a.company_id === filtri.azienda) || data.per_azienda.length === 0 ? "Qui serve il permesso «Contatti» di Marketing: lo dà il cliente." : "Nessun lead con questi filtri."}</Vuoto>
              : <Elenco etichetta="Lead" righe={data.righe} colonne={colonne} chiave={(l) => l.contact_id} />}
            {pagine > 1 && <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-sm">
              <span className="text-xs tabular-nums text-muted-foreground">Pagina {pagina} di {pagine}</span>
              <div className="flex gap-1.5"><Button size="sm" variant="outline" disabled={pagina <= 1} onClick={() => cambia({ pagina: String(pagina - 1) })}>Precedente</Button><Button size="sm" variant="outline" disabled={pagina >= pagine} onClick={() => cambia({ pagina: String(pagina + 1) })}>Successiva</Button></div>
            </div>}
          </Riquadro>
        )}
    </div>
  );
}
