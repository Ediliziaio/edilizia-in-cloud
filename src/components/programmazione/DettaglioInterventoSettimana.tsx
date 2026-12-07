import { useRef } from "react";
import { CalendarDays, ClipboardList, Clock3, Truck, Users } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useFasiAssistenze, useFasiCommesse } from "@/hooks/useProgrammazioneGiornata";
import { fasiVisibiliPerIntervento, type Intervento, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno } from "@/lib/programmazione/giornata";

/** Read-only projection of the selected, currently verified weekly intervention. */
export default function DettaglioInterventoSettimana({ companyId, giorno, intervento, persone, mezzi, squadraDellaPersona, onChiudi, onApriGiorno, onRipristinaFocus }: {
  companyId: string | null;
  giorno: string;
  intervento: Intervento | null;
  persone: PersonaGiorno[];
  mezzi: MezzoGiorno[];
  squadraDellaPersona: Map<string, SquadraGiorno>;
  onChiudi: () => void;
  onApriGiorno: (giorno: string) => void;
  onRipristinaFocus?: () => void;
}) {
  const auth = useAuth();
  const interazioneEsterna = useRef(false);
  const titoloRef = useRef<HTMLHeadingElement>(null);
  const permessi = usePermissions();
  const autorizzato = !!auth.user?.id && !!companyId && auth.effectiveCompany?.id === companyId && !!permessi.canViewOrders && !permessi.isLoading && !permessi.loadError;
  const corrente = autorizzato ? intervento : null;
  const orderIds = corrente?.orderId ? [corrente.orderId] : [];
  const ticketIds = corrente?.tipo === "manutenzione" && corrente.fonteId ? [corrente.fonteId] : [];
  const fasiCommesse = useFasiCommesse(autorizzato ? companyId : null, giorno, orderIds);
  const fasiAssistenze = useFasiAssistenze(autorizzato ? companyId : null, giorno, ticketIds, !!permessi.canViewTickets);
  const caricamentoFasi = orderIds.length > 0 && (fasiCommesse.isFetching || fasiCommesse.isPending)
    || ticketIds.length > 0 && !!permessi.canViewTickets && (fasiAssistenze.isFetching || fasiAssistenze.isPending);
  const erroreFasi = orderIds.length > 0 && !!fasiCommesse.error
    || ticketIds.length > 0 && (!permessi.canViewTickets || !!fasiAssistenze.error);
  const fasi = corrente && !caricamentoFasi && !erroreFasi ? fasiVisibiliPerIntervento(
    corrente,
    (fasiCommesse.data ?? []).filter(f => f.orderId === corrente.orderId),
    fasiAssistenze.data ?? [],
  ).filter(f => (f.stato !== "completata" || f.id === corrente.faseId) && (f.attivaOggi || f.id === corrente.faseId)) : [];
  const personaDi = new Map(persone.map(p => [p.id, p]));
  const mezzoDi = new Map(mezzi.map(m => [m.id, m]));
  const data = /^\d{4}-\d{2}-\d{2}$/.test(giorno)
    ? new Date(`${giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : giorno;

  return <Sheet open={!!intervento} modal={false} onOpenChange={aperto => { if (!aperto) onChiudi(); }}>
    <SheetContent side="right" className="w-full p-0 sm:w-[29rem] sm:max-w-[29rem]" aria-label="Dettaglio intervento della settimana"
      onOpenAutoFocus={event => { interazioneEsterna.current = false; event.preventDefault(); titoloRef.current?.focus({ preventScroll: true }); }}
      onInteractOutside={() => { interazioneEsterna.current = true; }}
      onCloseAutoFocus={event => { if (onRipristinaFocus) { event.preventDefault(); if (!interazioneEsterna.current) onRipristinaFocus(); } }}>
      <SheetHeader className="border-b border-slate-200 px-5 pb-4 pt-5 text-left">
        <SheetDescription className="pr-8 text-xs font-medium text-slate-500">Dettaglio rapido · Settimana</SheetDescription>
        <SheetTitle ref={titoloRef} tabIndex={-1} className="break-words pr-8 text-lg leading-snug focus:outline-none">{corrente?.titolo ?? "Dettaglio non disponibile"}</SheetTitle>
        {corrente && <p className="break-words text-sm text-slate-600">{corrente.codice}{corrente.codice && corrente.indirizzo ? " · " : ""}{corrente.indirizzo}</p>}
      </SheetHeader>
      {!corrente ? <p role="status" className="p-5 text-sm text-slate-600">Il programma non è disponibile con le autorizzazioni attuali.</p> : <div className="space-y-5 px-5 py-4 pb-[max(5rem,var(--os360-toolbar-space,0px))]">
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-slate-100 pb-4 text-sm text-slate-700">
          <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />{data}</p>
          <p className="flex items-center gap-2 font-semibold tabular-nums text-slate-900"><Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />{corrente.inizio ?? "In giornata"}{corrente.fine ? `–${corrente.fine}` : ""}</p>
        </div>

        <section aria-label="Note dell’intervento">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Note</h3>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{corrente.note?.trim() ? corrente.note : "Nessuna nota per questo intervento."}</p>
        </section>

        <section aria-label="Lavorazioni dell’intervento">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><ClipboardList className="h-4 w-4" aria-hidden="true" />Cose da fare · lavorazioni</h3>
          {erroreFasi ? <p role="alert" className="text-sm leading-relaxed text-amber-800">Lavorazioni da verificare: alcune fonti non sono disponibili o non sono accessibili con i permessi attuali.</p>
            : caricamentoFasi ? <p role="status" className="text-sm text-slate-600">Caricamento delle lavorazioni…</p>
              : fasi.length ? <ul className="divide-y divide-slate-100">{fasi.map(f => <li key={f.id} className="py-2 first:pt-0">
                <div className="flex items-start justify-between gap-3"><span className="min-w-0 break-words text-sm font-medium text-slate-800">{f.nome}</span><span className="shrink-0 text-xs tabular-nums text-slate-500">{Number.isFinite(f.percentuale) ? Math.min(100, Math.max(0, f.percentuale)) : 0}%</span></div>
                {f.id === corrente.faseId && <p className="mt-0.5 text-xs text-orange-700">Lavorazione scelta per l’intervento</p>}
                {f.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600">{f.note}</p>}
              </li>)}</ul> : <p className="text-sm leading-relaxed text-slate-600">Nessuna lavorazione del giorno o selezionata per questo intervento.</p>}
          {!caricamentoFasi && !erroreFasi && corrente.faseId && !fasi.some(f => f.id === corrente.faseId) && <p className="mt-2 text-sm leading-relaxed text-amber-800">La lavorazione selezionata non è disponibile nelle fonti attuali. Verificala nella giornata.</p>}
        </section>

        <section aria-label="Persone dell’intervento">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><Users className="h-4 w-4" aria-hidden="true" />Persone · {corrente.persone.length}</h3>
          {corrente.persone.length ? <ul className="divide-y divide-slate-100">{corrente.persone.map(id => {
            const p = personaDi.get(id), squadra = squadraDellaPersona.get(id);
            return <li key={id} className="py-2 first:pt-0"><p className="break-words text-sm font-medium text-slate-800">{p ? `${p.nome} ${p.cognome}`.trim() || "Persona non disponibile" : "Persona non disponibile"}{id === corrente.capoId && <span className="ml-2 text-xs font-normal text-orange-700">Capocantiere</span>}</p>{squadra && <p className="mt-0.5 break-words text-xs text-slate-500">{squadra.nome}</p>}</li>;
          })}</ul> : <p className="text-sm text-slate-600">Persone da assegnare.</p>}
          {(corrente.esterni?.length ?? 0) > 0 && <p className="mt-2 text-sm text-slate-600">{corrente.esterni!.length} {corrente.esterni!.length === 1 ? "squadra esterna assegnata" : "squadre esterne assegnate"}. Nomi da consultare nella giornata.</p>}
        </section>

        <section aria-label="Mezzi dell’intervento">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><Truck className="h-4 w-4" aria-hidden="true" />Mezzi · {corrente.mezzi.length}</h3>
          {corrente.mezzi.length ? <ul className="space-y-2">{corrente.mezzi.map(id => <li key={id} className="break-words text-sm text-slate-800">{mezzoDi.get(id)?.nome?.trim() || "Mezzo non disponibile"}</li>)}</ul> : <p className="text-sm text-slate-600">Nessun mezzo assegnato.</p>}
          <p className="mt-2 text-xs leading-relaxed text-slate-500">Assegnazioni del programma; disponibilità e conflitti vanno verificati nella giornata.</p>
        </section>

        <Button type="button" variant="outline" className="w-full" onClick={() => { onChiudi(); onApriGiorno(giorno); }}>Apri giornata</Button>
      </div>}
    </SheetContent>
  </Sheet>;
}
