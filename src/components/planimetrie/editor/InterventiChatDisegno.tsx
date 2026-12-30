import { lazy, Suspense, useId, useMemo, useRef, useState } from "react";
import { oggiIso } from "@/lib/planimetrie/dataPrezzi";
import { Focus, MapPin, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { numeroEditor, arrotondaDecimale } from "@/lib/computo/editorNativo";
import { confrontoSuperficiProgetto } from "@/lib/computo/computoDallaPianta";
import { unitaCompatibili } from "@/lib/prezzario/confronto";
import { differenzeLavorazioni, studioVariante, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { messaggioListino, salvaPrezzoNelListino } from "@/lib/planimetrie/salvaNelListino";
import { useFontiPrezzi } from "@/lib/planimetrie/fontiPrezzi";
import { conPrezziProposti, tipiDaCercare } from "@/lib/planimetrie/prezziProposti";
import type { PrezzoVocePlanimetria } from "../../../../shared/planimetrie/modello.ts";
import { aPlanimetria, ID_PROPOSTA, type Pianta, type Punto } from "./adattatore";
import type { Vista } from "./comandi";
import type { ContestoChatDisegno, PassoChatDisegno } from "./comandiChat";
import { cercaQuoteLibere, modificaIntervento, selezionatiInterventi, type InterventoChat, type RevisioneInterventi } from "./interventiChat";
import { leggiMisura } from "./misure";
import type { Selezione } from "./TelaPlanimetria";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const AddVocePicker = lazy(() => import("@/components/ristrutturazione/ComputoEditor/AddVocePicker"));
const numero = new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 2 });
const euro = new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" });
const deltaEuro = new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", signDisplay: "exceptZero" });

type Modifica = (revisione: RevisioneInterventi) => void;

export function InterventiChatDisegno({ proposta, revisione, vista, contesto, consentiListino, onModifica, onPosizione, onEvidenzia }: {
  proposta: PassoChatDisegno;
  revisione: RevisioneInterventi;
  vista: Vista;
  contesto: ContestoChatDisegno;
  consentiListino: boolean;
  onModifica: Modifica;
  onPosizione: (punto: Punto) => void;
  onEvidenzia: (selezione: Selezione) => void;
}) {
  const t = useT();
  const insieme = selezionatiInterventi(revisione);
  const cambiaQuota = (i: InterventoChat, cm: number) => {
    const s = i.ultimoSpostamento;
    if (!s) return;
    onModifica(modificaIntervento(revisione, vista, contesto, i.richiesta.id, {
      frase: `Sposta il tramezzo di ${cm} cm verso ${s.ambiente}`, riferimento: { tipo: "muro", id: s.prima.id },
    }));
  };
  const elenco = <section aria-label={t("Interventi")} className="space-y-1 text-xs">
    <p className="text-muted-foreground">{t("{n} di {n2} interventi selezionati", { n: insieme.length, n2: revisione.interventi.length })}</p>
    <ul className="divide-y" aria-label={t("Proposte di modifica")}>
      {revisione.interventi.map(i => {
        const { richiesta, passo, errore } = i;
        const e = passo?.evidenza;
        const problemi = passo?.confrontoTramezzo?.interferenze ?? [];
        return <li key={richiesta.id} className="space-y-1.5 py-2">
          <div className="flex items-start gap-2">
            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={richiesta.selezionata} aria-label={t("Includi {frase}", { frase: String(richiesta.frase ?? "") })}
                onChange={event => onModifica(modificaIntervento(revisione, vista, contesto, richiesta.id, { selezionata: event.target.checked }))} />
              <span className="min-w-0 break-words font-medium">{richiesta.frase}</span>
            </label>
            {e && richiesta.selezionata && !problemi.length && <Button variant="ghost" size="icon" type="button" className="size-7 shrink-0" aria-label={t("Inquadra {frase}", { frase: String(richiesta.frase ?? "") })}
              title={t("Inquadra sulla pianta")} onClick={() => onEvidenzia(e)}><Focus className="size-3.5" /></Button>}
          </div>
          {errore && <p className="flex items-start gap-1.5 rounded bg-orange-50 p-2 text-orange-950" role="status">
            <TriangleAlert className="size-3.5 shrink-0" />{errore}
          </p>}
          {errore && !i.ultimoSpostamento && <CorreggiRichiesta key={richiesta.frase} frase={richiesta.frase}
            onProva={frase => onModifica(modificaIntervento(revisione, vista, contesto, richiesta.id, { frase, selezionata: true }))} />}
          {richiesta.selezionata && problemi.length > 0 && <div className="space-y-1 rounded-md border border-orange-200 bg-orange-50 p-2 text-orange-950">
            {problemi.map((problema, n) => <button type="button" key={`${problema.punto.x}:${problema.punto.y}:${n}`} className="flex w-full items-start gap-1.5 text-left underline decoration-orange-600/65 underline-offset-2"
              onClick={() => onPosizione(problema.punto)}><MapPin className="size-3.5 shrink-0" /><span>{problema.testo}<span className="sr-only"> {t("Inquadra l’interferenza")}</span></span></button>)}
          </div>}
          {richiesta.selezionata && i.ultimoSpostamento && <CorreggiSpostamento key={`${richiesta.id}:${richiesta.frase}`} intervento={i} onProva={cm => cambiaQuota(i, cm)} />}
        </li>;
      })}
    </ul>
  </section>;
  if (vista !== "progetto") return <div className="min-h-0 overflow-y-auto overscroll-contain rounded-lg border bg-background p-2.5">{elenco}</div>;
  return <Tabs defaultValue="interventi" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background">
    <TabsList aria-label={t("Riepilogo della proposta")} className="grid h-auto shrink-0 grid-cols-2 rounded-none border-b bg-muted/55 max-md:min-h-0">
      <TabsTrigger value="interventi" className="px-2 py-1 text-xs">{t("Interventi")}</TabsTrigger>
      <TabsTrigger value="computo" className="px-2 py-1 text-xs">{t("Computo")}</TabsTrigger>
    </TabsList>
    <TabsContent value="interventi" className="mt-0 min-h-0 overflow-y-auto overscroll-contain p-2.5 motion-reduce:animate-none">{elenco}</TabsContent>
    <TabsContent value="computo" className="mt-0 min-h-0 overflow-y-auto overscroll-contain p-2.5 text-xs motion-reduce:animate-none">
      <CostiInterventi proposta={proposta} revisione={revisione} contesto={contesto}
        consentiListino={consentiListino} onModifica={onModifica} onEvidenzia={onEvidenzia} />
    </TabsContent>
  </Tabs>;
}

function CorreggiRichiesta({ frase, onProva }: { frase: string; onProva: (frase: string) => void }) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  const [testo, setTesto] = useState(frase);
  return <div className="space-y-1.5">
    <Button type="button" size="sm" variant="ghost" aria-expanded={aperta} className="h-7 px-1.5 text-xs" onClick={() => setAperta(v => !v)}>
      {aperta ? t("Chiudi correzione") : t("Modifica richiesta")}
    </Button>
    {aperta && <form className="space-y-1.5" onSubmit={e => { e.preventDefault(); if (testo.trim()) onProva(testo.trim()); }}>
      <Input autoFocus aria-label={t("Richiesta corretta")} value={testo} maxLength={2200} onChange={e => setTesto(e.target.value)} />
      <Button type="submit" size="sm" variant="outline" className="h-7" disabled={!testo.trim()}>{t("Prova la richiesta")}</Button>
    </form>}
  </div>;
}

function CorreggiSpostamento({ intervento, onProva }: { intervento: InterventoChat; onProva: (cm: number) => void }) {
  const t = useT();
  const idQuota = useId();
  const s = intervento.ultimoSpostamento!;
  const [quota, setQuota] = useState(intervento.richiesta.frase.match(/di ([\d.,]+) cm verso /)?.[1]?.replace(".", ",") ?? String(s.distanzaCm).replace(".", ","));
  const [risultato, setRisultato] = useState<ReturnType<typeof cercaQuoteLibere> | null>(null);
  const cm = leggiMisura(`${quota.trim()} cm`);
  const valida = cm !== null && cm > 0 && cm <= 20_000;
  return <div className="space-y-1.5 rounded-md bg-muted/45 p-2">
    <label htmlFor={idQuota} className="block font-medium">{t("Spostamento verso {ambiente}", { ambiente: String(s.ambiente ?? "") })}</label>
    <div className="mt-1 flex items-center gap-1.5">
      <Input id={idQuota} aria-label={t("Spostamento in centimetri")} inputMode="decimal" value={quota} onChange={e => { setQuota(e.target.value); setRisultato(null); }} className="h-7 w-20 bg-background" />
      <span className="text-muted-foreground">cm</span>
      <Button size="sm" type="button" className="ml-auto h-7" variant="outline" disabled={!valida} onClick={() => onProva(cm!)}>{t("Prova la quota")}</Button>
    </div>
    {(intervento.errore || s.interferenze.length > 0) && <Button type="button" size="sm" variant="ghost" className="h-7 px-1.5 text-xs" disabled={!valida}
      onClick={() => setRisultato(cercaQuoteLibere(intervento, cm!))}>{t("Cerca quote libere")}</Button>}
    {risultato && <div role="status" className="space-y-1 text-muted-foreground">
      {risultato.quote.length ? <div className="flex flex-wrap gap-1">
        {risultato.quote.map(q => <Button key={q} type="button" size="sm" variant="outline" className="h-7" onClick={() => onProva(q)}>{t("Prova {q} cm", { q: String(numero.format(q) ?? "") })}</Button>)}
      </div> : <p>{t("Nessuna quota libera fra {da} e {a} cm, provando ogni 5 cm. Verifica il varco e gli appoggi sulla tavola.", { da: String(numero.format(risultato.da) ?? ""), a: String(numero.format(risultato.a) ?? "") })}</p>}
    </div>}
  </div>;
}

function CostiInterventi({ proposta, revisione, contesto, consentiListino, onModifica, onEvidenzia }: {
  proposta: PassoChatDisegno; revisione: RevisioneInterventi; contesto: ContestoChatDisegno; consentiListino: boolean;
  onModifica: Modifica; onEvidenzia: (s: Selezione) => void;
}) {
  const t = useT();
  const [rigaAttiva, setRigaAttiva] = useState<string | null>(null);
  const [manuale, setManuale] = useState("");
  const [nelListino, setNelListino] = useState(true);
  const qc = useQueryClient();
  const [daListino, setDaListino] = useState(false);
  const [errore, setErrore] = useState("");
  const titolo = useRef<HTMLHeadingElement>(null);
  const { documento, livelloId, propostaId = ID_PROPOSTA } = contesto;
  const muroInConfronto = proposta.confrontoTramezzo?.prima.id;
  const { effectiveCompany } = useAuth();
  const grezze = useMemo(() => {
    const piano = livelloId ?? documento.livelli[0].id;
    const disegno = (p: Pianta) => aPlanimetria(p, documento, piano, propostaId);
    const prima = disegno(revisione.base);
    const dopo = disegno(revisione.prezzi ? { ...proposta.pianta, prezziProgetto: { ...proposta.pianta.prezziProgetto, ...revisione.prezzi } } : proposta.pianta);
    const voci = (doc: typeof documento) => studioVariante(doc, propostaId).righe.filter(r => r.livelloId === piano);
    return { prima: voci(prima), dopo: voci(dopo), superfici: confrontoSuperficiProgetto(prima, dopo, piano, propostaId) };
  }, [documento, livelloId, propostaId, revisione.base, revisione.prezzi, proposta.pianta]);
  // Le voci senza prezzo nascono quotate (listino, prezzario di zona, indicativo): «Cambia prezzo» le corregge.
  const tipi = useMemo(() => tipiDaCercare([...grezze.prima, ...grezze.dopo]), [grezze]);
  const { fonti: fontiPrezzi } = useFontiPrezzi(effectiveCompany?.id, tipi, consentiListino);
  const righe = useMemo(() => {
    const prima = consentiListino ? conPrezziProposti(grezze.prima, fontiPrezzi) : grezze.prima;
    const dopo = consentiListino ? conPrezziProposti(grezze.dopo, fontiPrezzi) : grezze.dopo;
    const differenze = differenzeLavorazioni(prima, dopo);
    if (muroInConfronto && !differenze.some(d => (d.dopo ?? d.prima)?.id === muroInConfronto)) {
      const a = prima.find(r => r.id === muroInConfronto), b = dopo.find(r => r.id === muroInConfronto);
      if (a && b) differenze.unshift({ prima: a, dopo: b, delta: 0 });
    }
    return differenze;
  }, [grezze, muroInConfronto, consentiListino, fontiPrezzi]);
  if (!righe.length && !grezze.superfici.length) return <p className="py-1 text-muted-foreground">{t("Gli interventi selezionati non cambiano le quantità del computo.")}</p>;
  const attiva = righe.find(r => r.dopo?.id === rigaAttiva)?.dopo;
  const assegna = (r: RigaStudio, prezzo: PrezzoVocePlanimetria) => {
    // Il giorno del prezzo resta nella variante: lo studio dirà «prezzi al …» e quando riguardarli.
    onModifica({ ...revisione, prezzi: { ...revisione.prezzi, [r.id]: { ...prezzo, data: prezzo.data ?? oggiIso() } } });
    setRigaAttiva(null);
    setDaListino(false);
    setErrore("");
    requestAnimationFrame(() => titolo.current?.focus());
  };
  const valori = righe.map(({ prima, dopo }) => {
    const prezzo = dopo?.prezzo ?? prima?.prezzo;
    const centesimi=(v?:RigaStudio)=>{
      if(!v)return 0;
      if(!v.prezzo || v.prezzo.unita!==v.unita || v.quantita===null || v.quantificazioneSospesa || v.riscontroScaduto || v.aParte)return null;
      return Math.round(arrotondaDecimale(arrotondaDecimale(v.quantita)*arrotondaDecimale(v.prezzo.importo))*100);
    };
    const a=centesimi(prima), b=centesimi(dopo);
    const differenza = a!==null && b!==null && (!prima||!dopo||prima.unita===dopo.unita) ? (b-a)/100 : null;
    return { prima, dopo, prezzo, differenza };
  });
  const incomplete = valori.filter(v => v.differenza === null).length;
  const somme = valori.flatMap(v => v.differenza !== null ? [v.differenza] : []);
  const quantita = (r?: RigaStudio) => !r ? "—" : r.quantita === null ? t("Da misurare") : numero.format(r.quantita);
  return <div className="space-y-2">
    <h4 ref={titolo} tabIndex={-1} className="text-sm font-semibold focus-visible:outline-primary">{t("Effetto sul computo")}</h4>
    {consentiListino && <p className="text-xs">Confronto ai prezzi delle rispettive versioni · {valori.filter(v=>v.dopo?.stimata).length} quantità stimate · {valori.filter(v=>v.dopo?.prezzo?.fonte?.endsWith("da confermare")).length} prezzi da confermare</p>}
    {!!grezze.superfici.length && <table className="w-full tabular-nums" aria-label={t("Superfici dei locali")}>
      <thead><tr className="text-left text-muted-foreground"><th className="font-medium">{t("Pavimento (m²)")}</th><th className="px-1 font-medium">{t("Prima")}</th><th className="font-medium">{t("Dopo")}</th></tr></thead>
      <tbody className="divide-y">{grezze.superfici.map(r => <tr key={r.id}>
        <th scope="row" className="py-1 text-left font-normal">{r.nome}</th>
        <td className="px-1">{r.prima === null ? "—" : numero.format(r.prima)}</td><td>{r.dopo === null ? "—" : numero.format(r.dopo)}</td>
      </tr>)}</tbody>
    </table>}
    <div className="flex flex-wrap gap-x-2 gap-y-1 text-muted-foreground">
      {!!somme.length && <strong className="font-medium text-foreground">{t(incomplete ? "{importo} parziali" : "{importo} di differenza", { importo: deltaEuro.format(somme.reduce((a, b) => a + b, 0)) })}</strong>}
      {!!incomplete && <span>{t(incomplete === 1 ? "{n} voce da completare" : "{n} voci da completare", { n: incomplete })}</span>}
      {!!proposta.confrontoTramezzo?.interferenze.length && <span>{t("Quantità simulate")}</span>}
    </div>
    {!!righe.length && <table className="w-full" aria-label={t("Quantità del computo prima e dopo")}>
      <thead><tr className="text-left text-muted-foreground"><th className="font-medium">{t("Lavorazione")}</th><th className="px-1 font-medium">{t("Prima")}</th><th className="font-medium">{t("Dopo")}</th></tr></thead>
      <tbody className="divide-y">
        {valori.map(({ prima, dopo, prezzo, differenza }) => {
          const r = (dopo ?? prima)!;
          const ref = dopo?.riferimento;
          return <tr key={r.id} className="align-top">
            <th scope="row" className="space-y-0.5 py-1.5 pr-1 text-left font-normal">
              <div>{ref ? <button type="button" className="text-left text-primary hover:underline" onClick={() => onEvidenzia({ tipo: ref.tipo, id: ref.id })}>{r.descrizione}</button> : r.descrizione} · {r.unita}</div>
              {prezzo && <div className="text-muted-foreground">{euro.format(prezzo.importo)}/{r.unita}{differenza !== null ? ` · ${deltaEuro.format(differenza)}` : ""}<br />{prezzo.fonte}{prezzo.tariffa ? ` · ${prezzo.tariffa}` : ""}</div>}
              {dopo && <button type="button" className="text-[11px] text-primary underline-offset-2 hover:underline" aria-label={t("Prezzo per {descrizione}", { descrizione: String(r.descrizione ?? "") })}
                onClick={() => { setRigaAttiva(dopo.id); setManuale(dopo.prezzo ? String(dopo.prezzo.importo).replace(".", ",") : ""); setErrore(""); }}>
                {prezzo ? t("Cambia prezzo") : t("Da quotare")}
              </button>}
            </th>
            <td className="py-1.5 pr-1 tabular-nums">{quantita(prima)}</td><td className="py-1.5 font-medium tabular-nums">{quantita(dopo)}</td>
          </tr>;
        })}
      </tbody>
    </table>}
    {attiva && <div className="space-y-1.5 rounded-md bg-muted/50 p-2">
      <p className="font-medium">{attiva.descrizione}</p>
      {consentiListino && <label className="flex cursor-pointer items-start gap-2"><input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={nelListino}
        onChange={e => setNelListino(e.target.checked)} />{t("Salvalo anche nel listino dell’azienda, così vale per le altre piante e per i preventivi")}</label>}
      <label className="block">{t("Prezzo unitario in €/{unita}", { unita: attiva.unita })}<Input aria-label={t("Prezzo unitario")} type="text" inputMode="decimal" value={manuale} autoFocus
        onChange={e => { setManuale(e.target.value); setErrore(""); }} className="mt-1 h-7 bg-background" /></label>
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" className="h-7" variant="outline" onClick={() => {
          const importo = numeroEditor(manuale);
          if (importo === null || importo < 0) return setErrore(t("Inserisci un prezzo unitario valido."));
          // Il prezzo corretto a mano vale per tutta l'azienda: va nel listino, non solo in questa variante.
          if (nelListino && effectiveCompany?.id) {
            salvaPrezzoNelListino(effectiveCompany.id, { descrizione: attiva.descrizione, unita: attiva.unita, importo, riga: attiva })
              .then(esito => { void qc.invalidateQueries({ queryKey: ["planimetrie", "fonti-prezzi"] }); toast.success(messaggioListino(esito, attiva.descrizione)); },
                (e: unknown) => toast.error(e instanceof Error ? e.message : t("Prezzo non salvato nel listino.")));
          }
          assegna(attiva, { importo, unita: attiva.unita, fonte: nelListino ? "Listino aziendale" : "Prezzo inserito", tariffa: "" });
        }}>{t("Usa prezzo")}</Button>
        {consentiListino && <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => { setErrore(""); setDaListino(true); }}>{t("Scegli dal listino")}</Button>}
        <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => { setRigaAttiva(null); setErrore(""); }}>{t("Chiudi")}</Button>
      </div>
      {errore && <p role="alert" className="text-destructive">{errore}</p>}
      {daListino && <Suspense fallback={<p role="status">{t("Apro il listino…")}</p>}><AddVocePicker open unitaPrezzo={attiva.unita} onOpenChange={open => { if (!open) setDaListino(false); }}
        onPick={voci => {
          const v = voci[0];
          const unita = v && (v.sourceUnit?.trim() || v.unita_originale);
          if (voci.length !== 1 || !unitaCompatibili(unita,attiva.unita) || !Number.isFinite(v.prezzo_unitario) || v.prezzo_unitario <= 0) {
            setErrore(t("Scegli una voce con prezzo unitario in {unita}.", { unita: attiva.unita }));
            setDaListino(false);
            return false;
          }
          assegna(attiva, { importo: v.prezzo_unitario, unita: attiva.unita, fonte: (v.fonte?.trim() || "Listino").slice(0, 300), tariffa: (v.codice_tariffa || "").slice(0, 120) });
        }} /></Suspense>}
    </div>}
  </div>;
}
