/**
 * Mese per mese: quanti documenti ci sono, quanti sono controllati, cosa resta (29/12/2026). Un mese senza documenti non è
 * un mese completato, e si legge. Il mese si apre sui documenti rimasti; la freccia mostra committenti e cantieri.
 */
import { Fragment, useMemo, useState } from "react";
import { CalendarRange, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, RefreshCcw } from "lucide-react";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useConteggiControllo, type ConteggioCommessa } from "@/hooks/useCentroArretrati";
import { nomeMeseDocumenti } from "@/hooks/usePeriodoDocumenti";
import { mesiDelRiepilogo, percentoControllato, type TipoControllo } from "@/lib/orders/centroArretrati";
import { codiceAccanto, giorniDelMese, nomeCommessa, nomeCommittente, spostaMese } from "@/lib/orders/rapportiniMese";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString(intlCampo());
const percento = (fatti: number, totali: number) => `${percentoControllato(fatti, totali).toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`;

export function RiepilogoMensile({ tipo, companyId, oggi, soloDi, onMese }: {
  tipo: TipoControllo; companyId: string | null | undefined; oggi: string; soloDi?: string | null;
  /** `resta`: ci sono documenti da controllare, e si aprono quelli; altrimenti il mese intero. */
  onMese: (mese: string, scelta: { resta: boolean; passato: boolean; cantiere?: string; committente?: string }) => void;
}) {
  const t = useT();
  const corrente = oggi.slice(0, 7), annoCorrente = Number(oggi.slice(0, 4));
  const [anno, setAnno] = useState<number | null>(null);
  const [solo, setSolo] = useState("");
  const [aperto, setAperto] = useState<string | null>(null);
  const da = anno ? `${anno}-01-01` : `${spostaMese(corrente, -11)}-01`;
  const a = giorniDelMese(anno && anno < annoCorrente ? `${anno}-12` : corrente).at(-1)!;
  const lettura = useConteggiControllo(tipo, companyId, { da, a, per: "mese", soloDi });
  const tutti = useMemo(() => mesiDelRiepilogo(lettura.data ?? [], da, a), [lettura.data, da, a]);
  const mesi = tutti.filter((m) => !solo || (m.da_controllare > 0 && (solo === "incompleti" || m.chiave < corrente)));
  const somma = tutti.reduce((s, m) => ({ totali: s.totali + m.totali, controllati: s.controllati + m.controllati, attesa: s.attesa + m.da_controllare, ricontrollo: s.ricontrollo + m.da_ricontrollare }), { totali: 0, controllati: 0, attesa: 0, ricontrollo: 0 });
  const sposta = (v: number | null) => { setAnno(v); setAperto(null); };
  return (
    <div className="space-y-3">
      <OperationalSummary label={t("Riepilogo mensile")} title={t("Riepilogo mensile")} icon={CalendarRange}
        destra={<>
          <OfficeSelect label={t("Mesi da mostrare")} value={solo} onValueChange={setSolo} className="h-8 w-44 text-xs max-sm:flex-1"
            options={[{ value: "", label: t("Tutti i mesi") }, { value: "incompleti", label: t("Solo mesi incompleti") }, { value: "arretrati", label: t("Solo mesi con arretrati") }]} />
          <div className="flex items-center rounded-lg border border-slate-200 bg-white">
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Anno precedente")} onClick={() => sposta((anno ?? annoCorrente + 1) - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span aria-live="polite" className="min-w-24 text-center text-xs font-semibold text-slate-900">{anno ?? t("Ultimi 12 mesi")}</span>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Anno successivo")} disabled={!anno} onClick={() => sposta(anno && anno < annoCorrente ? anno + 1 : null)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </>}>
        {lettura.data ? <>
          <OperationalSummaryMetric label={t("Totali")} value={n(somma.totali)} />
          <OperationalSummaryMetric label={t("Controllati")} value={n(somma.controllati)} />
          <OperationalSummaryMetric label={t("Da controllare")} value={n(somma.attesa)} tone="amber" />
          <OperationalSummaryMetric label={t("Da ricontrollare")} value={n(somma.ricontrollo)} tone="amber" hint={t("Sono già dentro «Da controllare»")} />
          {somma.totali > 0 && <OperationalSummaryMetric label={t("Avanzamento")} value={percento(somma.controllati, somma.totali)} />}
        </> : null}
      </OperationalSummary>
      {lettura.isError && !lettura.data ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{t("Non riesco a contare i documenti dei mesi.")}
          <Button variant="outline" size="sm" onClick={() => void lettura.refetch()}><RefreshCcw className="mr-1.5 h-3.5 w-3.5" />{t("Riprova")}</Button></div>
      ) : !lettura.data ? <div aria-label={t("Caricamento…")}><Skeleton className="h-64 w-full rounded-xl" /></div> : (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-sm" aria-label={t("Riepilogo mensile")}>
            <thead className="border-b bg-slate-50 text-xs text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">{t("Mese")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{t("Totali")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium max-sm:hidden">{t("Controllati")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{t("Da controllare")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium max-sm:hidden" title={t("Sono già dentro «Da controllare»")}>{t("Da ricontrollare")}*</th>
                <th scope="col" className="w-56 px-3 py-2 text-left font-medium max-sm:w-24">{t("Avanzamento")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mesi.map((m) => {
                const nome = nomeMeseDocumenti(m.chiave), finito = !m.vuoto && m.da_controllare === 0;
                return (
                  <Fragment key={m.chiave}>
                    <tr className={cn("hover:bg-slate-50", m.vuoto && "text-slate-400")}>
                      <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-medium">
                        <span className="flex items-center gap-1">
                          {m.vuoto ? <span className="w-7" /> : <button type="button" aria-expanded={aperto === m.chiave} aria-label={t("Committenti e cantieri di {mese}", { mese: nome })} className="grid h-7 w-7 place-items-center rounded hover:bg-slate-100" onClick={() => setAperto(aperto === m.chiave ? null : m.chiave)}>
                            {aperto === m.chiave ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button>}
                          {m.vuoto ? nome : <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => onMese(m.chiave, { resta: !finito, passato: m.chiave < corrente })}>{nome}</button>}
                          {m.chiave === corrente && <span className="text-xs font-normal text-slate-500">{t("in corso")}</span>}
                          {m.riaperto && <span title={t("Era tutto controllato, poi sono arrivati o cambiati {n} documenti.", { n: n(m.da_controllare) })} className="rounded border border-orange-300 bg-orange-50 px-1.5 text-[11px] font-medium text-orange-800">{t("Da rivedere di nuovo")}</span>}
                        </span>
                      </th>
                      {m.vuoto ? <td colSpan={5} className="px-2 text-xs">{t("Nessun documento")}</td> : <>
                        <td className="px-2 text-right tabular-nums">{n(m.totali)}</td>
                        <td className="px-2 text-right tabular-nums max-sm:hidden">{n(m.controllati)}</td>
                        <td className={cn("px-2 text-right font-semibold tabular-nums", m.da_controllare > 0 && "text-orange-800")}>{n(m.da_controllare)}</td>
                        <td className="px-2 text-right tabular-nums max-sm:hidden">{n(m.da_ricontrollare)}</td>
                        <td className="px-3"><span className="flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 max-sm:hidden"><span className={cn("block h-full rounded-full", finito ? "bg-emerald-600" : "bg-blue-600")} style={{ width: `${percentoControllato(m.controllati, m.totali)}%` }} /></span>
                          <span className="w-14 text-right text-xs font-semibold tabular-nums">{percento(m.controllati, m.totali)}</span>
                          {finito ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label={t("Completato")} /> : <span className="w-4" />}
                        </span></td>
                      </>}
                    </tr>
                    {aperto === m.chiave && <tr><td colSpan={6} className="bg-slate-50/60 px-3 py-2"><DettaglioMese tipo={tipo} companyId={companyId} mese={m.chiave} soloDi={soloDi}
                      onApri={(scelta) => onMese(m.chiave, { ...scelta, passato: m.chiave < corrente })} /></td></tr>}
                  </Fragment>
                );
              })}
              {mesi.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">{solo ? t("Nessun mese con documenti da controllare.") : t("Nessun documento")}</td></tr>}
            </tbody>
          </table>
          <p className="border-t px-3 py-1.5 text-xs text-slate-500">* {t("Sono già dentro «Da controllare»")}</p>
        </section>
      )}
    </div>
  );
}

function DettaglioMese({ tipo, companyId, mese, soloDi, onApri }: { tipo: TipoControllo; companyId: string | null | undefined; mese: string; soloDi?: string | null; onApri: (s: { resta: boolean; cantiere?: string; committente?: string }) => void }) {
  const t = useT();
  const { data, isError } = useConteggiControllo<ConteggioCommessa>(tipo, companyId, { da: `${mese}-01`, a: giorniDelMese(mese).at(-1)!, per: "commessa", soloDi });
  const committenti = useMemo(() => {
    const per = new Map<string, { nome: string; totali: number; controllati: number; attesa: number; cantieri: Array<ConteggioCommessa & { nome: string }> }>();
    for (const c of data ?? []) {
      const nome = nomeCommittente(c, c.scheda ?? undefined), chiave = c.customer_id ?? `nome:${nome}`, codice = codiceAccanto(c);
      const g = per.get(chiave) ?? { nome, totali: 0, controllati: 0, attesa: 0, cantieri: [] };
      g.totali += c.totali; g.controllati += c.controllati; g.attesa += c.da_controllare;
      g.cantieri.push({ ...c, nome: [nomeCommessa(c), codice].filter(Boolean).join(" · ") });
      per.set(chiave, g);
    }
    return [...per].sort(([, x], [, y]) => y.attesa - x.attesa || x.nome.localeCompare(y.nome, "it"));
  }, [data]);
  if (isError) return <p role="alert" className="text-xs text-red-700">{t("Non riesco a contare i documenti dei mesi.")}</p>;
  if (!data) return <Skeleton className="h-16 w-full" />;
  const riga = (nome: string, c: { totali: number; controllati: number; attesa: number }, apri: () => void, dentro = false) => (
    <button type="button" onClick={apri} className={cn("flex w-full items-center justify-between gap-3 rounded px-2 py-1 text-left text-xs hover:bg-white", dentro ? "pl-6 text-slate-600" : "font-semibold text-slate-900")}>
      <span className="truncate">{t(nome)}</span>
      <span className="shrink-0 tabular-nums">{t("{fatti} di {totale} controllati", { fatti: n(c.controllati), totale: n(c.totali) })}{c.attesa > 0 && <b className="ml-2 text-orange-800">{t("{n} rimanenti", { n: n(c.attesa) })}</b>}</span>
    </button>
  );
  return <div>{committenti.map(([chiave, g]) => <div key={chiave}>
    {riga(g.nome, g, () => onApri({ resta: g.attesa > 0, committente: chiave }))}
    {g.cantieri.map((c) => <Fragment key={c.chiave}>{riga(c.nome, { totali: c.totali, controllati: c.controllati, attesa: c.da_controllare }, () => onApri({ resta: c.da_controllare > 0, cantiere: c.chiave }), true)}</Fragment>)}
  </div>)}</div>;
}
