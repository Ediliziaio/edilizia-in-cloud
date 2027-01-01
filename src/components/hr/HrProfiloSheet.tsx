import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useForm } from "react-hook-form";
import { Benvenuto, invita, numeroLibero, type Linea } from "./LinkWhatsAppPersonale";
import { numeroWhatsAppOperativo } from "../../../supabase/functions/_shared/telefonoE164";
import { WhatsAppPersonale } from "./WhatsAppPersonale";
import { PresenzeDaOrario } from "./PresenzeDaOrario";
import { ContrattoPersonaSection } from "./ContrattoPersonaSection";
import { SchedaAnagrafica } from "./scheda/SchedaAnagrafica";
import { SchedaRuolo } from "./scheda/SchedaRuolo";
import { CostoNuovaPersona, SaldiInGiorni, SchedaContratto } from "./scheda/SchedaContratto";
import { SchedaAccessi } from "./scheda/SchedaAccessi";
import { Campo, SezioneScheda } from "./scheda/CampiScheda";
import { DotazioniPersona, PagamentiPersona, PresenzePersona, SaldiPersona } from "./scheda/RiepiloghiPersona";
import { ContrattoNuovaPersona, SceltaRapporto, type Rapporto } from "./scheda/SceltaRapporto";
import { DocumentiNuovaPersona } from "./scheda/DocumentiNuovaPersona";
import { caricaDocumentiPersona, type DocumentoDaCaricare } from "@/lib/personale/documentiNuovaPersona";
import { normalizeHrCostSave, type HrCostSaveDraft } from "@/lib/personale/laborCostPlan";
import { useSalvaCostoPersona } from "@/hooks/useOperai";
import { useQueryClient } from "@tanstack/react-query";
import { DatiMancanti } from "./scheda/DatiMancanti";
import { caricaFotoPersona, FotoPersona } from "./scheda/FotoPersona";
import { useDatiRichiesti } from "@/hooks/useDatiRichiesti";
import { deleteHrFile } from "@/hooks/useHrDocumenti";
import { datiMancanti } from "@/lib/personale/datiMancanti";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { BozzeScheda, type Bozza } from "./scheda/bozze";
import { profiloAttivoAllaData } from "@/lib/personale/statoContratto";
import { normalizzaOrario } from "@/lib/personale/orarioLavoro";
import { campiModificati, nuovoProfilo, profiloAggiornato, pulisciProfilo, unisciAggiornamento } from "@/lib/personale/schedaPersona";
import { AccessoAppInScheda } from "@/components/manodopera/AccessoAppOperaio";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CostoPersonaHr } from "@/components/hr/CostoPersonaHr";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { TesserinoQrUfficio } from "@/components/hr/TesserinoQrUfficio";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { accessoPiattaforma, ETICHETTA_ACCESSO, spiegazioneAccesso } from "@/lib/hr/accessoPiattaforma";
import { useUpdateHrProfilo } from "@/hooks/useOrganigramma";
import { useCreateHrProfilo } from "@/hooks/useCreateHrProfilo";
import { useHrMansioni } from "@/hooks/useHrMansioni";
import { useHrSiteAuthorization } from "@/hooks/useHrSedi";
import { useHrSiteReferences } from "@/hooks/useHrSiteReferences";
import type { HrProfilo } from "@/types/hr";
import { HrDocumentiSection } from "@/components/hr/HrDocumentiSection";
import { HrAssenzeSection } from "@/components/hr/HrAssenzeSection";
import { HrRuoloObiettiviTab } from "@/components/hr/HrRuoloObiettiviTab";
import { statoBreve, type PersonaOggi } from "@/lib/personale/attesiOggi";
import { useIsMobile } from "@/hooks/use-mobile";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Save, Loader2, User, Target, FileText, CalendarDays, Briefcase, Smartphone, Phone, Clock, Banknote, Truck, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
import { normalizeHrNumbers } from "@/lib/personale/profileNumbers";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { datiContrattoLavoro } from "@/lib/contratti/contrattiDaModello";

const ContrattoDaModelloDialog = lazy(() => import("@/components/condizioni/ContrattoDaModelloDialog"));
import { azioneNegata, costiSchedaPersona } from "@/lib/authorization/consultazioniAccess";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profilo: HrProfilo | null;
  allProfili: HrProfilo[];
  onApriProfilo?: (persona: HrProfilo) => void;
  /** Dopo «Crea la scheda»: di solito si apre la sua pagina. */
  onCreata?: (id: string) => void;
  /** Aprendo dalla colonna «Costo orario» la scheda parte già dal costo. */
  apriSuCosto?: boolean;
  /** Dall'organigramma, per scegliere il nuovo responsabile: la scheda parte da quel campo. */
  apriSuResponsabile?: boolean;
  /** Dalla pagina della persona: la scheda parte da questa voce e, se c'è, da questo campo. */
  apriSu?: { scheda: string; campo?: string } | null;
  /** Dove risulta oggi: si legge in testata. */
  oggi?: PersonaOggi;
}

export function HrProfiloSheet(props: Props) {
  const t = useT();
  const permissions = usePermissions();
  const canEdit = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || (permissions.canEditPersone && !azioneNegata(permissions, "can_view_persone.7")));
  // Chi apre tiene la persona com'era al clic: qui si usa sempre la versione aggiornata dell'elenco.
  const profilo = useMemo(() => profiloAggiornato(props.profilo, props.allProfili), [props.profilo, props.allProfili]);
  if (canEdit) return <HrProfiloEditor {...props} profilo={profilo} />;
  return <Dialog open={props.open && !!props.profilo} onOpenChange={props.onOpenChange}>
    <DialogContent aria-describedby={undefined} className="top-1/2 w-[calc(100%-1.5rem)] rounded-xl sm:max-w-lg"><DialogHeader className="pr-8"><DialogTitle>{props.profilo?.nome} {props.profilo?.cognome}</DialogTitle></DialogHeader>
      {props.profilo?.lavora_in_cantiere && <AccessoAppInScheda profiloId={props.profilo.id} />}
      <p className="mt-2 text-sm text-muted-foreground">{t("Profilo organizzativo · sola lettura")}</p>
      <dl className="mt-6 space-y-4"><div><dt>{t("Ruolo")}</dt><dd>{props.profilo?.mansione || t("Da definire")}</dd></div>
        <div><dt>{t("Reparto")}</dt><dd>{props.profilo?.reparto || t("Da definire")}</dd></div></dl>
    </DialogContent>
  </Dialog>;
}

/** Le schede che scrivono sullo stesso modulo: un solo «Salva», fisso in basso, le salva tutte insieme. */
const CAMPI_ORARIO = new Set<string>(["orario_inizio", "orario_fine", "pausa_pranzo_inizio", "pausa_pranzo_fine", "pausa_pranzo_minuti", "ore_giornaliere"]);
const CON_MODULO = ["anagrafica", "ruolo", "contratto", "accessi"];
const normalizza = (v?: string | null) => (v ?? "").trim().toLocaleLowerCase("it");

function HrProfiloEditor({ open, onOpenChange, profilo, allProfili, onApriProfilo, onCreata, apriSuCosto, apriSuResponsabile, apriSu, oggi }: Props) {
  const telefonino = useIsMobile(640);
  const [rapporto, setRapporto] = useState<Rapporto | null>(null);
  const t = useT();
  const conferma = useConfirm();
  const updateMutation = useUpdateHrProfilo();
  const createMutation = useCreateHrProfilo();
  const siteAccess = useHrSiteAuthorization();
  const siteReferences = useHrSiteReferences("hr", { enabled: open, revision: siteAccess.revision });
  const sedi = siteReferences.data ?? [];
  const isEditing = !!profilo;
  const [tab, setTab] = useState("anagrafica");
  const [contrattoAperto, setContrattoAperto] = useState(false);
  // Una scheda già aperta resta montata: cambiando scheda non si perdono le bozze (costo, WhatsApp).
  const [visitate, setVisitate] = useState<string[]>([]);
  const [tuttiICampi, setTuttiICampi] = useState(false);
  // Riquadri con un salvataggio proprio (costo, CCNL, Cassa, WhatsApp) che hanno qualcosa di scritto e non salvato.
  const [bozze, setBozze] = useState<Record<string, Bozza>>({});
  const segnaBozza = useCallback((id: string, bozza: Bozza | null) => setBozze(({ [id]: _via, ...altre }) => bozza ? { ...altre, [id]: bozza } : altre), []);
  const primaBozza = Object.values(bozze)[0];

  const companyIdAttiva = useEffectiveCompanyId();
  const permessi = usePermissions();
  const adminWa = permessi.isAdmin;
  const [numeroWa, setNumeroWa] = useState("");
  const [lineaWa, setLineaWa] = useState<Linea | null>(null);
  const [invioWa, setInvioWa] = useState(false);
  const catalogo = useHrMansioni(open ? companyIdAttiva : null);
  const { data: utentiAzienda } = useCompanyStaffUsers(companyIdAttiva);
  const accesso = profilo ? accessoPiattaforma(profilo, utentiAzienda) : null;

  const form = useForm<Partial<HrProfilo>>({ defaultValues: profilo || nuovoProfilo() });
  const { handleSubmit, reset, setValue, getValues, watch } = form;
  /** I dati salvati da cui è partito il modulo: dicono cosa è stato modificato davvero. */
  const base = useRef<Partial<HrProfilo>>(profilo || nuovoProfilo());
  const modificati = campiModificati(base.current, watch());
  const [foto, setFoto] = useState<File | null>(null);
  const [invioFoto, setInvioFoto] = useState(false);
  /** Scelti mentre la persona non c'è ancora: partono dopo la creazione. */
  const [documentiNuovi, setDocumentiNuovi] = useState<DocumentoDaCaricare[]>([]);
  const [invioDocumenti, setInvioDocumenti] = useState(false);
  const [costoNuovo, setCostoNuovo] = useState<HrCostSaveDraft>({});
  const salvaCosto = useSalvaCostoPersona();
  const costoScritto = Object.fromEntries(Object.entries(costoNuovo).filter(([, v]) => v?.trim())) as HrCostSaveDraft;
  const conCosto = Object.keys(costoScritto).length > 0;
  const qc = useQueryClient();
  const daSalvare = modificati.length > 0 || !!foto || documentiNuovi.length > 0 || conCosto;
  const { richiesti } = useDatiRichiesti(open ? companyIdAttiva : null);
  const mancanti = isEditing ? datiMancanti(watch(), richiesti) : [];

  const nuovoOperaio = !profilo && adminWa && !!watch("lavora_in_cantiere");
  useEffect(() => {
    setNumeroWa("");
    setLineaWa(null);
  }, [open, companyIdAttiva, nuovoOperaio]);

  const [nome, cognome, email, cf] = watch(["nome", "cognome", "email", "codice_fiscale"]).map(normalizza);
  const corrispondenze = allProfili.filter(p => p.id !== profilo?.id && (
    isEditing ? !!cf && cf !== normalizza(profilo?.codice_fiscale) && cf === normalizza(p.codice_fiscale) :
    (cf && normalizza(p.codice_fiscale) === cf) || (email && normalizza(p.email) === email) ||
    (nome && cognome && normalizza(p.nome) === nome && normalizza(p.cognome) === cognome)));
  const stessoCf = corrispondenze.some(p => cf && normalizza(p.codice_fiscale) === cf);

  /* Il Badge ID è unico per azienda: se è già di un altro, il salvataggio
     falliva con «Esiste già un elemento con questi dati», che non dice quale
     dato. Lo diciamo prima, con il nome di chi lo sta usando. */
  const badge = normalizza(watch("badge_id"));
  const badgeOccupatoDa = badge
    ? allProfili.find(p => p.id !== profilo?.id && normalizza(p.badge_id) === badge)
    : undefined;
  const nomeBadge = badgeOccupatoDa && `${badgeOccupatoDa.nome} ${badgeOccupatoDa.cognome}`.trim();

  const vaiA = (scheda: string) => {
    setTab(scheda);
    setVisitate(v => v.includes(scheda) ? v : [...v, scheda]);
  };

  const vaiAlCampo = (scheda: string, campo: string) => {
    vaiA(scheda);
    setTuttiICampi(true); // sul telefono il campo può essere fra quelli nascosti
    // La scheda può non essere ancora disegnata: si aspetta il giro dopo.
    setTimeout(() => { const el = document.getElementById(campo); el?.scrollIntoView?.({ block: "center" }); el?.focus(); }, 60);
  };

  // Torna sempre alla prima scheda quando si apre un profilo diverso.
  useEffect(() => {
    if (!open) return;
    const prima = apriSu?.scheda ?? (apriSuCosto ? "contratto" : apriSuResponsabile ? "ruolo" : "anagrafica");
    const campo = apriSu?.campo ?? (apriSuResponsabile ? "hr-responsabile" : null);
    setTab(prima);
    setRapporto(null);
    setVisitate([prima]);
    setTuttiICampi(!!campo); // sul telefono il campo sta fra quelli nascosti
    setFoto(null);
    setDocumentiNuovi([]);
    setCostoNuovo({});
    if (!campo) return;
    const attesa = setTimeout(() => { const el = document.getElementById(campo); el?.scrollIntoView?.({ block: "center" }); el?.focus(); }, 60);
    return () => clearTimeout(attesa);
  }, [open, profilo?.id, apriSuCosto, apriSuResponsabile, apriSu?.scheda, apriSu?.campo]);

  const descendantIds = useMemo(() => {
    if (!profilo?.id) return new Set<string>();
    const descendants = new Set<string>();
    let changed = true;

    while (changed) {
      changed = false;
      for (const candidate of allProfili) {
        const parentId = candidate.responsabile_id;
        if (parentId && (parentId === profilo.id || descendants.has(parentId)) && !descendants.has(candidate.id)) {
          descendants.add(candidate.id);
          changed = true;
        }
      }
    }

    return descendants;
  }, [allProfili, profilo?.id]);

  /* Alla riapertura si riparte dai dati salvati. Se invece la stessa persona si aggiorna a scheda aperta (un altro
     salvataggio, la lista che si ricarica) ciò che è stato scritto resta: prima spariva senza dirlo. */
  const aperta = useRef("");
  useEffect(() => {
    if (!open) { aperta.current = ""; return; }
    const chiave = profilo?.id ?? "nuovo";
    if (aperta.current !== chiave) {
      aperta.current = chiave;
      base.current = profilo ?? nuovoProfilo();
      reset(base.current);
      return;
    }
    if (!profilo || profilo === base.current) return;
    const unione = unisciAggiornamento(base.current, getValues(), profilo);
    // Stesso campo cambiato da due parti: si tengono i dati di partenza, così il salvataggio avvisa invece di sovrascrivere.
    if (!unione) return;
    base.current = profilo;
    reset(profilo);
    for (const [campo, valore] of Object.entries(unione)) setValue(campo as keyof HrProfilo, valore as never, { shouldDirty: true });
  }, [open, profilo, reset, getValues, setValue]);

  const isPending = invioWa || invioFoto || invioDocumenti || updateMutation.isPending || createMutation.isPending;

  const abbandona = async () => {
    if (isPending) return false;
    if (!daSalvare && !primaBozza) return true;
    return conferma({
      title: t("Uscire senza salvare?"),
      description: t("Le modifiche a questa scheda non sono ancora salvate."),
      confirmLabel: t("Esci senza salvare"),
      cancelLabel: t("Continua a modificare"),
      variant: "destructive",
    });
  };
  const cambiaApertura = async (aperto: boolean) => {
    if (aperto || await abbandona()) onOpenChange(aperto);
  };

  /* Un collegamento verso un'altra pagina (Richieste, mezzi) smonta la scheda: prima si chiede, poi si segue. */
  const seguiComunque = useRef(false);
  const primaDiUscire = async (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || link.target === "_blank" || e.metaKey || e.ctrlKey || seguiComunque.current || (!daSalvare && !primaBozza && !isPending)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!await abbandona()) return;
    seguiComunque.current = true;
    link.click();
    seguiComunque.current = false;
  };

  const onSubmit = async (data: Partial<HrProfilo>) => {
    if (isPending) return;
    const ferma = (scheda: string, messaggio: string) => { vaiA(scheda); toast.error(messaggio); };
    if (stessoCf) return ferma("anagrafica", t("Esiste già un profilo con questo codice fiscale."));
    if (nomeBadge) return ferma("accessi", t("Il Badge ID è già assegnato a {nome}: scegline uno diverso o lascialo vuoto.", { nome: nomeBadge }));

    const sanitized = pulisciProfilo(data) as Partial<HrProfilo> & { wa_iniziale?: string };
    if (!sanitized.nome || !sanitized.cognome) return ferma("anagrafica", t("Nome e cognome sono obbligatori"));

    if (profilo?.id && sanitized.responsabile_id) {
      if (sanitized.responsabile_id === profilo.id) return ferma("ruolo", t("Un profilo non può essere responsabile di sé stesso"));
      if (descendantIds.has(sanitized.responsabile_id)) return ferma("ruolo", t("Non puoi assegnare come responsabile un collaboratore già sotto questo profilo"));
    }
    if (!siteAccess.assign || !siteReferences.isSuccess) delete sanitized.sede_id;
    if (sanitized.sede_id && sanitized.sede_id !== profilo?.sede_id && !sedi.some((s) => s.id === sanitized.sede_id)) return ferma("ruolo", t("La sede selezionata non è valida per questa azienda"));

    try { Object.assign(sanitized, normalizeHrNumbers(sanitized as Record<string, unknown>)); }
    catch (error) { return ferma("contratto", error instanceof Error ? error.message : t("Controlla orario e saldi")); }
    if (sanitized.data_assunzione && sanitized.data_cessazione && sanitized.data_cessazione < sanitized.data_assunzione)
      return ferma("contratto", t("La cessazione precede l’assunzione."));
    sanitized.attivo = profiloAttivoAllaData(sanitized as Parameters<typeof profiloAttivoAllaData>[0]);
    // Le ore al giorno si ricalcolano solo se l'orario è stato toccato: chi corregge un telefono non deve cambiarle.
    if (!profilo || modificati.some((k) => CAMPI_ORARIO.has(k))) {
      try { Object.assign(sanitized, normalizzaOrario(sanitized)); }
      catch (error) { return ferma("contratto", error instanceof Error ? error.message : t("Controlla orario e saldi")); }
    }

    if (profilo) {
      if (foto) {
        setInvioFoto(true);
        try { sanitized.foto_url = await caricaFotoPersona(profilo, foto); }
        catch (e) { toast.error(messaggioErrore(e, t("Foto non caricata. Riprova."))); return; }
        finally { setInvioFoto(false); }
      }
      try { await updateMutation.mutateAsync({ ...sanitized, id: profilo.id }); }
      catch {
        if (foto && sanitized.foto_url) void deleteHrFile(sanitized.foto_url).catch((): void => undefined); // non resta un file di nessuno
        return; // la mutazione mostra l'errore, la scheda resta aperta con ciò che è stato scritto
      }
      if (foto && profilo.foto_url) void deleteHrFile(profilo.foto_url).catch((): void => undefined);
      setFoto(null);
      // Un riquadro con il suo salvataggio ha ancora una bozza: la scheda resta aperta, altrimenti andrebbe persa.
      if (primaBozza) {
        base.current = { ...base.current, ...data, foto_url: sanitized.foto_url ?? null }; // solo ciò che è partito, non quello scritto nel frattempo
        vaiA(primaBozza.scheda);
        toast.info(t("Resta da salvare: {nome}", { nome: primaBozza.nome }));
        return;
      }
    } else {
      const numero = nuovoOperaio && numeroWa.trim() ? numeroWhatsAppOperativo(numeroWa) : null;
      if (nuovoOperaio && numeroWa.trim() && !numero) return ferma("accessi", t("Controlla il numero WhatsApp"));
      if (numero && companyIdAttiva) {
        setInvioWa(true);
        try {
          if (!await numeroLibero(companyIdAttiva, numero)) return ferma("accessi", t("Numero già associato. Verifica la scheda esistente."));
          sanitized.wa_iniziale = "+" + numero;
        } catch { toast.error(t("Verifica del numero non disponibile. Riprova.")); return; }
        finally { setInvioWa(false); }
      }
      if (conCosto) {
        try { normalizeHrCostSave(costoScritto); }
        catch (e) { return ferma("contratto", messaggioErrore(e, t("Controlla orario e saldi"))); }
      }
      let id: string;
      try { id = await createMutation.mutateAsync(sanitized); }
      catch { return; }
      if (numero && lineaWa && companyIdAttiva) {
        setInvioWa(true);
        try { await invita(companyIdAttiva, numero, lineaWa, { hr: id }); }
        catch { toast.error(t("Profilo creato. Verifica l’avviso in WhatsApp prima di riprovare.")); }
        finally { setInvioWa(false); }
      }
      if (companyIdAttiva && (documentiNuovi.length || foto || conCosto)) {
        setInvioDocumenti(true);
        const fuori: string[] = [];
        if (conCosto) await salvaCosto.mutateAsync({ ...costoScritto, persona: id }).catch(() => fuori.push(t("Costo per le commesse")));
        if (foto) {
          try { await updateMutation.mutateAsync({ id, foto_url: await caricaFotoPersona({ id, company_id: companyIdAttiva }, foto) }); }
          catch { fuori.push(t("Foto")); }
        }
        fuori.push(...await caricaDocumentiPersona(companyIdAttiva, id, documentiNuovi));
        setInvioDocumenti(false);
        for (const k of ["hr-scadenze-counts", "hr-scadenze-azienda"]) void qc.invalidateQueries({ queryKey: [k] });
        // La persona c'è: si dice solo che cosa manca, senza rifarla.
        if (fuori.length) toast.error(t("Persona creata, ma manca ancora: {nomi}. Aggiungi il resto dalla sua pagina.", { nomi: fuori.join(", ") }), { duration: 12000 });
      }
      onOpenChange(false);
      onCreata?.(id);
      return;
    }
    onOpenChange(false);
  };

  const conModulo = CON_MODULO.includes(tab);
  const extra = tuttiICampi ? "" : "max-sm:hidden";
  const vedeCosto = !!permessi.canViewPersone && !!costiSchedaPersona(permessi).canViewCosts;
  const vedePagamenti = !!permessi.isAdmin || !!permessi.canViewBilling;
  const vedeDotazioni = !!permessi.isAdmin || permessi.canViewMezzi === true;
  const scegliRapporto = !isEditing && !rapporto;
  const schede = [
    { value: "anagrafica", label: t("Dati"), icon: User },
    { value: "ruolo", label: t("Ruolo"), icon: Target },
    { value: "contratto", label: t("Contratto e saldi"), icon: Briefcase },
    // Quello che si accumula lavorando appartiene a una persona già salvata.
    ...(isEditing ? [
      { value: "documenti", label: t("Documenti e corsi"), icon: FileText },
      { value: "presenze", label: t("Presenze"), icon: Clock },
      { value: "assenze", label: t("Ferie e assenze"), icon: CalendarDays },
      ...(vedePagamenti ? [{ value: "pagamenti", label: t("Pagamenti"), icon: Banknote }] : []),
      ...(vedeDotazioni ? [{ value: "dotazioni", label: t("Dotazioni"), icon: Truck }] : []),
    ] : [{ value: "documenti", label: documentiNuovi.length ? `${t("Documenti")} (${documentiNuovi.length})` : t("Documenti"), icon: FileText }]),
    { value: "accessi", label: t("App e accessi"), icon: Smartphone },
  ];
  const prossima = isEditing ? undefined : schede[schede.findIndex((x) => x.value === tab) + 1];
  const pannello = (value: string) => ({
    value,
    forceMount: (visitate.includes(value) || undefined) as true | undefined,
    className: "relative m-0 min-h-0 flex-1 overflow-y-auto px-6 py-5 data-[state=inactive]:hidden max-sm:px-4 max-sm:py-4", // relative: gli elementi nascosti dei menu non allungano il riquadro
  });
  const mostraTutti = !tuttiICampi && (
    <Button type="button" variant="outline" className="w-full sm:hidden" onClick={() => setTuttiICampi(true)}>{t("Mostra tutti i campi")}</Button>
  );

  const whatsapp = open && companyIdAttiva && profilo?.employee_id
    ? <WhatsAppPersonale azienda={companyIdAttiva} id={profilo.employee_id} />
    : nuovoOperaio && companyIdAttiva ? (
      <SezioneScheda titolo={t("WhatsApp operativo")} descrizione={t("Per inviare bolle e rapportini senza account. Anche il telefono ordinario può essere riconosciuto.")}>
        <Campo id="nuovo-whatsapp" etichetta={t("Numero WhatsApp (facoltativo)")}>
          <Input type="tel" placeholder="+39 333 1234567" value={numeroWa} onChange={e => { setNumeroWa(e.target.value); setLineaWa(null); }} />
        </Campo>
        {numeroWhatsAppOperativo(numeroWa) && <Benvenuto azienda={companyIdAttiva} value={lineaWa} onChange={setLineaWa} />}
      </SezioneScheda>
    ) : profilo && adminWa ? (
      <p className="text-xs text-muted-foreground">{t("Per il WhatsApp operativo attiva «Lavora in cantiere» e salva. Per chi lavora in ufficio vale il telefono del suo profilo.")}</p>
    ) : null;

  return (
    <Dialog open={open} onOpenChange={(v) => void cambiaApertura(v)}>
      <DialogContent aria-describedby={undefined} onClickCapture={(e) => void primaDiUscire(e)} className={cn("top-1/2 flex w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden rounded-xl p-0 max-sm:top-0 max-sm:translate-y-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)]", scegliRapporto ? "max-w-lg" : "h-[min(88dvh,52rem)] max-w-5xl")}>
        <DialogHeader className="shrink-0 border-b border-slate-100 px-6 pb-3 pt-4 max-sm:px-4 max-sm:pb-3 max-sm:pt-4">
          {isEditing && profilo ? (
            <div className="flex items-center gap-3.5 pr-8">
              <FotoPersona profilo={profilo} file={foto} onFile={setFoto} />
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-left text-lg leading-tight">
                  {profilo.nome} {profilo.cognome}
                </DialogTitle>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {profilo.mansione && (
                    <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                      <Briefcase className="h-3 w-3 text-orange-500" />
                      {profilo.mansione}
                    </span>
                  )}
                  {profilo.reparto && <span className="text-slate-400">· {profilo.reparto}</span>}
                  {oggi && <span className={cn("font-medium", oggi.gruppo === "manca" ? "text-orange-700 dark:text-orange-300" : "text-foreground")}><span className="max-sm:hidden">· </span>{t("Oggi")}: {t(statoBreve(oggi))}{oggi.ora && oggi.gruppo !== "non_timbra" ? ` ${oggi.ora}` : ""}</span>}
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-5 px-1.5 py-0 text-[11px] font-medium",
                      profilo.attivo
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-slate-50 text-slate-500",
                    )}
                  >
                    {profilo.attivo ? t("Attivo") : t("Cessato")}
                  </Badge>
                </div>
                {/* Una scheda del personale non è un accesso: qui si legge se
                    questa persona entra davvero nel gestionale. */}
                {profilo.lavora_in_cantiere && <AccessoAppInScheda profiloId={profilo.id} />}
                {!profilo.lavora_in_cantiere && accesso && (
                  <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
                    <span
                      className={cn(
                        "font-medium",
                        accesso.stato === "entra" ? "text-emerald-700" : "text-slate-600",
                      )}
                    >
                      {ETICHETTA_ACCESSO[accesso.stato]}
                    </span>{" "}
                    · {spiegazioneAccesso(accesso)}
                  </p>
                )}
              </div>
              {(profilo.telefono || profilo.telefono_privato) && (
                <Button aria-label={t("Chiama")} asChild variant="outline" size="sm" className="shrink-0 max-sm:h-11 max-sm:w-11 max-sm:p-0">
                  <a href={`tel:${(profilo.telefono || profilo.telefono_privato)!.replace(/[^\d+]/g, "")}`} aria-label={t("Chiama {nome}", { nome: `${profilo.nome} ${profilo.cognome}` })}><Phone className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="max-sm:hidden">{t("Chiama")}</span></a>
                </Button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3.5 pr-8">
              {!scegliRapporto && <FotoPersona profilo={{ nome: watch("nome"), cognome: watch("cognome"), colore_avatar: watch("colore_avatar") } as HrProfilo} file={foto} onFile={setFoto} />}
              <DialogTitle className="text-left">{t("Nuova persona")}</DialogTitle>
            </div>
          )}
        </DialogHeader>
        <DatiMancanti mancanti={mancanti} onVai={vaiAlCampo} />
        {scegliRapporto ? <SceltaRapporto onScelta={setRapporto} /> : <BozzeScheda.Provider value={segnaBozza}>
        {/* Computer: le voci stanno a sinistra, tutte in vista. Telefono: una riga che scorre. */}
        <Tabs key={profilo?.id ?? "nuovo"} value={tab} onValueChange={vaiA} orientation={telefonino ? "horizontal" : "vertical"} className="flex min-h-0 flex-1 max-sm:flex-col">
          <TabsList className="flex h-auto shrink-0 justify-start gap-1 !rounded-none !border-0 !border-slate-200 dark:!border-slate-700 bg-transparent !shadow-none p-2 sm:w-48 sm:flex-col sm:items-stretch sm:overflow-y-auto sm:!border-r sm:p-3 max-sm:w-full max-sm:overflow-x-auto max-sm:!border-b max-sm:px-3 max-sm:py-1.5">
            {schede.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value}
                className="tap-compact flex shrink-0 items-center justify-start gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-muted data-[state=active]:bg-orange-50 data-[state=active]:text-orange-800 data-[state=active]:shadow-none max-sm:h-10 max-sm:py-0 max-sm:text-xs">
                <Icon className="h-4 w-4 max-sm:hidden" aria-hidden="true" />
                <span>{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent {...pannello("anagrafica")}>
            <form id="scheda-anagrafica" onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              {corrispondenze.length > 0 && <div role="status" className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm">
                <p className="font-medium">{stessoCf ? t("Codice fiscale già presente") : t("Verifica se la persona è già in azienda")}</p>
                {corrispondenze.map(p => <div key={p.id} className="flex items-center justify-between gap-2">
                  <span>{p.nome} {p.cognome} · {p.mansione || t("Mansione da definire")}{!p.attivo && ` ${t("· Inattivo")}`}</span>
                  {onApriProfilo && <Button type="button" size="sm" variant="link" onClick={async () => { if (await abbandona()) onApriProfilo(p); }}>{t("Apri profilo")}</Button>}
                </div>)}
              </div>}
              {!isEditing && <p className="text-sm text-muted-foreground">{t("Obbligatori solo nome e cognome. Se hai già contratto e documenti, passa dalle altre voci e salvi tutto insieme.")}</p>}
              {rapporto && !isEditing && <ContrattoNuovaPersona rapporto={rapporto} valore={watch("tipo_contratto") ?? ""} onCambia={(v) => setValue("tipo_contratto", v as HrProfilo["tipo_contratto"], { shouldDirty: true })} />}
              <SchedaAnagrafica form={form} extra={extra} conProvincia={allProfili.some((p) => "provincia_residenza" in p)} />
              {mostraTutti}
            </form>
          </TabsContent>

          <TabsContent {...pannello("ruolo")}>
            <div className="space-y-6">
              <form id="scheda-ruolo" onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                <SchedaRuolo form={form} profiloId={profilo?.id} allProfili={allProfili} esclusi={descendantIds} sedi={sedi} puoAssegnare={siteAccess.assign && siteReferences.isSuccess}
                  mansioni={catalogo.data ?? []} catalogoInErrore={!!catalogo.isError} ricaricaCatalogo={() => void catalogo.refetch()} extra={extra} />
                {mostraTutti}
              </form>
              {profilo && <HrRuoloObiettiviTab profilo={profilo} mansioneId={watch("mansione_id") ?? null}
                mansione={watch("mansione") ?? null}
                responsabilita={watch("responsabilita") ?? []}
                onResponsabilita={(v) => setValue("responsabilita", v, { shouldDirty: true })} />}
            </div>
          </TabsContent>

          <TabsContent {...pannello("contratto")}>
            <div className="space-y-6">
              <form id="scheda-contratto" onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                <SchedaContratto form={form} nuovo={!isEditing} extra={extra} />
                {!profilo && vedeCosto && <CostoNuovaPersona costo={costoNuovo} onCambia={setCostoNuovo} />}
              </form>
              {/* Da qui in giù ogni riquadro ha il suo salvataggio e sta fuori dal modulo: prima «Invio» in un importo
                  salvava la scheda, la chiudeva e perdeva la bozza del costo. */}
              {profilo && companyIdAttiva && <PresenzeDaOrario company={companyIdAttiva} profile={profilo.id} />}
              {profilo && vedeCosto && (
                <details open={apriSuCosto || undefined} className="rounded-lg border p-3"
                  ref={(el) => { if (el && apriSuCosto && !el.dataset.mostrato) { el.dataset.mostrato = "1"; el.scrollIntoView?.({ block: "start" }); } }}>
                  <summary className="cursor-pointer text-sm font-medium">{t("Costo per le commesse")}</summary>
                  <div className="pt-3"><CostoPersonaHr key={profilo.id} profiloId={profilo.id} inScheda /></div>
                </details>
              )}
              {profilo && permessi.canEditPersone && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                  <span className="text-sm text-muted-foreground">{t("Dal tuo modello di «Contratti e condizioni», coi dati di questa persona.")}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setContrattoAperto(true)}><FileText className="mr-1.5 h-4 w-4" />{t("Contratto da firmare")}</Button>
                </div>
              )}
              {contrattoAperto && profilo && (
                <Suspense fallback={null}>
                  <ContrattoDaModelloDialog ambito="lavoro" onChiudi={() => setContrattoAperto(false)} nomeFile={`Contratto ${profilo.nome} ${profilo.cognome}`} {...datiContrattoLavoro(profilo)} />
                </Suspense>
              )}
              {profilo && companyIdAttiva
                ? <ContrattoPersonaSection companyId={companyIdAttiva} profiloId={profilo.id} persona={watch()} saldiInGiorni={<SaldiInGiorni form={form} />} />
                : <p className="text-sm text-muted-foreground">{t("Crea il profilo per configurare il CCNL con decorrenza e i saldi in ore.")}</p>}
              {mostraTutti}
            </div>
          </TabsContent>

          <TabsContent {...pannello("accessi")}>
            <div className="space-y-6">
              <form id="scheda-accessi" onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                <SchedaAccessi form={form} badgeOccupatoDa={nomeBadge} userId={profilo?.user_id} extra={extra} />
                {mostraTutti}
              </form>
              {whatsapp}
              {profilo?.lavora_in_cantiere && <TesserinoQrUfficio profiloId={profilo.id}
                nome={[profilo.nome, profilo.cognome].filter(Boolean).join(" ")} puoModificare />}
            </div>
          </TabsContent>

          {!profilo && <TabsContent {...pannello("documenti")}><DocumentiNuovaPersona documenti={documentiNuovi} onCambia={setDocumentiNuovi} /></TabsContent>}
          {profilo && <TabsContent {...pannello("documenti")}><HrDocumentiSection profiloId={profilo.id} companyId={profilo.company_id} /></TabsContent>}
          {profilo && <TabsContent {...pannello("presenze")}><PresenzePersona persona={profilo} /></TabsContent>}
          {profilo && <TabsContent {...pannello("assenze")}><div className="space-y-5"><SaldiPersona persona={profilo} /><HrAssenzeSection profiloId={profilo.id} companyId={profilo.company_id} userId={profilo.user_id} /></div></TabsContent>}
          {profilo && vedePagamenti && <TabsContent {...pannello("pagamenti")}><PagamentiPersona persona={profilo} /></TabsContent>}
          {profilo && vedeDotazioni && <TabsContent {...pannello("dotazioni")}><DotazioniPersona profiloId={profilo.id} /></TabsContent>}
        </Tabs>
        </BozzeScheda.Provider>}

        {scegliRapporto ? null : (conModulo || daSalvare || !isEditing) ? (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t px-6 py-3 max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <p role="status" aria-label={t("Stato della scheda")} className="mr-auto text-xs text-muted-foreground">{daSalvare && isEditing ? t("Modifiche non salvate") : ""}</p>
            {!isEditing && !daSalvare && <Button type="button" variant="ghost" onClick={() => setRapporto(null)}><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{t("Indietro")}</Button>}
            <Button type="button" variant="outline" disabled={isPending} onClick={() => void cambiaApertura(false)} className="max-sm:hidden">{daSalvare ? t("Annulla") : t("Chiudi")}</Button>
            {prossima && <Button type="button" variant="outline" disabled={isPending} onClick={() => vaiA(prossima.value)}>{t("Avanti: {nome}", { nome: prossima.label })}</Button>}
            <Button type={conModulo ? "submit" : "button"} form={conModulo ? `scheda-${tab}` : undefined}
              onClick={conModulo ? undefined : () => void handleSubmit(onSubmit)()}
              disabled={isPending || stessoCf || !!badgeOccupatoDa || (isEditing && !daSalvare)} className="max-sm:flex-1">
              {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="mr-2 h-4 w-4" aria-hidden="true" />}
              {isEditing ? t("Salva") : t("Crea la scheda")}
            </Button>
          </div>
        ) : (
          <p className="shrink-0 border-t px-6 py-3 text-xs text-muted-foreground max-sm:px-4">{["presenze", "pagamenti", "dotazioni"].includes(tab) ? t("Qui si consulta: per cambiare segui il collegamento.") : t("Qui ogni modifica si salva subito.")}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
