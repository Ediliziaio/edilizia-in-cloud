/**
 * Gli arretrati di tutti i mesi prima di questo, in un posto solo (29/12/2026): indicatori che filtrano, filtri per tempo e
 * anzianità, gruppi che spariscono all'ultimo documento, e il giro guidato. Lo stesso pezzo serve Rapportini e Rendiconti:
 * chi lo contiene dice solo come si apre e come si controlla un documento.
 */
import { useMemo, useState, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import { CheckCircle2, ChevronDown, ChevronRight, Clock3, History, Play, RefreshCcw, RotateCcw, Search, X } from "lucide-react";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { OperationalExtraFilters } from "@/components/orders/OperationalExtraFilters";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { ElencoTelefono, RigaElenco, note } from "@/components/shared/ElencoTelefono";
import { EtichettaRitardo } from "@/components/orders/EtichettaRitardo";
import { VESTE_URGENZA } from "@/components/orders/FiltriControllo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import type { useSmaltimento } from "@/hooks/useCentroArretrati";
import { nomeMeseDocumenti } from "@/hooks/usePeriodoDocumenti";
import { formatCurrency } from "@/lib/formatters";
import { selezioneValida } from "@/lib/orders/approvazioneMultipla";
import {
  filtraArretrati, filtriArretratiAttivi, FILTRI_ARRETRATI_VUOTI, indicatoriArretrati, intervalloArretrati, ordinaArretrati, raggruppaArretrati, scelteArretrati, urgenzaArretrati,
  type Arretrato, type FiltriArretrati, type GruppoArretrati, type TipoControllo,
} from "@/lib/orders/centroArretrati";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const PAGINA = 50;
const n = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
const data = (d: string) => format(parseISO(d), "dd/MM/yyyy");
const FILTRO = "h-8 w-36 text-xs max-sm:h-10 max-sm:min-w-0 max-sm:flex-[1_1_40%]";

export interface CentroArretratiProps {
  tipo: TipoControllo;
  voci: readonly Arretrato[] | undefined;
  oggi: string;
  isError: boolean;
  onRiprova: () => void;
  filtri: FiltriArretrati;
  imposta: (f: Partial<FiltriArretrati>) => void;
  /** Chi non può controllare vede e filtra, ma non ha né caselle né giro guidato. */
  puoControllare: (v: Arretrato) => boolean;
  onApri: (v: Arretrato) => void;
  giro: ReturnType<typeof useSmaltimento>;
  /** La barra delle azioni di gruppo, la stessa degli elenchi del periodo. */
  barra: (scelti: Arretrato[], svuota: () => void, tutti: { quanti: number; onScegli: () => void }) => ReactNode;
  /** «dal più vecchio…»: chi vede i costi legge anche perché qui il costo non c'è. */
  conCosti?: boolean;
}

export function CentroArretrati({ tipo, voci, oggi, isError, onRiprova, filtri, imposta, puoControllare, onApri, giro, barra, conCosti }: CentroArretratiProps) {
  const t = useT();
  const telefono = useIsMobile();
  const rendiconti = tipo === "rendiconti";
  const [dettagli, setDettagli] = useState(false);
  const [aperti, setAperti] = useState<ReadonlySet<string>>(new Set());
  const [mostrati, setMostrati] = useState(PAGINA);
  const [scelta, setScelta] = useState<{ chiave: string; ids: Set<string> }>({ chiave: "", ids: new Set() });
  const chiaveFiltri = JSON.stringify(filtri);
  const tutte = useMemo(() => voci ?? [], [voci]);
  const filtrate = useMemo(() => ordinaArretrati(filtraArretrati(tutte, filtri, oggi), filtri.ordine), [tutte, filtri, oggi]);
  // Gli indicatori che sono anche filtri contano senza sé stessi, così il numero resta e il secondo clic lo toglie.
  const senzaScelte = useMemo(() => indicatoriArretrati(filtraArretrati(tutte, { ...filtri, eta: "", stato: "" }, oggi)), [tutte, filtri, oggi]);
  const k = useMemo(() => indicatoriArretrati(filtrate), [filtrate]);
  const gruppi = useMemo(() => (filtri.gruppo ? raggruppaArretrati(filtrate, filtri.gruppo as GruppoArretrati) : null), [filtrate, filtri.gruppo]);
  const selezionabili = useMemo(() => filtrate.filter((v) => v.motivo === "mai" && puoControllare(v)), [filtrate, puoControllare]);
  const daFare = useMemo(() => filtrate.filter(puoControllare), [filtrate, puoControllare]);
  const scelti = selezioneValida(scelta.chiave === chiaveFiltri ? scelta.ids : new Set<string>(), selezionabili);
  const scegli = (ids: Iterable<string>) => setScelta({ chiave: chiaveFiltri, ids: new Set(ids) });
  const selezionabile = useMemo(() => new Set(selezionabili.map((v) => v.id)), [selezionabili]);
  const attivi = filtriArretratiAttivi(filtri);

  if (isError) return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {t("Non riesco a leggere gli arretrati.")}
      <Button variant="outline" size="sm" onClick={onRiprova}><RefreshCcw className="mr-1.5 h-3.5 w-3.5" />{t("Riprova")}</Button>
    </div>
  );
  if (!voci) return <div aria-label={t("Caricamento…")}><Skeleton className="h-64 w-full rounded-xl" /></div>;
  if (!voci.length) return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-12 text-center">
      <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" aria-hidden="true" />
      <p role="status" className="mt-2 text-sm font-semibold text-slate-800">{t("Nessun arretrato: i mesi precedenti sono tutti controllati.")}</p>
    </div>
  );

  const mesi = [...new Set(tutte.map((v) => v.mese))].sort().reverse(), anni = [...new Set(mesi.map((m) => m.slice(0, 4)))];
  const quanti = (inizio: string) => tutte.filter((v) => v.data.startsWith(inizio)).length;
  const periodi = [
    { value: "", label: t("Tutti gli arretrati") }, { value: "mese-prima", label: t("Mese precedente") },
    { value: "ultimi-3", label: t("Ultimi {n} mesi conclusi", { n: 3 }) }, { value: "ultimi-6", label: t("Ultimi {n} mesi conclusi", { n: 6 }) }, { value: "ultimi-12", label: t("Ultimi {n} mesi conclusi", { n: 12 }) },
    { value: "anno", label: t("Anno corrente, mese in corso escluso") }, { value: "anno-prima", label: t("Anno precedente") }, { value: "intervallo", label: t("Periodo personalizzato") },
    ...anni.map((a) => ({ value: `a:${a}`, label: `${a} (${n(quanti(a))})`, group: t("Anno") })),
    ...mesi.map((m) => ({ value: `m:${m}`, label: `${nomeMeseDocumenti(m)} (${n(quanti(m))})`, group: t("Mese") })),
  ];
  const conVuota = (nome: string, valore: string, voci: Array<{ value: string; label: string }>) =>
    [{ value: "", label: nome }, ...(valore && !voci.some((v) => v.value === valore) ? [{ value: valore, label: `${nome} (0)` }] : []), ...voci];
  // Le tendine contano su ciò che gli altri filtri lasciano: dentro ogni tendina il suo filtro non vale.
  const scelte = (chiave: keyof FiltriArretrati, di: Parameters<typeof scelteArretrati>[1], nome: string) =>
    conVuota(nome, filtri[chiave], scelteArretrati(filtraArretrati(tutte, { ...filtri, [chiave]: "" }, oggi), di));
  const tendina = (chiave: keyof FiltriArretrati, nome: string, di: Parameters<typeof scelteArretrati>[1]) => {
    const opzioni = scelte(chiave, di, nome);
    return opzioni.length < 2 ? null : <OfficeSelect key={chiave} label={nome} value={filtri[chiave]} onValueChange={(v) => imposta({ [chiave]: v })} options={opzioni} className="h-8 w-full text-xs max-sm:h-10" />;
  };
  const extra = [
    tendina("persona", rendiconti ? t("Dipendente") : t("Lavoratore"), (v) => v.persone), tendina("squadra", t("Squadra"), (v) => v.squadre),
    tendina("responsabile", t("Responsabile di cantiere"), (v) => [v.responsabile]), tendina("autore", t("Inserito da"), (v) => [v.inseritoDa]), tendina("verifica", t("Controllato la prima volta da"), (v) => [v.controllatoDa]),
  ].filter(Boolean);
  const nExtra = (["persona", "squadra", "responsabile", "autore", "verifica"] as const).filter((c) => filtri[c]).length;
  const intervallo = intervalloArretrati(filtri, oggi);
  const alterna = (campo: "stato" | "eta" | "gruppo", valore: string) => imposta({ [campo]: filtri[campo] === valore ? "" : valore });

  const stato = (v: Arretrato) => <>
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] font-medium leading-4", v.motivo === "ricontrollo" ? "border-orange-300 bg-orange-50 text-orange-800" : "border-amber-300 bg-amber-50 text-amber-800")}
      title={v.motivo === "ricontrollo" && v.correttoDa ? t("Cambiato da {nome} dopo il controllo", { nome: v.correttoDa }) : undefined}>
      {v.motivo === "ricontrollo" ? <RotateCcw className="h-3 w-3" aria-hidden="true" /> : <Clock3 className="h-3 w-3" aria-hidden="true" />}{v.motivo === "ricontrollo" ? t("Da ricontrollare") : t("Mai controllato")}</span>
    {v.ritardo !== null && <EtichettaRitardo giorni={v.ritardo} />}
    {v.anomalie.map((a) => <span key={a} className="whitespace-nowrap rounded border border-red-200 bg-red-50 px-1.5 text-[11px] font-medium leading-4 text-red-700">{t(a)}</span>)}
  </>;
  const eta = (v: Arretrato) => <span className={cn("whitespace-nowrap font-semibold tabular-nums", VESTE_URGENZA[urgenzaArretrati(v.giorni)].testo)}
    title={t("In attesa di controllo da {n} giorni", { n: n(v.attesa) })}>{t("{n} giorni", { n: n(v.giorni) })}</span>;
  const casella = (v: Arretrato) => selezionabile.has(v.id) && <Checkbox checked={scelti.has(v.id)} aria-label={t("Seleziona: {cantiere}, {data}", { cantiere: v.cantiere, data: data(v.data) })}
    onCheckedChange={() => scegli(scelti.has(v.id) ? [...scelti].filter((x) => x !== v.id) : [...scelti, v.id])} />;
  const valore = (v: Arretrato) => (rendiconti ? formatCurrency(v.importi?.totale ?? 0) : `${n(v.ore)} h`);
  const chi = (v: Arretrato) => (rendiconti ? t("N. {n}", { n: v.numero ?? 0 }) : v.persone.map((p) => p.nome).join(", "));
  const nomeGruppo = (chiave: string, nome: string) => (filtri.gruppo === "mese" ? nomeMeseDocumenti(chiave) : filtri.gruppo === "eta" || !chiave ? t(nome) : nome);

  const tabella = (righe: readonly Arretrato[]) => telefono ? (
    <ElencoTelefono etichetta={t("Arretrati")}>
      {righe.map((v) => <RigaElenco key={v.id} segno={casella(v) || undefined} scelta={scelti.has(v.id)} titolo={v.cantiere} nota={note(data(v.data), v.committente.nome)}
        altraNota={<span className="flex flex-wrap gap-1">{stato(v)}</span>} valore={valore(v)} stato={eta(v)} etichetta={t("Controlla: {cantiere}, {data}", { cantiere: v.cantiere, data: data(v.data) })} onApri={() => onApri(v)} />)}
    </ElencoTelefono>
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[60rem] table-fixed border-collapse text-xs" aria-label={t("Arretrati")}>
        <thead className="border-b bg-slate-50 text-left text-[11px] text-slate-500">
          <tr>
            <th scope="col" className="w-9 px-2 py-1.5"><Checkbox aria-label={t("Seleziona quelli mostrati")} disabled={!righe.some((v) => selezionabile.has(v.id))}
              checked={righe.some((v) => selezionabile.has(v.id)) && righe.every((v) => !selezionabile.has(v.id) || scelti.has(v.id))}
              onCheckedChange={(si) => { const ids = righe.filter((v) => selezionabile.has(v.id)).map((v) => v.id); scegli(si ? [...scelti, ...ids] : [...scelti].filter((x) => !ids.includes(x))); }} /></th>
            <th scope="col" className="w-24 px-2 py-1.5 font-medium">{t("Giorno")}</th>
            <th scope="col" className="px-2 py-1.5 font-medium">{t("Cantiere")}</th>
            <th scope="col" className="w-36 px-2 py-1.5 font-medium">{t("Committente")}</th>
            <th scope="col" className={cn("px-2 py-1.5 font-medium", rendiconti ? "w-16" : "w-44")}>{rendiconti ? t("Numero") : t("Persone")}</th>
            <th scope="col" className="w-24 px-2 py-1.5 text-right font-medium">{rendiconti ? t("Totale") : t("Ore")}</th>
            <th scope="col" className="w-24 px-2 py-1.5 text-right font-medium">{t("Arretrato da")}</th>
            <th scope="col" className="w-80 px-2 py-1.5 font-medium">{t("Stato")}</th>
            <th scope="col" className="w-24 px-2 py-1.5"><span className="sr-only">{t("Azioni")}</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {righe.map((v) => (
            <tr key={v.id} className="h-10 cursor-pointer hover:bg-slate-50" onClick={() => onApri(v)}>
              <td className="px-2" onClick={(e) => e.stopPropagation()}>{casella(v)}</td>
              <td className="whitespace-nowrap px-2 tabular-nums">{data(v.data)}</td>
              <td className="truncate px-2 font-medium text-slate-900" title={v.cantiere}>{v.cantiere}</td>
              <td className="truncate px-2 text-slate-600" title={v.committente.nome}>{t(v.committente.nome)}</td>
              <td className="truncate px-2 text-slate-600" title={chi(v)}>{chi(v)}</td>
              <td className="whitespace-nowrap px-2 text-right tabular-nums">{valore(v)}</td>
              <td className="px-2 text-right">{eta(v)}</td>
              <td className="px-2"><span className="flex items-center gap-1 overflow-hidden">{stato(v)}</span></td>
              <td className="px-2 text-right"><Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" aria-label={t("Controlla: {cantiere}, {data}", { cantiere: v.cantiere, data: data(v.data) })} onClick={(e) => { e.stopPropagation(); onApri(v); }}>{puoControllare(v) ? t("Controlla") : t("Apri")}</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-3">
      <OperationalSummary label={t("Arretrati")} title={t("Arretrati di tutti i mesi precedenti")} icon={History}
        destra={<>
          <Button type="button" variant="outline" size="sm" className="h-8 px-2.5 text-xs" aria-expanded={dettagli} onClick={() => setDettagli((x) => !x)}>{dettagli ? t("Meno dettagli") : t("Più dettagli")}</Button>
          {giro.avviato ? <Button type="button" size="sm" className="h-8 px-2.5 text-xs" onClick={giro.riprendi}><Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Riprendi controllo ({n})", { n: n(giro.rimasti) })}</Button>
            : daFare.length > 0 && <Button type="button" size="sm" className="h-8 px-2.5 text-xs" onClick={() => giro.avvia(daFare.map((v) => v.id))}><Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Inizia controllo arretrati")}</Button>}
        </>}>
        <OperationalSummaryMetric label={t("Documenti arretrati")} value={n(k.documenti)} tone="amber" active={false} onClick={() => imposta({ ...FILTRI_ARRETRATI_VUOTI, ordine: filtri.ordine, gruppo: filtri.gruppo })} hint={t("Togli tutti i filtri")} />
        <OperationalSummaryMetric label={t("Cantieri")} value={n(k.cantieri)} active={filtri.gruppo === "cantiere"} onClick={() => alterna("gruppo", "cantiere")} />
        <OperationalSummaryMetric label={t("Committenti")} value={n(k.committenti)} active={filtri.gruppo === "committente"} onClick={() => alterna("gruppo", "committente")} />
        <OperationalSummaryMetric label={t("Mesi")} value={n(k.mesi)} active={filtri.gruppo === "mese"} onClick={() => alterna("gruppo", "mese")} />
        <OperationalSummaryMetric label={t("Il più vecchio")} value={t("{n} giorni", { n: n(k.piuVecchio) })} tone={k.piuVecchio > 30 ? "amber" : undefined} active={false} onClick={() => { const primo = ordinaArretrati(filtrate, "")[0]; if (primo) onApri(primo); }} hint={t("Apri il documento più vecchio")} />
        <OperationalSummaryMetric label={t("Oltre 30 giorni")} value={n(senzaScelte.oltre30)} tone="amber" active={filtri.eta === "oltre-30"} onClick={() => alterna("eta", "oltre-30")} />
      </OperationalSummary>
      {dettagli && (
        <section aria-label={t("Dettagli degli arretrati")} className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {([["Oltre 90 giorni", senzaScelte.oltre90, "eta", "oltre-90"], ["Da ricontrollare", senzaScelte.daRicontrollare, "stato", "ricontrollo"], ["Inseriti in ritardo", senzaScelte.inRitardo, "stato", "ritardo"]] as const).map(([nome, v, campo, scelta]) => (
            <button key={nome} type="button" aria-pressed={filtri[campo] === scelta} onClick={() => alterna(campo, scelta)} className={cn("rounded-md px-1 text-left hover:bg-slate-50", filtri[campo] === scelta && "bg-orange-50")}>
              <span className="block text-xs text-slate-500">{t(nome)}</span><b className="tabular-nums text-slate-900">{n(v)}</b></button>
          ))}
          {(rendiconti ? [["Manodopera", k.importi.manodopera], ["Materiali", k.importi.materiali], ["Mezzi e trasporti", k.importi.mezzi], ["Altre voci", k.importi.altro], ["Totale da verificare", k.importi.totale]] as const : []).map(([nome, v]) => (
            <div key={nome} className="px-1"><span className="block text-xs text-slate-500">{t(nome)}</span><b className="tabular-nums text-slate-900">{formatCurrency(v)}</b></div>
          ))}
          {(!rendiconti || k.ore > 0) && <div className="px-1"><span className="block text-xs text-slate-500">{t("Ore da verificare")}</span><b className="tabular-nums text-slate-900">{n(k.ore)} h</b></div>}
          <p className="col-span-full text-xs text-slate-500">
            {t("Tre tempi diversi: l'arretrato parte dalla giornata lavorata, il ritardo dal giorno in cui è stato inserito, l'attesa da quando aspetta il controllo.")}
            {rendiconti && k.importi.senzaPrezzo > 0 && <b className="text-amber-800"> {t("Totale incompleto: righe ancora senza prezzo {n}.", { n: n(k.importi.senzaPrezzo) })}</b>}
            {!rendiconti && conCosti && ` ${t("Il costo della manodopera si calcola all'approvazione: prima sarebbe una stima, quindi qui non c'è.")}`}
          </p>
        </section>
      )}

      {giro.totale > 0 && !giro.corrente && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900"><b>{t("{fatti} verificati su {totale}", { fatti: n(giro.verificati), totale: n(giro.totale) })}</b> · {giro.rimasti ? t("{n} rimanenti", { n: n(giro.rimasti) }) : t("Giro finito.")}{giro.saltati > 0 && ` · ${t("{n} saltati", { n: n(giro.saltati) })}`}</p>}

      <BarraElenco label={t("Filtri degli arretrati")} classeFiltri="max-sm:flex-wrap"
        destra={<>
          <OfficeSelect label={t("Raggruppa")} value={filtri.gruppo} onValueChange={(v) => { setAperti(new Set()); imposta({ gruppo: v }); }} className="h-8 w-40 text-xs max-sm:h-10 max-sm:flex-1"
            options={[{ value: "", label: t("Non raggruppare") }, { value: "mese", label: t("Per mese") }, { value: "committente", label: t("Per committente") }, { value: "cantiere", label: t("Per cantiere") }, { value: "persona", label: t("Per lavoratore") }, { value: "eta", label: t("Per anzianità") }]} />
          <OfficeSelect label={t("Ordina")} value={filtri.ordine || "vecchi"} onValueChange={(v) => imposta({ ordine: v === "vecchi" ? "" : v })} className="h-8 w-44 text-xs max-sm:h-10 max-sm:flex-1"
            options={[{ value: "vecchi", label: t("Prima i più vecchi") }, { value: "recenti", label: t("Prima i più recenti") }, { value: "attesa", label: t("In attesa da più tempo") }, { value: "committente", label: t("Committente") }, { value: "cantiere", label: t("Cantiere") }, { value: "persona", label: rendiconti ? t("Dipendente") : t("Lavoratore") },
              { value: "inserimento", label: t("Ultimi inseriti") }, { value: "modifica", label: t("Ultimi modificati") }, ...(rendiconti ? [{ value: "importo", label: t("Importo più alto") }] : [])]} />
        </>}
        sotto={<div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs text-slate-600">
          {extra.length > 0 && <OperationalExtraFilters count={nExtra}><div className="grid gap-2 sm:grid-cols-2">{extra}</div></OperationalExtraFilters>}
          <span>{t("{n} arretrati su {totale}", { n: n(filtrate.length), totale: n(tutte.length) })} · {t("il periodo scelto prima non conta qui")}</span>
          {!intervallo && <span role="status" className="text-amber-700">{t("Scegli una data iniziale e una finale valide.")}</span>}
          {attivi && <button type="button" className="ml-auto inline-flex items-center gap-1 font-medium text-slate-700 underline-offset-2 hover:underline" onClick={() => imposta({ ...FILTRI_ARRETRATI_VUOTI, ordine: filtri.ordine, gruppo: filtri.gruppo })}><X className="h-3 w-3" aria-hidden="true" />{t("Azzera filtri")}</button>}
        </div>}>
        <div className={cn(RICERCA_ELENCO, "max-sm:basis-full min-[1440px]:basis-32")}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input value={filtri.q} onChange={(e) => imposta({ q: e.target.value })} placeholder={t("Cerca negli arretrati")} aria-label={t("Cerca negli arretrati")} className="h-10 w-full pl-8 text-base sm:h-8 sm:text-xs" />
        </div>
        <OfficeSelect label={t("Periodo")} value={filtri.periodo} onValueChange={(v) => imposta({ periodo: v, da: "", a: "" })} options={periodi} className={FILTRO} />
        {filtri.periodo === "intervallo" && <>
          <Input type="date" aria-label={t("Dal giorno")} className="h-8 w-32 text-xs" value={filtri.da} onChange={(e) => imposta({ da: e.target.value })} />
          <Input type="date" aria-label={t("Al giorno")} className="h-8 w-32 text-xs" value={filtri.a} onChange={(e) => imposta({ a: e.target.value })} />
        </>}
        <OfficeSelect label={t("Anzianità")} value={filtri.eta} onValueChange={(v) => imposta({ eta: v })} className={FILTRO}
          options={[{ value: "", label: t("Ogni anzianità") }, ...[[1, 7], [8, 15], [16, 30], [31, 60], [61, 90], [91, 180]].map(([da, a]) => ({ value: `${da}-${a}`, label: t("Da {da} a {a} giorni", { da, a }) })),
            { value: "oltre-30", label: t("Oltre 30 giorni") }, { value: "oltre-90", label: t("Oltre 90 giorni") }, { value: "oltre-180", label: t("Oltre 180 giorni") }]} />
        <OfficeSelect label={t("Stato")} value={filtri.stato} onValueChange={(v) => imposta({ stato: v })} className={FILTRO}
          options={[{ value: "", label: t("Ogni stato") }, { value: "mai", label: t("Mai controllati") }, { value: "ricontrollo", label: t("Modificati dopo il controllo") }, { value: "anomalie", label: t("Con anomalie") }, { value: "ritardo", label: t("Inseriti in ritardo") }]} />
        <OfficeSelect label={t("Committente")} value={filtri.committente} onValueChange={(v) => imposta({ committente: v, cantiere: v && filtri.cantiere && !tutte.some((x) => x.orderId === filtri.cantiere && x.committente.chiave === v) ? "" : filtri.cantiere })} options={scelte("committente", (v) => [v.committente], t("Committenti"))} className={FILTRO} />
        <OfficeSelect label={t("Cantiere")} value={filtri.cantiere} onValueChange={(v) => imposta({ cantiere: v })} options={scelte("cantiere", (v) => [{ chiave: v.orderId, nome: v.cantiere }], t("Cantieri"))} className={FILTRO} />
      </BarraElenco>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {barra(selezionabili.filter((v) => scelti.has(v.id)), () => scegli([]), { quanti: selezionabili.length, onScegli: () => scegli(selezionabili.map((v) => v.id)) })}
        {filtrate.length === 0 ? <p className="px-4 py-10 text-center text-sm text-slate-500">{t("Nessun arretrato con questi filtri.")}</p>
          : gruppi ? <>
            {filtri.gruppo === "persona" && <p className="border-b px-3 py-1.5 text-xs text-slate-500">{t("Un documento con più persone compare sotto ognuna: i documenti restano {n}.", { n: n(filtrate.length) })}</p>}
            {gruppi.map((g) => {
              const aperto = aperti.has(g.chiave), nome = nomeGruppo(g.chiave, g.nome), fare = g.voci.filter(puoControllare);
              return (
                <div key={g.chiave} className="border-b last:border-b-0">
                  <div className="flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50">
                    <button type="button" aria-expanded={aperto} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left text-sm" onClick={() => setAperti((s) => { const x = new Set(s); if (!x.delete(g.chiave)) x.add(g.chiave); return x; })}>
                      {aperto ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />}
                      <span className="truncate font-semibold text-slate-900">{nome}</span>{" "}
                      <span className="shrink-0 rounded-full bg-orange-100 px-2 text-xs font-semibold tabular-nums text-orange-900">{n(g.voci.length)}</span>{" "}
                      <span className="shrink-0 text-xs text-slate-500 max-sm:hidden">{t("il più vecchio {n} giorni", { n: n(Math.max(...g.voci.map((v) => v.giorni))) })}</span>
                    </button>
                    {fare.length > 0 && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" aria-label={t("Controlla in fila: {nome}", { nome })} onClick={() => giro.avvia(fare.map((v) => v.id))}><Play className="mr-1 h-3 w-3" aria-hidden="true" />{t("Controlla")}</Button>}
                  </div>
                  {aperto && <div className="border-t bg-white">{tabella(g.voci.slice(0, mostrati))}
                    {g.voci.length > mostrati && <div className="border-t p-2 text-center"><Button type="button" variant="outline" size="sm" onClick={() => setMostrati((x) => x + PAGINA)}>{t("Mostra altri {n}", { n: n(Math.min(PAGINA, g.voci.length - mostrati)) })}</Button></div>}</div>}
                </div>
              );
            })}
          </> : <>
            {tabella(filtrate.slice(0, mostrati))}
            {filtrate.length > mostrati && <div className="border-t p-2 text-center"><Button type="button" variant="outline" size="sm" onClick={() => setMostrati((x) => x + PAGINA)}>{t("Mostra altri {n}", { n: n(Math.min(PAGINA, filtrate.length - mostrati)) })}</Button></div>}
          </>}
      </section>
    </div>
  );
}

/** In cima al documento, durante il giro guidato: a che punto si è, salta, interrompi. */
export function TestataSmaltimento({ giro, titolo }: { giro: ReturnType<typeof useSmaltimento>; titolo?: string }) {
  const t = useT();
  const p = giro.totale ? (giro.verificati / giro.totale) * 100 : 0;
  return (
    <div className="mb-1 space-y-1.5 border-b border-slate-100 pb-3 pr-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-xs tabular-nums text-slate-600"><b className="text-slate-900">{t("{fatti} verificati su {totale}", { fatti: n(giro.verificati), totale: n(giro.totale) })}</b> · {t("{n} rimanenti", { n: n(giro.rimasti) })} · {p.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%{giro.saltati > 0 && ` · ${t("{n} saltati", { n: n(giro.saltati) })}`}</p>
        <span className="flex gap-2">
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={giro.interrompi}>{t("Interrompi")}</Button>
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={giro.salta}>{t("Salta")}</Button>
        </span>
      </div>
      <div role="progressbar" aria-label={t("Avanzamento del controllo")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)} className="h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${p}%` }} /></div>
      {titolo && <p className="truncate text-xs text-slate-500">{titolo}</p>}
    </div>
  );
}
