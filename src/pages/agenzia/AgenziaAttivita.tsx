/** /agenzia/attivita — le cose da fare per ogni cliente, con scadenza e persona. Interne: il cliente non le vede. */
import { useMemo, useState } from "react";
import { Pencil, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AVVISO, Attesa, BENE, CAMPO, Errore, FILTRO, NessunCliente, Pillole, Riquadro, Tagliato, Testata, Vuoto } from "@/components/agenzia/comuni";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useAttivitaAgenzia, usePersoneAgenzia, useSchedeClienti, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { contestoDaSchede, daVerificareOggi } from "@/lib/agenzia/segnalazioni";
import { verificaAttivita } from "@/lib/agenzia/seguito";
import { useSEO } from "@/hooks/useSEO";
import { RIPETIZIONI, SEGNALAZIONE, gruppiAttivita, righeOltre, type AttivitaAgenzia } from "@/lib/agenzia/lavoro";
import { dataBreve, giornoIso, intervalloPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

interface Bozza { id: string | null; company_id: string; titolo: string; note: string; scadenza: string; ripete: AttivitaAgenzia["ripete"]; assegnata_a: string; persona: string | null; segnalazione?: string | null }
type Clienti = { company_id: string; azienda: string; referente_id: string | null }[];

function Modulo({ iniziale, clienti, chiudi }: { iniziale: Bozza; clienti: Clienti; chiudi: () => void }) {
  const persone = usePersoneAgenzia();
  const { scrivi, inCorso } = useScriviAgenzia();
  const [v, setV] = useState(iniziale);
  const [errore, setErrore] = useState("");
  const adatte = (persone.data ?? []).filter((p) => p.aziende.includes(v.company_id));
  const cambia = (x: Partial<Bozza>) => { setErrore(""); setV((p) => ({ ...p, ...x })); };
  async function invia() {
    if (!v.titolo.trim()) return setErrore("Scrivi cosa c’è da fare.");
    if (!v.company_id) return setErrore("Scegli il cliente.");
    if (v.ripete !== "mai" && !v.scadenza) return setErrore("Per ripeterla serve una scadenza da cui partire.");
    const argomenti = { p_id: v.id, p_azienda: v.company_id, p_titolo: v.titolo, p_note: v.note, p_scadenza: v.scadenza || null, p_ripete: v.ripete, p_assegnata: v.assegnata_a || null };
    // Con la segnalazione la stessa non nasce due volte; un database senza la proposta 20300119110000 la ignora.
    const r = !v.id && v.segnalazione ? await scrivi("agenzia_attivita_salva", { ...argomenti, p_segnalazione: v.segnalazione }, argomenti) : await scrivi("agenzia_attivita_salva", argomenti);
    if (r.ok) chiudi();
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void invia(); }} className="space-y-3">
      <label className="block space-y-1 text-sm"><span>Cosa c’è da fare</span><Input value={v.titolo} maxLength={200} onChange={(e) => cambia({ titolo: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm"><span>Cliente</span>
          <select className={cn(CAMPO, "w-full")} value={v.company_id} onChange={(e) => cambia({ company_id: e.target.value, assegnata_a: clienti.find((c) => c.company_id === e.target.value)?.referente_id ?? "", persona: null })}>
            <option value="">Scegli…</option>{clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.azienda}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span>Chi la fa</span>
          <select className={cn(CAMPO, "w-full")} value={v.assegnata_a} onChange={(e) => cambia({ assegnata_a: e.target.value })}>
            <option value="">Nessuno in particolare</option>
            {v.assegnata_a && !adatte.some((p) => p.id === v.assegnata_a) && <option value={v.assegnata_a}>{v.persona ?? "Chi segue il cliente"}</option>}
            {adatte.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.io ? " (tu)" : ""}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span>Entro il</span><Input type="date" value={v.scadenza} onChange={(e) => cambia({ scadenza: e.target.value })} /></label>
        <label className="space-y-1 text-sm"><span>Si ripete</span><select className={cn(CAMPO, "w-full")} value={v.ripete} onChange={(e) => cambia({ ripete: e.target.value as Bozza["ripete"] })}>{RIPETIZIONI.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></label>
      </div>
      <label className="block space-y-1 text-sm"><span>Appunti</span><Textarea rows={3} maxLength={4000} value={v.note} onChange={(e) => cambia({ note: e.target.value })} /></label>
      {errore && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{errore}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={chiudi}>Annulla</Button><Button type="submit" disabled={inCorso}>{inCorso ? "Salvo…" : "Salva"}</Button></DialogFooter>
    </form>
  );
}

export default function AgenziaAttivita() {
  useSEO({ title: "Attività dell’agenzia", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const fatte = leggi("vista") === "fatte", entroOggi = leggi("vista") === "entro-oggi", cliente = leggi("cliente"), persona = leggi("persona");
  const oggi = giornoIso(new Date());
  const { data, error, isPending, refetch } = useAttivitaAgenzia(fatte);
  const schede = useSchedeClienti(oggi), persone = usePersoneAgenzia();
  const { scrivi, inCorso } = useScriviAgenzia();
  const conferma = useConfirm();
  const [modifica, setModifica] = useState<Bozza | null>(null);
  const clienti = useMemo(() => schede.data ?? [], [schede.data]);
  // Il valore di oggi per le attività nate da una segnalazione: le stesse regole della panoramica, sul mese in corso.
  const mese = intervalloPeriodo("mese");
  const numeri = useClientiAgenzia(mese.dal, mese.al);
  const adesso = useMemo(() => {
    const visti = (numeri.data ?? []).filter((c) => c.livello === "completo");
    return { segnalazioni: daVerificareOggi(visti, contestoDaSchede(schede.data)), visti: new Set(visti.map((c) => c.company_id)) };
  }, [numeri.data, schede.data]);

  const referente = (id: string) => clienti.find((c) => c.company_id === id)?.referente_id ?? "";
  const vuota = (per: string, titolo: string, note = "", scadenza = "", segnalazione: string | null = null): Bozza => ({ id: null, company_id: per, titolo, note, scadenza, ripete: "mai", assegnata_a: referente(per), persona: null, segnalazione });
  // Da un lead o da una campagna si arriva col modulo già compilato: si apre quando si sa chi segue il cliente.
  const daLink = leggi("nuova") === "1" && schede.data ? vuota(clienti.some((c) => c.company_id === leggi("per")) ? leggi("per") : "", leggi("titolo"), leggi("note"), /^\d{4}-\d{2}-\d{2}$/.test(leggi("entro")) ? leggi("entro") : "", SEGNALAZIONE.test(leggi("seg")) ? leggi("seg") : null) : null;
  const bozza = modifica ?? daLink;
  const chiudi = () => { setModifica(null); if (leggi("nuova")) cambia({ nuova: "", per: "", titolo: "", note: "", entro: "", seg: "" }); };

  const scelte = (data ?? []).filter((a) => (!entroOggi || (a.scadenza !== null && a.scadenza <= oggi)) && (!cliente || a.company_id === cliente) && (!persona || (persona === "nessuno" ? !a.assegnata_a : a.assegnata_a === persona)));
  const gruppi = fatte ? (scelte.length ? [{ titolo: "Fatte", righe: scelte }] : []) : gruppiAttivita(scelte);

  async function segna(a: AttivitaAgenzia, fatta: boolean) {
    const r = await scrivi<string | null>("agenzia_attivita_segna", { p_id: a.id, p_fatta: fatta });
    if (!r.ok) return;
    toast.success(fatta ? "Fatta" : "Riaperta", {
      description: r.esito ? `La prossima è per il ${dataBreve(r.esito)}` : undefined,
      action: fatta ? { label: "Annulla", onClick: () => void scrivi("agenzia_attivita_segna", { p_id: a.id, p_fatta: false }) } : undefined,
    });
  }
  async function elimina(a: AttivitaAgenzia) {
    if (await conferma({ title: "Eliminare questa attività?", description: a.ripete === "mai" ? a.titolo : `${a.titolo}. Non si ripeterà più.`, confirmLabel: "Elimina", variant: "destructive" })) await scrivi("agenzia_attivita_elimina", { p_id: a.id });
  }

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Attività" nuovo={{ etichetta: "Nuova attività", disabled: clienti.length === 0, onClick: () => setModifica(vuota(cliente, "")) }} />
      <div className="flex flex-wrap items-center gap-2">
        <Pillole etichetta="Quali attività" scelta={fatte ? "fatte" : entroOggi ? "entro-oggi" : ""} onChange={(v) => cambia({ vista: v })} voci={[{ value: "", label: "Da fare" }, { value: "entro-oggi", label: "Oggi e arretrate" }, { value: "fatte", label: "Fatte" }]} />
        <select aria-label="Persona" className={FILTRO} value={persona} onChange={(e) => cambia({ persona: e.target.value })}><option value="">Tutte le persone</option>{(persone.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.io ? "Le mie" : p.nome}</option>)}<option value="nessuno">Non assegnate</option></select>
        <span className="text-xs text-muted-foreground">Restano fra voi: il cliente non le vede.</span>
      </div>
      {data && <Tagliato mostrate={data.length} totale={righeOltre(data)} cosa={fatte ? "attività fatte, le più recenti," : "attività aperte, dalla scadenza più vicina,"} nota="Filtra per persona per vedere le altre." />}
      {error ? <Errore errore={error} riprova={refetch} /> : isPending || schede.isPending ? <Attesa>Caricamento delle attività…</Attesa>
        : clienti.length === 0 && !schede.error ? <NessunCliente />
        : gruppi.length === 0 ? <div className="rounded-xl border bg-card"><Vuoto>{fatte ? "Nessuna attività fatta con questi filtri." : data.length === 0 ? "Niente da fare. Le attività si creano da qui, dai lead e dalle campagne." : "Niente da fare con questi filtri."}</Vuoto></div>
        : gruppi.map((g) => (
          <Riquadro key={g.titolo} titolo={g.titolo} conto={String(g.righe.length)} className={cn(g.titolo === "In ritardo" && "[&_h2]:text-red-700 dark:[&_h2]:text-red-300")}>
            <ul className="divide-y">{g.righe.map((a) => (
              <li key={a.id} className="flex items-start gap-3 p-3 sm:px-4">
                <label className="-m-2 grid size-9 shrink-0 cursor-pointer place-items-center"><input type="checkbox" className="size-5 accent-emerald-600" checked={a.fatta_il !== null} disabled={inCorso} aria-label={`${a.fatta_il ? "Riapri" : "Segna fatta"}: ${a.titolo}`} onChange={(e) => void segna(a, e.target.checked)} /></label>
                {!cliente && <LogoCliente nome={a.azienda} />}
                <div className="min-w-0 flex-1">
                  <p className={cn("break-words text-sm font-medium", a.fatta_il && "text-muted-foreground line-through")}>{a.titolo}</p>
                  <p className="break-words text-xs text-muted-foreground">{[a.azienda, a.persona ?? "non assegnata", a.fatta_il ? `fatta il ${dataBreve(giornoIso(new Date(a.fatta_il)))}` : a.scadenza ? `entro il ${dataBreve(a.scadenza)}` : null].filter(Boolean).join(" · ")}
                    {a.ripete !== "mai" && <span className="ml-1.5 inline-flex items-center gap-1"><Repeat aria-hidden="true" className="size-3" />{a.ripete === "mese" ? "ogni mese" : "ogni settimana"}</span>}</p>
                  {(() => {
                    const v = verificaAttivita(a, adesso.segnalazioni, adesso.visti);
                    return v && <dl className={cn("mt-1.5 grid gap-x-3 gap-y-0.5 rounded-md border-l-2 py-1 pl-2.5 text-xs sm:grid-cols-[auto_minmax(0,1fr)]", v.risolto ? "border-emerald-600" : "border-amber-500")}>
                      {v.allora && <><dt className="text-muted-foreground">Allora</dt><dd className="break-words">{v.allora}</dd></>}
                      <dt className="text-muted-foreground">Oggi</dt>
                      <dd className={cn("break-words", v.risolto ? BENE : AVVISO)}>{v.risolto ? "La segnalazione non scatta più: se è risolto, segnala l'attività come fatta" : v.oggi}</dd>
                    </dl>;
                  })()}
                  {a.note && <p className="mt-1 whitespace-pre-wrap break-words text-xs">{a.note}</p>}
                </div>
                <div className="flex shrink-0">
                  <Button size="icon" variant="ghost" className="size-9" aria-label={`Modifica: ${a.titolo}`} onClick={() => setModifica({ id: a.id, company_id: a.company_id, titolo: a.titolo, note: a.note ?? "", scadenza: a.scadenza ?? "", ripete: a.ripete, assegnata_a: a.assegnata_a ?? "", persona: a.persona })}><Pencil aria-hidden="true" className="size-4" /></Button>
                  <Button size="icon" variant="ghost" className="size-9" disabled={inCorso} aria-label={`Elimina: ${a.titolo}`} onClick={() => void elimina(a)}><Trash2 aria-hidden="true" className="size-4" /></Button>
                </div>
              </li>
            ))}</ul>
          </Riquadro>
        ))}
      <Dialog open={bozza !== null} onOpenChange={(o) => { if (!o) chiudi(); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{bozza?.id ? "Modifica attività" : "Nuova attività"}</DialogTitle><DialogDescription>La vede solo la tua agenzia. Non parte nessun messaggio.</DialogDescription></DialogHeader>
          {bozza && <Modulo key={bozza.id ?? `${bozza.company_id}-${bozza.titolo}`} iniziale={bozza} clienti={clienti} chiudi={chiudi} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
