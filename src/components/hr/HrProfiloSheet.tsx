import { Benvenuto, invita, numeroLibero, type Linea } from "./LinkWhatsAppPersonale";
import { numeroWhatsAppOperativo } from "../../../supabase/functions/_shared/telefonoE164";
import { WhatsAppPersonale } from "./WhatsAppPersonale";
import { PresenzeDaOrario } from "./PresenzeDaOrario";
import { profiloAttivoAllaData } from "@/lib/personale/statoContratto";
import { OrarioPersonaFields } from "./OrarioPersonaFields";
import { normalizzaOrario } from "@/lib/personale/orarioLavoro";
import { ContrattoPersonaSection } from "./ContrattoPersonaSection";
import { NUOVO_PROFILO_CONTRATTO } from "@/lib/personale/nuovoProfilo";
import { AccessoAppInScheda } from "@/components/manodopera/AccessoAppOperaio";
import { UniformSelect } from "@/components/ui/uniform-select";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { CostoPersonaHr } from "@/components/hr/CostoPersonaHr";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { TesserinoQrUfficio } from "@/components/hr/TesserinoQrUfficio";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { accessoPiattaforma, ETICHETTA_ACCESSO, spiegazioneAccesso } from "@/lib/hr/accessoPiattaforma";
import { useUpdateHrProfilo } from "@/hooks/useOrganigramma";
import { useCreateHrProfilo } from "@/hooks/useCreateHrProfilo";
import { useHrMansioni } from "@/hooks/useHrMansioni";
import { useHrSedi } from "@/hooks/useHrSedi";
import type { HrProfilo } from "@/types/hr";
import { HrDocumentiSection } from "@/components/hr/HrDocumentiSection";
import { HrAssenzeSection } from "@/components/hr/HrAssenzeSection";
import { HrRuoloObiettiviTab } from "@/components/hr/HrRuoloObiettiviTab";
import { MezziInCaricoProfilo } from "@/components/mezzi/MezziInCaricoProfilo";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Save, Loader2, Info, User, Target, FileText, CalendarDays, Briefcase } from "lucide-react";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
import { normalizeHrNumbers } from "@/lib/personale/profileNumbers";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { datiContrattoLavoro } from "@/lib/contratti/contrattiDaModello";
import { LinguaAppDipendente } from "@/components/hr/LinguaAppDipendente";

const ContrattoDaModelloDialog = lazy(() => import("@/components/condizioni/ContrattoDaModelloDialog"));

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profilo: HrProfilo | null;
  allProfili: HrProfilo[];
  onApriProfilo?: (persona: HrProfilo) => void;
  /** Aprendo dalla colonna «Costo orario» la scheda parte già dal costo. */
  apriSuCosto?: boolean;
}

const TIPO_CONTRATTO_OPTIONS = [
  { value: "indeterminato", label: "Indeterminato" },
  { value: "determinato", label: "Determinato" },
  { value: "apprendistato", label: "Apprendistato" },
  { value: "tirocinio", label: "Tirocinio" },
  { value: "consulenza", label: "Consulenza" },
  { value: "part_time", label: "Part Time" },
  { value: "interinale", label: "Interinale" },
  { value: "collaborazione", label: "Collaborazione" },
  { value: "partita_iva", label: "Partita IVA" },
  { value: "stagionale", label: "Stagionale" },
];

export function HrProfiloSheet(props: Props) {
  const t = useT();
  const permissions = usePermissions();
  const canEdit = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditPersone);
  if (canEdit) return <HrProfiloEditor {...props} />;
  return <Dialog open={props.open && !!props.profilo} onOpenChange={props.onOpenChange}>
    <DialogContent aria-describedby={undefined} className="top-1/2 w-[calc(100%-1.5rem)] rounded-xl sm:max-w-lg"><DialogHeader className="pr-8"><DialogTitle>{props.profilo?.nome} {props.profilo?.cognome}</DialogTitle></DialogHeader>
      {props.profilo?.lavora_in_cantiere && <AccessoAppInScheda profiloId={props.profilo.id} />}
      <p className="mt-2 text-sm text-muted-foreground">{t("Profilo organizzativo · sola lettura")}</p>
      <dl className="mt-6 space-y-4"><div><dt>{t("Ruolo")}</dt><dd>{props.profilo?.mansione || t("Da definire")}</dd></div>
        <div><dt>{t("Reparto")}</dt><dd>{props.profilo?.reparto || t("Da definire")}</dd></div></dl>
    </DialogContent>
  </Dialog>;
}

function HrProfiloEditor({ open, onOpenChange, profilo, allProfili, onApriProfilo, apriSuCosto }: Props) {
  const t = useT();
  const updateMutation = useUpdateHrProfilo();
  const createMutation = useCreateHrProfilo();
  const { data: sedi = [] } = useHrSedi();
  const isEditing = !!profilo;
  const [tab, setTab] = useState("anagrafica");
  const [contrattoAperto, setContrattoAperto] = useState(false);

  const companyIdAttiva = useEffectiveCompanyId();
  const permissions = usePermissions();
  const adminWa = permissions.isAdmin;
  const [numeroWa, setNumeroWa] = useState("");
  const [lineaWa, setLineaWa] = useState<Linea | null>(null);
  const [invioWa, setInvioWa] = useState(false);
  const catalogo = useHrMansioni(open ? companyIdAttiva : null);
  const { data: utentiAzienda } = useCompanyStaffUsers(companyIdAttiva);
  const accesso = profilo ? accessoPiattaforma(profilo, utentiAzienda) : null;

  const { register, handleSubmit, reset, setValue, watch } = useForm<Partial<HrProfilo>>({
    defaultValues: profilo || {},
  });

  const nuovoOperaio = !profilo && adminWa && !!watch("lavora_in_cantiere");
  useEffect(() => {
    setNumeroWa("");
    setLineaWa(null);
  }, [open, companyIdAttiva, nuovoOperaio]);
  const mansione = watch("mansione") ?? "";
  const mansioneId = watch("mansione_id");
  const vociCatalogo = (catalogo.data ?? []).filter(m => m.attivo || m.id === mansioneId);
  const nomiCatalogo = new Set(vociCatalogo.map(m => m.nome.toLocaleLowerCase("it")));
  const storiche = Array.from(new Set(["Operaio", ...allProfili.map(p => p.mansione), mansione]))
    .filter((nome): nome is string => !!nome && !nomiCatalogo.has(nome.toLocaleLowerCase("it")))
    .sort((a, b) => a.localeCompare(b, "it"));
  const valoreMansione = mansioneId || vociCatalogo.find(m => m.nome === mansione)?.id || (mansione ? `testo:${mansione}` : "");

  const normalizza = (v?: string | null) => (v ?? "").trim().toLocaleLowerCase("it");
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

  // Torna sempre alla scheda anagrafica quando si apre un profilo diverso.
  useEffect(() => { if (open) setTab(apriSuCosto ? "contratto" : "anagrafica"); }, [open, profilo?.id, apriSuCosto]);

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

  useEffect(() => {
    if (profilo) {
      reset(profilo);
    } else {
      reset({
        nome: "",
        cognome: "",
        ...NUOVO_PROFILO_CONTRATTO,
        colore_avatar: "#0EA5E9",
        attivo: true,
      } as unknown as Partial<HrProfilo>);
    }
  }, [profilo, reset]);

  const onSubmit = async (data: Partial<HrProfilo>) => {
    if (stessoCf) { toast.error(t("Esiste già un profilo con questo codice fiscale.")); return; }
    if (badgeOccupatoDa) {
      toast.error(t("Il Badge ID è già assegnato a {nome}: scegline uno diverso o lascialo vuoto.", { nome: `${badgeOccupatoDa.nome} ${badgeOccupatoDa.cognome}`.trim() }));
      return;
    }
    // Remove non-DB fields that come from OrgTreeNode or joined data
    const {
      children, depth, sede, responsabile,
      employee_first_name, employee_last_name, employee_email, employee_phone,
      ...sanitized
    } = data as any;

    // Saved by its dedicated RPC; the form snapshot must not undo a mode change.
    delete sanitized.presenze_da_orario_dal;

    // Convert empty strings to null for nullable fields (prevents FK/date/UUID errors)
    const NULLABLE_FIELDS = [
      "responsabile_id", "sede_id", "data_nascita", "data_assunzione", "data_cessazione",
      "codice_fiscale", "email", "telefono", "telefono_privato", "email_privata",
      "indirizzo", "iban", "foto_url", "matricola", "livello_ccnl", "note", "note_interne",
      "badge_id", "pin_timbratura", "luogo_nascita", "citta_residenza", "cap_residenza",
      "contatto_emergenza_nome", "contatto_emergenza_telefono", "stato_civile",
      "orario_inizio", "orario_fine", "pausa_pranzo_inizio", "pausa_pranzo_fine", "mansione", "reparto", "sesso",
    ];
    for (const field of NULLABLE_FIELDS) {
      if (field in sanitized && sanitized[field] === "") {
        sanitized[field] = null;
      }
    }

    sanitized.nome = sanitized.nome?.trim();
    sanitized.cognome = sanitized.cognome?.trim();

    if (!sanitized.nome || !sanitized.cognome) {
      toast.error(t("Nome e cognome sono obbligatori"));
      return;
    }

    if (profilo?.id && sanitized.responsabile_id) {
      if (sanitized.responsabile_id === profilo.id) {
        toast.error(t("Un profilo non può essere responsabile di sé stesso"));
        return;
      }
      if (descendantIds.has(sanitized.responsabile_id)) {
        toast.error(t("Non puoi assegnare come responsabile un collaboratore già sotto questo profilo"));
        return;
      }
    }

    if (sanitized.sede_id && !sedi.some((s) => s.id === sanitized.sede_id)) {
      toast.error(t("La sede selezionata non è valida per questa azienda"));
      return;
    }

    try { Object.assign(sanitized, normalizeHrNumbers(sanitized)); }
    catch (error) { toast.error(error instanceof Error ? error.message : t("Controlla orario e saldi")); return; }

    if (sanitized.data_assunzione && sanitized.data_cessazione && sanitized.data_cessazione < sanitized.data_assunzione) {
      setTab("contratto");
      toast.error(t("La cessazione precede l’assunzione."));
      return;
    }
    sanitized.attivo = profiloAttivoAllaData(sanitized);
    try { Object.assign(sanitized, normalizzaOrario(sanitized)); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Controlla l’orario"); return; }

    if (isEditing && profilo) {
      try {
        await updateMutation.mutateAsync({ ...sanitized, id: profilo.id });
      } catch {
        // La mutazione mostra l'errore. Conserva la scheda aperta per il confronto.
        return;
      }
    } else {
      const numero = nuovoOperaio && numeroWa.trim() ? numeroWhatsAppOperativo(numeroWa) : null;
      if (nuovoOperaio && numeroWa.trim() && !numero) {
        setTab("anagrafica");
        toast.error("Controlla il numero WhatsApp");
        return;
      }
      if (numero && companyIdAttiva) {
        setInvioWa(true);
        try {
          if (!await numeroLibero(companyIdAttiva,numero)) {
            toast.error("Numero già associato. Verifica la scheda esistente.");
            return;
          }
          sanitized.wa_iniziale = "+" + numero;
        } catch { toast.error("Verifica del numero non disponibile. Riprova."); return; }
        finally { setInvioWa(false); }
      }
      let id: string;
      try { id = await createMutation.mutateAsync(sanitized); }
      catch { return; }
      if (numero && lineaWa && companyIdAttiva) {
        setInvioWa(true);
        try { await invita(companyIdAttiva, numero, lineaWa, {hr:id}); }
        catch { toast.error("Profilo creato. Verifica l’avviso in WhatsApp prima di riprovare."); }
        finally { setInvioWa(false); }
      }
    }
    onOpenChange(false);
  };

  const isPending = invioWa || updateMutation.isPending || createMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="top-1/2 flex h-[min(88dvh,52rem)] w-[calc(100%-1.5rem)] max-w-5xl flex-col gap-0 overflow-hidden rounded-xl p-0 max-sm:top-0 max-sm:translate-y-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)]">
        <DialogHeader className="shrink-0 border-b border-slate-100 px-6 pb-3 pt-4 max-sm:px-4 max-sm:pb-3 max-sm:pt-4">
          {isEditing && profilo ? (
            <div className="flex items-center gap-3.5 pr-8">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-base font-bold uppercase text-white shadow-sm ring-2 ring-white"
                style={{ backgroundColor: profilo.colore_avatar || "#0EA5E9" }}
              >
                {`${profilo.nome?.[0] ?? ""}${profilo.cognome?.[0] ?? ""}`}
              </div>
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
            </div>
          ) : (
            <DialogTitle className="text-left">{t("Nuovo Profilo HR")}</DialogTitle>
          )}
        </DialogHeader>

        {/* Le sezioni del fascicolo restano raggiungibili anche dal cantiere. */}
        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col min-h-0">
          <TabsList className={cn("mx-6 mt-3 flex h-auto w-auto justify-start gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1 max-sm:mx-4 max-sm:mt-2 max-sm:justify-start")}>
            {[
              { value: "anagrafica", label: t("Anagrafica"), icon: User, disabled: false },
              { value: "contratto", label: t("Contratto e saldi"), icon: Briefcase, disabled: false },
              { value: "ruolo", label: t("Ruolo"), icon: Target, disabled: !isEditing },
              { value: "documenti", label: t("Documenti"), icon: FileText, disabled: !isEditing },
              { value: "assenze", label: t("Assenze"), icon: CalendarDays, disabled: !isEditing },
            ].map(({ value, label, icon: Icon, disabled }) => (
              <TabsTrigger
                key={value}
                value={value}
                disabled={disabled}
                className={cn(
                  "flex shrink-0 items-center gap-1 rounded-lg py-2 text-xs font-medium text-slate-500 transition data-[state=active]:bg-white data-[state=active]:text-orange-700 data-[state=active]:shadow-sm sm:flex-row sm:gap-1.5",
                  "tap-compact max-sm:h-8 max-sm:py-0",
                )}
              >
                <Icon className="h-4 w-4 max-sm:hidden" />
                <span>{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="contratto" className="flex-1 min-h-0 m-0">
            <ScrollArea className="h-full px-6 max-sm:px-4"><div className="space-y-6 py-4">
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                  {/* Contratto */}
                  <div>
                    <h4 className="text-sm font-semibold text-muted-foreground mb-3 max-sm:hidden">{t("CONTRATTO")}</h4>
                    <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
                      <div>
                        <Label>{t("Tipo Contratto")}</Label>
                        <UniformSelect className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" {...register("tipo_contratto")}>
                          {TIPO_CONTRATTO_OPTIONS.map((o) => (<option key={o.value} value={o.value}>{t(o.label)}</option>))}
                        </UniformSelect>
                      </div>
                      {!isEditing && <div><Label>CCNL iniziale (facoltativo)</Label><Input {...register("ccnl")} /></div>}
                      {!isEditing && <div><Label>Livello iniziale (facoltativo)</Label><Input {...register("livello_ccnl")} /></div>}
                      <div><Label>{t("Matricola")}</Label><Input {...register("matricola")} /></div>
                      <div><Label>{t("Data Assunzione")}</Label><Input type="date" {...register("data_assunzione")} /></div>
                      <div><Label>{t("Data Cessazione")}</Label><Input aria-label={t("Data Cessazione")} type="date" {...register("data_cessazione")} /></div>
                      {watch("data_cessazione") && <p className="col-span-2 text-sm text-amber-800">{t("Verifica accessi, badge, beni da restituire e attività future. La data di cessazione non revoca l’account.")}</p>}
                      <div className="col-span-2 max-sm:hidden"><Label>IBAN</Label><Input {...register("iban")} /></div>
                    </div>
                    {isEditing && (
                      <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1 max-sm:hidden">
                        <Info className="h-3 w-3" /> {t("Carica il contratto firmato nella scheda")} <b>{t("Documenti & Scadenze")}</b>.
                      </p>
                    )}
                    {isEditing && profilo && (
                      <details open={apriSuCosto || undefined} className="mt-3 rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">{t("Costo per le commesse")}</summary>
                        <CostoPersonaHr key={profilo.id} profiloId={profilo.id} />
                      </details>
                    )}
                  </div>

                  <Separator />

                  <OrarioPersonaFields register={register} watch={watch} />
                  {profilo && companyIdAttiva && <PresenzeDaOrario company={companyIdAttiva} profile={profilo.id} />}

                  {/* Ferie */}
                  <details className="rounded-lg border p-3">
                    <summary className="cursor-pointer text-sm font-medium">{t("Dati precedenti e ROL")}</summary>
                    {isEditing && <p className="mt-2 text-xs text-muted-foreground">CCNL precedente: {profilo?.ccnl || "—"} · Livello: {profilo?.livello_ccnl || "—"}. Il contratto con decorrenza si configura qui sotto.</p>}
                    <p className="my-2 text-xs text-muted-foreground">{t("Ferie e permessi precedenti servono solo finché non configuri un saldo iniziale nel registro in ore. Il nuovo registro non somma questi valori. I ROL restano separati.")}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div><Label htmlFor="ore_settimanali">Ore settimanali precedenti</Label><Input id="ore_settimanali" type="number" min="0" step="0.25" {...register("ore_settimanali", { valueAsNumber: true })} /></div>
                      <div><Label>{t("Ferie Annuali (gg)")}</Label><Input type="number" step="0.5" {...register("ferie_anno_giorni", { valueAsNumber: true })} /></div>
                      <div><Label>{t("Ferie Residue (gg)")}</Label><Input type="number" step="0.5" {...register("ferie_residue", { valueAsNumber: true })} /></div>
                      <div><Label>{t("Permessi Annuali (ore)")}</Label><Input type="number" step="0.5" {...register("permessi_anno_ore", { valueAsNumber: true })} /></div>
                      <div><Label>{t("Permessi Residui (ore)")}</Label><Input type="number" step="0.5" {...register("permessi_residui_ore", { valueAsNumber: true })} /></div>
                      <div><Label>{t("ROL Annuali (ore)")}</Label><Input type="number" step="0.5" {...register("rol_anno_ore", { valueAsNumber: true })} /></div>
                      <div><Label>{t("ROL Residui (ore)")}</Label><Input type="number" step="0.5" {...register("rol_residuo_ore", { valueAsNumber: true })} /></div>
                    </div>
                  </details>

                  <Separator />

                <Button type="submit" disabled={isPending}>{isEditing ? t("Salva rapporto e orario") : t("Crea profilo")}</Button>
              </form>
              {profilo && permissions.canEditPersone && (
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
              {profilo && companyIdAttiva ? <ContrattoPersonaSection companyId={companyIdAttiva} profiloId={profilo.id}/> : <p className="text-sm text-muted-foreground">{t("Crea il profilo per configurare il CCNL con decorrenza e i saldi in ore.")}</p>}
            </div></ScrollArea>
          </TabsContent>

          {/* ── ANAGRAFICA ──────────────────────────────────────────────── */}
          <TabsContent value="anagrafica" className="flex-1 min-h-0 m-0">
            <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col h-full">
              {/* Mobile: nome e cognome, email e telefono, mansione e reparto,
                  contratto e assunzione, profilo attivo. Gli altri campi restano
                  nel modulo (e si salvano com'erano) ma si modificano al computer. */}
              <ScrollArea className="min-h-0 flex-1 px-6 max-sm:px-4">
                <div className="space-y-6 py-4 max-sm:flex max-sm:flex-col max-sm:space-y-3 max-sm:py-3">
                  {corrispondenze.length > 0 && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                    <p className="font-medium">{stessoCf ? t("Codice fiscale già presente") : t("Verifica se la persona è già in azienda")}</p>
                    {corrispondenze.map(p => <div key={p.id} className="flex items-center justify-between gap-2">
                      <span>{p.nome} {p.cognome} · {p.mansione || t("Mansione da definire")}{!p.attivo && ` ${t("· Inattivo")}`}</span>
                      {onApriProfilo && <Button type="button" size="sm" variant="link" onClick={() => onApriProfilo(p)}>{t("Apri profilo")}</Button>}
                    </div>)}
                  </div>}
                  {!isEditing && <p className="text-sm text-muted-foreground">{t("La creazione del profilo non conferma l’idoneità alla mansione. Verifica contratto, documenti e formazione.")}</p>}
                  {isEditing && (watch("attivo") === false || watch("data_cessazione")) && (
                    <div className="rounded-md border p-3 text-sm">
                      <p>{t("Verifica accessi, badge, beni da restituire e attività future. La data di cessazione non revoca l’account.")}</p>
                      <Button type="button" variant="link" onClick={() => setTab("documenti")}>{t("Documenti")}</Button>
                      <Button type="button" variant="link" onClick={() => setTab("contratto")}>{t("Contratto e saldi")}</Button>
                    </div>
                  )}
                  {/* Dati Personali */}
                  <div>
                    <h4 className="text-sm font-semibold text-muted-foreground mb-3 max-sm:hidden">{t("DATI PERSONALI")}</h4>
                    <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
                      <div><Label>{t("Nome *")}</Label><Input {...register("nome")} required /></div>
                      <div><Label>{t("Cognome *")}</Label><Input {...register("cognome")} required /></div>
                      <div><Label>{t("Codice Fiscale")}</Label><Input aria-label={t("Codice Fiscale")} {...register("codice_fiscale")} /></div>
                      <div className="max-sm:hidden">
                        <Label>{t("Sesso")}</Label>
                        <UniformSelect className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" {...register("sesso")}>
                          <option value="">—</option><option value="M">M</option><option value="F">F</option><option value="Altro">{t("Altro")}</option>
                        </UniformSelect>
                      </div>
                      <div className="max-sm:hidden"><Label>{t("Data Nascita")}</Label><Input type="date" {...register("data_nascita")} /></div>
                      <div className="max-sm:hidden"><Label>{t("Luogo Nascita")}</Label><Input {...register("luogo_nascita")} /></div>
                      <div className="max-sm:hidden"><Label>{t("Nazionalità")}</Label><Input {...register("nazionalita")} /></div>
                      <div className="max-sm:hidden"><Label>{t("Stato civile")}</Label><Input {...register("stato_civile")} /></div>
                    </div>
                  </div>

                  <Separator className="max-sm:hidden" />

                  {/* Residenza & Recapiti */}
                  <div>
                    <h4 className="text-sm font-semibold text-muted-foreground mb-3 max-sm:hidden">{t("RESIDENZA & RECAPITI")}</h4>
                    <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
                      <div className="col-span-2 max-sm:hidden">
                        <Label htmlFor="hr-indirizzo">{t("Indirizzo")}</Label>
                        <CampoIndirizzo
                          id="hr-indirizzo"
                          value={watch("indirizzo") ?? ""}
                          onChange={(v) => setValue("indirizzo", v, { shouldDirty: true })}
                          onScegli={(a) => riempiCampi(a, (campo, valore) => {
                            if (campo === "via") setValue("indirizzo", valore, { shouldDirty: true });
                            else if (campo === "citta") setValue("citta_residenza", valore, { shouldDirty: true });
                            else if (campo === "cap") setValue("cap_residenza", valore, { shouldDirty: true });
                          })}
                        />
                      </div>
                      <div className="max-sm:hidden"><Label>{t("Città")}</Label><Input {...register("citta_residenza")} /></div>
                      <div className="max-sm:hidden"><Label>CAP</Label><Input {...register("cap_residenza")} /></div>
                      <div><Label>Email</Label><Input type="email" {...register("email")} /></div>
                      <div><Label>{t("Telefono")}</Label><Input {...register("telefono")} /></div>
                      <div className="max-sm:hidden"><Label>{t("Email privata")}</Label><Input type="email" {...register("email_privata")} /></div>
                      <div className="max-sm:hidden"><Label>{t("Telefono privato")}</Label><Input {...register("telefono_privato")} /></div>
                    </div>
                    {open && companyIdAttiva && profilo?.employee_id
                      ? <WhatsAppPersonale azienda={companyIdAttiva} id={profilo.employee_id} />
                      : nuovoOperaio && companyIdAttiva ? <section className="mt-3 space-y-2 rounded-xl border p-3 text-sm">
                        <Label htmlFor="nuovo-whatsapp">WhatsApp operativo · facoltativo</Label>
                        <Input id="nuovo-whatsapp" type="tel" placeholder="+39 333 1234567" value={numeroWa}
                          onChange={e => { setNumeroWa(e.target.value); setLineaWa(null); }} />
                        <p>Per inviare DDT e rapportini senza account. Anche il telefono ordinario può essere riconosciuto.</p>
                        {numeroWhatsAppOperativo(numeroWa) && <Benvenuto azienda={companyIdAttiva} value={lineaWa} onChange={setLineaWa}/>}
                      </section> : <p className="mt-2 text-xs text-muted-foreground">Per WhatsApp operativo, se la persona lavora in cantiere, attiva “Lavora in cantiere”. Il numero operativo si configura come amministratore. Per gli utenti di ufficio vale il telefono in Il mio profilo.</p>}
                  </div>

                  <Separator className="max-sm:hidden" />

                  {/* Organigramma — mobile: in fondo, così «Profilo attivo» chiude il modulo. */}
                  <div className="max-sm:order-1">
                    <h4 className="text-sm font-semibold text-muted-foreground mb-3 max-sm:hidden">{t("ORGANIGRAMMA")}</h4>
                    <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
                      <div><Label htmlFor="hr-mansione">{t("Mansione")}</Label>
                        <UniformSelect id="hr-mansione" className="w-full" value={valoreMansione} onChange={e => {
                          const value = e.target.value;
                          const voce = vociCatalogo.find(m => m.id === value);
                          setValue("mansione_id", voce?.id ?? null, { shouldDirty: true });
                          setValue("mansione", voce?.nome ?? (value ? value.slice(6) : null), { shouldDirty: true });
                        }}>
                          <option value="">{t("Nessuna mansione")}</option>
                          {mansioneId && !vociCatalogo.some(m => m.id === mansioneId) && <option value={mansioneId}>{mansione || t("Mansione attuale")}</option>}
                          {vociCatalogo.map(m => <option key={m.id} value={m.id}>{m.nome}{m.area ? ` · ${m.area}` : ""}</option>)}
                          {storiche.map(nome => <option key={nome} value={`testo:${nome}`}>{nome}</option>)}
                        </UniformSelect>
                        {catalogo.isError && <button type="button" className="text-xs text-primary" onClick={() => catalogo.refetch()}>{t("Ricarica catalogo mansioni")}</button>}
                      </div>
                      <div><Label>{t("Reparto")}</Label><Input {...register("reparto")} /></div>
                      <div className="col-span-2 max-sm:hidden">
                        <Label>{t("Responsabile")}</Label>
                        <UniformSelect className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" {...register("responsabile_id")}>
                          <option value="">{t("Nessuno (root)")}</option>
                          {allProfili.filter((p) => p.id !== profilo?.id && !descendantIds.has(p.id)).map((p) => (
                            <option key={p.id} value={p.id}>{p.nome} {p.cognome} {p.mansione ? `(${p.mansione})` : ""}</option>
                          ))}
                        </UniformSelect>
                      </div>
                      <div className="max-sm:hidden">
                        <Label>{t("Sede HR")}</Label>
                        <UniformSelect className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" {...register("sede_id")}>
                          <option value="">{t("Nessuna sede")}</option>
                          {sedi.map((s) => (<option key={s.id} value={s.id}>{s.nome}{!s.attiva ? ` ${t("(inattiva)")}` : ""}</option>))}
                        </UniformSelect>
                      </div>
                      <div className="max-sm:hidden"><Label>{t("Colore Avatar")}</Label><Input type="color" {...register("colore_avatar")} className="h-10 p-1" /></div>
                      <div className="col-span-2 flex items-center justify-between rounded-md border px-3 py-2 max-sm:order-last">
                        <div>
                          <Label>{t("Profilo attivo")}</Label>
                          <p className="text-xs text-muted-foreground max-sm:hidden">{t("I profili inattivi restano nello storico ma non compaiono nei flussi operativi.")}</p>
                        </div>
                        <Switch checked={watch("attivo") ?? true} onCheckedChange={(checked) => setValue("attivo", checked)} />
                      </div>
                      <div className="col-span-2 flex items-center justify-between rounded-md border px-3 py-2 max-sm:order-last">
                        <div>
                          <Label htmlFor="hr-lavora-in-cantiere">{t("Lavora in cantiere")}</Label>
                          <p className="text-xs text-muted-foreground max-sm:hidden">{t("Usa questa stessa scheda in Manodopera e Mezzi per squadre e commesse. Puoi attivare l’app in seguito dalla scheda operaio.")}</p>
                        </div>
                        <Switch
                          id="hr-lavora-in-cantiere"
                          checked={watch("lavora_in_cantiere") ?? false}
                          onCheckedChange={(checked) => setValue("lavora_in_cantiere", checked)}
                        />
                      </div>
                      {watch("lavora_in_cantiere") && (
                        <div className="col-span-2 flex items-center justify-between rounded-md border px-3 py-2 max-sm:order-last">
                          <div>
                            <Label htmlFor="hr-timbra-dall-app">{t("Timbra dall'app")}</Label>
                            <p className="text-xs text-muted-foreground max-sm:hidden">{t("Spento: nell'app non vede la timbratura, le ore le segna il caposquadra o l'ufficio. Vale solo se la timbratura dall'app è accesa per l'azienda (Regole dell'area operai).")}</p>
                          </div>
                          <Switch
                            id="hr-timbra-dall-app"
                            checked={watch("timbra_dall_app") ?? true}
                            onCheckedChange={(checked) => setValue("timbra_dall_app", checked)}
                          />
                        </div>
                      )}
                      {watch("lavora_in_cantiere") && (
                        <div className="col-span-2 flex items-center justify-between rounded-md border px-3 py-2 max-sm:order-last">
                          <div>
                            <Label htmlFor="hr-vede-telefono">{t("Vede il telefono dei clienti")}</Label>
                            <p className="text-xs text-muted-foreground max-sm:hidden">{t("Conta solo se l'azienda ha scelto «Solo chi ha la spunta» (Regole dell'area operai).")}</p>
                          </div>
                          <Switch
                            id="hr-vede-telefono"
                            checked={watch("vede_telefono_clienti") ?? false}
                            onCheckedChange={(checked) => setValue("vede_telefono_clienti", checked)}
                          />
                        </div>
                      )}
                      {profilo?.user_id && <LinguaAppDipendente userId={profilo.user_id} />}
                    </div>
                  </div>

                  <Separator className="max-sm:hidden" />

                  <Button type="button" variant="outline" onClick={() => setTab("contratto")}>{t("Gestisci contratto, orario e saldi")}</Button>

                  {/* Contatto Emergenza */}
                  <div className="max-sm:hidden">
                    <h4 className="text-sm font-semibold text-muted-foreground mb-3">{t("CONTATTO EMERGENZA")}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div><Label>{t("Nome")}</Label><Input {...register("contatto_emergenza_nome")} /></div>
                      <div><Label>{t("Telefono")}</Label><Input {...register("contatto_emergenza_telefono")} /></div>
                    </div>
                  </div>

                  <Separator className="max-sm:hidden" />

                  {/* Badge */}
                  <div className="max-sm:hidden">
                    <h4 className="text-sm font-semibold text-muted-foreground mb-3">{t("BADGE & ACCESSI")}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>{t("Badge ID")}</Label>
                        <Input {...register("badge_id")} aria-invalid={!!badgeOccupatoDa} className={cn(badgeOccupatoDa && "border-red-400 focus-visible:ring-red-300")} />
                        <p className={cn("mt-1 text-xs", badgeOccupatoDa ? "text-red-600" : "text-muted-foreground")}>
                          {badgeOccupatoDa
                            ? t("Già assegnato a {nome}: ogni persona deve avere un badge diverso.", { nome: `${badgeOccupatoDa.nome} ${badgeOccupatoDa.cognome}`.trim() })
                            : t("Numero del badge o del tesserino, uno per persona. Non è l'accesso all'app.")}
                        </p>
                      </div>
                      <div>
                        <Label>{t("PIN Timbratura")}</Label>
                        <Input {...register("pin_timbratura")} type="password" />
                        <p className="mt-1 text-xs text-muted-foreground">{t("Codice che la persona digita per timbrare. Non è la password di accesso.")}</p>
                      </div>
                    </div>
                  </div>

                  <Separator className="max-sm:hidden" />

                  {/* Mezzi e attrezzi in carico (solo lettura, si cambiano dalla scheda del mezzo) */}
                  {isEditing && profilo?.id && <MezziInCaricoProfilo hrProfiloId={profilo.id} />}

                  {/* Note */}
                  <div className="max-sm:hidden">
                    <Label>{t("Note Interne")}</Label>
                    <Textarea {...register("note_interne")} rows={3} />
                  </div>
                </div>
              </ScrollArea>

              <div className="shrink-0 border-t px-6 py-4 flex gap-2 justify-end max-sm:px-4 max-sm:py-3">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="max-sm:hidden">{t("Annulla")}</Button>
                <Button type="submit" disabled={isPending || stessoCf || !!badgeOccupatoDa} className="max-sm:flex-1">
                  {isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                  {isEditing ? t("Salva") : t("Crea Profilo")}
                </Button>
              </div>
            </form>
          </TabsContent>

          {/* ── RUOLO & OBIETTIVI ───────────────────────────────────────── */}
          <TabsContent value="ruolo" className="flex-1 min-h-0 m-0">
            <ScrollArea className="h-full px-6"><div className="py-4">
              {isEditing && profilo
                ? <HrRuoloObiettiviTab profilo={profilo} />
                : <p className="text-sm text-muted-foreground py-8 text-center">{t("Salva prima il profilo per gestire ruolo e obiettivi.")}</p>}
            </div></ScrollArea>
          </TabsContent>

          {/* ── DOCUMENTI & SCADENZE ────────────────────────────────────── */}
          <TabsContent value="documenti" className="flex-1 min-h-0 m-0">
            <ScrollArea className="h-full px-6 max-sm:px-4"><div className="py-4 max-sm:py-3">
              {isEditing && profilo
                ? <>
                  {/* QR del tesserino: solo per chi lavora in cantiere (23/11/2026). */}
                  {profilo.lavora_in_cantiere && <TesserinoQrUfficio profiloId={profilo.id}
                    nome={[profilo.nome, profilo.cognome].filter(Boolean).join(" ")} puoModificare />}
                  <HrDocumentiSection profiloId={profilo.id} companyId={profilo.company_id} />
                </>
                : <p className="text-sm text-muted-foreground py-8 text-center">{t("Salva prima il profilo per gestire i documenti.")}</p>}
            </div></ScrollArea>
          </TabsContent>

          {/* ── ASSENZE & MALATTIE ──────────────────────────────────────── */}
          <TabsContent value="assenze" className="flex-1 min-h-0 m-0">
            <ScrollArea className="h-full px-6"><div className="py-4">
              {isEditing && profilo
                ? <HrAssenzeSection profiloId={profilo.id} companyId={profilo.company_id} />
                : <p className="text-sm text-muted-foreground py-8 text-center">{t("Salva prima il profilo per registrare le assenze.")}</p>}
            </div></ScrollArea>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
