import { OreMensili } from "./OreMensili";
import { eccezioniAttive, giorniPersona, type Eccezioni } from "@/lib/orders/oreMensili";
import type { PropostaCommessaMappa } from "@/components/calendar/mappa/servizio";
import { DisponibilitaOperai } from "./DisponibilitaOperai";
import type { DisponibilitaCantiere } from "@/lib/orders/disponibilitaCantiere";
import { plannedLaborCost } from "@/lib/orders/laborEconomics";
import { AzioniLavorazioni } from "./AzioniLavorazioni";
import { CercaSezione } from "./SezioneCommessa";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { nuoviIncarichiDiretti, ambitiOperativi, giorniPrevisti, previsionalePersone, type AmbitoLavoro } from "@/lib/orders/previsionaleLavoro";
import { useCostiOrariPrevisione, useDipendentiDeiProfili } from "@/hooks/useAssignmentHourlyCost";
import type { CalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import type { ExecutorOption } from "@/hooks/useOrderWorkPhases";
import { dateLavorative, ripartisciMicroOre, validaRipartizione, type PianoPrevisto } from "@/lib/orders/previsionaleSalvato";
import type { Squadra } from "@/hooks/useOperai";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export interface PianoAssegnazione {
  ambiti: AmbitoLavoro[];
  persone: string[];
  squadre: string[];
  periodo: { dal: string; al: string } | null;
  ore: number[];
  personeConTariffa: Set<string>;
  diretti: ReturnType<typeof nuoviIncarichiDiretti>["righe"];
}

export interface PassaggioPiano {
  nome: string;
  esegui: () => Promise<unknown>;
  compatibilita?: PassaggioPiano[];
}

export type BozzaMensile = { persone:string[]; squadre:string[]; dal:string; al:string; ore:string };
export interface InputPrevisione {
  ambiti: AmbitoLavoro[];
  persone: string[];
  squadre: string[];
  dal: string;
  al: string;
  oreGiorno: number;
  microOrePerAmbito: number[];
  eccezioni?: Eccezioni;
}

interface VerificaDisponibilita {
  chiaveDisponibilita?: readonly unknown[];
  disponibilita?: (dati: { persone: string[]; dal: string; al: string }) => Promise<DisponibilitaCantiere>;
}

/** Un passo della compilazione: numero (o spunta quando è fatto), cosa si fa, e a destra a che punto è. */
function Passo({ numero, titolo, nota, fatto, manca, children }: {
  numero: number; titolo: string; nota?: ReactNode; fatto?: boolean; manca?: boolean; children: ReactNode;
}) {
  return <div className="passo-lavoro space-y-2.5 p-3" data-fatto={fatto || undefined}>
    <div className="flex items-center gap-2">
      <span className="passo-lavoro-numero" aria-hidden="true">{fatto ? <Check className="size-3" strokeWidth={3} /> : numero}</span>
      <h4 className="text-[13px] font-semibold">{titolo}</h4>
      {nota && <span className={cn("ml-auto text-right text-xs", manca ? "font-medium text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>{nota}</span>}
    </div>
    <div className="space-y-2.5 sm:pl-7">{children}</div>
  </div>;
}

/** Una persona o una squadra da spuntare: la riga intera si tocca, e quella scelta si vede. */
function Scelta({ nome, dettaglio, scelta, bloccata, onCambia }: {
  nome: string; dettaglio?: ReactNode; scelta: boolean; bloccata: boolean; onCambia: (si: boolean) => void;
}) {
  return <label className={cn("flex min-h-8 items-center gap-2 rounded-md px-2 text-[13px] max-sm:min-h-11",
    bloccata ? "text-muted-foreground" : "cursor-pointer", scelta && !bloccata ? "bg-orange-50 font-medium dark:bg-orange-500/15" : !bloccata && "hover:bg-muted")}>
    <Checkbox checked={scelta} disabled={bloccata} onCheckedChange={(si) => onCambia(si === true)} />
    <span className="min-w-0 flex-1 truncate" title={nome}>{nome}</span>
    {dettaglio && <span className="shrink-0 text-xs font-normal text-muted-foreground">{dettaglio}</span>}
  </label>;
}

export function PianificaAssegnazione({ senzaTitolo, verifica, ambiti, persone, squadre, calendario, puoPersone, puoSquadre, puoDate, puoVoci, doveAssegnato, onPassaggi, onOccupato, previsionale, proposta, bozza, pianificaMese }: {
  /** Il titolo lo scrive già chi lo contiene. */
  senzaTitolo?: boolean;
  bozza?: BozzaMensile;
  pianificaMese?: (b:BozzaMensile) => void;
  ambiti: AmbitoLavoro[];
  persone: ExecutorOption[];
  squadre: Squadra[];
  calendario: Pick<CalendarioCantiere, "lavorativo" | "sabato">;
  puoPersone: boolean;
  puoSquadre: boolean;
  puoDate: boolean;
  puoVoci: boolean;
  doveAssegnato?: (id: string, tipo: "persona" | "squadra", ambiti: readonly AmbitoLavoro[]) => number;
  onPassaggi?: (piano: PianoAssegnazione) => PassaggioPiano[];
  proposta?: PropostaCommessaMappa;
  verifica?: VerificaDisponibilita;
  previsionale?: VerificaDisponibilita & {
    salvato?: PianoPrevisto;
    modificaSingola?: boolean;
    quoteSalvate?: Record<string, number>;
    salva: (dati: InputPrevisione, operazione: string) => Promise<void>;
  };
  onOccupato: (si: boolean) => void;
}) {
  const t = useT();
  const controllo = previsionale ?? verifica;
  const bersagli = ambitiOperativi(ambiti);
  const iniziale = bersagli.length === 1 ? bersagli[0] : undefined;
  const salvato = previsionale?.salvato;
  const [variazioniOre, impostaOre] = useState<Eccezioni>(salvato?.eccezioni ?? {});
  const [erroreOre, segnalaOre] = useState(false);
  const [dal, setDal] = useState(salvato?.dal ?? bozza?.dal ?? iniziale?.dal ?? "");
  const [al, setAl] = useState(salvato?.al ?? bozza?.al ?? iniziale?.al ?? "");
  const totaliSalvate = previsionale?.quoteSalvate
    ? Object.values(previsionale.quoteSalvate).reduce((totale, n) => totale + n, 0)
    : salvato?.microOreGiorno;
  const [oreGiorno, setOreGiorno] = useState(totaliSalvate ? String(totaliSalvate / 1e6).replace(".", ",") : bozza?.ore ?? "8");
  const [quoteScritte, setQuoteScritte] = useState<Record<string, string>>(() => Object.fromEntries(
    Object.entries(previsionale?.quoteSalvate ?? {}).map(([id, ore]) => [id, String(ore / 1e6).replace(".", ",")]),
  ));
  const idPersonaProposta = proposta?.tipo === "operai" && puoPersone ? persone.find(p => p.campoUserId === proposta.id)?.id : undefined;
  const idSquadraProposta = proposta?.tipo === "squadre" && puoSquadre ? squadre.find(s => s.id === proposta.id)?.id : undefined;
  const [cerca, setCerca] = useState("");
  const [scelte, setScelte] = useState<string[]>(salvato?.persone ?? bozza?.persone ?? (idPersonaProposta ? [idPersonaProposta] : []));
  const [team, setTeam] = useState<string[]>(salvato?.squadre.map((s) => s.id) ?? bozza?.squadre ?? (idSquadraProposta ? [idSquadraProposta] : []));
  const [salvaDate, setSalvaDate] = useState(false);
  const [inCorso, setInCorso] = useState(false);
  const [esito, setEsito] = useState("");
  const [inRipresa, setInRipresa] = useState(false);
  const pianoInCorso = useRef<{ passaggi: PassaggioPiano[]; indice: number } | null>(null);
  const lock = useRef(false);
  const attivo = useRef(false);
  useEffect(() => { attivo.current = true; return () => { attivo.current = false; }; }, []);

  const su = (id: string, tipo: "persona" | "squadra") => doveAssegnato?.(id, tipo, bersagli) ?? 0;
  const giaSuTutte = (id: string, tipo: "persona" | "squadra") => bersagli.length > 0 && su(id, tipo) >= bersagli.length;
  const squadreScelte = squadre.filter((s) => puoSquadre && team.includes(s.id) && !giaSuTutte(s.id, "squadra"));
  const profili = squadreScelte.flatMap((s) => s.componenti);
  const legami = useDipendentiDeiProfili(profili.map((p) => p.id));
  const idDipendente = (id: string) => legami.data?.get(id) ?? (controllo?.disponibilita ? `hr:${id}` : id);
  const componenti = new Set(profili.map((p) => idDipendente(p.id)));
  const personeScelte = scelte.filter((id) => puoPersone && persone.some(p => p.id === id) && !componenti.has(id) && !giaSuTutte(id, "persona"));
  const verificaSquadra = profili.length > 0 && (legami.isLoading || legami.isError);
  const partecipanti = [...new Set([...componenti, ...personeScelte])];
  const tariffe = useCostiOrariPrevisione(partecipanti.filter((id) => !id.startsWith("hr:")));
  const nomi = new Map<string, string>(profili.map((p) => [idDipendente(p.id), `${p.nome} ${p.cognome}`] as const));
  for (const p of persone) nomi.set(p.id, p.label);
  const caricaTariffe = (partecipanti.some((id) => !id.startsWith("hr:")) && tariffe.isPending) || (profili.length > 0 && legami.isLoading);
  const parziali = personeScelte.some((id) => su(id, "persona") > 0) || squadreScelte.some((s) => su(s.id, "squadra") > 0);
  const periodo = dal && al ? { dal, al } : null;
  const giorni = periodo ? giorniPrevisti(dal, al, calendario.lavorativo) : null;
  const ore = parseAssignmentAmount(oreGiorno, previsionale ? 6 : 2);
  const valido = !periodo || (giorni !== null && giorni > 0 && ore !== null && ore > 0 && ore <= 24);
  const oreTotali = valido && giorni && ore ? giorni * ore : 0;
  const previsione = previsionalePersone(partecipanti.map((id) => ({ id, tariffa: tariffe.data?.get(id) ?? null })), oreTotali, bersagli.length);
  const quoteBase = ripartisciMicroOre(ore ?? 0, bersagli.length);
  const quote = bersagli.map(({ id }, i) => {
    const testo = quoteScritte[id];
    if (testo === undefined) return quoteBase[i];
    const n = parseAssignmentAmount(testo, 6);
    return n != null ? Math.round(n * 1e6) : -1;
  });
  const quoteValide = !!ore && validaRipartizione(quote, ore, bersagli.length);
  const sommaQuote = quote.reduce((totale, n) => totale + Math.max(n, 0), 0) / 1e6;
  const giorniDiLavoro = controllo && periodo && (giorni ?? 0) > 0 && (giorniPrevisti(dal, al, () => true) ?? Infinity) <= 366
    ? dateLavorative(dal, al, calendario.lavorativo) : [];
  const base = Math.round((ore ?? 0)*1e6);
  const singola = !!previsionale && bersagli.length === 1;
  const eccezioni = singola ? eccezioniAttive(giorniDiLavoro, partecipanti, base, variazioniOre) : undefined;
  const totali = partecipanti.map(id => giorniPersona(giorniDiLavoro, base, eccezioni, id));
  const vuota = !!eccezioni && totali.some(v => !v);
  const costoRipartito = previsionale && giorni && quoteValide ? partecipanti.reduce((totale, id) => {
    const tariffa = tariffe.data?.get(id);
    if (eccezioni) return totale + Math.round((plannedLaborCost(giorniPersona(giorniDiLavoro,base,eccezioni,id)/1e6, tariffa) ?? 0)*100);
    return totale + quote.reduce((somma, q) => somma + Math.round((plannedLaborCost(q / 1e6 * giorni, tariffa) ?? 0) * 100), 0);
  }, 0) / 100 : null;
  const senzaSottofase = !previsionale && bersagli.some((a) => a.voceId && !a.sottofaseId);
  const haVoci = bersagli.some((a) => !!a.sottofaseId);
  const haFasi = bersagli.some((a) => a.faseId && !a.sottofaseId && !a.voceId);
  const mostraDateFase = !previsionale && puoDate && (haVoci || haFasi);
  const puoCalcolare = !previsionale || (!!periodo && valido && giorniDiLavoro.length > 0 && quoteValide && bersagli.every((a) => !!a.faseId));
  const operazionePrevista = useRef<{ chiave: string; id: string } | null>(null);
  const filtro = cerca.trim().toLocaleLowerCase("it");
  const visibile = (nome: string) => nome.toLocaleLowerCase("it").includes(filtro);

  const periodoModificato = dal !== (iniziale?.dal ?? "") || al !== (iniziale?.al ?? "");
  const dateParziali = (!!dal !== !!al) && (periodoModificato || salvaDate || !!previsionale || bersagli.some(a => !a.faseId));
  const mancanoDate = dateParziali || ((salvaDate || !!previsionale) && !periodo);
  const risorse = [
    ...personeScelte.map(id => ({ nome: nomi.get(id), presenti: su(id, "persona") })),
    ...squadreScelte.map(s => ({ nome: s.nome, presenti: su(s.id, "squadra") })),
  ];
  const presenti = risorse.reduce((n, r) => n + r.presenti, 0);
  const diretti = nuoviIncarichiDiretti(bersagli, previsionale ? [] : personeScelte, previsione.ripartizione,
    tariffe.allowed && !tariffe.isError ? tariffe.data : undefined,
    (id, ambito) => !!doveAssegnato?.(id, "persona", [ambito]));
  const nuovi = bersagli.length * risorse.length - presenti;
  const variazioni = !previsionale && salvaDate && periodo && valido
    ? bersagli.filter(a => a.faseId && (a.dal !== dal || a.al !== al)) : [];
  const sostituzioni = variazioni.filter(a => a.dal || a.al);
  const erroreTariffe = oreTotali > 0 && tariffe.allowed && tariffe.isError &&
    (!!previsionale || (personeScelte.length > 0 && bersagli.some(a => !a.sottofaseId)));
  const bloccato = erroreOre || vuota || previsionale?.modificaSingola || erroreTariffe || !bersagli.length || senzaSottofase || (!previsionale && haVoci && !puoVoci)
    || !puoCalcolare || !valido || mancanoDate || verificaSquadra
    || (!personeScelte.length && !squadreScelte.length && !variazioni.length)
    || (!!oreTotali && tariffe.allowed && caricaTariffe);

  const nessunaScelta = !personeScelte.length && !squadreScelte.length;
  // Il pulsante spento senza un perché fa cercare a caso: accanto c'è sempre la prima cosa che manca.
  const manca = inCorso || inRipresa || !bloccato ? ""
    : previsionale?.modificaSingola ? t("Modifica una lavorazione alla volta per conservare i calendari personalizzati")
    : erroreOre ? t("Correggi le ore del mese")
    : vuota ? t("Assegna almeno un’ora o una frazione a ciascuna persona nel periodo")
    : !bersagli.length ? t("Spunta almeno una lavorazione")
    : senzaSottofase ? t("Crea prima la sottofase della voce")
    : !previsionale && haVoci && !puoVoci ? t("Sottofasi non disponibili")
    : nessunaScelta && !variazioni.length ? t("Scegli almeno una persona o una squadra")
    : verificaSquadra ? t("Squadra da verificare")
    : mancanoDate ? t("Manca una data")
    : !valido ? t("Controlla date e ore")
    : previsionale && !quoteValide ? t("Completa la ripartizione delle ore")
    : !puoCalcolare ? t("Controlla date e ore")
    : erroreTariffe ? t("Tariffe da ricaricare") : t("Calcolo…");

  const salva = async () => {
    if (lock.current || (!pianoInCorso.current && bloccato)) return;
    lock.current = true;
    setInCorso(true);
    onOccupato(true);
    let ancoraDaFare = false;
    try {
      if (previsionale && ore && periodo) {
        const dati = { ambiti: bersagli, persone: personeScelte, squadre: squadreScelte.map((s) => s.id), ...periodo, oreGiorno: ore, microOrePerAmbito: quote, ...(eccezioni ? { eccezioni } : {}) };
        const chiave = JSON.stringify(dati);
        if (operazionePrevista.current?.chiave !== chiave) operazionePrevista.current = { chiave, id: crypto.randomUUID() };
        await previsionale.salva(dati, operazionePrevista.current.id);
        operazionePrevista.current = null;
        setEsito("");
        toast.success(t("Previsionale salvato"));
        return;
      }
      if (!pianoInCorso.current) {
        const passaggi = onPassaggi?.({
          ambiti: bersagli,
          persone: personeScelte,
          squadre: squadreScelte.map((s) => s.id),
          periodo: salvaDate || bersagli.some((a) => !a.faseId) ? periodo : null,
          ore: previsione.ripartizione,
          diretti: diretti.righe,
          personeConTariffa: new Set(tariffe.allowed && oreTotali > 0 ? personeScelte.filter((id) => tariffe.data?.get(id) != null) : []),
        });
        if (!passaggi?.length) throw new Error(t("Le date e le assegnazioni selezionate sono già registrate."));
        pianoInCorso.current = { passaggi, indice: 0 };
      }
      const piano = pianoInCorso.current;
      while (piano.indice < piano.passaggi.length) {
        if (!attivo.current) return;
        const passo = piano.passaggi[piano.indice];
        const esito = await passo.esegui();
        if (passo.compatibilita && esito === false) {
          piano.passaggi = passo.compatibilita;
          ancoraDaFare = true;
          setEsito(t("Salvataggio unico non disponibile. Nessuna modifica effettuata. Puoi procedere in più passaggi oppure interrompere."));
          return;
        }
        piano.indice++;
      }
      if (!attivo.current) return;
      pianoInCorso.current = null;
      setEsito("");
      setScelte([]);
      setTeam([]);
      setSalvaDate(false);
      toast.success(t("Pianificazione salvata"), { id: "assegna-fasi" });
    } catch (e) {
      if (!attivo.current) return;
      const dettaglio = e instanceof Error ? e.message : (e as { message?: string })?.message ?? t("Errore durante il salvataggio.");
      const rimasto = pianoInCorso.current;
      if (rimasto?.passaggi[rimasto.indice]?.compatibilita && (e as { code?: string })?.code === "PT409") {
        pianoInCorso.current = null;
        setEsito(dettaglio);
        return;
      }
      ancoraDaFare = !!rimasto;
      setEsito(rimasto ? t("{fatte} di {totale} operazioni confermate. Da completare: {nome}. {dettaglio}", { fatte: rimasto.indice, totale: rimasto.passaggi.length, nome: rimasto.passaggi[rimasto.indice].nome, dettaglio }) : dettaglio);
    } finally {
      lock.current = false;
      if (attivo.current) {
        setInCorso(false);
        setInRipresa(ancoraDaFare);
        onOccupato(ancoraDaFare);
      }
    }
  };


  const quanti = personeScelte.length + squadreScelte.length;
  const nomiVisibili = persone.filter((p) => visibile(p.label));
  const squadreVisibili = squadre.filter((s) => visibile(s.nome));
  const elenco = "piano-elenco max-h-52 overflow-y-auto overscroll-contain rounded-lg border p-1";
  const avviso = "text-xs font-medium text-orange-800 dark:text-orange-300";
  return (
    <section aria-label={t("Pianifica assegnazione")} className="space-y-3">
      {!senzaTitolo && <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="text-sm font-semibold">{previsionale ? salvato ? t("Modifica previsione") : t("Nuova previsione") : t("Nuova assegnazione")}</h4>
        <p className="max-w-full truncate text-xs text-muted-foreground" title={iniziale?.nome}>
          {iniziale?.nome ?? (bersagli.length ? t("{n} lavorazioni selezionate", { n: bersagli.length }) : t("Seleziona almeno una lavorazione."))}
        </p>
      </div>}
      {proposta && <div className="rounded-xl border px-3 py-2 text-xs">
        <p className="font-medium">{t("Proposta dalla mappa · {nome} · {giorno} · {inizio}–{fine}", { nome: proposta.nome, giorno: proposta.giorno.split("-").reverse().join("/"), inizio: proposta.inizio, fine: proposta.fine })}</p>
        <p className="text-muted-foreground">{idPersonaProposta || idSquadraProposta
          ? t("Verifica le lavorazioni, il periodo e le ore prima di confermare.")
          : t("La risorsa non è disponibile tra le scelte di questa commessa.")}</p>
      </div>}
      {senzaSottofase && <p role="status" className={avviso}>{t("Per assegnare questa voce agli operai, crea la sottofase dal suo riepilogo oppure seleziona la fase.")}</p>}
      {!previsionale && haVoci && !puoVoci && <p role="status" className={avviso}>{t("Le assegnazioni sulle sottofasi non sono disponibili per questa commessa.")}</p>}
      {/* Con lo spazio che c'è: a sinistra chi lavora, a destra periodo, ore e costo, senza dover scorrere. */}
      <div className="piano-contenitore">
      <div className="piano-assegnazione rounded-xl border">
      <fieldset disabled={inCorso || inRipresa} className="min-w-0">
        <Passo numero={1} titolo={t("Chi ci lavora")} fatto={quanti > 0} manca={!quanti && !variazioni.length}
          nota={quanti === 0 ? t("Spunta persone o squadre") : quanti === 1 ? t("1 scelto") : t("{n} scelti", { n: quanti })}>
          {persone.length + squadre.length > 6 || cerca
            ? <CercaSezione valore={cerca} onCambia={setCerca} etichetta={t("Cerca operai e squadre")} suggerimento={t("Cerca operai e squadre")} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {puoPersone && <div className="min-w-0 space-y-1">
              <h5 className="text-xs font-medium text-muted-foreground">{t("Operai")}</h5>
              <div className={elenco}>
                {nomiVisibili.map((p) => <Scelta key={p.id} nome={p.label} scelta={componenti.has(p.id) || scelte.includes(p.id)}
                  bloccata={componenti.has(p.id) || giaSuTutte(p.id, "persona") || inCorso || inRipresa}
                  dettaglio={componenti.has(p.id) ? t("in squadra") : su(p.id, "persona") > 0 ? `${t("già assegnato")}${bersagli.length > 1 ? ` · ${su(p.id, "persona")}/${bersagli.length}` : ""}` : undefined}
                  onCambia={(si) => setScelte((prima) => si ? [...prima, p.id] : prima.filter((id) => id !== p.id))} />)}
                {!nomiVisibili.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("Nessun operaio.")}</p>}
              </div>
            </div>}
            {puoSquadre && <div className="min-w-0 space-y-1">
              <h5 className="text-xs font-medium text-muted-foreground">{t("Squadre interne")}</h5>
              <div className={elenco}>
                {squadreVisibili.map((s) => <Scelta key={s.id} nome={s.nome} scelta={team.includes(s.id)}
                  bloccata={giaSuTutte(s.id, "squadra") || inCorso || inRipresa}
                  dettaglio={su(s.id, "squadra") > 0 ? `${t("già assegnata")}${bersagli.length > 1 ? ` · ${su(s.id, "squadra")}/${bersagli.length}` : ""}`
                    : s.componenti.length === 0 ? <span className="text-orange-800 dark:text-orange-300">{t("senza persone")}</span>
                    : s.componenti.length === 1 ? t("1 persona") : t("{n} persone", { n: s.componenti.length })}
                  onCambia={(si) => setTeam((prima) => si ? [...prima, s.id] : prima.filter((id) => id !== s.id))} />)}
                {!squadreVisibili.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("Nessuna squadra.")}</p>}
              </div>
            </div>}
          </div>
        </Passo>
        <Passo numero={2} titolo={t("Periodo previsto")} fatto={!!periodo && valido && !mancanoDate} manca={mancanoDate || (!!periodo && !valido)}
          nota={mancanoDate ? t("Manca una data") : periodo ? giorni ? t(giorni === 1 ? "1 giorno di lavoro" : "{n} giorni di lavoro", { n: giorni }) : undefined : t("Facoltativo")}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 space-y-1 text-xs text-muted-foreground max-sm:flex-[1_1_40%]">{t("Dal")}<Input aria-label={t("Dal")} className="w-full min-w-0 text-foreground sm:w-40" type="date" value={dal} onChange={(e) => setDal(e.target.value)} /></label>
            <label className="min-w-0 space-y-1 text-xs text-muted-foreground max-sm:flex-[1_1_40%]">{t("Al")}<Input aria-label={t("Al")} className="w-full min-w-0 text-foreground sm:w-40" type="date" min={dal || undefined} value={al} onChange={(e) => setAl(e.target.value)} /></label>
            <label className="space-y-1 text-xs text-muted-foreground max-sm:basis-full">{t("Ore al giorno per persona")}<Input className="text-foreground sm:w-28" inputMode="decimal" value={oreGiorno} onChange={(e) => { setOreGiorno(e.target.value); setQuoteScritte({}); }} /></label>
            <p className="min-w-0 basis-56 text-xs text-muted-foreground sm:flex-1 sm:pb-2">{calendario.sabato ? t("Calendario di cantiere · sabato incluso · festività escluse") : t("Calendario di cantiere · lunedì–venerdì · festività escluse")}</p>
          </div>
          {pianificaMese && !inRipresa && !inCorso && <Button type="button" variant="outline" size="sm"
            onClick={()=>pianificaMese({persone:personeScelte,squadre:team,dal,al,ore:oreGiorno})}>{t("Pianifica manodopera per mese")}</Button>}
          {singola && giorniDiLavoro.length > 0 && partecipanti.length > 0 && valido && <OreMensili
            giorni={giorniDiLavoro} persone={partecipanti} nomi={nomi} base={base} tariffe={tariffe.allowed ? tariffe.data : undefined}
            valori={variazioniOre} cambia={impostaOre} segnala={segnalaOre} />}
          {mostraDateFase && <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px]">
            <Checkbox checked={salvaDate} disabled={inCorso || inRipresa} onCheckedChange={(si) => setSalvaDate(si === true)} />{t("Applica il periodo alle lavorazioni selezionate")}
          </label>}
          {mancanoDate && <p role="status" className={avviso}>{t("Completa la data di inizio e quella di fine.")}</p>}
          {periodo && !valido && <p role="alert" className="text-xs font-medium text-destructive">{t("Controlla le date. Serve almeno un giorno lavorativo e un numero di ore maggiore di 0 e fino a 24.")}</p>}
          {controllo && periodo && (giorni ?? 0) > 0 && !giorniDiLavoro.length && <p role="alert" className="text-xs font-medium text-destructive">{t("Scegli un periodo di massimo 366 giorni.")}</p>}
          {periodo && periodoModificato && mostraDateFase && !salvaDate && <p role="status" className={avviso}>
            {t("Le date servono per stimare le ore. Seleziona “Applica il periodo” per cambiare le date delle lavorazioni.")}
          </p>}
          {verifica?.disponibilita && !previsionale && !dal && !al && partecipanti.length > 0 &&
            <p className="text-xs text-muted-foreground">{t("Imposta il periodo per verificare gli impegni negli altri cantieri.")}</p>}
          {previsionale && bersagli.length > 1 && <section className="space-y-1 rounded-lg border px-3 py-2" aria-label={t("Ripartizione delle ore")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-semibold">{t("Ripartizione delle ore")}</h5>
              <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setQuoteScritte({})}>{t("Dividi in parti uguali")}</Button>
            </div>
            <div className="divide-y">
              {bersagli.map((a, i) => <label key={a.id} className="flex items-center justify-between gap-2 py-1 text-[13px]">
                <span className="min-w-0 truncate" title={a.nome}>{a.nome}</span>
                <span className="flex shrink-0 items-center gap-1">
                  <Input className="h-8 w-24 text-right" inputMode="decimal" aria-label={t("Ore giornaliere per {nome}", { nome: a.nome })}
                    value={quoteScritte[a.id] ?? String(quoteBase[i] / 1e6).replace(".", ",")}
                    onChange={(e) => setQuoteScritte((prima) => ({ ...prima, [a.id]: e.target.value }))} /> h
                </span>
              </label>)}
            </div>
            <p className={cn("text-xs", quoteValide ? "text-muted-foreground" : "font-medium text-destructive")} aria-live="polite">
              {t("{somma} di {totale} h/giorno per persona.", { somma: sommaQuote.toLocaleString(intlCampo(), { maximumFractionDigits: 6 }), totale: ore?.toLocaleString(intlCampo(), { maximumFractionDigits: 6 }) ?? "—" })}
              {!quoteValide && ` ${t("Assegna una quota positiva a ogni lavorazione e completa il totale.")}`}
            </p>
          </section>}
        </Passo>
      </fieldset>
      <Passo numero={3} titolo={previsionale ? t("Manodopera prevista") : t("Prima di salvare")} fatto={!manca && !bloccato}
        nota={tariffe.allowed && periodo && valido && partecipanti.length > 0
          ? <strong className="text-sm tabular-nums text-foreground">{caricaTariffe ? t("Calcolo…") : previsione.mancanti || tariffe.isError || (previsionale && !quoteValide) ? t("Da completare") : formatCurrency(costoRipartito ?? previsione.costo)}</strong> : undefined}>
        {profili.length > 0 && legami.isLoading && <p role="status" className="text-xs text-muted-foreground">{t("Verifica dei componenti della squadra…")}</p>}
        {profili.length > 0 && legami.isError && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-xs font-medium text-destructive">{t("Impossibile verificare tutti i componenti della squadra.")}
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void legami.refetch()}>{t("Riprova")}</Button>
          </div>
        )}
        {partecipanti.length === 0 && !risorse.length && !salvaDate && <p className="text-xs text-muted-foreground">{t("Scegli chi ci lavora: qui leggi cosa viene salvato, le ore e il costo.")}</p>}
        {!previsionale && !inRipresa && !inCorso && bersagli.length > 0 && (risorse.length > 0 || salvaDate) && (
          <section aria-label={t("Riepilogo assegnazione")} className="space-y-1 text-[13px]">
            {risorse.length > 0 && <>
              <p className="break-words font-medium">{risorse.map(r => r.nome).join(" · ")}</p>
              <p className="text-xs text-muted-foreground">{t("Nuovi incarichi {n} · Già presenti {gia}", { n: nuovi, gia: presenti })}</p>
            </>}
            {bersagli.length === 1 ? <p>{t("Destinazione · {nome}", { nome: bersagli[0].nome })}</p> :
              <details>
                <summary className="cursor-pointer font-medium">{t("Lavorazioni selezionate ({n})", { n: bersagli.length })}</summary>
                <ul className="mt-1 max-h-36 list-disc overflow-auto pl-5">{bersagli.map(a => <li key={a.id}>{a.nome}</li>)}</ul>
              </details>}
            {variazioni.length > 0 && <p>{t("Periodi da aggiornare {n}", { n: variazioni.length })}</p>}
            {sostituzioni.length > 0 && <details className="text-orange-800 dark:text-orange-300">
              <summary className="cursor-pointer">{t("Date esistenti da sostituire ({n})", { n: sostituzioni.length })}</summary>
              {sostituzioni.map(a => <p key={a.id}>{a.nome} · {a.dal || "—"} – {a.al || "—"}</p>)}
            </details>}
            {tariffe.allowed && periodo && valido && !caricaTariffe && !erroreTariffe && diretti.righe.length > 0 && <>
              {diretti.senzaStima < diretti.righe.length && <p className="font-medium tabular-nums">
                {t("Nuovi incarichi individuali con tariffa · {ore} h · {costo} stimati", {
                  ore: diretti.ore.toLocaleString(intlCampo(), { maximumFractionDigits: 6 }), costo: formatCurrency(diretti.costo),
                })}
              </p>}
              {diretti.senzaStima > 0 && <p className={avviso}>{t("Incarichi senza stima ({n}). Verrà registrata solo l’assegnazione. Verifica le tariffe e le ore.", { n: diretti.senzaStima })}</p>}
              {parziali && <p className="text-xs">{t("Gli incarichi esistenti conservano ore e costi. Le loro quote non vengono ridistribuite.")}</p>}
            </>}
            {haVoci && risorse.length > 0 && <p className="text-xs text-muted-foreground">{t("Sulle singole voci si registra chi lavora. Costi e accessi della fase restano invariati.")}</p>}
          </section>
        )}
        {periodo && valido && partecipanti.length > 0 && (
          <div className="space-y-1 text-xs text-muted-foreground" aria-live="polite">
            <p className="tabular-nums">{!previsionale && <><span className="font-medium text-foreground">{t("Stima dell’intera selezione")}</span> · </>}{eccezioni ? t("Calendario personalizzato · {ore} h totali", {ore: (totali.reduce((s,n)=>s+n,0)/1e6).toLocaleString(intlCampo())}) : t(partecipanti.length === 1 ? "1 persona × {giorni} gg × {ore} h · {totale} h totali" : "{persone} persone × {giorni} gg × {ore} h · {totale} h totali", { persone: partecipanti.length, giorni, ore, totale: (partecipanti.length * oreTotali).toLocaleString(intlCampo()) })}</p>
            {!previsionale && bersagli.length > 1 && <p>{t("Le ore di ciascuna persona sono ripartite tra {n} lavorazioni.", { n: bersagli.length })}</p>}
            {tariffe.allowed && !caricaTariffe && previsione.mancanti > 0 && <p className={avviso}>{t("Tariffa da verificare per {n} persone.", { n: previsione.mancanti })}</p>}
            {parziali && <p>{t("La stima riguarda l’intero periodo. Il salvataggio aggiunge solo le assegnazioni mancanti.")}</p>}
            {tariffe.allowed && tariffe.data && <details>
              <summary className="cursor-pointer font-medium text-primary">{t("Tariffe orarie considerate")}</summary>
              <ul className="mt-1 max-w-sm space-y-1">
                {partecipanti.map((id) => <li key={id} className="flex justify-between gap-2">
                  <span>{nomi.get(id) ?? t("Operaio")}</span>
                  <span className="tabular-nums">{tariffe.data.get(id) == null ? t("Da impostare") : `${formatCurrency(tariffe.data.get(id)!)} / h`}</span>
                </li>)}
              </ul>
            </details>}
            {previsionale ? <p>{t("Il salvataggio registra date, ore e tariffe per le lavorazioni selezionate.")}</p>
              : tariffe.allowed && (squadreScelte.length > 0 || haVoci) && <p>{t("Apri Previsionale per salvare la stima di squadre e singole voci.")}</p>}
          </div>
        )}
        {erroreTariffe && <p role="alert" className="text-xs font-medium text-destructive">{t("Tariffe non disponibili. Riprova il calcolo prima di salvare.")}</p>}
        {tariffe.allowed && tariffe.isError && <Button size="sm" variant="outline" className="h-8" onClick={() => void tariffe.refetch()}>{t("Riprova a leggere i costi orari")}</Button>}
        {controllo?.disponibilita && controllo.chiaveDisponibilita && !!giorniDiLavoro.length && !!partecipanti.length && !legami.isLoading && !legami.isError && (
          <DisponibilitaOperai chiave={controllo.chiaveDisponibilita} leggi={controllo.disponibilita} persone={partecipanti}
            nomi={nomi} eccezioni={eccezioni} giorni={giorniDiLavoro} dal={dal} al={al} ore={ore ?? 0} />
        )}
      </Passo>
      </div>
      </div>
      {esito && <p role="alert" className="rounded-xl border border-orange-200 px-3 py-2 text-[13px] font-medium text-orange-800 dark:border-orange-500/40 dark:text-orange-300">{esito}</p>}
      <AzioniLavorazioni><div className="flex flex-wrap items-center justify-end gap-2">
        {manca && <span data-motivo="" className={cn(avviso, "text-right")}>{manca}</span>}
        {inRipresa && !inCorso && <Button variant="outline" className="h-8" onClick={() => { pianoInCorso.current = null; setInRipresa(false); onOccupato(false); setEsito(t("Le operazioni già confermate restano salvate.")); }}>{t("Interrompi")}</Button>}
        <Button type="button" className="h-8" disabled={inCorso || (!inRipresa && bloccato)} onClick={() => void salva()}>
          {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {previsionale ? t("Salva previsionale") : inRipresa ? t("Completa il salvataggio")
            : salvaDate && !personeScelte.length && !squadreScelte.length ? t("Salva periodo") : t("Salva assegnazione")}
        </Button>
      </div></AzioniLavorazioni>
    </section>
  );
}
