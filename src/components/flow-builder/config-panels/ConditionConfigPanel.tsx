import { UniformSelect } from "@/components/ui/uniform-select";
import { Plus, Trash2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAutomationFieldDefinitions } from "@/hooks/useAutomationFieldDefinitions";
import { AUTOMATION_CUSTOM_OBJECTS,CUSTOM_TRIGGER_OBJECTS,customFieldId,customFilterType } from "../../../../supabase/functions/_shared/automationFieldContract";
import { ConditionValueInput } from "@/components/marketing/automations/ConditionValueInput";
import { conditionOperatorAliases } from "../../../../supabase/functions/_shared/automationValidation";
import { OPERATORI_DATA } from "../../../../supabase/functions/_shared/condizioniData";
import { TRIGGER_MAP } from "@/lib/flow-node-catalog";
import { CAMPI_CONTEGGIO } from "../../../../supabase/functions/_shared/automationConteggi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CAMPI = [
  { value: "contatto.first_name", label: "Nome contatto" },
  { value: "contatto.last_name", label: "Cognome contatto" },
  { value: "contatto.email", label: "Email contatto" },
  { value: "contatto.phone", label: "Telefono contatto" },
  { value: "contatto.city", label: "Città contatto" },
  { value: "contatto.province", label: "Provincia contatto" },
  { value: "contatto.source", label: "Fonte contatto" },
  // I tag sono un elenco: "contiene"/"non contiene" valgono sul tag intero.
  // Senza questa voce le sequenze che si fermano su un tag (il classico
  // «stop nutrimento») non erano scrivibili dal pannello.
  { value: "contatto.tags", label: "Tag contatto" },
  { value: "opportunita.value", label: "Valore opportunità" },
  { value: "opportunita.stage_id", label: "Stage opportunità" },
  { value: "appuntamento.status", label: "Stato appuntamento" },
  { value: "appuntamento.appointment_date", label: "Data appuntamento" },
  { value: "appuntamento.calendar_id", label: "Calendario appuntamento" },
  // telefonata, cliente (showroom), sopralluogo_preventivo, rilievo_tecnico,
  // videocall…: chiamata e showroom vogliono promemoria diversi.
  { value: "appuntamento.appointment_type", label: "Tipo appuntamento" },
  { value: "ordine.total_amount", label: "Importo ordine" },
  { value: "ticket.priority", label: "Priorità ticket" },
  // Conteggi e somme sul contatto: si confrontano con gli operatori numerici.
  ...CAMPI_CONTEGGIO,
];

const OPERATORI = [
  { value: "uguale", label: "= uguale a" },
  { value: "diverso", label: "≠ diverso da" },
  { value: "contiene", label: "contiene" },
  { value: "non_contiene", label: "non contiene" },
  { value: "inizia_con", label: "inizia con" },
  { value: "vuoto", label: "è vuoto" },
  { value: "non_vuoto", label: "non è vuoto" },
  { value: "maggiore", label: "> maggiore di" },
  { value: "minore", label: "< minore di" },
  { value: "maggiore_uguale", label: "≥ maggiore o uguale" },
  { value: "minore_uguale", label: "≤ minore o uguale" },
  // Per le date (ora italiana): «l'appuntamento è da oggi in poi?»
  { value: "da_oggi", label: "è oggi o dopo (date)" },
  { value: "prima_di_oggi", label: "è prima di oggi (date)" },
  { value: "oggi", label: "è oggi (date)" },
  { value: "domani", label: "è domani (date)" },
];

interface ConditionRow {
  campo: string;
  operatore: string;
  valore: any;
}

interface ConditionConfigPanelProps {
  config: Record<string, any>;
  onChange: (field: string, value: any) => void;
  companyId?: string;
  triggerCategory?: string;
  /** Il punto di partenza: i suoi numeri (soglia, residuo, giorni…) si possono usare nelle condizioni. */
  triggerItemId?: string;
}

export function ConditionConfigPanel({ config, onChange, companyId, triggerCategory, triggerItemId }: ConditionConfigPanelProps) {
  // I numeri arrivati con l'evento (campi senza punto nel nome): nel motore si leggono come `segnale.<nome>`.
  const campiSegnale = (triggerItemId ? TRIGGER_MAP[triggerItemId]?.outputVariables ?? [] : [])
    .filter((v) => v.type === "number" && !v.id.includes("."))
    .map((v) => ({ value: `segnale.${v.id}`, label: v.label }));
  const t = useT();
  // Il motore legge solo questi oggetti: un campo dell'assistenza, scelto qui, farebbe fallire il flusso.
  const diPartenza=CUSTOM_TRIGGER_OBJECTS[triggerCategory??""]??"";
  const scope=String(config.custom_object_type??(AUTOMATION_CUSTOM_OBJECTS.has(diPartenza)?diPartenza:"contact"));
  const {data:customFields=[],isError}=useAutomationFieldDefinitions(companyId,scope);
  const condizioni: ConditionRow[] = config.condizioni || [{ campo: "", operatore: "uguale", valore: "" }];
  const logica = config.operatore_logico || "AND";

  const updateCondizioni = (next: ConditionRow[]) => onChange("condizioni", next);

  const updateRow = (i: number, updates: Partial<ConditionRow>) => {
    const next = [...condizioni];
    next[i] = { ...next[i], ...updates };
    updateCondizioni(next);
  };

  const removeRow = (i: number) => {
    if (condizioni.length <= 1) return;
    updateCondizioni(condizioni.filter((_, idx) => idx !== i));
  };

  const addRow = () => {
    updateCondizioni([...condizioni, { campo: "", operatore: "uguale", valore: "" }]);
  };

  const noValueOps = ["vuoto", "non_vuoto", ...OPERATORI_DATA];

  return (
    <div className="space-y-4">
      <Label htmlFor="condition-custom-object">{t("Campi personalizzati di")}</Label><UniformSelect id="condition-custom-object" className="w-full rounded border bg-background p-2 text-sm" value={scope} onChange={e=>onChange("custom_object_type",e.target.value)}>{Object.entries({contact:"Contatto",opportunity:"Opportunità",appointment:"Appuntamento",order:"Commessa",quote:"Preventivo",task:"Task",employee:"Dipendente",warehouse:"Magazzino",ordini_variazione:"Variante",giornale_lavori:"Giornale lavori",duvri_document:"DUVRI"}).map(([id,label])=><option key={id} value={id}>{t(label)}</option>)}</UniformSelect>
      <p className="text-xs text-muted-foreground">{t("Si legge il record del flusso o quello realmente collegato, non un record arbitrario.")}</p>
      {isError&&<p role="alert" className="text-xs text-destructive">{t("Impossibile leggere i campi personalizzati. Riprova prima di pubblicare.")}</p>}
      {/* Logic toggle */}
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Logica")}</Label>
        <div className="flex rounded-lg border overflow-hidden w-fit">
          {(["AND", "OR"] as const).map(l => (
            <button
              key={l}
              onClick={() => onChange("operatore_logico", l)}
              className={cn(
                "px-5 py-1.5 text-xs font-semibold transition-colors",
                logica === l
                  ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                  : "text-muted-foreground hover:bg-accent/50"
              )}
            >
              {l}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {logica === "AND" ? t("Tutte le condizioni devono essere vere") : t("Almeno una condizione vera")}
        </p>
      </div>

      {/* Condition rows */}
      <div className="space-y-2">
        {condizioni.map((cond, i) => (
          <div key={i} className="border rounded-lg p-2.5 bg-muted/30 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                {i === 0 ? "SE" : logica === "AND" ? "E" : "OPPURE"}
              </span>
              {condizioni.length > 1 && (
                <button onClick={() => removeRow(i)} className="p-0.5 text-muted-foreground hover:text-destructive">
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
            <Select value={cond.campo || ""} onValueChange={v => updateRow(i, { campo: v })}>
              <SelectTrigger className="h-7 text-xs">
                <SelectValue placeholder={t("Seleziona campo...")} />
              </SelectTrigger>
              <SelectContent>
                {cond.campo&&!CAMPI.some(c=>c.value===cond.campo)&&!campiSegnale.some(c=>c.value===cond.campo)&&!customFields.some(f=>f.id===customFieldId(cond.campo))&&<SelectItem value={cond.campo} disabled>{t("Campo non disponibile")}</SelectItem>}
                {campiSegnale.map(c => <SelectItem key={c.value} value={c.value}>{t(c.label)}</SelectItem>)}
                {CAMPI.map(c => <SelectItem key={c.value} value={c.value}>{t(c.label)}</SelectItem>)}
                {customFields.filter(f=>f.field_type!=="file").map(f=><SelectItem key={f.id} value={`custom_field.${f.id}`}>{t("{name} · personalizzato", { name: String(f.name ?? "") })}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={cond.operatore} onValueChange={v => updateRow(i, { operatore: v })}>
              <SelectTrigger className="h-7 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPERATORI.map(o => <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>)}
              </SelectContent>
            </Select>
            {!noValueOps.includes(cond.operatore) && customFieldId(cond.campo) && customFields.some(f=>f.id===customFieldId(cond.campo)) ? (()=>{
              const field=customFields.find(f=>f.id===customFieldId(cond.campo))!;
              return <ConditionValueInput field={{key:cond.campo,label:field.name,type:customFilterType(field.field_type),group:"Campi personalizzati",options:field.options?.map(v=>({value:v,label:v}))}} operator={conditionOperatorAliases[cond.operatore]??cond.operatore} value={cond.valore} companyId={companyId} onChange={v=>updateRow(i,{valore:v})} />;
            })() : !noValueOps.includes(cond.operatore) && (
              <Input
                value={cond.valore}
                onChange={e => updateRow(i, { valore: e.target.value })}
                placeholder={t("Valore...")}
                className="h-7 text-xs"
              />
            )}
          </div>
        ))}
      </div>

      {/* Add */}
      <Button variant="outline" size="sm" className="w-full text-xs" onClick={addRow}>
        <Plus className="h-3 w-3 mr-1" /> {t("Aggiungi condizione")}
      </Button>
    </div>
  );
}
