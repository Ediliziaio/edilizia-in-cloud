import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Flame, ArrowDown, ShieldCheck, ShieldAlert, ShieldX, AlertTriangle, Target, Plus, Check, Repeat, Info } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FieldLabel, HeatBar, HealthPill, StatusDot } from "./deliverabilityUi";
import { motivoSalute, saluteCasella, tonoCasella } from "./casellePool";
import { useInviatePerCasella } from "./useInviatePerCasella";
import {
  capacitaARegime, capacitaPool, casellaARegime, casellaInServizio, giornoRoma, inviateOggi, pianoPerObiettivo, tettoOggi,
} from "./capacitaOutreach";
import { giriAttesi, giriMancanti, riassuntoScambio, scambioFermo, scambioPerGiorno, type GiroWarmup } from "./warmupScambio";

/**
 * Riscaldamento del pool. Due cose diverse, che la pagina teneva insieme:
 *  1. il TETTO di ogni casella, che sale giorno per giorno fino a quello scelto
 *     (il dispatcher non spedisce oltre);
 *  2. lo SCAMBIO tra caselle (`outreach-warmup`): ognuna manda e riceve qualche
 *     email dalle altre del pool, per farsi una reputazione.
 * Prima si vedeva solo il primo, e con due conti sbagliati: «a regime» sommava i
 * tetti delle caselle ignorando quello dei domini (4.350 al giorno su un pool che
 * ne regge 3.570), e lo stato «Warm-up» restava su caselle che hanno finito la
 * salita da tre mesi — il motore non lo cambia mai.
 */

const BASE = 5;
const STEP = 5;

interface Sender {
  id: string; email: string; status: string; provider: string;
  daily_cap_target: number; warmup_day: number; warmup_base: number | null; warmup_step: number | null;
  warmup_started_on: string | null;
  daily_sent: number; daily_sent_date: string | null;
  bounce_count: number; complaint_count: number;
  connection_status: string | null; sending_domain_id: string | null; brand_id: string | null;
  oauth_connection_id: string | null;
}

const TARGET_PRESETS = [500, 1000, 2000, 5000];
const DEFAULT_TARGET = 1000;
const fmt = (n: number) => n.toLocaleString("it-IT");

export function OutreachWarmupDashboard({ companyId }: { companyId: string }) {
  const [target, setTarget] = useState<number>(DEFAULT_TARGET);
  // Email spedite per casella: la salute va sul tasso (saluteCasella). null = funzione SQL assente.
  const spedite = useInviatePerCasella(companyId).data ?? null;
  const q = useQuery({
    // Chiave nuova a ogni cambio di forma: la cache si salva nel browser.
    queryKey: ["outreach-warmup-dash", "v3", companyId],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const dieciGiorniFa = new Date(Date.now() - 10 * 86_400_000).toISOString();
      const [caselle, domini, brand, giri] = await Promise.all([
        db.from("outreach_sender_accounts")
          .select("id,email,status,provider,daily_cap_target,warmup_day,warmup_base,warmup_step,warmup_started_on,daily_sent,daily_sent_date,bounce_count,complaint_count,connection_status,sending_domain_id,brand_id,oauth_connection_id")
          .eq("company_id", companyId).order("created_at"),
        db.from("outreach_sending_domains").select("id,daily_cap").eq("company_id", companyId),
        db.from("outreach_brands").select("id,status").eq("company_id", companyId),
        db.from("outreach_runs").select("started_at,errore,esito")
          .eq("funzione", "outreach-warmup").gte("started_at", dieciGiorniFa).order("started_at", { ascending: false }).limit(200),
      ]);
      for (const r of [caselle, domini, brand]) if (r.error) throw r.error;
      return {
        senders: (caselle.data ?? []) as Sender[],
        domini: (domini.data ?? []) as { id: string; daily_cap: number | null }[],
        // Un elenco, non un Set: la cache salvata nel browser passa da JSON.
        brandFermi: ((brand.data ?? []) as { id: string; status: string }[])
          .filter((b) => b.status === "paused" || b.status === "archived").map((b) => b.id),
        // Il registro dei giri è di sola lettura per lo staff: se manca, la sezione lo dice.
        giri: giri.error ? null : ((giri.data ?? []) as GiroWarmup[]),
      };
    },
  });

  const senders = useMemo(() => q.data?.senders ?? [], [q.data]);
  const brandFermi = useMemo(() => new Set(q.data?.brandFermi ?? []), [q.data]);
  const domini = useMemo(() => q.data?.domini ?? [], [q.data]);
  const oggi = giornoRoma();

  const inServizio = (r: Sender) => casellaInServizio(r) && !(r.brand_id && brandFermi.has(r.brand_id));
  const rows = senders.map((s) => {
    const cap = tettoOggi(s);
    const base = s.warmup_base ?? BASE;
    const step = Math.max(1, s.warmup_step ?? STEP);
    const pieno = casellaARegime(s);
    const giorniAlRegime = Math.max(0, Math.ceil((s.daily_cap_target - base) / step) - s.warmup_day);
    return { ...s, cap, pieno, giorniAlRegime, health: saluteCasella(s, spedite ? (spedite[s.id] ?? 0) : null), perche: motivoSalute(s, spedite ? (spedite[s.id] ?? 0) : null), spedite: spedite ? (spedite[s.id] ?? 0) : null, inviate: inviateOggi(s, oggi), servizio: inServizio(s) };
  });

  const counts = senders.length;
  const servizio = rows.filter((r) => r.servizio);
  const inSalita = servizio.filter((r) => !r.pieno);
  const capToday = capacitaPool(senders, domini, brandFermi);
  const aRegime = capacitaARegime(senders, domini, brandFermi);
  const sentToday = rows.reduce((a, r) => a + r.inviate, 0);
  const healthOk = rows.filter((r) => r.health === "ok").length;
  const healthWarn = rows.filter((r) => r.health === "attenzione").length;
  const healthRisk = rows.filter((r) => r.health === "a rischio").length;
  const tettoMedio = servizio.length ? servizio.reduce((a, r) => a + r.daily_cap_target, 0) / servizio.length : 40;
  const piano = pianoPerObiettivo(aRegime, target, domini, tettoMedio);
  const copertura = target > 0 ? Math.min(100, Math.round((aRegime / target) * 100)) : 0;

  // Una sola tabella: chi ha la reputazione in bilico, poi chi sta ancora salendo.
  const daGuardare = rows
    .filter((r) => r.health !== "ok" || (r.servizio && !r.pieno))
    .sort((a, b) => {
      const peso = (r: typeof a) => (r.health === "a rischio" ? 0 : r.health === "attenzione" ? 1 : 2);
      return peso(a) - peso(b) || b.bounce_count - a.bounce_count || a.giorniAlRegime - b.giorniAlRegime;
    });

  return (
    <section className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 shadow-sm sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Flame className="h-4 w-4 text-orange-500" /> Riscaldamento caselle
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {counts > 0
              ? <>{counts} caselle, {servizio.length} in servizio · {inSalita.length === 0 ? "tutte al tetto pieno" : `${inSalita.length} ancora in salita`} · oggi {fmt(capToday)} invii possibili, {fmt(sentToday)} fatti.</>
              : "Tetto crescente per casella e scambio di email tra caselle, per farsi una reputazione."}
          </p>
        </div>
        {counts > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <FieldLabel className="mr-0.5">Salute</FieldLabel>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20"><ShieldCheck className="h-3 w-3" /> {healthOk} ok</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20"><ShieldAlert className="h-3 w-3" /> {healthWarn} attenzione</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 ring-1 ring-inset ring-red-600/20"><ShieldX className="h-3 w-3" /> {healthRisk} a rischio</span>
          </div>
        )}
      </header>

      {q.error ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><AlertTriangle className="h-4 w-4 text-destructive" /> Non riesco a leggere le caselle. Riprova tra poco.</p>
      ) : q.isLoading ? (
        <div className="h-40 animate-pulse rounded-xl bg-muted/70" />
      ) : counts === 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-dashed border-border bg-card p-4 text-xs text-muted-foreground">
          <ArrowDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <span>Nessuna casella nel pool. Aggiungine una in <strong className="font-medium text-foreground">Caselle mittenti</strong>: si parte da {BASE} invii al giorno e si sale di {STEP} al giorno.</span>
        </div>
      ) : (
        <>
          {/* Capacità: oggi, a regime coi tetti dei domini, obiettivo */}
          <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              <Cifra etichetta="Oggi" valore={fmt(capToday)} nota={`${fmt(sentToday)} già spediti`} accento="text-emerald-600" />
              <Cifra etichetta="A regime" valore={fmt(aRegime)} nota="col tetto dei domini" />
              <Cifra etichetta="In servizio" valore={fmt(servizio.length)} nota={inSalita.length ? `${inSalita.length} in salita` : "tutte al tetto pieno"} />
              <div className="col-span-2 sm:col-span-1">
                <FieldLabel className="flex items-center gap-1"><Target className="h-3 w-3" /> Obiettivo al giorno</FieldLabel>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {TARGET_PRESETS.map((p) => (
                    <button key={p} type="button" onClick={() => setTarget(p)} aria-pressed={target === p}
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${target === p ? "bg-primary text-primary-foreground ring-primary" : "bg-card text-muted-foreground ring-border hover:bg-muted"}`}>
                      {fmt(p)}
                    </button>
                  ))}
                  <Input type="number" min={0} value={target} onChange={(e) => setTarget(Math.max(0, Number(e.target.value) || 0))}
                    className="h-6 w-20 px-1.5 text-[11px]" aria-label="Obiettivo invii al giorno" />
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <HeatBar pct={copertura} height="h-1.5" className="flex-1" indicatorClassName={piano.coperto ? "bg-emerald-500" : "bg-primary"} />
              <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{fmt(aRegime)}/{fmt(target)} · {copertura}%</span>
            </div>
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-muted-foreground">
              {"mancano" in piano ? (
                <><Plus className="mt-px h-3.5 w-3.5 shrink-0 text-amber-500" />
                  Mancano <strong className="font-medium text-foreground">{fmt(piano.mancano)}</strong> invii al giorno: servono circa <strong className="font-medium text-foreground">{piano.dominiNuovi} {piano.dominiNuovi === 1 ? "dominio nuovo" : "domini nuovi"}</strong> da {piano.tettoDominio}/g con {piano.casellePerDominio} caselle ciascuno. Aggiungere caselle ai domini già pieni non aggiunge niente; le nuove partono in salita.</>
              ) : (
                <><Check className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-500" /> A regime il pool regge {fmt(target)} invii al giorno.</>
              )}
            </p>
          </div>

          <ScambioCaselle giri={q.data?.giri ?? null} senders={senders} />

          {daGuardare.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="border-b border-border bg-muted/30 px-3 py-1.5 text-[11px] font-semibold text-foreground">
                Caselle da guardare · {daGuardare.length}
                <span className="ml-1.5 font-normal text-muted-foreground">{spedite ? "rimbalzi o rifiuti per spam in proporzione alle email spedite" : "rimbalzi o rifiuti per spam (sul numero: manca il conto delle spedite)"}, o tetto ancora in salita</span>
              </div>
              <div className="max-h-[320px] overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr className="border-b border-border text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-1.5">Casella</th>
                      <th className="px-2 py-1.5 max-sm:hidden">Stato</th>
                      <th className="px-2 py-1.5 text-right">Rimbalzi</th>
                      <th className="px-2 py-1.5 text-right max-sm:hidden" title="Email rifiutate dal server del destinatario come spam («550 Spam Rejected»), contate a ogni tentativo, più le segnalazioni di spam. Non mettono in pausa la casella: la pausa automatica scatta solo all'arrivo di un rimbalzo.">Rifiuti spam</th>
                      <th className="px-2 py-1.5 text-right max-sm:hidden">Tetto</th>
                      <th className="px-3 py-1.5 text-right">Salute</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daGuardare.map((r) => (
                      <tr key={r.id} className={`border-b border-border/60 last:border-0 ${r.status === "paused" || r.status === "disabled" ? "opacity-60" : ""}`}>
                        <td className="max-w-[120px] truncate px-2 py-1.5 font-mono sm:max-w-[240px] sm:px-3" title={r.email}>{r.email}</td>
                        <td className="px-2 py-1.5 max-sm:hidden">
                          <StatusDot tone={tonoCasella(r)} />
                        </td>
                        <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${r.health !== "ok" ? "text-amber-700" : ""}`} title={r.perche}>
                          {r.bounce_count}{r.spedite ? <span className="text-muted-foreground"> · {((r.bounce_count / r.spedite) * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%</span> : null}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums max-sm:hidden">{r.complaint_count}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-muted-foreground max-sm:hidden"
                          title={r.warmup_started_on ? `In salita dal ${r.warmup_started_on.split("-").reverse().join("/")}` : "Salita non ancora avviata: parte al primo giro di warm-up"}>
                          {r.cap}/{r.daily_cap_target}{r.pieno ? "" : ` · ${r.giorniAlRegime}g`}
                        </td>
                        <td className="px-3 py-1.5 text-right" title={r.perche}><HealthPill health={r.health} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <p className="text-[10px] text-muted-foreground">
            Il tetto di ogni casella sale ogni giorno della sua base e del suo passo (di norma {BASE} e {STEP}) fino a quello scelto; il motore la lascia nello stato «warm-up» anche dopo, ma da lì spedisce al tetto pieno. Tutte le caselle, riga per riga, sono in «Caselle mittenti».
          </p>
        </>
      )}
    </section>
  );
}

function Cifra({ etichetta, valore, nota, accento }: { etichetta: string; valore: string; nota?: string; accento?: string }) {
  return (
    <div>
      <FieldLabel>{etichetta}</FieldLabel>
      <p className={`text-lg font-bold leading-tight tabular-nums ${accento ?? "text-foreground"}`}>{valore}</p>
      {nota && <p className="text-[10px] text-muted-foreground">{nota}</p>}
    </div>
  );
}

/**
 * Lo scambio tra caselle negli ultimi giorni feriali, dal registro dei giri. Dice
 * anche cosa NON si sa: senza caselle Gmail/Outlook collegate nessuno guarda dove
 * arrivano le email di warm-up, e «0 recuperate dallo spam» non è una buona notizia.
 */
function ScambioCaselle({ giri, senders }: { giri: GiroWarmup[] | null; senders: Sender[] }) {
  if (giri === null) {
    return <p className="text-xs text-muted-foreground">Il registro dei giri di warm-up non è leggibile da qui.</p>;
  }
  const giorni = scambioPerGiorno(giri);
  const r = riassuntoScambio(giorni, 7);
  const fermo = scambioFermo(giorni);
  const oggi = giornoRoma();
  const giriOggi = giorni.find((g) => g.giorno === oggi)?.giri ?? 0;
  const attesiOggi = giriAttesi(oggi);
  const persi = r.giriSaltati + r.interrotti;
  const conLettura = senders.filter((s) => s.oauth_connection_id && (s.provider === "gmail" || s.provider === "outlook")).length;
  const massimo = Math.max(1, ...giorni.slice(0, 7).map((g) => g.inviate));

  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Repeat className="h-4 w-4 text-muted-foreground" /> Scambio tra caselle
          <span className="text-xs font-normal text-muted-foreground">ultimi {r.giorni} giorni feriali</span>
        </p>
        <span className={`text-[11px] ${fermo ? "text-destructive" : "text-muted-foreground"}`}>
          {fermo ? `Fermo: ${fermo}` : `oggi ${giriOggi} giri su ${attesiOggi} previsti finora · lun–ven, uno all'ora`}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.4fr)]">
        <Cifra etichetta="Email al giorno" valore={fmt(r.mediaAlGiorno)} nota={`${fmt(r.inviate)} in tutto`} />
        <Cifra etichetta="Risposte" valore={`${r.tassoRisposta}%`} nota={`${fmt(r.risposte)} risposte`} />
        <Cifra etichetta="Giri persi" valore={fmt(persi + r.giriInErrore)}
          nota={[r.giriSaltati && `${r.giriSaltati} saltati`, r.interrotti && `${r.interrotti} a metà`, r.giriInErrore && `${r.giriInErrore} in errore`, r.fallite && `${fmt(r.fallite)} email fallite`].filter(Boolean).join(" · ") || "nessuno, 0 email fallite"}
          accento={persi + r.giriInErrore + r.fallite > 0 ? "text-amber-600" : undefined} />
        <Cifra etichetta="Tolte dallo spam" valore={conLettura ? fmt(r.dalloSpam) : "—"} nota={conLettura ? `${conLettura} caselle lette` : "nessuna casella letta"} />
        {/* Una barra per giorno: si vede subito un giorno saltato o dimezzato. */}
        <div className="col-span-2 flex items-end gap-1 sm:col-span-1" aria-label="Email di warm-up per giorno">
          {giorni.slice(0, 7).reverse().map((g) => {
            const mancano = giriMancanti(g);
            return (
            <div key={g.giorno} className="flex flex-1 flex-col items-center gap-0.5"
              title={`${g.giorno.split("-").reverse().join("/")}: ${fmt(g.inviate)} email, ${g.risposte} risposte, ${g.giri} giri${mancano ? `, ${mancano} saltati` : ""}${g.interrotti ? `, ${g.interrotti} chiusi a metà` : ""}`}>
              <div className="flex h-8 w-full items-end rounded-sm bg-muted">
                <div className={`w-full rounded-sm ${g.giriInErrore || g.fallite ? "bg-destructive/70" : mancano || g.interrotti ? "bg-amber-400" : "bg-allerta-400"}`} style={{ height: `${Math.max(6, (g.inviate / massimo) * 100)}%` }} />
              </div>
              <span className={`text-[9px] tabular-nums ${mancano ? "font-semibold text-amber-700" : "text-muted-foreground"}`}>{g.giorno.slice(8)}</span>
            </div>
            );
          })}
        </div>
      </div>
      {r.giriSaltati > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-700">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          {r.giriSaltati === 1 ? "Un giro previsto non è" : `${r.giriSaltati} giri previsti non sono`} nel registro: il cron è partito, ma la funzione si è fermata prima di registrarlo (di solito perché il giro supera l'attesa del cron), e le email già spedite non si vedono qui.
        </p>
      )}
      {conLettura === 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-px h-3.5 w-3.5 shrink-0" />
          Le caselle si scrivono e si rispondono, ma nessuna è collegata con Gmail o Outlook: nessuno apre la posta in arrivo, quindi non si sa quante email di warm-up finiscono nello spam e non se ne recupera nessuna.
        </p>
      )}
    </div>
  );
}
