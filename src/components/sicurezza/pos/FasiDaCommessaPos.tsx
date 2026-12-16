import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Layers, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { creaLavorazioniDaFontiPos, indicizzaLavorazioniPos, valutaPropostaLavorazionePos, testoFonteLavorazionePos, type FonteLavorazionePos } from "@/lib/sicurezza/proposteLavorazioniPos";
import { useFasiFascicolo } from "@/hooks/useFascicoloCantiere";
import { supabase } from "@/integrations/supabase/client";
import { leggiComputoPerPos } from "../../../../supabase/functions/_shared/posComputo";
import { chiaveFasePos, chiaveVoceComputoPos } from "../../../../supabase/functions/_shared/posFontiScheda";
import { type Lavorazione } from "../../../../supabase/functions/_shared/posModello";
import {
  SCHEDE_STANDARD_POS, testoRicercaSchedePos,
} from "../../../../supabase/functions/_shared/posSchedeStandard";
import { AccorpaVociComputoPos } from "./AccorpaVociComputoPos";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  companyId: string;
  orderId: string;
  lavorazioni: Lavorazione[];
  puoLeggereComputo?: boolean;
  ditte?: string[];
  onAggiungi: (lavorazioni: Lavorazione[]) => void;
}

type Voce = FonteLavorazionePos;

const bloccoVoci = 50;
const statoComputo: Record<string, string> = { contrattuale: "Contrattuale", verificato: "Verificato", bozza: "Bozza" };

export function FasiDaCommessaPos(props: Props) {
  const companyId = useEffectiveCompanyId();
  const permessi = usePermissions();
  const puoModificare = companyId === props.companyId && !!props.orderId
    && (permessi.isAdmin || permessi.canViewSicurezzaCantiere) && !permessi.solaLettura;
  const puoLeggereComputo = props.puoLeggereComputo === true && (permessi.isAdmin || permessi.canViewOrders);
  if (!puoModificare) return null;
  // Remount the dialog on company, order or document-access changes; no pending source survives.
  return <FasiAutorizzate key={`${companyId}:${props.orderId}:${puoLeggereComputo}`} {...props} puoLeggereComputo={puoLeggereComputo} />;
}

function FasiAutorizzate(props: Props) {
  const [aperto, setAperto] = useState(false);
  const t = useT();
  const etichetta = props.puoLeggereComputo ? t("Fasi e computo") : t("Dalle fasi");
  return (
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="gap-1.5">
          <Layers className="size-4" aria-hidden="true" /> {etichetta}
        </Button>
      </DialogTrigger>
      {aperto && <SceltaLavorazioni {...props} chiudi={() => setAperto(false)} />}
    </Dialog>
  );
}

function SceltaLavorazioni({ companyId, orderId, lavorazioni, puoLeggereComputo, ditte, onAggiungi, chiudi }: Props & { chiudi: () => void }) {
  const tr = useT();
  const lingua = intlCampo();
  const formattaQuantita = useMemo(() => new Intl.NumberFormat(lingua, { maximumFractionDigits: 4 }), [lingua]);
  const fasi = useFasiFascicolo(companyId, orderId);
  const [fonte, setFonte] = useState<"fasi" | "computo">("fasi");
  const computo = useQuery({
    queryKey: ["pos-computo", companyId, orderId],
    enabled: puoLeggereComputo === true && fonte === "computo",
    queryFn: async () => {
      const lettura = await leggiComputoPerPos(supabase, companyId, orderId, true);
      if (lettura.errore) throw new Error(lettura.avviso);
      return lettura;
    },
    staleTime: 60_000,
    retry: false,
  });
  const inserendo = useRef(false);
  const [accorpa, setAccorpa] = useState(false);
  const [erroreInserimento, setErroreInserimento] = useState("");
  const [ricerca, setRicerca] = useState("");
  const [limite, setLimite] = useState(bloccoVoci);
  const [selezionate, setSelezionate] = useState<Set<string>>(() => new Set());
  const [schede, setSchede] = useState<Record<string, string>>({});
  const [assegnazioni, setAssegnazioni] = useState<Record<string, string>>({});
  const imprese = [...new Set(ditte?.map(nome => nome.trim()).filter(Boolean))];
  const indice = useMemo(() => indicizzaLavorazioniPos(lavorazioni), [lavorazioni]);
  const giaCollegate = indice.fonti;
  const righeFasi = useMemo<Voce[]>(() => (fasi.isError ? [] : fasi.data ?? []).filter(fase => fase.company_id === companyId && fase.order_id === orderId).map(fase => ({
    chiave: chiaveFasePos(fase.id), titolo: fase.name, faseId: fase.id,
  })), [fasi.data, fasi.isError, companyId, orderId]);
  const documento = puoLeggereComputo && !computo.isError ? computo.data?.fonte : undefined;
  const righeComputo = useMemo<Voce[]>(() => documento?.voci.map(voce => ({
    titolo: voce.titolo, chiave: chiaveVoceComputoPos(documento.id, voce.id),
    dettaglio: [voce.codice, voce.capitolo, voce.quantita == null ? null : [formattaQuantita.format(voce.quantita), voce.unita].filter(Boolean).join(" ")].filter(Boolean).join(" · "),
    computo: { id: documento.id, titolo: documento.titolo, voci: [voce] },
  })) ?? [], [documento, formattaQuantita]);
  const daComputo = fonte === "computo";
  const query = daComputo ? computo : fasi;
  const righe = daComputo ? righeComputo : righeFasi;
  const visibili = useMemo(() => {
    const termini = testoRicercaSchedePos(ricerca).split(" ").filter(Boolean);
    if (!termini.length) return righe;
    return righe.filter(voce => {
      const testo = testoRicercaSchedePos([testoFonteLavorazionePos(voce) ?? voce.titolo, voce.dettaglio].filter(Boolean).join(" "));
      return termini.every(t => testo.includes(t));
    });
  }, [righe, ricerca]);
  const daInserire = useMemo(() => [...righeFasi, ...righeComputo].filter(voce => selezionate.has(voce.chiave) && !giaCollegate.has(voce.chiave)), [righeFasi, righeComputo, selezionate, giaCollegate]);
  const analisi = useMemo(() => {
    // Only rendered rows and explicitly selected sources need candidate cards.
    const necessarie = new Map([...visibili.slice(0, limite), ...daInserire].map(voce => [voce.chiave, voce]));
    return new Map([...necessarie].map(([chiave, voce]) => [chiave, valutaPropostaLavorazionePos(voce, indice)]));
  }, [visibili, limite, daInserire, indice]);
  const schedaScelta = (voce: Voce, proposte = analisi.get(voce.chiave)?.schede ?? []) =>
    schede[voce.chiave] ?? (proposte.length === 1 ? proposte[0].id : "");
  const richiedeAssegnazione = puoLeggereComputo || imprese.length > 0
    || daInserire.some(voce => assegnazioni[voce.chiave]?.startsWith("ditta:"));
  const assegnazioneValida = (chiave: string) => {
    const assegnazione = assegnazioni[chiave];
    return assegnazione === "diretto" || assegnazione?.startsWith("ditta:") && imprese.includes(assegnazione.slice(6));
  };
  const daAssegnare = richiedeAssegnazione ? daInserire.filter(voce => !assegnazioneValida(voce.chiave)) : [];
  const fontiDisponibili = useMemo(() => new Set([...righeFasi, ...righeComputo].map(v => v.chiave)), [righeFasi, righeComputo]);
  const nonDisponibili = [...selezionate].filter(k => !fontiDisponibili.has(k) && !giaCollegate.has(k));
  const incomplete = daInserire.some(voce => testoFonteLavorazionePos(voce) === null);
  const erroreSelezione = incomplete || nonDisponibili.length > 0 || fasi.isError && [...selezionate].some(k => k.startsWith("fase:"))
    || computo.isError && [...selezionate].some(k => k.startsWith("computo:"));

  const selezioni = daInserire.map(voce => ({ voce, standardId: schedaScelta(voce), assegnazione: assegnazioni[voce.chiave] }));
  // Changes to live sources, assignments or existing cards remount the confirmation form.
  const snapshotAccorpamento = accorpa ? JSON.stringify([selezioni, lavorazioni, imprese, erroreSelezione]) : "";

  function cambiaFonte(prossima: typeof fonte) {
    setFonte(prossima);
    setRicerca("");
    setLimite(bloccoVoci);
  }

  function inserisci() {
    if (inserendo.current || !daInserire.length || daAssegnare.length || erroreSelezione) return;
    inserendo.current = true;
    try {
      const nuove = creaLavorazioniDaFontiPos(daInserire.map(voce => ({
        voce, standardId: schedaScelta(voce), assegnazione: assegnazioni[voce.chiave],
      })), lavorazioni, imprese, richiedeAssegnazione);
      if (nuove.length) onAggiungi(nuove);
      chiudi();
    } catch (errore) {
      inserendo.current = false;
      setErroreInserimento(errore instanceof Error ? errore.message : "Impossibile preparare le lavorazioni.");
    }
  }

  return (
    <DialogContent className="flex max-h-[90dvh] min-h-0 max-w-3xl flex-col gap-0 p-0">
      {accorpa ? <>
        <DialogHeader className="shrink-0 px-5 pt-5 pr-10">
          <DialogTitle>{tr("Una scheda da più voci")}</DialogTitle>
          <DialogDescription>{tr("Controlla tutte le fonti e dichiara il contesto comune prima di confermare.")}</DialogDescription>
        </DialogHeader>
        {erroreSelezione ? <div className="space-y-3 p-5"><p role="alert">{tr("Una fonte selezionata non è disponibile. Ricaricala prima di inserire le lavorazioni.")}</p><Button variant="outline" onClick={() => setAccorpa(false)}>{tr("Indietro")}</Button></div>
          : <AccorpaVociComputoPos key={snapshotAccorpamento} selezioni={selezioni} lavorazioni={lavorazioni} ditte={imprese}
            onAnnulla={() => setAccorpa(false)} onConferma={l => {
              if (inserendo.current || erroreSelezione) return;
              inserendo.current = true; onAggiungi([l]); chiudi();
            }} />}
      </> : <>
      <DialogHeader className="shrink-0 space-y-1 px-5 pb-3 pt-5 pr-10">
        <DialogTitle>{puoLeggereComputo ? tr("Prepara lavorazioni") : tr("Prepara lavorazioni dalle fasi")}</DialogTitle>
        <DialogDescription>{tr("Seleziona le lavorazioni che rientrano in questo POS. Puoi scegliere il testo di partenza per ognuna.")}</DialogDescription>
      </DialogHeader>
      <p className="mx-5 mb-3 text-xs text-muted-foreground">{tr("Proposte senza AI: i testi standard sono un punto di partenza. Ogni scheda inserita resta da verificare.")}</p>
      {puoLeggereComputo && <div className="flex shrink-0 flex-wrap items-center gap-2 px-5 pb-3">
        <Button type="button" size="sm" variant={daComputo ? "outline" : "secondary"} aria-pressed={!daComputo} onClick={() => cambiaFonte("fasi")}>{tr("Fasi della commessa")}</Button>
        <Button type="button" size="sm" variant={daComputo ? "secondary" : "outline"} aria-pressed={daComputo} onClick={() => cambiaFonte("computo")}>{tr("Computo")}</Button>
      </div>}
      {daComputo && documento && <p className="mx-5 mb-2 shrink-0 break-words text-xs text-muted-foreground">
        {documento.titolo} · {statoComputo[documento.stato] ? tr(statoComputo[documento.stato]) : documento.stato} · {tr(righe.length === 1 ? "{n} voce" : "{n} voci", { n: righe.length })}
      </p>}
      {righe.length > 0 && <div className="relative mx-5 mb-3 shrink-0">
        <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
        <Input type="search" className="pl-9" aria-label={daComputo ? tr("Cerca nelle voci del computo") : tr("Cerca nelle fasi della commessa")}
          placeholder={daComputo ? tr("Cerca una voce, un codice o un capitolo") : tr("Cerca una fase")}
          value={ricerca} onChange={event => { setRicerca(event.target.value); setLimite(bloccoVoci); }} />
      </div>}
      <div className="min-h-0 overflow-y-auto border-y px-5 py-3">
        {query.isLoading && <p role="status" className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" /> {daComputo ? tr("Caricamento computo…") : tr("Caricamento fasi…")}
        </p>}
        {query.isError && <div role="alert" className="flex flex-wrap items-center gap-2 py-2 text-sm">
          {daComputo ? tr("Impossibile caricare il computo.") : tr("Impossibile caricare le fasi.")}
          <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>{tr("Riprova")}</Button>
        </div>}
        {!query.isLoading && !query.isError && righe.length === 0 && <p className="py-2 text-sm text-muted-foreground">
          {daComputo ? computo.data?.avviso : tr("La commessa non ha fasi. Puoi partire dalle schede standard o creare una scheda vuota.")}
        </p>}
        {righe.length > 0 && <ul className="divide-y">
          {!visibili.length && <li className="py-2 text-sm text-muted-foreground">{tr("Nessuna corrispondenza.")}</li>}
          {visibili.slice(0, limite).map(voce => {
            const selezionata = selezionate.has(voce.chiave);
            const collegata = giaCollegate.has(voce.chiave);
            const esito = analisi.get(voce.chiave)!;
            const proposte = esito.schede;
            const scelta = SCHEDE_STANDARD_POS.find(s => s.id === schedaScelta(voce, proposte));
            const opzioniSuggerite = new Set(proposte.map(s => s.id));
            return <li key={voce.chiave} className="grid items-start gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-w-0">
              <label className="flex min-w-0 items-start gap-2 text-sm">
                <Checkbox aria-label={voce.titolo} className="mt-0.5 shrink-0" checked={collegata || selezionata}
                  disabled={collegata || query.isError || testoFonteLavorazionePos(voce) === null} onCheckedChange={checked => setSelezionate(prev => {
                    const prossime = new Set(prev);
                    if (checked === true) prossime.add(voce.chiave);
                    else prossime.delete(voce.chiave);
                    return prossime;
                  })} />
                <span className="min-w-0 break-words">
                  {voce.titolo}
                  {voce.dettaglio && <span className="block text-xs text-muted-foreground">{voce.dettaglio}</span>}
                  {!collegata && esito.simili.length > 0 && <span className="mt-1 block text-xs text-amber-800">{tr("Nel POS esiste già una scheda con questo titolo. Verifica che serva una lavorazione distinta.")}</span>}
                  {testoFonteLavorazionePos(voce) === null && <span className="block text-xs text-amber-800">{tr("Descrizione incompleta o oltre il limite: rileggi la voce prima di inserirla nel POS.")}</span>}
                  {collegata && <span className="block text-xs text-muted-foreground">{tr("Già nel POS")}</span>}
                </span>
              </label>
                  <details className="mt-1 pl-6 text-xs text-muted-foreground">
                    <summary className="cursor-pointer">{tr("Mostra fonte")}</summary>
                    <span className="block break-all pt-1">{voce.faseId ? tr("Fase della commessa") : voce.computo?.titolo} · {voce.faseId ? voce.titolo : [voce.computo?.voci[0]?.codice, voce.computo?.voci[0]?.capitolo].filter(Boolean).join(" · ") || voce.titolo}</span>
                    {voce.computo && testoFonteLavorazionePos(voce) !== null && <p className="whitespace-pre-wrap break-words pt-2">{testoFonteLavorazionePos(voce)}</p>}
                  </details>
              </div>
              {!collegata && !selezionata && <p className="min-w-0 pl-6 text-xs text-muted-foreground sm:pl-0">
                {proposte.length === 1 ? tr("Suggerita: {titolo}", { titolo: tr(String(proposte[0].titolo ?? "")) })
                  : proposte.length > 1 ? tr("Più schede compatibili: scegli quella pertinente ({n}).", { n: proposte.length }) : tr("Nessun modello individuato. Verifica che sia un’attività operativa del POS.")}
              </p>}
              {!collegata && selezionata && <div className="grid min-w-0 gap-2">
                <UniformSelect aria-label={tr("Testo di partenza per {titolo}", { titolo: String(voce.titolo ?? "") })}
                  className="h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm"
                  value={schedaScelta(voce, proposte)} disabled={query.isError}
                  onChange={event => setSchede(prev => ({ ...prev, [voce.chiave]: event.target.value }))}>
                  <option value="">{tr("Solo il titolo")}</option>
                  {proposte.length > 0 && <optgroup label={tr("Schede suggerite")}>
                    {proposte.map(s => <option key={s.id} value={s.id}>{tr(s.titolo)}</option>)}
                  </optgroup>}
                  <optgroup label={tr("Altre schede standard")}>
                    {SCHEDE_STANDARD_POS.filter(s => !opzioniSuggerite.has(s.id)).map(s =>
                      <option key={s.id} value={s.id}>{tr(s.titolo)}</option>)}
                  </optgroup>
                </UniformSelect>
                <details className="rounded-md bg-muted/40 p-2 text-xs">
                  <summary className="cursor-pointer font-medium">{tr("Anteprima e verifiche richieste")}</summary>
                  {scelta ? <div className="space-y-2 pt-2">
                    <p>{tr(scelta.descrizione)}</p>
                    <p>{tr(scelta.prima)}</p>
                    <p>{tr(scelta.durante)}</p>
                    <p>{tr(scelta.dopo)}</p>
                    <p className="font-medium">{tr("Da precisare per questo cantiere")}</p>
                    <ul className="list-disc space-y-1 pl-4">{scelta.quesiti.map(domanda => <li key={domanda}>{tr(domanda)}</li>)}</ul>
                  </div> : <p className="pt-2">{tr("Sarà inserito solo il titolo con la sua fonte. Descrizione, procedure e rischi restano da completare.")}</p>}
                </details>
                {richiedeAssegnazione && <UniformSelect aria-label={tr("Chi svolge {titolo}", { titolo: String(voce.titolo ?? "") })}
                  className="h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm"
                  value={assegnazioneValida(voce.chiave) ? assegnazioni[voce.chiave] : ""} disabled={query.isError}
                  onChange={event => setAssegnazioni(prev => ({ ...prev, [voce.chiave]: event.target.value }))}>
                  <option value="">{tr("Chi svolge la lavorazione?")}</option>
                  <option value="diretto">{tr("Impresa di questo POS")}</option>
                  {imprese.map(nome => <option key={nome} value={`ditta:${nome}`}>{tr("{nome} · Subappalto", { nome: String(nome ?? "") })}</option>)}
                </UniformSelect>}
              </div>}
            </li>;
          })}
        </ul>}
        {visibili.length > limite && <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setLimite(limite + bloccoVoci)}>{tr("Mostra altre voci ({n})", { n: visibili.length - limite })}</Button>}
      </div>
      {daAssegnare.length > 0 && <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 px-5 pt-2">
        <p role="status" className="text-xs text-muted-foreground">{tr("{n} da assegnare su {n2} selezionate", { n: daAssegnare.length, n2: daInserire.length })}</p>
        {daAssegnare.length > 1 && <Button type="button" size="sm" variant="ghost" className="max-w-full whitespace-normal"
          onClick={() => setAssegnazioni(prev => ({
            ...prev, ...Object.fromEntries(daAssegnare.map(voce => [voce.chiave, "diretto"])),
          }))}>{tr("Assegna le rimanenti all’impresa del POS")}</Button>}
      </div>}
      {erroreSelezione && <div role="alert" className="flex items-center justify-between gap-2 px-5 pt-2 text-sm text-destructive">
        <p>{tr("Una fonte selezionata non è disponibile. Ricaricala prima di inserire le lavorazioni.")}</p>
        {nonDisponibili.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setSelezionate(prev => new Set([...prev].filter(k => !nonDisponibili.includes(k))))}>{tr("Rimuovi scelte non disponibili")}</Button>}
      </div>}
      {erroreInserimento && <p role="alert" className="px-5 pt-2 text-sm text-destructive">{tr(erroreInserimento)}</p>}
      {daInserire.length > 0 && <p role="status" className="px-5 pt-2 text-xs text-muted-foreground">{tr(daInserire.length === 1 ? "1 selezionata fra fasi e computo, anche fuori dalla ricerca corrente." : "{n} selezionate fra fasi e computo, anche fuori dalla ricerca corrente.", { n: daInserire.length })}</p>}
      <DialogFooter className="shrink-0 items-center gap-2 px-5 py-4">
        <Button type="button" variant="outline" onClick={chiudi}>{tr("Annulla")}</Button>
        {daInserire.length > 1 && <Button type="button" variant="outline" disabled={daAssegnare.length > 0 || erroreSelezione} onClick={() => setAccorpa(true)}>{tr("Rivedi accorpamento")}</Button>}
        <Button type="button" disabled={!daInserire.length || daAssegnare.length > 0 || erroreSelezione} onClick={inserisci}>
          {daInserire.length === 1 ? tr("Inserisci 1 lavorazione") : tr("Inserisci {n} lavorazioni", { n: daInserire.length })}
        </Button>
      </DialogFooter>
      </>}
    </DialogContent>
  );
}
