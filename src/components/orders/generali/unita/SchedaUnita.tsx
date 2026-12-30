import { useAuth } from "@/contexts/AuthContext";
import { verificheVendite } from "@/lib/orders/generali/verificaOperazione";
import { oggiLocale } from "@/lib/orders/generali/documenti";
import { SogliaVendita } from "./SogliaVendita";
import { UniformSelect } from "@/components/ui/uniform-select";
// src/components/orders/generali/unita/SchedaUnita.tsx
// La scheda «Unità e vendite» della generale: tabellone disponibilità (o tabella), avviso delle
// garanzie per gli immobili da costruire, nuove unità in serie, l'unità aperta.
// Da telefono si guarda il tabellone e si cambia lo stato di vendita, nient'altro.
import { CaricaFileUnita } from "@/components/orders/generali/unita/CaricaFileUnita";
import { stimePerUnita } from "@/lib/orders/generali/verificaMargini";
import { confrontoUnita, euroMq, lordoScenario } from "@/lib/orders/generali/confrontoUnita";
import { useGeneralePianoNumeri } from "@/hooks/useGeneralePiano";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { IntestazioneScheda } from "../design/ElementiScheda";
import { ArrowUpDown, LayoutGrid, Plus, Ruler, Search, ShieldAlert, Table2, FolderUp, ListChecks, WalletCards } from "lucide-react";
import { useUnitaDalPiano } from "@/hooks/useUnitaDalPiano";
import type { RigaSerie } from "@/lib/orders/generali/unitaSerie";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TablePagination } from "@/components/ui/table-pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { PropsScheda } from "@/components/orders/generali/tipiScheda";
import { DividiUnitaDialog } from "@/components/orders/generali/unita/DividiUnitaDialog";
import { SerieUnitaDialog } from "@/components/orders/generali/unita/SerieUnitaDialog";
import { TabellaUnita, valoreUnita } from "@/components/orders/generali/unita/TabellaUnita";
import { leggiOrdinamento, ordinaPer, prossimoOrdinamento, scriviOrdinamento } from "@/lib/tabelle/ordinamento";
import { TabelloneUnita } from "@/components/orders/generali/unita/TabelloneUnita";
import { RiordinaUnita } from "@/components/orders/generali/unita/RiordinaUnita";
import { UnitaDialog } from "@/components/orders/generali/unita/UnitaDialog";
import { IncassiUnita } from "@/components/orders/generali/unita/IncassiUnita";
import { BottoneListino } from "@/components/orders/generali/vendita/BottoneListino";
import { STILE_AFFITTO, STILE_STATO, dataBreve, euro } from "@/components/orders/generali/unita/aspetto";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { inAffitto } from "@/lib/orders/generali/affitti";
import { NOMI_STATO, STATI_VENDITA, confrontaSigle, ordineTabella, etichettaPiano, raggruppaTabellone, unitaVive } from "@/lib/orders/generali/unita";
import { cantiereInAmbito, cercaNellOperazione, paginaRegistro } from "@/lib/orders/generali/registroOperazione";
import { useCriterioRipartizione } from "@/hooks/useCommesseGenerali";
import { avvisoGaranzie, contiUnita, riepilogoVendite, ritmoVendite } from "@/lib/orders/generali/unitaConti";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useVistaUnita } from "@/hooks/useVistaUnita";

/** Mette al posto di «{nome}» nella frase (già tradotta) il pezzo di pagina corrispondente. */
function conValoriInEvidenza(frase: string, pezzi: Record<string, ReactNode>): ReactNode {
  return frase.split(/(\{\w+\})/).map((parte, i) => {
    const nome = /^\{(\w+)\}$/.exec(parte)?.[1];
    return nome && nome in pezzi ? <Fragment key={i}>{pezzi[nome]}</Fragment> : parte;
  });
}

const RIGHE_UNITA = [24, 48, 96];
/** Fin qui il tabellone non va a pagine: tutte le caselle in una schermata. */
const TABELLONE_SENZA_PAGINE = 120;

export function SchedaUnita({ riepilogo, puoModificare }: PropsScheda) {
  const t = useT();
  const [parametri, setParametri] = useSearchParams();
  const richiesto = parametri.get("stato-vendita");
  const filtroStato = richiesto === "affitto" ? "affitto" as const : STATI_VENDITA.find(s => s === richiesto) ?? null;
  const cerca = parametri.get("cerca-unita") ?? "";
  const edificio = parametri.get("edificio-unita") ?? "";
  const piano = parametri.get("piano-unita") ?? "";
  const aggiornaFiltro = (scelte: Record<string, string>) => {
    const p = new URLSearchParams(parametri);
    for (const [key, valore] of Object.entries(scelte)) {
      if (valore) p.set(key, valore);
      else p.delete(key);
    }
    p.delete("pagina-unita");
    setParametri(p, { replace: true });
  };
  const { effectiveCompany, user } = useAuth();
  const generaleId = riepilogo.generale.id;
  const telefono = useIsMobile();
  const { data: e, isLoading, isError, refetch } = useUnitaGenerale(generaleId);
  // «incassi» (07/12/2026): tutti i pagamenti delle unità in una tabella, anche dal telefono.
  const vistaChiesta = parametri.get("vista-unita");
  const preferenzaVista = useVistaUnita(vistaChiesta, (e?.unita.filter(u => !u.divisaIl).length ?? 0) > 12);
  const vista = preferenzaVista.vista === "incassi" ? "incassi" : !telefono && preferenzaVista.vista === "tabella" ? "tabella" : "tabellone";
  const setVista = (scelta: string) => {
    const nuova = scelta === "tabella" || scelta === "incassi" ? scelta : "tabellone";
    preferenzaVista.salva(nuova);
    aggiornaFiltro({ "vista-unita": nuova });
  };
  const aperta = parametri.get("unita");
  const setAperta = (id: string | null) => {
    const p = new URLSearchParams(parametri);
    if (id) p.set("unita", id);
    else p.delete("unita");
    setParametri(p, { replace: !id });
  };
  const [daDividere, setDaDividere] = useState<string | null>(null);
  // Dagli incassi l'unità si apre sui suoi pagamenti; dal resto, sulla vendita.
  const [schedaUnita, setSchedaUnita] = useState("vendita");
  const [serie, setSerie] = useState(false);
  const [caricaFile, setCaricaFile] = useState(false);
  const [priorita, filtraPriorita] = useState("tutte");
  const [oggi, setOggi] = useState(false);
  const [iva, setIva] = useState("scheda");
  const [riordina, setRiordina] = useState(false);

  const criterio = useCriterioRipartizione(riepilogo.generale.id);
  const conti = useMemo(() => (e ? contiUnita(e, criterio.data?.criterio ?? "auto") : null), [e, criterio.data]);
  const analisi = (vista === "tabella" || !!aperta) && !!e?.permessi.importi && !!e.permessi.margini && e.permessi.costi && riepilogo.permessi.margini && riepilogo.permessi.importi && riepilogo.permessi.costi && conti?.costiComuni != null;
  const pianoUnita = useGeneralePianoNumeri(riepilogo, { enabled: analisi });
  const budget = analisi && !pianoUnita.isError && !criterio.isError && !criterio.isLoading ? pianoUnita.piano?.confronto.totali.costi.stima ?? null : null;
  const stima = !oggi && budget != null && budget > 0;
  const confronto = pianoUnita.piano?.confronto;
  const criteri = pianoUnita.inVista?.criteri;
  const stime = useMemo(() => {
    const base = analisi && e && conti ? confrontoUnita(e.unita, conti, budget) : [];
    return budget && confronto?.costi && base.length ? stimePerUnita(base, confronto, criteri ?? {}) : { righe: base, errore: undefined };
  }, [analisi, e, conti, budget, confronto, criteri]);
  const valori = useMemo(() => new Map(stime.righe.map(r => [r.u.orderId,r])), [stime]);
  const vendite = useMemo(() => (e ? riepilogoVendite(e) : null), [e]);

  // Le vendite del piano che non sono ancora unità: si propongono già compilate.
  const sigleNote = useMemo(() => e?.unita.map((u) => u.sigla) ?? [], [e]);
  const puoGestire = !!puoModificare && !telefono && !!e?.permessi.modifica;
  const dalPiano = useUnitaDalPiano(generaleId, sigleNote, puoGestire && riepilogo.permessi.margini);
  const [serieDalPiano, setSerieDalPiano] = useState<RigaSerie[] | null>(null);
  const apriSerie = (righe: RigaSerie[] | null) => { setSerieDalPiano(righe); setSerie(true); };
  // Dalla panoramica («Crea le unità dal piano») si arriva con ?dal-piano=1: la finestra si apre
  // già compilata, appena il piano è letto; chiudendola il parametro se ne va.
  const chiestoDalPiano = parametri.get("dal-piano") === "1" && !!dalPiano && puoGestire;
  const serieAperta = serie || chiestoDalPiano;
  const righeSerie = chiestoDalPiano && !serie ? dalPiano!.righe : serieDalPiano;
  const cambiaSerie = (aperta: boolean) => {
    setSerie(aperta);
    if (!aperta && parametri.has("dal-piano")) {
      const p = new URLSearchParams(parametri);
      p.delete("dal-piano");
      setParametri(p, { replace: true });
    }
  };

  if (isLoading) return <Skeleton className="h-64 w-full rounded-lg" />;
  if (isError || !e || !conti || !vendite) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border p-4">
        <p className="text-sm">{t("Non riesco a leggere le unità.")}</p>
        <Button size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button>
      </div>
    );
  }

  // Serie, divisione, prezzi e pagamenti: da tablet e computer, con il permesso di modificare.
  const gestisci = puoModificare && e.permessi.modifica && !telefono;
  const garanzie = avvisoGaranzie(e);
  const sigle = e.unita.map((u) => u.sigla);
  const unitaAperta = e.unita.find((u) => u.orderId === aperta) ?? null;
  const divise = e.unita.filter((u) => u.divisaIl).sort((a, b) => confrontaSigle(a.sigla, b.sigla));
  const vuota = vendite.unita === 0;
  const senzaMq = e.unita.filter((u) => !u.divisaIl && u.mq === null).length;
  const vive = unitaVive(e.unita);
  const edifici = [...new Set(vive.map(u => u.edificio).filter((v): v is string => !!v))].sort(confrontaSigle);
  const piani = [...new Set(vive.map(u => u.piano).filter((v): v is string => !!v))].sort(confrontaSigle);
  const filtrate = vive.filter(u =>
    (!filtroStato || (filtroStato === "affitto" ? inAffitto(u) : u.stato === filtroStato && !inAffitto(u))) && (!edificio || u.edificio === edificio) && (!piano || u.piano === piano) &&
    (!cerca.trim() || cercaNellOperazione(cerca, [u.sigla, u.codice, u.nome, u.edificio, u.tipologia, u.acquirente, u.piano && etichettaPiano(u.piano)])),
  );
  // Prima le unità abitative e commerciali, poi box, posti moto e cantine (07/12/2026).
  // In tabella un clic sulla testa ordina tutte le unità filtrate, prima delle pagine (07/12/2026).
  const ordinamento = leggiOrdinamento(parametri.get("ordina-unita"));
  const ordineEconomico = (u: typeof vive[number], chiave: string) => {
    const r = valori.get(u.orderId);
    if (r) {
      if (chiave === "lordo") return lordoScenario(r.prezzo, iva === "scheda" ? u.aliquotaIva ?? null : Number(iva));
      if (chiave === "costoStimatoMq") return euroMq(r.stimato, u.mq);
      if (chiave === "costoRealeMq") return euroMq(r.registrato, u.mq);
      if (chiave === "margineMq") return euroMq(stima ? r.margine : r.c?.margine, u.mq);
      if (chiave === "costoTotale") return r.stimato;
      if (chiave === "registrato") return r.registrato;
      if (stima && chiave === "margine") return r.margine;
      if (stima && chiave === "marginePct") return r.prezzo && r.margine != null ? r.margine / r.prezzo : null;
    }
    return valoreUnita(u, chiave, conti);
  };
  const ordinate = vista === "tabella"
    ? ordinaPer([...filtrate].sort(ordineTabella), ordinamento, ordineEconomico)
    : raggruppaTabellone(filtrate).flatMap(e => e.piani.flatMap(p => p.unita));
  const controlli = verificheVendite({ ...e, unita: filtrate }, oggiLocale()).filter(r => r.azioni.length)
    .sort((a,b)=>a.priorita-b.priorita || a.giorni-b.giorni);
  const gruppiAzioni = ["Rogiti oggi o scaduti","Saldi dopo il rogito","Rogiti entro 14 giorni","Clienti da ricontattare","Altre verifiche"];
  const gruppo = controlli.some(c=>String(c.priorita)===priorita) ? priorita : "tutte";
  const dimensione = Number(parametri.get("righe-unita"));
  // Il tabellone sta su una pagina sola finché le caselle sono una schermata ragionevole: a pagine,
  // su Via Callimaco 28 due unità da 300 mila euro finivano a pagina 2 dietro 19 posti auto.
  // Gli incassi stanno su una pagina sola: è la tabella che li ordina, non le pagine delle unità.
  const tabelloneIntero = vista === "incassi" || (vista !== "tabella" && ordinate.length <= TABELLONE_SENZA_PAGINE);
  const righePerPagina = tabelloneIntero ? Math.max(1, ordinate.length) : RIGHE_UNITA.includes(dimensione) ? dimensione : ordinate.length > 24 && ordinate.length <= 48 ? 48 : RIGHE_UNITA[0];
  const pagine = Math.max(1, Math.ceil(ordinate.length / righePerPagina));
  const pagina = Math.min(pagine, paginaRegistro(parametri.get("pagina-unita")));
  const elencoInVista = { ...e, unita: ordinate.slice((pagina - 1) * righePerPagina, pagina * righePerPagina) };
  const venditeInVista = riepilogoVendite(elencoInVista);
  const conFiltri = !!(filtroStato || edificio || piano || cerca.trim());
  const linkCantiere = unitaAperta ? cantiereInAmbito(parametri, unitaAperta.orderId) : undefined;

  return (
    <div className="generale-sheet space-y-3">
      <IntestazioneScheda icona={LayoutGrid} titolo={t("Unità e vendite")}>
        {!vuota && !telefono && <>
          <BottoneListino generaleId={generaleId} operazione={riepilogo.generale.nome} unita={e.unita} vedeImporti={e.permessi.importi} />
          {gestisci && vive.length > 1 && (
            <Button size="sm" variant={riordina ? "secondary" : "outline"} onClick={() => {
              if (!riordina) aggiornaFiltro({ "ordina-unita": "", "pagina-unita": "" });
              setRiordina((r) => !r);
            }} aria-pressed={riordina}>
              <ArrowUpDown className="mr-1.5 h-3.5 w-3.5" /> {t("Riordina")}
            </Button>
          )}
          {gestisci && (
            <Button size="sm" variant="outline" onClick={() => setCaricaFile(true)}><FolderUp className="mr-1.5 h-3.5 w-3.5" /> {t("Carica piante e documenti")}</Button>
          )}
          {gestisci && dalPiano && (
            <Button size="sm" variant="outline" onClick={() => apriSerie(dalPiano.righe)} title={t("Il piano elenca ancora {composizione} da creare", { composizione: dalPiano.composizione })}>
              <ListChecks className="mr-1.5 h-3.5 w-3.5" /> {t("Dal piano ({n})", { n: dalPiano.righe.length })}
            </Button>
          )}
          {gestisci && (
            <Button size="sm" onClick={() => apriSerie(null)}><Plus className="mr-1.5 h-3.5 w-3.5" /> {t("Nuove unità in serie")}</Button>
          )}
        </>}
      </IntestazioneScheda>
      {/* I m² mancanti: senza, l'operazione non ha i €/m² (16/11/2026). Si scrivono in tabella. */}
      {gestisci && senzaMq > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-dashed bg-muted/30 px-3 py-1.5 text-xs">
          <Ruler className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {senzaMq === 1 ? t("Un'unità non ha i metri quadri:") : t("{n} unità su {totale} non hanno i metri quadri:", { n: senzaMq, totale: vendite.unita })}
            <span className="text-muted-foreground"> {t("inserisci i m² commerciali per calcolare costi, ricavo e margine al m². Le medie richiedono superfici complete.")}</span>
          </span>
          {vista !== "tabella" && <Button size="sm" variant="outline" className="h-7" onClick={() => setVista("tabella")}>
            {t("Scrivili in tabella")}
          </Button>}
        </div>
      )}
      {!vuota && <div className="generale-table-toolbar generale-filtri-unita flex-wrap gap-2">
        <div className="generale-cerca-unita relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label={t("Cerca unità")} placeholder={t("Cerca unità o acquirente…")}
            className="h-8 pl-8 text-xs" value={cerca} onChange={e => aggiornaFiltro({ "cerca-unita": e.target.value })} />
        </div>
        {edifici.length > 0 && <UniformSelect aria-label={t("Edificio delle unità")} className="h-8 min-w-32" value={edificio}
          onChange={e => aggiornaFiltro({ "edificio-unita": e.target.value })}>
          <option value="">{telefono ? t("Edifici") : t("Tutti gli edifici")}</option>
          {edifici.map(e => <option value={e} key={e}>{e}</option>)}
        </UniformSelect>}
        {piani.length > 0 && <UniformSelect aria-label={t("Piano delle unità")} className="h-8 min-w-24" value={piano}
          onChange={e => aggiornaFiltro({ "piano-unita": e.target.value })}>
          <option value="">{telefono ? t("Piani") : t("Tutti i piani")}</option>
          {piani.map(p => <option value={p} key={p}>{etichettaPiano(p)}</option>)}
        </UniformSelect>}
        <UniformSelect aria-label={t("Filtra unità per stato vendita")} className="h-8 min-w-28" value={filtroStato ?? ""}
          onChange={e => aggiornaFiltro({ "stato-vendita": e.target.value })}>
          <option value="">{telefono ? t("Stati") : t("Tutti gli stati")}</option>
          {STATI_VENDITA.map(s => <option value={s} key={s}>{t(NOMI_STATO[s].tante)}</option>)}
          {(vendite.affittate > 0 || filtroStato === "affitto") && <option value="affitto">{t("In affitto")}</option>}
        </UniformSelect>
        {!telefono && (
          <ToggleGroup type="single" size="sm" value={vista} onValueChange={v => v && setVista(v)} aria-label={t("Vista")}>
            <ToggleGroupItem value="tabellone" aria-label={t("Tabellone")}><LayoutGrid className="mr-1.5 h-3.5 w-3.5" /> {t("Tabellone")}</ToggleGroupItem>
            <ToggleGroupItem value="tabella" aria-label={t("Tabella")}><Table2 className="mr-1.5 h-3.5 w-3.5" /> {t("Tabella")}</ToggleGroupItem>
            {e.permessi.importi && <ToggleGroupItem value="incassi" aria-label={t("Incassi")}><WalletCards className="mr-1.5 h-3.5 w-3.5" /> {t("Incassi")}</ToggleGroupItem>}
          </ToggleGroup>
        )}
        {conFiltri && <div className="generale-esito-filtri-unita flex min-w-0 flex-wrap items-center justify-between gap-x-2">
          <span role="status" className="text-xs tabular-nums text-muted-foreground">{t("{n} di {unita} unità", { n: ordinate.length, unita: String(vendite.unita ?? "") })}</span>
          <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => aggiornaFiltro({
            "cerca-unita": "", "edificio-unita": "", "piano-unita": "", "stato-vendita": "",
          })}>{t("Azzera filtri")}</Button>
        </div>}
      </div>}
      {!vuota && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ul aria-label={t("Unità per stato")} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {STATI_VENDITA.map((s) => (
              <li key={s} className="inline-flex items-center gap-1.5">
                <span className={cn("h-2.5 w-2.5 rounded-sm", STILE_STATO[s].punto)} aria-hidden="true" />
                <span className="text-muted-foreground">{t(NOMI_STATO[s].tante)}</span>
                <span className="font-medium tabular-nums">{vendite.conteggi[s]}</span>
              </li>
            ))}
            {vendite.affittate > 0 && <li className="inline-flex items-center gap-1.5">
              <span className={cn("h-2.5 w-2.5 rounded-sm", STILE_AFFITTO.punto)} aria-hidden="true" />
              <span className="text-muted-foreground">{t("In affitto")}</span>
              <span className="font-medium tabular-nums">{vendite.affittate}</span>
              {!!vendite.canoni && <span className="tabular-nums text-muted-foreground">{t("{importo} al mese", { importo: euro(vendite.canoni) })}</span>}
            </li>}
          </ul>
          {!telefono && e.permessi.importi && (() => {
            // Il valore, non solo i conteggi (07/12/2026): quanto vale tutto a listino e quanto è venduto.
            if (vendite.venduto == null) return <span>Completa i prezzi delle vendite confermate.</span>;
            const valore = (vendite.venduto ?? 0) + (vendite.prenotato ?? 0) + (vendite.inVendita ?? 0);
            const quota = valore > 0 ? Math.round(((vendite.venduto ?? 0) / valore) * 100) : 0;
            return (
              <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <span>{t("Valore {valore} · venduto {venduto} ({quota}%) · incassato {incassato}", {
                  valore: euro(valore), venduto: euro(vendite.venduto), quota: String(quota), incassato: euro(vendite.incassato),
                })}</span>
                {/* A 0% la barra era un rettangolo grigio vuoto in fondo alla riga (07/12/2026). */}
                {quota > 0 && <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, quota)}%` }} />
                </span>}
              </span>
            );
          })()}
        </div>
      )}

      {riepilogo.generale.modello === "sviluppo" && !vuota && <details className="rounded-lg border bg-card p-3 text-sm">
        <summary className="cursor-pointer font-medium">Ritmo di vendita e unità residue</summary>
        <p className="my-2 text-xs text-muted-foreground">Ultimi 90 giorni, dalla data del preliminare o del rogito diretto. Le prenotate restano da vendere. Locazioni escluse. Proiezione a ritmo costante su mesi di 30 giorni.</p>
        {ritmoVendite(vive, oggiLocale(), riepilogo.generale.fine).map(x =>
          <p key={x.nome} className="border-t py-2"><strong>{x.nome}</strong> · {x.residue} da vendere · {x.recenti ?? "date da completare"} confermate negli ultimi 90 giorni
            {x.residue > 0 && (x.mesi ? " · circa " + x.mesi + " mesi per venderle tutte" : " · durata non stimabile")}
            {x.residue > 0 && x.necessarie != null && " · per finire entro la fine lavori servono " + x.necessarie.toLocaleString("it-IT") + " vendite al mese"}
          </p>)}
      </details>}

      {garanzie && (telefono ? (
        <details className="generale-freccia-apribile rounded-md border border-orange-300 bg-orange-50 text-sm text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
          <summary className="cursor-pointer px-3 py-2.5 font-medium">
            {t(garanzie.sigle.length === 1 ? "Garanzie pre-rogito · {n} unità interessata" : "Garanzie pre-rogito · {n} unità interessate", { n: garanzie.sigle.length })}
          </summary>
          <p className="border-t border-orange-200 px-3 py-2 dark:border-orange-500/30">{t("{sigle}. Garanzie per gli immobili da costruire (D.Lgs. 122/2005).", { sigle: garanzie.sigle.join(", ") })}</p>
        </details>
      ) : (
        <div role="note" className="flex items-start gap-2 rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            {garanzie.somme !== null
              ? t("Immobili da costruire: su {sigle} ci sono somme versate prima del rogito ({somme}). Se l'acquirente è una persona fisica serve una fideiussione di pari importo e, al rogito, la polizza assicurativa decennale (D.Lgs. 122/2005).", { sigle: garanzie.sigle.join(", "), somme: euro(garanzie.somme) })
              : t("Immobili da costruire: su {sigle} ci sono somme versate prima del rogito. Se l'acquirente è una persona fisica serve una fideiussione di pari importo e, al rogito, la polizza assicurativa decennale (D.Lgs. 122/2005).", { sigle: garanzie.sigle.join(", ") })}
          </p>
        </div>
      ))}

      {controlli.length > 0 && <details className="rounded-lg border bg-card p-3 text-sm">
        <summary className="cursor-pointer font-medium">Vendite da seguire · {controlli.length}</summary>
        <p className="my-2 text-xs text-muted-foreground">Prenotazioni da almeno 30 giorni e rogiti entro 14 giorni sono promemoria interni. Nessuna scadenza contrattuale viene modificata.</p>
        <div className="mb-2 flex flex-wrap gap-2">
          {["tutte","0","1","2","3","4"].map(k=>{
            const n = k==="tutte" ? controlli.length : controlli.filter(c=>String(c.priorita)===k).length;
            return n>0 && <button type="button" key={k} aria-pressed={gruppo===k} onClick={()=>filtraPriorita(k)}
              className={cn("rounded-md border px-2 py-1 text-xs",gruppo===k && "border-primary bg-primary/5 text-primary")}>
              {k==="tutte" ? "Tutte" : gruppiAzioni[Number(k)]} · {n}
            </button>;
          })}
        </div>
        <ul className="max-h-72 divide-y overflow-auto">{controlli.filter(c=>gruppo==="tutte" || String(c.priorita)===gruppo).map(c => <li key={c.id}>
          <button type="button" className="w-full py-2 text-left hover:underline" onClick={() => setAperta(c.id)}>
            <strong>{c.nome}</strong> · {c.azioni.join(" · ")}
          </button>
        </li>)}</ul>
      </details>}
      {!vuota && !criterio.isLoading && !criterio.isError && e.permessi.margini && e.permessi.costi && e.permessi.importi && conti.costiComuni !== null &&
        <SogliaVendita key={generaleId} unita={vive} conti={conti}
          stime={analisi && budget && !stime.errore && pianoUnita.piano?.budgetCompleto !== false ? valori : undefined}
          obiettivo={analisi && budget && pianoUnita.piano?.budgetCompleto !== false && !vendite.affittate && vendite.venduto != null
            && confronto?.ricavi?.length && confronto.ricavi.every(r => r.categoria === "vendite" || r.categoria === "varianti_acquirenti" || r.stima === 0)
            ? { costo: budget, confermato: vendite.venduto } : undefined} />}
      {vuota ? (
        <div className="rounded-lg border bg-card px-4 py-6 text-center">
          {gestisci && dalPiano ? (
            <>
              {/* Due partenze esplicite, nessuna nascosta: dalle vendite del piano o a mano. */}
              <p className="text-sm">
                {/* Frase tradotta intera; i valori restano in grassetto come prima della traduzione. */}
                {conValoriInEvidenza(
                  e.permessi.importi && dalPiano.valore > 0
                    ? t("Il piano economico elenca {composizione} per {valore}.")
                    : t("Il piano economico elenca {composizione}."),
                  {
                    composizione: <span className="font-medium">{dalPiano.composizione}</span>,
                    valore: <span className="font-medium tabular-nums">{euro(dalPiano.valore)}</span>,
                  },
                )}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("Si creano con i nomi e i prezzi del piano: prima di confermare li controlli e li correggi.")}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <Button size="sm" onClick={() => apriSerie(dalPiano.righe)}><ListChecks className="mr-1.5 h-3.5 w-3.5" /> {t("Crea dalle vendite del piano")}</Button>
                <Button size="sm" variant="outline" onClick={() => apriSerie(null)}><Plus className="mr-1.5 h-3.5 w-3.5" /> {t("Scrivi a mano")}</Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {telefono ? t("Nessuna unità.") : t("Scrivi le unità tutte insieme: A1, A2… con piano, m², millesimi e prezzo di listino, anche incollandole da Excel.")}
              </p>
              {gestisci && (
                <Button size="sm" className="mt-3" onClick={() => apriSerie(null)}><Plus className="mr-1.5 h-3.5 w-3.5" /> {t("Nuove unità in serie")}</Button>
              )}
            </>
          )}
        </div>
      ) : riordina && gestisci ? (
        <RiordinaUnita generaleId={generaleId} unita={vive} onChiudi={() => setRiordina(false)} />
      ) : elencoInVista.unita.length === 0 ? <div className="generale-panel p-6 text-sm text-muted-foreground">{t("Nessuna unità corrisponde ai filtri.")}</div> : vista === "incassi" && e.permessi.importi ? (
        <IncassiUnita generaleId={generaleId} unita={ordinate} vedeImporti={e.permessi.importi} gestisci={gestisci}
          onApri={(id) => { setSchedaUnita("pagamenti"); setAperta(id); }} />
      ) : vista === "tabella" && !telefono ? (
        <>
        {analisi && (pianoUnita.isError || criterio.isError) && <p className="text-sm text-destructive" role="alert">
          Stima finale non disponibile. I dati a oggi non includono i costi residui.{" "}
          <button type="button" className="underline" onClick={() => { pianoUnita.refetch(); void criterio.refetch(); }}>Riprova</button>
        </p>}
        {stime.errore && <p role="alert" className="text-sm text-destructive">Stima per unità sospesa. {stime.errore}</p>}
        <TabellaUnita chiaveScenari={effectiveCompany?.id && user?.id && pianoUnita.inVista?.id
          ? `scenari-unita-v1:${effectiveCompany.id}:${user.id}:${generaleId}:${pianoUnita.inVista.id}` : undefined}
          criteri={criteri} salvaRiparto={gestisci && criteri && pianoUnita.inVista?.stato === "bozza" ? pianoUnita.salvaRiparto : undefined}
          piano={budget != null ? pianoUnita.piano?.confronto : undefined} valori={valori} stima={stima} conPiano={budget != null && budget > 0}
          origine={pianoUnita.inVista ? `Piano v${pianoUnita.inVista.numero} · ${pianoUnita.inVista.stato}` : ""}
          cambiaStima={v => setOggi(!v)} iva={iva} cambiaIva={setIva}
          elenco={elencoInVista} selezione={ordinate} tutte={vive} conti={conti} ordinamento={ordinamento}
          onOrdina={(chiave) => aggiornaFiltro({ "pagina-unita": "", "ordina-unita": scriviOrdinamento(prossimoOrdinamento(ordinamento, chiave)) })} riepilogo={venditeInVista} onApri={setAperta} generaleId={generaleId}
          puoModificare={gestisci} totale={pagine > 1 ? t("Totale pagina") : conFiltri ? t("Totale selezione") : t("Totale")} />
        </>
      ) : (
        <div className={cn(!telefono && "rounded-lg border bg-card p-3")}>
          <TabelloneUnita unita={elencoInVista.unita} vedeImporti={e.permessi.importi} onApri={setAperta} telefono={telefono} />
        </div>
      )}
      {!tabelloneIntero && !(riordina && gestisci) && <TablePagination currentPage={pagina} totalPages={pagine} pageSize={righePerPagina} totalItems={ordinate.length}
        pageSizeOptions={RIGHE_UNITA} onPageSizeChange={n => aggiornaFiltro({ "righe-unita": String(n) })}
        onPageChange={n => {
          const p = new URLSearchParams(parametri);
          if (n > 1) p.set("pagina-unita", String(n));
          else p.delete("pagina-unita");
          setParametri(p);
        }} />}

      {!telefono && divise.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {divise.map((d) => {
            const parti = e.unita.filter((u) => u.origineId === d.id).map((u) => u.sigla).sort(confrontaSigle);
            return parti.length
              ? t("{sigla} divisa il {data} in {parti}", { sigla: d.sigla, data: dataBreve(d.divisaIl), parti: parti.join(", ") })
              : t("{sigla} divisa il {data}", { sigla: d.sigla, data: dataBreve(d.divisaIl) });
          }).join(" · ")}
        </p>
      )}

      <UnitaDialog
        stima={aperta && !stime.errore ? valori.get(aperta) : undefined}
        provvisoria={pianoUnita.piano?.budgetCompleto === false}
        generaleId={generaleId}
        operazione={riepilogo.generale.nome}
        unita={unitaAperta}
        elenco={e}
        conti={conti}
        gestisci={gestisci}
        telefono={telefono}
        linkCantiere={linkCantiere}
        schedaIniziale={schedaUnita}
        onChiudi={() => { setAperta(null); setSchedaUnita("vendita"); }}
        onDividi={(id) => { setAperta(null); setDaDividere(id); }}
      />
      {gestisci && (
        <>
          <SerieUnitaDialog open={serieAperta} onOpenChange={cambiaSerie} generaleId={generaleId} sigleEsistenti={sigle} vedeImporti={e.permessi.importi} dalPiano={righeSerie} />
          <DividiUnitaDialog
            generaleId={generaleId}
            unita={e.unita.find((u) => u.orderId === daDividere) ?? null}
            sigleEsistenti={sigle}
            vedeImporti={e.permessi.importi}
            onChiudi={() => setDaDividere(null)}
          />
        </>
      )}
      {caricaFile && (
        <CaricaFileUnita
          generaleId={generaleId}
          modello={riepilogo.generale.modello}
          unita={e.unita.filter((u) => !u.divisaIl).map((u) => ({ orderId: u.orderId, sigla: u.sigla }))}
          onClose={() => setCaricaFile(false)}
        />
      )}
    </div>
  );
}
