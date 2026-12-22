import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { HrMonthClosure } from "@/components/personale/HrMonthClosure";
import { HrMensileRettifica } from "./HrMensileRettifica";
import { useHrMensile, type OstacoloHrMensile } from "@/hooks/useHrMensile";
import { useHrMonthClosure } from "@/hooks/useHrMonthClosure";
import { HrMensileGrid, useGrigliaMensile, type SelezioneMensile } from "./HrMensileGrid";
import { anomalieCella, periodoMensile, type CellaMensile, type PersonaMensile } from "@/lib/personale/hrMensile";
import { preparaCantiere, preparaConsulente, preparaTitolare, scaricaProspettoMensile } from "@/lib/personale/hrMensileExport";
import { orePresenze, statoPresenzaHr } from "@/lib/personale/presenze";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { Clock3, Search, TriangleAlert, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { riepilogoMensile, riepilogoOreCantiere } from "@/lib/personale/hrMensileRiepilogo";
import { OreMensiliDownload } from "./OreMensiliDownload";
import { preparaOreMensiliHr } from "@/lib/personale/hrOreMensiliExport";
import { confrontaOreMensili } from "@/lib/personale/hrMensileConfronto";
import { statoConsegnaMensile } from "@/lib/personale/hrConsegnaMensile";
import { HrConfrontoMensile } from "./HrConfrontoMensile";

const MOTIVI: Record<OstacoloHrMensile["tipo"], string> = {
  giornata_hr: "Giornata HR da verificare",
  timbratura_orfana: "Timbratura senza giornata consolidata",
  richiesta: "Richiesta HR in attesa",
  calendario: "Calendario o data di assunzione da completare",
  giornata_mancante: "Giornata lavorativa senza registrazione",
  rapportino_da_consolidare: "Ore di cantiere da consolidare in giornata HR",
  assenza_rapportino: "Ore di cantiere su giornata di assenza",
  rapportino_attesa: "Rapportino in attesa di approvazione",
  rapportino_senza_persona: "Rapportino con ore da attribuire",
  profilo_ambiguo: "Dipendente collegato a più profili HR nello stesso periodo",
};

const RAPPORTINI = "/azienda/ordini?tab=rapportini";
const percorsoRapportino = (mese: string, id?: string | null) =>
  `${RAPPORTINI}&rap_periodo=mese&rap_mese=${mese}${id ? `&rap_id=${encodeURIComponent(id)}` : ""}`;
const percorsoRichiesta = (id?: string | null) =>
  `/azienda/personale?tab=richieste${id ? `&hr_richiesta=${encodeURIComponent(id)}` : ""}`;
const percorsoProfilo = (id?: string | null) =>
  `/azienda/personale?tab=profili${id ? `&hr_profilo=${encodeURIComponent(id)}` : ""}`;

export function HrMensileWorkspace({ mese, oggi }: { mese: string; oggi: string }) {
  const t = useT();
  const dati = useHrMensile(mese);
  const chiusura = useHrMonthClosure(mese);
  const [sede, setSede] = useState("");
  const [commessa, setCommessa] = useState("");
  const [squadra, setSquadra] = useState("");
  const [ricerca, setRicerca] = useState("");
  const [soloVerifiche, setSoloVerifiche] = useState(false);
  const [tipoVerifica, setTipoVerifica] = useState("");
  const [filtriAperti, setFiltriAperti] = useState(false);
  const [controlloAperto, setControlloAperto] = useState(false);
  const statoTrigger = useRef<HTMLButtonElement | null>(null);
  const [selezione, setSelezione] = useState<SelezioneMensile | null>(null);
  const [limiteOstacoli, setLimiteOstacoli] = useState(12);
  const apertura = useRef<HTMLElement | null>(null);
  const { giorni } = periodoMensile(mese);
  const righe = useGrigliaMensile(mese, dati);
  const datiCantiere = dati.cantiere.allowed && !dati.cantiere.error ? dati.cantiere.data : undefined;
  const ordini = useMemo(() => new Map(datiCantiere?.orders.map(o => [o.id, o.name]) ?? []), [datiCantiere?.orders]);
  const dipendenti = useMemo(() => new Map(datiCantiere?.people.map(p => [p.id, p.name]) ?? []), [datiCantiere?.people]);
  const registro = datiCantiere?.lines;
  const squadre = useMemo(() => {
    const elenco = new Map<string, string>();
    for (const riga of registro ?? []) if (riga.team) elenco.set(riga.team.id, riga.team.name);
    return elenco;
  }, [registro]);
  const testo = ricerca.trim().toLocaleLowerCase("it");
  const stato = dati.isAdmin ? dati.verifiche.data : undefined;
  const profiliDaVerificare = useMemo(() => new Set(stato?.ostacoli.flatMap(o => o.profilo_id ? [o.profilo_id] : []) ?? []), [stato]);
  const visibili = useMemo(() => righe.filter(({ persona, celle }) =>
    (!sede || persona.sede_id === sede) &&
    (!testo || `${persona.nome} ${persona.cognome} ${persona.reparto ?? ""}`.toLocaleLowerCase("it").includes(testo)) &&
    (!soloVerifiche || profiliDaVerificare.has(persona.id) || [...celle.values()].some(cella =>
      anomalieCella(cella, oggi).length > 0 || cella.oreCantiere.some(r => r.pending))) &&
    ((!commessa && !squadra) || [...celle.values()].some(cella =>
      cella.oreCantiere.some(ore => (!commessa || ore.orderId === commessa) && (!squadra || ore.team?.id === squadra))))),
  [righe, sede, testo, commessa, squadra, soloVerifiche, oggi, profiliDaVerificare]);

  const query = [dati.persone, dati.sedi, dati.giornate, dati.richieste, dati.timbrature];
  const erroreHR = query.some(q => q.isError);
  const caricaHR = query.some(q => q.isPending);
  const cantiereDisponibile = dati.cantiere.allowed && !dati.cantiere.loading && !dati.cantiere.error;
  const chiuso = chiusura.query.data?.stato === "chiuso";
  const revisione = chiusura.query.data?.revisione ?? null;
  const chiusuraDisponibile = !chiusura.query.isPending && !chiusura.query.isError;
  const meta = { mese, stato: chiuso ? "Chiuso" : "Aperto", revisione };
  const filtroPersonale = !!(sede || testo || squadra || soloVerifiche);
  const righeRegistro = useMemo(() => {
    const chiaviAttribuite = new Set(visibili.flatMap(({ celle }) => [...celle.values()].flatMap(cella => cella.oreCantiere.map(r => r.key))));
    return (registro ?? []).filter(r =>
      (!filtroPersonale || chiaviAttribuite.has(r.key)) && (!commessa || r.orderId === commessa) && (!squadra || r.team?.id === squadra));
  }, [visibili, registro, filtroPersonale, commessa, squadra]);
  const consulente = useMemo(() => preparaConsulente(visibili, oggi), [visibili, oggi]);
  const cantiere = useMemo(() => preparaCantiere(righeRegistro, dipendenti, ordini), [righeRegistro, dipendenti, ordini]);
  const nonAttribuite = datiCantiere?.unassigned;
  const riepilogo = useMemo(() => riepilogoMensile(visibili, oggi), [visibili, oggi]);
  const oreCantiere = useMemo(() => riepilogoOreCantiere(righeRegistro,
    filtroPersonale ? [] : (nonAttribuite ?? []).filter(r => !commessa || r.orderId === commessa)),
  [righeRegistro, filtroPersonale, nonAttribuite, commessa]);
  const filtriAttivi = !!(ricerca || sede || commessa || squadra || soloVerifiche);
  const titolare = useMemo(() => preparaTitolare(righeRegistro, ordini, dati.cantiere.showCosts,
    filtroPersonale ? [] : (nonAttribuite ?? []).filter(r => !commessa || r.orderId === commessa)),
    [righeRegistro, ordini, dati.cantiere.showCosts, nonAttribuite, filtroPersonale, commessa]);
  const ostacoliMostrati = stato?.ostacoli.filter(o => !tipoVerifica || o.tipo === tipoVerifica) ?? [];
  const filtroVerificheIncompleto = soloVerifiche && dati.isAdmin &&
    (!stato || dati.verifiche.isPending || dati.verifiche.isError || stato.totale > stato.ostacoli.length);
  const caseSelezionato = selezione && righe.find(r => r.persona.id === selezione.personaId);
  const versioneDownload = useMemo(() => ({ righe: visibili, chiusura: chiusura.query.data }), [visibili, chiusura.query.data]);
  const confrontoHrGlobale = useMemo(() => confrontaOreMensili(righe), [righe]);
  const righeConfronto = useMemo(() => !commessa && !squadra ? visibili : visibili.map(r => ({ ...r,
    celle: new Map([...r.celle].map(([giorno, c]) => [giorno, { ...c, oreCantiere: c.oreCantiere.filter(ore =>
      (!commessa || ore.orderId === commessa) && (!squadra || ore.team?.id === squadra)) }])),
  })), [visibili, commessa, squadra]);
  const confrontoDisponibile = cantiereDisponibile && !dati.cantiere.fetching;
  const confronto = useMemo(() => confrontaOreMensili(righeConfronto, { cantiereDisponibile: confrontoDisponibile }), [righeConfronto, confrontoDisponibile]);
  const esitoConsegna = statoConsegnaMensile({
    companyId: dati.companyId, mese, oggi, autorizzato: dati.allowed, admin: dati.isAdmin,
    fonti: query, verifiche: dati.verifiche, numeroGiornate: dati.giornate.data?.length ?? 0,
    oreHrValide: confrontoHrGlobale.giornateHr === (dati.giornate.data?.length ?? 0) &&
      (!confrontoHrGlobale.giornateHr || confrontoHrGlobale.oreHr !== null && confrontoHrGlobale.orePreviste !== null),
    aggiornamentoCantieri: dati.cantiere.allowed && !!dati.cantiere.fetching,
  });

  function apri(personaId: string, giorno: string, origine: HTMLElement) {
    apertura.current = origine;
    setSelezione({ personaId, giorno });
  }

  if (dati.allowed === false) return <p role="status" className="rounded-xl border bg-white p-4 text-sm">
    {dati.permissionsLoading ? t("Verifica dei permessi in corso…") : t("Prospetto non disponibile con i permessi attuali.")}
  </p>;

  return <section aria-label={t("Prospetto mensile presenze")} className="space-y-4">
    <dl aria-label={t("Riepilogo delle presenze filtrate")} className="grid grid-cols-2 gap-x-4 gap-y-2 border-b pb-3 xl:grid-cols-4">
      {[
        { label: t("Persone nel prospetto"), value: caricaHR || erroreHR ? "—" : riepilogo.persone, note: t("Nel periodo e nei filtri scelti"), icon: Users },
        { label: t("Ore HR registrate"), value: caricaHR || erroreHR ? "—" : riepilogo.oreHr == null ? t("Da verificare") : orePresenze(riepilogo.oreHr), note: t("Timbrature e giornate consolidate"), icon: Clock3 },
        { label: t("Ore cantiere approvate"), value: !cantiereDisponibile ? "—" : orePresenze(oreCantiere.approvate), note: oreCantiere.inAttesa && cantiereDisponibile ? t("{ore} in attesa", { ore: orePresenze(oreCantiere.inAttesa) }) : t("Fonte distinta dalle ore HR"), icon: Clock3, mobileNote: oreCantiere.inAttesa > 0 && cantiereDisponibile },
        { label: dati.isAdmin ? t("Stato per il consulente") : t("Giornate segnalate"), value: dati.isAdmin ? t(esitoConsegna.label) : caricaHR || erroreHR ? "—" : riepilogo.verifiche,
          note: dati.isAdmin ? esitoConsegna.totale != null && esitoConsegna.totale > 0 ? t("{n} controlli sull’intero mese", { n: esitoConsegna.totale }) : t(esitoConsegna.motivo) : t("Apri la giornata per i dettagli"),
          icon: TriangleAlert, statoConsegna: true, mobileNote: dati.isAdmin },
      ].map(item => <div key={item.label} className="min-w-0">
        <dt className="text-xs font-medium text-slate-600">{item.label}</dt>
        <dd className="mt-1 text-base font-semibold tabular-nums text-slate-950 sm:text-lg">{"statoConsegna" in item && item.statoConsegna ?
          <button type="button" ref={statoTrigger} aria-haspopup="dialog" aria-label={dati.isAdmin ? undefined : t("{n} giornate segnalate. Apri stato del mese", { n: item.value })}
            title={dati.isAdmin ? t(esitoConsegna.motivo) : t("Stato e controllo del mese")} onClick={() => setControlloAperto(true)}
            className={cn("min-h-6 text-left text-sm underline decoration-dotted underline-offset-4", dati.isAdmin && esitoConsegna.tipo === "pronto" ? "text-emerald-800" : dati.isAdmin && esitoConsegna.tipo === "da_verificare" ? "text-amber-800" : "text-slate-700")}>{item.value}</button> : item.value}
          <span className={cn("mt-1 text-xs font-normal text-muted-foreground", "mobileNote" in item && item.mobileNote ? "block" : "hidden sm:block")}>{item.note}</span>
        </dd>
      </div>)}
    </dl>
    <HrConfrontoMensile onApri={apri} confronto={confronto} caricamento={caricaHR} errore={erroreHR}
      cantieriAutorizzati={dati.cantiere.allowed} cantieriDisponibili={confrontoDisponibile}
      filtriCantiere={!!(commessa || squadra)} oreNonAttribuite={filtroPersonale || !confrontoDisponibile ? 0 :
        (nonAttribuite ?? []).filter(r => !commessa || r.orderId === commessa).reduce((sum, r) => sum + r.hours, 0)} />
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-0 flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input aria-label={t("Cerca persona nel prospetto")} placeholder={t("Cerca persona o reparto")} value={ricerca}
            className="min-h-11 bg-white pl-9" onChange={event => setRicerca(event.target.value)} /></div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" className="min-h-11" aria-expanded={filtriAperti} aria-controls="hr-mensile-filtri"
            onClick={() => setFiltriAperti(v => !v)}>{t("Filtri")}{(sede || commessa || squadra || soloVerifiche) && <span className="rounded bg-slate-100 px-1.5 text-xs">{[sede, commessa, squadra, soloVerifiche].filter(Boolean).length}</span>}</Button>
          {filtriAttivi && <Button variant="ghost" size="sm" className="min-h-11 gap-1 sm:min-h-9" onClick={() => { setRicerca(""); setSede(""); setCommessa(""); setSquadra(""); setSoloVerifiche(false); }}>
            <X aria-hidden="true" className="h-3.5 w-3.5" />{t("Azzera filtri")}</Button>}
        </div>
      </div>
      <div id="hr-mensile-filtri" hidden={!filtriAperti} className={cn("gap-2 rounded-lg bg-slate-50 p-2", filtriAperti && "grid sm:grid-cols-2 xl:grid-cols-4")}>
        <UniformSelect aria-label={t("Sede del profilo")} value={sede} onChange={event => setSede(event.target.value)}>
          <option value="">{t("Tutte le sedi")}</option>
          {dati.sedi.data?.map(s => <option value={s.id} key={s.id}>{s.nome}</option>)}
        </UniformSelect>
        {dati.cantiere.allowed && <UniformSelect aria-label={t("Commessa del prospetto")} value={commessa}
          onChange={event => setCommessa(event.target.value)} disabled={!cantiereDisponibile}>
          <option value="">{t("Tutte le commesse")}</option>
          {[...ordini].map(([id, nome]) => <option value={id} key={id}>{nome}</option>)}
        </UniformSelect>}
        {squadre.size > 0 && <UniformSelect aria-label={t("Squadra del rapportino")} value={squadra}
          onChange={event => setSquadra(event.target.value)}>
          <option value="">{t("Tutte le squadre")}</option>
          {[...squadre].map(([id, nome]) => <option value={id} key={id}>{nome}</option>)}
        </UniformSelect>}
        <Button size="sm" variant="outline" aria-pressed={soloVerifiche} onClick={() => setSoloVerifiche(v => !v)}
          className={cn("min-h-11 gap-2", soloVerifiche && "border-amber-300 bg-amber-50 text-amber-900")}>
          <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" />{t("Solo da verificare")}
        </Button>
      </div>
      {(squadra || commessa) && <p className="text-sm text-muted-foreground">{t("I filtri cantiere e squadra selezionano persone con ore attribuite nel mese. Le giornate HR di queste persone restano visibili.")}</p>}
      {filtroVerificheIncompleto && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {t("Il controllo completo delle verifiche non è disponibile: il filtro mostra solo i casi già individuati. Le esportazioni filtrate restano sospese finché i risultati non sono completi.")}
      </p>}
      {filtroPersonale && !!nonAttribuite?.length && <p role="status" className="text-sm text-muted-foreground">{t("Le ore senza persona non rientrano nei filtri personali. Rimuovi i filtri per includerle nel prospetto titolare e verificare il costo complessivo.")}</p>}
      {sede && <p className="text-sm text-muted-foreground">{t("Il filtro usa la sede attuale dell’anagrafica.")}</p>}
    </div>

    <OreMensiliDownload mese={mese} source="hr" companyId={dati.companyId}
      label={`${visibili.length === 1 ? t("1 persona") : t("{n} persone", { n: visibili.length })} · ${filtriAttivi ? t("filtri applicati") : t("tutto il prospetto")}`}
      disabled={caricaHR || erroreHR || filtroVerificheIncompleto || !chiusuraDisponibile || !visibili.length ||
        !!((squadra || commessa || soloVerifiche && dati.cantiere.allowed) && !cantiereDisponibile)}
      versioneDati={versioneDownload}
      scopeKey={JSON.stringify([sede, commessa, squadra, ricerca, soloVerifiche, dati.allowed, dati.cantiere.allowed])}
      azioniAggiuntive={[
        { id: "csv-hr", label: t("CSV consulente del lavoro"), disabled: caricaHR || erroreHR || filtroVerificheIncompleto || !chiusuraDisponibile || !consulente.dati.length,
          onSelect: () => scaricaProspettoMensile("consulente", meta, consulente.dati, consulente.colonne) },
        ...(dati.cantiere.allowed ? [
          { id: "csv-cantieri", ambito: "cantieri" as const, label: t("CSV responsabile di cantiere"), disabled: !cantiereDisponibile || filtroVerificheIncompleto || !chiusuraDisponibile || !cantiere.dati.length,
            onSelect: () => scaricaProspettoMensile("cantiere", meta, cantiere.dati, cantiere.colonne) },
          ...(dati.cantiere.showCosts ? [{ id: "csv-titolare", ambito: "costi" as const, label: t("CSV titolare"), disabled: !cantiereDisponibile || filtroVerificheIncompleto || !chiusuraDisponibile || !titolare.dati.length,
            onSelect: () => scaricaProspettoMensile("titolare", meta, titolare.dati, titolare.colonne) }] : []),
        ] : []),
      ]}
      prepara={(formato, companyName) => preparaOreMensiliHr({
        companyId: dati.companyId, companyName, month: mese, state: meta.stato, revision: meta.revisione, generatedAt: new Date().toISOString(),
        notes: [filtriAttivi ? "Ambito: tutte le persone risultanti dai filtri della vista, comprese le pagine successive." : "Ambito: tutte le persone nel prospetto del mese.",
          ...[ricerca.trim() && `Ricerca: ${ricerca.trim()}`, sede && `Sede attuale: ${dati.sedi.data?.find(s => s.id === sede)?.nome ?? "Sede selezionata"}`,
            commessa && `Commessa: ${ordini.get(commessa) ?? "Commessa selezionata"}`, squadra && `Squadra: ${squadre.get(squadra) ?? "Squadra selezionata"}`,
            soloVerifiche && "Filtro: solo persone da verificare"].filter((nota): nota is string => !!nota),
          ...((commessa || squadra) ? ["Cantiere e squadra selezionano le persone; le ore HR includono tutte le loro giornate del mese."] : [])],
      }, visibili, formato)} />

    {erroreHR ? <HrQueryError label={t("Prospetto presenze incompleto")} onRetry={() => Promise.all(query.map(q => q.refetch()))} /> :
      caricaHR ? <p role="status">{t("Caricamento prospetto mensile…")}</p> :
      <HrMensileGrid righe={visibili} giorni={giorni} oggi={oggi} onApri={apri} />}

    {dati.cantiere.allowed && dati.cantiere.error &&
      <HrQueryError label={t("Ore di cantiere non disponibili")} onRetry={dati.cantiere.retry} />}
    {dati.cantiere.allowed && dati.cantiere.loading && <p role="status">{t("Caricamento ore di cantiere…")}</p>}

    <Dialog open={controlloAperto} onOpenChange={setControlloAperto}>
      <DialogContent className="sm:max-w-2xl" onCloseAutoFocus={event => { event.preventDefault(); statoTrigger.current?.focus(); }}>
        <DialogHeader><DialogTitle>{t("Controllo mensile")}</DialogTitle>
          <DialogDescription className="first-letter:uppercase">{meseEsteso(mese)} · {dati.isAdmin ? t("Verifiche dell’intero mese, anche con filtri attivi.") : t("Stato del mese. Il controllo completo è riservato all’amministrazione.")}</DialogDescription>
        </DialogHeader>
        {controlloAperto && <section aria-label={t("Controllo e chiusura mensile")} className="space-y-3">
      <div className="flex justify-end">
        {dati.isAdmin && <Button variant="ghost" size="sm" className="min-h-11" disabled={dati.verifiche.isFetching || query.some(q => q.isFetching)}
          onClick={() => { void Promise.all(query.map(q => q.refetch())); if (dati.cantiere.allowed) dati.cantiere.retry(); }}>{t("Ricontrolla")}</Button>}
      </div>
      {dati.isAdmin && <>
        {dati.verifiche.isFetching && <p role="status">{t("Verifica del mese in corso…")}</p>}
        {dati.verifiche.isError && <HrQueryError label={t("Controlli di chiusura non disponibili")} onRetry={dati.verifiche.refetch} />}
        {!!stato?.totale && <>
          <p className="text-sm">{stato.totale === 1 ? t("1 elemento da verificare") : t("{n} elementi da verificare", { n: stato.totale })}</p>
          <label className="block max-w-md space-y-1 text-xs font-medium text-slate-600">
            <span>{t("Tipo di verifica")}</span>
            <UniformSelect value={tipoVerifica} className="min-h-11" onChange={event => { setTipoVerifica(event.target.value); setLimiteOstacoli(12); }}>
              <option value="">{t("Tutte le verifiche")}</option>
              {[...new Set(stato.ostacoli.map(o => o.tipo))].map(tipo => <option key={tipo} value={tipo}>{t(MOTIVI[tipo])}</option>)}
            </UniformSelect>
          </label>
          <ul className="divide-y rounded-lg border">
            {ostacoliMostrati.slice(0, limiteOstacoli).map((blocco, indice) => {
              const persona = blocco.profilo_id ? dati.persone.data?.find(p => p.id === blocco.profilo_id) : null;
              const apribile = persona && blocco.data && righe.some(r => r.persona.id === persona.id);
              const giorno = blocco.data;
              const nominativi = persona ? `${persona.nome} ${persona.cognome}` : dati.cantiere.allowed && blocco.tipo === "rapportino_attesa"
                ? [...new Set((registro ?? []).filter(r => r.reportId === blocco.record_id).map(r => dipendenti.get(r.employeeId)).filter(Boolean))].join(", ") : "";
              return <li key={indice} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
                <div><p className="font-medium">{t(MOTIVI[blocco.tipo])}</p>
                  <p>{[nominativi, giorno && dataEstesa(giorno), blocco.order_id && ordini.get(blocco.order_id)].filter(Boolean).join(" · ")}</p></div>
                {blocco.tipo === "richiesta" ? <Link className="text-primary underline" to={percorsoRichiesta(blocco.record_id)}>{t("Apri richiesta")}</Link> :
                  blocco.tipo === "calendario" ? <Link className="text-primary underline" to={percorsoProfilo(blocco.profilo_id)}>{t("Apri profilo")}</Link> :
                  blocco.tipo === "rapportino_senza_persona" && dati.cantiere.allowed ?
                    <Link className="text-primary underline" to={`/azienda/personale?tab=presenze&vista_presenze=cantieri&mese=${mese}#ore-senza-attribuzione`}>{t("Apri ore da attribuire")}</Link> :
                  blocco.order_id && dati.cantiere.allowed ? <Link className="text-primary underline" to={percorsoRapportino(mese, blocco.record_id)}>{t("Apri rapportino")}</Link> :
                  apribile && giorno ? <Button variant="outline" size="sm" onClick={event => apri(persona.id, giorno, event.currentTarget)}>{t("Apri giornata")}</Button> :
                  <Link className="text-primary underline" to={percorsoProfilo(blocco.profilo_id)}>{t("Apri profili")}</Link>}
              </li>;
            })}
          </ul>
          {limiteOstacoli < ostacoliMostrati.length &&
            <Button variant="outline" size="sm" onClick={() => setLimiteOstacoli(v => v + 12)}>{t("Mostra altre verifiche")}</Button>}
          {stato.totale > stato.ostacoli.length && <p className="text-sm text-muted-foreground">{t("La lista mostra le prime {n} verifiche del periodo.", { n: stato.ostacoli.length })}</p>}
        </>}
        {stato && !stato.totale && <p className="text-sm">{esitoConsegna.tipo === "pronto" ? t("Controlli completati. Il mese può essere chiuso.") : t(esitoConsegna.motivo)}</p>}
      </>}
      <HrMonthClosure month={mese} ready={esitoConsegna.tipo === "pronto"} controller={chiusura} />
      {dati.cantiere.allowed && <div className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-sm">
        <Link className="text-primary underline" to={percorsoRapportino(mese)}>{t("Rapportini del periodo e documenti PDF")}</Link>
        {dati.cantiere.showCosts && cantiereDisponibile && commessa && <Link className="text-primary underline" to={`/azienda/ordini/${commessa}?tab=finanza`}>{t("Apri Economia")}</Link>}
      </div>}
    </section>}
      </DialogContent>
    </Dialog>

    <Dialog open={!!caseSelezionato} onOpenChange={open => { if (!open) setSelezione(null); }}>
      <DialogContent className="sm:max-w-2xl" onCloseAutoFocus={event => { event.preventDefault(); if (apertura.current?.isConnected) apertura.current.focus(); else statoTrigger.current?.focus(); }}>
        {selezione && caseSelezionato && <DettaglioGiorno persona={caseSelezionato.persona} giorno={selezione.giorno} oggi={oggi}
          mese={mese} cella={caseSelezionato.celle.get(selezione.giorno)} ordini={ordini} correggeCantieri={dati.cantiere.canEdit}
          mostraCosti={dati.cantiere.showCosts} commessa={commessa}
          puoRettificare={dati.puoRettificare && chiusuraDisponibile && !chiuso}
          puoInserire={dati.cantiere.canEdit && chiusuraDisponibile && !chiuso} />}
      </DialogContent>
    </Dialog>
  </section>;
}

const dataEstesa = (giorno: string) => new Date(`${giorno}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "long", day: "numeric", month: "long" });
const meseEsteso = (mese: string) => new Date(`${mese}-01T12:00:00`).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });

function DettaglioGiorno({ persona, giorno, cella, ordini, correggeCantieri, mese, oggi, mostraCosti, puoInserire, puoRettificare, commessa }: {
  persona: PersonaMensile; giorno: string; cella?: CellaMensile; ordini: Map<string, string>; correggeCantieri: boolean; mese: string; oggi: string;
  mostraCosti: boolean; puoInserire: boolean; puoRettificare: boolean; commessa: string;
}) {
  const t = useT();
  const g = cella?.giornata;
  const percorso = new URLSearchParams({ tab: "presenze", vista_presenze: "cantieri", mese, ore_giorno: giorno, ore_persona: persona.employee_id ?? "" });
  if (commessa) percorso.set("ore_commessa", commessa);
  return <>
    <DialogHeader>
      <DialogTitle>{persona.nome} {persona.cognome}</DialogTitle>
      <DialogDescription className="first-letter:uppercase">{dataEstesa(giorno)}</DialogDescription>
    </DialogHeader>
    <div className="space-y-4 text-sm">
      {g && <section>
        <h4 className="font-medium">{t("Giornata HR")}</h4>
        <p>{t(statoPresenzaHr(g.stato ?? "").label)} · {g.ore_lavorate != null ? orePresenze(Number(g.ore_lavorate)) : t("Ore da verificare")}</p>
        {!!g.ore_straordinario && <p>{t("Straordinario incluso")} · {orePresenze(Number(g.ore_straordinario))}</p>}
        {g.source && <p>{t("Fonte")} · {g.source === "hr_richiesta" ? t("Richiesta HR") : g.source === "campo" ? t("Rapportino approvato") : g.source}</p>}
      </section>}
      {cella?.richieste.map(r => <p key={r.id}><Link to={percorsoRichiesta(r.id)} className="text-primary underline">{t(statoPresenzaHr(r.tipo).label)}</Link> · {r.stato === "approvata" ? t("Approvata") : t("In attesa")}
        {r.ore_richieste != null && ` · ${orePresenze(Number(r.ore_richieste))}`}{r.data_inizio !== r.data_fine && ` (${t("totale richiesta")})`}</p>)}
      {!!cella?.timbrature.length && <section>
        <h4 className="font-medium">{t("Timbrature")}</h4>
        <ul className="list-inside list-disc">
          {cella.timbrature.map(p => <li key={p.id}>{p.ora_evento?.slice(0, 5)} · {t(p.tipo)}{p.fonte && ` · ${p.fonte}`}</li>)}
        </ul>
      </section>}
      {!!cella?.oreCantiere.length && <section>
        <h4 className="font-medium">{t("Ore di cantiere")}</h4>
        <ul className="space-y-2">
          {cella.oreCantiere.map(r => <li key={r.key} className="rounded border p-2">
            <Link className="text-primary underline" to={percorsoRapportino(mese, r.reportId)}>{ordini.get(r.orderId) ?? t("Apri rapportino")}</Link>
            <p>{orePresenze(r.hours)} · {r.pending ? t("In attesa") : t("Confermate")} · {r.office ? t("Ufficio") : t("Rapportino")}</p>
            {r.activity && <p>{r.activity}</p>}
            {r.hourType && <p>{t(r.hourType)}</p>}
            {r.team && <p>{r.team.name}</p>}
            {mostraCosti && !r.pending && <p>{r.cost == null ? t("Costo da valorizzare") : formatCurrency(r.cost)}</p>}
          </li>)}
        </ul>
      </section>}
      {!cella && <p>{t("Nessuna registrazione per la giornata.")}</p>}
      {cella && anomalieCella(cella, oggi).map(a => <p className="rounded bg-amber-50 p-2 text-amber-900" key={a}>{t(a)}</p>)}
      {puoRettificare && giorno <= oggi && <HrMensileRettifica key={`${giorno}:${g?.updated_at ?? ""}`}
        profiloId={persona.id} giorno={giorno} cella={cella} cantieri={{ nomi: ordini, modificabili: correggeCantieri }} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3">
      {puoInserire && persona.employee_id && giorno <= oggi &&
        <Button asChild size="sm" variant="outline"><Link to={`/azienda/personale?${percorso}`}>{t("Registra ore di cantiere")}</Link></Button>}
      <Link className="text-primary underline" to={percorsoRichiesta()}>{t("Apri richieste HR")}</Link>
      {!!cella?.timbrature.length && <Link className="text-primary underline" to={`/azienda/personale?tab=timbrature&hr_giorno=${giorno}&hr_profilo=${persona.id}`}>{t("Apri registro timbrature")}</Link>}
      </div>
    </div>
  </>;
}
