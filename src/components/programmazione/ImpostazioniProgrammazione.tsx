import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { RegoleNotificheProgrammazione } from "@/components/programmazione/RegoleNotificheProgrammazione";
import { Bell, BellRing, CalendarClock, Check, FlaskConical, Mail, MessageCircle, Monitor, Plus, Settings2, Smartphone, UserCog, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useProgrammazioneImpostazioni, type CanalePromemoria, type PromemoriaProgrammazione, type RuoloProgrammazione, type ConfigurazioneProgrammazione } from "@/hooks/useProgrammazioneImpostazioni";

const ETICHETTE: Record<CanalePromemoria, string> = { in_app: "Nel gestionale", push: "Notifica sul dispositivo", email: "Email", whatsapp: "WhatsApp" };
const ICONE: Record<CanalePromemoria, typeof Bell> = { in_app: Monitor, push: Smartphone, email: Mail, whatsapp: MessageCircle };
const GIORNI = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const SEZIONI = [
  { id: "promemoria", nome: "Promemoria", icona: CalendarClock },
  { id: "avvisi", nome: "Avvisi sulle modifiche", icona: BellRing },
  { id: "ruoli", nome: "Ruoli", icona: UserCog },
  { id: "per-me", nome: "Le tue notifiche", icona: UserRound },
] as const;

type Apertura = { aperto?: boolean; onAperto?: (aperto: boolean) => void };

/** Con `onAperto` la finestra la apre la pagina (voce di menu); senza, mostra il suo pulsante. */
export function ImpostazioniProgrammazione(p: Apertura = {}) {
  const companyId = useEffectiveCompanyId();
  return <ImpostazioniPerAzienda key={companyId ?? "nessuna-azienda"} {...p} />;
}

function ImpostazioniPerAzienda({ aperto, onAperto }: Apertura) {
  const [suo, setSuo] = useState(false);
  const open = aperto ?? suo, setOpen = onAperto ?? setSuo;
  const dati = useProgrammazioneImpostazioni(open);
  const cfg = dati.query.data;
  return <>
    {!onAperto && <Button variant="outline" size="icon" aria-label="Impostazioni" title="Impostazioni della programmazione" className="h-8 w-8" onClick={() => setOpen(true)}><Settings2 className="h-4 w-4" aria-hidden="true" /></Button>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-5 py-4 text-left">
          <DialogTitle>Impostazioni della programmazione</DialogTitle>
          <DialogDescription>Chi riceve cosa, quando e su quale canale. I permessi aziendali e sui soldi restano quelli già assegnati.</DialogDescription>
        </DialogHeader>
        {dati.query.isLoading && <p className="p-5 text-sm text-muted-foreground">Caricamento…</p>}
        {dati.query.isError && <div role="alert" className="space-y-2 p-5"><p>Impostazioni non disponibili: verifica il servizio e i permessi, poi riprova.</p><Button variant="outline" onClick={() => void dati.query.refetch()}>Riprova</Button></div>}
        {cfg && <FormImpostazioni key={`${dati.companyId}:${cfg.versione}`} cfg={cfg} dati={dati} />}
      </DialogContent>
    </Dialog>
  </>;
}

function Sezione({ id, visibile, titolo, sottotitolo, icona: Icona, children, azione }: { id: string; visibile: boolean; titolo: string; sottotitolo: string; icona: typeof Bell; children: ReactNode; azione?: ReactNode }) {
  // Le sezioni nascoste restano montate: le modifiche non salvate non si perdono cambiando sezione.
  return <section id={`imp-${id}`} className={cn("rounded-xl border bg-card p-4", !visibile && "hidden")}>
    <div className="mb-3 flex items-start gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icona className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1"><h3 className="font-semibold leading-tight">{titolo}</h3><p className="text-xs text-muted-foreground">{sottotitolo}</p></div>
      {azione}
    </div>
    {children}
  </section>;
}

function Scelta<T extends string>({ valore, opzioni, onChange, disabled, etichetta }: { valore: T; opzioni: { id: T; nome: string; nota?: string }[]; onChange: (v: T) => void; disabled?: boolean; etichetta: string }) {
  return <div role="radiogroup" aria-label={etichetta} className="grid gap-2 sm:grid-cols-2">
    {opzioni.map(o => <button key={o.id} type="button" role="radio" aria-checked={valore === o.id} disabled={disabled} onClick={() => onChange(o.id)}
      className={cn("rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:opacity-60", valore === o.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50")}>
      <span className="flex items-center gap-1.5 font-medium">{valore === o.id && <Check className="h-3.5 w-3.5 text-primary" />}{o.nome}</span>
      {o.nota && <span className="block text-xs text-muted-foreground">{o.nota}</span>}
    </button>)}
  </div>;
}

function descriviGiorni(giorni: number[]) {
  const s = [...giorni].sort();
  if (s.length === 7) return "tutti i giorni";
  if (s.join() === "1,2,3,4,5") return "dal lunedì al venerdì";
  if (s.join() === "1,2,3,4,5,6") return "dal lunedì al sabato";
  if (!s.length) return "nessun giorno";
  return s.map(g => GIORNI[g - 1]).join(", ");
}

function FormImpostazioni({ cfg, dati }: { cfg: ConfigurazioneProgrammazione; dati: ReturnType<typeof useProgrammazioneImpostazioni> }) {
  const [ruoli, setRuoli] = useState<RuoloProgrammazione[]>(() => cfg.ruoli.filter(r => r.id.startsWith("azienda:")));
  const [eventi, setEventi] = useState(cfg.eventi);
  const [prom, setProm] = useState<PromemoriaProgrammazione>(cfg.promemoria);
  const [miei, setMiei] = useState<CanalePromemoria[]>(cfg.preferenze.canali);
  const [attiva, setAttiva] = useState<string>("promemoria");
  const corpo = useRef<HTMLDivElement>(null);
  const iniziale = useMemo(() => JSON.stringify({ r: cfg.ruoli.filter(r => r.id.startsWith("azienda:")), e: cfg.eventi, p: cfg.promemoria }), [cfg]);
  const sporco = JSON.stringify({ r: ruoli, e: eventi, p: prom }) !== iniziale;
  const mieiSporchi = [...miei].sort().join() !== [...cfg.preferenze.canali].sort().join();
  const ro = !cfg.modificabile;
  const errore = (e: unknown) => toast.error(e instanceof Error ? e.message : "Non riesco a salvare le impostazioni.");
  const modifica = (id: string, patch: Partial<RuoloProgrammazione>) => setRuoli(rows => rows.map(r => r.id === id ? { ...r, ...patch } : r));
  const baseRuoli = cfg.ruoli.filter(x => !x.id.startsWith("azienda:"));
  const vai = (id: string) => { setAttiva(id); corpo.current?.scrollTo?.({ top: 0 }); };
  const pillole = useRef<HTMLElement>(null);
  // Da telefono la pillola attiva resta in vista nella striscia orizzontale.
  useEffect(() => { pillole.current?.querySelector<HTMLElement>(`[data-sezione="${attiva}"]`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [attiva]);
  // Come sta ogni sezione, scritto nell'indice: si capisce senza aprirla.
  const stato: Record<string, string> = {
    promemoria: prom.attivo ? `Acceso · ${prom.ora}` : "Spento",
    avvisi: !cfg.eventi_disponibili ? "Non disponibili" : eventi.modalita === "automatico" ? "Invio automatico" : "Solo simulazione",
    ruoli: ruoli.length ? `${ruoli.length} ${ruoli.length === 1 ? "tuo" : "tuoi"}` : "Solo quelli di base",
    "per-me": miei.map(c => ETICHETTE[c]).join(", ") || "Nessun canale",
  };
  const modificata: Record<string, boolean> = {
    promemoria: JSON.stringify(prom) !== JSON.stringify(cfg.promemoria),
    avvisi: JSON.stringify(eventi) !== JSON.stringify(cfg.eventi),
    ruoli: JSON.stringify(ruoli) !== JSON.stringify(cfg.ruoli.filter(r => r.id.startsWith("azienda:"))),
    "per-me": mieiSporchi,
  };
  const toggleGiorno = (g: number) => setProm(p => ({ ...p, giorni: p.giorni.includes(g) ? p.giorni.filter(x => x !== g) : [...p.giorni, g].sort() }));
  const canaliScelti = prom.canali.map(c => ETICHETTE[c]).join(", ") || "nessun canale";
  const salva = () => dati.salva.mutate({ ruoli, promemoria: prom, ...(cfg.eventi_disponibili ? { eventi } : {}), versione: cfg.versione }, { onSuccess: () => toast.success("Impostazioni salvate"), onError: errore });

  return <div className="flex min-h-0 flex-1 flex-col">
    <nav ref={pillole} aria-label="Sezioni" className="flex gap-1 overflow-x-auto border-b px-3 py-2 md:hidden">
      {SEZIONI.map(s => <button key={s.id} type="button" data-sezione={s.id} onClick={() => vai(s.id)} aria-current={attiva === s.id ? "true" : undefined} className={cn("shrink-0 rounded-full px-3 py-1 text-xs", attiva === s.id ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "bg-muted")}>{s.nome}</button>)}
    </nav>
    <div className="grid min-h-0 flex-1 md:grid-cols-[190px_minmax(0,1fr)]">
      <nav aria-label="Sezioni" className="hidden space-y-1 border-r bg-muted/30 p-3 md:block">
        {SEZIONI.map(s => <button key={s.id} type="button" onClick={() => vai(s.id)} aria-current={attiva === s.id ? "true" : undefined} className={cn("flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left", attiva === s.id ? "bg-background shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-background/60")}>
          <s.icona className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1"><span className={cn("block text-sm", attiva === s.id && "font-medium text-foreground")}>{s.nome}</span><span className="block truncate text-[11px] text-muted-foreground">{stato[s.id]}</span></span>
          {modificata[s.id] && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-500" title="Modifiche non salvate" aria-label="Modifiche non salvate" />}
        </button>)}
        {ro && <p className="px-2.5 pt-3 text-xs text-muted-foreground">Sola lettura: le impostazioni aziendali le cambia chi gestisce la programmazione.</p>}
      </nav>
      <div ref={corpo} className="min-h-0 overflow-y-auto p-4">
        <Sezione visibile={attiva === "promemoria"} id="promemoria" titolo="Promemoria periodico" sottotitolo="Un messaggio a orario fisso a chi è nel programma." icona={CalendarClock}
          azione={<label className="flex items-center gap-2 text-sm"><span className="hidden sm:inline">{prom.attivo ? "Acceso" : "Spento"}</span><Switch aria-label="Prepara i promemoria della programmazione pubblicata" checked={prom.attivo} disabled={ro} onCheckedChange={v => setProm({ ...prom, attivo: v })} /></label>}>
          <div className={cn("space-y-4", !prom.attivo && "opacity-60")}>
            <div className="space-y-1.5"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Cosa mandare</p>
              <Scelta etichetta="Tipo di promemoria" disabled={ro} valore={prom.tipo} onChange={v => setProm({ ...prom, tipo: v })} opzioni={[
                { id: "domani", nome: "Il programma di domani", nota: "Dove andare, con chi e a che ora." },
                { id: "rapportino_mancante", nome: "Rapportino mancante", nota: "A chi oggi non l’ha ancora mandato." },
              ]} /></div>
            <div className="space-y-1.5"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Quando</p>
              <div className="flex flex-wrap items-center gap-2">
                <input type="time" aria-label="Orario promemoria" className="h-9 rounded-md border bg-background px-2 text-sm" disabled={ro} value={prom.ora} onChange={e => setProm({ ...prom, ora: e.target.value })} />
                <div className="flex gap-1">{GIORNI.map((g, i) => <button key={g} type="button" aria-pressed={prom.giorni.includes(i + 1)} aria-label={g} disabled={ro} onClick={() => toggleGiorno(i + 1)}
                  className={cn("h-9 w-10 rounded-md border text-xs font-medium", prom.giorni.includes(i + 1) ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : "bg-background text-muted-foreground")}>{g}</button>)}</div>
                {!ro && <div className="flex gap-1 text-xs"><button type="button" className="rounded px-2 py-1 text-primary hover:bg-primary/5" onClick={() => setProm({ ...prom, giorni: [1, 2, 3, 4, 5] })}>Lun–Ven</button><button type="button" className="rounded px-2 py-1 text-primary hover:bg-primary/5" onClick={() => setProm({ ...prom, giorni: [1, 2, 3, 4, 5, 6] })}>Lun–Sab</button></div>}
              </div></div>
            <div className="space-y-1.5"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Su quali canali</p>
              <div className="grid gap-2 sm:grid-cols-2">{cfg.connettori.map(c => {
                const Icona = ICONE[c.id]; const on = prom.canali.includes(c.id); const bloccato = ro || (!c.disponibile && !on);
                return <div key={c.id} className={cn("rounded-lg border p-2.5", on && "border-primary/50 bg-primary/5", !c.disponibile && "border-dashed")}>
                  <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                    <input type="checkbox" className="mt-1" aria-label={`${ETICHETTE[c.id]}${c.motivo && !c.disponibile ? ` — ${c.motivo}` : " (promemoria)"}`} disabled={bloccato} checked={on}
                      onChange={e => setProm({ ...prom, canali: e.target.checked ? [...prom.canali, c.id] : prom.canali.filter(x => x !== c.id) })} />
                    <Icona className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0"><span className="font-medium">{ETICHETTE[c.id]}</span>
                      <span className={cn("block text-xs", c.disponibile ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{c.disponibile ? "Pronto" : c.motivo || "Da collegare"}</span></span>
                  </label>
                  {on && c.opzioni.length > 0 && <select aria-label={`Mittente ${c.id}`} className="mt-2 h-9 w-full rounded-md border bg-background px-2 text-sm" disabled={ro}
                    value={(c.id === "email" ? prom.email_connessione : prom.whatsapp_numero) ?? ""}
                    onChange={e => setProm({ ...prom, ...(c.id === "email" ? { email_connessione: e.target.value || null } : { whatsapp_numero: e.target.value || null }) })}>
                    <option value="">Scegli il mittente</option>{c.opzioni.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>}
                </div>;
              })}</div></div>
            <div className="space-y-1.5"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Prova o invio vero</p>
              <Scelta etichetta="Modalità promemoria" disabled={ro} valore={prom.modalita} onChange={v => setProm({ ...prom, modalita: v })} opzioni={[
                { id: "simulazione", nome: "Solo prova", nota: "Calcola chi lo riceverebbe, non manda niente." },
                { id: "automatico", nome: "Invio automatico", nota: "Parte da solo nei giorni e all’ora scelti." },
              ]} /></div>
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <p><strong>In pratica:</strong> {prom.attivo ? <>{descriviGiorni(prom.giorni)} alle {prom.ora}, {prom.tipo === "domani" ? "chi è nel programma di domani riceve dove andare" : "chi non ha ancora mandato il rapportino riceve un sollecito"} su {canaliScelti}{prom.modalita === "simulazione" ? " — per ora solo in prova." : "."}</> : "promemoria spento, non parte niente."}</p>
              <p className="mt-1 text-xs text-muted-foreground">Vale solo per i giorni pubblicati. Un incarico continuativo non conta come presenza del giorno. WhatsApp fuori dalle 24 ore usa un modello Meta approvato.</p>
              {cfg.modificabile && <Button variant="outline" size="sm" className="mt-2" disabled={dati.simula.isPending} onClick={() => dati.simula.mutate(undefined, { onError: errore })}><FlaskConical className="mr-1.5 h-3.5 w-3.5" />Simula promemoria salvato</Button>}
              {dati.simula.data && <p role="status" className="mt-2 text-sm">{dati.simula.data.dovuto ? `${dati.simula.data.messaggi.length} persone riceverebbero un promemoria.` : "Fuori dall’orario o dai giorni configurati, oppure promemoria disattivato."} Nessuna notifica è stata creata o inviata.</p>}
            </div>
          </div>
        </Sezione>

        <Sezione visibile={attiva === "avvisi"} id="avvisi" titolo="Avvisi sulle modifiche" sottotitolo="Quando pubblichi o cambi il programma, chi è coinvolto lo sa subito." icona={BellRing}
          azione={cfg.eventi_disponibili && cfg.modificabile ? <Button variant="ghost" size="sm" disabled={dati.simulaEventi.isPending} onClick={() => dati.simulaEventi.mutate(undefined, { onError: errore })}><FlaskConical className="mr-1.5 h-3.5 w-3.5" /><span className="sr-only sm:not-sr-only">Simula regole evento salvate</span></Button> : undefined}>
          <RegoleNotificheProgrammazione config={cfg} valore={eventi} onChange={setEventi} />
          {cfg.eventi_disponibili && dati.simulaEventi.data && <p role="status" className="mt-2 text-sm">{dati.simulaEventi.data.messaggi.length} notifiche avrebbero canali aggiuntivi. Nessun messaggio è stato inviato.</p>}
        </Sezione>

        <Sezione visibile={attiva === "ruoli"} id="ruoli" titolo="Ruoli della tua azienda" sottotitolo="Nomi tuoi (es. «Gruista») che si comportano come un ruolo di base." icona={UserCog}
          azione={cfg.modificabile ? <Button variant="outline" size="sm" onClick={() => setRuoli(rows => [...rows, { id: `azienda:${crypto.randomUUID()}`, nome: "Nuovo ruolo", base: "operaio", attivo: true }])}><Plus className="mr-1.5 h-3.5 w-3.5" />Aggiungi ruolo</Button> : undefined}>
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs"><span className="text-muted-foreground">Di base:</span>{baseRuoli.map(r => <span key={r.id} className="rounded-full bg-muted px-2 py-0.5">{r.nome}</span>)}</div>
          {!ruoli.length && <p className="rounded-lg border border-dashed p-3 text-center text-sm text-muted-foreground">Nessun ruolo personalizzato. Bastano quelli di base nella maggior parte dei casi.</p>}
          <div className="space-y-2">{ruoli.map(r => <div key={r.id} className={cn("grid items-center gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1fr_auto]", !r.attivo && "opacity-60")}>
            <Input aria-label={`Nome ruolo ${r.id}`} value={r.nome} disabled={ro} onChange={e => modifica(r.id, { nome: e.target.value })} />
            <label className="flex items-center gap-2 text-xs text-muted-foreground"><span className="shrink-0">come</span><select aria-label={`Funzione del ruolo ${r.id}`} className="h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground" disabled={ro} value={r.base} onChange={e => modifica(r.id, { base: e.target.value })}>{baseRuoli.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
            <label className="flex items-center gap-2 text-sm"><Switch aria-label={`Ruolo ${r.nome} attivo`} checked={r.attivo} disabled={ro} onCheckedChange={v => modifica(r.id, { attivo: v })} />Attivo</label>
          </div>)}</div>
          <p className="mt-2 text-xs text-muted-foreground">Dopo il primo utilizzo un ruolo si può rinominare o spegnere, non cancellare: lo storico resta.</p>
        </Sezione>

        <Sezione visibile={attiva === "per-me"} id="per-me" titolo="Le tue notifiche" sottotitolo="Solo per te: dove vuoi ricevere i promemoria. Togli tutto per non riceverli." icona={UserRound}
          azione={<Button variant={mieiSporchi ? "default" : "outline"} size="sm" disabled={dati.preferenze.isPending} onClick={() => dati.preferenze.mutate(miei, { onSuccess: () => toast.success("Preferenze aggiornate"), onError: errore })}>Salva le tue preferenze</Button>}>
          <div className="flex flex-wrap gap-2">{cfg.connettori.map(c => {
            const Icona = ICONE[c.id]; const on = miei.includes(c.id);
            return <label key={c.id} className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm", on && "border-primary bg-primary/5")}>
              <input type="checkbox" disabled={!(c.ricezione_disponibile ?? c.disponibile) && !on} checked={on} onChange={e => setMiei(e.target.checked ? [...miei, c.id] : miei.filter(x => x !== c.id))} />
              <Icona className="h-3.5 w-3.5 text-muted-foreground" />{ETICHETTE[c.id]}</label>;
          })}</div>
          <p className="mt-2 text-xs text-muted-foreground">Ricevi soltanto i canali consentiti anche dall’azienda.</p>
        </Sezione>
      </div>
    </div>
    {cfg.modificabile && <div className="flex items-center justify-between gap-2 border-t bg-background px-4 py-3">
      <span className={cn("text-xs", sporco ? "font-medium text-orange-700 dark:text-orange-400" : "text-muted-foreground")}>{sporco ? "Modifiche non salvate" : "Tutto salvato"}</span>
      <Button disabled={dati.salva.isPending} onClick={salva}>Salva impostazioni</Button>
    </div>}
  </div>;
}
