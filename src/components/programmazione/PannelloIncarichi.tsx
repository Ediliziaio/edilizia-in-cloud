/**
 * La finestra «Assegna personale»: chi segue quali cantieri, con anteprima e conferma. La usano gli
 * Incarichi della Programmazione e, dal 29/12/2026, le righe selezionate nell'elenco Commesse.
 */
import { UniformSelect } from "@/components/ui/uniform-select";
import { useCallback, useRef, useState } from "react";
import { ArrowRight, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { oggiRoma } from "@/hooks/useOperai";
import { erroreIncarichi } from "@/hooks/useAssegnazioniCantieri";
import { personeDaSelezione, toggleSelezione, validaIncarico, type AnteprimaIncarichi, type CantiereOperativo, type ElencoCantieri, type OperazioneIncarichi, type RichiestaIncarichi } from "@/lib/programmazione/assegnazioni";
import type { ComandoOperativo } from "@/lib/programmazione/comandi";
import { spostaGiorno } from "@/lib/programmazione/giornata";
import { cn } from "@/lib/utils";
import { dataIt, etichetta, selectClass } from "./comuniIncarichi";

export function PannelloIncarichi({ avviso, altriCantieri, onSenzaPersonale, elenco, cantieri, onChiudi, onFatto, onSeleziona, esegui, occupato, onProgramma, propostaComando = null, giornoDaPreparare = oggiRoma() }: {
  propostaComando?: Extract<ComandoOperativo, { tipo: "incarichi" }> | null;
  giornoDaPreparare?: string;
  /** Una riga sopra i cantieri scelti: cosa è rimasto fuori e perché. */
  avviso?: string | null;
  /** Dalle Commesse: l'elenco è completo, quindi si possono aggiungere tutti i cantieri aperti in un colpo. */
  altriCantieri?: boolean;
  /** Sceglie i cantieri aperti dove non c'è ancora nessuno: quali sono lo dice il server. */
  onSenzaPersonale?: () => void;
  elenco: ElencoCantieri; cantieri: CantiereOperativo[]; companyId?: string | null;
  onChiudi: () => void; onFatto: () => void; onSeleziona: (cantieri: CantiereOperativo[]) => void;
  esegui: (args: { richiesta: RichiestaIncarichi; versione?: string }) => Promise<AnteprimaIncarichi>;
  occupato: boolean;
  /** Se manca, la finestra fa solo gli incarichi: la giornata si prepara dalla Programmazione. */
  onProgramma?: (cantieri: CantiereOperativo[], persone: string[]) => void;
}) {
  const [persone, setPersone] = useState<string[]>(propostaComando?.persone ?? []), [squadre, setSquadre] = useState<string[]>(propostaComando?.squadre ?? []);
  const [operazione, setOperazione] = useState<OperazioneIncarichi>(propostaComando?.operazione ?? "assegna");
  const [ruolo, setRuolo] = useState(propostaComando ? propostaComando.ruolo ?? "" : elenco.ruoli[0]?.id || ""), [precedente, setPrecedente] = useState("");
  const [sostituto, setSostituto] = useState(propostaComando?.sostituto ?? "");
  const [notifica, setNotifica] = useState(false);
  const [modalita, setModalita] = useState<"incarico" | "giornata">("incarico");
  const [durata, setDurata] = useState(propostaComando?.al ? "data" : "chiusura"), [dal, setDal] = useState(oggiRoma()), [al, setAl] = useState(propostaComando?.al ?? "");
  // Partendo senza commesse, la prima spunta non deve richiudere la lista.
  const [elencoAperto, setElencoAperto] = useState(cantieri.length === 0);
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
  const mostraEsito = useCallback((elemento: HTMLElement | null) => elemento?.scrollIntoView?.({ block: "center" }), []);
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
  return <Dialog open onOpenChange={v => { if (!v && !occupato) onChiudi(); }}><DialogContent className="auto-rows-max overflow-y-auto sm:max-w-2xl">
    <DialogHeader><DialogTitle>Assegna personale</DialogTitle><DialogDescription>Seleziona i cantieri e le persone. Prima di salvare vedrai le modifiche previste.</DialogDescription></DialogHeader>
    {propostaComando?.destinazione.tipo === "indirizzo" && <p className="rounded-lg bg-slate-50 p-3 text-sm">Cantieri con indirizzo: <strong>{propostaComando.destinazione.testo}</strong></p>}
    {onProgramma && <div className="flex gap-2 rounded-lg bg-slate-100 p-1" role="group" aria-label="Tipo di assegnazione">{([["incarico", "Incarico continuativo"], ["giornata", "Programma una giornata"]] as const).map(([id, testo]) => <button key={id} type="button" disabled={occupato} aria-pressed={modalita === id} onClick={() => setModalita(id)} className={cn("flex-1 rounded-md p-2 text-sm", modalita === id && "bg-white font-medium shadow-sm")}>{testo}</button>)}</div>}
    <p className="text-xs text-muted-foreground">{modalita === "incarico" ? "Collega il personale al cantiere e abilita l’accesso operativo previsto dal ruolo. Non occupa ore nel calendario e non concede permessi amministrativi." : `Prepara gli interventi per il ${dataIt(giornoDaPreparare)}. Controlla gli orari nella giornata e pubblicala quando è pronta.`}</p>
    <fieldset disabled={occupato} className="min-w-0 space-y-4">
      <div><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{cantieri.length} {cantieri.length === 1 ? "cantiere selezionato" : "cantieri selezionati"}</p><div className="flex flex-wrap gap-1">{onSenzaPersonale && elenco.indicatori.senza_personale > 0 && <Button type="button" size="sm" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal px-2 text-xs sm:min-h-7" disabled={elenco.indicatori.senza_personale > 200} title={elenco.indicatori.senza_personale > 200 ? "Al massimo 200 cantieri per operazione." : undefined} onClick={onSenzaPersonale}>Scegli quelli senza personale ({elenco.indicatori.senza_personale})</Button>}{altriCantieri && cantieri.length < elenco.cantieri.length && <Button type="button" size="sm" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal px-2 text-xs sm:min-h-7" disabled={elenco.cantieri.length > 200} title={elenco.cantieri.length > 200 ? "Al massimo 200 cantieri per operazione." : undefined} onClick={() => onSeleziona(elenco.cantieri)}>Scegli tutti i {elenco.cantieri.length} cantieri aperti</Button>}</div></div>{avviso && <p role="status" className="mb-2 text-xs text-orange-800 dark:text-orange-200">{avviso}</p>}<div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">{cantieri.map(c => <span key={c.id} className="inline-flex items-center gap-1 rounded bg-orange-50 px-2 py-1 text-xs text-orange-900">{c.codice || etichetta(c)}<button type="button" aria-label={`Rimuovi ${c.codice || etichetta(c)} dalla selezione`} onClick={() => onSeleziona(cantieri.filter(x => x.id !== c.id))}><X className="h-3 w-3" /></button></span>)}</div><details open={elencoAperto} onToggle={e => setElencoAperto(e.currentTarget.open)} className="mt-2 text-sm"><summary className="cursor-pointer text-muted-foreground">{altriCantieri ? "Aggiungi altri cantieri aperti" : "Scegli cantieri da questa pagina"}</summary><div className="mt-2 max-h-36 overflow-y-auto rounded border p-2">{elenco.cantieri.map(c => <label key={c.id} className="flex min-h-11 items-center gap-2 break-words p-1 text-sm sm:min-h-0"><Checkbox aria-label={`Includi ${c.codice || etichetta(c)}`} checked={cantieri.some(x => x.id === c.id)} onCheckedChange={() => onSeleziona(cantieri.some(x => x.id === c.id) ? cantieri.filter(x => x.id !== c.id) : [...cantieri, c])} />{c.codice} · {etichetta(c)}</label>)}{!altriCantieri && <p className="mt-2 text-xs text-muted-foreground">Per selezionare tutte le pagine usa la tabella dei cantieri.</p>}</div></details></div>
      <div><Input className="h-9" aria-label="Cerca personale da assegnare" placeholder="Cerca persone o squadre…" value={cerca} onChange={e => setCerca(e.target.value)} /><div className="mt-2 grid max-h-44 gap-3 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
        <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Persone</h3>{elenco.persone.filter(p => p.attivo && `${p.nome} ${p.cognome}`.toLocaleLowerCase("it").includes(cercaN)).map(p => <label key={p.id} className="flex min-h-11 items-center gap-2 py-1 text-sm sm:min-h-0 sm:items-start"><Checkbox aria-label={`${p.nome} ${p.cognome}`} checked={persone.includes(p.id)} onCheckedChange={() => setPersone(x => toggleSelezione(x, p.id))} /><span>{p.nome} {p.cognome}{!p.user_id && <span className="ml-1 text-xs text-muted-foreground">senza account</span>}</span></label>)}</div>
        <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Squadre</h3>{elenco.squadre.filter(s => s.nome.toLocaleLowerCase("it").includes(cercaN)).map(s => <label key={s.id} className="flex min-h-11 items-center gap-2 py-1 text-sm sm:min-h-0 sm:items-start"><Checkbox aria-label={s.nome} checked={squadre.includes(s.id)} onCheckedChange={() => setSquadre(x => toggleSelezione(x, s.id))} /><span>{s.nome}<span className="ml-1 text-xs text-muted-foreground">{s.componenti.length} persone</span></span></label>)}</div>
      </div><p className="mt-1 text-xs text-muted-foreground">{personeScelte.length} persone coinvolte, senza contare due volte i componenti delle squadre.</p></div>
      {modalita === "incarico" && squadre.length > 0 && ["responsabile", "caposquadra"].includes(ruolo) && <p className="rounded-lg bg-slate-50 p-2 text-xs text-muted-foreground">Il coordinamento spetta al responsabile della squadra; gli altri componenti ricevono l’accesso operativo senza diventare responsabili.</p>}
      {modalita === "incarico" && <><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Operazione<UniformSelect aria-label="Operazione sugli incarichi" className={selectClass} value={operazione} onChange={e => setOperazione(e.target.value as OperazioneIncarichi)}><option value="assegna">Assegna</option><option value="rimuovi">Rimuovi incarico</option><option value="modifica_ruolo">Cambia ruolo</option><option value="sostituisci">Sostituisci persona</option></UniformSelect></label><label className="grid gap-1 text-sm">{operazione === "modifica_ruolo" ? "Nuovo ruolo" : "Ruolo nel cantiere"}<UniformSelect aria-label="Ruolo nel cantiere" className={selectClass} value={ruolo} onChange={e => setRuolo(e.target.value)}><option value="">Scegli un ruolo</option>{elenco.ruoli.filter(r => (operazione === "rimuovi" || operazione === "sostituisci") || r.attivo !== false).map(r => <option key={r.id} value={r.id}>{r.nome}{r.attivo === false ? " (disattivato)" : ""}</option>)}</UniformSelect></label></div>
      {operazione === "modifica_ruolo" && <label className="grid gap-1 text-sm">Ruolo da cambiare<UniformSelect aria-label="Ruolo precedente" className={selectClass} value={precedente} onChange={e => setPrecedente(e.target.value)}><option value="">Scegli il ruolo precedente</option>{elenco.ruoli.map(r => <option key={r.id} value={r.id}>{r.nome}</option>)}</UniformSelect></label>}
      {operazione === "sostituisci" && <label className="grid gap-1 text-sm">Persona che subentra<UniformSelect aria-label="Persona sostitutiva" className={selectClass} value={sostituto} onChange={e => setSostituto(e.target.value)}><option value="">Scegli una persona</option>{elenco.persone.filter(p => p.attivo && !persone.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.nome} {p.cognome}</option>)}</UniformSelect></label>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Inizio<Input aria-label="Inizio incarico" type="date" className="h-9" value={dal} onChange={e => setDal(e.target.value)} /></label><label className="grid gap-1 text-sm">Durata<UniformSelect aria-label="Durata incarico" className={selectClass} value={durata} onChange={e => { const durataScelta = e.target.value; setDurata(durataScelta); if (durataScelta === "oggi" || durataScelta === "domani") { const giorno = spostaGiorno(oggiRoma(), durataScelta === "oggi" ? 0 : 1); setDal(giorno); setAl(giorno); setDurata("data"); } if (durataScelta === "settimana" || durataScelta === "prossima") { const oggi = oggiRoma(); const dow = new Date(`${oggi}T12:00:00Z`).getUTCDay(); const lunedi = spostaGiorno(oggi, (dow === 0 ? -6 : 1 - dow) + (durataScelta === "prossima" ? 7 : 0)); setDal(durataScelta === "settimana" ? oggi : lunedi); setAl(spostaGiorno(lunedi, 6)); setDurata("data"); } }}><option value="chiusura">Fino alla conclusione del cantiere</option><option value="senza">Senza scadenza</option><option value="data">Fino a una data</option><option value="oggi">Solo oggi</option><option value="domani">Solo domani</option><option value="settimana">Questa settimana</option><option value="prossima">Prossima settimana</option></UniformSelect></label></div>
      {durata === "data" && <label className="grid gap-1 text-sm">Fine incarico<Input aria-label="Fine incarico" type="date" className="h-9" value={al} min={dal} onChange={e => setAl(e.target.value)} /></label>}
      <label className="flex items-start gap-2 text-sm"><Checkbox checked={notifica} onCheckedChange={v => setNotifica(v === true)} /><span>Avvisa nel gestionale<span className="block text-xs text-muted-foreground">Un riepilogo per persona con account, anche per più cantieri. Nessun messaggio WhatsApp o email.</span></span></label>
      {operazione !== "assegna" && <p className="text-xs text-muted-foreground">Cambia soltanto gli incarichi creati da questa pagina. Le assegnazioni di squadre e lavorazioni preesistenti si gestiscono dalla commessa.</p>}</>}
    </fieldset>
    {errore && <p ref={mostraEsito} role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{errore}</p>}
    {anteprima && <div ref={mostraEsito} aria-label="Anteprima modifiche" className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm"><p className="font-semibold">{anteprima.cantieri} cantieri · {anteprima.modifiche} modifiche previste</p><p className="mt-1 text-xs">{anteprima.gia_presenti} incarichi già presenti. L’operazione viene eseguita interamente oppure non viene applicata.</p>{anteprima.senza_account > 0 && <p className="mt-1 text-xs">{anteprima.senza_account} persone senza account: l’incarico sarà registrato, senza creare un accesso al gestionale.</p>}</div>}
    <DialogFooter className="max-sm:[&>button]:px-2"><Button variant="outline" disabled={occupato} onClick={onChiudi}>Annulla</Button>{modalita === "giornata" ? <Button disabled={occupato || !cantieri.length || !personeScelte.length || cantieri.some(c => !c.aperta)} onClick={() => onProgramma?.(cantieri, personeScelte)}>Prepara nella giornata del {dataIt(giornoDaPreparare)}<ArrowRight className="ml-2 h-4 w-4" /></Button> : <Button disabled={occupato} onClick={() => void (anteprima ? conferma() : vediAnteprima())}>{occupato && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{anteprima ? "Conferma modifiche" : "Vedi anteprima"}</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}
