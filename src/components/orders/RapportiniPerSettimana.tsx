/**
 * I rapportini da approvare una settimana alla volta: in alto quelli da guardare, col motivo; sotto quelli in regola,
 * già scelti, da approvare insieme. Le ore entrano in Presenze solo dopo l'approvazione.
 */
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { BarraApprovazioneMultipla } from "@/components/orders/BarraApprovazioneMultipla";
import { ApprovaRapportinoPopup } from "@/components/orders/DecisioneRapportino";
import { usePermissions } from "@/hooks/usePermissions";
import { usePuoApprovareRapportini } from "@/hooks/usePuoApprovareRapportini";
import { useRapportiniDaApprovare } from "@/hooks/useRapportiniDaApprovare";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { lunediDi } from "@/lib/finance/incassiSettimanali";
import { settimaneDaApprovare, type Motivo, type RapportinoVisto } from "@/lib/campo/rapportiniSettimana";

const giorno = (iso: string, opzioni: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlCampo(), opzioni);
const giornoBreve = (iso: string) => giorno(iso, { weekday: "short", day: "numeric", month: "short" });

export function RapportiniPerSettimana({ dal, onClose }: { dal?: string; onClose: () => void }) {
  const t = useT();
  const permessi = usePermissions();
  const { puoDecidereSu } = usePuoApprovareRapportini();
  const letti = useRapportiniDaApprovare({ costi: !!permessi.canViewCosts, personale: !!permessi.canViewPersone });
  const [scelta, setScelta] = useState<string | null>(() => dal ? lunediDi(dal) : null);
  const [tolti, setTolti] = useState<ReadonlySet<string>>(new Set());
  const [aperto, setAperto] = useState<RapportinoVisto | null>(null);
  const [inCorso, setInCorso] = useState(false);

  // Chi può decidere dipende solo dall'utente: non cambia finché il pop-up è aperto.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const settimane = useMemo(() => letti.data ? settimaneDaApprovare(letti.data.inAttesa, { ...letti.data.contesto, puoDecidereSu }) : [], [letti.data]);
  // Finita una settimana si passa a quella dopo; dopo l'ultima si torna alla più vecchia rimasta.
  const indice = Math.max(0, scelta ? settimane.findIndex((s) => s.dal >= scelta) : 0);
  const s = settimane[indice];
  const totale = settimane.reduce((n, x) => n + x.daVedere.length + x.inRegola.length, 0);
  const scelti = s?.inRegola.filter((r) => !tolti.has(r.id)) ?? [];
  const num = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  const frase = (m: Motivo) => t(m.testo, { ...m.dati, ...(typeof m.dati?.ore === "number" ? { ore: num(m.dati.ore) } : {}) });
  const chi = (r: RapportinoVisto) => `${r.persone.slice(0, 3).join(", ")}${r.persone.length > 3 ? ` ${t("e altri {n}", { n: r.persone.length - 3 })}` : ""}`;
  const togli = (ids: string[], via: boolean) => setTolti((v) => { const n = new Set(v); for (const id of ids) if (via) n.add(id); else n.delete(id); return n; });
  /** Deciso uno, si apre il prossimo da guardare della stessa settimana. */
  const prossimo = () => {
    const daAprire = s?.daVedere.filter((r) => !r.mio) ?? [];
    setAperto(daAprire[daAprire.findIndex((r) => r.id === aperto?.id) + 1] ?? null);
  };
  const periodo = s && `${giorno(s.dal, s.dal.slice(0, 7) === s.al.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${giorno(s.al, { day: "numeric", month: "long", year: "numeric" })}`;

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !inCorso) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 overflow-hidden max-sm:h-[100dvh] max-sm:max-h-none sm:h-[min(92dvh,42rem)] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Rapportini da approvare")}</DialogTitle>
          <DialogDescription>{letti.data && totale > 0
            ? settimane.length === 1 ? t("{n} in attesa in questa settimana. Le ore entrano in Presenze dopo l'approvazione.", { n: totale }) : t("{n} in attesa in {m} settimane. Le ore entrano in Presenze dopo l'approvazione.", { n: totale, m: settimane.length })
            : t("Le ore entrano in Presenze dopo l'approvazione.")}</DialogDescription>
        </DialogHeader>

        {letti.isError && !letti.data ? <HrQueryError label={t("Rapportini non disponibili")} onRetry={letti.refetch} />
          : !letti.data ? <div className="space-y-2" role="status" aria-label={t("Caricamento...")}>{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}</div>
          : !s ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("Nessun rapportino da approvare.")}</p>
          : <>
            <div className="flex items-center justify-between gap-2 rounded-lg border px-1">
              <Button type="button" variant="ghost" size="icon" disabled={indice === 0 || inCorso} aria-label={t("Settimana precedente")} onClick={() => setScelta(settimane[indice - 1].dal)}><ChevronLeft className="h-4 w-4" /></Button>
              <p className="min-w-0 text-center text-sm font-semibold" aria-live="polite">{periodo}
                <span className="block text-xs font-normal text-muted-foreground">{s.daVedere.length + s.inRegola.length === 1 ? t("1 rapportino · {ore} ore", { ore: num(s.ore) }) : t("{n} rapportini · {ore} ore", { n: s.daVedere.length + s.inRegola.length, ore: num(s.ore) })}</span></p>
              <Button type="button" variant="ghost" size="icon" disabled={indice >= settimane.length - 1 || inCorso} aria-label={t("Settimana successiva")} onClick={() => setScelta(settimane[indice + 1].dal)}><ChevronRight className="h-4 w-4" /></Button>
            </div>

            <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
              {s.daVedere.length > 0 && <section aria-label={t("Da guardare")}>
                <h3 className="flex items-center gap-1.5 pb-1 text-sm font-medium text-amber-900"><TriangleAlert className="h-4 w-4" aria-hidden="true" />{t("Da guardare")} · {s.daVedere.length}</h3>
                <ul className="divide-y divide-amber-100 rounded-lg border border-amber-200">
                  {s.daVedere.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{giornoBreve(r.data)} · {r.cantiere}</p>
                        {r.persone.length > 0 && <p className="truncate text-xs text-muted-foreground">{chi(r)} · {t("{n} ore", { n: num(r.ore) })}</p>}
                        <ul className="text-xs text-amber-900">{r.motivi.map((m, i) => <li key={i}>{frase(m)}</li>)}</ul>
                      </div>
                      {!r.mio && <Button type="button" size="sm" variant="outline" disabled={inCorso} aria-label={`${t("Apri")}: ${giornoBreve(r.data)} ${r.cantiere}`} onClick={() => setAperto(r)}>{t("Apri")}</Button>}
                    </li>
                  ))}
                </ul>
              </section>}
              {s.inRegola.length > 0 && <section aria-label={t("In regola")}>
                <div className="flex items-center justify-between gap-2 pb-1">
                  <h3 className="text-sm font-medium">{t("In regola")} · {s.inRegola.length}</h3>
                  {s.inRegola.length > 1 && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={inCorso}
                    onClick={() => togli(s.inRegola.map((r) => r.id), scelti.length === s.inRegola.length)}>{scelti.length === s.inRegola.length ? t("Togli tutti") : t("Scegli tutti")}</Button>}
                </div>
                <ul className="divide-y rounded-lg border">
                  {s.inRegola.map((r) => (
                    <li key={r.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5">
                        <Checkbox checked={!tolti.has(r.id)} disabled={inCorso} onCheckedChange={(v) => togli([r.id], v !== true)} aria-label={`${giornoBreve(r.data)} ${r.cantiere}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{giornoBreve(r.data)} · {r.cantiere}</span>
                          <span className="block truncate text-xs text-muted-foreground">{chi(r)}</span>
                        </span>
                        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{t("{n} ore", { n: num(r.ore) })}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>}
            </div>
          </>}

        {/* Resta montata anche a settimana finita: è qui che si legge com'è andata. */}
        <div className="mt-auto space-y-2">
          <BarraApprovazioneMultipla inFondo onInCorso={setInCorso} scelti={scelti.map((r) => ({ id: r.id, orderId: r.orderId, etichetta: `${giornoBreve(r.data)} · ${r.cantiere}` }))}
            onSvuota={() => togli(scelti.map((r) => r.id), true)} onFinito={() => void letti.refetch({ cancelRefetch: false })}
            onApri={(id) => setAperto(settimane.flatMap((x) => [...x.daVedere, ...x.inRegola]).find((r) => r.id === id) ?? null)} />
          {letti.isFetching && !letti.isLoading && <p role="status" className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />{t("Aggiornamento")}</p>}
        </div>
      </DialogContent>
      {aperto && <ApprovaRapportinoPopup key={aperto.id} orderId={aperto.orderId} reportId={aperto.id} originale={aperto} onClose={() => setAperto(null)} onDeciso={prossimo}
        testata={aperto.motivi.length > 0 ? <ul className="mr-8 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{aperto.motivi.map((m, i) => <li key={i}>{frase(m)}</li>)}</ul> : undefined} />}
    </Dialog>
  );
}
