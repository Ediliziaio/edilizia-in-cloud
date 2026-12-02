/**
 * La settimana (Programmazione, 26/11/2026): una riga per chi esce, una
 * colonna per giorno lavorativo. Si vede chi è fisso dove, chi è scoperto e
 * quali giorni non sono ancora stati preparati. Un clic su una casella apre
 * quel giorno.
 */
import { useRef, useState } from "react";
import { Copy, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { useGiornatePreparate } from "@/hooks/useProgrammazioneGiornata";
import { agendaPersone, copiaGiornata, spostaGiorno, type Giornata, type PersonaGiorno, type SquadraGiorno } from "@/lib/programmazione/giornata";
import { etichettaProblema, type AnteprimaGiornate, type EsitoGiornate, type OpzioniSalvaGiornate } from "@/lib/programmazione/salvataggi";
import { spostaPersonaSettimana, type TrascinamentoSettimana } from "@/lib/programmazione/settimana";
import { usePermissions } from "@/hooks/usePermissions";
import VistaSettimanaCantieri from "@/components/programmazione/VistaSettimanaCantieri";

function lunediDi(giorno: string): string {
  const d = new Date(`${giorno}T12:00:00Z`).getUTCDay();
  return spostaGiorno(giorno, d === 0 ? -6 : 1 - d);
}

export default function VistaSettimana({ companyId, giorno, nelDatabase, persone, squadraDellaPersona, onApriGiorno, onSalvaGiorni, onVerificaGiorni }: {
  /** Scrive altri giorni (come «Ripeti nei prossimi giorni»). */
  onSalvaGiorni: (g: Giornata[], opzioni?: OpzioniSalvaGiornate) => Promise<unknown>;
  onVerificaGiorni?: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  companyId: string | null;
  giorno: string;
  nelDatabase: boolean;
  persone: PersonaGiorno[];
  squadraDellaPersona: Map<string, SquadraGiorno>;
  onApriGiorno: (giorno: string) => void;
}) {
  const permessi = usePermissions();
  const puoModificare = permessi.canEditOrders && !permessi.solaLettura;
  const lunedi = lunediDi(giorno);
  const [fineSettimana, setFineSettimana] = useState(() => [0, 6].includes(new Date(`${giorno}T12:00:00Z`).getUTCDay()));
  const [raggruppamento, setRaggruppamento] = useState<"persone" | "cantieri">("persone");
  const giorni = Array.from({ length: fineSettimana ? 7 : 5 }, (_, n) => spostaGiorno(lunedi, n));
  const settimana = useGiornatePreparate(companyId, giorni, nelDatabase);
  const agende = settimana.map((s) => (s.giornata ? agendaPersone(s.giornata) : null));
  const nomeSquadra = (id: string) => squadraDellaPersona.get(id)?.nome ?? "\uffff";
  const [inAttesa, setInAttesa] = useState(false);
  const occupato = useRef(false);
  const trascinato = useRef<TrascinamentoSettimana | null>(null);
  const [piano, setPiano] = useState<{ titolo: string; giornate: Giornata[]; anteprima: AnteprimaGiornate; richiesta: string } | null>(null);
  const [daAnnullare, setDaAnnullare] = useState<{ giornate: Giornata[]; versioni: Record<string, number>; richiesta: string } | null>(null);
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
    <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
      <label className="mr-auto text-xs">Visualizza <select aria-label="Raggruppa settimana" value={raggruppamento} disabled={inAttesa || !!piano} onChange={e => setRaggruppamento(e.target.value as "persone" | "cantieri")} className="rounded-md border bg-white p-2"><option value="persone">Per persona</option><option value="cantieri">Per cantiere</option></select></label>
      <Button variant="ghost" size="sm" disabled={inAttesa || !!piano} aria-pressed={fineSettimana} onClick={() => setFineSettimana(v => !v)}>{fineSettimana ? "Solo lun–ven" : "Mostra fine settimana"}</Button>
      <span className="text-slate-500">{preparati.length} {preparati.length === 1 ? "giorno preparato" : "giorni preparati"}</span>
      {daAnnullare && <Button variant="ghost" size="sm" disabled={inAttesa || !puoModificare} onClick={() => void annullaUltima()}><Undo2 className="mr-1 h-3.5 w-3.5" />Annulla ultima modifica</Button>}
      <Button variant="outline" size="sm" disabled={inAttesa || !puoModificare || !nelDatabase || !onVerificaGiorni} onClick={() => void copiaPrecedente()}>Copia settimana precedente</Button>
        <button type="button" disabled={preparati.length === 0 || inAttesa || !puoModificare || !nelDatabase || !onVerificaGiorni || settimana.some(s => s.caricamento || s.errore)} onClick={copiaSullaProssima}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          title={preparati.length === 0 ? "Nessun giorno preparato in questa settimana" : undefined}>
          <Copy className="h-3.5 w-3.5" /> {inAttesa ? "Controllo in corso…" : "Copia questa settimana sulla prossima"}
        </button>
    </div>
    {settimana.some(s => s.errore) && <p role="alert" className="text-sm text-rose-700">Non riesco a leggere tutte le giornate. Ricarica prima di copiare o spostare.</p>}
    {raggruppamento === "cantieri" ? <VistaSettimanaCantieri settimana={settimana} persone={persone} onApriGiorno={onApriGiorno} /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="grid min-w-[50rem]" style={{ gridTemplateColumns: `12rem repeat(${giorni.length}, minmax(0, 1fr))` }}>
        <div className="border-b border-slate-100 bg-slate-50/60 px-3 py-1.5 text-[10px] font-semibold text-slate-500">Persona</div>
        {settimana.map((s) => {
          const etichetta = new Date(`${s.giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
          return (
            <button key={s.giorno} type="button" onClick={() => onApriGiorno(s.giorno)}
              className={cn("border-b border-l border-slate-100 px-2 py-1.5 text-left text-[10px] hover:bg-orange-50", s.giorno === giorno ? "bg-orange-50" : "bg-slate-50/60")}>
              <span className="block font-semibold capitalize text-slate-700">{etichetta}</span>
              <span className={cn("block", s.giornata && !s.giornata.parziale ? "text-emerald-700" : "text-slate-400")}>
                {s.caricamento ? "…" : s.errore ? "lettura non riuscita" : s.giornata ? (s.giornata.parziale ? "solo i fissi" : `${s.giornata.interventi.length} interventi`) : "da preparare"}
              </span>
            </button>
          );
        })}

        {righe.map((p, k) => (
          <div key={p.id} className="contents">
            {(k === 0 || squadraDellaPersona.get(righe[k - 1].id)?.id !== squadraDellaPersona.get(p.id)?.id) && (
              <div style={{ gridColumn: "1 / -1" }} className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/50 px-3 py-1 text-[10px] font-semibold text-slate-500">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: squadraDellaPersona.get(p.id)?.colore || "#CBD5E1" }} aria-hidden="true" />
                {squadraDellaPersona.get(p.id)?.nome ?? "Senza squadra"}
              </div>
            )}
            <div className="flex min-w-0 items-center gap-2 border-b border-slate-100 px-3 py-1.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-white" style={{ backgroundColor: p.colore || "#64748B" }} aria-hidden="true">
                {`${p.nome?.[0] ?? ""}${p.cognome?.[0] ?? ""}`.toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[11px] font-medium text-slate-800">{p.nome} {p.cognome}</span>
                <span className="block truncate text-[9px] text-slate-400">{squadraDellaPersona.get(p.id)?.nome ?? p.mansione ?? ""}</span>
              </span>
            </div>
            {settimana.map((s, k) => {
              const suoi = agende[k]?.get(p.id) ?? [];
              return (
                <div key={s.giorno} onDragOver={e => { if (trascinato.current?.personaId === p.id && !inAttesa) e.preventDefault(); }}
                  onDrop={e => { e.preventDefault(); const dato = trascinato.current; trascinato.current = null; if (dato?.personaId === p.id) sposta(dato, s.giorno); }}
                  className={cn("flex min-h-[2.25rem] flex-col gap-0.5 border-b border-l border-slate-100 px-1 py-1 text-left hover:bg-slate-50", s.giorno === giorno && "bg-orange-50/40")}>
                  {suoi.slice(0, 3).map((i) => (
                    <button key={i.id} type="button" draggable={!inAttesa && puoModificare && nelDatabase && !!onVerificaGiorni} disabled={inAttesa}
                      aria-label={`${p.nome} ${p.cognome}: ${i.titolo}, ${s.giorno}${i.inizio ? ` alle ${i.inizio}` : ""}`}
                      onDragStart={e => { trascinato.current = { giorno: s.giorno, interventoId: i.id, personaId: p.id }; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", i.id); }}
                      onDragEnd={() => { trascinato.current = null; }} onClick={() => onApriGiorno(s.giorno)}
                      onKeyDown={e => { if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); sposta({ giorno: s.giorno, interventoId: i.id, personaId: p.id }, spostaGiorno(s.giorno, e.key === "ArrowRight" ? 1 : -1)); } }}
                      title="Apri la giornata. Trascina su un altro giorno o usa Alt e freccia destra/sinistra per spostare la persona."
                      className="truncate rounded border-l-2 bg-slate-50 px-1 text-left text-[10px] text-slate-700 focus-visible:ring-2 focus-visible:ring-orange-400" style={{ borderLeftColor: coloreIntervento(i) }}>
                      {i.inizio ? <span className="tabular-nums text-slate-400">{i.inizio} </span> : null}{i.titolo}
                    </button>
                  ))}
                  {suoi.length > 3 && <span className="text-[9px] text-slate-400">+{suoi.length - 3}</span>}
                  {/* L'assenza che conosciamo è quella del giorno aperto: per gli altri
                      giorni non abbiamo il dato, quindi lì non si promette «libero». */}
                  {suoi.length === 0 && s.giornata && !s.giornata.parziale && (
                    s.giorno === giorno && p.assenza
                      ? <span className="text-[9px] text-amber-600">{p.assenza.toLowerCase()}</span>
                      : <button type="button" onClick={() => onApriGiorno(s.giorno)} className="text-left text-[9px] text-slate-400">{s.giorno === giorno ? "non programmato" : "disponibilità da verificare"}</button>
                  )}
                  {suoi.length === 0 && !s.giornata && <button type="button" onClick={() => onApriGiorno(s.giorno)} className="text-left text-[9px] text-slate-400">Apri giornata</button>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="border-t border-slate-100 px-3 py-1.5 text-[10px] text-slate-400">
        Trascina un’attività su un altro giorno della stessa persona. La copia include solo i giorni mostrati già preparati; il fine settimana si include con il pulsante dedicato. Prima di confermare controlliamo assenze, cantieri e orari.
      </p>
    </div>}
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
