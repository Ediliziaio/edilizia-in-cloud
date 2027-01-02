import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { righeConPiano } from "@/lib/orders/proiezioneManodopera";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useParametriCostoPersonale } from "@/hooks/useParametriCostoPersonale";
import { Building2, RefreshCw, UsersRound } from "lucide-react";
import { useOrderLaborEconomics } from "@/hooks/useOrderLaborEconomics";
import { useCostoDaCedolini } from "@/hooks/useCostoDaCedolini";
import { usePermissions } from "@/hooks/usePermissions";
import { costoDaCedolini } from "@/lib/orders/costoDaCedolini";
import { externalLaborNet, laborAmount, laborEconomics, sumLaborAmounts } from "@/lib/orders/laborEconomics";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RiquadroCommessa, TabellaCommessa, sommaColonna, type ColonnaTabella } from "./TabellaCommessa";
import { CercaCosti, FiltriPillola, NumeriCosti, Troncato } from "./VisteCosti";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { HrOreFatturabili } from "@/components/personale/HrOreFatturabili";

function Value({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-semibold tabular-nums">{value}</dd></div>;
}

type Persona = ReturnType<typeof laborEconomics>["people"][number];

/** Registro giornaliero condiviso; stipendi e pagamenti restano separati. */
export function ManodoperaCommessa({orderId}:{orderId:string}) {
  const permessi = usePermissions();
  const piano = useCostoPrevistoCommessa(orderId, !!permessi.canViewEmployees && !!permessi.canViewCosts);
  return <OrderLaborEconomics orderId={orderId} piano={piano} />;
}

export function OrderLaborEconomics({ orderId, piano }: { orderId: string; piano?: ReturnType<typeof useCostoPrevistoCommessa> }) {
  const t = useT();
  const money = (value: number | null) => value == null ? t("Da verificare") : formatCurrency(value);
  const hours = (value: number | null) => value == null ? t("Da verificare") : `${value.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`;
  const { employees, teams, aggregate, pendingReports, canCheckPending, readRates, allowed } = useOrderLaborEconomics(orderId);
  const parametri = useParametriCostoPersonale(allowed && readRates);
  const parametriCosto = parametri.data;
  const permessi = usePermissions();
  const { isAdmin } = permessi;
  const [dettaglio, setDettaglio] = useState<string | null>(null);
  const [ricerca, setRicerca] = useState("");
  const [filtro, setFiltro] = useState<string | null>(null);
  const righe = useMemo(() => employees.data ?? [], [employees.data]);
  const idPersone = useMemo(() => [...new Set(righe.map((r) => r.employee_id))], [righe]);
  const cedolini = useCostoDaCedolini(orderId, idPersone, allowed && readRates && !!isAdmin);
  if (!allowed) return <p className="rounded-lg border p-4 text-sm">{t("Il tuo ruolo non permette di consultare i costi della manodopera.")}</p>;
  if (!readRates) {
    if (aggregate?.isPending) return <p role="status" className="p-4 text-sm">{t("Caricamento costo aggregato…")}</p>;
    if (!aggregate?.data || aggregate.isError) return <div role="alert" className="rounded-lg border p-4"><p>{t("Costo aggregato non disponibile.")}</p><Button variant="outline" onClick={() => void aggregate?.refetch()}>{t("Riprova")}</Button></div>;
    return <section aria-label={t("Costo aggregato del personale")} className="rounded-lg border bg-white p-4">
      <h3 className="font-medium">{t("Personale interno: costo aggregato")}</h3>
      <dl className="mt-3 grid grid-cols-2 gap-3"><Value label={t("Costo registrato")} value={aggregate.data.unpriced ? t("Da completare") : money(aggregate.data.cost)} /><Value label={t("Budget")} value={money(aggregate.data.budget)} /></dl>
      <p className="mt-3 text-sm text-muted-foreground">{t("Il dettaglio economico per persona e le tariffe sono riservati al personale autorizzato.")}</p>
    </section>;
  }
  if (employees.isPending || teams.isPending) return <RiquadroCommessa vista icona={<UsersRound />} titolo={t("Dipendenti e operai interni")}>
    <p role="status" className="commessa-empty text-sm text-muted-foreground">{t("Caricamento ore e costi…")}</p>
  </RiquadroCommessa>;
  const retry = () => { void employees.refetch(); void teams.refetch(); void pendingReports?.refetch?.(); void cedolini.refetch(); };
  if (employees.isError || teams.isError) return <div role="alert" className="rounded-lg border p-4">
    <p>{t("Impossibile caricare tutti i costi della manodopera. Nessun totale parziale viene mostrato.")}</p>
    <Button className="mt-2" variant="outline" onClick={retry}>{t("Riprova")}</Button>
  </div>;
  const conPiano = righeConPiano(righe, piano?.pianiManodopera, piano?.nomiPiano);
  const internal = laborEconomics(conPiano, readRates, parametriCosto);
  const attesaPiano = piano?.isLoading || piano?.isError;
  const pendingUnknown = canCheckPending === false || !!pendingReports?.isPending || !!pendingReports?.isError;
  const pending = pendingReports?.data ?? 0;
  const incomplete = internal.unpricedPeople > 0 || pending > 0 || pendingUnknown;
  const confronto = isAdmin && !cedolini.isError && cedolini.data ? costoDaCedolini({
    persone: internal.people.map((p) => ({ id: p.id, ore: p.hours, costo: p.cost })),
    rapportini: cedolini.data.rapportini, cedolini: cedolini.data.cedolini,
  }) : null;
  const diCedolino = (id: string) => confronto?.persone.find((p) => p.id === id) ?? null;
  const aperto = dettaglio ? diCedolino(dettaglio) : null;
  const personaAperta = dettaglio ? internal.people.find((p) => p.id === dettaglio) ?? null : null;
  const scostamento = attesaPiano || internal.budget == null || internal.cost == null || incomplete || internal.hours === 0 ? "—" : formatCurrency(internal.cost - internal.budget);
  // Nei piani senza incarico non è stata letta la tariffa corrente della scheda.
  // Se i piani hanno prezzi diversi, la media è ponderata sulle ore.
  const mediaPiano = (p: Persona) => p.rate?.amount == null && piano?.nomiPiano?.has(p.id)
    && p.plannedHours && p.budget ? p.budget / p.plannedHours : null;
  const prezzo = (p: Persona) => p.rate?.amount ?? mediaPiano(p);
  const tariffa = (p: Persona) => {
    const valore = prezzo(p);
    return !readRates ? t("Riservata") : valore == null ? t("Da impostare") : `${money(valore)} / h`;
  };
  const notaTariffa = (p: Persona) => mediaPiano(p) != null ? t("Media prevista")
    : p.rate && p.rate.source !== "manuale" ? (p.rate.source === "calcolato" ? t("Tariffa calcolata dal lordo") : t("Tariffa non determinabile")) : null;
  const oltre = internal.people.filter((p) => p.overBudget).length;
  const senzaCosto = internal.people.filter((p) => p.unpriced).length;
  const persone = internal.people.filter((p) => p.name.toLocaleLowerCase("it").includes(ricerca.trim().toLocaleLowerCase("it"))
    && (filtro === "oltre" ? p.overBudget : filtro === "senza_costo" ? p.unpriced : true));
  const euro = (n: number | null) => n == null ? "—" : formatCurrency(n);
  const colonne: ColonnaTabella<Persona>[] = [
    { titolo: t("Persona"), chiave: "persona", principale: true, valore: (p) => p.name, cella: (p) => (
      <span className="inline-flex max-w-[16rem] items-center gap-1.5">
        <Troncato testo={p.name} className="font-medium" />
        {p.overBudget && <Badge variant="destructive" className="px-1.5 py-0 text-[11px]">{t("Oltre budget")}</Badge>}
      </span>
    ) },
    { titolo: t("Ore"), chiave: "ore", destra: true, totale: (v) => hours(sommaColonna(v, (p) => p.hours)), valore: (p) => p.hours, cella: (p) => <>{hours(p.hours)}{p.plannedHours != null && <span className="ml-1 text-xs text-muted-foreground">{t("su {ore}", { ore: hours(p.plannedHours) })}</span>}</> },
    { titolo: t("Tariffa oraria"), chiave: "tariffa", destra: true, valore: prezzo, cella: (p) => {
      const nota = notaTariffa(p);
      if (mediaPiano(p) != null) return <span>{tariffa(p)}<small className="block text-xs text-muted-foreground">{nota}</small></span>;
      // Una riga per persona: la nota solo se la tariffa non è quella scritta sulla scheda, in breve e intera al passaggio del mouse.
      return <span title={nota ?? undefined}>{tariffa(p)}{nota && <><span className="ml-0.5 text-amber-700" aria-hidden="true">*</span><span className="sr-only"> {nota}</span></>}</span>;
    } },
    { titolo: t("Media registrata"), chiave: "media", destra: true, valore: (p) => p.averageRate, cella: (p) => p.averageRate == null || p.unpriced ? "—" : `${money(p.averageRate)} / h` },
    { titolo: t("Costo registrato"), chiave: "costo", destra: true, totale: (v) => v.some((p) => p.unpriced || p.cost == null) ? t("Da completare") : euro(sommaColonna(v, (p) => p.cost)), valore: (p) => p.cost, cella: (p) => <span className="font-medium">{p.unpriced ? t("Da completare") : money(p.cost)}</span> },
    ...(confronto ? [
      { titolo: t("Da cedolino / h"), chiave: "cedolino_ora", destra: true, valore: (p: Persona) => diCedolino(p.id)?.orarioMedio ?? null, cella: (p: Persona) => { const c = diCedolino(p.id); return c?.orarioMedio != null ? `${formatCurrency(c.orarioMedio)} / h` : "—"; } },
      { titolo: t("Costo da cedolino"), chiave: "cedolino", destra: true, valore: (p: Persona) => diCedolino(p.id)?.costoTotale ?? null, cella: (p: Persona) => {
        const c = diCedolino(p.id);
        if (!c || !c.mesi.length) return "—";
        return <button type="button" className="font-medium text-primary underline underline-offset-2" aria-label={t("Mese per mese di {nome}", { nome: p.name })} onClick={() => setDettaglio(p.id)}>{c.oreCoperte > 0 ? formatCurrency(c.costoTotale) : t("Vedi mesi")}</button>;
      } },
    ] : []),
    { titolo: t("Budget"), chiave: "budget", destra: true, totale: (v) => v.some((p) => p.budget == null) ? "—" : euro(sommaColonna(v, (p) => p.budget)), valore: (p) => p.budget, cella: (p) => p.budget == null ? "—" : money(p.budget) },
  ];
  /** Dove si correggono i numeri di questa tabella: sulla riga di «Colonne». */
  const collegamenti = (
    <nav aria-label={t("Collegamenti")} className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      {readRates && <Link className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" to="/azienda/personale?tab=profili">{t("Gestisci tariffe in Personale e HR")}</Link>}
      <Link className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" to={`/azienda/ordini/${orderId}?tab=cantiere&vista_cantiere=diario#section-rapportini`}>{t("Verifica rapportini")}</Link>
      <Link className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" to={`/azienda/ordini/${orderId}?tab=cantiere&vista_cantiere=squadra#section-statistiche`}>{t("Ore giorno per giorno")}</Link>
      <Link className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" to={`/azienda/ordini/${orderId}?tab=cantiere&vista_cantiere=lavorazioni#section-lavorazioni`}>{t("Budget nelle lavorazioni")}</Link>
    </nav>
  );
  return <div id="section-manodopera-costi" className="scroll-mt-24 space-y-4">
    <RiquadroCommessa vista
      icona={<UsersRound className="h-5 w-5 text-primary" aria-hidden="true" />}
      titolo={t("Dipendenti e operai interni")} conteggio={internal.people.length}
      azioni={<Button variant="outline" size="sm" onClick={retry} disabled={employees.isFetching || teams.isFetching}><RefreshCw className="h-4 w-4" />{t("Aggiorna costi")}</Button>}
      numeri={<NumeriCosti etichetta={t("Totali della manodopera")} voci={[
        { titolo: t("Ore registrate"), valore: hours(internal.hours), nota: internal.plannedHours != null ? t("su {ore}", { ore: hours(internal.plannedHours) }) : undefined },
        { titolo: t("Costo registrato"), valore: internal.unpricedPeople ? t("Da completare") : money(internal.cost) },
        ...(confronto ? [{ titolo: t("Costo da cedolino"), valore: confronto.oreCoperte > 0 ? formatCurrency(confronto.costoTotale) : t("Nessun cedolino") }] : []),
        { titolo: t("Budget"), valore: attesaPiano ? t("Da verificare") : internal.budget == null ? t("Da completare") : money(internal.budget) },
        { titolo: t("Scostamento dal budget"), valore: scostamento },
      ]} />}
    >
      <div className="space-y-2">
        {piano?.isError && <p role="status" className="text-xs">{t("Previsionale non disponibile. I budget individuali possono essere parziali.")}</p>}
        {pendingUnknown && <p role="status" className="rounded-md border px-3 py-1.5 text-xs">{t("Le ore in attesa non sono verificabili in questo momento. Il costo registrato non rappresenta il costo finale della commessa.")}</p>}
        {pending > 0 && <p role="status" className="text-xs font-semibold text-orange-800 dark:text-orange-300">{t("Rapportini in attesa: {n}. Il costo effettivo è ancora parziale. Lo scostamento sarà disponibile dopo la verifica.", { n: pending })}</p>}
        {internal.unpricedPeople > 0 && <p role="alert" className="text-xs font-semibold text-orange-800 dark:text-orange-300">{t("Ore registrate a costo zero per {n} persone: verifica i costi storici. Impostare la tariffa oggi non valorizza retroattivamente le ore già registrate.", { n: internal.unpricedPeople })}</p>}
        {cedolini.isError && <p role="status" className="rounded-md border px-3 py-1.5 text-xs">{t("Cedolini non leggibili: resta visibile il solo costo registrato.")} <button type="button" className="underline" onClick={() => void cedolini.refetch()}>{t("Riprova")}</button></p>}
        {confronto && confronto.oreCoperte > 0 && confronto.differenza != null && <p className="rounded-md border bg-muted/20 px-3 py-1.5 text-xs">
          {Math.abs(confronto.differenza) < 0.005 ? t("Sulle {ore} con un cedolino la stima è giusta.", { ore: hours(confronto.oreCoperte) }) : <>{t(confronto.differenza > 0 ? "Sulle {ore} con un cedolino la stima è bassa di" : "Sulle {ore} con un cedolino la stima è alta di", { ore: hours(confronto.oreCoperte) })} <strong>{formatCurrency(Math.abs(confronto.differenza))}</strong>.</>}
          {confronto.oreScoperte > 0 && t(" Altre {ore} restano al costo registrato: senza cedolino o inserite a mano.", { ore: hours(confronto.oreScoperte) })} <span className="font-medium">{t("Effetto sul margine")} · {t("Conto economico")} → {t("Manodopera")}</span>
        </p>}
        {!internal.people.length ? <>{collegamenti}<p className="commessa-empty text-sm text-muted-foreground">{t("Nessuna ora registrata: compaiono quando un rapportino viene approvato o vengono inserite a mano.")}</p></> : (
          // Il clic sulla persona apre le sue ore e, se ci sono i cedolini, i suoi mesi: in pop-up.
          <TabellaCommessa nome="manodopera" etichetta={t("Costi dei dipendenti")} righe={persone} chiave={(p) => p.id} colonne={colonne}
            vuoto={<p role="status" className="commessa-empty text-sm text-muted-foreground">{t("Nessun risultato")}</p>}
            barra={<>
              {/* Con due persone cercare e filtrare non serve. */}
              {internal.people.length > 2 && <CercaCosti valore={ricerca} onCambia={setRicerca} segnaposto={t("Cerca persona")} />}
              {oltre + senzaCosto > 0 && <FiltriPillola etichetta={t("Persone per stato")} attivo={filtro ?? "tutte"} onScegli={(c) => setFiltro(c === "tutte" ? null : c)} voci={[
                { chiave: "tutte", etichetta: t("Tutte"), valore: internal.people.length, sempre: true },
                { chiave: "oltre", etichetta: t("Oltre budget"), valore: oltre, avviso: true },
                { chiave: "senza_costo", etichetta: t("Senza costo"), valore: senzaCosto, avviso: true },
              ]} />}
              {collegamenti}
            </>} onRiga={(p) => setDettaglio(p.id)} />
        )}
      </div>
    </RiquadroCommessa>
    <HrOreFatturabili orderId={orderId} />
    {personaAperta && (
      <Dialog open onOpenChange={(o) => { if (!o) setDettaglio(null); }}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{aperto?.mesi.length ? t("{nome}: mese per mese", { nome: personaAperta.name }) : personaAperta.name}</DialogTitle>
            <DialogDescription>{aperto?.mesi.length
              ? t("Costo del mese sul cedolino (lordo più contributi del datore), diviso le ore lavorate del mese, per le ore fatte in questa commessa.")
              : t("Ore e costo registrati su questa commessa.")}</DialogDescription>
          </DialogHeader>
          <NumeriCosti etichetta={t("Ore e costo di {nome}", { nome: personaAperta.name })} voci={[
            { titolo: t("Ore"), valore: hours(personaAperta.hours), nota: personaAperta.plannedHours != null ? t("su {ore}", { ore: hours(personaAperta.plannedHours) }) : undefined },
            { titolo: mediaPiano(personaAperta) != null ? t("Tariffa pianificata") : t("Tariffa scheda"), valore: tariffa(personaAperta), nota: notaTariffa(personaAperta) ?? undefined },
            { titolo: t("Media registrata"), valore: personaAperta.averageRate == null || personaAperta.unpriced ? "—" : `${money(personaAperta.averageRate)} / h` },
            { titolo: t("Costo registrato"), valore: personaAperta.unpriced ? t("Da completare") : money(personaAperta.cost) },
            { titolo: t("Budget"), valore: personaAperta.budget == null ? "—" : money(personaAperta.budget), tono: personaAperta.overBudget ? "rosso" : undefined },
          ]} />
          {personaAperta.missingSavedRate && (
            <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
              {t("Tariffa storica mancante. Il costo registrato resta valido. La media è calcolata dalle ore.")}
            </p>
          )}
          {aperto?.mesi.length ? (
            <TabellaCommessa etichetta={t("Costo mese per mese")} righe={aperto.mesi} chiave={(m) => m.mese} colonne={[
              { titolo: t("Mese"), principale: true, cella: (m) => <span className="font-medium">{m.mese.split("-").reverse().join("/")}</span> },
              { titolo: t("Costo del mese"), destra: true, cella: (m) => (m.costoMese != null ? formatCurrency(m.costoMese) : "—") },
              { titolo: t("Ore sul cedolino"), destra: true, cella: (m) => (m.oreMese != null ? hours(m.oreMese) : "—") },
              { titolo: t("Costo orario"), destra: true, cella: (m) => (m.orario != null ? `${formatCurrency(m.orario)} / h` : "—") },
              { titolo: t("Ore in commessa"), destra: true, cella: (m) => <>{hours(m.oreCommessa)}{m.oltreIlCedolino && <span className="block text-xs text-orange-800 dark:text-orange-300">{t("più di quelle sul cedolino")}</span>}</> },
              { titolo: t("Costo"), destra: true, cella: (m) => m.coperto ? <span className="font-medium">{formatCurrency(m.costo ?? 0)}</span> : <><span>{formatCurrency(m.costoRegistrato)}</span><span className="block text-xs text-orange-800 dark:text-orange-300">{t("{motivo}: costo registrato", { motivo: m.motivo })}</span></> },
              { titolo: t("Registrato"), destra: true, cella: (m) => formatCurrency(m.costoRegistrato) },
            ]} />
          ) : (
            <p className="text-sm text-muted-foreground">{confronto ? t("Nessun cedolino per questa persona: vale il costo registrato.") : t("Le ore giorno per giorno sono in Cantiere → Squadra.")}</p>
          )}
        </DialogContent>
      </Dialog>
    )}
    <details className="rounded-2xl border bg-card px-4 py-3 text-sm"><summary className="cursor-pointer font-medium">{t("Come si calcolano ore e costi")}</summary>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
        <li><strong>{t("Ore:")}</strong> {t("vengono dai rapportini approvati e dalle rettifiche inserite a mano. I rapportini in attesa non contano finché non vengono approvati.")}</li>
        <li><strong>{t("Costo registrato:")}</strong> {t("all'approvazione, ore × tariffa di quel giorno, e poi non cambia più. La tariffa è quella scritta sulla scheda oppure, se manca, lordo × mensilità + oneri, diviso le ore produttive dell'anno. È una stima, non lo stipendio pagato.")}</li>
        <li><strong>{t("Costo da cedolino:")}</strong> {t("ogni mese ha il suo costo orario, lordo più contributi del datore diviso le ore del cedolino; si moltiplica per le ore fatte qui quel mese. Lo vede solo l'amministratore dell'azienda. TFR, INAIL e Cassa Edile contano solo se sono dentro i contributi del datore del cedolino.")}</li>
        <li><strong>{t("Straordinari, trasferte e viaggi:")}</strong> {t("il costo registrato li valuta alla tariffa base, senza maggiorazioni. Il cedolino invece li comprende già.")}</li>
        <li><strong>{t("Budget:")}</strong> {t("è quello salvato nelle lavorazioni. Un budget mancante non è zero.")}</li>
      </ul>
    </details>
  </div>;
}

/** Fatture e costi → Subappaltatori: il costo previsto e registrato di ogni ditta affidata nelle lavorazioni. */
export function OrderDitteEconomics({ orderId }: { orderId: string }) {
  const t = useT();
  const money = (value: number | null) => value == null ? t("Da verificare") : formatCurrency(value);
  const { teams, allowed } = useOrderLaborEconomics(orderId);
  if (!allowed) return null;
  if (teams.isPending) return <p role="status" className="sr-only">{t("Caricamento costi delle ditte…")}</p>;
  if (teams.isError) return <div role="alert" className="rounded-lg border p-4"><p>{t("Impossibile caricare i costi delle ditte. Nessun totale parziale viene mostrato.")}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void teams.refetch()}>{t("Riprova")}</Button></div>;
  const external = teams.data ?? [];
  // Senza ditte affidate nelle lavorazioni non c'è niente da dire: un riquadro a zero è solo rumore.
  if (!external.length) return null;
  const subcontractNet = sumLaborAmounts(external.map(externalLaborNet));
  return (
    <details className="rounded-2xl border bg-card px-4 py-3 text-sm">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 font-medium"><Building2 className="h-4 w-4" aria-hidden="true" />{t("Ditte esterne e subappalti: costo per lavorazione")}
        <span className="font-normal text-muted-foreground">{t(external.length === 1 ? "· {n} lavorazione, {importo} netto IVA" : "· {n} lavorazioni, {importo} netto IVA", { n: external.length, importo: money(subcontractNet) })}</span>
      </summary>
      <div className="mt-3 space-y-3">
        <TabellaCommessa etichetta={t("Costi delle ditte")} righe={[...external].sort((a, b) => (a.fase?.position ?? 1e9) - (b.fase?.position ?? 1e9))} chiave={(row) => row.id} colonne={[
          { titolo: t("Ditta"), principale: true, cella: (row) => <>
            <span className="font-medium">{row.team?.name ?? t("Ditta non disponibile")}</span>
            {row.team?.kind === "interna" && <p role="alert" className="text-xs text-orange-800 dark:text-orange-300">{t("Squadra interna registrata fra le ditte: verifica l'attribuzione, senza duplicarne i costi.")}</p>}
          </> },
          { titolo: t("Fase"), cella: (row) => row.fase?.name ?? t("intera commessa") },
          /* Le ditte sono in reverse charge (31/10/2026): il previsto è senza IVA. «IVA inclusa» era rimasto da prima. */
          { titolo: t("Costo previsto"), destra: true, cella: (row) => Number(laborAmount(row.cost_preventivo)) > 0 ? money(laborAmount(row.cost_preventivo)) : t("Da scrivere nella lavorazione") },
          { titolo: t("Costo registrato"), destra: true, cella: (row) => <>{money(laborAmount(row.total_cost))}{Number(row.vat_rate) > 0 && <span className="block text-xs text-muted-foreground">{t("IVA {percentuale}% inclusa", { percentuale: Number(row.vat_rate) })}</span>}</> },
          { titolo: t("Costo netto IVA"), destra: true, cella: (row) => <span className="font-medium">{money(externalLaborNet(row))}</span> },
        ]} />
        <p className="text-xs text-muted-foreground">{t("Le presenze del subappaltatore non applicano il costo orario dei dipendenti. Il costo deriva dall'affidamento registrato; non equivale a una fattura pagata.")}</p>
      </div>
    </details>
  );
}
