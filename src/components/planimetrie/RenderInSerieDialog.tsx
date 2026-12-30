import {chiaveStanza,type coperturaRender} from "@/lib/planimetrie/render/copertura";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento.ts";
import { ControlloUsoBloccato } from "./ControlloPrimaDellUso";
import { QualitaRender } from "@/components/render/QualitaRender";
import { materialiDelProgetto, descrizionePavimento } from "../../../shared/planimetrie/materialiProgetto.ts";
/**
 * Render in serie (Planimetrie, seconda parte B3–B4): tutte le stanze con uno stile, oppure una
 * stanza con due o tre stili da confrontare. Si parte dalla vista 3D dentro ogni stanza, come
 * «Fai il render di questa stanza»; il costo in crediti si vede prima di partire.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IDEE_PRONTE } from "@/modules/render-stanza/lib/ideePronte";
import { chiaviRenderPianta } from "@/lib/planimetrie/render/renderDallaPianta";
import { avviaRenderStanza, lavoriDaFare, statoSessioni, type LavoroRender, type StatoLavoro } from "@/lib/planimetrie/render/renderInSerie";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MAX_IDEE = 3;
const IN_PARALLELO = 2;

interface Props {
  ricontrolla?: () => void;
  copertura?:ReturnType<typeof coperturaRender>|null;
  aperto: boolean;
  onChiudi: () => void;
  planimetriaId: string;
  versione: number;
  documento: Planimetria;
  livelloId: string;
  ambito: string;
  stanze: Array<{ id: string; nome: string; destinazione: string }>;
  /** Con più piani: tutte le stanze dell'edificio, col piano (per «Tutti i piani»). */
  stanzeEdificio?: Array<{ id: string; nome: string; destinazione: string; livelloId: string; piano: string }>;
  /** Aperto da una stanza: solo quella, con più stili. */
  soloStanza?: string | null;
}

interface Riga { avvio?: number; lavoro: LavoroRender; stato: StatoLavoro; sessione?: string; url?: string; errore?: string }

export function RenderInSerieDialog({ ricontrolla, copertura, aperto, onChiudi, planimetriaId, versione, documento, livelloId, ambito, stanze: stanzePiano, stanzeEdificio, soloStanza }: Props) {
  const tr = useT();
  const [tuttiIPiani, setTuttiIPiani] = useState(false);
  const edificio = !soloStanza && (stanzeEdificio?.length ?? 0) > stanzePiano.length;
  const stanze: Array<{ id: string; nome: string; destinazione: string; livelloId?: string; piano?: string }> = edificio && tuttiIPiani ? stanzeEdificio! : stanzePiano;
  const keyOf = (s:{livelloId?:string;id:string})=>chiaveStanza(s.livelloId??livelloId,s.id);
  const mancanti=stanze.filter(s=>!copertura?.attuali.has(keyOf(s))&&!copertura?.inCorso.has(keyOf(s)));
  const [pausa,setPausa]=useState(false);
  const [erroreStato,segnala]=useState(false);
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [ripeti, setRipeti] = useState(new Set<string>());
  const [tentativi, setTentativi] = useState(0);
  const [limite, setLimite] = useState("");
  const massimo = limite === "" ? Infinity : Number(limite);
  const entroLimite = (n: number) => !limite || (Number.isSafeInteger(massimo) && massimo > 0 && n <= massimo);
  const selezionate = stanze.filter(s => {
    const k = keyOf(s);
    return scelte.has(k) && !copertura?.inCorso.has(k) && (!copertura?.attuali.has(k) || ripeti.has(k));
  });
  const pronte = selezionate.filter(s => copertura?.attuali.has(keyOf(s))).length;
  const [idee, setIdee] = useState<string[]>([IDEE_PRONTE[0].id]);
  const [nota, setNota] = useState("");
  const [qualita, setQualita] = useState<"standard" | "alta">("alta");
  const comuni = materialiDelProgetto(documento, ambito);
  const [righe, setRighe] = useState<Riga[] | null>(null);
  const annullato = useRef(false);

  const inCorsoRef = useRef(false);
  const aperturaPrecedente = useRef(false);
  useEffect(() => {
    // riaperto mentre i render vanno ancora: si rivede l'avanzamento, non si riparte da capo
    if (!aperto) { aperturaPrecedente.current = false; return; }
    if (aperturaPrecedente.current) return;
    aperturaPrecedente.current = true;
    if (inCorsoRef.current) return;
    setRighe(null);
    setTentativi(0);
    segnala(false);
    annullato.current = false;
    setScelte(new Set(soloStanza ? [chiaveStanza(livelloId,soloStanza)] : stanzePiano.map(s=>chiaveStanza(livelloId,s.id))));
    setRipeti(new Set(soloStanza ? [chiaveStanza(livelloId, soloStanza)] : []));
    setIdee([IDEE_PRONTE[0].id]);
    setTuttiIPiani(false);
    setPausa(false);
  }, [aperto, soloStanza, stanzePiano, livelloId]);

  const crediti = useQuery({
    queryKey: ["render-credits", companyId],
    enabled: aperto && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("render_credits").select("balance, unlimited").eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      return (data as { balance: number; unlimited: boolean } | null) ?? { balance: 0, unlimited: false };
    },
  });

  const lavori = lavoriDaFare(selezionate, IDEE_PRONTE.filter(i => idee.includes(i.id)));
  const costo = lavori.length;
  const disponibili = (n: number) => !crediti.isError && !!crediti.data && (crediti.data.unlimited || crediti.data.balance >= n);
  const bastano = disponibili(costo) && entroLimite(costo);
  const falliti = (righe ?? []).filter(r => r.stato === "fallito" &&
    !copertura?.inCorso.has(chiaveStanza(r.lavoro.livelloId ?? livelloId, r.lavoro.localeId)));
  const inCorso = !!righe && righe.some((r) => r.stato === "in_coda" || r.stato === "preparo" || r.stato === "in_corso");
  useEffect(() => { inCorsoRef.current = inCorso; }, [inCorso]);

  // Controllo delle sessioni avviate finché non finiscono.
  useEffect(() => {
    if (!companyId || pausa || !righe?.some((r) => r.stato === "in_corso" && r.sessione)) return;
    let attivo=true;
    const t = setTimeout(async () => {
      if (righe.filter(r => r.stato === "in_corso").every(r => r.avvio && Date.now() - r.avvio >= 10 * 60_000)) {
        setPausa(true);
        return;
      }
      const ids = [...new Set(righe.filter((r) => r.stato === "in_corso" && r.sessione).map((r) => r.sessione!))];
      const stati = await statoSessioni(ids, companyId).catch((): null => null);
      if(!attivo)return;
      segnala(!stati||ids.some(id=>!stati.has(id)));
      if(!stati){setRighe(rs=>rs?[...rs]:rs);return;}
      setRighe((rs) => rs?.map((r) => {
        const s = r.sessione ? stati.get(r.sessione) : undefined;
        return s && s.stato !== "in_corso" ? { ...r, ...s } : r;
      }) ?? rs);
      if ([...stati.values()].some((s) => s.stato === "pronto" || s.stato === "fallito")) {
        queryClient.invalidateQueries({ queryKey: chiaviRenderPianta.dellaPianta(planimetriaId) });
        queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
      }
    }, 6000);
    return () => {attivo=false;clearTimeout(t)};
  }, [righe, planimetriaId, companyId, queryClient, pausa]);

  const parti = async (soloFalliti = false) => {
    if (inCorsoRef.current || !companyId || !user || !controlloPrimaDellUso(documento, "render").ok) return;
    annullato.current = false;
    const daAvviare = soloFalliti ? falliti.map((r) => r.lavoro) : lavori;
    if(copertura === null || !daAvviare.length || !disponibili(daAvviare.length) || !entroLimite(tentativi + daAvviare.length))return;
    inCorsoRef.current=true;
    const iniziali: Riga[] = daAvviare.map((lavoro) => ({ lavoro, stato: "in_coda" }));
    setRighe((rs) => soloFalliti ? rs?.map((r) => iniziali.find((n) => n.lavoro.chiave === r.lavoro.chiave) ?? r) ?? iniziali : iniziali);
    const aggiorna = (chiave: string, campi: Partial<Riga>) => setRighe((rs) => rs?.map((r) => (r.lavoro.chiave === chiave ? { ...r, ...campi } : r)) ?? rs);
    const coda = [...daAvviare];
    const ctx = { companyId, userId: user.id, planimetriaId, versione, documento, livelloId, ambito, nota, qualita_render: qualita };
    let creditiFiniti = false;
    const operaio = async () => {
      for (let l = coda.shift(); l; l = coda.shift()) {
        if (annullato.current) break;
        if (creditiFiniti) { aggiorna(l.chiave, { stato: "fallito", errore: creditiFiniti ? tr("Crediti finiti") : tr("Fermato") }); continue; }
        setTentativi(n=>n+1);
        aggiorna(l.chiave, { stato: "preparo" });
        try {
          const sessione = await avviaRenderStanza(ctx, l);
          aggiorna(l.chiave, { stato: "in_corso", sessione, avvio:Date.now() });
        } catch (e) {
          const msg = e instanceof Error ? e.message : tr("Non avviato");
          if (/crediti/i.test(msg)) creditiFiniti = true;
          aggiorna(l.chiave, { stato: "fallito", errore: msg });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(IN_PARALLELO, daAvviare.length) }, operaio));
    queryClient.invalidateQueries({ queryKey: ["render-credits", companyId] });
    if (creditiFiniti) toast.error(tr("Crediti render finiti: alcune stanze non sono partite."));
  };

  const scegliIdea = (id: string) => setIdee((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : xs.length >= MAX_IDEE ? xs : [...xs, id]));
  const fatti = righe?.filter((r) => r.stato === "pronto").length ?? 0;

  return (
    <Dialog open={aperto} onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><ControlloUsoBloccato documento={documento} uso="render" modifica={`/azienda/planimetrie/${planimetriaId}/modifica`} />
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" />{soloStanza ? tr("Più stili per questa stanza") : tr("Render di tutte le stanze")}</DialogTitle>
          <DialogDescription>
            {tr("Si parte dalla vista 3D dentro ogni stanza: misure, porte, finestre e arredi della pianta restano dove sono. Le tende si applicano alle finestre visibili nell'inquadratura. Ogni combinazione di stanza e stile costa un credito. Verifica il risultato con la pianta.")}
          </DialogDescription>
        </DialogHeader>

        {!righe ? (
          <div className="space-y-5">
            <QualitaRender value={qualita} onChange={setQualita} />
            {(comuni.pavimento || comuni.infissi) && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">{tr("Tutte le stanze seguiranno i materiali comuni del progetto.")}{comuni.pavimento ? ` ${tr("Pavimento: {pavimento}.", { pavimento: String(descrizionePavimento(comuni.pavimento) ?? "") })}` : ""} {tr("Gli stili selezionati mantengono queste scelte.")}</p>}
            {!soloStanza && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-sm font-semibold">{tr("Stanze")}</Label>
                  {edificio && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox checked={tuttiIPiani} onCheckedChange={(v) => { const tutti = !!v; setTuttiIPiani(tutti); setRipeti(new Set()); setScelte(new Set((tutti ? stanzeEdificio! : stanzePiano).map(keyOf))); }} />
                      {tr("Tutti i piani ({n} stanze)", { n: stanzeEdificio!.length })}
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={()=>{setRipeti(new Set(copertura?.attuali.keys())); setScelte(new Set(stanze.filter(s=>!copertura?.inCorso.has(keyOf(s))).map(keyOf)));}}>Tutte</Button>
                  {copertura&&<Button type="button" size="sm" variant="outline" disabled={!mancanti.length} onClick={()=>{setRipeti(new Set()); setScelte(new Set(mancanti.map(keyOf)));}}>Solo mancanti ({mancanti.length})</Button>}
                  <Button type="button" size="sm" variant="ghost" onClick={()=>setScelte(new Set())}>Nessuna</Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {stanze.map((s) => (
                    <label key={keyOf(s)} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                      <Checkbox disabled={copertura?.inCorso.has(keyOf(s))} checked={selezionate.includes(s)} onCheckedChange={(v) => {
                        const k = keyOf(s);
                        const next = new Set(scelte);
                        const confermate = new Set(ripeti);
                        if (v) next.add(k); else next.delete(k);
                        if (v && copertura?.attuali.has(k)) confermate.add(k); else confermate.delete(k);
                        setScelte(next);
                        setRipeti(confermate);
                      }} />
                      <span className="truncate">{s.nome}{s.piano && <span className="text-xs text-muted-foreground"> · {s.piano}</span>}{copertura?.inCorso.has(keyOf(s))?" · In corso":copertura?.attuali.has(keyOf(s))?" · Pronta":""}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">{tr("Stile")} {soloStanza ? tr("(fino a {MAX_IDEE}, da confrontare)", { MAX_IDEE: String(MAX_IDEE ?? "") }) : tr("— uno per tutta la casa, o fino a {MAX_IDEE} per confrontarli", { MAX_IDEE: String(MAX_IDEE ?? "") })}</Label>
              <Button type="button" size="sm" variant="outline" onClick={()=>setIdee(["scandinavo_caldo","japandi","industriale"])}>
                Confronta tre stili
              </Button>
              <p className="text-xs" role="status">{selezionate.length} ambienti · {idee.length} stili · {costo} render previsti</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {IDEE_PRONTE.filter((i) => !i.stanze).map((idea) => {
                  const on = idee.includes(idea.id);
                  return (
                    <button key={idea.id} type="button" aria-pressed={on} onClick={() => scegliIdea(idea.id)}
                      className={`rounded-lg border p-2.5 text-left transition-all ${on ? "border-orange-500 bg-orange-50 ring-1 ring-orange-500 dark:bg-orange-500/10" : "hover:border-orange-300"}`}>
                      <div className="mb-1.5 flex h-5 overflow-hidden rounded">{idea.tavolozza.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}</div>
                      <p className="text-xs font-semibold">{idea.nome}</p>
                      <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">{idea.descrizione}</p>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="serie-nota" className="text-xs">{tr("Qualcosa da aggiungere per tutte (facoltativo)")}</Label>
              <Textarea id="serie-nota" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={tr("Es. luce del tramonto, piante verdi, nessuna persona")} className="text-xs" />
            </div>
            <label className="flex items-center justify-between gap-2 text-sm">
              {tr("Limite crediti per questa serie")}
              <input type="number" min="1" step="1" placeholder={tr("Facoltativo")} className="w-32 rounded-md border p-2" value={limite} onChange={e=>setLimite(e.target.value)}/>
            </label>
            <div aria-live="polite" className={`rounded-lg border p-3 text-sm ${bastano ? "bg-muted/40" : "border-orange-300 bg-orange-50"}`}>
              <strong>{tr("{costo} render", { costo: String(costo ?? "") })}</strong> = {tr(costo === 1 ? "{n} credito" : "{n} crediti", { n: costo })}
              {crediti.data && !crediti.data.unlimited && <>{" "}{tr("· ne hai {balance}", { balance: String(crediti.data.balance ?? "") })}</>}
              {pronte > 0 && <p>{tr("Stanze già renderizzate in questa versione")} · {pronte}. {tr("Le nuove immagini consumano altri crediti.")}</p>}
              {soloStanza && copertura?.inCorso.has(chiaveStanza(livelloId,soloStanza)) && <p>{tr("Render già in corso. Attendi il risultato.")}</p>}
              {!entroLimite(costo) && <p>{tr("Scegli meno stanze o stili, oppure imposta un limite intero sufficiente.")}</p>}
              {crediti.data && !crediti.isError && !disponibili(costo) && <> · <Link to="/azienda/impostazioni/abbonamento?tab=portafoglio" className="underline">{tr("ricarica")}</Link> {tr("o scegli meno stanze")}</>}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{tr("{fatti} di {n} pronti. Puoi chiudere questa finestra: i render vanno avanti e finiscono tra i render della pianta.", { fatti: String(fatti ?? ""), n: righe.length })}</p>
            <progress aria-label="Render terminati" className="w-full accent-primary" max={righe.length} value={righe.filter(r=>r.stato==="pronto"||r.stato==="fallito"||r.stato==="fermato").length}/>
            {pausa && <div role="status" className="space-y-2 text-sm text-orange-800">
              <p>{tr("Esito ancora incerto dopo 10 minuti. Puoi controllare le stesse sessioni senza richiedere nuovi render.")}</p>
              <Button variant="outline" onClick={()=>{setRighe(rs=>rs?.map(r=>r.stato==="in_corso"?{...r,avvio:Date.now()}:r)??null); setPausa(false);}}>{tr("Riprendi controllo")}</Button>
            </div>}
            {!pausa && erroreStato&&<p role="status" className="text-sm text-orange-800">Aggiornamento non disponibile. Riprovo automaticamente senza avviare altri render.</p>}
            <ul className="divide-y rounded-lg border">
              {righe.map((r) => (
                <li key={r.lavoro.chiave} className="flex items-center gap-3 p-2 text-sm">
                  {r.url ? <a href={`/azienda/render/stanza/gallery/${r.sessione}`} aria-label={tr("Apri render di {localeNome}", { localeNome: String(r.lavoro.localeNome ?? "") })}><img src={r.url} alt={tr("Render di {localeNome}", { localeNome: String(r.lavoro.localeNome ?? "") })} className="h-12 w-16 rounded object-cover" /></a> : <div className="h-12 w-16 rounded bg-muted" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{r.lavoro.localeNome}</p>
                    <p className="truncate text-xs text-muted-foreground">{r.lavoro.idea.nome}</p>
                  </div>
                  {r.stato === "fermato" ? <span className="text-xs">{tr("Fermato prima dell’avvio")}</span>
                    : r.stato === "pronto" ? <CheckCircle2 className="h-5 w-5 text-green-600" />
                    : r.stato === "fallito" ? <span className="flex items-center gap-1 text-xs text-destructive"><XCircle className="h-4 w-4" />{r.errore}</span>
                    : <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{r.stato === "in_coda" ? tr("in coda") : r.stato === "preparo" ? tr("preparo la vista") : pausa ? tr("esito da verificare") : tr("l'AI lavora")}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {copertura === null && <p role="status">{tr("Prima di partire occorre verificare la galleria.")} {ricontrolla && <Button variant="outline" onClick={ricontrolla}>{tr("Ricontrolla galleria")}</Button>}</p>}
        {!inCorso && falliti.length > 0 && !entroLimite(tentativi+falliti.length) && <p role="status">{tr("Riprovare supererebbe il limite della serie. Verifica gli esiti e avvia una nuova serie se necessario.")}</p>}
        {crediti.isError && <p role="alert">{tr("Saldo non disponibile.")} <Button variant="outline" onClick={()=>void crediti.refetch()}>{tr("Ricontrolla saldo")}</Button></p>}
        <DialogFooter>
          {!righe ? (
            <Button className="gap-2 bg-primary hover:bg-primary/90" disabled={copertura === null || !lavori.length || !bastano || !companyId || !user || !controlloPrimaDellUso(documento,"render").ok} onClick={() => void parti()}>
              <Sparkles className="h-4 w-4" />{tr("Fai {costo} render", { costo })}
            </Button>
          ) : (
            <>
              {righe.some(r=>r.stato==="in_coda") && <Button variant="outline" onClick={()=>{
                annullato.current=true;
                setRighe(rs=>rs?.map(r=>r.stato==="in_coda"?{...r,stato:"fermato"}:r)??null);
              }}>{tr("Ferma solo quelli in coda")}</Button>}
              <Button variant="outline" onClick={onChiudi}>{inCorso ? tr("Chiudi (continuano da soli)") : tr("Chiudi")}</Button>{!inCorso && falliti.length > 0 && <Button disabled={copertura === null || !disponibili(falliti.length)||!entroLimite(tentativi+falliti.length)} onClick={() => void parti(true)}>{tr("Riprova solo i render non riusciti")}</Button>}</>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
