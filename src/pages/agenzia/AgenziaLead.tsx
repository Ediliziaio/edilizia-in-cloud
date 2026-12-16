/** /agenzia/lead — i lead di tutti i clienti in un'unica lista, prima quelli che aspettano. */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Phone, Search, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { AVVISO, Attesa, BENE, CAMPO, Errore, GRAVE, NessunCliente, Pillole } from "@/components/agenzia/comuni";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { leggiLead, useLeadAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { CANALI, PERIODI_LEAD, STATI_LEAD, intervalloLead, linkAttivita, nomeCanale, perche, type StatoLead } from "@/lib/agenzia/lavoro";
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
  return (
    <div className="space-y-4">
      <StudioPageHeader title="Lead" icon={UsersRound} description="I lead di tutti i clienti, prima quelli che aspettano" action={
        <Button variant="outline" className="gap-1.5" disabled={!data?.totale || esporta} onClick={() => void scarica()}><Download aria-hidden="true" className="size-4" /> {esporta ? "Preparo il file…" : "Esporta per Excel"}</Button>
      } />
      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        <select aria-label="Periodo" className={CAMPO} value={periodo} onChange={(e) => cambia({ periodo: e.target.value, pagina: "" })}>{PERIODI_LEAD.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
        <select aria-label="Cliente" className={cn(CAMPO, "lg:max-w-64")} value={filtri.azienda} onChange={(e) => cambia({ cliente: e.target.value, pagina: "" })}>
          <option value="">Tutti i clienti</option>
          {(data?.per_azienda ?? []).map((a) => <option key={a.company_id} value={a.company_id}>{a.nome} ({formatCount(a.lead)})</option>)}
        </select>
        <select aria-label="Canale" className={CAMPO} value={canale} onChange={(e) => cambia({ canale: e.target.value, pagina: "" })}><option value="">Tutti i canali</option>{CANALI.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <div className="relative min-w-0 lg:w-64">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Cerca lead" placeholder="Nome o telefono" className="pl-9" value={testo} onChange={(e) => scrivi(e.target.value)} />
        </div>
        <span className="col-span-2 text-xs tabular-nums text-muted-foreground">Arrivati dal {dataBreve(dal)} al {dataBreve(al)}</span>
      </div>
      <Pillole etichetta="Stato" scelta={stato} onChange={(v) => cambia({ stato: v, pagina: "" })}
        voci={[{ value: "", label: "Tutti", n: tuttiGliStati }, ...STATI_LEAD.map((s) => ({ ...s, n: data ? data.per_stato[s.value] ?? 0 : undefined }))]} />

      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei lead…</Attesa>
        : data.per_azienda.length === 0 && data.senza_permesso.length === 0 ? <NessunCliente /> : (
          <section aria-label="Elenco dei lead" aria-busy={isFetching} className={cn("rounded-xl border bg-card", isFetching && "opacity-70")}>
            {data.righe.length === 0 ? <p className="p-5 text-sm">{data.per_azienda.length === 0 ? "Nessun cliente ti ha ancora dato il permesso «Contatti»." : "Nessun lead con questi filtri."}</p> : <ul className="divide-y">
              {data.righe.map((l) => (
                <li key={l.contact_id} className="grid gap-x-4 gap-y-2 p-3 sm:p-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_auto] lg:items-center">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold">{l.nome}</p>
                    <p className="break-words text-xs text-muted-foreground">{[l.azienda, l.citta].filter(Boolean).join(" · ")}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs">
                      {l.telefono && <a href={`tel:${l.telefono.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 py-1 font-medium underline-offset-2 hover:underline"><Phone aria-hidden="true" className="size-3" />{l.telefono}</a>}
                      {l.email && <span className="break-all py-1 text-muted-foreground">{l.email}</span>}
                    </p>
                  </div>
                  <div className="min-w-0 text-sm">
                    <p className={cn("font-medium", COLORE[l.stato])}>{nomeStato(l.stato)}</p>
                    <p className="text-xs text-muted-foreground">{perche(l)}</p>
                  </div>
                  <div className="min-w-0 text-xs text-muted-foreground">
                    <p className="break-words">{[nomeCanale(l.canale), l.campagna].filter(Boolean).join(" · ")}</p>
                    <p className="break-words">{formatDateTime(l.creato)}</p>
                    <p className="break-words">{[l.fase ? `Fase: ${l.fase}` : "Senza opportunità", l.assegnato ? `lo segue ${l.assegnato}` : "non assegnato"].join(" · ")}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 lg:justify-end">
                    <Button size="sm" disabled={inApertura !== null} aria-label={`Apri la scheda di ${l.nome}`} onClick={() => void apri(l.company_id, `/azienda/marketing/contatti/${l.contact_id}`)}>{inApertura === l.company_id ? "Apertura…" : "Apri scheda"}</Button>
                    <Button asChild size="sm" variant="outline"><Link aria-label={`Crea attività per ${l.nome}`} to={linkAttivita(l.company_id, `Sentire il cliente sul lead ${l.nome}`)}>Crea attività</Link></Button>
                  </div>
                </li>
              ))}
            </ul>}
            {pagine > 1 && <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-sm">
              <span className="tabular-nums text-muted-foreground">Pagina {pagina} di {pagine} · {formatCount(data.totale)} lead</span>
              <div className="flex gap-1.5"><Button size="sm" variant="outline" disabled={pagina <= 1} onClick={() => cambia({ pagina: String(pagina - 1) })}>Precedente</Button><Button size="sm" variant="outline" disabled={pagina >= pagine} onClick={() => cambia({ pagina: String(pagina + 1) })}>Successiva</Button></div>
            </div>}
            {data.senza_permesso.length > 0 && <p className="border-t p-3 text-xs text-muted-foreground">Lead non visibili per {data.senza_permesso.map((a) => a.nome).join(", ")}: serve il permesso «Contatti» di Marketing.</p>}
          </section>
        )}
    </div>
  );
}
