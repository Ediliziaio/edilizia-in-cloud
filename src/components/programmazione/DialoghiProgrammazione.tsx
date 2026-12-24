/**
 * Le finestre della Programmazione (26/11/2026): «Riempi i buchi»,
 * «Messaggi per chi non ha l'app», «Porta a domani» e la stampa.
 */
import { useState } from "react";
import { Copy, Crown, Download, FileText, MessageCircle, Printer, Send, Truck, Users } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { dataCivileValida } from "@/lib/programmazione/assegnazioni";
import { testoUscite } from "@/lib/programmazione/copie";
import {
  agendaPersone, giornoBreve, ordina, testoProgramma, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno, type Suggerimento,
} from "@/lib/programmazione/giornata";
import { InvioWhatsApp } from "@/components/programmazione/InvioWhatsApp";
import { numeroWhatsApp } from "@/lib/programmazione/invioWhatsApp";
import { conCoseDaFare, messaggiCapisquadra, messaggiPersonali, righeRiepilogoGiornata, senzaCaposquadra, testoGruppoWhatsApp, testoRiepilogoGiornata, type CoseDaFareGiornata, type DatiRiepilogoGiornata } from "@/lib/programmazione/riepilogoGiornata";

async function copiaTesto(testo: string) {
  try {
    await navigator.clipboard.writeText(testo);
    toast.success("Testo copiato");
  } catch {
    toast.error("Non riesco a copiare il testo", { description: "Selezionalo nell’anteprima e copialo manualmente." });
  }
}

/** Preview of the current authorized day; sharing stays an explicit user action. */
export function RiepilogoGiornata({ squadre=[], aperto, onChiudi, onStampa, onMessaggi, companyId = null, puoInviare = false, schedaIniziale = "anteprima", ...dati }: DatiRiepilogoGiornata & {
  aperto: boolean;
  squadre?: import("@/lib/programmazione/giornata").SquadraGiorno[];
  /** Per mandare i messaggi dal numero WhatsApp dell'azienda. */
  companyId?: string | null;
  puoInviare?: boolean;
  /** Da quale scheda aprire (dopo «Pubblica» si apre direttamente l'invio a tutti). */
  schedaIniziale?: "anteprima" | "persone";
  onChiudi: () => void;
  onStampa: () => void;
  onMessaggi?: () => void;
}) {
  const [copiando, setCopiando] = useState(false);
  const righe = righeRiepilogoGiornata(dati);
  const testo = testoRiepilogoGiornata(dati);
  const [filtroGruppo,filtraGruppo]=useState("");
  const righeGruppo=dati.giornata.interventi;
  const perCantiere = new Map<string, typeof righeGruppo>();
  for (const i of righeGruppo) {
    if (!i.orderId) continue;
    const esistenti = perCantiere.get(i.orderId);
    if (esistenti) esistenti.push(i);
    else perCantiere.set(i.orderId, [i]);
  }
  const gruppi=[
    ...Array.from(perCantiere, ([id,righe])=>({id:"c:"+id,nome:"Cantiere · "+(righe[0].codice||righe[0].titolo)+" ("+righe.length+")",righe})),
    ...righeGruppo.map(i=>({id:"i:"+i.id,nome:"Intervento · "+i.titolo,righe:[i]})),
    ...[...dati.mezzoDi.values()].map(m=>({id:"m:"+m.id,nome:"Mezzo · "+m.nome,righe:righeGruppo.filter(i=>i.mezzi.includes(m.id))})),
    ...squadre.map(s=>({id:"s:"+s.id,nome:"Squadra · "+s.nome,righe:righeGruppo.filter(i=>i.persone.some(id=>s.componenti.includes(id)))})),
  ].filter(x=>x.righe.length);
  const selezione=gruppi.find(x=>x.id===filtroGruppo);
  const gruppo = filtroGruppo&&!selezione?"":testoGruppoWhatsApp({...dati,giornata:{...dati.giornata,interventi:selezione?.righe??righeGruppo}});
  const capi = messaggiCapisquadra(dati);
  const senzaCapo = senzaCaposquadra(dati.giornata);
  const personali = messaggiPersonali(dati);
  const scarica = () => {
    let url: string | undefined;
    try {
      url = URL.createObjectURL(new Blob([testo], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `programma-${dati.giornata.giorno.replace(/[^\d-]/g, "") || "giornata"}.txt`;
      document.body.append(link); link.click(); link.remove();
      const daRevocare = url;
      setTimeout(() => URL.revokeObjectURL(daRevocare), 1000);
    } catch {
      if (url) URL.revokeObjectURL(url);
      toast.error("Download non riuscito", { description: "Puoi copiare il riepilogo dall’anteprima." });
    }
  };
  const ordinati = ordina(dati.giornata.interventi);
  const persone = new Set(dati.giornata.interventi.flatMap((i) => i.persone)).size;
  const mezzi = new Set(dati.giornata.interventi.flatMap((i) => i.mezzi)).size;
  const conCapo = ordinati.filter((i) => i.capoId).length;
  return <Dialog open={aperto} onOpenChange={v => !v && onChiudi()}>
    <DialogContent className="flex max-h-[92vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="space-y-2 border-b border-slate-100 bg-white px-4 pb-3 pt-5 text-left sm:space-y-3 sm:px-6 sm:pb-4 sm:pt-6">
        <div>
          <DialogTitle className="text-xs font-semibold uppercase tracking-widest text-orange-600">Riepilogo da condividere</DialogTitle>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">{dati.titolo}</p>
          <DialogDescription className="mt-1 hidden text-sm text-slate-500 sm:block">Controllalo, poi scegli come mandarlo: PDF, gruppo WhatsApp o un messaggio ai capisquadra.</DialogDescription>
        </div>
        <dl className="flex flex-wrap gap-2 text-sm">
          {([["cantieri", ordinati.length], ["persone", persone], ["mezzi", mezzi], ["con capo", `${conCapo}/${ordinati.length}`]] as const).map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5 rounded-full bg-white px-3 py-1 ring-1 ring-slate-200"><dt className="sr-only">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{v}</dd><span className="text-slate-500">{k}</span></div>
          ))}
        </dl>
        {dati.avvisoFonti && <p role="status" className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900 ring-1 ring-orange-200">{dati.avvisoFonti}</p>}
      </DialogHeader>
      <Tabs defaultValue={schedaIniziale} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-4 mt-3 grid h-auto grid-cols-4 sm:mx-6 sm:mt-4">
          <TabsTrigger value="anteprima" className="min-w-0 rounded-lg px-1 py-2 text-xs sm:text-sm"><FileText className="mr-1 hidden h-4 w-4 sm:block" aria-hidden="true" />Anteprima</TabsTrigger>
          <TabsTrigger value="gruppo" className="min-w-0 rounded-lg px-1 py-2 text-xs sm:text-sm"><Users className="mr-1 hidden h-4 w-4 sm:block" aria-hidden="true" />Gruppo<span className="hidden sm:inline">&nbsp;WhatsApp</span></TabsTrigger>
          <TabsTrigger value="capi" className="min-w-0 rounded-lg px-1 py-2 text-xs sm:text-sm"><Crown className="mr-1 hidden h-4 w-4 sm:block" aria-hidden="true" />Capi<span className="hidden sm:inline">squadra</span>&nbsp;· {capi.length}</TabsTrigger>
          <TabsTrigger value="persone" className="min-w-0 rounded-lg px-1 py-2 text-xs sm:text-sm"><Send className="mr-1 hidden h-4 w-4 sm:block" aria-hidden="true" />Tutti&nbsp;· {personali.length}</TabsTrigger>
        </TabsList>
        <div className="min-h-0 flex-1 overflow-y-auto">
        <TabsContent value="anteprima" className="mt-0 space-y-3 px-4 py-4 sm:px-6 sm:py-5">
          <ol className="space-y-3" aria-label="Anteprima riepilogo giornata">
            {!righe.length && <li className="rounded-2xl bg-slate-50 py-8 text-center text-sm text-slate-500">Nessun intervento nella giornata.</li>}
            {righe.map((r, n) => {
              const capo = r.persone.find((p) => p.endsWith(" (capocantiere)"))?.replace(" (capocantiere)", "");
              const altri = r.persone.filter((p) => !p.endsWith(" (capocantiere)"));
              return (
                <li key={r.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex">
                    <div className="w-1.5 shrink-0" style={{ backgroundColor: ordinati[n] ? coloreIntervento(ordinati[n]) : "#94A3B8" }} aria-hidden="true" />
                    <div className="min-w-0 flex-1 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold leading-snug text-slate-900">{r.titolo}</h3>
                          <p className="mt-0.5 text-sm text-slate-500">{[r.codice, r.indirizzo || "Indirizzo da completare"].filter(Boolean).join(" · ")}</p>
                        </div>
                        <span className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-sm font-semibold tabular-nums text-white">{r.orario}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {capo && <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-sm font-medium text-orange-900 ring-1 ring-orange-200"><Crown className="h-3.5 w-3.5" aria-hidden="true" />{capo}</span>}
                        {altri.map((p) => <span key={p} className="rounded-full bg-slate-100 px-2.5 py-1 text-sm text-slate-700">{p}</span>)}
                        {r.esterni.map((e) => <span key={e} className="rounded-full bg-violet-50 px-2.5 py-1 text-sm text-violet-800">{e}</span>)}
                        {!r.persone.length && !r.esterni.length && <span className="rounded-full bg-orange-50 px-2.5 py-1 text-sm text-orange-800">Da assegnare</span>}
                      </div>
                      {r.mezzi.length > 0 && <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600"><Truck className="h-4 w-4 text-slate-400" aria-hidden="true" />{r.mezzi.join(", ")}</p>}
                      {r.coseDaFare.length > 0 && <p className="mt-2 text-sm text-slate-700"><span className="font-medium">Da fare: </span>{r.coseDaFare.join(" · ")}</p>}
                      {r.note && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-orange-50/80 px-3 py-2 text-sm text-slate-800">{r.note}</p>}
                      {r.daVerificare.length > 0 && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-100">Sicurezza: {r.daVerificare.join(", ")} con scheda da completare (contratto, documenti, idoneità, formazione).</p>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          <details className="rounded-xl border border-slate-200 px-4 py-2 text-sm"><summary className="cursor-pointer text-slate-600">Testo del messaggio</summary><textarea readOnly aria-label="Testo completo da copiare" value={testo} className="mt-3 min-h-56 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700" /></details>
        </TabsContent>
        <TabsContent value="gruppo" className="mt-0 space-y-3 px-4 py-4 sm:px-6 sm:py-5">
          <label className="grid gap-1 text-sm">Interventi da condividere
            <select className="min-w-0 rounded-lg border p-2" value={filtroGruppo} onChange={e=>filtraGruppo(e.target.value)}>
            <option value="">Intera giornata</option>{gruppi.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}</select>
          </label>
          <p className="text-sm text-slate-600">Controlla l’anteprima. Per ogni intervento selezionato sono inclusi tutti gli assegnati.</p>
          <pre aria-label="Messaggio per il gruppo" className="whitespace-pre-wrap rounded-2xl bg-[#e7f8e9] p-4 font-sans text-sm text-slate-800 dark:bg-emerald-500/15 dark:text-slate-100 ring-1 ring-emerald-100">{gruppo}</pre>
          <div className="flex flex-wrap gap-2">
            {typeof navigator.share==="function"&&<Button variant="outline" disabled={!gruppo} onClick={async()=>{try{await navigator.share({text:gruppo})}catch(e){if((e as Error).name!=="AbortError")void copiaTesto(gruppo)}}}>Condividi</Button>}
            <Button disabled={!gruppo} variant="outline" onClick={() => void copiaTesto(gruppo)}><Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copia per il gruppo</Button>
            {gruppo && <Button asChild className="bg-emerald-600 hover:bg-emerald-700"><a href={`https://wa.me/?text=${encodeURIComponent(gruppo)}`} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />Apri in WhatsApp e scegli il gruppo</a></Button>}
          </div>
        </TabsContent>
        <TabsContent value="capi" className="mt-0 space-y-3 px-4 py-4 sm:px-6 sm:py-5">
          <p className="text-sm text-slate-600">Un messaggio per ogni caposquadra, con i suoi cantieri, chi ha con sé, mezzi e cose da fare.</p>
          {senzaCapo.length > 0 && <p role="status" className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900 ring-1 ring-orange-200">Senza capo: {senzaCapo.map((i) => i.titolo).join(", ")}. Mettilo con la corona sulla carta per includerli qui.</p>}
          {capi.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">Nessun caposquadra nella giornata.</p>
            : <InvioWhatsApp companyId={companyId} giorno={dati.giornata.giorno} puoInviare={puoInviare} onCopia={(t) => void copiaTesto(t)}
                destinatari={capi.map((c) => ({ personaId: `capo:${c.personaId}`, nome: `${c.nome} · ${c.cantieri} ${c.cantieri === 1 ? "cantiere" : "cantieri"}`, telefono: c.telefono, testo: c.testo }))} />}
        </TabsContent>
        <TabsContent value="persone" className="mt-0 space-y-3 px-4 py-4 sm:px-6 sm:py-5">
          <p className="text-sm text-slate-600">A ciascuno il suo programma: dove va, a che ora, con chi e con quale mezzo.</p>
          {personali.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">Nessuna persona nella giornata.</p>
            : <InvioWhatsApp companyId={companyId} giorno={dati.giornata.giorno} puoInviare={puoInviare} onCopia={(t) => void copiaTesto(t)}
                destinatari={personali.map((d) => ({ personaId: d.personaId, nome: `${d.nome}${d.haApp ? " · ha l'app" : ""}`, telefono: d.telefono, testo: d.testo }))} />}
        </TabsContent>
        </div>
      </Tabs>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-6 py-3">
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onChiudi}>Chiudi</Button>
          <Button variant="ghost" size="sm" disabled={copiando} onClick={async () => { setCopiando(true); try { await copiaTesto(testo); } finally { setCopiando(false); } }}><Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />{copiando ? "Copia in corso…" : "Copia tutto"}</Button>
          <Button variant="ghost" size="sm" onClick={scarica}><Download className="mr-1.5 h-4 w-4" aria-hidden="true" />Scarica TXT</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {onMessaggi && <Button variant="outline" onClick={onMessaggi}><MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />Un messaggio a ciascuno</Button>}
          <Button onClick={onStampa}><Printer className="mr-2 h-4 w-4" aria-hidden="true" />Stampa / PDF</Button>
        </div>
      </div>
      <p className="border-t border-slate-100 px-6 py-2 text-center text-xs text-slate-400">Chi ha l'app riceve la notifica quando premi «Pubblica»; a chi non ce l'ha arriva con questi messaggi.</p>
    </DialogContent>
  </Dialog>;
}

// ── Riempi i buchi ──────────────────────────────────────────────────────────

export function RiempiBuchi({ aperto, onChiudi, suggerimenti, giornata, personaDi, onApplica }: {
  aperto: boolean;
  onChiudi: () => void;
  suggerimenti: Suggerimento[];
  giornata: Giornata;
  personaDi: Map<string, PersonaGiorno>;
  onApplica: (scelti: Suggerimento[]) => void;
}) {
  const chiave = (s: Suggerimento) => `${s.interventoId}:${s.personaId}`;
  const [tolti, setTolti] = useState<Set<string>>(new Set());
  const perIntervento = new Map<string, Suggerimento[]>();
  for (const s of suggerimenti) perIntervento.set(s.interventoId, [...(perIntervento.get(s.interventoId) ?? []), s]);
  const scelti = suggerimenti.filter((s) => !tolti.has(chiave(s)));
  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Riempi i buchi</DialogTitle>
          <DialogDescription>
            Chi è libero, dove manca qualcuno. Prima la stessa squadra e chi è previsto lì, poi le abilitazioni e la vicinanza. Mai assenti né documenti scaduti.
          </DialogDescription>
        </DialogHeader>
        {suggerimenti.length === 0 ? (
          <div className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700">
            <p className="font-medium">Nessuno da proporre.</p>
            <p className="mt-1 text-xs text-slate-500">
              O non mancano persone, o chi esce ha già un intervento a quell'ora. Un intervento senza orario vale per tutto il giorno:
              dagli un orario (vista Giorno) e la stessa persona potrà andare anche altrove.
            </p>
          </div>
        ) : (
          <div className="max-h-[55vh] space-y-2 overflow-y-auto">
            {[...perIntervento.entries()].map(([id, lista]) => {
              // Cambiando giorno la giornata sotto cambia: l'intervento può non esserci più.
              const i = giornata.interventi.find((x) => x.id === id);
              if (!i) return null;
              return (
                <div key={id} className="rounded-lg border-l-[3px] bg-slate-50 px-2.5 py-1.5" style={{ borderLeftColor: coloreIntervento(i) }}>
                  <p className="truncate text-xs font-semibold text-slate-800">{i.inizio ? `${i.inizio} · ` : ""}{i.titolo}</p>
                  {lista.map((s) => {
                    const p = personaDi.get(s.personaId);
                    const ok = !tolti.has(chiave(s));
                    return (
                      <label key={chiave(s)} className="mt-1 flex cursor-pointer items-center gap-2 text-xs">
                        <input type="checkbox" className="accent-orange-500" checked={ok}
                          onChange={() => setTolti((t) => { const n = new Set(t); if (ok) n.add(chiave(s)); else n.delete(chiave(s)); return n; })} />
                        <span className="font-medium text-slate-800">{p ? `${p.nome} ${p.cognome}` : "?"}</span>
                        <span className="truncate text-[11px] text-slate-500">{s.motivo}</span>
                      </label>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onChiudi}>Chiudi</Button>
          {suggerimenti.length > 0 && (
            <Button size="sm" disabled={scelti.length === 0} onClick={() => { onApplica(scelti); onChiudi(); }}>
              Metti {scelti.length} {scelti.length === 1 ? "persona" : "persone"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Messaggi per chi non ha l'app ───────────────────────────────────────────


export function MessaggiSenzaApp({ aperto, onChiudi, giornata, personaDi, mezzoDi, giornoTesto, tutti, coseDaFare, avvisoFonti, soloTesto = false }: {
  aperto: boolean;
  onChiudi: () => void;
  giornata: Giornata;
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  giornoTesto: string;
  /** true = a tutti, non solo a chi non ha l'app. */
  tutti?: boolean;
  coseDaFare?: CoseDaFareGiornata;
  avvisoFonti?: string;
  soloTesto?: boolean;
}) {
  const [aTutti, setATutti] = useState(!!tutti);
  const agenda = agendaPersone(giornata);
  const destinatari = [...agenda.keys()].map((id) => personaDi.get(id)).filter((p): p is PersonaGiorno => !!p && (aTutti || !p.haApp));
  const nomeDi = (id: string) => { const p = personaDi.get(id); return p ? `${p.nome} ${p.cognome?.[0] ? `${p.cognome[0]}.` : ""}`.trim() : "?"; };
  const mezzo = (id: string) => mezzoDi.get(id)?.nome ?? "mezzo";
  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Il programma da mandare</DialogTitle>
          <DialogDescription>{soloTesto ? "Un testo pronto per ciascuno, da controllare e copiare nel canale che scegli. Nessun messaggio viene inviato automaticamente." : "Un messaggio pronto per ciascuno. «WhatsApp» lo apre già scritto: lo mandi tu dal tuo telefono o computer."}</DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" className="accent-orange-500" checked={aTutti} onChange={(e) => setATutti(e.target.checked)} />
          Anche a chi ha l'app
        </label>
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {destinatari.length === 0 && <p className="rounded-lg bg-emerald-50 px-3 py-4 text-center text-sm text-emerald-800">Tutti quelli in programma hanno l'app: ricevono la notifica con «Pubblica».</p>}
          {destinatari.map((p) => {
            const testo = [testoProgramma(p.nome, `${giornoTesto} (${giornata.giorno})`, conCoseDaFare(agenda.get(p.id)!, coseDaFare), nomeDi, mezzo), avvisoFonti].filter(Boolean).join("\n\n");
            const wa = soloTesto ? null : numeroWhatsApp(p.telefono);
            return (
              <div key={p.id} className="rounded-lg border border-slate-200 p-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">{p.nome} {p.cognome}{!p.haApp && <span className="ml-1.5 text-[10px] font-normal text-orange-700">senza app</span>}</span>
                  <span className="flex gap-1">
                    <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={() => void copiaTesto(testo)}>
                      <Copy className="h-3 w-3" /> Copia
                    </Button>
                    {wa ? (
                      <Button asChild size="sm" className="h-7 gap-1 bg-emerald-600 text-[11px] hover:bg-emerald-700">
                        <a href={`https://wa.me/${wa}?text=${encodeURIComponent(testo)}`} target="_blank" rel="noreferrer"><MessageCircle className="h-3 w-3" /> WhatsApp</a>
                      </Button>
                    ) : <span className="self-center text-[10px] text-slate-400">{soloTesto ? "Testo da copiare" : "nessun telefono"}</span>}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap rounded bg-slate-50 px-2 py-1.5 font-sans text-[11px] text-slate-700">{testo}</pre>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Porta a domani ──────────────────────────────────────────────────────────

export function PortaADomani({ aperto, onChiudi, giornata, prossimo, domani, onConferma }: {
  aperto: boolean;
  onChiudi: () => void;
  giornata: Giornata;
  /** Il prossimo giorno di lavoro: si propone quello, e si può cambiare. */
  prossimo: string;
  /** Domani, per chiamarlo così. */
  domani: string;
  onConferma: (interventi: Intervento[], giorno: string) => void;
}) {
  // Di solito si continua sui cantieri e sulle commissioni non fatte; sopralluoghi e assistenze no.
  const [scelti, setScelti] = useState<Set<string>>(() => new Set(giornata.interventi.filter((i) => i.tipo === "commessa").map((i) => i.id)));
  const [arrivo, setArrivo] = useState(prossimo);
  const valido = dataCivileValida(arrivo) && arrivo !== giornata.giorno;
  const quando = !valido ? "…" : arrivo === domani ? "domani" : giornoBreve(arrivo);
  const uscite = giornata.interventi.filter((i) => i.fonteId && scelti.has(i.id));
  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Porta a {quando}</DialogTitle>
          <DialogDescription>Gli interventi scelti, con persone, mezzi e orari, si aggiungono a quel giorno. Lì si ritoccano.</DialogDescription>
        </DialogHeader>
        <label className="flex items-center justify-between gap-3 text-xs text-slate-600">
          Giorno di arrivo
          <input type="date" className="min-h-9 rounded-md border px-2 text-sm text-slate-900" value={arrivo} onChange={(e) => setArrivo(e.target.value)} />
        </label>
        <div className="max-h-[55vh] space-y-1 overflow-y-auto">
          {ordina(giornata.interventi).map((i) => (
            <label key={i.id} className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs ring-1", scelti.has(i.id) ? "bg-orange-50 ring-orange-200" : "ring-slate-200")}>
              <input type="checkbox" className="accent-orange-500" checked={scelti.has(i.id)}
                onChange={(e) => setScelti((s) => { const n = new Set(s); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })} />
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: coloreIntervento(i) }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{i.inizio ? `${i.inizio} · ` : ""}{i.titolo}</span>
              <span className="shrink-0 text-[10px] text-slate-400">{i.persone.length} pers.</span>
            </label>
          ))}
        </div>
        {valido && uscite.length > 0 && (
          <p className="text-[11px] text-slate-600">{testoUscite(uscite)}: quando pubblichi quel giorno, anche in agenda la data passa a {quando}.</p>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onChiudi}>Annulla</Button>
          <Button size="sm" disabled={scelti.size === 0 || !valido}
            onClick={() => { onConferma(giornata.interventi.filter((i) => scelti.has(i.id)), arrivo); onChiudi(); }}>
            Porta {scelti.size} a {quando}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Stampa ──────────────────────────────────────────────────────────────────

/** Il foglio della giornata, da stampare o salvare in PDF (window.print): una pagina pulita, un blocco per cantiere. */
export function FoglioStampa({ giornata, titolo, personaDi, mezzoDi, coseDaFare, avvisoFonti, azienda = "" }: {
  giornata: Giornata;
  titolo: string;
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  coseDaFare?: CoseDaFareGiornata;
  avvisoFonti?: string;
  /** Il nome dell'azienda in testata. */
  azienda?: string;
}) {
  const ordinati = ordina(giornata.interventi);
  const righe = righeRiepilogoGiornata({ giornata, titolo, personaDi, mezzoDi, coseDaFare });
  const persone = new Set(giornata.interventi.flatMap((i) => i.persone)).size;
  const mezzi = new Set(giornata.interventi.flatMap((i) => i.mezzi)).size;
  const adesso = new Date().toLocaleString("it-IT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <style>{`@media print {
        @page { size: A4 portrait; margin: 12mm; }
        body * { visibility: hidden !important; }
        #foglio-programmazione, #foglio-programmazione * { visibility: visible !important; }
        #foglio-programmazione { position: absolute; inset: 0 auto auto 0; width: 100%; display: block !important; }
        #foglio-programmazione .blocco { break-inside: avoid; }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }`}</style>
      <div id="foglio-programmazione" className="hidden font-sans text-[10pt] text-slate-900">
        <header className="mb-4 flex items-end justify-between border-b-2 border-slate-900 pb-2">
          <div>
            {azienda && <p className="text-[9pt] font-semibold uppercase tracking-widest text-slate-500">{azienda}</p>}
            <h1 className="text-[20pt] font-bold leading-tight">Programma di {titolo.toLowerCase()}</h1>
            <p className="text-[9pt] text-slate-500">{giornata.giorno.split("-").reverse().join("/")}</p>
          </div>
          <div className="text-right text-[9pt] text-slate-600">
            <p><strong className="text-[14pt] text-slate-900">{ordinati.length}</strong> cantieri · <strong className="text-[14pt] text-slate-900">{persone}</strong> persone · <strong className="text-[14pt] text-slate-900">{mezzi}</strong> mezzi</p>
            <p>Preparato il {adesso}</p>
          </div>
        </header>
        {avvisoFonti && <p className="mb-3 rounded border border-orange-300 bg-orange-50 p-2 text-[9pt]">{avvisoFonti}</p>}
        <div className="space-y-3">
          {righe.map((r, n) => {
            const i = ordinati[n];
            return (
              <section key={r.id} className="blocco overflow-hidden rounded-lg border border-slate-300">
                <div className="flex items-stretch">
                  <div className="w-1.5 shrink-0" style={{ backgroundColor: coloreIntervento(i) }} />
                  <div className="flex-1 p-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="text-[13pt] font-bold">{n + 1}. {r.titolo}{r.codice && <span className="ml-2 font-mono text-[9pt] font-normal text-slate-500">{r.codice}</span>}</h2>
                      <span className="shrink-0 rounded bg-slate-900 px-2 py-0.5 text-[10pt] font-bold text-white">{r.orario}</span>
                    </div>
                    <p className="mt-0.5 text-[9.5pt] text-slate-600">📍 {r.indirizzo || "Indirizzo da completare"}</p>
                    <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[9.5pt]">
                      <p><span className="font-semibold">Squadra: </span>{r.persone.map((x) => x.replace(" (capocantiere)", " ★")).join(", ") || "da assegnare"}</p>
                      <p><span className="font-semibold">Mezzi: </span>{r.mezzi.join(", ") || "—"}</p>
                      {r.esterni.length > 0 && <p><span className="font-semibold">Subappalto: </span>{r.esterni.join(", ")}</p>}
                      {r.coseDaFare.length > 0 && <p className="col-span-2"><span className="font-semibold">Da fare: </span>{r.coseDaFare.join(" · ")}</p>}
                    </div>
                    {r.note && <p className="mt-2 rounded bg-orange-50 p-2 text-[9.5pt]"><span className="font-semibold">Note: </span>{r.note}</p>}
                    {r.daVerificare.length > 0 && <p className="mt-2 rounded border border-rose-300 p-2 text-[9.5pt]"><span className="font-semibold">Sicurezza da verificare: </span>{r.daVerificare.join(", ")} (scheda incompleta)</p>}
                  </div>
                </div>
              </section>
            );
          })}
          {!righe.length && <p className="text-slate-500">Nessun intervento in programma.</p>}
        </div>
        <footer className="mt-4 border-t border-slate-300 pt-2 text-[8pt] text-slate-500">★ = capocantiere · Rapportino a fine giornata dall'app o al capo · Per dubbi chiamare l'ufficio</footer>
      </div>
    </>
  );
}
