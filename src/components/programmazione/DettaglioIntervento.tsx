/**
 * La scheda intera di un intervento (29/11/2026): si apre toccando il
 * riquadro nella giornata.
 *
 * I riquadri stanno stretti per far stare tutta la giornata a schermo, e
 * quindi tacciono su parecchio: il telefono del cliente, le note per esteso,
 * tutte le lavorazioni, i documenti di chi esce. Qui c'è tutto, e soprattutto
 * **cosa manca** per poter dire che questo intervento è a posto.
 */
import { AlertTriangle, Building2, CalendarRange, Copy, Crown, ExternalLink, FileText, HardHat, MapPin, Package, Phone, ShieldAlert, Trash2, Truck, Users, Wrench, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { IconaMeteo } from "@/components/programmazione/IconaMeteo";
import { coloreIntervento, TONO_SERA } from "@/components/programmazione/aspetto";
import { ContatoreTesto } from "@/components/programmazione/ContatoreTesto";
import { MAX_NOTA } from "@/lib/programmazione/limitiTesto";
import { weatherCodeToLabel, type WeatherDay } from "@/hooks/useWeatherForecast";
import type { FaseGiorno } from "@/hooks/useProgrammazioneGiornata";
import { oggiRoma } from "@/hooks/useOperai";
import { etichettaAnche } from "@/lib/programmazione/copie";
import {
  ABILITAZIONI, cantiereInCorso, capoMancante, esitoSera, giornoDellaCommessa, orarioSbagliato, testoGiornoCantiere,
  type Avviso, type CommessaGiorno, type EsternoGiorno, type Intervento, type MerceGiorno,
  type MezzoGiorno, type PersonaGiorno, type SquadraGiorno,
} from "@/lib/programmazione/giornata";

function Sezione({ titolo, children }: { titolo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1">
      <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{titolo}</h4>
      {children}
    </section>
  );
}

export function DettaglioIntervento({
  aperto, onChiudi, i, giorno, commessa, fasi, meteo, personaDi, mezzoDi, esternoDi, squadraDellaPersona,
  squadre, assenti, senzaDocumenti, visti, merce, avvisi, capoCommessa, fineLavori, prossimo,
  onCambia, onTogliRisorsa, onTogli, onDuplica, onFisso, onSalvaSquadra,
}: {
  aperto: boolean;
  onChiudi: () => void;
  i: Intervento;
  giorno: string;
  commessa?: CommessaGiorno;
  fasi: FaseGiorno[];
  meteo?: WeatherDay;
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  esternoDi: Map<string, EsternoGiorno>;
  squadraDellaPersona: Map<string, SquadraGiorno>;
  squadre: SquadraGiorno[];
  assenti: Set<string>;
  senzaDocumenti: Set<string>;
  visti: Record<string, string>;
  merce: MerceGiorno[];
  avvisi: Avviso[];
  capoCommessa: string | null;
  fineLavori: string | null;
  /** Il prossimo giorno di lavoro, dove porta «Anche domani». */
  prossimo?: string;
  onCambia: (patch: Partial<Intervento>) => void;
  onTogliRisorsa: (r: { tipo: "persona" | "mezzo"; id: string }) => void;
  onTogli: () => void;
  onDuplica: () => void;
  onFisso: (quanti: number | "fine") => void;
  onSalvaSquadra: () => void;
}) {
  const aperte = fasi.filter((f) => f.stato !== "completata" || f.id === i.faseId);
  const g = giornoDellaCommessa(giorno, cantiereInCorso(i, commessa));
  const capoProposto = capoMancante(i, capoCommessa, squadre);
  const miei = avvisi.filter((a) => "interventoId" in a ? a.interventoId === i.id : a.interventi.includes(i.id));
  const mancaAbilitazione = miei.filter((a) => a.tipo === "abilitazione").map((a) => (a as { manca: string }).manca);
  const nome = (id: string) => { const p = personaDi.get(id); return p ? `${p.nome} ${p.cognome}`.trim() : "?"; };

  const orario = orarioSbagliato(i);
  const ore = (() => {
    if (orario || !i.inizio || !i.fine || i.persone.length === 0) return null;
    const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
    return ((m(i.fine) - m(i.inizio)) / 60) * i.persone.length;
  })();

  /** Cosa manca perché l'intervento sia pronto da pubblicare. */
  const manca: string[] = [];
  if (i.persone.length === 0 && !(i.esterni?.length)) manca.push("Non c'è nessuno");
  if (i.servono && i.persone.length < i.servono) manca.push(`Mancano ${i.servono - i.persone.length} persone su ${i.servono}`);
  if (!i.capoId && i.persone.length > 1) manca.push("Nessun capocantiere");
  if (!i.indirizzo && !commessa?.indirizzo) manca.push("Manca l'indirizzo: chi esce non sa dove andare");
  if (orario) manca.push("Orario da correggere");
  else if (!i.inizio && !i.momento) manca.push("Nessun orario: vale per tutta la giornata");
  if (i.tipo === "commessa" && aperte.length > 0 && !i.faseId) manca.push("Nessuna lavorazione scelta");
  if (i.mezzi.length === 0) manca.push("Nessun mezzo assegnato");
  for (const k of mancaAbilitazione) manca.push(`Nessuno ha l'abilitazione «${ABILITAZIONI.find((a) => a.chiave === k)?.nome ?? k}»`);

  const indirizzo = i.indirizzo ?? "";

  return (
    <Dialog open={aperto} onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <DialogContent className="max-h-[88vh] w-[min(46rem,96vw)] max-w-none overflow-y-auto">
        <DialogHeader className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: coloreIntervento(i) }} aria-hidden="true" />
            <DialogTitle className="text-base">{i.titolo}</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            {[i.codice, commessa?.descrizione, g ? testoGiornoCantiere(g) : null].filter(Boolean).join(" · ") || "Intervento della giornata"}
          </DialogDescription>
        </DialogHeader>

        {/* Quello che si fa più spesso: chiamare, aprire la commessa, andarci. */}
        <div className="flex flex-wrap gap-1.5">
          {i.tipo === "manutenzione" && i.fonteId && (
            <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
              <a href={`/azienda/assistenza/${i.fonteId}`} target="_blank" rel="noreferrer"><Wrench className="h-3.5 w-3.5" /> Apri assistenza <ExternalLink className="h-3 w-3 opacity-60" /></a>
            </Button>
          )}
          {i.orderId && (
            <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
              <a href={`/azienda/ordini/${i.orderId}`} target="_blank" rel="noreferrer"><HardHat className="h-3.5 w-3.5" /> Apri la commessa <ExternalLink className="h-3 w-3 opacity-60" /></a>
            </Button>
          )}
          {commessa?.telefono && (
            <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
              <a href={`tel:${commessa.telefono.replace(/\s/g, "")}`}><Phone className="h-3.5 w-3.5" /> {commessa.telefono}</a>
            </Button>
          )}
          {(i.indirizzo || commessa?.indirizzo) && (
            <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.indirizzo || commessa!.indirizzo!)}`} target="_blank" rel="noreferrer">
                <MapPin className="h-3.5 w-3.5" /> Vai col navigatore
              </a>
            </Button>
          )}
        </div>

        {manca.length > 0 && (
          <div className="rounded-lg bg-orange-50 px-3 py-2 ring-1 ring-orange-200">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-900">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Cosa manca
            </p>
            <ul className="mt-1 space-y-0.5">
              {manca.map((m) => <li key={m} className="text-[11px] text-orange-900">· {m}</li>)}
              {capoProposto && (
                <li className="pt-0.5">
                  <button type="button" onClick={() => onCambia({ capoId: capoProposto })}
                    className="rounded bg-orange-200 px-1.5 py-0.5 text-[11px] font-semibold text-orange-900 hover:bg-orange-300">
                    Metti {personaDi.get(capoProposto)?.nome ?? "lui"} come capo
                  </button>
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Sezione titolo="Dove si va">
            {/* La stessa ricerca degli altri campi indirizzo: si sceglie quello
                esatto e arrivano le coordinate, così il punto finisce sulla
                mappa dei giri e prende il meteo giusto. */}
            <CampoIndirizzo
              value={indirizzo}
              onChange={(t) => onCambia({ indirizzo: t || null, punto: null })}
              onScegli={(x) => onCambia({
                indirizzo: x.testo || x.etichetta || indirizzo,
                punto: typeof x.lat === "number" && typeof x.lng === "number" ? { lat: x.lat, lng: x.lng } : null,
              })}
              placeholder={commessa?.indirizzo ?? "Via, città"}
              className="h-8 text-xs"
              aria-label="Indirizzo dell'intervento"
            />
            {i.punto
              ? <p className="text-[10px] text-emerald-700">Posizione trovata: va sulla mappa dei giri e prende il meteo di lì.</p>
              : indirizzo
                ? <p className="text-[10px] text-orange-700">Scegli un suggerimento per avere la posizione esatta sulla mappa.</p>
                : commessa?.indirizzo
                  ? <p className="text-[10px] text-slate-400">Dalla commessa: {commessa.indirizzo}</p>
                  : null}
          </Sezione>

          <Sezione titolo="Quando">
            <div className="grid grid-cols-3 gap-1">
              {([["prima", "Prima"], [null, "In giornata"], ["dopo", "Dopo"]] as const).map(([m, etichetta]) => (
                <button key={etichetta} type="button" aria-pressed={!i.inizio && (i.momento ?? null) === m}
                  onClick={() => onCambia({ inizio: null, fine: null, momento: m })}
                  className={cn("rounded px-1 py-1 text-[11px] leading-tight",
                    !i.inizio && (i.momento ?? null) === m ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 font-semibold" : "bg-slate-50 text-slate-700 hover:bg-orange-50")}>
                  {etichetta}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <Input aria-label="Ora d'inizio" type="time" value={i.inizio ?? ""} className="h-8 text-xs"
                onChange={(e) => onCambia({ inizio: e.target.value || null, fine: e.target.value ? i.fine : null, momento: e.target.value ? null : i.momento })} />
              <span className="text-[10px] text-slate-400">→</span>
              <Input aria-label="Ora di fine" type="time" title={i.fine==="24:00"?"Mezzanotte a fine giornata":undefined} value={i.fine==="24:00"?"00:00":i.fine ?? ""} disabled={!i.inizio} className="h-8 text-xs"
                onChange={(e) => onCambia({ fine: e.target.value==="00:00"&&i.inizio?"24:00":e.target.value || null })} />
              {i.fine==="24:00"&&<span className="text-xs">+1 giorno</span>}
              {ore != null && <span className="shrink-0 text-[10px] tabular-nums text-slate-400">{Math.round(ore * 10) / 10} h</span>}
            </div>
            {orario && (
              <p role="alert" className="text-[11px] text-rose-700">
                {orario === "fine_prima" ? "La fine viene prima dell'inizio. Se il turno passa la mezzanotte, qui metti 00:00 e il resto nel giorno dopo." : "Manca l'ora di inizio."}
              </p>
            )}
            {meteo && (
              <p className="flex items-center gap-1 text-xs text-slate-600">
                <IconaMeteo codice={meteo.code} /> {weatherCodeToLabel(meteo.code)} · {Math.round(meteo.minTemp)}–{Math.round(meteo.maxTemp)}°C
                {meteo.precip >= 1 && <span className="font-medium text-sky-700">· {meteo.precip.toLocaleString("it-IT")} mm</span>}
              </p>
            )}
          </Sezione>
        </div>

        <section className="space-y-1" aria-label="Abilitazioni che servono">
          <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Cosa serve saper usare qui</h4>
          <div className="flex flex-wrap gap-1">
            {ABILITAZIONI.map((a) => {
              const scelta = (i.richiede ?? []).includes(a.chiave);
              const manca = mancaAbilitazione.includes(a.chiave);
              return (
                <button key={a.chiave} type="button" aria-pressed={scelta}
                  onClick={() => onCambia({ richiede: scelta ? (i.richiede ?? []).filter((x) => x !== a.chiave) : [...(i.richiede ?? []), a.chiave] })}
                  className={cn("rounded-full px-2 py-0.5 text-[11px] ring-1", manca ? "bg-rose-50 text-rose-700 ring-rose-200" : scelta ? "bg-violet-50 text-violet-800 ring-violet-200" : "text-slate-500 ring-slate-200 hover:ring-slate-300")}>
                  {a.nome}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-slate-400">Si controlla sui corsi di sicurezza validi del Personale: se nessuno della squadra ce l'ha, la giornata lo segnala.</p>
        </section>

        <section className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Chi esce ({i.persone.length}{i.servono ? ` su ${i.servono}` : ""})
            </h4>
            <label className="flex items-center gap-1 text-[10px] text-slate-400">
              Ne servono
              <Input type="number" min={1} max={20} value={i.servono ?? ""} aria-label="Quante persone servono"
                onChange={(e) => onCambia({ servono: e.target.value ? Number(e.target.value) : null })}
                className="h-6 w-14 px-1 text-center text-[11px]" placeholder="—" />
            </label>
          </div>
          {i.persone.length === 0 && !(i.esterni?.length) ? (
            <p className="text-xs text-slate-400">Nessuno: trascina qui le persone dalla giornata.</p>
          ) : (
            <ul className="space-y-1">
              {i.persone.map((id) => {
                const p = personaDi.get(id);
                if (!p) return null;
                const capo = i.capoId === id;
                const esito = esitoSera(i, p.consuntivo);
                return (
                  <li key={id} className="flex items-center gap-2 rounded-md bg-slate-50 px-2 py-1">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
                      style={{ backgroundColor: p.colore || "#64748B" }} aria-hidden="true">
                      {`${p.nome?.[0] ?? ""}${p.cognome?.[0] ?? ""}`.toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-slate-800">
                        {nome(id)}
                        {capo && <Crown className="ml-1 inline h-3 w-3 text-orange-500" aria-label="Capocantiere" />}
                      </span>
                      <span className="block truncate text-[10px] text-slate-400">
                        {p.fuoriElenco ? p.mansione : [squadraDellaPersona.get(id)?.nome, p.ruolo === "altro" ? "ufficio" : p.ruolo, p.haApp ? null : "senza app"].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {p.fuoriElenco && <span className="shrink-0 rounded bg-orange-100 px-1 text-[10px] font-medium text-orange-900">{p.fuoriElenco}</span>}
                    {assenti.has(id) && <span className="shrink-0 rounded bg-rose-100 px-1 text-[10px] font-medium text-rose-700">{p.assenza ?? "assente"}</span>}
                    {senzaDocumenti.has(id) && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-label="Documenti scaduti" />}
                    {p.consuntivo?.rapportino && <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Rapportino arrivato" />}
                    {visti[id] && !p.consuntivo && <span className="shrink-0 text-[10px] text-sky-600">ha visto</span>}
                    {esito && <span className={cn("h-2 w-2 shrink-0 rounded-full", TONO_SERA[esito].classe)} title={TONO_SERA[esito].testo} />}
                    {!p.fuoriElenco && <button type="button" onClick={() => onCambia({ capoId: capo ? null : id })}
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-white hover:text-orange-600" title={capo ? "Togli capocantiere" : "Fai capocantiere"}>
                      <Crown className="h-3.5 w-3.5" />
                    </button>}
                    <button type="button" onClick={() => onTogliRisorsa({ tipo: "persona", id })}
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-white hover:text-rose-600" title="Togli dall'intervento">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
              {(i.esterni ?? []).map((id) => (
                <li key={id} className="flex items-center gap-2 rounded-md bg-violet-50 px-2 py-1 text-xs text-violet-900">
                  <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{esternoDi.get(id)?.nome ?? "Subappaltatore"}</span>
                  {esternoDi.get(id)?.fuoriElenco && <span className="shrink-0 rounded bg-orange-100 px-1 text-[10px] font-medium text-orange-900">{esternoDi.get(id)!.fuoriElenco}</span>}
                  {esternoDi.get(id)?.telefono && <a href={`tel:${esternoDi.get(id)!.telefono!.replace(/\s/g, "")}`} className="shrink-0 underline">{esternoDi.get(id)!.telefono}</a>}
                  <button type="button" onClick={() => onCambia({ esterni: (i.esterni ?? []).filter((x) => x !== id) })}
                    className="shrink-0 rounded p-1 hover:text-rose-600" title="Togli"><X className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Sezione titolo="Mezzi">
          {i.mezzi.length === 0 ? (
            <p className="text-xs text-slate-400">Nessun mezzo: trascinane uno dall'elenco se serve.</p>
          ) : (
            <ul className="flex flex-wrap gap-1">
              {i.mezzi.map((id) => (
                <li key={id} className="inline-flex items-center gap-1 rounded-md bg-orange-50 px-1.5 py-0.5 text-[11px] text-orange-900 ring-1 ring-orange-200">
                  <Truck className="h-3 w-3" aria-hidden="true" />
                  {mezzoDi.get(id)?.nome ?? "Mezzo"}
                  {mezzoDi.get(id)?.targa && <span className="text-orange-700/70">{mezzoDi.get(id)!.targa}</span>}
                  {mezzoDi.get(id)?.fuoriElenco && <span className="font-medium">· {mezzoDi.get(id)!.fuoriElenco}</span>}
                  <button type="button" onClick={() => onTogliRisorsa({ tipo: "mezzo", id })} className="rounded p-0.5 hover:text-rose-600" title="Togli">
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Sezione>

        {aperte.length > 0 && (
          <Sezione titolo={`Lavorazioni (${aperte.length})`}>
            <ul className="space-y-0.5">
              {aperte.map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => onCambia({ faseId: i.faseId === f.id ? null : f.id })}
                    className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs",
                      i.faseId === f.id ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 font-medium" : "bg-slate-50 text-slate-700 hover:bg-orange-50")}>
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", i.faseId === f.id ? "bg-orange-400" : f.attivaOggi ? "bg-orange-500" : "bg-slate-300")} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{f.nome}</span>
                    {f.attivaOggi && i.faseId !== f.id && <span className="shrink-0 text-[10px] text-orange-600">in calendario oggi</span>}
                    <span className={cn("shrink-0 tabular-nums", i.faseId === f.id ? "segno-marchio text-orange-600 dark:text-orange-300" : "text-slate-400")}>{Math.round(f.percentuale)}%</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-[10px] text-slate-400">La lavorazione scelta è quella che l'operaio vede nell'app e che si propone nel rapportino.</p>
          </Sezione>
        )}

        {merce.length > 0 && (
          <Sezione titolo="Merce in arrivo">
            <ul className="space-y-0.5">
              {merce.map((m) => (
                <li key={m.id} className="flex items-center gap-1.5 rounded-md bg-orange-50/70 px-2 py-1 text-[11px] text-slate-700">
                  <Package className="h-3 w-3 shrink-0 text-orange-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{m.fornitore ?? "Fornitore"} · {m.numero}</span>
                  <span className="shrink-0 text-slate-500">{m.magazzino ? `in magazzino ${m.magazzino}` : "in cantiere"}</span>
                </li>
              ))}
            </ul>
          </Sezione>
        )}

        <Sezione titolo="Cosa sapere">
          <Textarea rows={3} value={i.note ?? ""} onChange={(e) => onCambia({ note: e.target.value || null })}
            placeholder="Chiavi dal portiere, scala B, chiamare prima…" className="resize-none text-xs" aria-label="Note dell'intervento" />
          <ContatoreTesto testo={i.note ?? ""} max={MAX_NOTA} />
          <p className="text-[10px] text-slate-400">Le note le legge chi esce, nell'app di cantiere.</p>
        </Sezione>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={onDuplica}><Copy className="h-3.5 w-3.5" /> Un altro qui</Button>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => onFisso(1)}><CalendarRange className="h-3.5 w-3.5" /> {etichettaAnche(prossimo, oggiRoma())}</Button>
          {fineLavori && fineLavori > giorno && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => onFisso("fine")}>
              <CalendarRange className="h-3.5 w-3.5" /> Fino al {fineLavori.slice(8, 10)}/{fineLavori.slice(5, 7)}
            </Button>
          )}
          {i.persone.length >= 2 && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={onSalvaSquadra}><Users className="h-3.5 w-3.5" /> Salva come squadra</Button>
          )}
          <span className="flex-1" />
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-rose-600 hover:text-rose-700" onClick={() => { onTogli(); onChiudi(); }}>
            <Trash2 className="h-3.5 w-3.5" /> Togli dalla giornata
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
