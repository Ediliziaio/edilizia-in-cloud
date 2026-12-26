import { useIsMobile } from "@/hooks/use-mobile";
import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Building2, ChevronLeft, ChevronRight, Loader2, Search, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { oggiRoma } from "@/hooks/useOperai";
import { erroreIncarichi, leggiCantieri, PAGINA_CANTIERI, useAssegnazioniCantieri } from "@/hooks/useAssegnazioniCantieri";
import { FILTRI_CANTIERI, personeDaSelezione, toggleSelezione, validaIncarico, type AnteprimaIncarichi, type CantiereOperativo, type ElencoCantieri, type FiltriCantieri, type OperazioneIncarichi, type RichiestaIncarichi } from "@/lib/programmazione/assegnazioni";
import { indirizzoCorrisponde, interpretaComandoOperativo, type ComandoOperativo } from "@/lib/programmazione/comandi";
import { spostaGiorno } from "@/lib/programmazione/giornata";
import { cn } from "@/lib/utils";

const selectClass = "h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const etichetta = (c: CantiereOperativo) => c.cliente || c.descrizione || c.codice || "Cantiere";
const dataIt = (s: string | null) => s ? new Date(`${s.slice(0, 10)}T12:00:00Z`).toLocaleDateString("it-IT", { timeZone: "UTC" }) : "Non indicata";
const filtriDallaUrl = (p: URLSearchParams): FiltriCantieri => ({ ricerca: p.get("cantieri_ricerca") || "", stato: p.get("cantieri_stato") || FILTRI_CANTIERI.stato, solo: p.get("cantieri_solo") || "", persona_id: p.get("cantieri_persona") || "" });

type PropsCantieri = {
  onProgramma: (cantieri: CantiereOperativo[], persone: string[]) => void;
  apriAssegnazione?: number;
  giornoDaPreparare?: string;
  onComandoPeriodo?: (comando: Extract<ComandoOperativo, { tipo: "periodo" }>) => void;
  onFiltroAnomalia?: (tipo: string) => void;
};
export default function VistaCantieriAperti(props: PropsCantieri) {
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const permissions = usePermissions();
  const scope = JSON.stringify([companyId, auth.user?.id, auth.effectiveCompany?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, permissions]);
  const [aperturaScope, setAperturaScope] = useState({ scope, scarta: 0 });
  if (aperturaScope.scope !== scope) setAperturaScope({ scope, scarta: props.apriAssegnazione ?? 0 });
  const apriAssegnazione = aperturaScope.scope === scope ? Math.max(0, (props.apriAssegnazione ?? 0) - aperturaScope.scarta) : 0;
  return <CantieriPerAzienda key={scope} {...props} apriAssegnazione={apriAssegnazione} />;
}
function CantieriPerAzienda({ onProgramma, apriAssegnazione = 0, giornoDaPreparare = oggiRoma(), onComandoPeriodo, onFiltroAnomalia }: PropsCantieri) {
  const permessi = usePermissions();
  const telefono = useIsMobile();
  const [parametri, setParametri] = useSearchParams();
  const modificabile = permessi.canEditOrders && !permessi.solaLettura;
  const filtri = useMemo(() => filtriDallaUrl(parametri), [parametri]);
  const [ricerca, setRicerca] = useState(filtri.ricerca);
  const [ricercaUrlPrecedente, setRicercaUrlPrecedente] = useState(filtri.ricerca);
  if (ricercaUrlPrecedente !== filtri.ricerca) { setRicercaUrlPrecedente(filtri.ricerca); setRicerca(filtri.ricerca); }
  const [pagina, setPagina] = useState(0);
  const { companyId, elenco, esegui } = useAssegnazioniCantieri(filtri, pagina);
  const [selezionati, setSelezionati] = useState<Map<string, CantiereOperativo>>(new Map());
  const [raccogliendo, setRaccogliendo] = useState(false);
  const [comando, setComando] = useState("");
  const [propostaComando, setPropostaComando] = useState<Extract<ComandoOperativo, { tipo: "incarichi" }> | null>(null);
  const [pannello, setPannello] = useState(apriAssegnazione > 0);
  const [richiestaApertura, setRichiestaApertura] = useState(apriAssegnazione);
  if (apriAssegnazione !== richiestaApertura) { setRichiestaApertura(apriAssegnazione); setPannello(true); }
  const raccolta = useRef(0);
  const vista = elenco.data;
  const filtroScope = JSON.stringify(filtri);
  const datiConfermati = useRef<{ filtri: string; pagina: number } | null>(null);
  useEffect(() => {
    if (vista) { datiConfermati.current = { filtri: filtroScope, pagina }; return; }
    const precedente = datiConfermati.current;
    // Moving between pages keeps the bounded cross-page selection. A fresh
    // verification of that same scope, changed filters or any failure invalidates it.
    if (precedente && (elenco.isError || precedente.filtri !== filtroScope || precedente.pagina === pagina)) {
      raccolta.current++; setRaccogliendo(false); setSelezionati(new Map());
      setPannello(false); setPropostaComando(null);
    }
  }, [vista, elenco.isError, filtroScope, pagina]);
  const salvaFiltri = useCallback((nuovi: FiltriCantieri, replace = false) => setParametri(prima => {
    const prossimi = new URLSearchParams(prima);
    for (const [k, valore] of Object.entries({ cantieri_ricerca: nuovi.ricerca, cantieri_stato: nuovi.stato, cantieri_solo: nuovi.solo, cantieri_persona: nuovi.persona_id })) {
      if (valore) prossimi.set(k, valore); else prossimi.delete(k);
    }
    return prossimi;
  }, { replace }), [setParametri]);
  const cambiaFiltro = useCallback((patch: Partial<FiltriCantieri>) => { raccolta.current++; setRaccogliendo(false); salvaFiltri({ ...filtri, ...patch }, "ricerca" in patch); setPagina(0); setSelezionati(new Map()); }, [filtri, salvaFiltri]);
  useEffect(() => {
    const timer = setTimeout(() => { if (ricerca !== filtri.ricerca) cambiaFiltro({ ricerca }); }, 250);
    return () => clearTimeout(timer);
  }, [ricerca, filtri.ricerca, cambiaFiltro]);
  useEffect(() => () => { raccolta.current++; }, []);
  const apri = () => { setPropostaComando(null); setPannello(true); };
  const scegli = (c: CantiereOperativo) => { raccolta.current++; setRaccogliendo(false); setSelezionati(prima => {
    const out = new Map(prima); if (out.has(c.id)) out.delete(c.id); else out.set(c.id, c); return out;
  }); };
  const visibiliScelti = !!vista?.cantieri.length && vista.cantieri.every(c => selezionati.has(c.id));
  const scegliVisibili = () => { raccolta.current++; setRaccogliendo(false); setSelezionati(prima => {
    const out = new Map(prima);
    for (const c of vista?.cantieri ?? []) { if (visibiliScelti) out.delete(c.id); else out.set(c.id, c); }
    return out;
  }); };
  const tuttiFiltrati = async () => {
    if (!companyId || !vista || raccogliendo) return;
    if (vista.totale > 200) { toast.info("Restringi i filtri: puoi selezionare al massimo 200 cantieri per operazione."); return; }
    const turno = ++raccolta.current; setRaccogliendo(true);
    try {
      const out = new Map<string, CantiereOperativo>();
      // Fetch fresh pages: selection never means only the first 50 results.
      for (let offset = 0; offset < vista.totale; offset += PAGINA_CANTIERI) {
        const paginaLetta = await leggiCantieri(companyId, filtri, offset);
        if (paginaLetta.totale !== vista.totale) throw new Error("L’elenco è cambiato. Aggiorna i risultati e ripeti la selezione.");
        for (const c of paginaLetta.cantieri) out.set(c.id, c);
      }
      if (out.size !== vista.totale) throw new Error("Non sono riuscito a leggere tutti i cantieri. Riprova.");
      if (turno === raccolta.current) setSelezionati(out);
    } catch (e) { if (turno === raccolta.current) toast.error(erroreIncarichi(e)); }
    finally { if (turno === raccolta.current) setRaccogliendo(false); }
  };
  const listaSelezionati = useMemo(() => [...selezionati.values()], [selezionati]);
  const preparaComando = async () => {
    if (!companyId || !vista || raccogliendo) return;
    const esito = interpretaComandoOperativo(comando, { persone: vista.persone, squadre: vista.squadre, ruoli: vista.ruoli, oggi: oggiRoma() });
    if (esito.ok === false) { toast.info(esito.messaggio); return; }
    const proposta = esito.comando;
    if (proposta.tipo === "filtra") {
      if (["materiali_mancanti", "rapportino_mancante"].includes(proposta.filtro)) {
        if (onFiltroAnomalia) onFiltroAnomalia(proposta.filtro); else toast.info("Apri il riepilogo per vedere questa anomalia.");
      } else cambiaFiltro({ stato: "aperte", solo: proposta.filtro });
      return;
    }
    if (proposta.tipo === "periodo") { if (onComandoPeriodo) onComandoPeriodo(proposta); else toast.info("Apri la vista Periodo per preparare lo spostamento."); return; }
    if (proposta.destinazione.tipo === "selezionati" && selezionati.size === 0) { toast.info("Seleziona prima i cantieri nella tabella."); return; }
    const turno = ++raccolta.current; setRaccogliendo(true);
    try {
      if (proposta.destinazione.tipo !== "selezionati") {
        const prima = await leggiCantieri(companyId, FILTRI_CANTIERI, 0);
        if (prima.totale > 200) throw new Error("Ci sono più di 200 cantieri aperti. Seleziona un gruppo dalla tabella.");
        const out = new Map(prima.cantieri.map(c => [c.id, c]));
        for (let offset = PAGINA_CANTIERI; offset < prima.totale; offset += PAGINA_CANTIERI) {
          const altra = await leggiCantieri(companyId, FILTRI_CANTIERI, offset);
          if (altra.totale !== prima.totale) throw new Error("L’elenco dei cantieri è cambiato: ripeti il comando.");
          for (const c of altra.cantieri) out.set(c.id, c);
        }
        if (out.size !== prima.totale) throw new Error("Elenco incompleto. Ripeti il comando.");
        if (turno !== raccolta.current) return;
        const target = proposta.destinazione;
        const scelti = target.tipo === "indirizzo" ? new Map([...out].filter(([, c]) => indirizzoCorrisponde(c.indirizzo, target.testo))) : out;
        if (!scelti.size) throw new Error("Nessun cantiere aperto corrisponde all’indirizzo richiesto. Seleziona i cantieri manualmente.");
        // A command prepares a proposal from fresh authorized rows. It does not
        // change the table's search scope and trigger a competing filter refresh.
        setSelezionati(scelti);
      }
      if (turno === raccolta.current) { setPropostaComando(proposta); setPannello(true); }
    } catch (e) { if (turno === raccolta.current) toast.error(erroreIncarichi(e)); }
    finally { if (turno === raccolta.current) setRaccogliendo(false); }
  };

  return <section aria-label="Tutti i cantieri" className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 pl-1"><h2 className="text-sm font-semibold">Incarichi continuativi</h2><p className="text-xs text-muted-foreground">Chi segue ogni cantiere nel tempo. Per organizzare il lavoro di un giorno, apri «Giorno».</p></div>
      <Button size="sm" className="h-8 shrink-0 gap-1.5 px-3 text-xs font-semibold" aria-label="Assegna personale" disabled={!modificabile || !vista} onClick={apri}><Users className="h-3.5 w-3.5 max-sm:hidden" aria-hidden="true" /><span>Assegna<span className="max-sm:hidden"> personale</span></span></Button>
    </div>
    {elenco.isError ? <div role="alert" className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950 dark:bg-orange-500/15 dark:text-orange-100"><p>{erroreIncarichi(elenco.error)}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void elenco.refetch()}>Riprova</Button></div> : null}
    {vista && <div role="group" aria-label="Situazione dei cantieri aperti" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap">
      {([
        ["aperti", "Cantieri aperti", ""], ["senza_personale", "Senza personale", "senza_personale"],
        ["senza_responsabile", "Senza responsabile", "senza_responsabile"], ["senza_programmazione", "Senza attività future", "senza_programmazione"],
      ] as const).map(([id, titolo, filtro]) => <button key={id} type="button" onClick={() => cambiaFiltro({ stato: "aperte", solo: filtro })} aria-pressed={filtri.stato === "aperte" && filtri.solo === filtro}
        className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border bg-white px-2.5 text-left text-xs font-medium text-slate-600 hover:border-orange-300", filtri.solo === filtro && filtri.stato === "aperte" && "border-orange-300 bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200")}>
        <span>{titolo}</span><strong className="tabular-nums">{vista.indicatori[id]}</strong>
      </button>)}
    </div>}
    <div className="rounded-xl border bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        <label className="relative min-w-0 flex-1 max-sm:basis-full sm:min-w-[13rem]"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" /><Input className="h-9 pl-8" aria-label="Cerca cantieri" placeholder="Cliente, codice, indirizzo…" value={ricerca} onChange={e => setRicerca(e.target.value)} /></label>
        <select className={selectClass} aria-label="Stato cantieri" value={filtri.stato} onChange={e => cambiaFiltro({ stato: e.target.value })}>
          <option value="aperte">Cantieri aperti</option><option value="in_corso">In corso</option><option value="da_iniziare">Da iniziare</option><option value="sospese">Sospesi</option><option value="tutte">Anche conclusi e annullati</option>
        </select>
        <details className="text-xs open:w-full">
          <summary className="cursor-pointer rounded-lg px-2 py-2 font-medium text-slate-600 hover:bg-muted">Altri filtri{(filtri.solo || filtri.persona_id) ? " · attivi" : ""}</summary>
          <div className="mt-2 flex flex-wrap gap-2">
        <select className={selectClass} aria-label="Criticità cantieri" value={filtri.solo} onChange={e => cambiaFiltro({ solo: e.target.value })}>
          <option value="">Tutte le situazioni</option><option value="senza_personale">Senza personale</option><option value="senza_responsabile">Senza responsabile</option><option value="senza_programmazione">Senza attività future</option><option value="in_ritardo">In ritardo</option>
        </select>
        <select className={cn(selectClass, "max-w-60")} aria-label="Cantieri della persona" value={filtri.persona_id} onChange={e => cambiaFiltro({ persona_id: e.target.value })}>
          <option value="">Tutte le persone</option>{vista?.persone.map(p => <option key={p.id} value={p.id}>{p.nome} {p.cognome}</option>)}
        </select>
          </div>
        </details>
      </div>
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1 text-xs">
        <label className="inline-flex items-center gap-2"><Checkbox checked={visibiliScelti} onCheckedChange={scegliVisibili} disabled={!vista?.cantieri.length} />Seleziona pagina</label>
        <span className="text-muted-foreground">{vista?.totale ?? "…"} cantieri</span>
        {vista && selezionati.size > 0 && <><strong>{selezionati.size} selezionati</strong><Button size="sm" variant="outline" onClick={apri} disabled={!modificabile}>Gestisci incarichi</Button><button type="button" className="underline" onClick={() => { raccolta.current++; setRaccogliendo(false); setSelezionati(new Map()); }}>Deseleziona</button></>}
        {vista && vista.totale > PAGINA_CANTIERI && <button type="button" className="ml-auto inline-flex items-center gap-1 underline disabled:opacity-50" disabled={raccogliendo || vista.totale > 200} onClick={() => void tuttiFiltrati()}>{raccogliendo && <Loader2 className="h-3 w-3 animate-spin" />}Seleziona tutti i {vista.totale} risultati</button>}
      </div>
      {elenco.isLoading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento cantieri…</p> : vista?.cantieri.length === 0 ? <div className="p-10 text-center"><Building2 className="mx-auto mb-2 h-7 w-7 text-slate-300" /><p className="text-sm font-medium">Nessun cantiere con questi filtri</p><Button variant="ghost" size="sm" onClick={() => { setRicerca(""); cambiaFiltro(FILTRI_CANTIERI); }}>Azzera filtri</Button></div> : telefono ? <ElencoTelefono etichetta="Cantieri aperti">
        {vista?.cantieri.map(c => <RigaElenco key={c.id} scelta={selezionati.has(c.id)} href={`/azienda/commesse/${c.id}`}
          segno={<Checkbox aria-label={`Seleziona ${c.codice || etichetta(c)}`} checked={selezionati.has(c.id)} onCheckedChange={() => scegli(c)} />}
          titolo={etichetta(c)}
          nota={note(c.codice, c.indirizzo || "Indirizzo non indicato", c.responsabile && `Responsabile: ${c.responsabile}`)}
          altraNota={c.incarichi.length ? c.incarichi.map(a => `${a.nome} · ${vista.ruoli.find(r => r.id === a.ruolo)?.nome || a.ruolo}`).join(", ") : <StatoRiga tono="arancio">Da assegnare</StatoRiga>}
          valore={c.avanzamento !== null ? `${c.avanzamento}%` : null}
          stato={c.prossima_attivita ? dataIt(c.prossima_attivita) : c.stato?.replaceAll("_", " ") || "Stato non indicato"} />)}
      </ElencoTelefono> : <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-sm">
        <thead className="bg-slate-50 text-left text-xs text-muted-foreground"><tr><th className="w-10 p-3"><span className="sr-only">Selezione</span></th><th className="p-3">Cantiere</th><th className="p-3">Stato e avanzamento</th><th className="p-3">Incarichi continuativi</th><th className="p-3">Prossimo intervento</th></tr></thead>
        <tbody>{vista?.cantieri.map(c => <tr key={c.id} className={cn("border-t align-top hover:bg-slate-50/60", selezionati.has(c.id) && "bg-orange-50/40")}>
          <td className="p-3"><Checkbox aria-label={`Seleziona ${c.codice || etichetta(c)}`} checked={selezionati.has(c.id)} onCheckedChange={() => scegli(c)} /></td>
          <td className="max-w-[22rem] p-3"><Link className="font-medium text-slate-900 hover:underline" to={`/azienda/commesse/${c.id}`}>{etichetta(c)}</Link><p className="mt-0.5 text-xs text-muted-foreground">{c.codice ? `${c.codice} · ` : ""}{c.indirizzo || "Indirizzo non indicato"}</p>{c.responsabile && <p className="mt-1 text-xs text-muted-foreground">Responsabile: {c.responsabile}</p>}</td>
          <td className="p-3"><span className="rounded-md bg-slate-100 px-2 py-1 text-xs">{c.stato?.replaceAll("_", " ") || "Stato non indicato"}</span><p className="mt-2 text-xs text-muted-foreground">{c.avanzamento !== null ? `${c.avanzamento}% · ` : ""}Fine: {dataIt(c.fine_prevista)}</p></td>
          {/* Chi segue il cantiere sta su una riga, come le altre colonne: le date si scrivono solo quando ci sono. */}
          <td className="p-3">{c.incarichi.length ? <ul className="flex items-center gap-x-4 whitespace-nowrap">{c.incarichi.slice(0, 3).map(a => {
            const futuro = !!a.dal && a.dal > oggiRoma();
            const quando = [a.dal && `dal ${dataIt(a.dal)}`, a.al && `fino al ${dataIt(a.al)}`].filter(Boolean).join(" ");
            return <li key={a.id} className="text-xs"><span className="font-medium">{a.nome}</span><span className="text-muted-foreground"> · {vista.ruoli.find(r => r.id === a.ruolo)?.nome || a.ruolo}</span>{quando && <span className={futuro ? "text-orange-700" : "text-muted-foreground"}> · {quando}</span>}</li>;
          })}{c.incarichi.length > 3 && <li className="text-xs text-muted-foreground" title={c.incarichi.slice(3).map(a => a.nome).join(", ")}>+{c.incarichi.length - 3}</li>}</ul> : <span className="inline-flex items-center gap-1 text-xs text-orange-700"><AlertTriangle className="h-3 w-3" />Da assegnare</span>}</td>
          <td className="p-3 text-xs">{c.prossima_attivita ? dataIt(c.prossima_attivita) : <span className="text-muted-foreground">Nessuna attività futura</span>}<p className="mt-2 text-[11px] text-muted-foreground">Ultimo rapportino: {c.ultimo_rapportino ? dataIt(c.ultimo_rapportino) : "non disponibile"}</p></td>
        </tr>)}</tbody>
      </table></div>}
      {vista && vista.totale > PAGINA_CANTIERI && <div className="flex items-center justify-end gap-3 border-t px-3 py-2 text-xs"><span>Pagina {pagina + 1} di {Math.ceil(vista.totale / PAGINA_CANTIERI)}</span><Button variant="outline" size="icon" className="h-8 w-8" aria-label="Pagina precedente" disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}><ChevronLeft className="h-4 w-4" /></Button><Button variant="outline" size="icon" className="h-8 w-8" aria-label="Pagina successiva" disabled={(pagina + 1) * PAGINA_CANTIERI >= vista.totale} onClick={() => setPagina(p => p + 1)}><ChevronRight className="h-4 w-4" /></Button></div>}
    </div>
    <details className="rounded-lg border bg-white px-3 py-2 text-sm"><summary className="cursor-pointer text-muted-foreground">Comando rapido</summary><div className="mt-2 flex gap-2 max-sm:flex-col"><Input aria-label="Comando rapido cantieri" placeholder="Assegna Mario ai cantieri selezionati come responsabile" value={comando} onChange={e => setComando(e.target.value)} /><Button size="sm" variant="outline" disabled={!vista || raccogliendo || !comando.trim()} onClick={() => { if (!modificabile && !/^mostra/i.test(comando.trim())) { toast.info("Puoi consultare i cantieri, ma non modificare la programmazione."); return; } void preparaComando(); }}>Prepara anteprima</Button></div><details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">Esempi di comandi</summary><ul className="mt-2 list-disc space-y-1 pl-4"><li>Mostrami tutti i cantieri senza personale</li><li>Assegna Luca ai cantieri di Milano</li><li>Assegna la squadra A ai cantieri selezionati fino a venerdì</li><li>Sposta tutte le attività di domani di Marco a lunedì</li><li>Sostituisci Giovanni con Matteo nei cantieri selezionati</li></ul></details><p className="mt-2 text-xs text-muted-foreground">Nessun credito AI. Le modifiche richiedono sempre anteprima e conferma; se il nome è ambiguo viene richiesta una scelta.</p></details>
    {pannello && vista && modificabile && <PannelloIncarichi key={companyId} propostaComando={propostaComando} elenco={vista} cantieri={listaSelezionati} companyId={companyId} onChiudi={() => setPannello(false)}
      onSeleziona={c => setSelezionati(new Map(c.map(x => [x.id, x])))}
      giornoDaPreparare={giornoDaPreparare} esegui={esegui.mutateAsync} occupato={esegui.isPending}
      onFatto={() => { setPannello(false); setSelezionati(new Map()); }}
      onProgramma={(cantieri, persone) => { setPannello(false); onProgramma(cantieri, persone); }} />}
  </section>;
}

function PannelloIncarichi({ elenco, cantieri, onChiudi, onFatto, onSeleziona, esegui, occupato, onProgramma, propostaComando, giornoDaPreparare }: {
  propostaComando: Extract<ComandoOperativo, { tipo: "incarichi" }> | null;
  giornoDaPreparare: string;
  elenco: ElencoCantieri; cantieri: CantiereOperativo[]; companyId: string | null;
  onChiudi: () => void; onFatto: () => void; onSeleziona: (cantieri: CantiereOperativo[]) => void;
  esegui: (args: { richiesta: RichiestaIncarichi; versione?: string }) => Promise<AnteprimaIncarichi>;
  occupato: boolean; onProgramma: (cantieri: CantiereOperativo[], persone: string[]) => void;
}) {
  const [persone, setPersone] = useState<string[]>(propostaComando?.persone ?? []), [squadre, setSquadre] = useState<string[]>(propostaComando?.squadre ?? []);
  const [operazione, setOperazione] = useState<OperazioneIncarichi>(propostaComando?.operazione ?? "assegna");
  const [ruolo, setRuolo] = useState(propostaComando ? propostaComando.ruolo ?? "" : elenco.ruoli[0]?.id || ""), [precedente, setPrecedente] = useState("");
  const [sostituto, setSostituto] = useState(propostaComando?.sostituto ?? "");
  const [notifica, setNotifica] = useState(false);
  const [modalita, setModalita] = useState<"incarico" | "giornata">("incarico");
  const [durata, setDurata] = useState(propostaComando?.al ? "data" : "chiusura"), [dal, setDal] = useState(oggiRoma()), [al, setAl] = useState(propostaComando?.al ?? "");
  const [cerca, setCerca] = useState("");
  const [anteprimaSalvata, setAnteprima] = useState<{ firma: string; dati: AnteprimaIncarichi } | null>(null), [erroreSalvato, salvaErrore] = useState({ firma: "", testo: "" });
  const lock = useRef(false);
  const richiesta: RichiestaIncarichi = { operazione, cantieri: cantieri.map(c => c.id), persone, squadre, ruolo, dal, al: durata === "data" ? al || null : null, fino_chiusura: durata === "chiusura", ruolo_precedente: precedente || null, persona_sostitutiva: sostituto || null, notifica };
  // An old preview can never confirm newly edited inputs.
  const firma = JSON.stringify([richiesta, modalita]);
  const anteprima = anteprimaSalvata?.firma === firma ? anteprimaSalvata.dati : null;
  const errore = erroreSalvato.firma === firma ? erroreSalvato.testo : "";
  const setErrore = (testo: string) => salvaErrore({ firma, testo });
  const personeScelte = personeDaSelezione(persone, squadre, elenco.squadre);
  const cercaN = cerca.trim().toLocaleLowerCase("it");
  const vediAnteprima = async () => {
    if (lock.current) return;
    const invalid = validaIncarico(richiesta) || (durata === "data" && !al ? "Indica la data di fine." : null);
    if (invalid) { setErrore(invalid); return; }
    lock.current = true; setErrore("");
    try { setAnteprima({ firma, dati: await esegui({ richiesta }) }); } catch (e) { setErrore(erroreIncarichi(e)); } finally { lock.current = false; }
  };
  const conferma = async () => {
    if (lock.current || !anteprima) return;
    lock.current = true; setErrore("");
    try { const risultato = await esegui({ richiesta, versione: anteprima.versione }); toast.success(`${risultato.modifiche} incarichi aggiornati`, { description: risultato.avvisati ? `${risultato.avvisati} persone avvisate nel gestionale.` : undefined }); onFatto(); }
    catch (e) { setErrore(erroreIncarichi(e)); setAnteprima(null); } finally { lock.current = false; }
  };
  return <Dialog open onOpenChange={v => { if (!v && !occupato) onChiudi(); }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
    <DialogHeader><DialogTitle>Assegna personale</DialogTitle><DialogDescription>Seleziona i cantieri e le persone. Prima di salvare vedrai le modifiche previste.</DialogDescription></DialogHeader>
    {propostaComando?.destinazione.tipo === "indirizzo" && <p className="rounded-lg bg-slate-50 p-3 text-sm">Cantieri con indirizzo: <strong>{propostaComando.destinazione.testo}</strong></p>}
    <div className="flex gap-2 rounded-lg bg-slate-100 p-1" role="group" aria-label="Tipo di assegnazione">{([["incarico", "Incarico continuativo"], ["giornata", "Programma una giornata"]] as const).map(([id, testo]) => <button key={id} type="button" disabled={occupato} aria-pressed={modalita === id} onClick={() => setModalita(id)} className={cn("flex-1 rounded-md p-2 text-sm", modalita === id && "bg-white font-medium shadow-sm")}>{testo}</button>)}</div>
    <p className="text-xs text-muted-foreground">{modalita === "incarico" ? "Collega il personale al cantiere e abilita l’accesso operativo previsto dal ruolo. Non occupa ore nel calendario e non concede permessi amministrativi." : `Prepara gli interventi per il ${dataIt(giornoDaPreparare)}. Controlla gli orari nella giornata e pubblicala quando è pronta.`}</p>
    <fieldset disabled={occupato} className="space-y-4">
      <div><p className="mb-2 text-sm font-medium">{cantieri.length} cantieri selezionati</p><div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">{cantieri.map(c => <span key={c.id} className="inline-flex items-center gap-1 rounded bg-orange-50 px-2 py-1 text-xs text-orange-900">{c.codice || etichetta(c)}<button type="button" aria-label={`Rimuovi ${c.codice || etichetta(c)} dalla selezione`} onClick={() => onSeleziona(cantieri.filter(x => x.id !== c.id))}><X className="h-3 w-3" /></button></span>)}</div><details open={cantieri.length === 0} className="mt-2 text-sm"><summary className="cursor-pointer text-muted-foreground">Scegli cantieri da questa pagina</summary><div className="mt-2 max-h-36 overflow-y-auto rounded border p-2">{elenco.cantieri.map(c => <label key={c.id} className="flex items-center gap-2 p-1 text-sm"><Checkbox aria-label={`Includi ${c.codice || etichetta(c)}`} checked={cantieri.some(x => x.id === c.id)} onCheckedChange={() => onSeleziona(cantieri.some(x => x.id === c.id) ? cantieri.filter(x => x.id !== c.id) : [...cantieri, c])} />{c.codice} · {etichetta(c)}</label>)}<p className="mt-2 text-xs text-muted-foreground">Per selezionare tutte le pagine usa la tabella dei cantieri.</p></div></details></div>
      <div><Input className="h-9" aria-label="Cerca personale da assegnare" placeholder="Cerca persone o squadre…" value={cerca} onChange={e => setCerca(e.target.value)} /><div className="mt-2 grid max-h-44 gap-3 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
        <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Persone</h3>{elenco.persone.filter(p => p.attivo && `${p.nome} ${p.cognome}`.toLocaleLowerCase("it").includes(cercaN)).map(p => <label key={p.id} className="flex items-start gap-2 py-1 text-sm"><Checkbox aria-label={`${p.nome} ${p.cognome}`} checked={persone.includes(p.id)} onCheckedChange={() => setPersone(x => toggleSelezione(x, p.id))} /><span>{p.nome} {p.cognome}{!p.user_id && <span className="ml-1 text-xs text-muted-foreground">senza account</span>}</span></label>)}</div>
        <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Squadre</h3>{elenco.squadre.filter(s => s.nome.toLocaleLowerCase("it").includes(cercaN)).map(s => <label key={s.id} className="flex items-start gap-2 py-1 text-sm"><Checkbox aria-label={s.nome} checked={squadre.includes(s.id)} onCheckedChange={() => setSquadre(x => toggleSelezione(x, s.id))} /><span>{s.nome}<span className="ml-1 text-xs text-muted-foreground">{s.componenti.length} persone</span></span></label>)}</div>
      </div><p className="mt-1 text-xs text-muted-foreground">{personeScelte.length} persone coinvolte, senza contare due volte i componenti delle squadre.</p></div>
      {modalita === "incarico" && squadre.length > 0 && ["responsabile", "caposquadra"].includes(ruolo) && <p className="rounded-lg bg-slate-50 p-2 text-xs text-muted-foreground">Il coordinamento spetta al responsabile della squadra; gli altri componenti ricevono l’accesso operativo senza diventare responsabili.</p>}
      {modalita === "incarico" && <><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Operazione<select aria-label="Operazione sugli incarichi" className={selectClass} value={operazione} onChange={e => setOperazione(e.target.value as OperazioneIncarichi)}><option value="assegna">Assegna</option><option value="rimuovi">Rimuovi incarico</option><option value="modifica_ruolo">Cambia ruolo</option><option value="sostituisci">Sostituisci persona</option></select></label><label className="grid gap-1 text-sm">{operazione === "modifica_ruolo" ? "Nuovo ruolo" : "Ruolo nel cantiere"}<select aria-label="Ruolo nel cantiere" className={selectClass} value={ruolo} onChange={e => setRuolo(e.target.value)}><option value="">Scegli un ruolo</option>{elenco.ruoli.filter(r => (operazione === "rimuovi" || operazione === "sostituisci") || r.attivo !== false).map(r => <option key={r.id} value={r.id}>{r.nome}{r.attivo === false ? " (disattivato)" : ""}</option>)}</select></label></div>
      {operazione === "modifica_ruolo" && <label className="grid gap-1 text-sm">Ruolo da cambiare<select aria-label="Ruolo precedente" className={selectClass} value={precedente} onChange={e => setPrecedente(e.target.value)}><option value="">Scegli il ruolo precedente</option>{elenco.ruoli.map(r => <option key={r.id} value={r.id}>{r.nome}</option>)}</select></label>}
      {operazione === "sostituisci" && <label className="grid gap-1 text-sm">Persona che subentra<select aria-label="Persona sostitutiva" className={selectClass} value={sostituto} onChange={e => setSostituto(e.target.value)}><option value="">Scegli una persona</option>{elenco.persone.filter(p => p.attivo && !persone.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.nome} {p.cognome}</option>)}</select></label>}
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Inizio<Input aria-label="Inizio incarico" type="date" className="h-9" value={dal} onChange={e => setDal(e.target.value)} /></label><label className="grid gap-1 text-sm">Durata<select aria-label="Durata incarico" className={selectClass} value={durata} onChange={e => { const durataScelta = e.target.value; setDurata(durataScelta); if (durataScelta === "oggi" || durataScelta === "domani") { const giorno = spostaGiorno(oggiRoma(), durataScelta === "oggi" ? 0 : 1); setDal(giorno); setAl(giorno); setDurata("data"); } if (durataScelta === "settimana" || durataScelta === "prossima") { const oggi = oggiRoma(); const dow = new Date(`${oggi}T12:00:00Z`).getUTCDay(); const lunedi = spostaGiorno(oggi, (dow === 0 ? -6 : 1 - dow) + (durataScelta === "prossima" ? 7 : 0)); setDal(durataScelta === "settimana" ? oggi : lunedi); setAl(spostaGiorno(lunedi, 6)); setDurata("data"); } }}><option value="chiusura">Fino alla conclusione del cantiere</option><option value="senza">Senza scadenza</option><option value="data">Fino a una data</option><option value="oggi">Solo oggi</option><option value="domani">Solo domani</option><option value="settimana">Questa settimana</option><option value="prossima">Prossima settimana</option></select></label></div>
      {durata === "data" && <label className="grid gap-1 text-sm">Fine incarico<Input aria-label="Fine incarico" type="date" className="h-9" value={al} min={dal} onChange={e => setAl(e.target.value)} /></label>}
      <label className="flex items-start gap-2 text-sm"><Checkbox checked={notifica} onCheckedChange={v => setNotifica(v === true)} /><span>Avvisa nel gestionale<span className="block text-xs text-muted-foreground">Un riepilogo per persona con account, anche per più cantieri. Nessun messaggio WhatsApp o email.</span></span></label>
      {operazione !== "assegna" && <p className="text-xs text-muted-foreground">Cambia soltanto gli incarichi creati da questa pagina. Le assegnazioni di squadre e lavorazioni preesistenti si gestiscono dalla commessa.</p>}</>}
    </fieldset>
    {errore && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{errore}</p>}
    {anteprima && <div aria-label="Anteprima modifiche" className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm"><p className="font-semibold">{anteprima.cantieri} cantieri · {anteprima.modifiche} modifiche previste</p><p className="mt-1 text-xs">{anteprima.gia_presenti} incarichi già presenti. L’operazione viene eseguita interamente oppure non viene applicata.</p>{anteprima.senza_account > 0 && <p className="mt-1 text-xs">{anteprima.senza_account} persone senza account: l’incarico sarà registrato, senza creare un accesso al gestionale.</p>}</div>}
    <DialogFooter><Button variant="outline" disabled={occupato} onClick={onChiudi}>Annulla</Button>{modalita === "giornata" ? <Button disabled={occupato || !cantieri.length || !personeScelte.length || cantieri.some(c => !c.aperta)} onClick={() => onProgramma(cantieri, personeScelte)}>Prepara nella giornata del {dataIt(giornoDaPreparare)}<ArrowRight className="ml-2 h-4 w-4" /></Button> : <Button disabled={occupato} onClick={() => void (anteprima ? conferma() : vediAnteprima())}>{occupato && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{anteprima ? "Conferma modifiche" : "Vedi anteprima"}</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}
