/**
 * La scheda di un lavoro della giornata, aperta da «Dettagli» sulla carta di Pianifica.
 * Un riepilogo da guardare, non un modulo: come va il lavoro, cosa si fa oggi, chi c'è,
 * gli ultimi rapportini con le foto, i pagamenti del cliente e le presenze del giorno.
 * Per cambiare l'intervento c'è «Modifica intervento» (la scheda di sempre).
 * Rapportini, incassi e presenze si leggono con i permessi di chi guarda: chi non li ha
 * vede la riga che lo dice, mai importi ricostruiti.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CalendarDays, Camera, CheckCircle2, Clock, Crown, ExternalLink, FileText, HardHat, MapPin, Package, Pencil, Phone, Truck, Users, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { COLONNE_RAPPORTINO_CON_AUTORE } from "@/lib/campo/colonneRapportino";
import { linkFileRiservato } from "@/lib/storage/fileRiservati";
import { CalendarEventPayments, CalendarEventPresence } from "@/components/calendar/CalendarEventPanels";
import { IconaMeteo } from "@/components/programmazione/IconaMeteo";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { weatherCodeToLabel, type WeatherDay } from "@/hooks/useWeatherForecast";
import type { FaseGiorno } from "@/hooks/useProgrammazioneGiornata";
import { cantiereInCorso, giornoDellaCommessa, testoGiornoCantiere, type CommessaGiorno, type EsternoGiorno, type Intervento, type MerceGiorno, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";

interface RigaRapportino {
  id: string;
  data_lavoro: string;
  ore_lavorate: number | null;
  descrizione_lavori: string | null;
  foto_urls: string[] | null;
  percentuale_avanzamento: number | null;
  lavoro_completato: boolean | null;
  stato: string | null;
  approvato: boolean | null;
  annullato_at: string | null;
  autore: { first_name: string | null; last_name: string | null } | null;
}

function statoRapportino(r: RigaRapportino): { testo: string; classe: string } {
  if (r.stato === "rifiutato") return { testo: "Rifiutato", classe: "bg-rose-50 text-rose-700 ring-rose-200" };
  if (r.approvato || r.stato === "approvato") return { testo: "Approvato", classe: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
  if (r.stato === "inviato") return { testo: "Da approvare", classe: "bg-orange-50 text-orange-800 ring-orange-200" };
  return { testo: "Bozza", classe: "bg-slate-50 text-slate-600 ring-slate-200" };
}

function dataBreve(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** Una foto su storage riservato: il link firmato si chiede solo quando la foto si vede. */
function FotoRiservata({ valore, onApri }: { valore: string; onApri: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [errore, setErrore] = useState(false);
  useEffect(() => {
    let vivo = true;
    linkFileRiservato(valore).then((u) => { if (vivo) setUrl(u); }).catch(() => { if (vivo) setErrore(true); });
    return () => { vivo = false; };
  }, [valore]);
  if (errore) return <div className="flex aspect-square items-center justify-center rounded-lg bg-slate-100 text-[10px] text-slate-400">non disponibile</div>;
  if (!url) return <div className="aspect-square animate-pulse rounded-lg bg-slate-100" />;
  return (
    <button type="button" onClick={() => onApri(url)} className="aspect-square overflow-hidden rounded-lg ring-1 ring-slate-200 hover:ring-orange-400">
      <img src={url} alt="Foto dal cantiere" className="h-full w-full object-cover" loading="lazy" />
    </button>
  );
}

function RapportiniEFoto({ orderId, companyId }: { orderId: string; companyId: string }) {
  const [foto, setFoto] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["scheda-lavoro-rapportini", companyId, orderId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("campo_rapportini").select(COLONNE_RAPPORTINO_CON_AUTORE)
        .eq("order_id", orderId).eq("company_id", companyId).is("annullato_at", null)
        .order("data_lavoro", { ascending: false }).limit(8);
      if (error) throw error;
      return (data ?? []) as unknown as RigaRapportino[];
    },
  });
  if (q.isPending) return <p role="status" className="text-sm text-slate-500">Carico i rapportini…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-slate-500">Rapportini non disponibili con i tuoi permessi.</p>;
  const righe = q.data;
  const tutteLeFoto = righe.flatMap((r) => r.foto_urls ?? []).slice(0, 12);
  const daApprovare = righe.filter((r) => r.stato === "inviato" && !r.approvato).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">{righe.length} {righe.length === 1 ? "rapportino recente" : "rapportini recenti"}</span>
        {daApprovare > 0 && <span className="rounded-full bg-orange-50 px-3 py-1 font-medium text-orange-800 ring-1 ring-orange-200">{daApprovare} da approvare</span>}
        <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">{tutteLeFoto.length} foto</span>
        <Link to={`/azienda/ordini/${orderId}`} className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-orange-700 hover:underline">
          Tutti i rapportini e i rendiconti <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {tutteLeFoto.length > 0 && (
        <section aria-label="Foto dal cantiere">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Foto dal cantiere</h4>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {tutteLeFoto.map((f) => <FotoRiservata key={f} valore={f} onApri={setFoto} />)}
          </div>
        </section>
      )}

      {righe.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">Nessun rapportino ancora per questa commessa.</p>
      ) : (
        <ol className="space-y-2" aria-label="Ultimi rapportini">
          {righe.map((r) => {
            const s = statoRapportino(r);
            const chi = [r.autore?.first_name, r.autore?.last_name].filter(Boolean).join(" ") || "Operaio";
            return (
              <li key={r.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold capitalize text-slate-900">{dataBreve(r.data_lavoro)}</span>
                  <span className="text-slate-500">{chi}</span>
                  {r.ore_lavorate != null && <span className="inline-flex items-center gap-1 text-slate-500"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{r.ore_lavorate} h</span>}
                  {r.percentuale_avanzamento != null && <span className="text-slate-500">· {Math.round(r.percentuale_avanzamento)}%</span>}
                  {(r.foto_urls?.length ?? 0) > 0 && <span className="inline-flex items-center gap-1 text-slate-500"><Camera className="h-3.5 w-3.5" aria-hidden="true" />{r.foto_urls!.length}</span>}
                  {r.lavoro_completato && <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />lavoro finito</span>}
                  <span className={cn("ml-auto rounded-full px-2 py-0.5 text-xs font-medium ring-1", s.classe)}>{s.testo}</span>
                </div>
                {r.descrizione_lavori && <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-sm text-slate-700">{r.descrizione_lavori}</p>}
              </li>
            );
          })}
        </ol>
      )}

      {foto && (
        <div role="dialog" aria-label="Foto ingrandita" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" onClick={() => setFoto(null)}>
          <button type="button" aria-label="Chiudi foto" className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"><X className="h-5 w-5" /></button>
          <img src={foto} alt="Foto dal cantiere ingrandita" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      )}
    </div>
  );
}

export function SchedaLavoro({ aperto, onChiudi, onModifica, i, giorno, companyId, commessa, fasi, meteo, personaDi, mezzoDi, esternoDi, merce, modificabile }: {
  aperto: boolean;
  onChiudi: () => void;
  onModifica: () => void;
  i: Intervento;
  giorno: string;
  companyId: string | null;
  commessa?: CommessaGiorno;
  fasi: FaseGiorno[];
  meteo?: WeatherDay;
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  esternoDi: Map<string, EsternoGiorno>;
  merce: MerceGiorno[];
  modificabile: boolean;
}) {
  const colore = coloreIntervento(i);
  const cantiere = cantiereInCorso(i, commessa);
  const g = giornoDellaCommessa(giorno, cantiere);
  const fatto = cantiere?.avanzamento != null && cantiere.avanzamento > 0 ? cantiere.avanzamento : fasi.length ? fasi.reduce((t, f) => t + (f.percentuale ?? 0), 0) / fasi.length : null;
  const tempo = g?.di ? Math.min(100, Math.max(0, ((g.n - 1) / g.di) * 100)) : null;
  const mezzi = i.mezzi.map((id) => mezzoDi.get(id)).filter((m): m is MezzoGiorno => !!m);
  const esterni = (i.esterni ?? []).map((id) => esternoDi.get(id)).filter((e): e is EsternoGiorno => !!e);
  const telefono = commessa?.telefono ?? null;
  const conCommessa = !!i.orderId && !!companyId;

  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto p-0">
        <div className="h-2 rounded-t-lg" style={{ backgroundColor: colore }} aria-hidden="true" />
        <div className="space-y-4 p-4 pt-3 sm:space-y-5 sm:p-6 sm:pt-4">
          <DialogHeader className="space-y-1 text-left">
            <p className="font-mono text-xs text-slate-500">{[i.codice, commessa?.descrizione].filter(Boolean).join(" · ")}</p>
            <DialogTitle className="text-2xl font-semibold tracking-tight">{i.titolo}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                {i.indirizzo && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.indirizzo)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-slate-900"><MapPin className="h-4 w-4" aria-hidden="true" />{i.indirizzo}</a>}
                {telefono && <a href={`tel:${telefono}`} className="inline-flex items-center gap-1 hover:text-slate-900"><Phone className="h-4 w-4" aria-hidden="true" />{telefono}</a>}
                <span className="inline-flex items-center gap-1"><CalendarDays className="h-4 w-4" aria-hidden="true" />{new Date(`${giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}{i.inizio ? ` · ${i.inizio}${i.fine ? `–${i.fine}` : ""}` : ""}</span>
                {meteo && <span className="inline-flex items-center gap-1" title={weatherCodeToLabel(meteo.code)}><IconaMeteo codice={meteo.code} className="h-4 w-4" />{Math.round(meteo.minTemp)}–{Math.round(meteo.maxTemp)}°{meteo.precip >= 1 ? ` · ${Math.round(meteo.precip)} mm` : ""}</span>}
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {modificabile && <Button size="sm" onClick={onModifica} className="gap-1.5"><Pencil className="h-3.5 w-3.5" aria-hidden="true" />Modifica intervento</Button>}
            {i.orderId && <Button size="sm" variant="outline" asChild><Link to={`/azienda/ordini/${i.orderId}`}><HardHat className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />Apri la commessa</Link></Button>}
          </div>

          <Tabs defaultValue="panoramica">
            <TabsList className="grid h-auto w-full grid-cols-4 sm:flex sm:w-auto sm:justify-start">
              <TabsTrigger value="panoramica" className="min-w-0 px-1 text-xs sm:px-3 sm:text-sm"><span className="sm:hidden">Info</span><span className="hidden sm:inline">Panoramica</span></TabsTrigger>
              {conCommessa && <TabsTrigger value="rapportini" className="min-w-0 px-1 text-xs sm:px-3 sm:text-sm">Rapportini<span className="hidden sm:inline">&nbsp;e foto</span></TabsTrigger>}
              {conCommessa && <TabsTrigger value="pagamenti" className="min-w-0 px-1 text-xs sm:px-3 sm:text-sm"><span className="sm:hidden">Incassi</span><span className="hidden sm:inline">Pagamenti</span></TabsTrigger>}
              {conCommessa && <TabsTrigger value="presenze" className="min-w-0 px-1 text-xs sm:px-3 sm:text-sm">Presenze<span className="hidden sm:inline">&nbsp;di oggi</span></TabsTrigger>}
            </TabsList>

            <TabsContent value="panoramica" className="mt-4 space-y-5">
              {(fatto != null || g) && (
                <section aria-label="Avanzamento" className="rounded-xl bg-slate-50 p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-800">Avanzamento del lavoro</h4>
                    <span className="text-sm text-slate-600">{[fatto != null ? `${Math.round(fatto)}% fatto` : null, testoGiornoCantiere(g)].filter(Boolean).join(" · ")}</span>
                  </div>
                  {fatto != null && (
                    <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-white ring-1 ring-slate-200">
                      <div className={cn("h-full rounded-full", tempo != null && fatto + 15 < tempo ? "bg-orange-500" : "bg-emerald-500")} style={{ width: `${Math.min(100, fatto)}%` }} />
                      {tempo != null && <div className="absolute inset-y-0 w-0.5 bg-slate-600" style={{ left: `${tempo}%` }} title={`Tempo passato: ${Math.round(tempo)}%`} />}
                    </div>
                  )}
                  {fasi.length > 0 && (
                    <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                      {fasi.map((f) => (
                        <li key={f.id} className={cn("rounded-lg bg-white p-2 ring-1", i.faseId === f.id ? "ring-orange-300" : "ring-slate-200")}>
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="min-w-0 truncate font-medium text-slate-800">{f.nome}{i.faseId === f.id && <span className="ml-1.5 rounded bg-orange-100 px-1 text-[10px] font-semibold text-orange-800">oggi</span>}</span>
                            <span className="shrink-0 tabular-nums text-slate-500">{Math.round(f.percentuale)}%</span>
                          </div>
                          <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100"><div className={cn("h-full rounded-full", f.stato === "completata" ? "bg-emerald-500" : "bg-sky-500")} style={{ width: `${Math.min(100, f.percentuale)}%` }} /></div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <section aria-label="Chi c'è oggi" className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800"><Users className="h-4 w-4 text-slate-400" aria-hidden="true" />Chi c'è oggi · {i.persone.length}{i.servono ? ` di ${i.servono}` : ""}</h4>
                  {i.persone.length === 0 && esterni.length === 0 ? <p className="text-sm text-orange-700">Nessuno assegnato.</p> : (
                    <ul className="space-y-1 text-sm">
                      {i.persone.map((id) => { const p = personaDi.get(id); return p ? <li key={id} className="flex items-center gap-1.5"><span className="text-slate-800">{p.nome} {p.cognome}</span>{p.mansione && <span className="text-xs text-slate-400">· {p.mansione}</span>}{i.capoId === id && <Crown className="h-3.5 w-3.5 text-orange-500" aria-label="Capo" />}{p.assenza && <span className="text-xs text-rose-700">· {p.assenza.toLowerCase()}</span>}{p.fuoriElenco && <span className="text-xs text-orange-700">· {p.fuoriElenco}</span>}</li> : null; })}
                      {esterni.map((e) => <li key={e.id} className="text-violet-800">{e.nome} <span className="text-xs text-slate-400">· subappalto</span>{e.fuoriElenco && <span className="text-xs text-orange-700"> · {e.fuoriElenco}</span>}</li>)}
                    </ul>
                  )}
                  {mezzi.length > 0 && (
                    <p className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 text-sm text-slate-700">
                      <Truck className="h-4 w-4 text-slate-400" aria-hidden="true" />{mezzi.map((m) => m.fuoriElenco ? `${m.nome} (${m.fuoriElenco})` : m.nome).join(", ")}
                    </p>
                  )}
                </section>
                <section aria-label="Da sapere" className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
                  <h4 className="flex items-center gap-1.5 font-semibold text-slate-800"><FileText className="h-4 w-4 text-slate-400" aria-hidden="true" />Da sapere</h4>
                  {i.note ? <p className="whitespace-pre-wrap rounded-lg bg-orange-50 p-2 text-slate-800">{i.note}</p> : <p className="text-slate-400">Nessuna nota per la squadra.</p>}
                  {merce.map((m) => (
                    <p key={m.id} className="flex items-start gap-1.5 text-orange-900"><Package className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span><strong>{m.numero}</strong>{m.fornitore ? ` · ${m.fornitore}` : ""}: {m.magazzino ? `da ritirare a ${m.magazzino}` : "consegna in cantiere"}</span></p>
                  ))}
                  {commessa?.cliente && <p className="text-slate-600">Cliente: <span className="font-medium text-slate-800">{commessa.cliente}</span></p>}
                  {commessa?.dal && <p className="text-slate-600">Lavori: {dataBreve(commessa.dal)}{commessa.al ? ` → ${dataBreve(commessa.al)}` : " · fine da definire"}</p>}
                </section>
              </div>
            </TabsContent>

            {conCommessa && <TabsContent value="rapportini" className="mt-4"><RapportiniEFoto orderId={i.orderId!} companyId={companyId!} /></TabsContent>}
            {conCommessa && <TabsContent value="pagamenti" className="mt-4"><CalendarEventPayments orderId={i.orderId!} onNavigate={onChiudi} /></TabsContent>}
            {conCommessa && <TabsContent value="presenze" className="mt-4"><CalendarEventPresence orderId={i.orderId!} day={giorno} scope="team" onNavigate={onChiudi} /></TabsContent>}
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}
