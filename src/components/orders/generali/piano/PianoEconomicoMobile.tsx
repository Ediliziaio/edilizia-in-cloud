import { eImmobiliare } from "@/lib/orders/commesseGenerali";
import { riepilogoIvaVendite } from "@/lib/orders/generali/pianoIva";
import { Rendimenti, Scomposizione } from "./QuadroScenari";
import { IvaVendite } from "./IvaVendite";
import { ConsuntivoSviluppo } from "./ConsuntivoSviluppo";
import { CollegaVarianti } from "./CollegaVarianti";
import { CollegaVendite } from "./CollegaVendite";
import { SaldiPiano } from "./SaldiPiano";
import { AccessoCassa } from "./AccessoCassa";
import { useRef, useState } from "react";
import { ArrowDown, Search, Wallet } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { UniformSelect } from "@/components/ui/uniform-select";
import { messaggioPiano, useGeneralePianoNumeri, useModificaVoce } from "@/hooks/useGeneralePiano";
import { toast } from "sonner";
import { coloreVoce, filtraPerColore, proponiDefinitiva, type ColoreVoce, type StatoVoce } from "@/lib/orders/generali/coloriVoce";
import { BarraColori, ContaColori, EtichettaColore, NESSUNO_STATO } from "./ColoriVoce";
import { formatCurrency } from "@/lib/formatters";
import { categorieFiltro, totaliRigheFiltrate } from "@/lib/orders/generali/filtriGrafici";
import { daPagareDi, type RigaConfronto, type RigaReale, type TotaliColonne } from "@/lib/orders/generali/pianoConti";
import { cercaNellOperazione } from "@/lib/orders/generali/registroOperazione";
import { cn } from "@/lib/utils";
import type { PropsScheda } from "../tipiScheda";
import { ProvaCopertura } from "./ProvaCopertura";
import { CoperturaPiano } from "./CoperturaPiano";
import { dataBreve, euro, euroSegno, tonoScostamento } from "./formato";
import { gruppiPerCategoria, nomeCategoria } from "./gruppiVoci";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useConIvaRicordato, usePianoInVista } from "@/hooks/useIvaPiano";
import { ALIQUOTE_IVA, aliquotaProposta } from "@/lib/orders/generali/pianoIva";
import { AliquotaVoceRiga, InterruttoreIva, NESSUNA_ALIQUOTA, ScrittaConIva, TestoDiCuiIva } from "./IvaPiano";

const statiVersione = { bozza: "Bozza", approvata: "Approvata", superata: "Superata" };
const PER_PAGINA = 10;

export function PianoEconomicoMobile({ riepilogo, puoModificare }: PropsScheda) {
  const t = useT();
  const [colori, setColori] = useState<ColoreVoce[]>([]);
  const [parametri, setParametri] = useSearchParams();
  const sezioneCosti = useRef<HTMLElement>(null);
  // «Senza IVA / Con IVA», come sul computer: solo i numeri del piano, la cassa resta senza IVA.
  const [conIva, setConIva, pref] = useConIvaRicordato(riepilogo.generale.modello, riepilogo.generale.id);
  const n = useGeneralePianoNumeri(riepilogo, { versioneId: parametri.get("versione-piano"), preferenza: pref && pref.scelte.vista !== "classica" ? "approvata" : "bozza" });
  const ivaVista = usePianoInVista(n.piano, riepilogo.generale.id, conIva);
  if (!riepilogo.permessi.margini) return <p className="generale-panel p-4 text-sm">{t("Piano economico riservato a chi può vedere i margini.")}</p>;
  if (n.isError) return <div role="alert" className="generale-panel flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
    {t("Piano economico non disponibile.")}
    <Button size="sm" variant="outline" onClick={n.refetch}>{t("Riprova")}</Button>
  </div>;
  if (n.vuoto) return <AccessoCassa r={riepilogo} telefono><p className="generale-panel p-4 text-sm text-muted-foreground">{t("Nessuna versione del piano economico.")}</p></AccessoCassa>;
  if (n.isLoading || !n.piano || !n.inVista) return <Skeleton className="h-56 w-full rounded-xl" />;

  const { piano, inVista } = n;
  const { confronto } = ivaVista.piano ?? piano;
  const vendita = riepilogoIvaVendite(confronto, ivaVista.conIva ? pref?.scelte.simulazione : null);
  const vedeCosti = riepilogo.permessi.costi && n.reale?.permessi.costi !== false;
  const realeCompleto = n.reale?.permessi.costi !== false && n.reale?.permessi.importi !== false;
  const vedeImporti = riepilogo.permessi.importi && n.reale?.permessi.importi !== false;
  const pagatoNoto = piano.pagatoNoto !== false;
  const parziale = piano.budgetCompleto === false;
  const vista = parametri.get("vista-piano");
  const categorie = categorieFiltro(parametri.get("categorie-costo"));
  const righe = categorie.length ? confronto.costi.filter(r => categorie.includes(r.categoria)) : confronto.costi;
  const cerca = parametri.get("piano-cerca-costi")?.slice(0, 100) ?? "";
  const scriviParametro = (chiave: string, valore?: string) => {
    const p = new URLSearchParams(parametri);
    if (valore) p.set(chiave, valore);
    else p.delete(chiave);
    if (chiave === "categorie-costo") p.delete("base-costi");
    setParametri(p, { replace: true, preventScrollReset: true });
  };

  const indicatori = <section aria-label={t("Indicatori di cassa")} className="generale-panel p-3">
      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-primary" aria-hidden="true" /> {t("Cassa")}</h3>
      <dl className="divide-y">
        <Valore titolo={t("Costi registrati al netto degli incassi")} cifra={piano.capitale.investitoOggi} />
      </dl>
      {piano.calendarioCompleto === false
        ? <p>{piano.avvisiDate?.join(" ") || "Completa calendario, stime e varianti in Voci."}</p>
        : <>
          {riepilogo.generale.modello==="sviluppo" && vedeCosti && vedeImporti && !piano.chiusa && <ProvaCopertura key={piano.confronto.costi.map(x=>x.chiave).join("|")} id={riepilogo.generale.id} piano={piano}/>}
          <CoperturaPiano piano={piano} />
        </>}
    </section>;
  return <AccessoCassa r={riepilogo} telefono abilitato={realeCompleto} indicatori={indicatori}><div className="space-y-3">
    <header className="generale-panel space-y-2 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h2 className="text-base font-semibold">{t("Piano economico")}</h2>
        {ivaVista.conIva ? <ScrittaConIva /> : <span className="text-xs text-muted-foreground">{t("Importi al netto dell’IVA")}</span>}
      </div>
      {piano.chiusa && <ConsuntivoSviluppo r={riepilogo} />}
      {vedeImporti && puoModificare && inVista.stato === "bozza" && riepilogo.generale.modello === "sviluppo" &&
        <CollegaVendite key={inVista.id} generale={riepilogo.generale.id} versione={inVista.id} voci={n.voci} />}
      <div className="flex flex-wrap items-center gap-2">
        <InterruttoreIva conIva={conIva} onCambia={setConIva} />
        {ivaVista.caricamento && <span role="status" className="text-xs text-muted-foreground">{t("Lettura dell'IVA dei documenti…")}</span>}
        {ivaVista.errore && <span role="alert" className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {t("IVA non disponibile: importi senza IVA.")}
          <button type="button" className="min-h-9 font-medium text-primary" onClick={ivaVista.riprova}>{t("Riprova")}</button>
        </span>}
      </div>
      {n.versioni.length > 1 ? <UniformSelect aria-label={t("Versione del piano")} className="h-10 w-full min-w-0 text-sm"
        value={inVista.id} onChange={e => scriviParametro("versione-piano", e.target.value)}>
        {n.versioni.map(v => <option key={v.id} value={v.id}>{t("Versione {numero} · {stato}", { numero: v.numero, stato: t(statiVersione[v.stato]) })}</option>)}
      </UniformSelect> : <p className="text-xs text-muted-foreground">{t("Versione {numero} · {stato}", { numero: inVista.numero, stato: t(statiVersione[inVista.stato]) })}</p>}
      {parziale && <p role="status" className="rounded-md bg-orange-50 px-2.5 py-2 text-xs text-orange-900 dark:bg-orange-950 dark:text-orange-200">
        {t("Budget incompleto · le stime di costi e margine sono parziali.")}
      </p>}
      {piano.chiusa && <p className="text-xs text-muted-foreground">{t("Operazione chiusa · valori finali dal registrato.")}</p>}
    </header>

    {!piano.chiusa && vedeCosti && vedeImporti && n.varianti?.permessi.importi && n.varianti.permessi.costi &&
      <CollegaVarianti key={inVista.id} riscontro={n.riscontro} piano={piano} dati={n.varianti} voci={n.voci}
        generale={riepilogo.generale.id} versione={inVista.id} modifica={puoModificare && inVista.stato === "bozza"} />}
    {ivaVista.conIva && puoModificare && inVista.stato === "bozza" && !piano.chiusa && vedeImporti &&
      <IvaVendite key={inVista.id} versione={inVista.id} voci={n.voci}/>}
    <SaldiPiano dati={confronto} noto={pagatoNoto} lordo={!!ivaVista.conIva} attesa={conIva && !ivaVista.conIva} costi={vedeCosti} ricavi={vedeImporti} />
    {vedeCosti && vedeImporti && !parziale && eImmobiliare(riepilogo.generale.modello) && <Rendimenti piano={piano} base={pref?.scelte.base} capitale={riepilogo.generale.modello !== "sviluppo" && piano.calendarioCompleto !== false} />}
    <section aria-label={t("Costi e margine del piano")} className="grid gap-2.5 min-[680px]:grid-cols-2">
      {vedeCosti && <div className="generale-panel min-w-0 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("Costi")}</h3>
          <Button type="button" size="sm" variant="ghost" className="h-10 px-2 text-xs text-primary" onClick={() => {
            sezioneCosti.current?.focus({ preventScroll: true });
            sezioneCosti.current?.scrollIntoView({ block: "start" });
          }}>
            {t("Voci di costo")} <ArrowDown className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
        <ValoriPiano valori={confronto.totali.costi} pagatoNoto={pagatoNoto} />
        {!piano.chiusa && <dl className="mt-2 border-t pt-1"><Valore titolo={t("A finire")} cifra={confronto.totali.costi.aFinire} /></dl>}
      </div>}
      {/* Costi, poi ricavi, poi margine: l'ordine della tabella grande (18/12/2026). */}
      {vedeImporti && <div className="generale-panel min-w-0 p-3">
        <h3 className="mb-1 text-sm font-semibold">{t("Ricavi")}</h3>
        {ivaVista.conIva && <Scomposizione netto={piano.confronto} lordo={vendita} scenario="stima"/>}
        {vendita !== confronto && <p>IVA simulata {pref.scelte.simulazione}% sulle vendite previste senza aliquota</p>}
        <ValoriPiano valori={vendita.totali.ricavi} ricavi pagatoNoto={pagatoNoto} />
      </div>}
      <div className="generale-panel min-w-0 border-blue-200 p-3 dark:border-blue-900">
        <h3 className="mb-1 text-sm font-semibold">{t("Margine")}{ivaVista.conIva && " · " + t("Senza IVA")}</h3>
        <ValoriPiano valori={piano.confronto.totali.margine} margine realeDisponibile={realeCompleto} />
        {!parziale && realeCompleto && !piano.chiusa && <dl className="mt-2 border-t pt-1">
          <Valore titolo={t("Differenza sul previsto")} cifra={piano.confronto.totali.margine.scostamento} delta />
        </dl>}
        {ivaVista.conIva && <p className="mt-1 text-xs text-muted-foreground">
          <TestoDiCuiIva vendite={vendita.totali.ricavi.stima - piano.confronto.totali.ricavi.stima} acquisti={ivaVista.conIva.iva.acquisti} />
        </p>}
      </div>
    </section>

    {vista === "comuni" && vedeCosti && <section aria-label={t("Costi comuni")} className="generale-panel overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b p-3">
        <h3 className="text-sm font-semibold">{t("Costi comuni registrati")}</h3>
        <strong className="text-sm tabular-nums">{euro(piano.costiComuni.totale)}</strong>
      </header>
      {piano.costiComuni.ripartizione.quote.length > 0 && <details className="group">
        <summary className="piano-apri flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-medium">
          {t("Riparto per unità o lavoro")}
        </summary>
        <dl className="divide-y border-t px-3">
          {piano.costiComuni.ripartizione.quote.map(q => <Valore key={q.figliaId} titolo={q.nome} cifra={q.importo} />)}
        </dl>
      </details>}
    </section>}

    {vedeCosti && <section ref={sezioneCosti} tabIndex={-1} aria-labelledby="piano-mobile-voci"
      className="generale-panel scroll-mt-[calc(var(--generale-nav-height,49px)+0.5rem)] overflow-hidden focus-visible:outline-primary">
      <div className="space-y-2 border-b px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="piano-mobile-voci" className="text-sm font-semibold">{t("Voci di costo")}</h3>
          {categorie.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => scriviParametro("categorie-costo")}>
            {t("Azzera filtro categorie")}
          </Button>}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label={t("Cerca nelle voci di costo")} placeholder={t("Cerca voce o movimento…")}
            className="h-10 pl-8 text-base" maxLength={100} value={cerca}
            onChange={e => scriviParametro("piano-cerca-costi", e.target.value)} />
        </div>
      </div>
      <BarraColori className="border-b px-3 py-2" costi={righe} attivi={colori} onCambia={setColori} />
      <VociCostoMobile key={colori.join()} righe={filtraPerColore(righe, colori)} ricerca={cerca.trim()} pagatoNoto={pagatoNoto} aperte={colori.length > 0} conIva={!!ivaVista.conIva}
        stato={puoModificare && inVista.stato !== "superata" ? { generaleId: riepilogo.generale.id, versioneId: inVista.id } : null} />
    </section>}
  </div></AccessoCassa>;
}

/** Dove scrivere lo stato di una voce; null = sola lettura. */
type DoveStato = { generaleId: string; versioneId: string } | null;

function VociCostoMobile({ righe, ricerca, pagatoNoto, aperte, stato, conIva }: { righe: RigaConfronto[]; ricerca: string; pagatoNoto: boolean; aperte: boolean; stato: DoveStato; conIva: boolean }) {
  const t = useT();
  const gruppi = gruppiPerCategoria(righe).map(({ categoria, righe }) => {
    const nome = nomeCategoria(categoria);
    const voci = righe.flatMap(riga => {
      if (!ricerca || cercaNellOperazione(ricerca, [nome, riga.etichetta])) return [{ riga, movimenti: riga.righe }];
      const movimenti = riga.righe.filter(m => cercaNellOperazione(ricerca, [nome, riga.etichetta, m.descrizione]));
      return movimenti.length ? [{ riga, movimenti }] : [];
    });
    return { categoria, nome, voci, totale: totaliRigheFiltrate(righe), riepilogaCategoria: righe.length > 1 };
  }).filter(gruppo => gruppo.voci.length > 0);
  const numero = gruppi.reduce((totale, gruppo) => totale + gruppo.voci.length, 0);
  return <div className="divide-y">
    {ricerca ? <p role="status" className="px-3 py-1.5 text-xs text-muted-foreground">
      {numero === 0 ? t("Nessuna voce trovata.") : t(numero === 1 ? "{n} voce trovata" : "{n} voci trovate", { n: numero })}
    </p> : !numero && <p className="p-3 text-sm text-muted-foreground">{t("Nessun costo per questa selezione.")}</p>}
    {gruppi.map(({ categoria, ...gruppo }) => <CategoriaCostoMobile key={`${categoria}:${ricerca}`} {...gruppo} ricercaAttiva={!!ricerca || aperte} pagatoNoto={pagatoNoto} stato={stato} conIva={conIva} />)}
  </div>;
}

function CategoriaCostoMobile({ nome, voci, totale, riepilogaCategoria, ricercaAttiva, pagatoNoto, stato, conIva }: {
  pagatoNoto: boolean;
  conIva: boolean;
  stato: DoveStato;
  nome: string;
  voci: { riga: RigaConfronto; movimenti: RigaReale[] }[];
  totale: TotaliColonne;
  riepilogaCategoria: boolean;
  ricercaAttiva: boolean;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(ricercaAttiva);
  const [limite, setLimite] = useState(PER_PAGINA);
  return <details className="group" open={aperta} onToggle={e => setAperta(e.currentTarget.open)}>
    <summary className="piano-apri grid min-h-12 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 px-3 py-2.5">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5 break-words text-sm font-medium">{t(nome)}{!aperta && <ContaColori righe={voci.map(v => v.riga)} />}</span>
      <span className="text-right text-sm tabular-nums">{euro(totale.stima)}<span className="block text-[11px] text-muted-foreground">{t("stima categoria")}</span></span>

    </summary>
    {aperta && <div className="border-t bg-muted/20 p-3">
      {riepilogaCategoria && <ValoriPiano valori={totale} pagatoNoto={pagatoNoto} />}
      <ul aria-label={t("Voci di {nome}", { nome: t(nome) })} className={cn("space-y-2", riepilogaCategoria && "mt-2")}>
        {voci.slice(0, limite).map(({ riga, movimenti }) => <li key={riga.chiave} data-colore={coloreVoce(riga) ?? undefined}
          className="generale-voce-mobile space-y-1 rounded-md border bg-card px-2.5 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <p className="min-w-0 break-words text-sm font-medium">{riga.etichetta}</p>
            {coloreVoce(riga) && <EtichettaColore colore={coloreVoce(riga)!} tipo={riga.tipo} />}
          </div>
          {stato && riga.voce && <StatoVoceMobile riga={riga} dove={stato} pagatoNoto={pagatoNoto} />}
          {conIva && riga.voce && (stato ? <AliquotaMobile riga={riga} dove={stato} />
            : <AliquotaVoceRiga r={riga} nome={riga.etichetta} modificabile={false} onSalva={() => undefined} />)}
          <dl className="divide-y">
            <Valore titolo={t("Pagato")} cifra={pagatoNoto ? riga.pagato : null} />
            <Valore titolo={t("Da pagare")} cifra={pagatoNoto ? riga.daPagare : null} />
            <Valore titolo={t("Stima finale")} cifra={riga.stima} principale />
            <Valore titolo={t("Differenza sul previsto")} cifra={riga.scostamento} delta costo />
          </dl>
          <details className="border-t py-1 text-sm">
            <summary className="piano-apri cursor-pointer py-2">{t("Dettagli")}</summary>
            <dl className="divide-y">
              <Valore titolo={t("Previsto")} cifra={riga.previsto} />
              <Valore titolo={t("Registrato")} cifra={riga.reale} />
              <Valore titolo={t("A finire")} cifra={riga.aFinire} />
            </dl>
          </details>
          {movimenti.length > 0 && <MovimentiCostoMobile movimenti={movimenti} filtrati={movimenti.length !== riga.righe.length} />}
        </li>)}
      </ul>
      {voci.length > limite && <Button type="button" size="sm" variant="outline" className="mt-2 h-10"
        onClick={() => setLimite(n => n + PER_PAGINA)}>{t("Altre voci ({n})", { n: voci.length - limite })}</Button>}
    </div>}
  </details>;
}

/** Lo stato della voce da telefono: una tendina, e la proposta «definitiva» quando è tutta pagata. */
function StatoVoceMobile({ riga, dove, pagatoNoto }: { riga: RigaConfronto; dove: NonNullable<DoveStato>; pagatoNoto: boolean }) {
  const t = useT();
  const modifica = useModificaVoce(dove.generaleId, dove.versioneId);
  const voce = riga.voce;
  if (!voce) return null;
  const salva = (s: StatoVoce | null) => modifica.mutate({ id: voce.id, modifica: { stato: s } }, { onError: (e) => toast.error(messaggioPiano(e, "la voce")) });
  return <div className="flex flex-wrap items-center gap-2">
    <UniformSelect aria-label={t("Stato di {voce}", { voce: riga.etichetta })} className="h-9 w-auto min-w-0 text-xs" disabled={modifica.isPending}
      value={voce.stato ?? NESSUNO_STATO} onChange={e => salva(e.target.value === NESSUNO_STATO ? null : e.target.value as StatoVoce)}>
      <option value={NESSUNO_STATO}>{t("Stato: non indicato")}</option>
      <option value="provvisoria">{t("Provvisoria")}</option>
      <option value="definitiva">{t("Definitiva")}</option>
    </UniformSelect>
    {proponiDefinitiva(riga, pagatoNoto) && <Button type="button" size="sm" variant="outline" className="h-9 text-xs" disabled={modifica.isPending}
      onClick={() => salva("definitiva")}>{t("Segna definitiva")}</Button>}
  </div>;
}

/** L'aliquota della voce da telefono, con l'interruttore «Con IVA» acceso. */
function AliquotaMobile({ riga, dove }: { riga: RigaConfronto; dove: NonNullable<DoveStato> }) {
  const t = useT();
  const modifica = useModificaVoce(dove.generaleId, dove.versioneId);
  const voce = riga.voce;
  if (!voce) return null;
  const aliquota = voce.aliquotaIva ?? null;
  const proposta = aliquotaProposta(voce.categoria);
  const salva = (a: number | null) => modifica.mutate({ id: voce.id, modifica: { aliquotaIva: a } }, { onError: (e) => toast.error(messaggioPiano(e, "la voce")) });
  const scelte = aliquota !== null && !ALIQUOTE_IVA.includes(aliquota) ? [...ALIQUOTE_IVA, aliquota].sort((a, b) => a - b) : ALIQUOTE_IVA;
  return <div className="flex flex-wrap items-center gap-2">
    <UniformSelect aria-label={t("Aliquota IVA di {voce}", { voce: riga.etichetta })} className="h-9 w-auto min-w-0 text-xs" disabled={modifica.isPending}
      value={aliquota === null ? NESSUNA_ALIQUOTA : String(aliquota)} onChange={e => salva(e.target.value === NESSUNA_ALIQUOTA ? null : Number(e.target.value))}>
      <option value={NESSUNA_ALIQUOTA}>{t("IVA: non indicata")}</option>
      {scelte.map(a => <option key={a} value={String(a)}>{t("IVA {aliquota}", { aliquota: `${String(a).replace(".", ",")}%` })}</option>)}
    </UniformSelect>
    {aliquota === null && proposta !== null && riga.ivaMancante && <Button type="button" size="sm" variant="outline" className="h-9 text-xs" disabled={modifica.isPending}
      onClick={() => salva(proposta)}>{t("Usa {aliquota}", { aliquota: `${proposta}%` })}</Button>}
    {riga.ivaMancante && <span className="text-[11px] text-orange-800 dark:text-orange-300">{t("Senza aliquota: lordo = netto")}</span>}
  </div>;
}

function MovimentiCostoMobile({ movimenti, filtrati }: { movimenti: RigaReale[]; filtrati: boolean }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [limite, setLimite] = useState(PER_PAGINA);
  return <details className="group/movimenti border-t" open={aperto} onToggle={e => setAperto(e.currentTarget.open)}>
    <summary className="piano-apri flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-primary">
      {t(filtrati ? "Movimenti trovati ({n})" : "Movimenti registrati ({n})", { n: movimenti.length })}

    </summary>
    {aperto && <>
      <ul className="divide-y border-t">
        {movimenti.slice(0, limite).map(m => <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 py-2 text-xs">
          <span className="break-words">{m.descrizione}</span>
          <span className="font-medium tabular-nums">{formatCurrency(m.importo)}</span>
          {m.data && <time dateTime={m.data} className="text-muted-foreground">{dataBreve(m.data)}</time>}
          {m.pagato !== undefined && <span className="col-start-2 text-right text-muted-foreground">
            {daPagareDi(m.importo, m.pagato) < 0.005
              ? t("Pagato")
              : t("Da pagare {importo}", { importo: formatCurrency(daPagareDi(m.importo, m.pagato)) })}
          </span>}
        </li>)}
      </ul>
      {movimenti.length > limite && <Button type="button" size="sm" variant="outline" className="my-1 h-10"
        onClick={() => setLimite(n => n + PER_PAGINA)}>{t("Altri movimenti ({n})", { n: movimenti.length - limite })}</Button>}
    </>}
  </details>;
}

function ValoriPiano({ valori, margine = false, ricavi = false, realeDisponibile = true, pagatoNoto = true }: {
  valori: Pick<TotaliColonne, "previsto" | "reale" | "stima" | "pagato" | "daPagare">;
  margine?: boolean;
  /** Sui ricavi il pagato si legge «Incassato» e il da pagare «Da incassare». */
  ricavi?: boolean;
  realeDisponibile?: boolean;
  pagatoNoto?: boolean;
}) {
  const t = useT();
  return <dl className="divide-y">
    <Valore titolo={t("Previsto")} cifra={valori.previsto} />
    <Valore titolo={margine ? t("A oggi") : t("Registrato")} cifra={realeDisponibile ? valori.reale : null} />
    {!margine && <Valore titolo={ricavi ? t("Incassato") : t("Pagato")} cifra={realeDisponibile && pagatoNoto ? valori.pagato : null} />}
    {!margine && <Valore titolo={ricavi ? t("Da incassare") : t("Da pagare")} cifra={realeDisponibile && pagatoNoto ? valori.daPagare : null} />}
    <Valore titolo={t("Stima finale")} cifra={realeDisponibile ? valori.stima : null} principale />
  </dl>;
}

function Valore({ titolo, cifra, principale, delta, costo }: { titolo: string; cifra: number | null; principale?: boolean; delta?: boolean; costo?: boolean }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
    <dt className={cn("min-w-0 break-words text-xs text-muted-foreground", principale && "font-semibold text-foreground")}>{titolo}</dt>
    <dd className={cn("ml-auto max-w-full break-words text-right text-sm tabular-nums", principale && "text-base font-semibold",
      delta && cifra !== null && tonoScostamento(cifra, costo ? "costo" : "margine"))}>{delta && cifra !== null ? euroSegno(cifra) : euro(cifra)}</dd>
  </div>;
}
