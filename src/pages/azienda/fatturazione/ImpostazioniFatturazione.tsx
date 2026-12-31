import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { BarraImpostazioni, SalvaImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { oggiInItalia } from "../../../../shared/silvio-commessa/date";
import { COLORE_FATTURA_DI_SERIE, marchioScelto, normalizzaHex } from "../../../../supabase/functions/_shared/temaColori";
import { temaFattura } from "../../../../supabase/functions/_shared/documentoFiscaleVista";
import { FreeUpgrade } from "@/components/billing/FreeUpgrade";
import { isNativeFree } from "../../../../shared/freemium";
import { ComuneAutocomplete } from "@/components/shared/ComuneAutocomplete";
import { sedeFiscale } from "../../../../supabase/functions/_shared/sedeFiscale";
import { useState, useRef } from "react";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { ibanValido, pulisciIbanConto } from "@/lib/fatturazione/contiAzienda";
import { numeroScritto } from "@/lib/parseDecimalIT";
import type { AnagraficaAzienda, ContoFatturazione } from "@/types/fatturazione";
import { LogoSizeControl } from "@/components/shared/LogoSizeControl";
import { LogoAlignmentControl } from "@/components/shared/LogoAlignmentControl";
import { FatturaTemplatePreview, type TipoAnteprimaFiscale } from "@/components/fatturazione/FatturaTemplatePreview";
import { DocumentEditorWorkspace } from "@/components/shared/DocumentEditorWorkspace";
import { DiscardDocumentDraft } from "@/components/shared/DiscardDocumentDraft";
import { UniformSelect } from "@/components/ui/uniform-select";
import { logoDiRiserva } from "../../../../supabase/functions/_shared/logoAzienda";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Label } from "@/components/ui/label";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { indirizzoFattura } from "@/lib/fatturazione/indirizzoFattura";
import { separaCivico } from "@/lib/indirizzi/ricercaIndirizzi";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Loader2, AlertTriangle, Upload, Trash2, Download
} from "lucide-react";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import {
  MESSAGGIO_DI_SERIE, OGGETTO_DI_SERIE, SEGNAPOSTO_EMAIL, componiTestoEmail,
} from "@/lib/fatturazione/emailDocumentoTesto";
import { REGIMI_FISCALI, METODI_PAGAMENTO_SDI } from "@/types/fatturazione";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import {
  campiMancantiPerCreare, campiProvvisori, datiBastanoPerAttivare, messaggioErroreSalvataggio,
  schedaDaMostrare, schedaDalProfilo, type ProfiloAzienda,
} from "@/lib/fatturazione/schedaAzienda";
import { FatturaElettronicaPassi } from "@/components/fatturazione/FatturaElettronicaPassi";
import { CANALE_SDI, CODICE_DESTINATARIO_EIC } from "@/lib/fatturazione/canaleSdi";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { datiReaMancanti, eSocieta, eSocietaDiCapitali } from "../../../../supabase/functions/_shared/datiSocietari";

import { useSearchParams } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
/** Le schede della pagina: l'indirizzo («?sezione=pdf») ne apre una, anche a pagina già aperta. */
const SEZIONI = ["azienda", "fiscale", "elettronica", "pdf", "email", "pagamenti", "numeratori", "avanzate", "export-contabile"];
const sezioneValida = (s: string | null): string => (s && SEZIONI.includes(s) ? s : "azienda");

/** Il logo delle fatture pesa al massimo questo. */
const LOGO_MAX_BYTE = 2 * 1024 * 1024;

const COLORI_PDF = [
  ["#0ea5e9", "Azzurro"], ["#10b981", "Verde"], ["#0f766e", "Verde acqua"], ["#ef4444", "Corallo"],
  ["#f59e0b", "Ambra"], ["#64748b", "Grigio"], ["#0f172a", "Antracite"], ["#dc2626", "Rosso"],
] as const;

export default function ImpostazioniFatturazione({ soloLettura = false }: { /** Non si fattura con Edilizia in Cloud: si guarda soltanto. */ soloLettura?: boolean } = {}) {
  const t = useT();
  const isMobile = useIsMobile();
  const { data: azienda, isLoading, isError } = useAnagraficaAzienda();
  const { effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  // La scheda aperta sta nell'indirizzo («?sezione=pdf»): la ricerca delle impostazioni e i rimandi dagli altri
  // schermi ci portano anche a pagina già aperta, e ricaricando si resta dove si era.
  const [paramsUrl, setParamsUrl] = useSearchParams();
  const activeTab = sezioneValida(paramsUrl.get("sezione"));
  const setActiveTab = (valore: string) => {
    const prossimi = new URLSearchParams(paramsUrl);
    prossimi.set("sezione", valore);
    setParamsUrl(prossimi, { replace: true });
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [tipoAnteprima, setTipoAnteprima] = useState<TipoAnteprimaFiscale>("fattura");
  // Modifiche non salvate: chiede conferma uscendo dalla pagina (come Prezzo e margini).
  const isDirty = Object.keys(form).length > 0;
  useSettingsDraftGuard(isDirty);

  // M8 — Export Contabile
  const [isExportingContabile, setIsExportingContabile] = useState(false);
  const [exportDateFrom, setExportDateFrom] = useState("");
  const [exportDateTo, setExportDateTo] = useState("");
  const [exportFormat, setExportFormat] = useState("csv");
  const dateInvertite = !!exportDateFrom && !!exportDateTo && exportDateFrom > exportDateTo;
  const exportDisabilitato = isExportingContabile || !exportDateFrom || !exportDateTo || dateInvertite;

  // ─── Onboarding Fatturazione Elettronica (registrazione cedente openapi) ──
  const companyId = effectiveCompany?.id;
  const { data: feConfig, isLoading: feLoading } = useQuery({
    queryKey: ["sdi-cedente-config", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sdi_cedente_config" as never)
        .select("stato, delega_stato, fiscal_id, last_error, registered_at, codice_destinatario, ricezione_openapi, ricevute_controllate_at, ricevute_ultimo_errore")
        .eq("company_id", companyId as string)
        .maybeSingle();
      if (error) throw error;
      return data as {
        stato?: string; delega_stato?: string; fiscal_id?: string;
        last_error?: string | null; registered_at?: string | null; codice_destinatario?: string | null;
        ricezione_openapi?: string | null; ricevute_controllate_at?: string | null; ricevute_ultimo_errore?: string | null;
      } | null;
    },
  });
  // Fatture dei fornitori arrivate da openapi: le importa openapi-fatture-ricevute
  // (ogni ora, e subito quando openapi avvisa). Qui solo il conteggio.
  const feRegistrata = feConfig?.stato === "registrato" || feConfig?.stato === "attivo";
  const { data: ricevuteOpenapi } = useQuery({
    queryKey: ["fatture-ricevute-openapi", companyId],
    enabled: !!companyId && feRegistrata,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("fatture_ricevute" as never)
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId as string)
        .not("openapi_id", "is", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const quante = (n: number, uno: string, piu: string) => `${n} ${n === 1 ? uno : piu}`;
  const controllaRicevuteMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("openapi-fatture-ricevute", { body: { company_id: companyId } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data as { ok?: boolean; importate?: number; fallite?: number; appena_controllato?: boolean; motivo?: string; errore?: string };
    },
    onSuccess: (data) => {
      if (data?.motivo === "token_mancante") toast.error(t("Il collegamento con openapi non è configurato: avvisa l'assistenza."));
      else if (data?.appena_controllato) toast.info(t("Controllato meno di un minuto fa: riprova tra poco."));
      else if (data?.fallite) toast.warning(t("{valore}, {fallite}: il dettaglio è qui sotto.", { valore: String(quante(data.importate ?? 0, "fattura nuova", "fatture nuove") ?? ""), fallite: String(quante(data.fallite, "non importata", "non importate") ?? "") }));
      else if (data?.importate) toast.success(t("{importate} in Fatture ricevute", { importate: String(quante(data.importate, "fattura nuova", "fatture nuove") ?? "") }));
      else toast.success(t("Nessuna fattura nuova dai fornitori"));
      queryClient.invalidateQueries({ queryKey: ["sdi-cedente-config", companyId] });
      queryClient.invalidateQueries({ queryKey: ["fatture-ricevute-openapi", companyId] });
      queryClient.invalidateQueries({ queryKey: ["fatture-ricevute"] });
    },
    onError: (e: Error) => toast.error(e?.message || t("Controllo non riuscito")),
  });
  const onboardMutation = useMutation({
    mutationFn: async () => {
      // Con Edilizia in Cloud il canale è uno solo (01/10/2026): attivare vuol dire
      // passare a openapi, e il codice destinatario dell'azienda diventa quello del
      // nostro canale di ricezione (serve anche nell'XML delle autofatture, dove il
      // destinatario è l'azienda stessa).
      const { error: canaleErr } = await supabase
        .from("anagrafica_azienda" as never)
        .update({ sdi_provider: CANALE_SDI, codice_sdi: CODICE_DESTINATARIO_EIC } as never)
        .eq("company_id", companyId as string);
      if (canaleErr) throw canaleErr;
      const { data, error } = await supabase.functions.invoke("sdi-onboarding", { body: { company_id: companyId } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data as { stato?: string; next_step?: string };
    },
    onSuccess: (data) => {
      toast.success(data?.stato === "registrato" ? t("Invio allo SDI attivo") : t("Attivazione eseguita"));
      queryClient.invalidateQueries({ queryKey: ["sdi-cedente-config", companyId] });
      queryClient.invalidateQueries({ queryKey: queryKeys.anagraficaAzienda.detail(companyId) });
    },
    onError: (e: any) => toast.error(e?.message || t("Errore durante l'attivazione")),
  });

  if (isLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
  }

  // Senza la scheda dell'azienda (si crea con la prima fattura o con il primo «Salva» qui) la pagina parte dai dati
  // del Profilo aziendale. I segnaposto che la prima fattura scrive dove il database vuole qualcosa («Da configurare»,
  // 00000000000) si mostrano come campi vuoti da compilare: non sono dati dell'azienda.
  const senzaScheda = !isError && !azienda?.id;
  const profilo = (effectiveCompany ?? null) as ProfiloAzienda | null;
  const provvisori = campiProvvisori(azienda as unknown as Record<string, unknown> | null | undefined);
  const current: Record<string, any> = { ...(azienda?.id ? schedaDaMostrare(azienda as unknown as Record<string, unknown>) : schedaDalProfilo(profilo)), ...form };
  // I colori della fattura: un colore scelto qui, oppure quelli di «Marchio e colori» (temaFattura decide).
  const marchioAzienda = normalizzaHex(effectiveCompany?.brand_secondary_color)
    ? normalizzaHex(effectiveCompany?.brand_primary_color)
    : marchioScelto(effectiveCompany?.brand_primary_color);
  const temaCorrente = temaFattura(current.colore_primario, effectiveCompany);
  const seguiAzienda = !!marchioAzienda && temaCorrente.accento === marchioAzienda;
  const logoFattura = logoDiRiserva(current.logo_url, effectiveCompany?.logo_url);
  const updateField = (key: string, value: any) => setForm((p) => ({ ...p, [key]: value }));
  // Gli altri conti dell'azienda: si scrivono qui, si scelgono in fattura.
  const altriConti: ContoFatturazione[] = Array.isArray(current.conti_fatturazione) ? current.conti_fatturazione : [];
  const scriviConto = (i: number, campi: Partial<ContoFatturazione>) =>
    updateField("conti_fatturazione", altriConti.map((c, k) => (k === i ? { ...c, ...campi } : c)));
  // Rende il numero come il backend (formatta_numero_documento): stesso template nella scheda.
  const renderNumero = (formato: string | null | undefined, prefisso: string, n: number, anno: number): string => {
    const tpl = formato && String(formato).trim() ? String(formato) : "{prefisso}-{yyyy}-{nnnn}";
    const num = Number.isNaN(n) ? "—" : null;
    return tpl.replaceAll("{prefisso}", prefisso).replaceAll("{yyyy}", String(anno)).replaceAll("{yy}", String(anno).slice(-2)).replaceAll("{nnnn}", num ?? String(n).padStart(4, "0")).replaceAll("{n}", num ?? String(n));
  };

  // Le serie di fatture, note e bolle ripartono da 1 a gennaio (genera_numero_documento_native): un contatore di un
  // anno passato non dice più niente, a meno che il numero non sia stato appena scritto qui.
  const annoOggi = Number(oggiInItalia().slice(0, 4));
  const ultimoNumero = (campo: "ultimo_numero_fattura" | "ultimo_numero_nc" | "ultimo_numero_ddt"): number => {
    const annoSerie = campo === "ultimo_numero_fattura" ? current.anno_corrente_fattura : campo === "ultimo_numero_nc" ? current.anno_corrente_nc
      // Bolle senza anno della serie: il database prosegue la numerazione, quindi vale quest'anno.
      : current.anno_corrente_ddt ?? annoOggi;
    return !(campo in form) && (annoSerie ?? 0) < annoOggi ? 0 : current[campo] ?? 0;
  };
  // Il «Prossimo numero» mentre si scrive può restare vuoto (NaN): non si mostra e non si salva.
  const prossimoNumero = (campo: Parameters<typeof ultimoNumero>[0]): string => {
    const n = ultimoNumero(campo);
    return Number.isNaN(n) ? "" : String(n + 1);
  };
  const numeroMancante = (["ultimo_numero_fattura", "ultimo_numero_nc", "ultimo_numero_ddt"] as const).some((c) => Number.isNaN(form[c]));

  // Il numero dell'anteprima è quello vero: prefisso, formato e prossimo numero della Numerazione.
  const numeroDiProva = renderNumero(
    current.formato_numero,
    current.prefisso_fattura ?? "FT",
    ultimoNumero("ultimo_numero_fattura") + 1,
    annoOggi,
  );
  const numeriAnteprima: Record<TipoAnteprimaFiscale, string> = {
    fattura: numeroDiProva,
    nota_credito: "NC-ESEMPIO",
    proforma: "PF-ESEMPIO",
    ddt: "DDT-ESEMPIO",
  };
  const aspettoModificato = "colore_primario" in form || "scala_logo" in form || "allineamento_logo" in form;

  const handleSave = async () => {
    if (isError) return;
    // Va nell'XML e nel piè dei documenti: un testo che non si legge non diventa «nessun capitale».
    if (Number.isNaN(form.capitale_sociale)) {
      toast.error(t("Modifiche non salvate"), { description: `${t("Capitale sociale versato (€)")}: ${t("Numero non valido")}` });
      return;
    }
    if (numeroMancante) {
      toast.error(t("Modifiche non salvate"), { description: `${t("Prossimo numero")}: ${t("Numero non valido")}` });
      return;
    }
    // Testo pulito: l'IBAN incollato dall'home banking porta spazi e tabulazioni, e il nome
    // della banca uno spazio in fondo (Renova: «IT39…6098<tab>», «BANCA DELLA MARCA »).
    const pulito: Record<string, unknown> = { ...form };
    // «Prossimo numero» vale per quest'anno: senza l'anno della serie, alla prima emissione il database
    // ripartiva da 1 e il numero scritto si perdeva (le note di credito nascono senza anno).
    if ("ultimo_numero_fattura" in form) pulito.anno_corrente_fattura = annoOggi;
    if ("ultimo_numero_nc" in form) pulito.anno_corrente_nc = annoOggi;
    if ("ultimo_numero_ddt" in form) pulito.anno_corrente_ddt = annoOggi;
    const sede = sedeFiscale(current);
    if (sede.errore && (senzaScheda || Object.keys(form).some(k=>k.startsWith("indirizzo_")))) {
      toast.error(sede.errore);
      return;
    }
    if (sede.sigla && sede.sigla !== current.indirizzo_provincia) pulito.indirizzo_provincia = sede.sigla;
    if (typeof pulito.iban_principale === "string") pulito.iban_principale = pulisciIbanConto(pulito.iban_principale) || null;
    for (const k of ["nome_banca", "intestatario_conto", "bic_swift"]) {
      if (typeof pulito[k] === "string") pulito[k] = (pulito[k] as string).trim() || null;
    }
    const iban = pulito.iban_principale;
    if (typeof iban === "string" && !ibanValido(iban)) {
      toast.error(t("IBAN principale non valido"), { description: t("Controlla il formato italiano e le cifre di controllo con la tua banca.") });
      return;
    }
    if (Array.isArray(form.conti_fatturazione)) {
      const conti = form.conti_fatturazione.map(conto => ({ ...conto, iban: pulisciIbanConto(conto.iban) }));
      const nonValido = conti.findIndex(conto => conto.iban && !ibanValido(conto.iban));
      if (nonValido >= 0) {
        toast.error(t("IBAN del conto {nonValido} non valido", { nonValido: nonValido + 1 }), { description: t("Controlla il formato italiano e le cifre di controllo con la tua banca.") });
        return;
      }
      pulito.conti_fatturazione = conti;
    }

    // Senza la scheda si crea qui, mai in silenzio: se manca qualcosa che il database vuole si dice cosa e non si
    // crea niente.
    if (senzaScheda) {
      const dati: Record<string, unknown> = { ...schedaDalProfilo(profilo), ...pulito };
      const mancanti = campiMancantiPerCreare(dati);
      if (mancanti.length > 0) {
        toast.error(t("La scheda dell'azienda non si può ancora creare"), {
          description: t("Mancano: {mancanti}. Completali e premi «Crea la scheda e salva».", { mancanti: mancanti.join(", ") }),
        });
        return;
      }
      setSaving(true);
      try {
        const { error } = await supabase
          .from("anagrafica_azienda" as never)
          .insert({ company_id: companyId, ...dati } as never);
        if (error) throw error;
        queryClient.invalidateQueries({ queryKey: queryKeys.anagraficaAzienda.all });
        setForm({});
        toast.success(t("Scheda dell'azienda creata e salvata"));
      } catch (err) {
        toast.error(t("Salvataggio non riuscito"), { description: messaggioErroreSalvataggio(err) });
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      // `.select()` restituisce le righe aggiornate: se non ce n'è nessuna la modifica non è stata salvata e lo si dice.
      const { data, error } = await supabase
        .from("anagrafica_azienda" as never)
        .update({ ...pulito, updated_at: new Date().toISOString() } as never)
        .eq("id", azienda!.id)
        .select("id");
      if (error) throw error;
      if (!(data as unknown[] | null)?.length) {
        toast.error(t("Non ho salvato niente"), { description: t("Il database non ha accettato la modifica. Riprova; se continua, scrivi all'assistenza.") });
        return;
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.anagraficaAzienda.all });
      setForm({});
      toast.success(t("Impostazioni salvate"));
    } catch (err) {
      toast.error(t("Salvataggio non riuscito"), { description: messaggioErroreSalvataggio(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File) => {
    if (!effectiveCompany?.id) return;
    if (file.size > LOGO_MAX_BYTE) {
      toast.error(t("Il logo supera i 2 MB: scegline uno più leggero."));
      return;
    }
    setUploadingLogo(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "png";
      // Bucket "company-logos": e' l'unico bucket loghi che esiste davvero ed e'
      // pubblico, quindi l'URL regge nel PDF fattura (generate-native-pdf lo
      // incorpora come <img src>). La sua RLS ammette la scrittura solo se la
      // PRIMA cartella e' il company_id: percorso "logos/<id>/..." verrebbe
      // rifiutato. Sottocartella dedicata per non finire sotto la pulizia che
      // LogoUploader fa sui file in radice quando cambia il logo aziendale.
      const path = `${effectiveCompany.id}/fatturazione/logo.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("company-logos")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage.from("company-logos").getPublicUrl(path);
      const logoUrl = urlData.publicUrl + "?t=" + Date.now();
      updateField("logo_url", logoUrl);
      toast.success(t("Logo caricato"));
    } catch {
      toast.error(t("Non sono riuscito a caricare il logo. Riprova."));
    } finally {
      setUploadingLogo(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Il titolo lo mette la pagina (Fatturazione): qui solo gli avvisi sullo stato della scheda. */}
      {isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("Non riesco a leggere i dati dell'azienda")}</AlertTitle>
          <AlertDescription>{t("Ricarica la pagina. Se continua, scrivi all'assistenza: finché non si leggono non si può salvare niente.")}</AlertDescription>
        </Alert>
      )}
      {senzaScheda && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("La scheda dell'azienda non è ancora stata creata")}</AlertTitle>
          <AlertDescription>
            {t("Ho messo i dati che hai nel Profilo aziendale: controllali, completa quello che manca e premi «Crea la scheda e salva». Senza la scheda le fatture non hanno i tuoi dati fiscali.")}
          </AlertDescription>
        </Alert>
      )}
      {!senzaScheda && provvisori.length > 0 && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("Alcuni dati sono ancora provvisori")}</AlertTitle>
          <AlertDescription>{t("La scheda è nata con la prima fattura, con valori provvisori al posto di: {provvisori}. Compila i campi vuoti e salva: finché non lo fai, l'invio allo SDI non si può attivare.", { provvisori: provvisori.join(", ") })}</AlertDescription>
        </Alert>
      )}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        {/* Le schede e «Salva» stanno nella barra in cima, che resta in vista: Fabio (Renova) aveva scritto l'IBAN in
            Pagamenti e non l'aveva salvato perché il pulsante non si notava. */}
        <BarraImpostazioni schede={{
          label: t("Fatturazione"),
          voci: [
            { id: "azienda", label: t("Azienda") },
            { id: "fiscale", label: t("Dati fiscali") },
            { id: "elettronica", label: t("Fattura elettronica") },
            { id: "pdf", label: t("Aspetto") },
            { id: "email", label: t("Email al cliente") },
            { id: "pagamenti", label: t("Conto e pagamenti") },
            { id: "numeratori", label: t("Numerazione") },
            { id: "avanzate", label: t("IVA e bollo") },
            // Niente export su telefono: i documenti fiscali per il commercialista sono lavoro da scrivania.
            ...(isMobile ? [] : [{ id: "export-contabile", label: t("Per il commercialista") }]),
          ],
          scelta: activeTab,
          onCambia: setActiveTab,
        }}>
          {!soloLettura && !isError && <SalvaImpostazioni guideId="fatt-salva"
            modificato={isDirty} inCorso={saving} onSalva={handleSave}
            disabled={saving || !(isDirty || senzaScheda)}
            etichetta={senzaScheda ? t("Crea la scheda e salva") : undefined}
          />}
        </BarraImpostazioni>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: AZIENDA                                          */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="azienda" className="data-[state=active]:grid items-start gap-3 lg:grid-cols-2 [&>p]:col-span-full [&>:nth-last-child(3)]:col-span-full mt-3">
          <p className="text-sm text-muted-foreground">
            {t("Questi dati escono sulle fatture che fai ai tuoi clienti. Il Profilo aziendale ha i suoi (preventivi, email, portale clienti): cambiare uno non cambia l'altro.")}
          </p>
          {/* Logo */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("Logo")}</CardTitle>
              <CardDescription>{t("Il logo delle fatture: se non ne metti uno, si usa quello del Profilo aziendale.")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-start gap-6">
                <div className="relative group">
                  <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-xl bg-muted/30">
                    {current.logo_url ? (
                      <img loading="lazy" src={current.logo_url} alt={t("Logo")} className="h-full w-full object-contain p-1" />
                    ) : (
                      <button type="button" aria-label={t("Carica logo")} disabled={uploadingLogo} onClick={() => fileInputRef.current?.click()} className={casellaCaricamento("flex h-full w-full items-center justify-center")}><Upload className="h-7 w-7" aria-hidden="true" /></button>
                    )}
                  </div>
                  {uploadingLogo && (
                    <div className="absolute inset-0 flex items-center justify-center bg-background/80 rounded-lg">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleLogoUpload(e.target.files[0])}
                  />
                  <Button data-guide-id="fatt-logo" variant="outline" size="sm" className="gap-1.5" onClick={() => fileInputRef.current?.click()} disabled={uploadingLogo}>
                    <Upload className="h-3.5 w-3.5" />
                    {current.logo_url ? t("Cambia logo") : t("Carica logo")}
                  </Button>
                  {current.logo_url && (
                    <Button data-guide-id="fatt-rimuovi-logo" variant="ghost" size="sm" className="gap-1 text-destructive hover:text-destructive/80 ml-2" onClick={() => updateField("logo_url", null)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("Rimuovi")}
                    </Button>
                  )}
                  <p className="text-xs text-muted-foreground">{t("PNG, JPG o SVG, al massimo 2 MB.")}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Dati Aziendali */}
          <Card>
            <CardHeader>
              <CardTitle data-guide-id="fatt-dati" className="text-base">{t("Dati Aziendali")}</CardTitle>
              <CardDescription>{t("Informazioni anagrafiche utilizzate nei documenti fiscali e nella fatturazione elettronica.")}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="az-ragione-sociale">{t("Ragione Sociale / Denominazione")}</Label><Input data-guide-id="fatt-ragione" id="az-ragione-sociale" value={current.ragione_sociale ?? ""} onChange={(e) => updateField("ragione_sociale", e.target.value)} placeholder={t("Es. Edilizia Rossi S.r.l.")} /></div>
              <div className="space-y-2"><Label htmlFor="az-partita-iva">{t("Partita IVA")}</Label><Input id="az-partita-iva" value={current.partita_iva ?? ""} onChange={(e) => updateField("partita_iva", e.target.value)} className="font-mono" placeholder="12345678901" maxLength={11} /></div>
              <div className="space-y-2"><Label htmlFor="az-codice-fiscale">{t("Codice Fiscale")}</Label><Input id="az-codice-fiscale" value={current.codice_fiscale ?? ""} onChange={(e) => updateField("codice_fiscale", e.target.value)} className="font-mono uppercase" placeholder={t("RSSMRA80A01H501U")} /></div>
              <div className="space-y-2"><Label htmlFor="az-forma-giuridica">{t("Forma Giuridica")}</Label>
                <Select value={current.forma_giuridica ?? ""} onValueChange={(v) => updateField("forma_giuridica", v)}>
                  <SelectTrigger data-guide-id="fatt-forma" id="az-forma-giuridica"><SelectValue placeholder={t("Seleziona...")} /></SelectTrigger>
                  <SelectContent>
                    {["SRL", "SRLS", "SPA", "SAS", "SNC", "SS", "Ditta Individuale", "Libero Professionista", "Cooperativa", "Associazione", "Altro"].map((fg) => (
                      <SelectItem key={fg} value={fg}>{fg === "Altro" ? t("Altro") : fg}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label htmlFor="az-pec">PEC</Label><Input data-guide-id="fatt-pec" id="az-pec" value={current.pec ?? ""} onChange={(e) => updateField("pec", e.target.value)} type="email" placeholder="azienda@pec.it" /></div>
              <div className="space-y-2"><Label htmlFor="az-email">Email</Label><Input id="az-email" value={current.email ?? ""} onChange={(e) => updateField("email", e.target.value)} type="email" placeholder="info@azienda.it" /></div>
              <div className="space-y-2"><Label htmlFor="az-telefono">{t("Telefono")}</Label><Input id="az-telefono" value={current.telefono ?? ""} onChange={(e) => updateField("telefono", e.target.value)} placeholder="+39 02 1234567" /></div>
              <div className="space-y-2"><Label htmlFor="az-sito-web">{t("Sito Web")}</Label><Input id="az-sito-web" value={current.sito_web ?? ""} onChange={(e) => updateField("sito_web", e.target.value)} placeholder="https://www.azienda.it" /></div>
            </CardContent>
          </Card>

          {/* Indirizzo */}
          <Card>
            <CardHeader><CardTitle className="text-base">{t("Sede Legale")}</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div data-guide-id="fatt-sede" className="space-y-2 sm:col-span-2"><Label htmlFor="az-indirizzo">{t("Indirizzo")}</Label><CampoIndirizzo
                id="az-indirizzo"
                value={current.indirizzo_via ?? ""}
                onChange={(v) => updateField("indirizzo_via", v)}
                onScegli={(a) => {
                  const { strada, civico } = separaCivico(a.via);
                  const campi = indirizzoFattura(a);
                  setForm((p) => ({ ...p, ...campi, indirizzo_via: strada, indirizzo_numero_civico: civico }));
                }}
                placeholder={t("Via Roma")}
              /></div>
              <div className="space-y-2"><Label htmlFor="az-civico">{t("N. Civico")}</Label><Input id="az-civico" value={current.indirizzo_numero_civico ?? ""} onChange={(e) => updateField("indirizzo_numero_civico", e.target.value)} placeholder="1" /></div>
              <div className="space-y-2"><Label htmlFor="az-cap">CAP</Label><Input data-guide-id="fatt-cap" id="az-cap" value={current.indirizzo_cap ?? ""} onChange={(e) => updateField("indirizzo_cap", e.target.value)} placeholder="00100" maxLength={5} /></div>
              <div className="space-y-2"><Label htmlFor="az-comune">{t("Comune")}</Label><ComuneAutocomplete selezioneCompleta id="az-comune" value={current.indirizzo_comune ?? ""} onValueChange={v => updateField("indirizzo_comune",v)} placeholder={t("Roma")}
                onSelect={c => setForm(prev=>({...prev, indirizzo_comune:c.comune, indirizzo_cap:c.cap, indirizzo_provincia:c.provinciaSigla}))} />
                <small>{sedeFiscale(current).regione}</small></div>
              <div className="space-y-2"><Label htmlFor="az-provincia">{t("Provincia")}</Label><Input id="az-provincia" value={current.indirizzo_provincia ?? ""} onChange={(e) => updateField("indirizzo_provincia", e.target.value)} maxLength={60} className="uppercase" placeholder="RM" /></div>
              <div className="space-y-2"><Label htmlFor="az-nazione">{t("Nazione")}</Label><Input id="az-nazione" value={current.indirizzo_nazione ?? "IT"} onChange={(e) => updateField("indirizzo_nazione", e.target.value)} maxLength={2} className="uppercase" placeholder="IT" /></div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: DATI FISCALI                                     */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="fiscale" className="data-[state=active]:grid items-start gap-3 lg:grid-cols-2 [&>p]:col-span-full lg:grid-rows-[auto_1fr] lg:[&>:nth-child(2)]:row-span-2 mt-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("Regime Fiscale")}</CardTitle>
              <CardDescription>{t("Il regime fiscale determina gli obblighi IVA e le note obbligatorie in fattura.")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="fisc-regime">{t("Regime Fiscale")}</Label>
                <Select value={current.regime_fiscale ?? "RF01"} onValueChange={(v) => updateField("regime_fiscale", v)}>
                  <SelectTrigger data-guide-id="fatt-regime" id="fisc-regime"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(REGIMI_FISCALI).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{k} — {v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {current.regime_fiscale === "RF19" && (
                <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-3 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-orange-600 mt-0.5 shrink-0" />
                  <div className="text-sm">
                    <p className="font-medium text-orange-800 dark:text-orange-300">{t("Regime Forfettario")}</p>
                    <p className="text-orange-700 dark:text-orange-400 text-xs mt-0.5">{t("Le fatture non avranno addebito IVA. Verrà inserita automaticamente la dicitura obbligatoria: \"Operazione effettuata ai sensi dell'art.1 commi da 54 a 89 della Legge n. 190/2014 — Regime forfettario\".")}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ─── Registro imprese (art. 2250 c.c., 24/09/2026) ─── */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("Registro imprese")}</CardTitle>
              <CardDescription>
                {t("Per le società questi dati vanno in ogni fattura (art. 2250 del codice civile). Li trovi nella visura camerale.")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="fisc-rea-ufficio">{t("Ufficio REA (provincia)")}</Label>
                  <Input
                    data-guide-id="fatt-rea"
                    id="fisc-rea-ufficio"
                    value={current.rea_ufficio ?? ""}
                    onChange={(e) => updateField("rea_ufficio", e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) || null)}
                    placeholder={current.indirizzo_provincia || "PN"}
                    className="font-mono uppercase"
                    maxLength={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fisc-rea-numero">{t("Numero REA")}</Label>
                  <Input
                    id="fisc-rea-numero"
                    value={current.codice_rea ?? ""}
                    onChange={(e) => updateField("codice_rea", e.target.value.trim() || null)}
                    placeholder="123456"
                    className="font-mono"
                  />
                </div>
                {eSocietaDiCapitali(current.forma_giuridica) && (
                  <div className="space-y-2">
                    <Label data-guide-id="fatt-capitale" htmlFor="fisc-capitale">{t("Capitale sociale versato (€)")}</Label>
                    <CampoDecimale
                      id="fisc-capitale"
                      value={current.capitale_sociale}
                      leggi={numeroScritto}
                      onCommit={(valore, nonSiLegge) => updateField("capitale_sociale", nonSiLegge ? Number.NaN : valore)}
                      placeholder="10000"
                    />
                  </div>
                )}
              </div>
              {eSocieta(current.forma_giuridica) && (
                <div className="flex items-center justify-between">
                  <div>
                    <Label htmlFor="fisc-liquidazione">{t("Società in liquidazione")}</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">{t("In fattura esce «in liquidazione» (LS) invece di «non in liquidazione» (LN).")}</p>
                  </div>
                  <Switch
                    data-guide-id="fatt-liquidazione"
                    id="fisc-liquidazione"
                    checked={current.stato_liquidazione === "LS"}
                    onCheckedChange={(v) => updateField("stato_liquidazione", v ? "LS" : "LN")}
                  />
                </div>
              )}
              {datiReaMancanti(current).length > 0 && (
                <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-3 flex items-start gap-2 text-sm text-orange-800 dark:text-orange-300">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{t("Senza questi dati le fatture della tua società non partono allo SDI: la legge li chiede su ogni fattura.")}</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* DURC: la data si segna qui; nessun avviso parte da solo. */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">DURC</CardTitle>
              <CardDescription>{t("Segna la data di scadenza.")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 max-w-xs">
                <Label htmlFor="durc-scadenza">{t("Scadenza DURC")}</Label>
                <Input
                  data-guide-id="fatt-durc"
                  id="durc-scadenza"
                  type="date"
                  value={current.durc_expiry_date ?? ""}
                  onChange={(e) => updateField("durc_expiry_date", e.target.value || null)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: FATTURAZIONE ELETTRONICA                         */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="elettronica" className="space-y-3 mt-3">
          {isNativeFree(effectiveCompany) ? <FreeUpgrade feature="sdi_live" /> : <FatturaElettronicaPassi
            demo={isDemoCompanyId(companyId)}
            datiPerAttivare={datiBastanoPerAttivare(azienda as unknown as Record<string, unknown> | null | undefined)}
            anagraficaDaSalvare={["partita_iva", "ragione_sociale", "pec", "email"].some((k) => k in form)}
            canale={feConfig}
            caricamento={feLoading}
            ricevute={ricevuteOpenapi}
            onAttiva={() => onboardMutation.mutate()}
            attivando={onboardMutation.isPending}
            onControllaRicevute={() => controllaRicevuteMutation.mutate()}
            controllando={controllaRicevuteMutation.isPending}
            conservazioneAderitoIl={current.conservazione_ade_aderito_il}
            onConservazioneAderitoIl={(valore) => updateField("conservazione_ade_aderito_il", valore)}
          />}

        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: TEMPLATE PDF                                     */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="pdf" className="space-y-3 mt-3">
          <DocumentEditorWorkspace colonne="xl:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]"
            previewClassName="xl:sticky xl:top-4"
            editor={<Card>
              <CardHeader>
                <CardTitle className="text-base">{t("Aspetto dei documenti")}</CardTitle>
                <CardDescription>{t("Colore e logo nei PDF generati dalla fatturazione.")}</CardDescription>
              </CardHeader>
              <CardContent>
                <fieldset disabled={saving} className="min-w-0 space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="colore-fattura">{t("Colore di titoli e righe")}</Label>
                    <div className="flex flex-wrap items-center gap-3">
                      <input data-guide-id="fatt-colore" id="colore-fattura" type="color" value={temaCorrente.accento.toLowerCase()} onChange={(e) => updateField("colore_primario", e.target.value)} className="h-10 w-10 rounded border cursor-pointer" />
                      <div className="flex flex-wrap gap-2">
                        {marchioAzienda && (
                          <button type="button" aria-pressed={seguiAzienda} onClick={() => updateField("colore_primario", marchioAzienda.toLowerCase())}
                            className={`flex h-9 items-center gap-2 rounded-full border-2 pl-1 pr-3 text-xs font-medium transition-colors ${seguiAzienda ? "ring-2 ring-ring ring-offset-2" : "hover:border-foreground/30"}`}>
                            <span aria-hidden className="h-6 w-6 rounded-full border"
                              style={{ background: `linear-gradient(135deg, ${marchioAzienda} 50%, ${normalizzaHex(effectiveCompany?.brand_secondary_color) ?? marchioAzienda} 50%)` }} />
                            {t("Colori dell’azienda")}
                          </button>
                        )}
                        {/* Con due colori aziendali l'azzurro di serie vuol dire «segui l'azienda»: non è un'altra scelta. */}
                        {COLORI_PDF.filter(([c]) => !(c === "#0ea5e9" && temaFattura(c, effectiveCompany).accento !== COLORE_FATTURA_DI_SERIE)).map(([c, nome]) => {
                          const selezionato = !seguiAzienda && temaCorrente.accento.toLowerCase() === c;
                          return <button key={c} type="button" title={t(nome)} aria-label={t(nome)} aria-pressed={selezionato} className={`h-9 w-9 rounded-full border-2 transition-colors ${selezionato ? "ring-2 ring-ring ring-offset-2" : "border-transparent hover:border-foreground/30"}`}
                            style={{ backgroundColor: c }}
                            onClick={() => updateField("colore_primario", c)} />;
                        })}
                      </div>
                    </div>
                  </div>
                  <div data-guide-id="fatt-dimensioni-logo" className="space-y-2 border-t pt-4">
                    <LogoSizeControl value={current.scala_logo} onChange={valore => updateField("scala_logo", valore)} disabled={saving} />
                    <LogoAlignmentControl value={current.allineamento_logo} onChange={valore => updateField("allineamento_logo", valore)} disabled={saving} />
                    <Button data-guide-id="fatt-gestisci-logo" type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setActiveTab("azienda")}>
                      {logoFattura ? t("Gestisci logo in Azienda") : t("Aggiungi un logo in Azienda")}
                    </Button>
                  </div>
                  <DiscardDocumentDraft disabled={saving || !aspettoModificato} etichetta={t("Annulla modifiche all’aspetto")}
                    descrizione={t("Ripristina colore, dimensione e allineamento del logo dell’ultimo salvataggio.")}
                    onDiscard={() => setForm(({ colore_primario: _colore, scala_logo: _scala, allineamento_logo: _allineamento, ...resto }) => resto)} />
                </fieldset>
              </CardContent>
            </Card>}
            anteprima={<Card data-guide-id="fatt-anteprima" aria-label={t("Anteprima con dati di esempio")} className="overflow-hidden">
              <CardHeader className="border-b p-4">
                <div data-guide-id="fatt-documento" className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">{t("Anteprima con dati di esempio")}</CardTitle>
                  <UniformSelect aria-label={t("Documento in anteprima")} value={tipoAnteprima}
                    onChange={(e) => setTipoAnteprima(e.target.value as TipoAnteprimaFiscale)}
                    className="h-10 min-w-36 rounded-md border bg-background px-3 text-sm">
                    <option value="fattura">{t("Fattura")}</option>
                    <option value="nota_credito">{t("Nota di credito")}</option>
                    <option value="proforma">{t("Proforma")}</option>
                    <option value="ddt">DDT</option>
                  </UniformSelect>
                </div>
              </CardHeader>
              <FatturaTemplatePreview tipo={tipoAnteprima} azienda={current as AnagraficaAzienda}
                logoAziendale={effectiveCompany?.logo_url} marchio={effectiveCompany} numero={numeriAnteprima[tipoAnteprima]} />
            </Card>}
          />
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: EMAIL AL CLIENTE                                 */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="email" className="space-y-3 mt-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("Email con cui mandi i documenti")}</CardTitle>
              <CardDescription>
                {t("Oggetto e messaggio che si scrivono da soli quando mandi una fattura al cliente. Il documento parte sempre in allegato, in PDF; chi spedisce può modificare il testo prima di inviare.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <fieldset disabled={saving} className="min-w-0 space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="email-oggetto">{t("Oggetto")}</Label>
                  <Input data-guide-id="fatt-oggetto" id="email-oggetto" value={(current as Record<string, unknown>).email_oggetto_default as string ?? ""}
                    placeholder={OGGETTO_DI_SERIE}
                    onChange={(e) => updateField("email_oggetto_default" as never, e.target.value as never)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email-messaggio">{t("Messaggio")}</Label>
                  <Textarea data-guide-id="fatt-messaggio" id="email-messaggio" rows={6} className="resize-y"
                    value={(current as Record<string, unknown>).email_messaggio_default as string ?? ""}
                    placeholder={MESSAGGIO_DI_SERIE}
                    onChange={(e) => updateField("email_messaggio_default" as never, e.target.value as never)} />
                  <p className="text-xs text-muted-foreground">
                    {t("Il messaggio comincia sotto il saluto «Gentile <cliente>,». Lasciando vuoto si usa il testo di serie.")}
                  </p>
                </div>
                <div data-guide-id="fatt-variabili" className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-medium">{t("Puoi usare questi segnaposto")}</p>
                  <ul className="grid gap-1 sm:grid-cols-2">
                    {SEGNAPOSTO_EMAIL.map((s) => (
                      <li key={s.chiave} className="text-xs text-muted-foreground">
                        <code className="rounded bg-background px-1 py-0.5 text-foreground">{s.chiave}</code> — {t(s.spiegazione)}
                      </li>
                    ))}
                  </ul>
                </div>
                <div data-guide-id="fatt-email-anteprima" className="rounded-lg border p-3">
                  <p className="mb-2 text-xs font-medium text-muted-foreground">{t("Anteprima con dati di esempio")}</p>
                  {(() => {
                    const esempio = {
                      documento: "Fattura", numero: "1/128", data: "30/11/2026", scadenza: "31/12/2026",
                      totale: "6.193,45 €", cliente: "Marco Gatti",
                      azienda: String(current.ragione_sociale ?? t("La tua azienda")),
                    };
                    const oggetto = componiTestoEmail(String((current as Record<string, unknown>).email_oggetto_default ?? "") || OGGETTO_DI_SERIE, esempio);
                    const messaggio = componiTestoEmail(String((current as Record<string, unknown>).email_messaggio_default ?? "") || MESSAGGIO_DI_SERIE, esempio);
                    return <div className="space-y-2 text-sm">
                      <p><span className="text-muted-foreground">{t("Oggetto:")}</span> <span className="font-medium">{oggetto}</span></p>
                      <p className="whitespace-pre-line text-muted-foreground">
                        {t("Gentile {cliente},", { cliente: esempio.cliente })}{"\n"}{messaggio}
                      </p>
                    </div>;
                  })()}
                </div>
              </fieldset>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: PAGAMENTI                                        */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="pagamenti" className="data-[state=active]:grid items-start gap-3 lg:grid-cols-2 [&>p]:col-span-full mt-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("Metodo di pagamento")}</CardTitle>
              <CardDescription>{t("Quello che si seleziona da solo nelle fatture nuove.")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="pag-metodo">{t("Metodo di pagamento (codice SDI)")}</Label>
                <Select value={current.metodo_pagamento_default ?? "MP05"} onValueChange={(v) => updateField("metodo_pagamento_default", v)}>
                  <SelectTrigger data-guide-id="fatt-metodo" id="pag-metodo"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(METODI_PAGAMENTO_SDI).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{k} — {v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("Conto corrente")}</CardTitle>
              <CardDescription>{t("L'IBAN esce sulle fatture, dove si dice come pagare.")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="conto-iban" className="text-xs">IBAN</Label>
                  <Input data-guide-id="fatt-iban" id="conto-iban" value={current.iban_principale ?? ""} onChange={(e) => updateField("iban_principale", e.target.value.replace(/\s+/g, "").toUpperCase())} className="font-mono uppercase text-xs" placeholder={t("IT60X0542811101000000123456")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="conto-bic" className="text-xs">{t("BIC/SWIFT")}</Label>
                  <Input id="conto-bic" value={current.bic_swift ?? ""} onChange={(e) => updateField("bic_swift", e.target.value.toUpperCase())} className="font-mono uppercase text-xs" placeholder={t("BPMOIT22XXX")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="conto-banca" className="text-xs">{t("Nome della banca")}</Label>
                  <Input data-guide-id="fatt-banca" id="conto-banca" value={current.nome_banca ?? ""} onChange={(e) => updateField("nome_banca", e.target.value)} className="text-xs" placeholder={t("Banca Popolare di Milano")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="conto-intestatario" className="text-xs">{t("Intestatario")}</Label>
                  <Input id="conto-intestatario" value={current.intestatario_conto ?? ""} onChange={(e) => updateField("intestatario_conto", e.target.value)} className="text-xs" placeholder={t("Mario Rossi S.r.l.")} />
                </div>
              </div>

              {/* Gli altri conti: chi lavora con più banche li scrive qui una volta e poi li sceglie
                  dalla tendina in fattura, invece di riscrivere l'IBAN ogni volta (19/11/2026).
                  I conti della Tesoreria non servono: l'Open Banking manda l'IBAN mascherato. */}
              <div data-guide-id={altriConti.length ? "fatt-elenco-conti" : undefined} className="mt-5 border-t pt-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p data-guide-id="fatt-altri-conti" className="text-xs font-medium">{t("Altri conti")}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("Se incassi su più banche, aggiungile qui: in fattura le scegli dalla tendina. Quello sopra resta proposto di serie.")}
                    </p>
                  </div>
                  <Button data-guide-id="fatt-aggiungi-conto" type="button" variant="outline" size="sm" className="shrink-0"
                    onClick={() => updateField("conti_fatturazione", [...(altriConti), { nome: "", iban: "", bic: "", banca: "" }])}>
                    {t("Aggiungi conto")}
                  </Button>
                </div>
                {altriConti.map((c, i) => (
                  <div data-guide-id={i === altriConti.length - 1 ? "fatt-conto" : undefined} key={i} className="grid grid-cols-1 gap-2 rounded-md border p-2 sm:grid-cols-[1fr_1.6fr_auto]">
                    <Input aria-label={t("Nome del conto {i}", { i: i + 1 })} value={c.nome ?? ""} placeholder={t("BCC conto lavori")}
                      className="text-xs"
                      onChange={(e) => scriviConto(i, { nome: e.target.value })} />
                    <div className="space-y-1">
                      <Input aria-label={t("IBAN del conto {i}", { i: i + 1 })} value={c.iban ?? ""} placeholder={t("IT60X0542811101000000123456")}
                        className={`font-mono uppercase text-xs ${c.iban && !ibanValido(c.iban) ? "border-destructive" : ""}`}
                        onChange={(e) => scriviConto(i, { iban: pulisciIbanConto(e.target.value) })} />
                      {c.iban && !ibanValido(c.iban) && (
                        <p className="text-[10px] text-destructive">{t("IBAN non valido: IT, 2 cifre, 1 lettera e 22 fra cifre e lettere.")}</p>
                      )}
                    </div>
                    <Button data-guide-id={altriConti.length === 1 ? "fatt-togli-conto" : undefined} type="button" variant="ghost" size="sm" aria-label={t("Togli il conto {i}", { i: i + 1 })}
                      onClick={() => updateField("conti_fatturazione", altriConti.filter((_, k) => k !== i))}>
                      {t("Togli")}
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: NUMERATORI                                       */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="numeratori" className="data-[state=active]:grid items-start gap-3 lg:grid-cols-2 [&>p]:col-span-full lg:grid-rows-[auto_1fr] lg:[&>:nth-child(1)]:row-span-2 mt-3">
          {([
            { tipo: "Fattura", prefix: "prefisso_fattura", numero: "ultimo_numero_fattura", default: "FT", icon: "📄" },
            { tipo: "Nota di Credito", prefix: "prefisso_nc", numero: "ultimo_numero_nc", default: "NC", icon: "📋" },
            { tipo: "DDT", prefix: "prefisso_ddt", numero: "ultimo_numero_ddt", default: "DDT", icon: "🚚" },
          ] as const).map((item) => {
            const eFattura = item.prefix === "prefisso_fattura";
            const ncSegue = item.prefix === "prefisso_nc" && !!current.nc_serie_condivisa;
            // Il formato vale per le fatture e per le note di credito (anche su serie
            // propria: «1/217» le fatture, «2/15» le note). Il DDT resta al predefinito.
            const eNota = item.prefix === "prefisso_nc";
            const badge = eFattura || ncSegue
              ? renderNumero(current.formato_numero, current.prefisso_fattura ?? "FT", ultimoNumero("ultimo_numero_fattura") + 1, annoOggi)
              : renderNumero(eNota ? current.formato_numero : null, current[item.prefix] ?? item.default, ultimoNumero(item.numero) + 1, annoOggi);
            return (
            <Card key={item.tipo}>
              <CardContent className="pt-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-sm">{item.tipo}</h3>
                  <Badge data-guide-id={eFattura ? "fatt-numero" : undefined} variant="outline" className="font-mono text-xs">{badge}</Badge>
                </div>
                {ncSegue ? (
                  <p className="text-sm text-muted-foreground">{t("Segue la serie delle Fatture (serie unica): il prossimo numero è")} <span className="font-mono">{badge}</span>.</p>
                ) : (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs">{t("Prefisso")}</Label>
                    <Input
                      value={current[item.prefix] ?? item.default}
                      onChange={(e) => updateField(item.prefix, e.target.value.toUpperCase().slice(0, 5))}
                      maxLength={5}
                      className="font-mono uppercase"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">{t("Prossimo numero")}</Label>
                    <Input
                      type="number"
                      min={1}
                      value={prossimoNumero(item.numero)}
                      onChange={(e) => updateField(item.numero, Math.max(0, parseInt(e.target.value) - 1))}
                    />
                  </div>
                </div>
                )}
                {eFattura && (
                  <div className="mt-4 space-y-4 border-t pt-4">
                    <div className="space-y-2">
                      <Label className="text-xs">{t("Formato del numero")}</Label>
                      <Input data-guide-id="fatt-formato" value={current.formato_numero ?? ""} onChange={(e) => updateField("formato_numero", e.target.value || null)} placeholder="{prefisso}-{yyyy}-{nnnn}" className="font-mono" />
                      <p className="text-[11px] text-muted-foreground">{t("Segnaposto:")} <span className="font-mono">{"{prefisso} {n} {nnnn} {yyyy} {yy}"}</span>{t(". Vuoto = standard (")}<span className="font-mono">FT-2026-0001</span>{t("). Vale anche per le Note di Credito, col loro prefisso.")}</p>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <Label className="text-xs">{t("Serie unica con le Note di Credito")}</Label>
                        <p className="text-[11px] text-muted-foreground">{t("La nota di credito prende il numero successivo della serie Fatture.")}</p>
                      </div>
                      <Switch data-guide-id="fatt-serie-unica" checked={!!current.nc_serie_condivisa} onCheckedChange={(v) => updateField("nc_serie_condivisa", v)} />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
            );
          })}
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* TAB: AVANZATE                                         */}
        {/* ═══════════════════════════════════════════════════════ */}
        <TabsContent value="avanzate" className="space-y-3 mt-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("IVA, bollo e split payment")}</CardTitle>
              <CardDescription>{t("Come escono sulle fatture l'IVA e il bollo.")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="iva-per-cassa">{t("IVA per cassa")}</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("Esigibilità IVA differita al momento del pagamento (art. 32-bis DL 83/2012)")}</p>
                </div>
                <Switch data-guide-id="fatt-cassa" id="iva-per-cassa" checked={current.iva_per_cassa ?? false} onCheckedChange={(v) => updateField("iva_per_cassa", v)} />
              </div>
              {/* Le fatture escono giuste (esigibilità D e dicitura), ma registro e
                  liquidazione non seguono incassi e pagamenti: meglio dirlo qui
                  che far versare l'IVA nel mese sbagliato (24/09/2026). */}
              {current.iva_per_cassa && (
                <div className="bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900 rounded-lg p-3 flex items-start gap-2 text-xs text-orange-800 dark:text-orange-300">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>
                    {t("Le fatture escono con l'esigibilità differita e la dicitura di legge. Il Registro IVA e la liquidazione di questa app però contano l'IVA delle vendite alla data della fattura e quella degli acquisti alla ricezione, non all'incasso e al pagamento: i versamenti falli calcolare al commercialista. Il regime è ammesso con un volume d'affari fino a 2 milioni di euro.")}
                  </span>
                </div>
              )}
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="split-payment">{t("Split payment (fatture alla pubblica amministrazione)")}</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("Si applica da solo alle fatture verso enti pubblici (art. 17-ter DPR 633/72)")}</p>
                </div>
                <Switch data-guide-id="fatt-split" id="split-payment" checked={current.split_payment_pa ?? true} onCheckedChange={(v) => updateField("split_payment_pa", v)} />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="socio-unico">{t("Società con unico socio")}</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("Spunta se sei una S.r.l. con un solo socio.")}</p>
                </div>
                <Switch data-guide-id="fatt-unico" id="socio-unico" checked={current.socio_unico ?? false} onCheckedChange={(v) => updateField("socio_unico", v)} />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="bollo-automatico">{t("Bollo da 2 € automatico")}</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("Applica da solo il bollo di € 2,00 quando la parte della fattura senza IVA (esente, esclusa, non soggetta, forfettario, lettera d'intento) supera € 77,47")}</p>
                </div>
                <Switch data-guide-id="fatt-bollo" id="bollo-automatico" checked={current.bollo_virtuale_auto ?? true} onCheckedChange={(v) => updateField("bollo_virtuale_auto", v)} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════ */}
        {/* M8 — Export Contabile */}
        <TabsContent value="export-contabile" className="space-y-3 mt-3">
          {isMobile ? (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                {t("L'export contabile si fa da computer: apri questa pagina da lì per scaricare i documenti fiscali del periodo.")}
              </CardContent>
            </Card>
          ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Download className="h-4 w-4" aria-hidden="true" /> {t("Export Contabile")}
              </CardTitle>
              <CardDescription>
                {t("Esporta documenti fiscali in formato CSV o Excel per il tuo commercialista o software di contabilità.")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Format selector */}
              <div className="space-y-2">
                <Label>{t("Formato di esportazione")}</Label>
                <div className="flex gap-2 flex-wrap">
                  {[
                    { id: "csv", label: t("CSV standard"), desc: t("Excel, LibreOffice, Google Sheets") },
                    // L'id resta quello che il backend conosce; il file è un riepilogo
                    // XML nostro (<ExportContabile>), NON il tracciato FatturaPA: prima
                    // l'etichetta prometteva l'import in Danea, TeamSystem e Zucchetti.
                    { id: "fatturapa_xml", label: t("Riepilogo XML"), desc: t("Elenco dei documenti in XML. I file FatturaPA veri si scaricano dal cassetto SDI") },
                    { id: "prima_nota", label: t("Prima nota"), desc: t("Registro contabile semplificato") },
                  ].map((f) => (
                    <button
                      data-guide-id={"fatt-export-" + f.id}
                      key={f.id}
                      type="button"
                      onClick={() => setExportFormat(f.id)}
                      className={`flex-1 min-w-[120px] p-3 rounded-lg border text-left transition-colors ${
                        exportFormat === f.id
                          ? "border-primary bg-primary/10"
                          : "border-border hover:bg-muted"
                      }`}
                    >
                      <p className={`text-sm font-medium ${exportFormat === f.id ? "text-primary" : ""}`}>{f.label}</p>
                      <p className="text-xs text-muted-foreground">{f.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Date range */}
              <div data-guide-id="fatt-date" className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="export-date-from">{t("Dal")}</Label>
                  <Input
                    id="export-date-from"
                    type="date"
                    value={exportDateFrom}
                    onChange={(e) => setExportDateFrom(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="export-date-to">{t("Al")}</Label>
                  <Input
                    id="export-date-to"
                    type="date"
                    aria-invalid={dateInvertite}
                    aria-describedby={dateInvertite ? "export-date-error" : undefined}
                    value={exportDateTo}
                    onChange={(e) => setExportDateTo(e.target.value)}
                  />
                </div>
              </div>

              {dateInvertite && (
                <p id="export-date-error" role="alert" className="text-sm text-destructive">
                  {t("La data finale deve essere uguale o successiva a quella iniziale.")}
                </p>
              )}

              {/* Quick presets */}
              <div data-guide-id="fatt-periodo" className="flex gap-2 flex-wrap">
                {[
                  {
                    label: t("Anno corrente"),
                    from: `${new Date().getFullYear()}-01-01`,
                    to: `${new Date().getFullYear()}-12-31`,
                  },
                  {
                    label: t("Anno precedente"),
                    from: `${new Date().getFullYear() - 1}-01-01`,
                    to: `${new Date().getFullYear() - 1}-12-31`,
                  },
                  {
                    label: t("Trimestre corrente"),
                    from: (() => {
                      const q = Math.floor(new Date().getMonth() / 3);
                      return `${new Date().getFullYear()}-${String(q * 3 + 1).padStart(2, "0")}-01`;
                    })(),
                    to: new Date().toISOString().split("T")[0],
                  },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    variant="outline"
                    size="sm"
                    className="text-xs h-7"
                    onClick={() => { setExportDateFrom(preset.from); setExportDateTo(preset.to); }}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>

              <Separator />

              {/* Export button */}
              <Button
                data-guide-id="fatt-esporta"
                className="w-full gap-2"
                disabled={exportDisabilitato}
                onClick={async () => {
                  if (exportDisabilitato) return;
                  setIsExportingContabile(true);
                  try {
                    const { data, error } = await supabase.functions.invoke("export-contabile", {
                      body: {
                        company_id: effectiveCompany?.id,
                        date_from: exportDateFrom,
                        date_to: exportDateTo,
                        format: exportFormat,
                      },
                    });
                    if (error) {
                      const detail = error.context ? await error.context.json?.().catch((): null => null) : null;
                      throw new Error(detail?.error || error.message || t("Errore nell'esportazione"));
                    }
                    if (!data?.content) throw new Error(t("Nessun dato da esportare"));
                    // Download file
                    const mimeTypes: Record<string, string> = {
                      csv: "text/csv",
                      fatturapa_xml: "application/xml",
                      prima_nota: "text/csv",
                    };
                    const extensions: Record<string, string> = {
                      csv: "csv",
                      fatturapa_xml: "xml",
                      prima_nota: "csv",
                    };
                    const blob = new Blob([data.content], { type: mimeTypes[exportFormat] || "text/plain" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = data.filename || `export-contabile-${exportDateFrom}_${exportDateTo}.${extensions[exportFormat] || "csv"}`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 10000);
                    toast.success(t("Export completato"), { description: t("{rows} righe esportate", { rows: String((data.rows || "") ?? "") }) });
                  } catch (err: unknown) {
                    toast.error(err instanceof Error ? err.message : t("Errore nell'esportazione"));
                  } finally {
                    setIsExportingContabile(false);
                  }
                }}
              >
                {isExportingContabile ? (
                  <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Esportazione in corso...")}</>
                ) : (
                  <><Download className="h-4 w-4" aria-hidden="true" />{t("Esporta documenti fiscali")}</>
                )}
              </Button>

              <p className="text-xs text-muted-foreground text-center">
                {t("Include fatture, note credito e proforma nel periodo selezionato")}
              </p>
            </CardContent>
          </Card>
          )}
        </TabsContent>

      </Tabs>
    </div>
  );
}
