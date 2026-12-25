import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BozzaComputo, VoceEditor } from "@/lib/computo/editorNativo";
import { useAnalisiCostiPreventivo } from "@/hooks/useAnalisiCostiPreventivo";
import { CODICI_CONTROLLO_ECONOMICO, economiaVerificaComputo } from "@/lib/preventivi/economiaVerificaComputo";
import { applicaVerifica, fontiDichiarate, voceRichiesta, type RisposteDomande } from "@/lib/preventivi/coordinatore/computo";
import { coordinaVerifica, descriviCandidato, memoriaVuota, MAX_VOCI_VERIFICA, type EsitoVerifica, type MemoriaCoordinatore } from "@/lib/preventivi/coordinatore/coordinatore";
import type { DbLettura } from "@/lib/preventivi/coordinatore/agenti";
import { FASCIA_MARGINE_ABITUALE, margineValido, type VoceRichiesta } from "@/lib/preventivi/coordinatore/tipi";
import { numeroEditor } from "@/lib/computo/editorNativo";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Label } from "@/components/ui/label";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const euroFmt = () => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" });
const oggiIso = () => new Date().toLocaleDateString("en-CA");
const titolo = (v: VoceRichiesta) => (v.descrizione.trim().split("\n")[0] || "Voce senza descrizione").slice(0, 110);

const chiaveMargine = (companyId: string) => `eic:margine-obiettivo:${companyId}`;
function margineRicordato(companyId: string): string {
  try { return localStorage.getItem(chiaveMargine(companyId)) ?? ""; } catch { return ""; }
}
const ORIGINE = { indicato: "scelto da te", azienda: "quello dell'azienda", standard: "standard" } as const;

// Le letture restano in memoria finché la pagina è aperta: riaprire la verifica dopo aver cambiato una quantità non rilegge i listini.
const memorie = new Map<string, MemoriaCoordinatore>();

export interface VerificaApplicata { voci: VoceEditor[]; applicate: number; risposteScritte: number; cambiateNelFrattempo: number }

/**
 * «Verifica prezzi e fonti»: una schermata sola. In alto ciò che manca e che solo l'utente sa (le domande),
 * poi le proposte con la fonte e la differenza dal valore attuale, infine le cose da guardare.
 * Un prezzo scritto a mano parte NON selezionato: si cambia solo se lo si spunta.
 */
type Props = {
  open: boolean; onOpenChange: (open: boolean) => void; companyId: string; voci: VoceEditor[]; vediCosti: boolean;
  onApplica: (esito: VerificaApplicata) => void;
  bozza?: BozzaComputo;
  ambitoAnalisi?: { draftId: string };
  /** Solo per le prove: il client con cui leggere. */
  db?: DbLettura;
};
type CostiAnalisi = Pick<ReturnType<typeof useAnalisiCostiPreventivo>, "analisi" | "attesa" | "errore">;

export default function VerificaPrezziFonti(props: Props) {
  return props.open && props.vediCosti && props.companyId && props.bozza && props.ambitoAnalisi?.draftId
    ? <VerificaConAnalisi key={`${props.companyId}:${props.ambitoAnalisi.draftId}`} {...props} />
    : <SchermataVerifica {...props} />;
}
function VerificaConAnalisi(props: Props) {
  const costiAnalisi = useAnalisiCostiPreventivo({ companyId: props.companyId, tipo: "computo", id: props.ambitoAnalisi!.draftId });
  return <SchermataVerifica {...props} costiAnalisi={costiAnalisi} />;
}
function SchermataVerifica({ open, onOpenChange, companyId, voci, vediCosti, onApplica, db, bozza, costiAnalisi }: Props & { costiAnalisi?: CostiAnalisi }) {
  const t = useT();
  const euro = euroFmt();
  const [esito, setEsito] = useState<EsitoVerifica | null>(null);
  const [analizzate, setAnalizzate] = useState<VoceRichiesta[]>([]);
  const [errore, setErrore] = useState("");
  const [inCorso, setInCorso] = useState(open);
  const [accettate, setAccettate] = useState<ReadonlySet<string>>(new Set());
  const [risposte, setRisposte] = useState<Required<RisposteDomande>>({ quantita: {}, prezzi: {} });
  // Il margine obiettivo: vuoto = decide l'azienda o lo standard; scritto = vale quello, e lo si ritrova la volta dopo.
  const [margine, setMargine] = useState(() => (vediCosti ? margineRicordato(companyId) : ""));
  const margineScelto = vediCosti ? numeroEditor(margine) : null;
  const margineDaUsare = margineValido(margineScelto) ? margineScelto : undefined;
  const giro = useRef(0);
  const vociAttuali = useRef(voci);
  useEffect(() => { vociAttuali.current = voci; }, [voci]);

  const avvia = useCallback(async () => {
    // Un solo giro alla volta conta: il risultato di uno superato si butta.
    const mio = ++giro.current;
    setInCorso(true); setErrore("");
    try {
      const richieste = vociAttuali.current.map(v => voceRichiesta(v, vediCosti));
      const client = db ?? (await import("@/integrations/supabase/client")).supabase as unknown as DbLettura;
      const chiave = `${companyId}|${vediCosti}`;
      if (!memorie.has(chiave)) { memorie.clear(); memorie.set(chiave, memoriaVuota()); }
      const risultato = await coordinaVerifica({ companyId, voci: richieste, fontiDichiarate: fontiDichiarate(vociAttuali.current), permessi: { costi: vediCosti }, oggi: oggiIso(), margineObiettivoPct: margineDaUsare }, client, memorie.get(chiave));
      if (mio !== giro.current) return;
      setEsito(risultato); setAnalizzate(richieste); setRisposte({ quantita: {}, prezzi: {} });
      // Di partenza si accetta tutto ciò che non tocca un prezzo scritto a mano.
      setAccettate(new Set(risultato.voci.filter(v => v.proposta && !v.proposta.suManuale).map(v => v.voceId)));
    } catch (e) {
      if (mio === giro.current) setErrore(e instanceof Error ? e.message : "Verifica non riuscita: riprova.");
    } finally {
      if (mio === giro.current) setInCorso(false);
    }
  }, [companyId, vediCosti, db, margineDaUsare]);

  // La verifica parte da sola all'apertura e si rifà quando cambia il margine, dopo che si è smesso di scrivere.
  const primoGiro = useRef(true);
  useEffect(() => {
    if (!open) return;
    const attesa = setTimeout(() => void avvia(), primoGiro.current ? 0 : 500);
    primoGiro.current = false;
    return () => clearTimeout(attesa);
  }, [open, avvia]);
  const cambiaMargine = (testo: string) => {
    setMargine(testo);
    try {
      const n = numeroEditor(testo);
      if (margineValido(n)) localStorage.setItem(chiaveMargine(companyId), testo.trim());
      else if (!testo.trim()) localStorage.removeItem(chiaveMargine(companyId));
    } catch { /* senza memoria del browser il margine vale per questa volta */ }
  };

  const perId = useMemo(() => new Map(analizzate.map(v => [v.id, v])), [analizzate]);
  const proposte = useMemo(() => (esito?.voci ?? []).filter(v => v.proposta && (v.proposta.prezzo !== undefined || v.proposta.costo !== undefined || v.proposta.fonte)), [esito]);
  const economiaEffettiva = useMemo(() => vediCosti && bozza && costiAnalisi && !costiAnalisi.attesa && !costiAnalisi.errore && esito
    ? economiaVerificaComputo({ bozza: { ...bozza, voci }, analisi: costiAnalisi.analisi, analizzate, esito, accettate, risposte, oggi: oggiIso() })
    : null, [vediCosti, bozza, voci, costiAnalisi, esito, analizzate, accettate, risposte]);
  const economiaMostrata = vediCosti ? costiAnalisi ? economiaEffettiva : esito?.economia : null;
  const domande = (esito?.controlli ?? []).filter(c => c.gravita === "domanda");
  const avvisi = [...(esito?.controlli ?? []).filter(c => c.gravita === "avviso" &&
    (!(costiAnalisi || !vediCosti) || !CODICI_CONTROLLO_ECONOMICO.has(c.codice))), ...(economiaEffettiva?.controlli ?? [])];
  const risposteDate = Object.values(risposte.quantita).filter(s => s.trim()).length + Object.values(risposte.prezzi).filter(s => s.trim()).length;
  const daApplicare = proposte.filter(p => accettate.has(p.voceId)).length;
  const cambia = (id: string, si: boolean) => setAccettate(prima => { const s = new Set(prima); if (si) s.add(id); else s.delete(id); return s; });

  const applica = () => {
    if (!esito) return;
    const fatto = applicaVerifica(vociAttuali.current, analizzate, esito.voci, accettate, { vediCosti, oggi: oggiIso(), risposte });
    onApplica(fatto);
    onOpenChange(false);
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="flex max-h-[90dvh] max-w-5xl flex-col gap-3 max-sm:p-3">
      <DialogHeader>
        <DialogTitle>{t("Verifica prezzi e fonti")}</DialogTitle>
        <DialogDescription>
          {vediCosti
            ? t("Confronto ogni voce con il listino dell'azienda, i preventivi già accettati, i listini dei fornitori e gli acquisti. Niente cambia finché non applichi.")
            : t("Confronto ogni voce con il listino dell'azienda, i preventivi già accettati. Niente cambia finché non applichi.")}
        </DialogDescription>
      </DialogHeader>
      {voci.length > MAX_VOCI_VERIFICA && <p role="alert" className="text-sm text-destructive">{t("La verifica lavora fino a {max} voci: questo preventivo ne ha {n}.", { max: MAX_VOCI_VERIFICA, n: voci.length })}</p>}
      {vediCosti && <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <div className="space-y-1">
          <Label htmlFor="margine-obiettivo" className="text-xs">{t("Margine obiettivo %")}</Label>
          <Input id="margine-obiettivo" className="h-8 w-24" inputMode="decimal" maxLength={6} value={margine}
            placeholder={esito ? String(esito.profilo.margineObiettivoPct).replace(".", ",") : "30"} onChange={e => cambiaMargine(e.target.value)} />
        </div>
        <p className="min-w-0 flex-1 pb-1 text-xs text-muted-foreground" data-testid="margine-spiegazione">
          {margine.trim() && !margineValido(margineScelto) ? <span className="text-destructive">{t("Scrivi una percentuale tra 1 e 94.")}</span>
            : esito ? <>{t("Uso il {margine}% ({origine}): è margine diretto, sul prezzo. Dove c'è solo il costo, il prezzo nasce da qui: costo 100 € → {prezzo}.", { margine: String(esito.profilo.margineObiettivoPct).replace(".", ","), origine: t(ORIGINE[esito.profilo.margineOrigine]), prezzo: euro.format(100 / (1 - esito.profilo.margineObiettivoPct / 100)) })}
              {(esito.profilo.margineObiettivoPct < FASCIA_MARGINE_ABITUALE.da || esito.profilo.margineObiettivoPct > FASCIA_MARGINE_ABITUALE.a) && <span className="text-allerta-700">{" "}{t("Di solito sta tra {da}% e {a}%.", { da: FASCIA_MARGINE_ABITUALE.da, a: FASCIA_MARGINE_ABITUALE.a })}</span>}</>
            : t("Di solito tra {da}% e {a}%.", { da: FASCIA_MARGINE_ABITUALE.da, a: FASCIA_MARGINE_ABITUALE.a })}
        </p>
      </div>}
      {inCorso && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Leggo listini e storico…")}</p>}
      {errore && <p role="alert" className="text-sm text-destructive">{t(errore)}</p>}
      {esito && !inCorso && <>
        <div data-testid="riepilogo-verifica">
          <FasciaNumeri label={t("Riepilogo della verifica")}>
            <Dato nome={t("Voci")} valore={esito.misure.vociTotali} />
            <Dato nome={t("Con una fonte")} valore={esito.misure.conFonte} extra={esito.misure.percentualeConFonte !== null ? `${String(esito.misure.percentualeConFonte).replace(".", ",")}%` : undefined} />
            <Dato nome={t("Proposte")} valore={proposte.length} />
            <Dato nome={t("Da completare")} valore={domande.length} tono="fare" />
            <Dato nome={t("Da guardare")} valore={avvisi.length} tono="fare" />
          </FasciaNumeri>
          <span className="sr-only">{t("{letture} letture, nessun costo AI", { letture: esito.misure.letture })}</span>
        </div>
        {costiAnalisi?.attesa && <p role="status" className="text-xs text-muted-foreground">{t("Carico i costi per verificare il margine…")}</p>}
        {costiAnalisi?.errore && <p role="alert" className="text-xs text-allerta-800">{t("Costi non disponibili: il margine non è calcolabile. Riapri la verifica per riprovare.")}</p>}
        {economiaMostrata && (costiAnalisi || economiaMostrata.vociConCosto > 0) && <p className="text-sm" data-testid="economia-verifica">
          {t(costiAnalisi ? economiaEffettiva?.costiParziali ? "Con le modifiche selezionate: ricavo {ricavo}, costo parziale {costo}, margine" : "Con le modifiche selezionate: ricavo {ricavo}, costo {costo}, margine" : "Con queste proposte: ricavo {ricavo}, costo {costo}, margine", {
            ricavo: euro.format(economiaMostrata.ricavo), costo: costiAnalisi && economiaEffettiva?.parziale && !economiaMostrata.costo && !economiaMostrata.vociConCosto ? "—" : euro.format(economiaMostrata.costo),
          })}{" "}
          <strong className={economiaMostrata.marginePct === null ? "text-muted-foreground" : economiaMostrata.marginePct < esito.profilo.margineObiettivoPct - 0.05 ? "text-allerta-700" : "text-emerald-700"}>{economiaMostrata.marginePct === null ? t("non calcolabile") : `${economiaMostrata.marginePct.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}</strong>
          {" "}{(economiaMostrata.vociConCosto === 1 ? t("su {n} voce con costo", { n: economiaMostrata.vociConCosto }) : t("su {n} voci con costo", { n: economiaMostrata.vociConCosto }))}{economiaMostrata.vociSenzaCosto ? ` ${t(costiAnalisi ? "· {n} costi da completare" : "· {n} senza costo, fuori dal conto", { n: economiaMostrata.vociSenzaCosto })}` : ""}.
          {economiaEffettiva && !economiaEffettiva.commercialeCompleto && ` ${t("Prezzi o quantità di vendita da completare o confermare.")}`}
        </p>}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {domande.length > 0 && <section aria-label={t("Da completare")} className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><HelpCircle className="h-4 w-4 text-blue-700" />{t("Da completare ({n})", { n: domande.length })}</h3>
            <ul className="divide-y rounded-lg border bg-card">{domande.map((d, i) => {
              const v = d.voceId ? perId.get(d.voceId) : undefined;
              const originale = d.voceId ? voci.find(x => x.id === d.voceId) : undefined;
              const campo = d.codice === "quantita_mancante" && originale && !originale.misure.length ? "quantita" as const : d.codice === "prezzo_senza_fonte" ? "prezzi" as const : null;
              return <li key={`${d.codice}-${d.voceId}-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">{d.testo}</span>
                {campo && v && <Input className="h-8 w-28" inputMode="decimal" maxLength={20} placeholder={campo === "quantita" ? v.unita || t("quantità") : t("€ per unità")}
                  aria-label={(campo === "quantita" ? t("Quantità di {voce}", { voce: titolo(v) }) : t("Prezzo di {voce}", { voce: titolo(v) }))} value={risposte[campo][v.id] ?? ""}
                  onChange={e => setRisposte(r => ({ ...r, [campo]: { ...r[campo], [v.id]: e.target.value } }))} />}
                {d.codice === "quantita_mancante" && originale && originale.misure.length > 0 && <span className="text-xs text-muted-foreground">{t("Completa le misure nella voce.")}</span>}
              </li>;
            })}</ul>
          </section>}
          {proposte.length > 0 && <section aria-label={t("Proposte")} className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><CheckCircle2 className="h-4 w-4 text-emerald-700" />{t("Proposte ({n})", { n: proposte.length })}</h3>
            <div className="overflow-x-auto rounded-lg border bg-card">
            <table role="table" className="verifica-proposte w-full text-left text-sm md:min-w-[760px]">
              <thead role="rowgroup" className="bg-muted/60 text-xs text-muted-foreground max-md:sr-only"><tr role="row">
                <th className="w-9 py-2 pl-3"><span className="sr-only">{t("Scegli")}</span></th>
                <th className="px-2 py-2 font-medium">{t("Lavorazione")}</th>
                <th className="w-28 px-2 py-2 text-right font-medium">{t("Prezzo ora")}</th>
                <th className="w-32 px-2 py-2 text-right font-medium">{t("Prezzo proposto")}</th>
                <th className="w-24 px-2 py-2 text-right font-medium">{t("Differenza")}</th>
                {vediCosti && <th className="w-32 px-2 py-2 pr-3 text-right font-medium">{t("Costo e margine")}</th>}
              </tr></thead>
              <tbody role="rowgroup" className="divide-y max-md:block">{proposte.map(e => {
              const v = perId.get(e.voceId); const p = e.proposta!;
              if (!v) return null;
              const margineVoce = vediCosti ? costiAnalisi ? economiaEffettiva?.margini.get(e.voceId) ?? null : e.marginePct : null;
              const altre = e.candidati.filter(c => c.id !== e.vendita?.id && c.id !== e.costo?.id);
              const scarto = p.prezzo !== undefined && v.prezzo ? (p.prezzo / v.prezzo - 1) * 100 : null;
              return <tr role="row" key={e.voceId} data-scelta={accettate.has(e.voceId) || undefined} className="align-top data-[scelta]:bg-primary/[0.03] max-md:grid max-md:grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] max-md:py-1.5">
                <td role="cell" className="py-2.5 pl-3"><Checkbox className="max-md:h-5 max-md:w-5" checked={accettate.has(e.voceId)} onCheckedChange={si => cambia(e.voceId, si === true)} aria-label={t("Applica la proposta per {voce}", { voce: titolo(v) })} /></td>
                <td role="cell" className="px-2 py-2 max-md:col-span-3">
                  <span className="block font-medium">{titolo(v)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {p.regola ? t("Calcolato: {regola}. Non viene da un listino: confermalo.", { regola: p.regola }) : e.vendita ? t("Fonte: {fonte}", { fonte: `${descriviCandidato(e.vendita)}${e.vendita.condizioni ? ` · ${e.vendita.condizioni}` : ""}` }) : p.fonte}
                    {p.costo !== undefined && e.costo ? ` · ${t("Costo stimato:")} ${e.costo.etichetta}` : ""}
                  </span>
                  {p.suManuale && <span className="block text-xs font-medium text-allerta-800">{t("sostituisce un prezzo scritto a mano")}</span>}
                  {altre.length > 0 && <details className="mt-0.5 text-xs text-muted-foreground">
                    <summary className="cursor-pointer">{t("Altre fonti trovate ({n})", { n: altre.length })}</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{altre.map(c => <li key={c.id}>{c.natura === "costo" ? `${t("Costo ·")} ` : ""}{descriviCandidato(c)}{c.condizioni ? ` · ${c.condizioni}` : ""}{c.selezionabile ? "" : ` ${t("· solo per confronto")}`}</li>)}</ul>
                  </details>}
                </td>
                <td role="cell" className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-muted-foreground max-md:col-start-2 max-md:py-0.5 max-md:text-left"><span className="block text-[11px] md:hidden" aria-hidden>{t("Prezzo ora")}</span>{v.prezzo === null ? t("nessuno") : euro.format(v.prezzo)}</td>
                <td role="cell" className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums max-md:py-0.5 max-md:text-left"><span className="block text-[11px] font-normal text-muted-foreground md:hidden" aria-hidden>{t("Prezzo proposto")}</span>{p.prezzo === undefined ? "—" : <>{euro.format(p.prezzo)}{v.unita ? <span className="ml-1 text-xs font-normal text-muted-foreground">/ {v.unita}</span> : null}</>}</td>
                <td role="cell" className="whitespace-nowrap px-2 py-2 text-right tabular-nums max-md:py-0.5 max-md:text-left"><span className="block text-[11px] text-muted-foreground md:hidden" aria-hidden>{t("Differenza")}</span>{scarto === null ? "—" : `${scarto > 0 ? "+" : ""}${scarto.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}</td>
                {vediCosti && <td role="cell" className="whitespace-nowrap px-2 py-2 pr-3 text-right tabular-nums max-md:col-span-3 max-md:col-start-2 max-md:py-0.5 max-md:text-left">
                  {p.costo !== undefined ? euro.format(p.costo) : margineVoce === null ? "—" : null}
                  {margineVoce !== null && <span className="block text-xs text-muted-foreground max-md:ml-2 max-md:inline">{t("margine {valore}%", { valore: margineVoce.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) })}</span>}
                </td>}
              </tr>;
            })}</tbody></table></div>
          </section>}
          {avvisi.length > 0 && <section aria-label={t("Da guardare")} className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-allerta-600" />{t("Da guardare ({n})", { n: avvisi.length })}</h3>
            <ul className="divide-y rounded-lg border bg-card text-sm">{avvisi.map((a, i) => <li key={`${a.codice}-${a.voceId}-${i}`} className="px-3 py-2">{a.testo}</li>)}</ul>
          </section>}
          {!domande.length && !proposte.length && !avvisi.length && <p className="text-sm">{t("Niente da proporre: ogni prezzo ha la sua fonte e i controlli non segnalano nulla.")}</p>}
          <p className="text-xs text-muted-foreground">{t("Sono controlli su ciò che è scritto: non dicono se manca una lavorazione che nessuno ha indicato.")}</p>
        </div>
      </>}
      <DialogFooter className="gap-2 sm:justify-between">
        <Button type="button" variant="outline" size="sm" disabled={inCorso || voci.length > MAX_VOCI_VERIFICA} onClick={() => void avvia()}><RefreshCw className="mr-1 h-4 w-4" />{t("Ricontrolla")}</Button>
        <span className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("Chiudi")}</Button>
          <Button type="button" size="sm" disabled={inCorso || !esito || (!daApplicare && !risposteDate)} onClick={applica}>
            {daApplicare || risposteDate ? (daApplicare + risposteDate === 1 ? t("Applica {n} modifica", { n: daApplicare + risposteDate }) : t("Applica {n} modifiche", { n: daApplicare + risposteDate })) : t("Niente da applicare")}
          </Button>
        </span>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
