/**
 * Cantiere → «Ore e persone»: chi ha lavorato sulla commessa, quanti giorni e
 * quante ore, da dove arrivano (rapportino o ufficio, confermate o in attesa) e
 * quante ne ha timbrate sullo stesso cantiere. L'ufficio inserisce le ore a mano
 * per una persona o per più persone e più giorni insieme.
 *
 * Il registro è lo stesso di sempre (ufficio_leggi_ore / ufficio_registra_ore /
 * ufficio_annulla_ore, via useDailyHours): qui cambia solo come si legge.
 */
import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Plus, UsersRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDailyHours } from "@/hooks/useDailyHours";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { formatCurrency } from "@/lib/formatters";
import { campoWorkDay, shiftWorkDay, workDayStart } from "@/lib/campo/workDay";
import type { CampoPunch } from "@/lib/campo/timeSummary";
import { daGuardare, giorniTra, oreTimbratePerGiorno, periodoCommessa, righePerPersona } from "@/lib/orders/orePersone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RiquadroCommessa } from "./TabellaCommessa";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const ore = (n: number | null | undefined) => (n == null ? "—" : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`);
const dataIt = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

/** Ore timbrate sulla commessa per persona (employee_id), nel periodo. */
function useOreTimbrate(orderId: string, da: string, a: string, utenteAPersona: Map<string, string>) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["commessa-ore-timbrate", companyId, orderId, da, a, utenteAPersona.size],
    enabled: !!companyId && !!orderId && utenteAPersona.size > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Map<string, number>> => {
      const inizio = workDayStart(shiftWorkDay(da, -1)).toISOString();
      const fine = workDayStart(shiftWorkDay(a, 1)).toISOString();
      // Chi ha timbrato su questo cantiere…
      const sulCantiere = await allPaymentRows((x, y) => db.from("campo_timbrature").select("user_id")
        .eq("company_id", companyId).eq("order_id", orderId).gte("timestamp_evento", inizio).lt("timestamp_evento", fine)
        .order("id").range(x, y)) as Array<{ user_id: string }>;
      const utenti = [...new Set(sulCantiere.map((t) => t.user_id))];
      if (utenti.length === 0) return new Map();
      // …e tutte le sue timbrature del periodo: una giornata si ricostruisce intera, poi si guarda la parte su questo cantiere.
      // A blocchi di 50 persone: tutte, non solo le prime 50.
      const blocchi: string[][] = [];
      for (let i = 0; i < utenti.length; i += 50) blocchi.push(utenti.slice(i, i + 50));
      const tutte = (await Promise.all(blocchi.map((blocco) => allPaymentRows((x, y) => db.from("campo_timbrature")
        .select("id, user_id, tipo, timestamp_evento, order_id, in_sede, sede_id")
        .eq("company_id", companyId).in("user_id", blocco).gte("timestamp_evento", inizio).lt("timestamp_evento", fine)
        .order("id").range(x, y))))).flat() as Array<CampoPunch & { user_id: string }>;
      const perPersona = new Map<string, number>();
      for (const utente of utenti) {
        const persona = utenteAPersona.get(utente);
        if (!persona) continue;
        const giorni = oreTimbratePerGiorno(tutte.filter((t) => t.user_id === utente), orderId);
        let totale = 0;
        for (const [giorno, h] of giorni) if (giorno >= da && giorno <= a) totale += h;
        if (totale > 0) perPersona.set(persona, Math.round(totale * 100) / 100);
      }
      return perPersona;
    },
  });
}

type Periodo = "commessa" | "mese";

export function OreEPersone({ orderId, inizioLavori }: { orderId: string; inizioLavori?: string | null }) {
  const tr = useT();
  const oggi = campoWorkDay();
  const [periodo, setPeriodo] = useState<Periodo>("commessa");
  const [mese, setMese] = useState(oggi.slice(0, 7));
  const intervallo = useMemo(() => {
    if (periodo === "commessa") return periodoCommessa(inizioLavori, oggi);
    const fineMese = new Date(Number(mese.slice(0, 4)), Number(mese.slice(5, 7)), 0).getDate();
    const a = `${mese}-${String(fineMese).padStart(2, "0")}`;
    return { da: `${mese}-01`, a: a > oggi ? oggi : a, tagliato: false };
  }, [periodo, mese, inizioLavori, oggi]);
  const c = useDailyHours(orderId, { da: intervallo.da, a: intervallo.a });
  const persone = useMemo(() => c.data?.people ?? [], [c.data]);
  const utenteAPersona = useMemo(() => new Map(persone.filter((p) => p.userId).map((p) => [p.userId as string, p.id])), [persone]);
  const timbrate = useOreTimbrate(orderId, intervallo.da, intervallo.a, utenteAPersona);
  // Chi è assegnato alla commessa viene proposto per primo quando si inseriscono le ore.
  const assegnate = useQuery({
    queryKey: ["commessa-persone-assegnate", orderId],
    enabled: !!orderId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("order_employees").select("employee_id").eq("order_id", orderId).limit(500);
      if (error) throw error;
      return [...new Set(((data ?? []) as { employee_id: string | null }[]).map((r) => r.employee_id).filter(Boolean))] as string[];
    },
  });
  const righe = useMemo(() => righePerPersona(c.data?.lines ?? [], persone, timbrate.data ?? new Map()), [c.data, persone, timbrate.data]);
  const [aperta, setAperta] = useState<string | null>(null);
  const [inserisci, setInserisci] = useState<{ persone: string[] } | null>(null);
  const [annulla, setAnnulla] = useState<string | null>(null);
  const [errore, setErrore] = useState("");
  const [occupato, setOccupato] = useState(false);
  // La riga che si sta correggendo (29/11/2026) e le ore scritte: prima si poteva solo annullare
  // e rifare: due passaggi, e nel mezzo la giornata non c'era più.
  const [correggi, setCorreggi] = useState<{ reportId: string; ore: string } | null>(null);

  if (!c.allowed) return null;
  const totConfermate = righe.reduce((s, r) => s + r.oreConfermate, 0);
  const totAttesa = righe.reduce((s, r) => s + r.oreInAttesa, 0);
  const totCosto = righe.every((r) => r.costo != null) ? righe.reduce((s, r) => s + (r.costo ?? 0), 0) : null;
  const daControllare = righe.filter(daGuardare).length;

  const confermaAnnulla = async () => {
    const riga = c.data?.lines.find((l) => l.reportId === annulla);
    if (!riga) return;
    setOccupato(true); setErrore("");
    try { await c.cancel(riga.reportId, riga.updatedAt, riga.orderId); setAnnulla(null); }
    catch (e) { setErrore(e instanceof Error ? e.message : tr("Annullamento non riuscito.")); }
    finally { setOccupato(false); }
  };

  /**
   * Correggere una giornata inserita dall'ufficio: il registro non sa cambiare una riga, e
   * `ufficio_registra_ore` rifiuta un secondo inserimento sullo stesso giorno. Si fa come lo si
   * farebbe a mano — si annulla quella vecchia e si registra quella giusta — ma con un comando solo.
   * Se la seconda parte non riesce, il messaggio dice che la giornata va reinserita.
   */
  const salvaCorrezione = async (persona: string) => {
    const riga = c.data?.lines.find((l) => l.reportId === correggi?.reportId);
    const nuove = Number((correggi?.ore ?? "").replace(",", "."));
    if (!riga || !Number.isFinite(nuove) || nuove <= 0 || nuove > 24) { setErrore(tr("Scrivi le ore, da 0 a 24.")); return; }
    setOccupato(true); setErrore("");
    try {
      await c.cancel(riga.reportId, riga.updatedAt, riga.orderId);
      try {
        await c.save({ requestId: crypto.randomUUID(), orderId: riga.orderId, employeeId: persona, day: riga.day, hours: nuove, note: riga.note ?? "" });
        setCorreggi(null);
      } catch (e) {
        setErrore(`${tr("Le ore di prima sono state tolte, ma le nuove non sono entrate: reinseriscile.")} ${e instanceof Error ? e.message : ""}`.trim());
      }
    } catch (e) {
      setErrore(e instanceof Error ? e.message : tr("Correzione non riuscita."));
    } finally { setOccupato(false); }
  };

  const numeri = c.loading || c.error ? undefined : (
    <dl className="grid grid-cols-2 gap-2 rounded-md border bg-muted/20 p-3 sm:grid-cols-4">
      {[
        [tr("Ore confermate"), ore(totConfermate)],
        [tr("In attesa di approvazione"), ore(totAttesa)],
        [tr("Persone"), String(righe.length)],
        ...(c.showCosts ? [[tr("Costo confermato"), totCosto == null ? tr("Da completare") : formatCurrency(totCosto)]] : []),
      ].map(([etichetta, valore]) => (
        <div key={etichetta}><dt className="text-xs text-muted-foreground">{etichetta}</dt><dd className="mt-1 text-sm font-semibold tabular-nums">{valore}</dd></div>
      ))}
    </dl>
  );

  return (
    <RiquadroCommessa
      id="section-ore-persone"
      icona={<UsersRound className="h-5 w-5 text-primary" aria-hidden="true" />}
      titolo={tr("Ore e persone")}
      descrizione={tr("Chi ha lavorato su questa commessa, quanto, e se torna con le timbrature.")}
      conteggio={c.loading || c.error ? undefined : righe.length}
      azioni={c.canEdit && <Button size="sm" onClick={() => setInserisci({ persone: [] })} disabled={c.loading || !!c.error} className="gap-1.5"><Plus className="h-4 w-4" />{tr("Inserisci ore")}</Button>}
      numeri={numeri}
    >
      <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="radiogroup" aria-label={tr("Periodo")} className="inline-flex rounded-lg border p-0.5">
          {([["commessa", tr("Tutta la commessa")], ["mese", tr("Un mese")]] as const).map(([v, t]) => (
            <button key={v} type="button" role="radio" aria-checked={periodo === v} onClick={() => setPeriodo(v)}
              className={`min-h-9 rounded-md px-3 ${periodo === v ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground"}`}>{t}</button>
          ))}
        </div>
        {periodo === "mese" && <Input aria-label={tr("Mese")} type="month" className="h-9 w-40" value={mese} max={oggi.slice(0, 7)} onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && setMese(e.target.value)} />}
        <span className="tabular-nums text-muted-foreground">{dataIt(intervallo.da)} – {dataIt(intervallo.a)}</span>
      </div>

      {c.error ? (
        <p role="alert" className="text-sm text-destructive">{c.error} <Button variant="outline" size="sm" onClick={c.retry}>{tr("Riprova")}</Button></p>
      ) : c.loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{tr("Carico le ore…")}</p>
      ) : (
        <>
          {daControllare > 0 && (
            <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {tr(daControllare === 1 ? "Per 1 persona le ore registrate non tornano con quelle timbrate." : "Per {n} persone le ore registrate non tornano con quelle timbrate.", { n: daControllare })}
            </p>
          )}

          {righe.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">{tr("Nessuna ora in questo periodo. Arrivano dai rapportini approvati o le inserisci tu con «Inserisci ore».")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-2 font-medium">{tr("Persona")}</th>
                    <th className="py-2 pr-2 text-right font-medium">{tr("Giorni")}</th>
                    <th className="py-2 pr-2 text-right font-medium">{tr("Ore")}</th>
                    <th className="py-2 pr-2 font-medium">{tr("Da dove")}</th>
                    <th className="py-2 pr-2 text-right font-medium">{tr("Timbrate")}</th>
                    <th className="py-2 pr-2 font-medium">{tr("Ultimo giorno")}</th>
                    <th className="py-2" aria-label={tr("Azioni")} />
                  </tr>
                </thead>
                <tbody>
                  {righe.map((r) => {
                    const espansa = aperta === r.employeeId;
                    const giorni = (c.data?.lines ?? []).filter((l) => l.employeeId === r.employeeId).sort((x, y) => y.day.localeCompare(x.day));
                    return (
                      <Fragment key={r.employeeId}>
                        <tr className="border-b align-top">
                          <td className="py-2 pr-2">
                            <button type="button" className="flex items-center gap-1 text-left font-medium" aria-expanded={espansa} onClick={() => setAperta(espansa ? null : r.employeeId)}>
                              {espansa ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{r.nome}
                            </button>
                          </td>
                          <td className="py-2 pr-2 text-right tabular-nums">{r.giorni}</td>
                          <td className="py-2 pr-2 text-right font-semibold tabular-nums">{ore(r.ore)}</td>
                          <td className="py-2 pr-2 text-xs text-muted-foreground">
                            {[r.oreRapportino > 0 && tr("rapportini {ore}", { ore: ore(r.oreRapportino) }), r.oreUfficio > 0 && tr("ufficio {ore}", { ore: ore(r.oreUfficio) })].filter(Boolean).join(" · ") || "—"}
                            {r.oreInAttesa > 0 && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800">{tr("{ore} in attesa", { ore: ore(r.oreInAttesa) })}</span>}
                          </td>
                          <td className={`py-2 pr-2 text-right tabular-nums ${daGuardare(r) ? "font-semibold text-amber-700" : ""}`}>
                            {timbrate.isLoading ? "…" : ore(r.oreTimbrate)}
                          </td>
                          <td className="py-2 pr-2 tabular-nums">{dataIt(r.ultimoGiorno)}</td>
                          <td className="py-2 text-right">{c.canEdit && <Button size="sm" variant="ghost" onClick={() => setInserisci({ persone: [r.employeeId] })}>{tr("+ ore")}</Button>}</td>
                        </tr>
                        {espansa && (
                          <tr className="border-b bg-slate-50/60">
                            <td colSpan={7} className="px-2 py-2">
                              {giorni.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Ha timbrato ma non ha ore registrate in questo periodo.")}</p> : (
                                <ul className="space-y-1">
                                  {giorni.map((l) => (
                                    <li key={l.key} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <span>{dataIt(l.day)} · <strong>{ore(l.hours)}</strong> · {l.office ? tr("inserite dall’ufficio") : tr("da rapportino")} · {l.pending ? tr("in attesa") : tr("confermate")}{l.note ? ` · ${l.note}` : ""}</span>
                                      {l.office && c.canEdit && (correggi?.reportId === l.reportId ? (
                                        <span className="flex items-center gap-1.5">
                                          <Input aria-label={tr("Ore giuste del {giorno}", { giorno: dataIt(l.day) })} inputMode="decimal" className="h-7 w-20 text-right"
                                            value={correggi.ore} disabled={occupato} onChange={(e) => setCorreggi({ ...correggi, ore: e.target.value })} />
                                          <Button size="sm" className="h-7" disabled={occupato} onClick={() => void salvaCorrezione(r.employeeId)}>{tr("Salva")}</Button>
                                          <button type="button" className="underline" onClick={() => { setCorreggi(null); setErrore(""); }}>{tr("Lascia")}</button>
                                        </span>
                                      ) : (
                                        <span className="flex items-center gap-2">
                                          {/* Correggere invece di annullare e rifare (29/11/2026). */}
                                          <button type="button" className="underline" onClick={() => { setErrore(""); setCorreggi({ reportId: l.reportId, ore: String(l.hours).replace(".", ",") }); }}>{tr("Correggi")}</button>
                                          <button type="button" className="text-destructive underline" onClick={() => { setErrore(""); setAnnulla(l.reportId); }}>{tr("Annulla")}</button>
                                        </span>
                                      ))}
                                      {!l.office && c.canEdit && <span className="text-muted-foreground">{tr("si corregge dal rapportino")}</span>}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {correggi && errore && <p role="alert" className="mt-1 text-xs text-destructive">{errore}</p>}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {timbrate.isError && <p className="text-xs text-muted-foreground">{tr("Le ore timbrate non sono disponibili ora: il resto è aggiornato.")}</p>}
        </>
      )}

      {inserisci && (
        <InserisciOre
          orderId={orderId}
          personeIniziali={inserisci.persone}
          persone={(c.data?.activePeople ?? []).map((p) => ({ id: p.id, name: p.name, assegnata: (assegnate.data ?? []).includes(p.id) }))}
          onClose={() => setInserisci(null)}
          salva={c.save}
        />
      )}

      <Dialog open={!!annulla} onOpenChange={(v) => { if (!v && !occupato) setAnnulla(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Annullare queste ore?")}</DialogTitle><DialogDescription>{tr("Tolgo le ore e il loro costo. Poi puoi inserire la giornata corretta.")}</DialogDescription></DialogHeader>
          {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={occupato} onClick={() => setAnnulla(null)}>{tr("Mantieni")}</Button>
            <Button variant="destructive" disabled={occupato} onClick={confermaAnnulla}>{tr("Annulla ore")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </RiquadroCommessa>
  );
}

function InserisciOre({ orderId, persone, personeIniziali, onClose, salva }: {
  orderId: string;
  persone: Array<{ id: string; name: string; assegnata: boolean }>;
  personeIniziali: string[];
  onClose: () => void;
  salva: ReturnType<typeof useDailyHours>["save"];
}) {
  const t = useT();
  const oggi = campoWorkDay();
  const [scelte, setScelte] = useState<string[]>(personeIniziali);
  const [dal, setDal] = useState(oggi);
  const [al, setAl] = useState(oggi);
  const [soloFeriali, setSoloFeriali] = useState(true);
  const [oreGiorno, setOreGiorno] = useState("8");
  const [note, setNote] = useState("");
  const [occupato, setOccupato] = useState(false);
  const [esito, setEsito] = useState<{ ok: number; errori: string[] } | null>(null);
  const ordinate = [...persone].sort((a, b) => Number(b.assegnata) - Number(a.assegnata) || a.name.localeCompare(b.name, "it"));
  const giorni = giorniTra(dal, al > oggi ? oggi : al, soloFeriali);
  // Al massimo 62 giorni alla volta: oltre si fa in più volte, e lo si dice prima di salvare.
  const troppiGiorni = !!dal && !!al && (Date.parse(`${al > oggi ? oggi : al}T12:00:00Z`) - Date.parse(`${dal}T12:00:00Z`)) / 86_400_000 >= 62;
  const numero = Number(oreGiorno.replace(",", "."));
  const valido = !troppiGiorni && scelte.length > 0 && giorni.length > 0 && Number.isFinite(numero) && numero > 0 && numero <= 24;

  const conferma = async () => {
    if (!valido) return;
    setOccupato(true);
    const errori: string[] = [];
    let ok = 0;
    for (const persona of scelte) {
      for (const giorno of giorni) {
        try {
          await salva({ requestId: crypto.randomUUID(), orderId, employeeId: persona, day: giorno, hours: numero, note });
          ok += 1;
        } catch (e) {
          errori.push(`${persone.find((p) => p.id === persona)?.name ?? t("Persona")} ${dataIt(giorno)}: ${e instanceof Error ? e.message : t("non salvata")}`);
        }
      }
    }
    setOccupato(false);
    setEsito({ ok, errori });
    if (errori.length === 0) onClose();
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !occupato) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Inserisci ore")}</DialogTitle>
          <DialogDescription>{t("Una o più persone, uno o più giorni. Le stesse ore per ogni giorno.")}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={occupato} className="space-y-4">
          <div>
            <p className="mb-1 text-sm font-medium">{t("Chi")}</p>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
              {ordinate.map((p) => (
                <label key={p.id} className="flex min-h-9 items-center gap-2 text-sm">
                  <Checkbox checked={scelte.includes(p.id)} onCheckedChange={(v) => setScelte((s) => v === true ? [...s, p.id] : s.filter((x) => x !== p.id))} />
                  <span>{p.name}</span>{p.assegnata && <span className="text-xs text-muted-foreground">{t("· su questa commessa")}</span>}
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="ore-dal">{t("Dal")}</Label><Input id="ore-dal" type="date" max={oggi} value={dal} onChange={(e) => { setDal(e.target.value); if (e.target.value > al) setAl(e.target.value); }} /></div>
            <div><Label htmlFor="ore-al">{t("Al")}</Label><Input id="ore-al" type="date" min={dal} max={oggi} value={al} onChange={(e) => setAl(e.target.value)} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={soloFeriali} onCheckedChange={(v) => setSoloFeriali(v === true)} />{t("Salta sabato e domenica")}</label>
          <div><Label htmlFor="ore-giorno">{t("Ore al giorno")}</Label><Input id="ore-giorno" inputMode="decimal" value={oreGiorno} onChange={(e) => setOreGiorno(e.target.value)} placeholder={t("Es. 8 o 7,5")} /></div>
          <div><Label htmlFor="ore-note">{t("Note (facoltative)")}</Label><Textarea id="ore-note" value={note} maxLength={4000} onChange={(e) => setNote(e.target.value)} /></div>
          <p className="rounded-lg bg-slate-50 p-3 text-sm">
            {troppiGiorni ? t("Al massimo 62 giorni alla volta: dividi il periodo in due.") : valido ? t("Registro {giornate}: {persone} × {giorni} · {ore} ciascuna.", {
              giornate: t(giorni.length * scelte.length === 1 ? "{n} giornata" : "{n} giornate", { n: giorni.length * scelte.length }),
              persone: t(scelte.length === 1 ? "{n} persona" : "{n} persone", { n: scelte.length }),
              giorni: t(giorni.length === 1 ? "{n} giorno" : "{n} giorni", { n: giorni.length }),
              ore: ore(numero),
            }) : t("Scegli almeno una persona, i giorni e le ore (da 0,5 a 24).")}
          </p>
          {esito && esito.errori.length > 0 && (
            <div role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">
              <p className="font-medium">{t("{ok} salvate, {ko} no:", { ok: esito.ok, ko: esito.errori.length })}</p>
              <ul className="mt-1 list-disc pl-5 text-xs">{esito.errori.slice(0, 8).map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          )}
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={occupato} onClick={onClose}>{t("Chiudi")}</Button>
          <Button disabled={occupato || !valido} onClick={conferma}>{occupato ? t("Salvo…") : t("Conferma ore")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
