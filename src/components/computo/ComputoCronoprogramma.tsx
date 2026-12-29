/**
 * Il cronoprogramma dei lavori nel passo Documento del preventivo con computo:
 * Silvio lo propone dalle voci del computo, oppure si parte dai capitoli; le
 * fasi si correggono in un pop-up (inizio e durata in giorni lavorativi) e il Gantt
 * si ridisegna mentre si scrive. Nel PDF esce se la sezione è accesa nel passo Documento.
 */
import { useState } from "react";
import { Calculator, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BozzaComputo } from "@/lib/computo/editorNativo";
import { preparaCrono, type ClientCrono } from "../../../shared/piano-cantiere/cronoCalcolato.ts";
import { regioneDaProvincia } from "../../../shared/piano-cantiere/regioni.ts";
import { cronoDaCapitoli, dataBreve, dataDelGiorno, durataTotale, leggiData, normalizzaFasi, richiestaCrono, vociPerCrono, type Cronoprogramma, type FaseCrono } from "@/lib/computo/cronoprogramma";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const entro = (s: string, massimo: number) => { const n = Number.parseInt(s, 10); return Number.isFinite(n) && n > 0 ? Math.min(massimo, n) : 1; };
const intero = (s: string) => { const n = Number.parseInt(s, 10); return Number.isFinite(n) && n > 0 ? Math.min(2000, n) : 1; };

export default function ComputoCronoprogramma({ bozza, companyId, disabilitato, onChange }: {
  bozza: BozzaComputo; companyId?: string; disabilitato?: boolean;
  onChange: (patch: Pick<Partial<BozzaComputo>, "cronoprogramma" | "mostraCronoprogrammaPdf">) => void;
}) {
  const t = useT();
  const crono = bozza.cronoprogramma;
  const [chiedendo, setChiedendo] = useState(false);
  const [indicazioni, setIndicazioni] = useState("");
  const [calcolando, setCalcolando] = useState(false);
  const [squadre, setSquadre] = useState(1);
  const [persone, setPersone] = useState(2);
  const [avviso, setAvviso] = useState<string | null>(null);
  const [conferma, setConferma] = useState(false);
  const [conSilvio, setConSilvio] = useState(false);
  const [aperto, setAperto] = useState(false);
  const cambia = (patch: Partial<Cronoprogramma>) => onChange({ cronoprogramma: { ...crono, ...patch } });
  const cambiaFase = (id: string, patch: Partial<FaseCrono>) => cambia({ fasi: crono.fasi.map(f => f.id === id ? { ...f, ...patch } : f) });
  const totale = durataTotale(crono);
  const inizio = leggiData(crono.dataInizio);
  const barra = (f: FaseCrono) => ({ left: `${(f.inizio - 1) / Math.max(1, totale) * 100}%`, width: `${Math.max(2, f.durata / Math.max(1, totale) * 100)}%` });
  const dataNonValida = !!crono.dataInizio.trim() && !inizio;

  /** Stesse voci, stesse durate: il conto lo fa il codice, senza credito AI. */
  const calcola = async () => {
    if (!companyId) return;
    // Sostituisce le fasi scritte: si chiede prima.
    if (crono.fasi.length && !conferma) { setConferma(true); return; }
    setConferma(false);
    setCalcolando(true);
    try {
      const esito = await preparaCrono(supabase as unknown as ClientCrono, companyId, vociPerCrono(bozza), { squadre, personePerSquadra: persone }, regioneDaProvincia);
      const fasi = normalizzaFasi(esito.fasi.map(f => ({ id: crypto.randomUUID(), nome: f.nome, inizio: f.inizio, durata: f.durata, nota: f.nota })));
      if (!fasi.length) throw new Error("Il computo non ha ancora lavorazioni: aggiungile prima.");
      if (!(esito.ore > 0)) throw new Error("Mancano i dati per calcolare i tempi: aggiungi i prezzi alle voci, o parti dai capitoli.");
      onChange({ cronoprogramma: { ...crono, fasi }, mostraCronoprogrammaPdf: crono.fasi.length ? bozza.mostraCronoprogrammaPdf : true });
      setAvviso(esito.avvisoInterno);
      toast.success(t("Cronoprogramma calcolato"), { description: t("{n} fasi, {valore} giorni lavorativi. Correggile dove serve.", { n: fasi.length, valore: String(durataTotale({ fasi }) ?? "") }) });
    } catch (e) { toast.error((e as Error).message); }
    finally { setCalcolando(false); }
  };

  const chiediASilvio = async () => {
    if (!companyId) return;
    setAvviso(null);
    setChiedendo(true);
    try {
      const { data, error } = await supabase.functions.invoke("computo-cronoprogramma", {
        body: { company_id: companyId, ...richiestaCrono(bozza), note: indicazioni.trim() || undefined },
      });
      if (error) {
        const contesto = (error as { context?: Response }).context;
        const dettaglio: { error?: string } | null = contesto ? await contesto.json().catch((): null => null) : null;
        throw new Error(dettaglio?.error || "Silvio non ha risposto: riprova tra qualche secondo.");
      }
      const risposta = data as { fasi?: { nome: string; inizio: number; durata: number; nota?: string }[]; nota?: string };
      const fasi = normalizzaFasi((risposta.fasi ?? []).map(f => ({ id: crypto.randomUUID(), nome: f.nome, inizio: f.inizio, durata: f.durata, nota: f.nota ?? "" })));
      if (!fasi.length) throw new Error("Silvio non ha proposto fasi: riprova, oppure parti dai capitoli.");
      onChange({ cronoprogramma: { ...crono, fasi, nota: risposta.nota ?? "" }, mostraCronoprogrammaPdf: true });
      toast.success(t("Cronoprogramma pronto"), { description: t("{n} fasi, {valore} giorni lavorativi. Correggile dove serve.", { n: fasi.length, valore: String(durataTotale({ fasi }) ?? "") }) });
    } catch (e) { toast.error((e as Error).message); }
    finally { setChiedendo(false); }
  };

  const fermo = disabilitato || chiedendo || calcolando || !bozza.voci.length;
  const partiDaiCapitoli = () => {
    if (fermo) return;
    setConferma(false);
    setAvviso(null);
    onChange({ cronoprogramma: cronoDaCapitoli(bozza, crono.dataInizio), mostraCronoprogrammaPdf: true });
  };
  const daSostituire = crono.fasi.length > 0 || crono.nota.trim().length > 0;
  const pulsanteCapitoli = (
    <Button type="button" size="sm" variant="outline" className="h-9" disabled={fermo}
      onClick={daSostituire ? undefined : partiDaiCapitoli}>
      {t("Parti dai capitoli")}
    </Button>
  );

  /** Come si prepara: col calcolo, dai capitoli o chiedendo a Silvio. */
  const prepara = <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {companyId && <>
        <span className="flex items-center gap-1.5 text-[13px]"><Input id="crono-squadre" aria-label={t("Squadre")} className="h-9 w-14 px-2 text-center tabular-nums" type="number" min={1} max={10} value={squadre} onChange={e => setSquadre(entro(e.target.value, 10))} />{squadre === 1 ? t("squadra da") : t("squadre da")}
          <Input id="crono-persone" aria-label={t("Persone a squadra")} className="h-9 w-14 px-2 text-center tabular-nums" type="number" min={1} max={30} value={persone} onChange={e => setPersone(entro(e.target.value, 30))} />{persone === 1 ? t("persona") : t("persone")}</span>
        <Button type="button" size="sm" className="h-9 bg-blue-950 text-white hover:bg-blue-900" disabled={fermo} onClick={() => { void calcola(); }}>
          {calcolando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Calculator className="mr-1 h-4 w-4 text-orange-300" />}{conferma ? t("Sostituisco le fasi scritte?") : crono.fasi.length ? t("Ricalcola i tempi") : t("Calcola i tempi")}</Button>
      </>}
      {!daSostituire ? pulsanteCapitoli : (
        <AlertDialog>
          <AlertDialogTrigger asChild>{pulsanteCapitoli}</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{crono.fasi.length ? t("Sostituisco le fasi scritte?") : t("Nota sotto il cronoprogramma")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("Le fasi dei capitoli sostituiranno quelle attuali e le relative note. Cambierà anche la nota sotto il cronoprogramma. La data di inizio resterà invariata e il cronoprogramma sarà incluso nel PDF.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
              <AlertDialogAction disabled={fermo} onClick={partiDaiCapitoli}>{t("Sostituisci")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {companyId && !conSilvio && <Button type="button" size="sm" variant="ghost" className="h-9" disabled={fermo} onClick={() => setConSilvio(true)}><Sparkles className="mr-1 h-4 w-4" />{t("Chiedi a Silvio")}</Button>}
    </div>
    {companyId && conSilvio && <div className="flex flex-wrap items-center gap-2">
      <Input id="crono-indicazioni" autoFocus aria-label={t("Indicazioni per Silvio (facoltative)")} className="h-9 min-w-[14rem] flex-1" maxLength={1000} placeholder={t("Es. inizio a marzo, il cliente vuole finire entro giugno")} value={indicazioni} onChange={e => setIndicazioni(e.target.value)} />
      <Button type="button" size="sm" variant="outline" className="h-9" disabled={fermo} onClick={() => { void chiediASilvio(); }}>
        {chiedendo ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}{crono.fasi.length ? t("Rifallo con Silvio") : t("Proposta di Silvio")}</Button>
    </div>}
  </div>;

  if (!crono.fasi.length) return <section aria-label={t("Cronoprogramma dei lavori")}>{prepara}</section>;
  return <section aria-label={t("Cronoprogramma dei lavori")} className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm">{t("{n} giorni lavorativi", { n: totale })}<span className="text-muted-foreground">{inizio ? ` · ${t("dal {da} al {a}", { da: inizio.toLocaleDateString(intlCampo()), a: dataDelGiorno(inizio, totale).toLocaleDateString(intlCampo()) })}` : ` · ${t("senza data di inizio")}`}</span></p>
      <Button type="button" size="sm" variant="outline" className="h-10 sm:h-9" disabled={disabilitato} onClick={() => setAperto(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" />{t("Modifica le fasi")}</Button>
    </div>
    <ul className="max-h-52 space-y-1 overflow-y-auto">{crono.fasi.map(f => <li key={f.id} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_2.5rem]">
      <span className="truncate" title={f.nome}>{f.nome}</span>
      <span aria-hidden="true" className="relative h-3 rounded-full bg-slate-100"><span className="absolute inset-y-0 rounded-full bg-orange-500" style={barra(f)} /></span>
      <span className="text-right tabular-nums text-muted-foreground">{t("{n} gg", { n: f.durata })}</span>
    </li>)}</ul>
    <Dialog open={aperto} onOpenChange={setAperto}><DialogContent className="flex max-h-[90dvh] flex-col gap-4 overflow-y-auto sm:max-w-4xl">
      <DialogHeader><DialogTitle>{t("Tempi e cronoprogramma")}</DialogTitle>
        <DialogDescription>{t("{n} fasi, {valore} giorni lavorativi. Correggile dove serve.", { n: crono.fasi.length, valore: String(totale) })}</DialogDescription></DialogHeader>
      {prepara}
      {avviso && <p className="rounded bg-slate-50 px-2 py-1.5 text-xs text-muted-foreground">{t("{avviso} Questa nota la vedi solo tu, nel PDF non esce.", { avviso: String(avviso ?? "") })}</p>}
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <div className="space-y-1"><Label htmlFor="crono-inizio" className="text-xs">{t("Inizio lavori")}</Label>
          <Input id="crono-inizio" className="h-9" maxLength={20} placeholder={t("gg/mm/aaaa")} value={crono.dataInizio} aria-invalid={dataNonValida} onChange={e => cambia({ dataInizio: e.target.value })} />
          {dataNonValida && <p className="text-[11px] text-allerta-700">{t("Scrivi la data come 15/03/2027.")}</p>}</div>
        <div className="space-y-1"><Label htmlFor="crono-nota" className="text-xs">{t("Nota sotto il cronoprogramma")}</Label>
          <Input id="crono-nota" className="h-9" maxLength={1000} value={crono.nota} onChange={e => cambia({ nota: e.target.value })} /></div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm sm:min-w-[640px]">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="py-1 pr-2 font-medium">{t("Fase")}</th><th className="w-16 py-1 pr-2 font-medium sm:w-20">{t("Dal giorno")}</th><th className="w-16 py-1 pr-2 font-medium sm:w-20">{t("Giorni")}</th><th className="hidden py-1 font-medium sm:table-cell">{t("Andamento")}</th><th className="w-8" />
          </tr></thead>
          <tbody>{crono.fasi.map((f, k) => <tr key={f.id} className="border-t align-top">
            <td className="py-1.5 pr-2"><Input aria-label={t("Nome della fase {k}", { k: k + 1 })} className="h-8" maxLength={200} value={f.nome} onChange={e => cambiaFase(f.id, { nome: e.target.value })} />
              {f.nota && <p className="mt-0.5 text-[11px] text-muted-foreground">{f.nota}</p>}</td>
            <td className="py-1.5 pr-2"><Input aria-label={t("Primo giorno della fase {k}", { k: k + 1 })} className="h-8 tabular-nums" inputMode="numeric" value={String(f.inizio)} onChange={e => cambiaFase(f.id, { inizio: intero(e.target.value) })} /></td>
            <td className="py-1.5 pr-2"><Input aria-label={t("Giorni della fase {k}", { k: k + 1 })} className="h-8 tabular-nums" inputMode="numeric" value={String(f.durata)} onChange={e => cambiaFase(f.id, { durata: intero(e.target.value) })} /></td>
            <td className="hidden py-1.5 sm:table-cell"><div className="relative mt-1.5 h-5 rounded bg-slate-100" aria-hidden="true">
              <span className="absolute inset-y-0 rounded bg-orange-500" style={barra(f)} />
            </div>{inizio && <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{dataBreve(dataDelGiorno(inizio, f.inizio))} - {dataBreve(dataDelGiorno(inizio, f.inizio + f.durata - 1))}</p>}</td>
            <td className="py-1.5 pl-1"><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Togli la fase {k}", { k: k + 1 })} onClick={() => cambia({ fasi: crono.fasi.filter(x => x.id !== f.id) })}><Trash2 className="h-4 w-4" /></Button></td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-between gap-2"><Button type="button" size="sm" variant="outline" disabled={crono.fasi.length >= 60} onClick={() => cambia({ fasi: [...crono.fasi, { id: crypto.randomUUID(), nome: "Nuova fase", inizio: totale + 1, durata: 1, nota: "" }] })}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi fase")}</Button>
        <Button type="button" onClick={() => setAperto(false)}>{t("Fatto")}</Button></div>
    </DialogContent></Dialog>
  </section>;
}
