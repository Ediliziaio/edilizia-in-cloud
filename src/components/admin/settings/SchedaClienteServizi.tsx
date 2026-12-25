/** Il popup di un cliente: i suoi contratti, mese per mese, e cosa farne. */
import { CalendarSync, ListChecks, MoreHorizontal, Pencil, Plus, Send, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { CasellaMese } from "./CasellaMese";
import { PromessaPagamento } from "./PromessaPagamento";
import { StoricoSolleciti } from "./StoricoSolleciti";
import { CONTO_VUOTO, caselleMesi, giorniAllaScadenza, mesiAperti, sollecitabile, type ContoContratto, type EventoCliente, type IncassoRegistro, type Promessa } from "./contiServizi";
import { descrizioneModello, eur, giornoAnno, importoContratto, meseAnno, oggiLocale, testoScadenza, type ContrattoRiga, type Servizio } from "./formatoServizi";

const STATO: Record<string, { l: string; c: string }> = {
  attivo: { l: "Attivo", c: "text-emerald-700 dark:text-emerald-400" },
  pausa: { l: "In pausa", c: "text-orange-700 dark:text-orange-400" },
  cessato: { l: "Chiuso", c: "text-muted-foreground" },
};

export interface AzioniContratto<T> {
  onNuovoServizio: (contrattoId: string) => void;
  onModifica: (c: T) => void;
  onIncassi: (c: T) => void;
  onStato: (c: T, stato: "attivo" | "pausa") => void;
  onChiudi: (c: T) => void;
  onElimina: (c: T) => void;
  onRinnova: (c: T) => void;
}
export interface ClienteRegistro<T> { id: string; nome: string; righe: T[]; attivi: number; mancanti: number; alMese: number; /** giorni dalla fine del mese più vecchio non saldato */ ritardo: number; promessa: Promessa | null; sollecitato: string | null; daSollecitare: boolean; eventi: EventoCliente[]; /** la prima scadenza vicina o già passata */ scadenza: { contratto: T; data: string; giorni: number } | null; conto: ContoContratto }

interface Props<T extends ContrattoRiga> extends AzioniContratto<T> {
  cliente: ClienteRegistro<T> | null;
  onClose: () => void;
  mesi: string[];
  meseCorrente: string;
  incassi: Map<string, IncassoRegistro[]>;
  conti: Map<string, ContoContratto>;
  servizi: Map<string, Servizio>;
  onFatto: () => void;
  onSollecita: (clienteId: string) => void;
  onPiuMesi: (clienteId: string) => void;
}

export function SchedaClienteServizi<T extends ContrattoRiga>({ cliente, onClose, mesi, meseCorrente, incassi, conti, servizi, onFatto, onSollecita, onPiuMesi, onNuovoServizio, onModifica, onIncassi, onStato, onChiudi, onElimina, onRinnova }: Props<T>) {
  const mesiDaSaldare = cliente ? mesiAperti(cliente.righe, incassi, meseCorrente) : [];
  const aperti = mesiDaSaldare.length;
  const scoperti = mesiDaSaldare.flatMap((m) => (m.incasso ? [m.incasso] : []));
  const oggi = oggiLocale();
  return (
    <Dialog open={!!cliente} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90vh] gap-3 overflow-y-auto sm:max-w-2xl"
        // «Annulla» sul messaggio in basso non deve chiudere la scheda.
        onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.closest("[data-sonner-toaster]")) e.preventDefault(); }}>
        {cliente && <>
          <DialogHeader className="text-left">
            <DialogTitle className="pr-8">{cliente.nome}</DialogTitle>
            <DialogDescription>
              {cliente.alMese > 0 ? `${eur(cliente.alMese)} al mese · ` : ""}{eur(cliente.conto.incassatoTot)} incassati in tutto{cliente.mancanti > 0 ? ` · ${cliente.mancanti} ${cliente.mancanti === 1 ? "mese" : "mesi"} da registrare` : ""}
            </DialogDescription>
          </DialogHeader>
          {cliente.conto.daIncassare > 0 && (
            <p className="flex items-baseline justify-between rounded-lg bg-orange-100 px-3 py-1.5 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200">
              <span className="text-sm">Da incassare{cliente.conto.scopertoDa ? ` da ${meseAnno(cliente.conto.scopertoDa)}` : ""}{cliente.ritardo > 0 ? ` · ${cliente.ritardo} ${cliente.ritardo === 1 ? "giorno" : "giorni"} di ritardo` : ""}</span>
              <span className="text-base font-bold tabular-nums">{eur(cliente.conto.daIncassare)}</span>
            </p>
          )}
          {cliente.promessa && (
            <p className={cn("text-sm font-medium", cliente.promessa.mancata && "text-red-700 dark:text-red-300")}>
              {cliente.promessa.mancata ? "Aveva promesso di pagare il" : "Ha detto che paga il"} {giornoAnno(cliente.promessa.data)}{cliente.promessa.nota ? `: ${cliente.promessa.nota}` : ""}
            </p>
          )}
          {/* La promessa in corso è già scritta qui sopra. */}
          <StoricoSolleciti key={cliente.id} eventi={cliente.eventi.filter((e) => e.id !== cliente.promessa?.id)} />
          {(scoperti.length > 0 || aperti > 1) && (
            <div className="flex flex-wrap gap-2">
              {aperti > 1 && <Button size="sm" className="flex-1 max-sm:basis-full gap-1.5" onClick={() => onPiuMesi(cliente.id)}><ListChecks className="h-4 w-4" /> Incassa più mesi</Button>}
              {sollecitabile(cliente.conto.inRitardo, cliente.promessa) && <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={() => onSollecita(cliente.id)}><Send className="h-4 w-4" /> Sollecita</Button>}
              {scoperti.length > 0 && <PromessaPagamento contactId={cliente.id} eventi={cliente.eventi} promessa={cliente.promessa} scoperti={scoperti} onFatto={onFatto} />}
            </div>
          )}
          <div className="divide-y border-y">
            {cliente.righe.map((r) => {
              const s = STATO[r.stato];
              const linea = servizi.get(r.product_line_id);
              const conto = conti.get(r.id) ?? CONTO_VUOTO;
              const giorni = giorniAllaScadenza(r, oggi);
              // I primi sei mesi si mostrano solo se lì è successo qualcosa.
              const caselle = caselleMesi([r], incassi, mesi, meseCorrente);
              const visibili = caselle.slice(0, -6).every((c) => c.stato === "vuoto") ? caselle.slice(-6) : caselle;
              return (
                <section key={r.id} className="py-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: linea?.colore ?? "hsl(var(--chart-1))" }} />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-semibold">{linea?.nome ?? "Servizio non trovato"}</h3>
                      <p className="text-xs text-muted-foreground">
                        <span className={cn("font-medium", s?.c)}>{s?.l ?? r.stato}</span> · {descrizioneModello(r)}{r.data_inizio ? ` · dal ${meseAnno(r.data_inizio)}` : ""}{r.scadenza && r.stato !== "cessato" && <> · <span className={cn(giorni != null && "font-medium", giorni != null && (giorni < 0 ? "text-red-700 dark:text-red-300" : "text-orange-700 dark:text-orange-400"))}>{giorni != null ? testoScadenza(r.scadenza, giorni) : `${r.scadenza < oggi ? "scaduto" : "scade"} il ${giornoAnno(r.scadenza)}`}</span></>}{r.commerciale ? ` · venduto da ${r.commerciale}` : ""}
                      </p>
                      {r.note && <p className="mt-0.5 whitespace-pre-line text-xs text-muted-foreground">{r.note}</p>}
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{importoContratto(r)}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-6 gap-1">
                    {visibili.map((c) => (
                      <CasellaMese key={c.periodo} casella={c} nome={cliente.nome} meseCorrente={meseCorrente} servizi={servizi} onFatto={onFatto} onDettagli={onIncassi} conMese />
                    ))}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={() => onIncassi(r)}><Wallet className="h-3.5 w-3.5" /> <span className="max-sm:hidden">Registro incassi</span><span className="sm:hidden">Incassi</span></Button>
                    <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={() => onModifica(r)}><Pencil className="h-3.5 w-3.5" /> Modifica</Button>
                    {giorni != null && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-primary" onClick={() => onRinnova(r)}><CalendarSync className="h-3.5 w-3.5" /> <span>Rinnova<span className="max-sm:sr-only"> un anno</span></span></Button>}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="ml-auto h-8 w-8" aria-label="Altre azioni"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {r.stato === "attivo" && <DropdownMenuItem onSelect={() => onStato(r, "pausa")}>Metti in pausa</DropdownMenuItem>}
                        {r.stato !== "attivo" && <DropdownMenuItem onSelect={() => onStato(r, "attivo")}>{r.stato === "pausa" ? "Riattiva" : "Riapri"}</DropdownMenuItem>}
                        {r.stato !== "cessato" && <DropdownMenuItem onSelect={() => onChiudi(r)}>Chiudi il contratto…</DropdownMenuItem>}
                        {conto.registrati === 0 && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onElimina(r)}>Elimina…</DropdownMenuItem></>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </section>
              );
            })}
          </div>
          <Button variant="outline" className="w-full gap-2" onClick={() => onNuovoServizio(cliente.righe[0].id)}><Plus className="h-4 w-4" /> Aggiungi un servizio</Button>
        </>}
      </DialogContent>
    </Dialog>
  );
}
