import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BriefcaseBusiness, Check, Download, FileSpreadsheet, FileText, HardHat, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { UniformSelect } from "@/components/ui/uniform-select";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { useAuth } from "@/contexts/AuthContext";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { useHrMensile } from "@/hooks/useHrMensile";
import { useHrMonthClosure } from "@/hooks/useHrMonthClosure";
import { costiOreIndividuali } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { preparaPacchettoHr, type DestinatarioHrExport } from "@/lib/personale/hrExportModel";
import { leggiAnagraficaHrExport } from "@/lib/personale/leggiAnagraficaHrExport";
import { useGrigliaMensile } from "./HrMensileGrid";
import { etichetteAnagraficheHr } from "@/lib/personale/hrAnagraficheControllo";
import { cn } from "@/lib/utils";

const DESTINATARI = {
  consulente: {
    nome: "Consulente del lavoro",
    contenuto: "Foglio presenze: una riga per persona, i giorni in colonna, i totali in fondo. Dietro, dettaglio e anagrafica.",
  },
  cantiere: {
    nome: "Responsabile di cantiere",
    contenuto: "Nominativi, mansioni, riepilogo e dettaglio delle ore di cantiere, comprese quelle ancora da attribuire.",
  },
  commercialista: {
    nome: "Commercialista",
    contenuto: "Ore per giorno e commessa, cantieri per settimana, presenze e costi disponibili.",
  },
  anagrafica: {
    nome: "Anagrafica del personale",
    contenuto: "Nominativi, codice fiscale, matricola, dati contrattuali, mansione, reparto e sede.",
  },
} satisfies Record<DestinatarioHrExport, { nome: string; contenuto: string }>;

const FORMATI = {
  xlsx: { label: "Scarica Excel", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", icona: FileSpreadsheet },
  pdf: { label: "Scarica PDF", mime: "application/pdf", icona: FileText },
};
type Formato = keyof typeof FORMATI;
const ICONE_DESTINATARI = { consulente: UsersRound, cantiere: HardHat, commercialista: BriefcaseBusiness, anagrafica: FileText };

export function HrExportDialog({ mese, initialDestination = "consulente", onClose, onControllaAnagrafiche }: {
  mese: string;
  initialDestination?: "consulente" | "cantiere";
  onClose: () => void;
  onControllaAnagrafiche?: () => void;
}) {
  const t = useT();
  const { effectiveCompany, user, role, viewAsUserId, viewAsRole, selectedMultiCompanyId } = useAuth();
  const p = costiOreIndividuali(usePermissions());
  const [richiesta, setRichiesta] = useState<DestinatarioHrExport>(initialDestination);
  const accessoCantieri = p.canViewOrders && p.canViewEmployees && p.canViewGiornaleLavori;
  const richiestaEffettiva = (richiesta === "cantiere" || richiesta === "commercialista") && !accessoCantieri || richiesta === "commercialista" && !p.canViewCosts ? "consulente" : richiesta;
  const includeHr = richiestaEffettiva === "consulente" || richiestaEffettiva === "commercialista";
  const caricaRapportini = accessoCantieri && richiestaEffettiva !== "anagrafica";
  const dati = useHrMensile(mese, { includeHr, includeCantiere: caricaRapportini });
  const calendario = useHrFestivita();
  const chiusura = useHrMonthClosure(mese).query;
  const griglia = useGrigliaMensile(mese, dati, { includeHr, includeCantiere: caricaRapportini });
  const [persona, setPersona] = useState("");
  const [inattivi, setInattivi] = useState(false);
  const [sceltaPdf, setTipoPdf] = useState<"commesse" | "sintesi" | "completo">("sintesi");
  const [inCorso, setInCorso] = useState<{ contesto: object; chiave: string; formato: Formato } | null>(null);
  const [esito, setEsito] = useState<{ chiave: string; testo: string; errore: boolean } | null>(null);
  const operazione = useRef<AbortController | null>(null);
  const accesso = useRef("");

  const companyId = effectiveCompany?.id;
  const autorizzato = !!companyId && !!user?.id && !p.isLoading && !p.actionPolicyInvalid && p.canViewPersone && dati.allowed;
  const permessoCantiere = autorizzato && accessoCantieri && dati.cantiere.allowed;
  const permessoCosti = permessoCantiere && p.canViewCosts && dati.cantiere.showCosts;
  const datiCantiere = permessoCantiere && !dati.cantiere.loading && !dati.cantiere.error ? dati.cantiere.data : undefined;
  const destinatari: DestinatarioHrExport[] = ["consulente", "anagrafica"];
  if (permessoCantiere) destinatari.splice(1, 0, "cantiere");
  if (permessoCosti) destinatari.splice(destinatari.length - 1, 0, "commercialista");
  const destinatario = destinatari.includes(richiestaEffettiva) ? richiestaEffettiva : "consulente";
  const tipoPdf = sceltaPdf === "commesse" && destinatario !== "commercialista" ? "sintesi" : sceltaPdf;
  const chiave = JSON.stringify([user?.id, companyId, role, viewAsUserId, viewAsRole, selectedMultiCompanyId, p.actionPermissionsRevision, mese, autorizzato, permessoCantiere, permessoCosti, !!datiCantiere, destinatario, persona, inattivi, tipoPdf]);
  const identitaContesto = useMemo(() => ({ chiave }), [chiave]);
  useLayoutEffect(() => {
    accesso.current = chiave;
    return () => {
      accesso.current = "";
      operazione.current?.abort();
      operazione.current = null;
    };
  }, [chiave]);

  const dettaglioCantiere = destinatario === "commercialista" || destinatario === "cantiere";
  const richiedeCantiere = dettaglioCantiere || (destinatario === "consulente" && permessoCantiere);
  const queries = [dati.persone, dati.sedi, ...(includeHr ? [dati.giornate, dati.richieste, dati.timbrature] : [])];
  const erroreHR = queries.some(query => query.isError);
  const caricamentoHR = queries.some(query => !query.isSuccess);
  const caricaFonti = autorizzato && (calendario.isLoading || caricamentoHR && !erroreHR || richiedeCantiere && dati.cantiere.loading);
  const includeCantiere = richiedeCantiere && !!datiCantiere;
  const verifica = includeHr && dati.isAdmin && dati.verifiche.isSuccess && !dati.verifiche.isFetching ? dati.verifiche.data : undefined;
  const controlloCompleto = !!verifica && verifica.totale === verifica.ostacoli.length;
  const opzioniPersona = useMemo(() => {
    const nelPeriodo = new Set(griglia.map(riga => riga.persona.id));
    return (dati.persone.data ?? []).filter(p => nelPeriodo.has(p.id) || inattivi);
  }, [griglia, dati.persone.data, inattivi]);
  const etichette = useMemo(() => {
    try { return { valide: true, valori: etichetteAnagraficheHr(opzioniPersona) }; }
    catch { return { valide: false, valori: new Map<string, string>() }; }
  }, [opzioniPersona]);
  const etichettePersona = etichette.valori;
  const nomiUguali = [...etichettePersona.values()].some(label => / · Profilo \d+$/.test(label));
  const selezionate = opzioniPersona.filter(p => !persona || p.id === persona);
  const idsSelezionati = new Set(selezionate.map(p => p.id));
  const giornateIncluse = includeHr ? griglia.filter(r => idsSelezionati.has(r.persona.id))
    .reduce((n, r) => n + [...r.celle.values()].filter(c => !!c.giornata).length, 0) : 0;
  const personaValida = !persona || opzioniPersona.some(p => p.id === persona);
  const busy = inCorso?.contesto === identitaContesto ? inCorso.formato : null;
  const esitoVisibile = esito?.chiave === chiave ? esito : null;
  const impossibile = !autorizzato || caricaFonti || erroreHR || !etichette.valide || !personaValida || (richiedeCantiere && !datiCantiere);
  const haDati = opzioniPersona.length > 0 || !persona && dettaglioCantiere
    && (!!datiCantiere?.lines.length || !!datiCantiere?.unassigned.length);
  const descrizioneSintesi = destinatario === "anagrafica" ? "Identificativi, contratto e organizzazione essenziale." :
    destinatario === "cantiere" ? "Ore per profilo, quote da attribuire e verifiche." :
      destinatario === "commercialista" ? "Totali HR, ore dei cantieri e costi disponibili." : "Foglio presenze, totali per persona e verifiche.";

  const opzioniPdf: [typeof sceltaPdf, string, string][] = [
    ["sintesi", "Sintesi del mese", descrizioneSintesi],
    ["completo", "Fascicolo completo", "Tutti i dettagli previsti per il destinatario."],
  ];
  if (destinatario === "commercialista") {
    opzioniPdf.unshift(["commesse", "Ore per commessa", "Scheda per operaio, totali per commessa, settimane, assenze e differenze."]);
  }

  function chiudi() {
    operazione.current?.abort();
    onClose();
  }

  async function scarica(formato: Formato) {
    if (impossibile || !haDati || !companyId || !effectiveCompany || accesso.current !== chiave || operazione.current) return;
    const controller = new AbortController();
    operazione.current = controller;
    setInCorso({ contesto: identitaContesto, chiave, formato });
    setEsito(null);
    const controllaContesto = () => {
      controller.signal.throwIfAborted();
      if (accesso.current !== chiave) throw new DOMException("Contesto dell’esportazione cambiato", "AbortError");
    };
    try {
      const persone = opzioniPersona.filter(p => !persona || p.id === persona);
      const ids = new Set(persone.map(p => p.id));
      const rows = griglia.filter(r => ids.has(r.persona.id));
      const anagrafiche = await leggiAnagraficaHrExport(companyId, [...ids], destinatario, controller.signal);
      controllaContesto();

      const lineePersona = dettaglioCantiere ? rows.flatMap(r => [...r.celle.values()].flatMap(c => c.oreCantiere)) : [];
      const rapportiniPersona = new Set(lineePersona.map(r => r.reportId));
      const ostacoli = (verifica?.ostacoli ?? []).filter(o =>
        (dettaglioCantiere || !o.order_id && !o.tipo.startsWith("rapportino")) && (!persona || o.profilo_id === persona ||
          !o.profilo_id && !!o.record_id && rapportiniPersona.has(o.record_id)));
      const statoSalvato = !chiusura.isFetching && chiusura.data?.company_id === companyId && chiusura.data.mese === `${mese}-01` ? chiusura.data : null;
      const statoMese = statoSalvato
        ? (statoSalvato.stato === "chiuso" ? t("Chiuso") : t("Aperto"))
        : chiusura.isSuccess && !chiusura.isFetching && chiusura.data === null ? t("Aperto") : t("Da verificare");
      const puoIncludereCosti = includeCantiere && permessoCosti && destinatario === "commercialista";
      const righeDocumento = destinatario === "anagrafica" ? [] : rows.map(r => ({
        ...r, celle: new Map([...r.celle].map(([giorno, c]) => [giorno, {
          ...(destinatario === "cantiere" ? { timbrature: [], richieste: [] } : c),
          oreCantiere: !includeCantiere ? [] : dettaglioCantiere
            ? c.oreCantiere.map(r => puoIncludereCosti ? r : { ...r, cost: null })
            : [false, true].flatMap<DailyHoursLine>(pending => {
              const gruppo = c.oreCantiere.filter(line => line.pending === pending);
              return gruppo.length ? [{
                day: giorno, pending, hours: gruppo.reduce((sum, line) => sum + line.hours, 0),
                key: String(pending), reportId: "", employeeId: "", orderId: "", updatedAt: "",
                office: false, note: null, cost: null,
              }] : [];
            }),
        }])),
      }));
      const pacchetto = preparaPacchettoHr({
        companyId, companyName: effectiveCompany.name, month: mese, state: statoMese, revision: statoSalvato?.revisione ?? null,
        recipient: destinatario, generatedAt: new Date().toISOString(), people: anagrafiche, rows: righeDocumento,
        siteLines: dettaglioCantiere
          ? (persona ? lineePersona : datiCantiere?.lines ?? []).map(r => puoIncludereCosti ? r : { ...r, cost: null }) : [],
        unassigned: dettaglioCantiere && !persona ? datiCantiere?.unassigned ?? [] : [],
        dettagliCommesse: puoIncludereCosti ? new Map(datiCantiere?.orders.map(o => [o.id, o])) : undefined,
        orders: new Map(dettaglioCantiere ? datiCantiere?.orders.map(o => [o.id, o.name]) : []),
        sites: new Map((dati.sedi.data ?? []).map(s => [s.id, s.nome])),
        canReadSites: includeCantiere, canReadCosts: puoIncludereCosti,
        obstacles: ostacoli, preflightComplete: controlloCompleto, festivita: calendario.data,
      });
      const { creaHrPdf, creaHrXlsx } = await import("@/lib/personale/hrExportDocuments");
      controllaContesto();
      const { preparaSintesiHr } = formato === "pdf" && tipoPdf !== "completo" ? await import("@/lib/personale/hrExportSummary") : { preparaSintesiHr: undefined };
      controllaContesto();
      const bytes = formato === "xlsx" ? await creaHrXlsx(pacchetto) : new Uint8Array(await creaHrPdf(preparaSintesiHr ? preparaSintesiHr(pacchetto, tipoPdf === "commesse") : pacchetto));
      controllaContesto();
      scaricaBlob(new Blob([bytes], { type: FORMATI[formato].mime }), `personale-${mese}-${destinatario}${formato === "pdf" && tipoPdf !== "completo" ? `-${tipoPdf}` : ""}.${formato}`);
      setEsito({ chiave, testo: t("Download avviato."), errore: false });
    } catch (error) {
      if (!controller.signal.aborted && accesso.current === chiave) {
        setEsito({ chiave, testo: error instanceof Error ? error.message : t("Impossibile preparare il documento."), errore: true });
      }
    } finally {
      if (operazione.current === controller) {
        operazione.current = null;
        setInCorso(null);
      }
    }
  }

  return <Dialog open onOpenChange={open => { if (!open) chiudi(); }}>
    <DialogContent struttura="scorrevole" className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Download aria-hidden="true" className="size-5" />{t("Esporta personale")}</DialogTitle>
        <DialogDescription>{new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${mese}-01T12:00:00Z`))}{" · "}{t("Scegli il destinatario, le persone e il contenuto del PDF.")}</DialogDescription>
      </DialogHeader>
      {autorizzato ? <fieldset disabled={!!busy} className="space-y-5">
        <fieldset><legend className="mb-2 text-sm font-semibold">{t("1. Per chi prepari il file?")}</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("Destinatario")}>
            {destinatari.map(id => { const Icona = ICONE_DESTINATARI[id]; return <label key={id} className={cn("relative flex min-h-20 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary", destinatario === id ? "border-blue-700 bg-blue-50/60" : "border-slate-200 hover:bg-slate-50")}>
              <input type="radio" name="destinatario-export-hr" className="sr-only" aria-label={t(DESTINATARI[id].nome)} value={id} checked={destinatario === id} onChange={() => { setRichiesta(id); setTipoPdf(id === "commercialista" ? "commesse" : "sintesi"); setEsito(null); }} />
              <Icona aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-600" />
              <span className="min-w-0 flex-1"><span className="block pr-4 text-sm font-semibold">{t(DESTINATARI[id].nome)}</span><span className="mt-1 block text-xs leading-relaxed text-slate-600">{t(DESTINATARI[id].contenuto)}</span></span>
              {destinatario === id && <Check aria-hidden="true" className="absolute right-2 top-3 size-4 text-blue-700" />}
            </label>; })}
          </div>
        </fieldset>
        <div className="space-y-1">
          <Label htmlFor="hr-export-person" className="font-semibold">{t("2. Quali persone includere?")}</Label>
          <UniformSelect id="hr-export-person" className="h-11 w-full rounded-md border bg-background px-3 text-sm"
            aria-label={t("Persona")} value={persona} disabled={caricaFonti} onChange={event => { setPersona(event.target.value); setEsito(null); }}>
            <option value="">{t(inattivi ? "Tutti i profili dell’azienda" : "Tutto il personale del periodo")}</option>
            {!personaValida && <option value={persona} disabled>{t("Persona non disponibile")}</option>}
            {opzioniPersona.map(p => <option value={p.id} key={p.id}>{etichettePersona.get(p.id)}</option>)}
          </UniformSelect>
          <label className="flex min-h-11 items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" className="size-4 accent-blue-700" checked={inattivi}
            onChange={event => { setInattivi(event.target.checked); setEsito(null); }} />
          {t("Includi anche i profili senza attività nel periodo")}
          </label>
          {nomiUguali && <div className="flex flex-col gap-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <p>{t("Ci sono nomi uguali: nel selettore trovi reparto e periodo per distinguerli.")}</p>
            {onControllaAnagrafiche && <Button variant="link" className="min-h-11 shrink-0 self-start p-0 text-xs text-amber-950 underline sm:self-auto" onClick={onControllaAnagrafiche}>{t("Confronta le anagrafiche")}</Button>}
          </div>}
        </div>
        <fieldset><legend className="mb-2 text-sm font-semibold">{t("3. Contenuto del PDF")}</legend>
          <div className={cn("grid gap-2", destinatario === "commercialista" ? "sm:grid-cols-3" : "grid-cols-2")} role="radiogroup" aria-label={t("Contenuto PDF")}>
            {opzioniPdf.map(([id, label, descrizione]) =>
              <label key={id} className={cn("min-h-20 cursor-pointer rounded-xl border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary", tipoPdf === id ? "border-blue-700 bg-blue-50/60" : "border-slate-200 hover:bg-slate-50")}>
                <input type="radio" className="sr-only" name="contenuto-pdf-hr" checked={tipoPdf === id} aria-label={t(label)} onChange={() => setTipoPdf(id)} />
                <span className="block text-sm font-semibold">{t(label)}</span><span className="mt-1 block text-xs text-slate-600">{t(descrizione)}</span>
              </label>)}
          </div>
          <p className="mt-2 text-xs text-slate-500">{t(destinatario === "consulente" ? "L’Excel si apre sul foglio presenze. Gli altri fogli contengono il dettaglio." : destinatario === "commercialista" ? "In Excel clicca sul nome nel foglio Mese per aprire la scheda individuale. Puoi filtrare i dettagli per persona, commessa e giorno." : "L’Excel contiene sempre tutti i fogli di dettaglio per il destinatario scelto.")}</p>
        </fieldset>
        {!caricaFonti && !erroreHR && <section aria-label={t("Contenuto dell’esportazione")} className="rounded-xl bg-slate-100 p-3 text-xs text-slate-700" aria-live="polite">
          <p className="font-semibold">{t("Nel documento")}: {t(selezionate.length === 1 ? "1 profilo" : "{n} profili", { n: selezionate.length })}{includeHr ? ` · ${t(giornateIncluse === 1 ? "1 giornata HR" : "{n} giornate HR", { n: giornateIncluse })}` : ""}</p>
          <p className="mt-1">{t("Il file copre il mese selezionato. I filtri della tabella valgono solo per la consultazione.")}</p>
        </section>}
      </fieldset> : <p role="status" className="text-sm text-slate-700">
        {p.isLoading ? t("Verifica dei permessi in corso…") : t("Esportazione del personale non disponibile con i permessi attuali.")}
      </p>}

      {autorizzato && (erroreHR || richiedeCantiere && !datiCantiere && !caricaFonti) && <p role="alert" className="text-sm text-destructive">
        {erroreHR ? t("Impossibile caricare tutti i registri HR del periodo.") : t("Impossibile caricare le ore di cantiere del periodo.")}
        {" "}<Button variant="link" className="h-auto p-0" onClick={() => {
          if (erroreHR) {
            for (const query of queries) if (query.isError) void query.refetch();
          } else {
            dati.cantiere.retry();
          }
        }}>{t("Riprova")}</Button>
      </p>}
      {autorizzato && !etichette.valide && <p role="alert" className="text-sm text-destructive">{t("Le anagrafiche ricevute non permettono una selezione univoca. Ricarica l’elenco del personale.")}</p>}
      {autorizzato && !impossibile && !haDati && <p role="status" className="text-sm text-slate-700">{t("Nessuna registrazione o persona disponibile per questa selezione.")}</p>}
      {autorizzato && !impossibile && destinatario !== "anagrafica" && (!controlloCompleto || !!verifica?.totale) && <p className="rounded-md bg-amber-50 p-2.5 text-xs text-amber-950">
        {controlloCompleto ? t("Il file riporta le anomalie rilevate nel periodo.") : t("Il file indicherà che i controlli del mese sono incompleti o indisponibili.")}
      </p>}
      {busy && <p role="status" className="text-sm text-slate-700">{t("Preparazione del documento…")}</p>}
      {!busy && caricaFonti && <p role="status" className="text-sm text-slate-700">{t("Caricamento dei dati del periodo…")}</p>}
      {esitoVisibile && <p role={esitoVisibile.errore ? "alert" : "status"} className={esitoVisibile.errore ? "text-sm text-destructive" : "text-sm text-slate-700"}>{esitoVisibile.testo}</p>}

      <DialogFooter className="grid grid-cols-2 gap-2 sm:flex sm:flex-row">
        <Button type="button" variant="outline" className="min-h-11 max-sm:hidden" onClick={chiudi}>{t("Chiudi")}</Button>
        {(Object.keys(FORMATI) as Formato[]).map(formato => {
          const { icona: Icona, label } = FORMATI[formato];
          return <Button key={formato} type="button" className="h-auto min-h-11 gap-2 whitespace-normal" variant={formato === "pdf" ? "default" : "outline"}
            disabled={impossibile || !haDati || !!busy} onClick={() => void scarica(formato)}>
            <Icona aria-hidden="true" className="size-4" />{t(destinatario === "commercialista" ? formato === "pdf" ? "Scarica PDF per commercialista" : "Scarica Excel dettagliato" : label)}
          </Button>;
        })}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
