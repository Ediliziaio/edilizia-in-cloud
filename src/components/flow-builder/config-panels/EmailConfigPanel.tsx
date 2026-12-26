import { forwardRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AltreOpzioni } from "./AltreOpzioni";
import { CampoConDati } from "./CampoConDati";
import { VariablePicker } from "./VariablePicker";
import { EvidenzaObbligatoria, campoVuoto } from "./EvidenzaObbligatoria";
import { EmailBodyEditor, type EmailVariable } from "./EmailBodyEditor";
import { EmailPreviewActions } from "./EmailPreviewActions";
import { useModelliEmail } from "@/hooks/useModelliEmail";
import { indirizzoMittenteValido } from "../../../../supabase/functions/_shared/mittenteAutomazione";
import { emailContentEmpty, normalizeAutomationEmailConfig } from "../../../../supabase/functions/_shared/automationEmail";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Variabili lato azienda (contatto/opportunità) per il corpo email. */
const COMPANY_EMAIL_VARIABLES: EmailVariable[] = [
  { key: "contatto.first_name", label: "Nome contatto" },
  { key: "contatto.last_name", label: "Cognome contatto" },
  { key: "contatto.email", label: "Email contatto" },
  { key: "contatto.company_name", label: "Azienda contatto" },
];

/**
 * Variabili di commessa: le risolve il motore quando l'automazione parte da
 * un evento di commessa (supabase/functions/_shared/variabiliCommessa.ts).
 */
const COMMESSA_EMAIL_VARIABLES: EmailVariable[] = [
  { key: "cliente.email", label: "Email cliente della commessa" },
  { key: "cliente.nome", label: "Nome cliente" },
  { key: "cliente.cognome", label: "Cognome cliente" },
  { key: "cliente.nome_completo", label: "Nome e cognome cliente" },
  { key: "commessa.codice", label: "Codice commessa" },
  { key: "commessa.descrizione", label: "Descrizione commessa" },
  { key: "commessa.fase", label: "Fase commessa" },
  { key: "commessa.importo", label: "Importo commessa" },
  { key: "commessa.acconto", label: "Acconto" },
  { key: "commessa.saldo", label: "Saldo" },
  { key: "commessa.data_installazione", label: "Data di posa (es. lunedì 12 ottobre 2026)" },
  { key: "commessa.indirizzo", label: "Indirizzo lavori" },
  { key: "azienda.nome", label: "Nome azienda" },
  { key: "azienda.iban", label: "IBAN azienda" },
  { key: "azienda.intestatario_conto", label: "Intestatario del conto" },
  { key: "azienda.telefono", label: "Telefono azienda" },
  { key: "azienda.email", label: "Email azienda" },
];

/** Trigger che fanno partire l'automazione da una commessa (entità "order"). */
const TRIGGER_COMMESSA = new Set([
  "ordine_creato", "ordine_stato_cambiato", "commessa_data_installazione", "cantiere_creato",
]);

const NESSUN_MODELLO = "__nessuno__";
/** L'email parte dal dominio di piattaforma, con il nome dell'azienda. */
const PIATTAFORMA = "__piattaforma__";

interface EmailConfigPanelProps {
  config: Record<string, any>;
  onChange: (field: string, value: any) => void;
  /** Scrittura di più campi in un colpo solo (collega/scollega il modello). */
  onPatch?: (patch: Record<string, any>) => void;
  triggerItemId?: string;
  companyId?: string;
  /** Le opzioni che valgono per ogni passo (nome, cosa fare se non riesce): stanno in fondo alle altre. */
  altro?: ReactNode;
  altroCompilato?: boolean;
}

export const EmailConfigPanel = forwardRef<HTMLDivElement, EmailConfigPanelProps>(function EmailConfigPanel({ config: rawConfig, onChange, onPatch, triggerItemId, companyId, altro, altroCompilato }, ref) {
  const t = useT();
  const normalized = normalizeAutomationEmailConfig(rawConfig);
  const config: Record<string, any> = { ...rawConfig, destinatario: normalized.email_to, oggetto: normalized.email_subject, corpo: normalized.email_body, modello_id: normalized.template_id, da_nome: normalized.from_name, da_email: normalized.from_email };
  const { data: modelli = [], isLoading: modelliLoading, isError: modelliError } = useModelliEmail(companyId);
  const suCommessa = !!triggerItemId && TRIGGER_COMMESSA.has(triggerItemId);
  const variabili = suCommessa ? [...COMMESSA_EMAIL_VARIABLES, ...COMPANY_EMAIL_VARIABLES] : COMPANY_EMAIL_VARIABLES;

  // Caselle collegate dall'azienda: l'email può partire da una di queste e
  // restare nella sua posta inviata, invece che dal dominio di piattaforma.
  const { data: caselle = [], isLoading: caselleLoading, isError: caselleError } = useQuery({
    queryKey: ["flow-email-caselle", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_oauth_connections")
        .select("id, email_address, status")
        .eq("company_id", companyId!)
        .order("email_address");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; email_address: string; status: string }>;
    },
  });
  const casellaId: string = config.casella_id || "";
  const casella = caselle.find((c) => c.id === casellaId);
  const modelloId: string = config.modello_id || "";
  const modello = modelli.find((m) => m.id === modelloId);
  // Modello scelto ma non più in elenco (cancellato, o azienda diversa):
  // va detto qui, non scoperto quando il motore non trova più il testo.
  const modelloMancante = !!modelloId && !modelliLoading && !modelliError && !modello;

  const patch = (p: Record<string, any>) => {
    if (onPatch) { onPatch(p); return; }
    for (const [k, v] of Object.entries(p)) onChange(k, v);
  };

  const scegliModello = (valore: string) => {
    if (valore === NESSUN_MODELLO) {
      // Scollega: il testo del modello resta nel nodo, così non si perde
      // niente e da qui in poi si modifica solo questa email.
      patch({
        modello_id: "",
        modello_nome: "",
        oggetto: modello?.subject ?? config.oggetto ?? "",
        corpo: modello?.html_content ?? config.corpo ?? "",
      });
      return;
    }
    const scelto = modelli.find((m) => m.id === valore);
    patch({ modello_id: valore, modello_nome: scelto?.name ?? "", ab_attivo: false });
  };

  const dati = (inserisci: (tag: string) => void) => (
    <VariablePicker purpose="email" allowCustomFields={!suCommessa} companyId={companyId} triggerItemId={triggerItemId} extraVariables={variabili} onInsert={inserisci} />
  );
  const conOpzioni = !!(casellaId || config.da_nome || config.da_email || config.cc || config.allega_fattura_commessa || config.oggetto_b || config.ritardo_valore || altroCompilato);

  return (
    <div ref={ref} className="space-y-4">
      <div className="space-y-1.5">
        <Label className="text-xs">{t("A chi")}</Label>
        <CampoConDati
          etichetta={t("Destinatario email")}
          value={String(config.destinatario ?? "")}
          onChange={(v) => onChange("destinatario", v)}
          segnaposto={suCommessa ? t("Il cliente della commessa") : t("La persona che ha fatto partire l'automazione")}
        />
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs text-muted-foreground">{suCommessa ? t("Vuoto: al cliente della commessa. Oppure scrivi un solo indirizzo.") : t("Vuoto: alla persona dell'automazione. Oppure scrivi un solo indirizzo.")}</p>
          <VariablePicker etichetta="Scegli" purpose="recipient" allowCustomFields={!suCommessa} companyId={companyId} triggerItemId={triggerItemId} extraVariables={variabili} onInsert={(v) => onChange("destinatario", v)} />
        </div>
      </div>

      {/* La scelta che decide il resto. Senza modelli salvati non c'è niente da scegliere. */}
      {(modelli.length > 0 || !!modelloId || modelliError) && (
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Testo dell'email")}</Label>
        <Select value={modelloId || NESSUN_MODELLO} onValueChange={scegliModello}>
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder={t("Nessun modello")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NESSUN_MODELLO}>{t("Lo scrivo qui")}</SelectItem>
            {modelli.map((m) => (
              <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {modello && (
          <p className="text-xs text-muted-foreground">{t("Oggetto: «{subject}». Modificando il modello cambiano tutte le email che lo usano.", { subject: String(modello.subject ?? "") })}</p>
        )}
        {modelloMancante && (
          <p className="text-xs font-medium text-destructive">
            {t("Il modello collegato non esiste più: scegline un altro o scrivi il testo qui.")}
          </p>
        )}
        {modelliError && <p role="alert" className="text-xs text-destructive">{t("Non riesco a caricare i modelli. Riprova prima di cambiarne uno.")}</p>}
      </div>
      )}

      {/* Con un modello collegato oggetto e testo NON stanno nel nodo: si
          modificano nel modello. Mostrarli qui vuoti (o peggio modificabili
          senza effetto) è il modo più veloce per far credere di aver
          cambiato un'email che parte invece identica a prima. */}
      {modelloId ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {modello ? t("Oggetto e testo arrivano dal modello «{nome}».", { nome: String(modello.name ?? "") }) : t("Oggetto e testo arrivano dal modello.")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => scegliModello(NESSUN_MODELLO)}
          >
            {t("Scrivi il testo qui")}
          </Button>
        </div>
      ) : (
      <>
      <EvidenzaObbligatoria mostra={campoVuoto(config.oggetto)}>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Oggetto")}</Label>
          <CampoConDati etichetta={t("Oggetto email")} value={String(config.oggetto ?? "")} onChange={(v) => onChange("oggetto", v)} segnaposto={t("Es: Grazie per averci contattato")} dati={dati} />
        </div>
      </EvidenzaObbligatoria>

      {/* Body — editor visuale (niente HTML a mano) */}
      <EvidenzaObbligatoria mostra={emailContentEmpty(config.corpo)}>
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Corpo email")}</Label>
        <EmailBodyEditor
          value={config.corpo}
          onChange={(html) => onChange("corpo", html)}
          variables={variabili}
          triggerItemId={triggerItemId}
          companyId={companyId}
          allowCustomFields={!suCommessa}
        />
      </div>
      </EvidenzaObbligatoria>
      </>
      )}

      {/* Anteprima + invio di prova — col modello si prova il testo del modello */}
      <EmailPreviewActions
        oggetto={modello?.subject ?? config.oggetto}
        corpo={modello?.html_content ?? config.corpo}
        mittenteNome={config.da_nome}
        companyId={companyId}
        disabled={!!modelloId && (modelliLoading || modelliError || modelloMancante)}
      />

      <AltreOpzioni compilate={conOpzioni}>
      {/* Da dove parte: casella dell'azienda o dominio di piattaforma */}
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Invia da")}</Label>
        <Select
          value={casellaId || PIATTAFORMA}
          onValueChange={(v) => onChange("casella_id", v === PIATTAFORMA ? "" : v)}
        >
          <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={PIATTAFORMA}>{t("Email di sistema, con il nome dell'azienda")}</SelectItem>
            {caselle.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.email_address}{c.status !== "active" ? ` ${t("— da ricollegare")}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {casellaId && !casella && !caselleLoading && !caselleError && (
          <p className="text-xs font-medium text-destructive">{t("La casella scelta non è più collegata: scegline un'altra.")}</p>
        )}
        {caselleError && <p role="alert" className="text-xs text-destructive">{t("Non riesco a verificare le caselle collegate. Riprova prima di cambiare mittente.")}</p>}
        {casella && casella.status !== "active" && (
          <p className="text-xs font-medium text-destructive">{t("{email_address} è scollegata: finché non la ricolleghi da Impostazioni → Il mio profilo → Email le email non partono.", { email_address: String(casella.email_address ?? "") })}</p>
        )}
        {casella?.status === "active" && (
          <p className="text-xs text-muted-foreground">{t("Parte da {email_address} e la trovi nella sua posta inviata.", { email_address: String(casella.email_address ?? "") })}</p>
        )}
        {!caselleLoading && !caselleError && caselle.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t("Per inviare dalla casella dell'azienda collegala prima in Impostazioni → Il mio profilo → Email.")}
          </p>
        )}
      </div>

      {/* Mittente personalizzato: solo per l'email di sistema. Dalla casella
          collegata il mittente è la casella stessa. */}
      {!casellaId && (
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Da (mittente)")}</Label>
        <Input
          value={config.da_nome || ""}
          onChange={e => onChange("da_nome", e.target.value)}
          placeholder={t("Nome mittente")}
          className="h-9 text-sm"
        />
        <Input
          value={config.da_email || ""}
          onChange={e => onChange("da_email", e.target.value)}
          placeholder="email@azienda.it"
          className="h-9 text-sm"
        />
        {config.da_email?.trim() && !indirizzoMittenteValido(config.da_email) ? (
          <p className="text-xs font-medium text-destructive">{t("Indirizzo non valido: non verrà usato.")}</p>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t("Vuoto: vale il mittente nelle Impostazioni dell'automazione, se c'è, altrimenti quello dell'azienda.")}
          </p>
        )}
      </div>
      )}

      {/* Fattura in allegato: solo sulle automazioni di commessa */}
      {suCommessa && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Label className="text-xs">{t("Allega la fattura della commessa")}</Label>
            <p className="text-xs text-muted-foreground">
              {t("L'ultima caricata nella cartella «Fatture e pagamenti» della commessa (se ci sono anche ricevute, vince il file con «fattura» nel nome). Se non c'è, l'email non parte e l'errore resta nello storico.")}
            </p>
          </div>
          <Switch
            checked={config.allega_fattura_commessa === true}
            onCheckedChange={(v) => onChange("allega_fattura_commessa", v)}
            aria-label={t("Allega la fattura della commessa")}
          />
        </div>
      )}

      {/* CC */}
      <div className="space-y-1.5">
        <Label className="text-xs">{t("CC (opzionale)")}</Label>
        <Input
          value={config.cc || ""}
          aria-label={t("CC email")}
          onChange={e => onChange("cc", e.target.value)}
          placeholder="cc@azienda.it"
          className="h-9 text-sm"
        />
        <p className="text-xs text-muted-foreground">{t("Separa gli indirizzi con una virgola. Le copie sono visibili ai destinatari; il canale marketing di sistema può richiedere una casella collegata.")}</p>
      </div>

      {/* Metà dei destinatari riceve l'oggetto A, metà il B. La scelta è stabile: se l'invio viene ritentato
          la stessa persona riceve la stessa versione. */}
      {!modelloId && (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <Label className="text-xs">{t("Prova un secondo oggetto")}</Label>
            <p className="text-xs text-muted-foreground">
              {t("Metà dei contatti riceve questo al posto del primo.")}
            </p>
          </div>
          <Switch
            checked={!!config.oggetto_b && config.ab_attivo !== false}
            onCheckedChange={(v) => onChange("ab_attivo", v)}
            aria-label={t("Prova un secondo oggetto")}
            disabled={!config.oggetto_b}
          />
        </div>
        <CampoConDati etichetta={t("Oggetto alternativo email")} value={String(config.oggetto_b ?? "")} onChange={(v) => onChange("oggetto_b", v)} segnaposto={t("Lo stesso messaggio, detto in un altro modo")} dati={dati} />
        {config.oggetto_b && config.ab_attivo === false && (
          <p className="text-xs text-orange-600 dark:text-orange-500">
            {t("Secondo oggetto scritto ma spento: parte solo il primo.")}
          </p>
        )}
      </div>
      )}

      {/* Send delay */}
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Ritardo invio")}</Label>
        <div className="flex gap-2">
          <Input
            type="number"
            aria-label={t("Ritardo invio email")}
            min={0}
            value={config.ritardo_valore || 0}
            onChange={e => onChange("ritardo_valore", parseInt(e.target.value) || 0)}
            className="h-9 w-24 text-sm"
          />
          <Select value={config.ritardo_unita || "minuti"} onValueChange={v => onChange("ritardo_unita", v)}>
            <SelectTrigger className="h-9 flex-1 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="minuti">{t("Minuti")}</SelectItem>
              <SelectItem value="ore">{t("Ore")}</SelectItem>
              <SelectItem value="giorni">{t("Giorni")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

        {altro}
      </AltreOpzioni>
    </div>
  );
});
