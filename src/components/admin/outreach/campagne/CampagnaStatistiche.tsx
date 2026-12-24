/**
 * Statistiche di una campagna cold (o di tutte): numeri onesti su chi è stato
 * contattato davvero, quale email fa rispondere, come stanno le caselle e
 * quando partono i prossimi invii.
 *
 * Scelte:
 *  - i tassi di risposta si calcolano sui CONTATTATI, non sulle email: 1
 *    risposta su 3 email alla stessa persona è 1 persona su 1;
 *  - le aperture si mostrano solo se la campagna le traccia: con il testo
 *    semplice senza pixel un «0% aperte» è falso, non basso;
 *  - il grafico giornaliero guarda indietro (inviate, fatti) E avanti (stima al
 *    ritmo vero delle caselle): la data scritta in coda è un minimo, non una
 *    promessa — con 45 email al giorno la coda diceva «tutti entro martedì».
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { MessageSquareReply, Table2, BarChart3, Server, Trophy, CalendarClock } from "lucide-react";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Avviso, Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useCampagnaStatistiche, oggiRoma, type StatisticheCampagna, type CampagnaRiepilogo } from "./useCampagneOutreach";
import {
  percentuale, oggettoLeggibile, passoMigliore, etichettaCanale, STATO_CAMPAGNA, numero, giorniLeggibili, followupSchiacciati, rimbalziAlti,
  type StimaTempi, type RitmoBrand,
} from "./campagneFasi";
import { StatoCampagna } from "./CampagnaSelettore";
import { ordinaCaselle, riassuntoCaselle, casellaARischio, STATO_CASELLA, type OrdineCaselle } from "./statisticheCaselle";

const CASELLE_VISIBILI = 10;

type Stima = StimaTempi & { brand: RitmoBrand };

const GIORNI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const it = numero;

/** «390 · 8,2%», o il solo numero finché non c'è su cosa calcolare la quota. */
const conQuota = (n: number, su: number) => (su ? `${it(n)} · ${percentuale(n, su)}` : it(n));

function dataCorta(iso: string | null | undefined, conOra = false): string {
  if (!iso) return "—";
  const d = new Date(iso);
  // L'anno solo quando non è quello in corso: «gio 6 apr» di due anni dopo non si capiva.
  const anno = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : "";
  const g = `${GIORNI[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()]}${anno}`;
  return conOra ? `${g}, ${d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : g;
}

function ore(h: number | null | undefined): string {
  if (h == null) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${(Math.round(h * 10) / 10).toLocaleString("it-IT")} h`;
  return `${it(Math.round(h / 24))} giorni`;
}

const ESITO: Record<string, { etichetta: string; nota: string }> = {
  interessato: { etichetta: "Interessati", nota: "vogliono saperne di più" },
  domanda: { etichetta: "Domande", nota: "chiedono prezzi o dettagli" },
  non_interessato: { etichetta: "Non interessati", nota: "hanno detto di no" },
  disiscrizione: { etichetta: "Disiscrizioni", nota: "chiedono di non ricevere più" },
  altro: { etichetta: "Altro", nota: "da leggere" },
  da_classificare: { etichetta: "Da classificare", nota: "l'AI non le ha ancora lette" },
  opportunita_creata: { etichetta: "Diventate opportunità", nota: "collegate al CRM in automatico" },
  vinta: { etichetta: "Vinte", nota: "contratto chiuso" },
};

export function CampagnaStatistiche({ companyId, campagna, campagne, stime, onScegli }: {
  companyId: string;
  /** null = tutte le campagne */
  campagna: CampagnaRiepilogo | null;
  campagne: CampagnaRiepilogo[];
  /** stima dei tempi: una per la campagna, o una per brand nella panoramica */
  stime: Stima[];
  onScegli: (id: string) => void;
}) {
  const q = useCampagnaStatistiche(companyId, campagna?.sequence_id ?? null);

  if (q.isLoading) return <Scheletro />;
  if (q.error || !q.data) {
    return <Avviso ruolo="alert">Non riesco a caricare le statistiche. Riprova tra poco.</Avviso>;
  }
  return (
    <div className={cn("space-y-3 transition-opacity", q.isFetching && "opacity-80")}>
      <Contenuto s={q.data} campagna={campagna} campagne={campagne} stime={stime} onScegli={onScegli} />
    </div>
  );
}

function Contenuto({ s, campagna, campagne, stime, onScegli }: {
  s: StatisticheCampagna; campagna: CampagnaRiepilogo | null; campagne: CampagnaRiepilogo[]; stime: Stima[]; onScegli: (id: string) => void;
}) {
  const t = s.totali;
  const m = s.messaggi;
  const tassoRimbalzo = m.inviati ? t.rimbalzati / m.inviati : 0;

  return (
    <>
      <NumeriPagina titolo="Come sta andando" icona={BarChart3} numeri={[
        { nome: "Contattati", valore: conQuota(t.contattati, t.iscritti), spiega: `Hanno ricevuto almeno un'email, su ${it(t.iscritti)} iscritti` },
        { nome: "Iscritti", valore: it(t.iscritti) },
        { nome: "Risposte", valore: conQuota(t.risposte, t.contattati), spiega: "Sui contattati" },
        { nome: "Interessati", valore: conQuota(t.interessati, t.contattati), spiega: "Con le domande, sui contattati", tono: t.interessati > 0 ? "buono" : undefined },
        { nome: "Email inviate", valore: it(m.inviati) },
        { nome: "In coda", valore: it(m.programmati) },
        { nome: "Rimbalzi", valore: conQuota(t.rimbalzati, m.inviati), spiega: tassoRimbalzo > 0.03 ? "Degli invii: sopra il 3%, controlla la lista" : "Degli invii", tono: tassoRimbalzo > 0.03 ? "attenzione" : undefined },
        ...(t.esclusi ? [{ nome: "Esclusi prima dell'invio", valore: it(t.esclusi) }] : []),
        ...(t.disiscritti ? [{ nome: "Disiscritti", valore: it(t.disiscritti) }] : []),
        ...(s.aperture_tracciate ? [{ nome: "Aperture", valore: conQuota(m.aperti, m.inviati), spiega: "Delle email inviate" }] : []),
        { nome: "Tempo di risposta", valore: ore(m.ore_mediane_risposta), spiega: "A metà di chi risponde, dalla prima email" },
      ]} />
      {!s.aperture_tracciate && (
        <p className="px-1 text-xs text-muted-foreground">
          Aperture non misurate: {campagna ? "questa campagna manda" : "le campagne mandano"} testo semplice senza pixel di tracciamento, per arrivare in Posta in arrivo.
        </p>
      )}

      <GraficoGiorni giorni={s.giorni} stime={stime} />

      <RendimentoPassi s={s} ramificata={campagna?.ramificata ?? !campagna} />

      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Esiti s={s} />
        <Caselle s={s} />
      </div>

      <RitmoETempi s={s} stime={stime} campagna={campagna} campagne={campagne} />

      {!campagna && campagne.length > 0 && <Confronto campagne={campagne} onScegli={onScegli} />}
    </>
  );
}

// ── Invii giorno per giorno: fatti (inviate) e stima (al ritmo delle caselle), risposte sotto ──

interface PuntoGiorno { giorno: string; etichetta: string; inviati: number; stima: number; risposte: number }

function GraficoGiorni({ giorni, stime }: { giorni: StatisticheCampagna["giorni"]; stime: Stima[] }) {
  const [tabella, setTabella] = useState(false);
  const oggi = oggiRoma();
  const dati: PuntoGiorno[] = useMemo(() => {
    // La stima arriva da stimaTempi (oggi compreso, quello che resta da spedire
    // oggi); nella panoramica si sommano i brand.
    const stimaPer = new Map<string, number>();
    for (const st of stime) for (const g of st.perGiorno) stimaPer.set(g.giorno, (stimaPer.get(g.giorno) ?? 0) + g.stima);
    return giorni.map((g) => {
      const d = new Date(`${g.giorno}T12:00:00`);
      return {
        giorno: g.giorno,
        etichetta: g.giorno === oggi ? "oggi" : `${GIORNI[d.getDay()]} ${d.getDate()}`,
        inviati: g.giorno <= oggi ? g.inviati : 0,
        stima: g.giorno >= oggi ? stimaPer.get(g.giorno) ?? 0 : 0,
        risposte: g.risposte,
      };
    });
  }, [giorni, stime, oggi]);
  const risposteTot = dati.reduce((s, d) => s + d.risposte, 0);
  const vuoto = dati.every((d) => !d.inviati && !d.stima);
  const conStima = stime.length > 0;

  // Campagna ferma e due settimane senza invii: un grafico di zeri alto 300 px
  // non dice niente che una riga non dica.
  // Vale anche con una stima che è zero tutti i giorni (campagne attive senza
  // nessuno in partenza): il riquadro restava alto e bianco.
  if (vuoto && risposteTot === 0) {
    return (
      <p className="rounded-xl border bg-card px-3 py-2 text-xs text-muted-foreground">
        Invii giorno per giorno: nessun invio e nessuna risposta nelle ultime due settimane, e niente in partenza nelle prossime due.
      </p>
    );
  }

  return (
    <Riquadro
      icona={BarChart3}
      titolo="Invii giorno per giorno"
      tabella={tabella}
      piede={conStima
        ? "Le ultime due settimane come sono andate e le prossime due come andranno al ritmo delle caselle: giorni d'invio, tetti e warm-up compresi."
        : "Le ultime due settimane. Nessuna stima: la campagna è ferma o il brand non ha caselle attive."}
      destra={
        <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => setTabella((v) => !v)} aria-pressed={tabella}>
          {tabella ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />} {tabella ? "Grafico" : "Tabella"}
        </Button>
      }
    >
      <div className="[--serie-invii:hsl(var(--primary))] [--serie-risposte:#059669]">
        {tabella ? (
          <Table wrapperClassName="max-h-80">
            <TableHeader>
              <TableRow><TableHead>Giorno</TableHead><TableHead className="text-right">Inviate</TableHead><TableHead className="text-right">Stima</TableHead><TableHead className="text-right">Risposte</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {dati.map((d) => (
                <TableRow key={d.giorno} className={cn(d.giorno === oggi && "bg-muted/40 font-medium")}>
                  <TableCell>{dataCorta(`${d.giorno}T12:00:00`)}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.giorno <= oggi ? it(d.inviati) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.giorno >= oggi && conStima ? it(d.stima) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.giorno <= oggi ? it(d.risposte) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--serie-invii)]" /> Inviate</span>
              {conStima && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--serie-invii)] opacity-35" /> Stima dei prossimi giorni</span>}
            </div>
            <div className="relative">
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={dati} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="etichetta" tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} interval="preserveStartEnd" minTickGap={10} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={44}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickFormatter={(v: number) => it(v)} />
                  <Tooltip content={<SuggerimentoGiorno oggi={oggi} />} cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.6 }} />
                  <ReferenceLine x="oggi" stroke="hsl(var(--foreground))" strokeOpacity={0.25} />
                  <Bar dataKey="inviati" name="Inviate" stackId="g" maxBarSize={22} fill="var(--serie-invii)"
                    shape={(p: unknown) => <BarraArrotondata {...(p as FormaBarra)} cima={!((p as FormaBarra).payload?.stima)} />} />
                  <Bar dataKey="stima" name="Stima" stackId="g" maxBarSize={22} fill="var(--serie-invii)"
                    shape={(p: unknown) => <BarraArrotondata {...(p as FormaBarra)} fillOpacity={0.35} cima stacco={!!(p as FormaBarra).payload?.inviati} />} />
                </BarChart>
              </ResponsiveContainer>
              {vuoto && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="rounded-md bg-background/85 px-3 py-1.5 text-xs text-muted-foreground shadow-sm">Nessun invio in questo periodo.</span>
                </div>
              )}
            </div>
            {risposteTot === 0 ? (
              <p className="mt-2 flex items-center gap-1.5 border-t border-border pt-2 text-xs text-muted-foreground">
                <span className="h-2.5 w-2.5 rounded-sm bg-[var(--serie-risposte)]" /> Nessuna risposta nelle ultime due settimane.
              </p>
            ) : (
            <div className="mt-3 border-t border-border pt-2">
              <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="h-2.5 w-2.5 rounded-sm bg-[var(--serie-risposte)]" /> Risposte
                <span className="text-muted-foreground">· {risposteTot ? `${it(risposteTot)} nelle ultime due settimane` : "nessuna nelle ultime due settimane"}</span>
              </div>
              <ResponsiveContainer width="100%" height={64}>
                <BarChart data={dati} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                  <XAxis dataKey="etichetta" hide />
                  <YAxis allowDecimals={false} width={44} tickLine={false} axisLine={false}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickCount={2} tickFormatter={(v: number) => it(v)} />
                  <Tooltip content={<SuggerimentoGiorno oggi={oggi} />} cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.6 }} />
                  <ReferenceLine x="oggi" stroke="hsl(var(--foreground))" strokeOpacity={0.25} />
                  <Bar dataKey="risposte" name="Risposte" maxBarSize={22} fill="var(--serie-risposte)"
                    shape={(p: unknown) => <BarraArrotondata {...(p as FormaBarra)} cima />} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            )}
          </>
        )}
      </div>
    </Riquadro>
  );
}

interface FormaBarra { x?: number; y?: number; width?: number; height?: number; fill?: string; fillOpacity?: number; payload?: PuntoGiorno }

/** Barra con gli angoli superiori arrotondati (4px) e base dritta; «stacco» lascia 2px di superficie sotto. */
function BarraArrotondata({ x = 0, y = 0, width = 0, height = 0, fill, fillOpacity, cima, stacco }: FormaBarra & { cima?: boolean; stacco?: boolean }) {
  const h = stacco ? height - 2 : height;
  if (h <= 0 || width <= 0) return null;
  const r = cima ? Math.min(4, width / 2, h) : 0;
  const d = `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + h} Z`;
  return <path d={d} fill={fill} fillOpacity={fillOpacity} />;
}

function SuggerimentoGiorno({ active, payload, oggi }: { active?: boolean; payload?: Array<{ payload: PuntoGiorno }>; oggi: string }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const futuro = d.giorno > oggi;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
      <div className="mb-1 text-muted-foreground">{dataCorta(`${d.giorno}T12:00:00`)}</div>
      {!futuro && <RigaSuggerimento colore="var(--serie-invii)" valore={d.inviati} etichetta="inviate" />}
      {d.giorno >= oggi && <RigaSuggerimento colore="var(--serie-invii)" chiaro valore={d.stima} etichetta={futuro ? "stimate" : "ancora da spedire oggi (stima)"} />}
      {!futuro && <RigaSuggerimento colore="var(--serie-risposte)" valore={d.risposte} etichetta={d.risposte === 1 ? "risposta" : "risposte"} />}
    </div>
  );
}

function RigaSuggerimento({ colore, chiaro, valore, etichetta }: { colore: string; chiaro?: boolean; valore: number; etichetta: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-0.5 w-3 rounded-full" style={{ background: colore, opacity: chiaro ? 0.4 : 1 }} aria-hidden />
      <span className="font-semibold tabular-nums text-foreground">{it(valore)}</span>
      <span className="text-muted-foreground">{etichetta}</span>
    </div>
  );
}

// ── Rendimento per email ──

function RendimentoPassi({ s, ramificata }: { s: StatisticheCampagna; ramificata: boolean }) {
  const passi = s.passi;
  const migliore = passoMigliore(passi);
  // Nella panoramica i passi sono di sequenze diverse: il giorno non esiste.
  const conGiorno = passi.some((p) => p.giorno != null);
  if (passi.length === 0) return null;

  return (
    <Riquadro tabella icona={Trophy} titolo="Rendimento per email"
      piede="Una risposta conta per l'ultima email ricevuta prima di rispondere. «In attesa» = l'hanno ricevuta e aspettano la successiva.">
      <Table>
        <TableHeader className="max-md:sr-only">
          <TableRow>
            <TableHead>Email</TableHead>{!ramificata && <TableHead>Oggetto</TableHead>}{conGiorno && <TableHead>Quando</TableHead>}
            <TableHead className="text-right">Inviate</TableHead><TableHead className="text-right">Risposte</TableHead><TableHead className="text-right">Tasso di risposta</TableHead>
            <TableHead className="text-right">Interessati</TableHead><TableHead className="text-right">Rimbalzi</TableHead><TableHead className="text-right">In attesa</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {passi.map((p) => {
            const ogg = oggettoLeggibile(p.oggetto);
            return (
              <RigaScheda key={p.passo} className={cn(p.inviati === 0 && "text-muted-foreground")}>
                <TableCell className="font-medium max-md:col-span-2">
                  {ramificata ? `Messaggio ${p.passo}` : `${etichettaCanale(p.canale)} ${p.passo}`}
                  {migliore === p.passo && <span className="text-xs text-emerald-700 dark:text-emerald-400"> · fa rispondere di più</span>}
                </TableCell>
                {!ramificata && (
                  <Dato nome="Oggetto" className="max-w-80 truncate max-md:col-span-2" title={p.oggetto ?? undefined}>
                    {ogg.testo}{ogg.varianti > 0 && ` · +${ogg.varianti} ${ogg.varianti === 1 ? "variante" : "varianti"}`}
                  </Dato>
                )}
                {conGiorno && <Dato nome="Quando">{p.giorno != null ? `giorno ${p.giorno}` : "—"}</Dato>}
                <Dato nome="Inviate" className="text-right tabular-nums">{p.inviati === 0 ? "non ancora" : it(p.inviati)}</Dato>
                <Dato nome="Risposte" className="text-right tabular-nums">{it(p.risposte)}</Dato>
                <Dato nome="Tasso" className="text-right tabular-nums">{percentuale(p.risposte, p.inviati)}</Dato>
                <Dato nome="Interessati" className="text-right tabular-nums">{it(p.interessati)}</Dato>
                <Dato nome="Rimbalzi" className={cn("text-right tabular-nums", p.rimbalzi > 0 && "text-orange-700 dark:text-orange-300")}>{it(p.rimbalzi)}</Dato>
                <Dato nome="In attesa" className="text-right tabular-nums">{it(p.in_attesa)}</Dato>
              </RigaScheda>
            );
          })}
        </TableBody>
      </Table>
    </Riquadro>
  );
}

// ── Esiti delle risposte ──

function Esiti({ s }: { s: StatisticheCampagna }) {
  const totale = s.esiti.reduce((a, e) => a + e.contatti, 0);
  // Le opportunità non sono un "esito" della risposta (un interessato può
  // ancora non essere diventato opportunità): righe sintetiche in coda alla
  // stessa lista, stesso rendering, percentuale calcolata sullo stesso
  // `totale` (risposte) — "opportunità create: 5 · 25%" si legge "25% delle
  // risposte totali", un numero corretto perché sono un sotto-insieme.
  const righe = [
    ...s.esiti,
    ...(s.totali.opportunita_create > 0 ? [{ esito: "opportunita_creata", contatti: s.totali.opportunita_create }] : []),
    ...(s.totali.opportunita_vinte > 0 ? [{ esito: "vinta", contatti: s.totali.opportunita_vinte }] : []),
  ];
  return (
    <Riquadro tabella icona={MessageSquareReply} titolo="Com'è andata con chi ha risposto"
      piede={`${it(totale)} ${totale === 1 ? "persona ha" : "persone hanno"} risposto; l'AI legge ogni risposta e la classifica.`}
      vuoto={totale === 0 && "Ancora nessuna risposta. Le autorisposte (fuori ufficio, no-reply) non contano."}>
      <Table>
        <TableHeader><TableRow><TableHead>Esito</TableHead><TableHead className="max-sm:hidden">Cosa vuol dire</TableHead><TableHead className="text-right">Persone</TableHead><TableHead className="text-right">Quota</TableHead></TableRow></TableHeader>
        <TableBody>
          {righe.map((e) => {
            const info = ESITO[e.esito] ?? { etichetta: e.esito, nota: "" };
            return (
              <TableRow key={e.esito}>
                <TableCell className="font-medium" title={info.nota}>{info.etichetta}</TableCell>
                <TableCell className="text-muted-foreground max-sm:hidden">
                  {info.nota}{e.esito === "da_classificare" && <Link to="/admin/marketing?tab=posta" className="ml-1.5 text-primary hover:underline">leggile nella Posta</Link>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{it(e.contatti)}</TableCell>
                <TableCell className="text-right tabular-nums">{percentuale(e.contatti, totale)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Riquadro>
  );
}

// ── Caselle ──

function Caselle({ s }: { s: StatisticheCampagna }) {
  const [ordine, setOrdine] = useState<OrdineCaselle>("inviati");
  const [tutte, setTutte] = useState(false);
  const conProgrammati = s.caselle.some((c) => c.programmati > 0);
  const ordinate = useMemo(() => ordinaCaselle(s.caselle, ordine), [s.caselle, ordine]);
  const visibili = tutte ? ordinate : ordinate.slice(0, CASELLE_VISIBILI);
  const intestazione = (chiave: OrdineCaselle, etichetta: string, titolo: string) => (
    <TableHead className="text-right">
      <button
        type="button"
        onClick={() => setOrdine(chiave)}
        aria-pressed={ordine === chiave}
        title={titolo}
        className={cn("hover:text-foreground", ordine === chiave && "text-foreground underline underline-offset-4")}
      >
        {etichetta}
      </button>
    </TableHead>
  );
  return (
    <Riquadro tabella icona={Server} titolo={s.caselle.length ? `Caselle usate · ${it(s.caselle.length)}` : "Caselle usate"}
      piede={[s.caselle.length ? riassuntoCaselle(s.caselle) : "Da quale indirizzo partono le email e come rispondono i destinatari.",
        !conProgrammati && s.messaggi.programmati > 0 && "Le email in programma si assegnano a una casella solo al momento dell'invio."].filter(Boolean).join(" ")}
      vuoto={s.caselle.length === 0 && "Nessuna email ancora partita."}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Casella</TableHead><TableHead>Stato</TableHead>
            {intestazione("inviati", "Inviate", "Ordina per email inviate")}
            {conProgrammati && <TableHead className="text-right">In programma</TableHead>}
            {intestazione("risposte", "Risposte", "Ordina per tasso di risposta")}
            {intestazione("rimbalzi", "Rimbalzi", "Ordina per tasso di rimbalzo (da 20 invii in su)")}
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibili.map((c) => {
            const rischio = casellaARischio(c);
            return (
              <TableRow key={c.id}>
                <TableCell className="max-w-56 truncate font-medium" title={c.email}>{c.email}</TableCell>
                <TableCell className="text-muted-foreground">{STATO_CASELLA[c.stato] ?? c.stato}</TableCell>
                <TableCell className="text-right tabular-nums">{it(c.inviati)}</TableCell>
                {conProgrammati && <TableCell className="text-right tabular-nums">{it(c.programmati)}</TableCell>}
                <TableCell className="text-right tabular-nums">{it(c.risposte)} · {percentuale(c.risposte, c.inviati)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", rischio && "font-medium text-orange-700 dark:text-orange-300")} title={rischio ? "Oltre il 3% degli invii" : undefined}>{it(c.rimbalzi)} · {percentuale(c.rimbalzi, c.inviati)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {ordinate.length > CASELLE_VISIBILI && (
        <Button size="sm" variant="ghost" className="h-8 w-full rounded-none border-t text-xs" aria-expanded={tutte} onClick={() => setTutte((v) => !v)}>
          {tutte ? "Mostra le prime 10" : `Mostra tutte (${it(ordinate.length)})`}
        </Button>
      )}
    </Riquadro>
  );
}

// ── Ritmo e tempi: quando finiscono davvero, al ritmo delle caselle ──

function RitmoETempi({ s, stime, campagna, campagne }: {
  s: StatisticheCampagna; stime: Stima[]; campagna: CampagnaRiepilogo | null; campagne: CampagnaRiepilogo[];
}) {
  const m = s.messaggi;
  const ferma = campagna && campagna.stato !== "active";

  return (
    <Riquadro icona={CalendarClock} titolo="Ritmo e tempi"
      piede="Quando finiscono gli invii al ritmo vero delle caselle: la data scritta in coda è un minimo, non una promessa.">
      <div className="space-y-3 text-[13px]">
        {ferma ? (
          <p className="text-muted-foreground">La campagna è {STATO_CAMPAGNA[campagna.stato]?.etichetta.toLowerCase() ?? campagna.stato}: non spedisce, quindi non c'è una stima.</p>
        ) : stime.length === 0 ? (
          <p className="text-muted-foreground">Nessuna stima: il brand non ha caselle attive o è in pausa.</p>
        ) : stime.map((st) => {
          const b = st.brand;
          const nCaselle = b.caselle.length;
          const campagneBrand = campagne.filter((c) => c.brand_id === b.brand_id && c.stato === "active");
          const primi = campagna ? campagna.da_contattare : campagneBrand.reduce((a, c) => a + c.da_contattare, 0);
          const tutti = campagna ? campagna.messaggi_da_mandare : campagneBrand.reduce((a, c) => a + c.messaggi_da_mandare, 0);
          const passi = campagna?.passi ?? 0;
          return (
            <div key={b.brand_id} className="space-y-3">
              <p>
                <span className="font-semibold">{b.brand}</span>: fino a <strong>{it(st.capOggi)}</strong> email al giorno oggi,{" "}
                <strong>{it(st.capRegime)}</strong> a regime · {it(nCaselle)} {nCaselle === 1 ? "casella" : "caselle"}
                {b.nuovi_al_giorno ? ` · al massimo ${it(b.nuovi_al_giorno)} nuovi contatti per casella al giorno` : ""} · spedisce {giorniLeggibili(b.giorni_invio)} dalle {b.ora_inizio} alle {b.ora_fine}.
                {campagna && campagneBrand.length > 1 && (
                  <span className="text-muted-foreground"> Il ritmo è diviso con {campagneBrand.length === 2 ? "l'altra campagna" : `altre ${campagneBrand.length - 1} campagne`} del brand.</span>
                )}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Previsione
                  titolo="Primi contatti"
                  quanti={primi}
                  unita="da contattare"
                  esito={st.primi}
                  oltre={st.oltre && !st.primi}
                />
                <Previsione
                  titolo={campagna ? `Tutta la sequenza${passi ? ` (${passi} email a testa)` : ""}` : "Tutte le sequenze"}
                  quanti={tutti}
                  unita="email se nessuno risponde"
                  esito={st.tutto}
                  oltre={st.oltre}
                />
              </div>
              {primi > 0 && followupSchiacciati(b) && (
                <Avviso>
                    <strong className="font-semibold">I follow-up restano indietro.</strong> Il tetto giornaliero delle caselle è uguale ai nuovi contatti al giorno:
                    finché ci sono primi contatti da mandare si prendono tutti i posti, e la seconda email arriva settimane dopo invece che al giorno previsto.
                    Alzando il tetto delle caselle (Deliverability) e lasciando uguali i nuovi al giorno, i follow-up partono in tempo.
                </Avviso>
              )}
            </div>
          );
        })}
        <p className="border-t pt-3 text-muted-foreground">
          Primo invio <strong className="font-medium text-foreground">{dataCorta(m.primo_invio, true)}</strong> · ultimo invio <strong className="font-medium text-foreground">{dataCorta(m.ultimo_invio, true)}</strong>.
          {" "}Per andare più veloce: più caselle o un tetto giornaliero più alto (Deliverability → caselle), dopo il riscaldamento.
        </p>
      </div>
    </Riquadro>
  );
}

function Previsione({ titolo, quanti, unita, esito, oltre }: {
  titolo: string; quanti: number; unita: string; esito: { giorni: number; fine: Date } | null; oltre: boolean;
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{titolo}</div>
      <div className="mt-0.5">
        <strong className="font-semibold tabular-nums">{it(quanti)}</strong> {unita}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">
        {quanti === 0 ? "niente da mandare"
          : esito ? <>finiti verso <strong className="font-semibold text-foreground">{dataCorta(esito.fine.toISOString())}</strong> · circa {it(esito.giorni)} {esito.giorni === 1 ? "giorno" : "giorni"} d'invio (stima)</>
          : oltre ? "oltre tre anni a questo ritmo"
          : "—"}
      </div>
    </div>
  );
}

// ── Confronto tra campagne (solo nella panoramica) ──

function Confronto({ campagne, onScegli }: { campagne: CampagnaRiepilogo[]; onScegli: (id: string) => void }) {
  return (
    <Riquadro tabella icona={BarChart3} titolo="Confronto tra campagne" nota="Clicca una campagna per vederne il dettaglio.">
      <Table>
        <TableHeader className="max-md:sr-only">
          <TableRow>
            <TableHead>Campagna</TableHead><TableHead>Stato</TableHead><TableHead>Brand</TableHead><TableHead className="text-right">Iscritti</TableHead><TableHead className="text-right">Contattati</TableHead>
            <TableHead className="text-right">% contattati</TableHead><TableHead className="text-right">Risposte</TableHead><TableHead className="text-right">Tasso</TableHead><TableHead className="text-right">Interessati</TableHead><TableHead className="text-right">Rimbalzi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {campagne.map((c) => (
            <RigaScheda key={c.sequence_id} className="cursor-pointer" onClick={() => onScegli(c.sequence_id)}>
              <TableCell className="max-w-80 truncate max-md:col-span-2" title={c.nome}>
                <button type="button" className="font-medium hover:text-primary" onClick={() => onScegli(c.sequence_id)}>{c.nome}</button>
              </TableCell>
              <Dato nome="Stato"><StatoCampagna stato={c.stato} /></Dato>
              <Dato nome="Brand">{c.brand ?? "—"}</Dato>
              <Dato nome="Iscritti" className="text-right tabular-nums">{it(c.iscritti)}</Dato>
              <Dato nome="Contattati" className="text-right tabular-nums">{it(c.contattati)}</Dato>
              <Dato nome="% contattati" className="text-right tabular-nums">{percentuale(c.contattati, c.iscritti)}</Dato>
              <Dato nome="Risposte" className="text-right tabular-nums">{it(c.risposte)}</Dato>
              <Dato nome="Tasso" className="text-right tabular-nums">{percentuale(c.risposte, c.contattati)}</Dato>
              <Dato nome="Interessati" className="text-right tabular-nums">{it(c.interessati)}</Dato>
              <Dato nome="Rimbalzi" className={cn("text-right tabular-nums", rimbalziAlti(c.rimbalzati, c.messaggi_inviati) && "text-orange-700 dark:text-orange-300")}>{it(c.rimbalzati)}</Dato>
            </RigaScheda>
          ))}
        </TableBody>
      </Table>
    </Riquadro>
  );
}

function Scheletro() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="h-[320px] rounded-xl" />
      <Skeleton className="h-[260px] rounded-xl" />
    </div>
  );
}
