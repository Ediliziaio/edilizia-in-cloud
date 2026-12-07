/**
 * La settimana (Programmazione, 26/11/2026): una riga per chi esce, una
 * colonna per giorno lavorativo. Si vede chi è fisso dove, chi è scoperto e
 * quali giorni non sono ancora stati preparati. Un clic su una casella apre
 * quel giorno. Il singolo intervento apre il dettaglio senza lasciare la griglia.
 */
import { useId, useRef, useState } from "react";
import { ChevronDown, Copy, Plus, Truck, Undo2 } from "lucide-react";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { useGiornatePreparate } from "@/hooks/useProgrammazioneGiornata";
import { agendaPersone, copiaGiornata, spostaGiorno, type Giornata, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno } from "@/lib/programmazione/giornata";
import { etichettaProblema, type AnteprimaGiornate, type EsitoGiornate, type OpzioniSalvaGiornate } from "@/lib/programmazione/salvataggi";
import { spostaPersonaSettimana, type TrascinamentoSettimana } from "@/lib/programmazione/settimana";
import { usePermissions } from "@/hooks/usePermissions";
import VistaSettimanaCantieri from "@/components/programmazione/VistaSettimanaCantieri";
import DettaglioInterventoSettimana from "@/components/programmazione/DettaglioInterventoSettimana";

function lunediDi(giorno: string): string {
  const d = new Date(`${giorno}T12:00:00Z`).getUTCDay();
  return spostaGiorno(giorno, d === 0 ? -6 : 1 - d);
}

export default function VistaSettimana({ companyId, giorno, nelDatabase, persone, mezzi = [], squadraDellaPersona, onApriGiorno, onSalvaGiorni, onVerificaGiorni }: {
  /** Scrive altri giorni (come «Ripeti nei prossimi giorni»). */
  onSalvaGiorni: (g: Giornata[], opzioni?: OpzioniSalvaGiornate) => Promise<unknown>;
  onVerificaGiorni?: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  companyId: string | null;
  giorno: string;
  nelDatabase: boolean;
  persone: PersonaGiorno[];
  mezzi?: MezzoGiorno[];
  squadraDellaPersona: Map<string, SquadraGiorno>;
  onApriGiorno: (giorno: string) => void;
}) {
  const permessi = usePermissions();
  const puoModificare = permessi.canEditOrders && !permessi.solaLettura;
  const lunedi = lunediDi(giorno);
  const [gestisci, setGestisci] = useState(false);
  const controlsId = useId();
  const oggi = oggiRoma();
  const [fineSettimana, setFineSettimana] = useState(() => [0, 6].includes(new Date(`${giorno}T12:00:00Z`).getUTCDay()));
  const [raggruppamento, setRaggruppamento] = useState<"persone" | "cantieri">("persone");
  const giorni = Array.from({ length: fineSettimana ? 7 : 5 }, (_, n) => spostaGiorno(lunedi, n));
  const settimana = useGiornatePreparate(companyId, giorni, nelDatabase);
  const agende = settimana.map((s) => (!s.caricamento && !s.errore && s.giornata ? agendaPersone(s.giornata) : null));
  const nomiMezzi = new Map(mezzi.map(m => [m.id, m.nome]));
  const nomeSquadra = (id: string) => squadraDellaPersona.get(id)?.nome ?? "\uffff";
  const [inAttesa, setInAttesa] = useState(false);
  const occupato = useRef(false);
  const trascinato = useRef<TrascinamentoSettimana | null>(null);
  const [piano, setPiano] = useState<{ titolo: string; giornate: Giornata[]; anteprima: AnteprimaGiornate; richiesta: string } | null>(null);
  const [daAnnullare, setDaAnnullare] = useState<{ giornate: Giornata[]; versioni: Record<string, number>; richiesta: string } | null>(null);
  // Keep only an identity: every visible field comes from the current verified read.
  const dettaglioScope = JSON.stringify([companyId, giorno, lunedi, raggruppamento, fineSettimana, nelDatabase, permessi, inAttesa, !!piano]);
  const apritoreDettaglio = useRef<HTMLButtonElement | null>(null);
  const [celleEstese, setCelleEstese] = useState<{ scope: string; chiavi: string[] }>({ scope: dettaglioScope, chiavi: [] });
  if (celleEstese.scope !== dettaglioScope) setCelleEstese({ scope: dettaglioScope, chiavi: [] });
  const celleAperte = celleEstese.scope === dettaglioScope ? celleEstese.chiavi : [];
  const alternaCella = (chiave: string) => setCelleEstese(attuale => {
    const chiavi = attuale.scope === dettaglioScope ? attuale.chiavi : [];
    return { scope: dettaglioScope, chiavi: chiavi.includes(chiave) ? chiavi.filter(c => c !== chiave) : [...chiavi, chiave] };
  });
  const [dettaglio, setDettaglio] = useState<{ scope: string; giorno: string; id: string } | null>(null);
  const dettaglioConsentito = permessi.canViewOrders && !permessi.isLoading && !permessi.loadError;
  const fonteDettaglio = dettaglioConsentito && dettaglio?.scope === dettaglioScope
    ? settimana.find(s => s.giorno === dettaglio.giorno && !s.caricamento && !s.errore)
    : undefined;
  const interventoDettaglio = fonteDettaglio?.giornata?.interventi.find(i => i.id === dettaglio?.id) ?? null;
  // Invalidate immediately, including during renewals: a later response must not reopen it.
  if (dettaglio && !interventoDettaglio) setDettaglio(null);
  const apriDettaglio = (data: string, id: string, apritore?: HTMLButtonElement) => {
    if (!dettaglioConsentito || inAttesa || piano) return;
    const fonte = settimana.find(s => s.giorno === data && !s.caricamento && !s.errore);
    if (fonte?.giornata?.interventi.some(i => i.id === id)) {
      apritoreDettaglio.current = apritore ?? null;
      setDettaglio({ scope: dettaglioScope, giorno: data, id });
    }
  };
  const preparati = settimana.filter((s): s is typeof s & { giornata: Giornata } => !!s.giornata && s.giornata.interventi.length > 0);
  const prepara = async (giornate: Giornata[], titolo: string, versioniViste?: Record<string, number>) => {
    if (occupato.current || !onVerificaGiorni || !puoModificare) return;
    occupato.current = true; setInAttesa(true);
    try {
      const anteprima = await onVerificaGiorni(giornate);
      if (versioniViste && Object.entries(versioniViste).some(([data, versione]) => anteprima.versioni[data] !== versione))
        throw new Error("Una giornata è cambiata rispetto alla settimana visibile. Ricarica prima di spostare la persona.");
      setPiano({ titolo, giornate, anteprima, richiesta: crypto.randomUUID() });
    }
    catch (e) { toast.error("Controllo non riuscito: nessuna modifica applicata", { description: e instanceof Error ? e.message : "Riprova tra poco." }); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const copiaSullaProssima = () => {
    const copie = preparati.map(s => ({ ...copiaGiornata(s.giornata, spostaGiorno(s.giorno, 7), new Set()), parziale: s.giornata.parziale }));
    void prepara(copie, "Copia sulla prossima settimana");
  };
  const copiaPrecedente = async () => {
    if (occupato.current || !onVerificaGiorni || !nelDatabase || !puoModificare) return;
    occupato.current = true; setInAttesa(true);
    try {
      const fonti = giorni.map(d => spostaGiorno(d, -7));
      const snapshot = await onVerificaGiorni(fonti.map((d): Giornata => ({ giorno: d, interventi: [], parziale: true })));
      if (!snapshot.precedenti) throw new Error("Non riesco a leggere la settimana precedente.");
      const copie = fonti.map(d => snapshot.precedenti![d]).filter((g): g is Giornata => !!g && g.interventi.length > 0)
        .map(g => ({ ...copiaGiornata(g, spostaGiorno(g.giorno, 7), new Set()), parziale: g.parziale }));
      if (!copie.length) throw new Error("La settimana precedente non contiene giornate preparate nei giorni mostrati.");
      const anteprima = await onVerificaGiorni(copie);
      setPiano({ titolo: "Copia settimana precedente", giornate: copie, anteprima, richiesta: crypto.randomUUID() });
    } catch (e) { toast.error("Copia non preparata: nessuna modifica applicata", { description: e instanceof Error ? e.message : "Riprova tra poco." }); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const conferma = async () => {
    if (occupato.current || !piano || !puoModificare || piano.anteprima.problemi.some(p => p.bloccante)) return;
    occupato.current = true; setInAttesa(true);
    try {
      const esito = await onSalvaGiorni(piano.giornate, { versioni: piano.anteprima.versioni, richiesta: piano.richiesta }) as EsitoGiornate | undefined;
      const precedenti = piano.anteprima.precedenti;
      setDaAnnullare(esito?.versioni && precedenti ? { giornate: piano.giornate.map(g => precedenti[g.giorno]), versioni: esito.versioni, richiesta: crypto.randomUUID() } : null);
      toast.success(`${piano.giornate.length} giornate aggiornate`, { description: "Programmazione salvata come bozza. Pubblica i giorni per avvisare le persone." });
      setPiano(null);
    } catch (e) { toast.error("Modifica non confermata", { description: e instanceof Error ? e.message : "Ricarica l’anteprima prima di riprovare." }); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const annullaUltima = async () => {
    if (occupato.current || !daAnnullare || !puoModificare) return;
    occupato.current = true; setInAttesa(true);
    try {
      await onSalvaGiorni(daAnnullare.giornate, { versioni: daAnnullare.versioni, richiesta: daAnnullare.richiesta });
      setDaAnnullare(null); toast.success("Ultima modifica annullata");
    } catch (e) { toast.error("Annullamento non applicato", { description: e instanceof Error ? e.message : "Un collega potrebbe aver cambiato la programmazione: ricarica." }); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const sposta = (dato: TrascinamentoSettimana, verso: string) => {
    if (occupato.current || !puoModificare || dato.giorno === verso) return;
    const origine = settimana.find(s => s.giorno === dato.giorno);
    const sorgente = origine?.giornata;
    const destinazione = settimana.find(s => s.giorno === verso);
    if (!sorgente || !destinazione || destinazione.caricamento || destinazione.errore) return;
    try { void prepara(spostaPersonaSettimana(sorgente, destinazione.giornata ?? { giorno: verso, interventi: [], parziale: true }, dato), "Sposta la persona in un altro giorno", { [dato.giorno]: origine?.versione ?? 0, [verso]: destinazione.versione ?? 0 }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Spostamento non disponibile"); }
  };
  const righe = persone
    .filter((p) => p.ruolo !== "altro" || agende.some((a) => a?.has(p.id)))
    .sort((a, b) => nomeSquadra(a.id).localeCompare(nomeSquadra(b.id), "it") || `${a.nome} ${a.cognome}`.localeCompare(`${b.nome} ${b.cognome}`, "it"));

  return (
    <div className="space-y-2" aria-busy={inAttesa}>
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">Organizza per <select aria-label="Raggruppa settimana" value={raggruppamento} disabled={inAttesa || !!piano} onChange={e => setRaggruppamento(e.target.value as "persone" | "cantieri")} className="min-h-9 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium"><option value="persone">Persona</option><option value="cantieri">Cantiere</option></select></label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-slate-500">{settimana.some(s => s.caricamento || s.errore) ? "Programma da verificare" : `${preparati.length} ${preparati.length === 1 ? "giorno preparato" : "giorni preparati"}`}</span>
        <Button variant="ghost" size="sm" className="min-h-9 text-sm" disabled={inAttesa || !!piano} aria-pressed={fineSettimana} onClick={() => setFineSettimana(v => !v)}>{fineSettimana ? "Solo lun–ven" : "Mostra fine settimana"}</Button>
        <Button variant="outline" size="sm" className="min-h-9 gap-2 border-slate-200 text-sm" aria-expanded={gestisci} aria-controls={controlsId} onClick={() => setGestisci(v => !v)}>Gestisci settimana<ChevronDown className={cn("h-4 w-4 transition-transform", gestisci && "rotate-180")} aria-hidden="true" /></Button>
      </div>
    </div>
    <div id={controlsId} hidden={!gestisci}>{gestisci && <div className="flex flex-wrap items-center gap-2 border-y border-slate-200 bg-slate-50 px-3 py-2">
      <p className="w-full text-sm text-slate-600">Copia il programma con anteprima e conferma. I giorni vengono salvati come bozze.</p>
      <Button variant="outline" size="sm" className="min-h-10" disabled={inAttesa || !puoModificare || !nelDatabase || !onVerificaGiorni} onClick={() => void copiaPrecedente()}><Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copia settimana precedente</Button>
      <Button type="button" variant="outline" size="sm" className="min-h-10" disabled={preparati.length === 0 || inAttesa || !puoModificare || !nelDatabase || !onVerificaGiorni || settimana.some(s => s.caricamento || s.errore)} onClick={copiaSullaProssima}
        title={preparati.length === 0 ? "Nessun giorno preparato in questa settimana" : undefined}>
        <Copy className="mr-2 h-4 w-4" aria-hidden="true" />{inAttesa ? "Controllo in corso…" : "Copia questa settimana sulla prossima"}
      </Button>
    </div>}</div>
    {daAnnullare && <Button variant="ghost" size="sm" className="min-h-10" disabled={inAttesa || !puoModificare} onClick={() => void annullaUltima()}><Undo2 className="mr-2 h-4 w-4" />Annulla ultima modifica</Button>}
    {settimana.some(s => s.errore) && <p role="alert" className="text-sm text-rose-700">Non riesco a leggere tutte le giornate. Ricarica prima di copiare o spostare.</p>}
    {raggruppamento === "cantieri" ? <VistaSettimanaCantieri giornoSelezionato={giorno} settimana={settimana} persone={persone} mezzi={mezzi} onApriGiorno={onApriGiorno} onApriIntervento={apriDettaglio} /> : <div className="max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-white" aria-label="Settimana per persona">
      <div className="grid" style={{ gridTemplateColumns: `10.5rem repeat(${giorni.length}, minmax(9.5rem, 1fr))` }}>
        <div className="sticky left-0 top-0 z-30 flex min-h-14 items-center border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">Persona</div>
        {settimana.map((s) => {
          const etichetta = new Date(`${s.giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
          return (
            <button key={s.giorno} type="button" onClick={() => onApriGiorno(s.giorno)}
              aria-pressed={s.giorno === giorno} aria-current={s.giorno === oggi ? "date" : undefined}
              className={cn("sticky top-0 z-20 min-h-14 min-w-0 border-b border-l border-slate-200 px-2 py-2 text-left text-sm hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400", s.giorno === giorno ? "bg-orange-50/70 shadow-[inset_0_-2px_0_0_#f97316]" : "bg-slate-50")}>
              <span className="flex items-center justify-between gap-2 font-semibold capitalize text-slate-900">{etichetta}{s.giorno === oggi && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] text-orange-800">Oggi</span>}</span>
              <span className={cn("mt-1 block text-xs", s.errore ? "text-rose-700" : s.giornata && !s.giornata.parziale ? "text-slate-600" : "text-slate-500")}>
                {s.caricamento ? "Caricamento…" : s.errore ? "lettura non riuscita" : s.giornata ? (s.giornata.parziale ? "solo i fissi" : `${s.giornata.interventi.length} ${s.giornata.interventi.length === 1 ? "intervento" : "interventi"}`) : "da preparare"}
              </span>
            </button>
          );
        })}

        {righe.map((p, k) => (
          <div key={p.id} className="contents">
            {(k === 0 || squadraDellaPersona.get(righe[k - 1].id)?.id !== squadraDellaPersona.get(p.id)?.id) && (
              <div style={{ gridColumn: "1 / -1" }} className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: squadraDellaPersona.get(p.id)?.colore || "#CBD5E1" }} aria-hidden="true" />
                {squadraDellaPersona.get(p.id)?.nome ?? "Senza squadra"}
              </div>
            )}
            <div className="sticky left-0 z-10 flex min-h-20 min-w-0 items-start gap-2 border-b border-slate-200 bg-white px-3 py-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ backgroundColor: p.colore || "#64748B" }} aria-hidden="true">
                {`${p.nome?.[0] ?? ""}${p.cognome?.[0] ?? ""}`.toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold text-slate-900">{p.nome} {p.cognome}</span>
                {p.mansione && <span className="mt-1 block break-words text-xs text-slate-500">{p.mansione}</span>}
              </span>
            </div>
            {settimana.map((s, k) => {
              const suoi = agende[k]?.get(p.id) ?? [];
              const chiaveCella = `${p.id}:${s.giorno}`;
              const estesa = celleAperte.includes(chiaveCella);
              return (
                <div key={s.giorno} onDragOver={e => { if (trascinato.current?.personaId === p.id && !inAttesa) e.preventDefault(); }}
                  onDrop={e => { e.preventDefault(); const dato = trascinato.current; trascinato.current = null; if (dato?.personaId === p.id) sposta(dato, s.giorno); }}
                  className={cn("flex min-h-20 min-w-0 flex-col gap-1 border-b border-l border-slate-100 p-2 text-left", s.giorno === giorno && "bg-slate-50/60")}>
                  {s.caricamento ? <p role="status" className="p-2 text-sm text-slate-500">Caricamento…</p> : s.errore ? <p className="p-2 text-sm text-rose-700">Lettura non riuscita</p> : suoi.slice(0, estesa ? undefined : 3).map((i) => (
                    <button key={i.id} type="button" draggable={!inAttesa && puoModificare && nelDatabase && !!onVerificaGiorni} disabled={inAttesa}
                      aria-label={`${p.nome} ${p.cognome}: ${i.titolo}, ${s.giorno}${i.inizio ? ` alle ${i.inizio}` : ""}`}
                      onDragStart={e => { trascinato.current = { giorno: s.giorno, interventoId: i.id, personaId: p.id }; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", i.id); }}
                      onDragEnd={() => { trascinato.current = null; }} onClick={e => apriDettaglio(s.giorno, i.id, e.currentTarget)}
                      onKeyDown={e => { if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); e.stopPropagation(); sposta({ giorno: s.giorno, interventoId: i.id, personaId: p.id }, spostaGiorno(s.giorno, e.key === "ArrowRight" ? 1 : -1)); } }}
                      title="Apri il dettaglio senza uscire dalla settimana. Trascina su un altro giorno o usa Alt e freccia destra/sinistra per spostare la persona."
                      className="min-h-14 min-w-0 rounded-r-md border-l-[3px] bg-slate-50/60 px-2 py-1.5 text-left text-sm text-slate-800 transition-colors hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-60" style={{ borderLeftColor: coloreIntervento(i) }}>
                      <span className="mb-0.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-xs font-medium tabular-nums text-slate-800"><span>{i.inizio ?? "In giornata"}{i.fine ? `–${i.fine}` : ""}</span>{i.codice && <span className="min-w-0 break-words text-slate-500">· {i.codice}</span>}</span><span className="block break-words font-medium leading-snug">{i.titolo}</span>
                      {i.mezzi.length > 0 && <span className="mt-0.5 flex min-w-0 items-start gap-1 text-xs leading-snug text-slate-600"><Truck className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{i.mezzi.map(id => nomiMezzi.get(id) ?? "Mezzo non disponibile").join(", ")}</span></span>}
                    </button>
                  ))}
                  {!s.caricamento && !s.errore && suoi.length > 3 && <button type="button" aria-expanded={estesa}
                    aria-label={`${estesa ? "Mostra meno interventi" : `Mostra ${suoi.length - 3} ${suoi.length - 3 === 1 ? "altro intervento" : "altri interventi"}`} per ${p.nome} ${p.cognome}, ${s.giorno}`}
                    onClick={() => alternaCella(chiaveCella)} className="min-h-9 rounded-md px-2 text-left text-xs font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">{estesa ? "Mostra meno" : `Mostra ${suoi.length - 3} ${suoi.length - 3 === 1 ? "altro intervento" : "altri interventi"}`}</button>}
                  {/* L'assenza che conosciamo è quella del giorno aperto: per gli altri
                      giorni non abbiamo il dato, quindi lì non si promette «libero». */}
                  {!s.caricamento && !s.errore && suoi.length === 0 && s.giornata && !s.giornata.parziale && (
                    s.giorno === giorno && p.assenza
                      ? <span className="p-2 text-sm text-amber-700">{p.assenza.toLowerCase()}</span>
                      : <button type="button" onClick={() => onApriGiorno(s.giorno)} className="group inline-flex min-h-10 items-center gap-1.5 self-start rounded-md px-2 py-2 text-left text-xs text-slate-500 hover:bg-orange-50 hover:text-orange-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"><Plus className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-orange-600" aria-hidden="true" />{s.giorno === giorno ? "non programmato" : "disponibilità da verificare"}</button>
                  )}
                  {!s.caricamento && !s.errore && suoi.length === 0 && !s.giornata && <button type="button" onClick={() => onApriGiorno(s.giorno)} className="group inline-flex min-h-10 items-center gap-1.5 self-start rounded-md px-2 py-2 text-left text-xs text-slate-500 hover:bg-orange-50 hover:text-orange-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"><Plus className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-orange-600" aria-hidden="true" />Apri giornata</button>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <details className="border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
        <summary className="w-fit cursor-pointer font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">Come organizzare la settimana</summary>
        <p className="mt-2 max-w-3xl leading-relaxed">Trascina un’attività su un altro giorno della stessa persona. La copia include solo i giorni mostrati già preparati; il fine settimana si include con il pulsante dedicato. Prima di confermare controlliamo assenze, cantieri e orari.</p>
      </details>
    </div>}
    {interventoDettaglio && dettaglio && <DettaglioInterventoSettimana
      companyId={companyId} giorno={dettaglio.giorno} intervento={interventoDettaglio}
      persone={persone} mezzi={mezzi} squadraDellaPersona={squadraDellaPersona}
      onChiudi={() => setDettaglio(null)} onApriGiorno={onApriGiorno}
      onRipristinaFocus={() => { if (apritoreDettaglio.current?.isConnected) apritoreDettaglio.current.focus({ preventScroll: true }); }} />}
    <Dialog open={!!piano} onOpenChange={v => { if (!v && !inAttesa) setPiano(null); }}>
      <DialogContent className="max-w-lg"><DialogHeader><DialogTitle>{piano?.titolo}</DialogTitle>
        <DialogDescription>Controlla le giornate coinvolte. Verranno salvate insieme come bozze; nessun avviso viene inviato.</DialogDescription></DialogHeader>
        <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">{piano?.giornate.map(g => <li key={g.giorno}>{g.giorno} · {g.interventi.length} interventi{(piano.anteprima.versioni[g.giorno] ?? 0) > 0 ? " · sostituisce la versione esistente" : " · nuova giornata"}</li>)}</ul>
        {piano?.anteprima.problemi.length ? <div role="alert" className="max-h-48 overflow-y-auto rounded-md bg-amber-50 p-3 text-sm text-amber-900"><p className="font-medium">Correggi questi punti prima di proseguire</p><ul>{[...new Set(piano.anteprima.problemi.map(etichettaProblema))].map(p => <li key={p}>{p}</li>)}</ul></div> : <p className="text-sm text-emerald-700">Nessun conflitto rilevato nei dati disponibili. Le versioni vengono controllate di nuovo al salvataggio.</p>}
        <DialogFooter><Button variant="outline" disabled={inAttesa} onClick={() => setPiano(null)}>Annulla</Button><Button disabled={inAttesa || !puoModificare || !!piano?.anteprima.problemi.some(p => p.bloccante)} onClick={() => void conferma()}>{inAttesa ? "Salvataggio…" : "Conferma programmazione"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    </div>
  );
}
