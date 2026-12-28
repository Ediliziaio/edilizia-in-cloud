/**
 * «Avanzamento del giorno»: la griglia delle lavorazioni dentro un documento del giorno
 * (lotto 3 e 4 del modello, 28/11/2026; dal 25/12 si filtra per In corso, Tutte, Compilate).
 *
 * È la stessa griglia della bozza del verbale SAL (`SalDraftPhases`): ricerca e filtri in cima,
 * tabella scorribile per fase, le colonne «Quantità a oggi», «% a oggi», «Contrattuale €»,
 * «Eseguito €» e le voci che si aprono per fase. Le classi e il foglio di stile sono gli stessi
 * (`fasi-griglia.css`, importato qui: prima stava solo nel foglio del verbale e la griglia del
 * rendiconto si vedeva impaginata o nuda a seconda di che cosa era stato aperto prima).
 *
 * Quello che cambia rispetto al verbale è che qui si scrive **oggi**, non il cumulato: la colonna
 * «Oggi» è l'unica che si scrive, e «Quantità a oggi», «% a oggi» e «Residuo» sono il conto che ne
 * viene. Una fase divisa in lavorazioni si misura sulle lavorazioni, a quantità; una fase senza
 * lavorazioni si misura da sé, a percentuale — e lo dice.
 *
 * Gli importi non arrivano dalla funzione che dà le lavorazioni (che è senza soldi di proposito, la
 * usa anche chi non ha «Venduto e importi»): arrivano dalle viste che li danno a chi ne ha il
 * diritto, e dove non ci sono le due colonne dei soldi dicono «—».
 *
 * Il documento deve esistere (il movimento si appoggia al suo id): su un rendiconto nuovo la
 * sezione chiede di salvarlo prima, invece di far scrivere numeri che andrebbero perduti.
 */
import { Fragment, type ReactNode, useMemo, useState } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Loader2, Save, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import {
  anteprimaAOggi, chiaveLavorazione, dichiaratoAltrove, eseguitoAllaPercentuale, leggiImportiLavorazioni,
  leggiLavorazioniDelGiorno, percentualeEsatta, residuoAOggi, righeDaSalvare, salvaAvanzamentoDelGiorno,
  valoreDelGiorno,
  type LavorazioneDelGiorno, type OrigineAvanzamento,
} from "@/lib/rendiconti/avanzamentoDelGiorno";
import "./fasi-griglia.css";

const CLASSE_COLONNA: Record<string, string> = {
  nome: "sal-col-name", oggi: "sal-col-quantity", qta: "sal-col-quantity", pct: "sal-col-progress",
  residuo: "sal-col-quantity", contrattuale: "sal-col-money", eseguito: "sal-col-money",
};

const quantita = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(intlCampo(), { maximumFractionDigits: 3 });
const soldi = (n: number | null | undefined) => (n == null ? "—" : formatCurrency(n));

type Vista = "corso" | "tutte" | "compilate";
/** Oltre queste righe si parte da quelle in corso: un computo lungo non si scorre tutto per scrivere un numero. */
const RIGHE_TUTTE = 40;

interface Props {
  orderId: string;
  /** Il documento che dichiara: null finché non è salvato. */
  documentoId: string | null;
  data: string;
  origine: OrigineAvanzamento;
  puoModificare: boolean;
  /** Il documento è chiuso (rendiconto confermato): si legge, non si scrive. */
  chiuso?: boolean;
  /**
   * Quantità di questo documento già contate per un'altra strada, per sottofase. L'approvazione di un
   * rapportino aggiunge le sue quantità direttamente alle lavorazioni non ancora nel registro: la griglia
   * mostrava «Oggi» vuoto e chi lo riempiva le contava due volte.
   */
  giaContate?: ReadonlyMap<string, number>;
}

const DOVE: Record<string, string> = {
  rapportino: "il rapportino", rendiconto: "il rendiconto", ufficio: "l'ufficio", campo: "l'app di campo",
};

/** La barra: quanto è fatto di questa lavorazione, a colpo d'occhio. */
function Barra({ percentuale }: { percentuale: number }) {
  return (
    <span className="sal-progress-bar" data-finita={percentuale >= 100} aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, percentuale))}%` }} />
    </span>
  );
}

export function AvanzamentoDelGiorno(props: Props) {
  return <GrigliaGiorno key={[props.orderId, props.origine, props.documentoId, props.data].join("/")} {...props} />;
}

function GrigliaGiorno({ orderId, documentoId, data, origine, puoModificare, chiuso = false, giaContate }: Props) {
  const t = useT();
  const qc = useQueryClient();
  // Si tiene il testo com'è stato battuto, e il numero se ne ricava: col numero nello stato la virgola
  // appena scritta spariva e «12,5» si salvava 125 (22/12/2026). Sta qui e non nel campo perché la
  // ricerca e le fasi chiuse smontano i campi, non quello che ci si è scritto.
  const [testi, setTesti] = useState<Record<string, string>>({});
  const scritte = useMemo(() => {
    const letti: Record<string, number | null> = {};
    for (const [chiave, testo] of Object.entries(testi)) {
      const n = numeroScritto(testo);
      if (!Number.isNaN(n)) letti[chiave] = n;
    }
    return letti;
  }, [testi]);
  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<Vista | null>(null);
  const [aperte, setAperte] = useState<Record<string, boolean>>({});
  // Lo scorrimento di sistema (macOS) è sovrapposto e sparisce: senza una barra sempre visibile
  // non si capisce che a destra c'è altro da vedere (segnalato il 09/12/2026).
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  // I soldi stanno dove si parla col committente — il rendiconto, la rettifica dell'ufficio. Sul rapportino di
  // cantiere il lavoro si misura in quantità: Contrattuale ed Eseguito lì non compaiono, non si chiedono alle
  // viste protette, e la preferenza delle colonne ha una chiave sua (un solo elenco per chiave, o si confonde).
  const coiSoldi = origine === "rendiconto" || origine === "ufficio";

  const lavorazioni = useQuery({
    queryKey: ["avanzamento-del-giorno", orderId, origine, documentoId, data],
    queryFn: () => leggiLavorazioniDelGiorno(orderId, origine, documentoId, data),
  });
  // Gli importi sono un contorno: se le viste protette non rispondono la griglia funziona comunque.
  const importi = useQuery({
    enabled: coiSoldi,
    queryKey: ["avanzamento-del-giorno-importi", orderId],
    queryFn: () => leggiImportiLavorazioni(orderId),
  });

  const salva = useMutation({
    mutationFn: async () => {
      if (!documentoId) throw new Error(t("Salva prima il documento."));
      const verifica = new Map<string, { prima: number; altrove: number }>();
      const originali = lavorazioni.data ?? [];
      const modificate = originali.filter(l => righeDaSalvare([l], scritte).length);
      // Rileggi prima di scrivere: un altro documento può essere arrivato a griglia aperta.
      if (modificate.some(l => l.modo === "quantita")) {
        const aggiornate = await leggiLavorazioniDelGiorno(orderId, origine, documentoId, data);
        const perId = new Map(aggiornate.map(l => [chiaveLavorazione(l), l]));
        const aggiunte: string[] = [];
        for (const prima of modificate) {
          const key = chiaveLavorazione(prima);
          const l = perId.get(key);
          if (!l || l.modo !== prima.modo || l.unita !== prima.unita ||
              l.quantita_contratto !== prima.quantita_contratto || valoreDelGiorno(l) !== valoreDelGiorno(prima)) {
            throw new Error(t("Il computo o il documento è cambiato. Controlla le quantità prima di salvare."));
          }
          if (l.modo === "quantita" && l.sottofase_id) {
            verifica.set(l.sottofase_id, { prima: l.quantita_del_giorno ?? 0, altrove: l.altrove_quantita ?? 0 });
          }
          const altro = dichiaratoAltrove(l);
          const valore = scritte[key] ?? 0;
          if (altro && l.modo === "quantita" && valore > (l.quantita_del_giorno ?? 0)) {
            aggiunte.push(t("{nome} · già registrati altrove {gia} {unita} · in questo documento {nuovo} {unita}", {
              nome: l.lavorazione, gia: quantita(altro.quanto), unita: l.unita ?? "", nuovo: quantita(valore),
            }));
          }
        }
        if (aggiunte.length && !window.confirm([
          t("Altri documenti riportano già lavoro per oggi."), ...aggiunte,
          t("Confermi che si tratta di lavoro distinto? Annulla se stai riportando le stesse quantità."),
        ].join("\n"))) {
          void lavorazioni.refetch();
          return null;
        }
      }
      return salvaAvanzamentoDelGiorno({
        orderId, data, origine, documentoId,
        righe: righeDaSalvare(originali, scritte), verifica,
      });
    },
    onSuccess: async (esito) => {
      if (!esito) return;
      const ferme = new Set(esito.motivi.map(m => m.sottofase ? "sottofase:" + m.sottofase : "fase:" + m.fase));
      setTesti(s => esito.fermi ? Object.fromEntries(Object.entries(s).filter(([id]) => ferme.has(id))) : {});
      await qc.invalidateQueries({ queryKey: ["avanzamento-del-giorno", orderId] });
      for (const nome of ["order-work-phases", "order_work_phases", "order_work_subphases", "anteprima-computo"]) {
        void qc.invalidateQueries({ queryKey: [nome, orderId] });
      }
      void qc.invalidateQueries({ queryKey: ["campo-sottofasi", "commessa", orderId] });
      if (esito.fermi > 0) {
        toast.warning(esito.fermi === 1
          ? t("Una lavorazione non è stata scritta: {motivo}", { motivo: esito.motivi[0]?.motivo ?? "" })
          : t("{n} lavorazioni non sono state scritte: {motivo}", { n: esito.fermi, motivo: esito.motivi[0]?.motivo ?? "" }));
      } else {
        toast.success(t("Avanzamento del giorno salvato"));
      }
    },
    onError: (e) => {
      toast.error(messaggioErrore(e));
      void lavorazioni.refetch();
    },
  });

  const righe = useMemo(() => lavorazioni.data ?? [], [lavorazioni.data]);
  const soldiDi = (l: LavorazioneDelGiorno) => importi.data?.get(chiaveLavorazione(l)) ?? null;
  const valore = (l: LavorazioneDelGiorno) => {
    const chiave = chiaveLavorazione(l);
    return Object.hasOwn(scritte, chiave) ? scritte[chiave] : valoreDelGiorno(l);
  };

  /** Fase per fase: quante lavorazioni, quanto vale a contratto e quanto è eseguito col conto di oggi. */
  const fasi = useMemo(() => {
    const m = new Map<string, { id: string; nome: string; quante: number; contrattuale: number | null; eseguito: number | null; pct: number }>();
    for (const l of righe) {
      const f = m.get(l.fase_id) ?? { id: l.fase_id, nome: l.fase, quante: 0, contrattuale: null, eseguito: null, pct: 0 };
      const pct = anteprimaAOggi(l, valore(l)).percentuale;
      const c = soldiDi(l);
      f.quante += 1;
      if (c != null) {
        f.contrattuale = (f.contrattuale ?? 0) + c;
        f.eseguito = (f.eseguito ?? 0) + (eseguitoAllaPercentuale(c, percentualeEsatta(l, valore(l))) ?? 0);
      }
      f.pct += pct;
      m.set(l.fase_id, f);
    }
    return [...m.values()].map((f) => ({
      ...f,
      // Con i soldi la percentuale della fase è quella vera (pesata); senza, la media delle sue righe.
      pct: f.contrattuale && f.contrattuale > 0
        ? Math.round((100 * (f.eseguito ?? 0)) / f.contrattuale)
        : Math.round(f.pct / Math.max(1, f.quante)),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [righe, scritte, importi.data]);

  // «In corso» si decide su quello che è già salvato: scrivere un numero non fa sparire la riga.
  const inCorso = (l: LavorazioneDelGiorno) => {
    const p = anteprimaAOggi(l, valoreDelGiorno(l)).percentuale;
    return p > 0 && p < 100;
  };
  // Prima di «compilata»: i filtri qui sotto la chiamano già durante il disegno (28/12/2026).
  const contataConApprovazione = (l: LavorazioneDelGiorno) =>
    l.modo === "quantita" && !l.a_movimenti && !valoreDelGiorno(l) && l.sottofase_id
      ? giaContate?.get(l.sottofase_id) ?? null : null;
  const compilata = (l: LavorazioneDelGiorno) => chiaveLavorazione(l) in testi || !!valoreDelGiorno(l) || !!contataConApprovazione(l);
  const nInCorso = righe.filter(inCorso).length;
  const vista: Vista = scelta ?? (righe.length > RIGHE_TUTTE && nInCorso > 0 ? "corso" : "tutte");
  const cercato = cerca.trim().toLocaleLowerCase("it");
  const visibili = righe.filter((l) => cercato
    ? `${l.fase} ${l.lavorazione}`.toLocaleLowerCase("it").includes(cercato)
    : vista === "tutte" || compilata(l) || (vista === "corso" && inCorso(l)));
  const raggruppate = new Map<string, LavorazioneDelGiorno[]>();
  for (const l of visibili) raggruppate.set(l.fase_id, [...(raggruppate.get(l.fase_id) ?? []), l]);
  const perFase = [...raggruppate.entries()];

  const illeggibili = righe.filter((l) => Number.isNaN(numeroScritto(testi[chiaveLavorazione(l)] ?? "")));
  const daSalvare = righeDaSalvare(righe, scritte).length + illeggibili.length;
  const siScrive = puoModificare && !chiuso && !!documentoId;

  // Un numero che non si legge ferma tutto, e dice di chi è: il campo può essere nascosto dalla ricerca.
  const premiSalva = () => {
    if (illeggibili.length) toast.error(`${illeggibili[0].lavorazione} · ${t("Numero non valido")}`);
    else salva.mutate();
  };

  /** Il campo che si scrive: la quantità del giorno, o la percentuale raggiunta. */
  const campo = (l: LavorazioneDelGiorno) => {
    const chiave = chiaveLavorazione(l);
    const aQuantita = l.modo === "quantita";
    const contata = contataConApprovazione(l);
    if (contata) return (
      <div>
        <span className="font-semibold tabular-nums">{quantita(contata)} {l.unita ?? ""}</span>
        <small className="sal-cell-helper text-muted-foreground">{t("Già contate con l'approvazione")}</small>
      </div>
    );
    return (
      <div className={aQuantita ? "sal-quantity-field" : "sal-percent-field"}>
        <CampoNumeroIT className="h-8 text-right" disabled={!siScrive || salva.isPending}
          aria-label={aQuantita
            ? t("Quantità fatta oggi di {nome}", { nome: l.lavorazione })
            : t("Percentuale raggiunta oggi di {nome}", { nome: l.lavorazione })}
          testo={testi[chiave] ?? testoDelNumero(valoreDelGiorno(l))}
          onTesto={(testo) => setTesti((s) => ({ ...s, [chiave]: testo }))} />
        {aQuantita ? <small>{t("su {quantita} {unita}", { quantita: quantita(l.quantita_contratto), unita: l.unita ?? "" })}</small> : <span>%</span>}
      </div>
    );
  };

  /** «Il rapportino di oggi ha già dichiarato 12 m² su questa lavorazione». */
  const avvisoAltrove = (l: LavorazioneDelGiorno) => {
    const a = dichiaratoAltrove(l);
    if (!a) return null;
    if (l.modo === "percentuale") return <small className="sal-cell-helper text-amber-700">
      {t("Un altro documento indica già il {n}% raggiunto oggi.", {n: quantita(a.quanto)})}
    </small>;
    return (
      <small className="sal-cell-helper text-amber-700">
        {t("Oggi {dove} ha già dichiarato {quanto} {unita} su questa lavorazione: quello che scrivi qui si somma.", {
          dove: t(DOVE[a.da] ?? a.da), quanto: quantita(a.quanto), unita: a.unita ?? "",
        })}
      </small>
    );
  };

  // Colonne a scelta (07/12/2026): nome e campo di oggi restano sempre, le altre si spengono.
  const colonne = useColonneTabella(coiSoldi ? "avanzamento_del_giorno" : "avanzamento_del_giorno_cantiere", [
    { chiave: "nome", etichetta: t("Fase / lavorazione"), fissa: true, ancorata: "inizio" },
    { chiave: "oggi", etichetta: t("Oggi"), fissa: true, ancorata: "inizio" },
    { chiave: "qta", etichetta: t("Quantità a oggi") },
    { chiave: "pct", etichetta: t("% a oggi") },
    { chiave: "residuo", etichetta: t("Residuo") },
    ...(coiSoldi ? [
      { chiave: "contrattuale", etichetta: t("Contrattuale €") },
      { chiave: "eseguito", etichetta: t("Eseguito €") },
    ] : []),
  ]);
  const chiavi = colonne.colonne.map((c) => c.chiave);
  const inOrdine = (c: Record<string, ReactNode>) => chiavi.map((k) => <Fragment key={k}>{c[k] ?? <td />}</Fragment>);

  /** Le cinque celle di destra: quantità a oggi, percentuale, residuo, contrattuale, eseguito. */
  const celle = (l: LavorazioneDelGiorno) => {
    const dopo = anteprimaAOggi(l, valore(l));
    const residuo = residuoAOggi(l, valore(l));
    const contrattuale = soldiDi(l);
    return {
      qta: (
        <td>
          {l.modo === "quantita"
            ? <>{quantita(dopo.quantita)} <span className="text-muted-foreground">{l.unita ?? ""}</span></>
            : <span className="text-muted-foreground">{t("A percentuale")}</span>}
        </td>
      ),
      pct: <td>{dopo.percentuale}%<Barra percentuale={dopo.percentuale} /></td>,
      residuo: <td>{residuo == null ? "—" : <>{quantita(residuo)} <span className="text-muted-foreground">{l.unita ?? ""}</span></>}</td>,
      contrattuale: <td className="sal-money-cell sal-contract-cell">{soldi(contrattuale)}</td>,
      eseguito: <td className="sal-money-cell font-semibold text-primary">{soldi(eseguitoAllaPercentuale(contrattuale, percentualeEsatta(l, valore(l))))}</td>,
    };
  };

  if (lavorazioni.isLoading) {
    return <p className="text-sm text-muted-foreground">{t("Carico le lavorazioni…")}</p>;
  }
  if (lavorazioni.isError) {
    return <p role="alert" className="text-sm text-amber-700">{messaggioErrore(lavorazioni.error)} <button type="button" className="underline" onClick={() => void lavorazioni.refetch()}>{t("Riprova")}</button></p>;
  }
  if (!righe.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("Questa commessa non ha ancora fasi: aggiungile in «Lavorazioni» — anche importandole dal computo — e qui potrai dire quanto se n'è fatto ogni giorno.")}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {coiSoldi && importi.isError && <p role="alert" className="text-sm text-amber-700">
        {t("Importi contrattuali non disponibili.")} <button type="button" className="underline" onClick={() => void importi.refetch()}>{t("Riprova")}</button>
      </p>}
      {!documentoId && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          {t("Salva il documento e poi dichiara quanto hai fatto: l'avanzamento si appoggia a questo giorno.")}
        </p>
      )}
      {chiuso && (
        <p className="rounded-lg border bg-muted px-3 py-2 text-xs text-muted-foreground">
          {t("Il documento è confermato: l'avanzamento si corregge con una rettifica dell'ufficio.")}
        </p>
      )}
      <div className="avanzamento-giorno">
        <div className="min-w-0 space-y-2">
          <div className="sal-phase-tools">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
              <Input aria-label={t("Cerca una lavorazione")} placeholder={t("Cerca una lavorazione…")}
                className="h-9 pl-8" value={cerca} onChange={(e) => setCerca(e.target.value)} />
            </div>
            <div role="group" aria-label={t("Quali voci mostrare")} className="sal-viste">
              {([["corso", t("In corso"), nInCorso], ["tutte", t("Tutte"), righe.length], ["compilate", t("Compilate"), righe.filter(compilata).length]] as const)
                .filter(([v]) => v !== "corso" || nInCorso > 0).map(([v, nome, n]) => (
                <button key={v} type="button" aria-pressed={vista === v && !cercato} onClick={() => { setScelta(v); setCerca(""); }}>{nome} <span>{n}</span></button>
              ))}
            </div>
            {siScrive && (
              <Button type="button" size="sm" variant="outline" disabled={daSalvare === 0 || salva.isPending} onClick={premiSalva}>
                {salva.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                {daSalvare === 0
                  ? t("Salva l'avanzamento")
                  : daSalvare === 1 ? t("Salva 1 lavorazione") : t("Salva {n} lavorazioni", { n: daSalvare })}
              </Button>
            )}
            {/* La scelta delle colonne sta nella barra, accanto a ricerca e salvataggio: da sola si prendeva
                una riga intera per un'icona. */}
            <SceltaColonne colonne={colonne} compatto />
          </div>
          {cerca.trim() && <p className="text-xs text-muted-foreground">{t("{visibili} di {totale} lavorazioni", { visibili: visibili.length, totale: righe.length })}</p>}
          <BarraScorrimentoOrizzontale contenitore={scrollEl} className="px-0 pt-0 pb-1" />
          <div ref={setScrollEl} className="sal-phase-table-scroll" role="region" aria-label={t("Lavorazioni del giorno, tabella scorribile")} tabIndex={0}>
            <table className="sal-phase-table" data-giorno="true">
              <caption className="sr-only">{t("Quanto si è fatto oggi di ogni lavorazione, e quanto risulta fatto a oggi")}</caption>
              <colgroup>
                {chiavi.map((k) => <col key={k} className={CLASSE_COLONNA[k]} />)}
              </colgroup>
              <thead>
                <tr>
                  {inOrdine({
                    nome: <th>{t("Fase / lavorazione")}</th>,
                    oggi: <th>{t("Oggi")}</th>,
                    qta: <th>{t("Quantità a oggi")}</th>,
                    pct: <th>{t("% a oggi")}</th>,
                    residuo: <th>{t("Residuo")}</th>,
                    contrattuale: <th className="text-right">{t("Contrattuale €")}</th>,
                    eseguito: <th className="text-right">{t("Eseguito €")}</th>,
                  })}
                </tr>
              </thead>
              <tbody>
                {perFase.map(([faseId, lavorazioniDellaFase]) => {
                  const nome = lavorazioniDellaFase[0]?.fase || t("Fase senza nome");
                  const riepilogo = fasi.find((f) => f.id === faseId);
                  // Una fase senza lavorazioni è lei stessa la riga da misurare: niente da aprire.
                  const laFaseStessa = lavorazioniDellaFase.length === 1 && lavorazioniDellaFase[0].livello === "fase"
                    ? lavorazioniDellaFase[0] : null;
                  if (laFaseStessa) {
                    return (
                      <tr key={faseId} className="sal-phase-main sal-riga-fase-libera">
                        {inOrdine({
                        ...celle(laFaseStessa),
                        nome: <td>
                          <span className="font-semibold">{nome}</span>
                          <small className="sal-cell-helper text-muted-foreground">
                            {laFaseStessa.voci_disponibili > 0
                              ? t("Senza lavorazioni · {n} voci nel computo: dividila in «Lavorazioni» per misurarla a quantità", { n: laFaseStessa.voci_disponibili })
                              : t("Senza lavorazioni: si misura a percentuale")}
                          </small>
                        </td>,
                        oggi: <td>{campo(laFaseStessa)}{avvisoAltrove(laFaseStessa)}</td>,
                        })}
                      </tr>
                    );
                  }
                  const apertaLaFase = aperte[faseId] ?? true;
                  return (
                    <Fragment key={faseId}>
                      <tr className="sal-phase-main">
                        {inOrdine({
                        nome: <td>
                          <button type="button" aria-expanded={apertaLaFase} className="flex items-center gap-1 text-left font-semibold"
                            onClick={() => setAperte((a) => ({ ...a, [faseId]: !apertaLaFase }))}>
                            {apertaLaFase ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            {nome}
                          </button>
                          <small className="sal-cell-helper ml-5 text-muted-foreground">
                            {lavorazioniDellaFase.length === 1 ? t("1 lavorazione") : t("{n} lavorazioni", { n: lavorazioniDellaFase.length })}
                          </small>
                        </td>,
                        pct: <td>{riepilogo?.pct ?? 0}%<Barra percentuale={riepilogo?.pct ?? 0} /></td>,
                        contrattuale: <td className="sal-money-cell">{soldi(riepilogo?.contrattuale)}</td>,
                        eseguito: <td className="sal-money-cell font-semibold text-primary"><span>{soldi(riepilogo?.eseguito)}</span></td>,
                        })}
                      </tr>
                      {apertaLaFase && lavorazioniDellaFase.map((l) => (
                        <tr key={chiaveLavorazione(l)} className="sal-subphase-row">
                          {inOrdine({
                            ...celle(l),
                            nome: <td>{l.lavorazione}{avvisoAltrove(l)}</td>,
                            oggi: <td>{campo(l)}</td>,
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {!visibili.length && (
              <div className="p-4 text-sm text-muted-foreground">
                {t("Nessuna lavorazione in questa vista.")}{" "}
                <button type="button" className="underline" onClick={() => { setCerca(""); setScelta("tutte"); }}>{t("Mostra tutte")}</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
