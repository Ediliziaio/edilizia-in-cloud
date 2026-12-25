import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { humanizeTaskStatus } from "@/lib/taskStatuses";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { CampoConDati } from "./CampoConDati";
import { VariablePicker } from "./VariablePicker";
import { EvidenzaObbligatoria, campoVuoto } from "./EvidenzaObbligatoria";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Select non accetta il valore vuoto: nel passo resta scritto «», che per il motore vuol dire lasciare com'è. */
const NON_CAMBIARE = "__non_cambiare__";

interface TaskConfigPanelProps {
  config: Record<string, any>;
  onChange: (field: string, value: any) => void;
  companyId?: string;
  triggerItemId?: string;
}

export function TaskConfigPanel({ config, onChange, companyId, triggerItemId }: TaskConfigPanelProps) {
  const t = useT();
  const { data: persone = [] } = useCompanyStaffUsers(companyId);
  const aggiorna = config.item_id === "aggiorna_task" || config.itemId === "aggiorna_task";
  const { statuses } = useTaskStatuses(companyId);
  // «In attesa» lo decide il flusso della commessa: da qui non si propone, come gli stati che non esistono (più).
  const stati = statuses.filter((s) => s.stage !== "blocked");
  const stato: string = config.stato || NON_CAMBIARE;
  // Creando, il vuoto ha un valore di partenza; aggiornando vuol dire lasciare com'è, e va detto.
  const chi: string = config.assegnato_a || (aggiorna ? NON_CAMBIARE : "contatto_owner");
  const priorita: string = config.priorita || (aggiorna ? NON_CAMBIARE : "media");
  const scegli = (campo: string) => (v: string) => onChange(campo, v === NON_CAMBIARE ? "" : v);
  const nonCambiare = aggiorna && <SelectItem value={NON_CAMBIARE}>{t("Non cambiare")}</SelectItem>;
  const dati = (inserisci: (tag: string) => void) => <VariablePicker companyId={companyId} triggerItemId={triggerItemId} onInsert={inserisci} />;
  return (
    <div className="space-y-4">
      {aggiorna && (
        <EvidenzaObbligatoria mostra={campoVuoto(config.task_id)}>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("Quale attività")}</Label>
            <CampoConDati etichetta={t("Quale attività")} value={String(config.task_id ?? "")} onChange={(v) => onChange("task_id", v)} />
            <button type="button" className="text-xs text-primary underline underline-offset-2" onClick={() => onChange("task_id", "{{task.id}}")}>{t("Usa l'attività che ha fatto partire l'automazione")}</button>
          </div>
        </EvidenzaObbligatoria>
      )}
      {aggiorna && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Nuovo stato")}</Label>
          <Select value={stato} onValueChange={scegli("stato")}>
            <SelectTrigger aria-label={t("Nuovo stato")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {nonCambiare}
              {stato !== NON_CAMBIARE && !stati.some((s) => s.value === stato) && (
                <SelectItem value={stato} disabled>{t("{nomeScelto} (non più disponibile)", { nomeScelto: humanizeTaskStatus(stato) })}</SelectItem>
              )}
              {stati.map((s) => <SelectItem key={s.value} value={s.value}>{t(s.label)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      <EvidenzaObbligatoria mostra={!aggiorna && campoVuoto(config.titolo)}>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Titolo attività")}</Label>
          <CampoConDati etichetta={t("Titolo attività")} value={String(config.titolo ?? "")} onChange={(v) => onChange("titolo", v)} segnaposto={t("Es: Richiamare il cliente")} dati={dati} />
        </div>
      </EvidenzaObbligatoria>

      <div className="space-y-1.5">
        <Label className="text-xs">{t("Assegna a")}</Label>
        <Select value={chi} onValueChange={scegli("assegnato_a")}>
          <SelectTrigger aria-label={t("Assegna a")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {nonCambiare}
            <SelectItem value="contatto_owner">{t("Chi segue il contatto")}</SelectItem>
            {/* Scelte di prima che non indicano una persona: si leggono e si cambiano, non si propongono più. */}
            {chi === "utente_corrente" && <SelectItem value="utente_corrente">{t("Utente corrente")}</SelectItem>}
            {chi === "specifico" && <SelectItem value="specifico" disabled>{t("Scegli la persona")}</SelectItem>}
            {![NON_CAMBIARE, "contatto_owner", "utente_corrente", "specifico"].includes(chi) && !persone.some((p) => p.id === chi) && <SelectItem value={chi}>{t("Utente salvato non disponibile")}</SelectItem>}
            {persone.map((p) => <SelectItem key={p.id} value={p.id}>{[p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || t("Senza nome")}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Scadenza (giorni)")}</Label>
          <Input type="number" min={0} aria-label={t("Scadenza (giorni)")} value={aggiorna ? config.scadenza_giorni ?? "" : config.scadenza_giorni || 1} placeholder={aggiorna ? t("Non cambiare") : undefined}
            onChange={(e) => { const n = parseInt(e.target.value); onChange("scadenza_giorni", aggiorna ? (Number.isNaN(n) ? "" : n) : n || 1); }} className="h-9 text-sm" />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Priorità")}</Label>
          <Select value={priorita} onValueChange={scegli("priorita")}>
            <SelectTrigger aria-label={t("Priorità")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {nonCambiare}
              <SelectItem value="bassa">{t("Bassa")}</SelectItem>
              <SelectItem value="media">{t("Media")}</SelectItem>
              <SelectItem value="alta">{t("Alta")}</SelectItem>
              <SelectItem value="urgente">{t("Urgente")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">{t("Descrizione")}</Label>
        <CampoConDati etichetta={t("Descrizione")} righe={3} value={String(config.descrizione ?? "")} onChange={(v) => onChange("descrizione", v)} dati={dati} />
      </div>
    </div>
  );
}
