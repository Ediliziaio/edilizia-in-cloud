import {inizioMese} from "./dateCalendario";
import { CalendarioOperativo, type Trasferimento } from "./CalendarioOperativo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useGiornatePreparate } from "@/hooks/useProgrammazioneGiornata";
import { oggiRoma } from "@/hooks/useOperai";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { lunediDi, spostaGiorno, type Giornata, type PersonaGiorno, type SquadraGiorno } from "@/lib/programmazione/giornata";
import { etichettaProblema, fermaIlSalvataggio, type AnteprimaGiornate, type EsitoGiornate, type OpzioniSalvaGiornate, type ProblemaGiornate } from "@/lib/programmazione/salvataggi";
import { togliImpedimenti, type FuoriDallaCopia } from "@/lib/programmazione/copie";
import { ElencoFuori } from "./ChiRestaFuori";
import { dateRipetizione, giorniIntervallo, giorniOperazionePeriodo, paginaGiorniPeriodo, preparaOperazionePeriodo, righeGiornatePeriodo, GIORNI_PER_PAGINA, RIGHE_PER_PAGINA, type ComandoPeriodo, type OperazionePeriodo, type RigaPeriodo } from "@/lib/programmazione/periodo";

export interface ProgrammazionePeriodoProps {
  modo?:"settimana"|"mese";
  /** L'elenco si apre sulla settimana o sul mese della data; senza, sulle due settimane che seguono. */
  passo?:"settimana"|"mese";
  /** Dove la pagina vuole i numeri del periodo (la riga sotto la barra). */
  postoNumeri?:HTMLElement|null;
  cambiaData?:(d:string)=>void;
  companyId: string | null; giorno: string; nelDatabase: boolean; persone: PersonaGiorno[];
  squadraDellaPersona: Map<string, SquadraGiorno>;
  onApriGiorno: (giorno: string) => void;
  onVerificaGiorni?: (giornate: Giornata[]) => Promise<AnteprimaGiornate>;
  onSalvaGiorni: (giornate: Giornata[], opzioni?: OpzioniSalvaGiornate) => Promise<unknown>;
  comando?: ComandoPeriodo; onComandoConsumato?: () => void;
  /** Feste e chiusure dell'azienda: una ripetizione su più date le salta. */
  chiusure?: ReadonlySet<string>;
}
function trasferisci(origine:RigaPeriodo,op:Trasferimento,prima:Record<string,Giornata>,oggi:string){
 const src=prima[origine.giorno]?.interventi.find(i=>i.id===origine.intervento.id);
 const dst=prima[op.arrivo.giorno]?.interventi.find(i=>i.id===op.arrivo.intervento.id);
 if(!src||!dst||src===dst||!src.persone.includes(op.persona))throw Error("La selezione è cambiata. Seleziona di nuovo la persona.");
 if(origine.giorno<oggi||op.arrivo.giorno<oggi)throw Error("Sposta le persone solo sulle giornate di oggi o future.");
 if(dst.persone.includes(op.persona))throw Error("La persona è già presente nella scheda di destinazione.");
 const giornate=[...new Set([origine.giorno,op.arrivo.giorno])].map(d=>({...prima[d],interventi:prima[d].interventi.map(i=>
   i===src?{...i,persone:i.persone.filter(id=>id!==op.persona),capoId:i.capoId===op.persona?null:i.capoId}:i===dst?{...i,persone:[...i.persone,op.persona]}:i)}));
 return {giornate,attivita:1,copie:0};
}
type Piano = { giornate: Giornata[]; anteprima: AnteprimaGiornate; richiesta: string; titolo: string; attivita: number; copie: number;
  /** Chi resta fuori, i giorni che restano com'erano, ciò che ferma tutto e le date saltate perché l'azienda è chiusa. */
  fuori: FuoriDallaCopia[]; restano: ProblemaGiornate[]; blocchi: ProblemaGiornate[]; chiuse: string[] };

/** Chi quel giorno è assente resta fuori e il resto si può confermare: una sola assenza non ferma più tutto il periodo. */
function senzaImpedimenti(azione: OperazionePeriodo["azione"] | "trasferisci", giornate: Giornata[], prima: Record<string, Giornata>, problemi: ProblemaGiornate[]): Pick<Piano, "giornate" | "fuori" | "restano" | "blocchi"> {
  // Una persona sola da un cantiere all'altro: se quel giorno non può, non c'è altro da spostare.
  if (azione === "trasferisci") return { giornate, fuori: [], restano: [], blocchi: problemi.filter(fermaIlSalvataggio) };
  const resto = togliImpedimenti(giornate, prima, problemi, azione === "sposta" ? { soloAssenti: true } : azione === "sostituisci" ? { lasciaComEra: true } : { senzaNessuno: "salta" });
  // Uno spostamento si fa tutto o niente: un lavoro tolto da una data e non arrivato nell'altra andrebbe perso.
  if (azione === "sposta" && resto.restano.length) return { giornate, fuori: [], restano: [], blocchi: resto.restano };
  return { ...resto, blocchi: [] };
}
const NOMI_GIORNI = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];
const nomeOperazione = (op: OperazionePeriodo) => op.azione === "sposta" ? "Sposta attività selezionate" : op.azione === "sostituisci" ? "Sostituisci persona nelle attività selezionate" : "Ripeti attività selezionate";
const messaggio = (e: unknown) => e instanceof Error ? e.message : (e as { message?: string } | null)?.message || "Operazione non disponibile. Riprova.";

/** Legge al massimo sette giornate per pagina e disegna cinquanta attività.
 * Le modifiche leggono solo i giorni coinvolti, entro il limite server62. */
export default function ProgrammazionePeriodo({ modo, passo=modo, postoNumeri, cambiaData, squadraDellaPersona, companyId, giorno, nelDatabase, persone, onApriGiorno, onVerificaGiorni, onSalvaGiorni, comando, onComandoConsumato, chiusure }: ProgrammazionePeriodoProps) {
  const permessi = usePermissions();
  const puoModificare = permessi.canEditOrders && !permessi.solaLettura && !permessi.isLoading && !permessi.loadError;
  const oggi = oggiRoma();
  /** «lun 28 dic»: il giorno si legge, non si decifra. */
  const dataBreve = (g: string) => new Date(`${g}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const iniziale = passo==="mese"?{dal:inizioMese(giorno),al:spostaGiorno(inizioMese(giorno,1),-1)}:passo==="settimana"?{dal:lunediDi(giorno),al:spostaGiorno(lunediDi(giorno),6)}:{ dal: giorno, al: spostaGiorno(giorno, 13) };
  const [campi, setCampi] = useState(iniziale);
  const [intervallo, setIntervallo] = useState(iniziale);
  const [pagina, setPagina] = useState(0);
  const [paginaRighe, setPaginaRighe] = useState(0);
  const [ricerca, setRicerca] = useState("");
  const [gruppo, setGruppo] = useState<"giorno" | "cantiere">("giorno");
  const [selezione, setSelezione] = useState<Map<string, RigaPeriodo>>(() => new Map());
  const [azione, setAzione] = useState<OperazionePeriodo["azione"]>("sposta");
  const [destinazione, setDestinazione] = useState(spostaGiorno(giorno, 1));
  const [personaId, setPersonaId] = useState("");
  const [sostitutoId, setSostitutoId] = useState("");
  const [ripetiDal, setRipetiDal] = useState(spostaGiorno(giorno, 1));
  const [ripetiAl, setRipetiAl] = useState(spostaGiorno(giorno, 14));
  const [giorniSettimana, setGiorniSettimana] = useState<number[]>([1, 2, 3, 4, 5]);
  const [errore, setErrore] = useState<string | null>(null);
  const [inAttesa, setInAttesa] = useState(false);
  const occupato = useRef(false);
  const comandiGestiti = useRef(new Set<string>());
  const [piano, setPiano] = useState<Piano | null>(null);
  const [undo, setUndo] = useState<{ giornate: Giornata[]; versioni: Record<string, number>; richiesta: string } | null>(null);
  const date = useMemo(() => giorniIntervallo(intervallo.dal, intervallo.al), [intervallo.dal, intervallo.al]);
  const dateVisibili = modo==="mese"?date:paginaGiorniPeriodo(date, pagina);
  const giorni = useGiornatePreparate(companyId, dateVisibili, nelDatabase, modo === "mese", "vista");
  const nomi = useMemo(()=>new Map(persone.map(p => [p.id, `${p.nome} ${p.cognome}`.trim()])),[persone]);
  const righe = righeGiornatePeriodo(giorni).filter(r => {
    const testo = `${r.giorno} ${r.intervento.titolo} ${r.intervento.codice ?? ""} ${r.intervento.persone.map(p => nomi.get(p) ?? p).join(" ")}`;
    return testo.toLocaleLowerCase("it").includes(ricerca.trim().toLocaleLowerCase("it"));
  }).sort((a, b) => gruppo === "cantiere" ? (a.intervento.codice || a.intervento.titolo).localeCompare(b.intervento.codice || b.intervento.titolo, "it", { numeric: true }) || a.giorno.localeCompare(b.giorno) : a.giorno.localeCompare(b.giorno) || (a.intervento.inizio ?? "").localeCompare(b.intervento.inizio ?? ""));
  const numeroPagineRighe = Math.max(1, Math.ceil(righe.length / RIGHE_PER_PAGINA));
  const paginaRigheSicura = Math.min(paginaRighe, numeroPagineRighe - 1);
  const visibili = righe.slice(paginaRigheSicura * RIGHE_PER_PAGINA, (paginaRigheSicura + 1) * RIGHE_PER_PAGINA);
  const letturaInCorso = giorni.some(g => g.caricamento);
  const erroreLettura = giorni.some(g => g.errore);

  const prepara = useCallback(async (scelte: RigaPeriodo[], op: OperazionePeriodo|Trasferimento) => {
    if (occupato.current || !onVerificaGiorni || !nelDatabase || !puoModificare) return;
    occupato.current = true; setInAttesa(true); setErrore(null);
    try {
      const fonti=op.azione==="trasferisci"?[...scelte,op.arrivo]:scelte;
      // Una data sola è una scelta precisa: si rispetta anche se è festa.
      const feste = op.azione === "ripeti" && op.dal !== op.al ? chiusure : undefined;
      const coinvolti = op.azione==="trasferisci"?[...new Set(fonti.map(r=>r.giorno))]:giorniOperazionePeriodo(scelte, op, oggiRoma(), feste);
      const snapshot = await onVerificaGiorni(coinvolti.map((d): Giornata => ({ giorno: d, interventi: [], parziale: true })));
      if (!snapshot.precedenti || fonti.some(r => snapshot.versioni[r.giorno] !== r.versione)) throw new Error("Un giorno selezionato è cambiato. Aggiorna la selezione prima di proseguire.");
      const proposta = op.azione==="trasferisci"?trasferisci(scelte[0],op,snapshot.precedenti,oggiRoma()):preparaOperazionePeriodo(scelte, op, snapshot.precedenti, oggiRoma(), feste);
      if(op.azione==="sposta" && proposta.copie<scelte.length)throw Error("La destinazione contiene già questa attività. Controlla le schede prima di spostarla.");
      const anteprima = await onVerificaGiorni(proposta.giornate);
      if (proposta.giornate.some(g => anteprima.versioni[g.giorno] !== snapshot.versioni[g.giorno])) throw new Error("Un collega ha cambiato la programmazione durante il controllo. Riprova con una nuova anteprima.");
      const prima = snapshot.precedenti;
      const resto = senzaImpedimenti(op.azione, proposta.giornate, prima, anteprima.problemi);
      const copie = resto.giornate.reduce((n, g) => n + g.interventi.filter(i => !prima[g.giorno].interventi.some(x => x.id === i.id)).length, 0);
      setPiano({ ...proposta, ...resto, copie, chiuse: op.azione === "ripeti" ? dateRipetizione(op, feste).chiuse : [], anteprima, titolo: op.azione==="trasferisci"?"Sposta "+(nomi.get(op.persona)??"persona")+" da "+scelte[0].intervento.titolo+" a "+op.arrivo.intervento.titolo+(scelte[0].intervento.capoId===op.persona?" · scegli poi il nuovo capo nella scheda di origine":""):nomeOperazione(op), richiesta: crypto.randomUUID() });
    } catch (e) { setErrore(messaggio(e)); }
    finally { occupato.current = false; setInAttesa(false); }
  }, [nelDatabase, onVerificaGiorni, puoModificare,nomi,chiusure]);

  // Un comando prepara fonti effettivamente presenti e apre lo stesso
  // riepilogo delle azioni manuali; non salta mai la conferma dell'utente.
  useEffect(() => {
    if (!comando || comandiGestiti.current.has(comando.id) || !onVerificaGiorni || occupato.current) return;
    comandiGestiti.current.add(comando.id);
    const esegui = async () => {
      if (!puoModificare) { setErrore("Il tuo accesso consente la consultazione, ma non la modifica della programmazione."); onComandoConsumato?.(); return; }
      setErrore(null); setInAttesa(true); occupato.current = true;
      let scelte: RigaPeriodo[] = [];
      let op: OperazionePeriodo | null = null;
      try {
        const fonti = comando.azione === "ripeti" ? [giorno] : giorniIntervallo(comando.dal ?? giorno, comando.al ?? comando.dal ?? giorno);
        const snapshot = await onVerificaGiorni(fonti.map((d): Giornata => ({ giorno: d, interventi: [], parziale: true })));
        if (!snapshot.precedenti) throw new Error("Non riesco a leggere le giornate necessarie al comando.");
        scelte = righeGiornatePeriodo(fonti.map(d => ({ giorno: d, giornata: snapshot.precedenti![d], versione: snapshot.versioni[d] })))
          .filter(r => !comando.personaId || r.intervento.persone.includes(comando.personaId));
        if (!scelte.length) throw new Error("Non ci sono attività corrispondenti al comando nelle giornate richieste.");
        setIntervallo({ dal: fonti[0], al: fonti.at(-1)! }); setCampi({ dal: fonti[0], al: fonti.at(-1)! }); setPagina(0); setPaginaRighe(0);
        setSelezione(new Map(scelte.map(r => [r.chiave, r]))); setAzione(comando.azione);
        if (comando.azione === "sposta") { const verso = comando.destinazione ?? spostaGiorno(fonti[0], 1); setDestinazione(verso); op = { azione: "sposta", destinazione: verso }; }
        if (comando.azione === "sostituisci") {
          setPersonaId(comando.personaId ?? ""); setSostitutoId(comando.sostitutoId ?? "");
          if (comando.personaId && comando.sostitutoId) op = { azione: "sostituisci", personaId: comando.personaId, sostitutoId: comando.sostitutoId };
        }
        if (comando.azione === "ripeti") {
          const dal = comando.dal ?? spostaGiorno(giorno, 1), al = comando.al ?? dal;
          const settimana = comando.giorniSettimana ?? [1, 2, 3, 4, 5];
          setRipetiDal(dal); setRipetiAl(al); setGiorniSettimana(settimana); op = { azione: "ripeti", dal, al, giorniSettimana: settimana };
        }
      } catch (e) { setErrore(messaggio(e)); }
      finally { occupato.current = false; setInAttesa(false); }
      if (op) await prepara(scelte, op);
      onComandoConsumato?.();
    };
    void esegui();
  }, [comando, giorno, inAttesa, onComandoConsumato, onVerificaGiorni, prepara, puoModificare]);

  const applica = async () => {
    if (!piano || occupato.current || !puoModificare || piano.blocchi.length || !piano.giornate.length) return;
    occupato.current = true; setInAttesa(true); setErrore(null);
    try {
      const esito = await onSalvaGiorni(piano.giornate, { versioni: Object.fromEntries(piano.giornate.map(g => [g.giorno, piano.anteprima.versioni[g.giorno]])), richiesta: piano.richiesta }) as EsitoGiornate | undefined;
      const precedenti = piano.anteprima.precedenti;
      setUndo(esito?.versioni && precedenti ? { giornate: piano.giornate.map(g => precedenti[g.giorno]), versioni: esito.versioni, richiesta: crypto.randomUUID() } : null);
      setPiano(null); setSelezione(new Map());
    } catch (e) { setErrore(messaggio(e)); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const annulla = async () => {
    if (!undo || occupato.current || !puoModificare) return;
    occupato.current = true; setInAttesa(true); setErrore(null);
    try { await onSalvaGiorni(undo.giornate, { versioni: undo.versioni, richiesta: undo.richiesta }); setUndo(null); }
    catch (e) { setErrore(messaggio(e)); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const usaTermineCantiere = async () => {
    if (occupato.current || !companyId || !puoModificare) return;
    const cantieri = [...new Set([...selezione.values()].map(r => r.intervento.orderId))];
    if (cantieri.length !== 1 || !cantieri[0]) { setErrore("Seleziona attività di un solo cantiere per usare la sua fine prevista; per più cantieri scegli una data esplicita."); return; }
    occupato.current = true; setInAttesa(true); setErrore(null);
    try {
      const { data, error } = await supabase.from("orders").select("id,company_id,work_end_date").eq("company_id", companyId).eq("id", cantieri[0]).is("deleted_at", null).maybeSingle();
      if (error) throw error;
      if (!data || data.company_id !== companyId || !data.work_end_date) throw new Error("La commessa non ha una fine prevista disponibile. Scegli una data esplicita.");
      giorniIntervallo(ripetiDal, data.work_end_date);
      setRipetiAl(data.work_end_date);
    } catch (e) { setErrore(messaggio(e)); }
    finally { occupato.current = false; setInAttesa(false); }
  };
  const operazione: OperazionePeriodo = azione === "sposta" ? { azione, destinazione } : azione === "sostituisci" ? { azione, personaId, sostitutoId } : { azione, dal: ripetiDal, al: ripetiAl, giorniSettimana };
  const disabilitato = inAttesa || !!piano;
  const nomeDi = (id: string) => nomi.get(id);
  const daLeggere = piano ? [...new Set([...piano.blocchi, ...piano.anteprima.problemi.filter(p => !p.bloccante)].map(p => etichettaProblema(p, nomeDi)))] : [];

  return <section className="space-y-3" aria-label="Programmazione del periodo" aria-busy={inAttesa}>
    {modo&&cambiaData?<CalendarioOperativo modo={modo} postoNumeri={postoNumeri} giorni={giorni} oggi={oggi} companyId={companyId} persone={persone} squadre={squadraDellaPersona}
      modifica={!!puoModificare&&!!onVerificaGiorni&&nelDatabase} occupato={disabilitato} cambia={cambiaData} apri={onApriGiorno} prepara={prepara}/>:<>
    <div className="rounded-xl border bg-white p-3">
      <h2 className="mb-2 text-sm font-semibold">Periodo e operazioni multiple</h2>
      <fieldset disabled={disabilitato} className="flex flex-wrap items-end gap-2">
        <label className="text-xs">Dal<Input type="date" aria-label="Periodo dal" value={campi.dal} onChange={e => setCampi(x => ({ ...x, dal: e.target.value }))} /></label>
        <label className="text-xs">Al<Input type="date" aria-label="Periodo al" value={campi.al} onChange={e => setCampi(x => ({ ...x, al: e.target.value }))} /></label>
        <Button size="sm" variant="outline" onClick={() => { try { giorniIntervallo(campi.dal, campi.al); setIntervallo(campi); setPagina(0); setPaginaRighe(0); setSelezione(new Map()); setErrore(null); } catch (e) { setErrore(messaggio(e)); } }}>Mostra periodo</Button>
        <span className="pb-2 text-xs text-muted-foreground">Massimo 62 giorni · 7 giorni caricati per pagina</span>
      </fieldset>
    </div>
    {errore && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">{errore}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><Button size="icon" variant="outline" aria-label="Giorni precedenti del periodo" disabled={disabilitato || pagina === 0} onClick={() => { setPagina(p => p - 1); setPaginaRighe(0); }}><ChevronLeft className="h-4 w-4" /></Button><span className="text-xs capitalize">{dateVisibili[0] ? dataBreve(dateVisibili[0]) : ""} — {dateVisibili.at(-1) ? dataBreve(dateVisibili.at(-1)!) : ""}</span><Button size="icon" variant="outline" aria-label="Giorni successivi del periodo" disabled={disabilitato || (pagina + 1) * GIORNI_PER_PAGINA >= date.length} onClick={() => { setPagina(p => p + 1); setPaginaRighe(0); }}><ChevronRight className="h-4 w-4" /></Button></div>
      <label className="text-xs">Raggruppa <select aria-label="Raggruppa periodo" disabled={disabilitato} value={gruppo} onChange={e => { setGruppo(e.target.value as "giorno" | "cantiere"); setPaginaRighe(0); }} className="rounded-md border bg-white p-2"><option value="giorno">Per giorno</option><option value="cantiere">Per cantiere</option></select></label>
      <Input className="max-w-xs" aria-label="Cerca attività nel periodo visibile" placeholder="Cerca attività, cantiere o persona" value={ricerca} disabled={disabilitato} onChange={e => { setRicerca(e.target.value); setPaginaRighe(0); }} />
    </div>
    {letturaInCorso ? <p role="status" className="p-4 text-sm">Caricamento delle giornate…</p> : erroreLettura ? <p role="alert" className="p-4 text-sm text-rose-700">Non riesco a leggere tutte le giornate visibili. Riprova prima di selezionare le attività.</p> : <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-sm"><thead className="bg-slate-50 text-xs"><tr><th className="p-2"><input type="checkbox" aria-label="Seleziona attività visibili" disabled={disabilitato || !puoModificare || !visibili.length} checked={visibili.length > 0 && visibili.every(r => selezione.has(r.chiave))} onChange={e => setSelezione(prima => { const out = new Map(prima); for (const r of visibili) { if (e.target.checked) out.set(r.chiave, r); else out.delete(r.chiave); } return out; })} /></th><th className="p-2 text-left">Giorno</th><th className="p-2 text-left">Cantiere e attività</th><th className="p-2 text-left">Orario</th><th className="p-2 text-left">Persone programmate</th></tr></thead>
      <tbody>{visibili.map((r, k) => { const stessoGiorno = gruppo === "giorno" && k > 0 && visibili[k - 1].giorno === r.giorno; return <tr key={r.chiave} className={cn("border-t", stessoGiorno ? "border-slate-100" : "border-slate-200", r.giorno === oggi && "bg-orange-50/40")}><td className="p-2"><input type="checkbox" aria-label={`Seleziona ${r.intervento.titolo} del ${r.giorno}`} disabled={disabilitato || !puoModificare} checked={selezione.has(r.chiave)} onChange={e => setSelezione(prima => { const out = new Map(prima); if (e.target.checked) out.set(r.chiave, r); else out.delete(r.chiave); return out; })} /></td><td className="whitespace-nowrap p-2">{stessoGiorno ? <span className="sr-only">{dataBreve(r.giorno)}</span> : <button className="font-medium capitalize text-primary hover:underline" onClick={() => onApriGiorno(r.giorno)}>{dataBreve(r.giorno)}{r.giorno === oggi && <span className="ml-1 font-normal text-orange-700">oggi</span>}</button>}</td><td className="p-2"><span className="block font-medium">{r.intervento.titolo}</span><span className="text-xs text-muted-foreground">{r.intervento.codice ?? "Attività senza commessa"}</span></td><td className="whitespace-nowrap p-2 tabular-nums">{r.intervento.inizio ? r.intervento.fine ? `${r.intervento.inizio}–${r.intervento.fine}` : `dalle ${r.intervento.inizio}` : "In giornata"}</td><td className="p-2">{r.intervento.persone.length ? r.intervento.persone.map(p => nomi.get(p) ?? "Persona non più disponibile").join(", ") : <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-800 ring-1 ring-orange-200">Da assegnare</span>}</td></tr>; })}</tbody></table>
      {!visibili.length && <p className="p-6 text-center text-sm text-muted-foreground">Nessuna attività salvata nei giorni e nei filtri visibili.</p>}
      <div className="flex items-center justify-between border-t p-2 text-xs"><span>{righe.length} attività nei 7 giorni visibili · pagina {paginaRigheSicura + 1}/{numeroPagineRighe}</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={disabilitato || paginaRigheSicura === 0} onClick={() => setPaginaRighe(paginaRigheSicura - 1)}>Attività precedenti</Button><Button size="sm" variant="ghost" disabled={disabilitato || paginaRigheSicura + 1 >= numeroPagineRighe} onClick={() => setPaginaRighe(paginaRigheSicura + 1)}>Altre attività</Button></div></div>
    </div>}
    {selezione.size > 0 && <div className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/40 p-3">
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{selezione.size} attività selezionate in {new Set([...selezione.values()].map(r => r.giorno)).size} giorni</h3><Button size="sm" variant="ghost" disabled={disabilitato} onClick={() => setSelezione(new Map())}>Cancella selezione</Button></div>
      <fieldset disabled={disabilitato || !puoModificare} className="flex flex-wrap items-end gap-3">
        <label className="text-xs">Operazione<select aria-label="Operazione sulle attività" value={azione} onChange={e => setAzione(e.target.value as OperazionePeriodo["azione"])} className="mt-1 block rounded-md border bg-white p-2"><option value="sposta">Sposta attività</option><option value="sostituisci">Sostituisci persona</option><option value="ripeti">Ripeti attività</option></select></label>
        {azione === "sposta" && <label className="text-xs">Nuova data della prima attività<Input type="date" aria-label="Nuova data prima attività" value={destinazione} onChange={e => setDestinazione(e.target.value)} /></label>}
        {azione === "sostituisci" && <><label className="text-xs">Da sostituire<select aria-label="Persona da sostituire" value={personaId} onChange={e => setPersonaId(e.target.value)} className="mt-1 block rounded-md border bg-white p-2"><option value="">Scegli persona</option>{persone.map(p => <option key={p.id} value={p.id}>{p.nome} {p.cognome}</option>)}</select></label><label className="text-xs">Sostituto<select aria-label="Persona sostitutiva" value={sostitutoId} onChange={e => setSostitutoId(e.target.value)} className="mt-1 block rounded-md border bg-white p-2"><option value="">Scegli persona</option>{persone.map(p => <option key={p.id} value={p.id}>{p.nome} {p.cognome}</option>)}</select></label></>}
        {azione === "ripeti" && <><label className="text-xs">Ripeti dal<Input type="date" aria-label="Ripetizione dal" value={ripetiDal} onChange={e => setRipetiDal(e.target.value)} /></label><label className="text-xs">Fino al<Input type="date" aria-label="Ripetizione fino al" value={ripetiAl} onChange={e => setRipetiAl(e.target.value)} /></label><div className="space-y-2"><div className="flex flex-wrap gap-1"><Button type="button" size="sm" variant="outline" onClick={() => setGiorniSettimana([1])}>Ogni lunedì</Button><Button type="button" size="sm" variant="outline" onClick={() => setGiorniSettimana([1, 2, 3, 4, 5])}>Dal lunedì al venerdì</Button><Button type="button" size="sm" variant="outline" onClick={() => void usaTermineCantiere()}>Fino alla fine prevista del cantiere</Button></div><div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5, 6, 0].map(n => <label key={n} className="text-xs"><input type="checkbox" checked={giorniSettimana.includes(n)} onChange={e => setGiorniSettimana(v => e.target.checked ? [...v, n] : v.filter(x => x !== n))} /> {NOMI_GIORNI[n]}</label>)}</div></div></>}
        <Button size="sm" disabled={!nelDatabase || !onVerificaGiorni || erroreLettura} onClick={() => void prepara([...selezione.values()], operazione)}>Prepara modifiche</Button>
      </fieldset>
      <p className="text-xs text-muted-foreground">{azione === "ripeti" ? "Ogni attività selezionata viene ripetuta nelle date e nei giorni scelti; quelle già presenti non vengono duplicate." : azione === "sposta" ? "Le attività mantengono le distanze fra i giorni. Gli altri interventi restano al loro posto." : "La sostituzione riguarda solo queste attività di oggi o future; gli incarichi continuativi non cambiano."}</p>
    </div>}
    </>}
    {modo&&errore&&!piano&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{errore}</p>}
    {undo && <Button variant="outline" size="sm" disabled={disabilitato || !puoModificare} onClick={() => void annulla()}><Undo2 className="mr-2 h-4 w-4" />Annulla ultima operazione del periodo</Button>}
    <Dialog open={!!piano} onOpenChange={v => { if (!v && !inAttesa) setPiano(null); }}><DialogContent className="max-w-xl"><DialogHeader><DialogTitle>{piano?.titolo}</DialogTitle><DialogDescription>Solo le modifiche riepilogate vengono salvate, tutte insieme. Rimangono bozze: nessuna notifica viene inviata.</DialogDescription></DialogHeader>
      <p className="text-sm">{piano?.attivita} attività {piano?.attivita === 1 ? "selezionata" : "selezionate"} · {piano?.giornate.length} {piano?.giornate.length === 1 ? "giornata" : "giornate"} da aggiornare{piano?.copie ? ` · ${piano.copie} attività ${piano.copie === 1 ? "aggiunta" : "aggiunte"} nelle destinazioni` : ""}</p>
      <ul className="max-h-40 overflow-y-auto text-sm">{piano?.giornate.map(g => <li key={g.giorno}><span className="capitalize">{dataBreve(g.giorno)}</span> · {g.interventi.length} {g.interventi.length === 1 ? "intervento" : "interventi"} nella versione risultante</li>)}</ul>
      {!!piano?.chiuse.length && <p className="text-xs text-muted-foreground">Feste e chiusure saltate: {piano.chiuse.map(dataBreve).join(", ")}.</p>}
      {!!piano && (piano.fuori.length > 0 || piano.restano.length > 0) && <div className="space-y-2"><p className="text-sm font-medium">Chi resta fuori</p><ElencoFuori fuori={piano.fuori} restano={piano.restano} nomeDi={nomeDi} /></div>}
      {daLeggere.length > 0 && <div role="alert" className="max-h-40 overflow-y-auto rounded-md bg-orange-50 p-3 text-sm text-orange-900">{daLeggere.map(p => <p key={p}>{p}</p>)}</div>}
      {errore&&<p role="alert">{errore}</p>}
      <DialogFooter><Button variant="outline" disabled={inAttesa} onClick={() => setPiano(null)}>Annulla</Button><Button className="h-auto min-h-10 whitespace-normal" disabled={inAttesa || !puoModificare || !!piano?.blocchi.length || !piano?.giornate.length} onClick={() => void applica()}>{inAttesa ? "Salvataggio…" : "Conferma operazione del periodo"}</Button></DialogFooter>
    </DialogContent></Dialog>
    <p className="text-xs text-muted-foreground">Le ore indicate sono pianificate, non timbrate o approvate. Cambiare programma non crea registrazioni HR.</p>
  </section>;
}
