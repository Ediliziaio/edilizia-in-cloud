import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { Check, ChevronsUpDown, Plus, Trash2 } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MARKETING_APPOINTMENT_STATUS_OPTIONS } from "@/lib/marketingAppointmentStatus";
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

// Le stesse parole della frase in cima: «se la città è Verona e il valore è più di 5000».
const OPERATORI = [
  { value: "uguale", label: "è" },
  { value: "diverso", label: "non è" },
  { value: "contiene", label: "contiene" },
  { value: "non_contiene", label: "non contiene" },
  { value: "inizia_con", label: "inizia con" },
  { value: "vuoto", label: "è vuoto" },
  { value: "non_vuoto", label: "è compilato" },
  { value: "maggiore", label: "è più di" },
  { value: "minore", label: "è meno di" },
  { value: "maggiore_uguale", label: "è almeno" },
  { value: "minore_uguale", label: "è al massimo" },
  // Per le date (ora italiana): «l'appuntamento è da oggi in poi?»
  { value: "da_oggi", label: "è da oggi in poi" },
  { value: "prima_di_oggi", label: "è già passata" },
  { value: "oggi", label: "è oggi" },
  { value: "domani", label: "è domani" },
];
const NUMERI = ["maggiore", "minore", "maggiore_uguale", "minore_uguale"];
const PER_TIPO: Record<string, string[]> = {
  testo: ["uguale", "diverso", "contiene", "non_contiene", "inizia_con", "vuoto", "non_vuoto"],
  tag: ["contiene", "non_contiene", "vuoto", "non_vuoto"],
  elenco: ["uguale", "diverso", "vuoto", "non_vuoto"],
  numero: ["uguale", "diverso", ...NUMERI, "vuoto", "non_vuoto"],
  data: [...OPERATORI_DATA, "vuoto", "non_vuoto"],
};
const voci = (elenco: Record<string, string>) => Object.entries(elenco).map(([value, label]) => ({ value, label }));
/** I campi che nel database hanno pochi valori fissi: si scelgono, non si indovinano. */
const VALORI: Record<string, { value: string; label: string }[]> = {
  "appuntamento.status": MARKETING_APPOINTMENT_STATUS_OPTIONS.map(({ value, label }) => ({ value, label })),
  "ticket.priority": voci({ bassa: "Bassa", normale: "Normale", media: "Media", alta: "Alta", urgente: "Urgente" }),
  "appuntamento.appointment_type": voci({
    telefonata: "Telefonata", videocall: "Videochiamata", cliente: "Appuntamento Cliente", sopralluogo_preventivo: "Sopralluogo Preventivo",
    sopralluogo: "Sopralluogo", rilievo_tecnico: "Rilievo Tecnico", misurazione: "Misurazione", conferma_ordine: "Conferma Ordine",
    consegna: "Consegna", inizio_lavori: "Inizio Lavori", fine_lavori: "Fine Lavori", collaudo: "Collaudo", assistenza: "Assistenza Post-Vendita",
    manutenzione: "Manutenzione", riunione: "Riunione", generico: "Generico", altro: "Altro",
  }),
};
const CON_ELENCO_VIVO: Record<string, string> = { "opportunita.stage_id": "stage_id", "appuntamento.calendar_id": "calendar_id" };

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
  const [oggettoAperto, setOggettoAperto] = useState(config.custom_object_type != null);
  const condizioni: ConditionRow[] = config.condizioni || [{ campo: "", operatore: "uguale", valore: "" }];
  const logica = config.operatore_logico || "AND";
  const personalizzati = customFields.filter((f) => f.field_type !== "file");

  const updateCondizioni = (next: ConditionRow[]) => onChange("condizioni", next);
  const updateRow = (i: number, updates: Partial<ConditionRow>) => updateCondizioni(condizioni.map((c, k) => (k === i ? { ...c, ...updates } : c)));

  const gruppi = [
    { titolo: t("Dati di chi parte"), campi: campiSegnale },
    { titolo: t("Contatto"), campi: CAMPI.filter((c) => c.value.startsWith("contatto.")) },
    { titolo: t("Opportunità"), campi: CAMPI.filter((c) => c.value.startsWith("opportunita.")) },
    { titolo: t("Appuntamento"), campi: CAMPI.filter((c) => c.value.startsWith("appuntamento.")) },
    { titolo: t("Commessa e assistenza"), campi: CAMPI.filter((c) => /^(ordine|ticket)\./.test(c.value)) },
    { titolo: t("Quante volte e quanto"), campi: CAMPI_CONTEGGIO },
  ].map((g) => ({ ...g, campi: g.campi.map((c) => ({ value: c.value, label: t(c.label) })) }))
    .concat([{ titolo: t("Campi personalizzati"), campi: personalizzati.map((f) => ({ value: `custom_field.${f.id}`, label: String(f.name ?? "") })) }])
    .filter((g) => g.campi.length);
  const nomeDi = (campo: string) => gruppi.flatMap((g) => g.campi).find((c) => c.value === campo)?.label;

  const tipoDi = (campo: string): string => {
    if (campo in VALORI || campo in CON_ELENCO_VIVO) return "elenco";
    if (campo === "contatto.tags") return "tag";
    if (campo === "appuntamento.appointment_date") return "data";
    const suo = customFieldId(campo) && customFields.find((f) => f.id === customFieldId(campo));
    if (suo) return ({ number: "numero", date: "data" } as Record<string, string>)[customFilterType(suo.field_type)] ?? "tutto";
    if (/^segnale\./.test(campo) || CAMPI_CONTEGGIO.some((c) => c.value === campo) || ["opportunita.value", "ordine.total_amount"].includes(campo)) return "numero";
    return campo ? "testo" : "tutto";
  };
  /** Gli operatori che hanno senso per quel campo, più quello già salvato: non sparisce mai una scelta fatta. */
  const operatoriDi = (campo: string, scelto: string) => {
    const ammessi = PER_TIPO[tipoDi(campo)];
    return OPERATORI.filter((o) => !ammessi || ammessi.includes(o.value) || o.value === scelto);
  };
  const scegliCampo = (i: number, campo: string) => {
    if (campo === condizioni[i].campo) return;
    const ammessi = PER_TIPO[tipoDi(campo)];
    updateRow(i, { campo, valore: "", operatore: !ammessi || ammessi.includes(condizioni[i].operatore) ? condizioni[i].operatore : ammessi[0] });
  };

  const valore = (cond: ConditionRow, i: number) => {
    if (["vuoto", "non_vuoto", ...OPERATORI_DATA].includes(cond.operatore)) return null;
    const cambia = (v: any) => updateRow(i, { valore: v });
    const suo = customFields.find((f) => f.id === customFieldId(cond.campo));
    if (customFieldId(cond.campo) && suo) {
      return <ConditionValueInput field={{ key: cond.campo, label: suo.name, type: customFilterType(suo.field_type), group: "Campi personalizzati", options: suo.options?.map((v) => ({ value: v, label: v })) }}
        operator={conditionOperatorAliases[cond.operatore] ?? cond.operatore} value={cond.valore} companyId={companyId} onChange={cambia} />;
    }
    const soloUguale = ["uguale", "diverso"].includes(cond.operatore);
    if (CON_ELENCO_VIVO[cond.campo] && soloUguale) {
      return <ConditionValueInput field={{ key: CON_ELENCO_VIVO[cond.campo], label: nomeDi(cond.campo) ?? "", type: "select", group: "" }} operator="equals" value={cond.valore} companyId={companyId} onChange={cambia} />;
    }
    const scelte = soloUguale ? VALORI[cond.campo] : undefined;
    if (scelte) {
      const scritto = String(cond.valore ?? "");
      return (
        <Select value={scritto} onValueChange={cambia}>
          <SelectTrigger aria-label={t("Valore")} className="h-9 text-sm"><SelectValue placeholder={t("Scegli…")} /></SelectTrigger>
          <SelectContent>
            {scritto && !scelte.some((o) => o.value === scritto) && <SelectItem value={scritto}>{scritto}</SelectItem>}
            {scelte.map((o) => <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    }
    return <Input aria-label={t("Valore")} inputMode={tipoDi(cond.campo) === "numero" ? "decimal" : undefined} value={cond.valore ?? ""} onChange={(e) => cambia(e.target.value)} placeholder={t("Valore...")} className="h-9 text-sm" />;
  };

  return (
    <div className="space-y-3">
      {isError && <p role="alert" className="text-xs text-destructive">{t("Impossibile leggere i campi personalizzati. Riprova prima di pubblicare.")}</p>}
      {condizioni.length > 1 && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Quante devono essere vere")}</Label>
          <Select value={logica} onValueChange={(v) => onChange("operatore_logico", v)}>
            <SelectTrigger aria-label={t("Quante devono essere vere")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="AND">{t("Tutte")}</SelectItem>
              <SelectItem value="OR">{t("Almeno una")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {condizioni.map((cond, i) => (
        <div key={i} className={cn("space-y-2", i > 0 && "border-t pt-3")}>
          <div className="flex min-h-8 items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">{i === 0 ? t("Se") : logica === "AND" ? t("e") : t("oppure")}</span>
            {condizioni.length > 1 && (
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Rimuovi condizione")} title={t("Rimuovi condizione")} onClick={() => updateCondizioni(condizioni.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></Button>
            )}
          </div>
          <SceltaCampo gruppi={gruppi} valore={cond.campo} nome={cond.campo ? nomeDi(cond.campo) ?? t("Campo non disponibile") : undefined} onScegli={(v) => scegliCampo(i, v)} />
          <Select value={cond.operatore} onValueChange={(v) => updateRow(i, { operatore: v })}>
            <SelectTrigger aria-label={t("Confronto")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {operatoriDi(cond.campo, cond.operatore).map((o) => <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>)}
            </SelectContent>
          </Select>
          {valore(cond, i)}
        </div>
      ))}

      <Button variant="outline" size="sm" className="h-9 w-full text-xs" onClick={() => updateCondizioni([...condizioni, { campo: "", operatore: "uguale", valore: "" }])}>
        <Plus className="h-4 w-4" />{t("Aggiungi condizione")}
      </Button>

      {/* I campi personalizzati nell'elenco sono quelli di un tipo di scheda alla volta: quasi sempre è già quello giusto. */}
      {oggettoAperto ? (
        <div className="space-y-1.5">
          <Label htmlFor="condition-custom-object" className="text-xs">{t("Campi personalizzati di")}</Label>
          <UniformSelect id="condition-custom-object" className="w-full rounded border bg-background p-2 text-sm" value={scope} onChange={(e) => onChange("custom_object_type", e.target.value)}>
            {Object.entries(OGGETTI).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
          </UniformSelect>
          <p className="text-xs text-muted-foreground">{t("Si legge la scheda che ha fatto partire l'automazione, o quella collegata.")}</p>
        </div>
      ) : (
        <button type="button" className="text-left text-xs text-primary underline underline-offset-2" onClick={() => setOggettoAperto(true)}>{t("Non trovi un campo personalizzato?")}</button>
      )}
    </div>
  );
}

const OGGETTI = { contact: "Contatto", opportunity: "Opportunità", appointment: "Appuntamento", order: "Commessa", quote: "Preventivo", task: "Attività", employee: "Dipendente", warehouse: "Magazzino", ordini_variazione: "Lavoro extra", giornale_lavori: "Giornale lavori", duvri_document: "DUVRI" };

function SceltaCampo({ gruppi, valore, nome, onScegli }: { gruppi: { titolo: string; campi: { value: string; label: string }[] }[]; valore: string; nome?: string; onScegli: (v: string) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={aperto} aria-label={t("Campo da controllare")} className={cn("h-9 w-full justify-between text-sm font-normal", !nome && "text-muted-foreground")}>
          <span className="truncate">{nome ?? t("Scegli cosa controllare")}</span><ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command filter={(voce, cerca) => (cerca.toLowerCase().split(/\s+/).every((p) => voce.toLowerCase().includes(p)) ? 1 : 0)}>
          <CommandInput placeholder={t("Cerca: città, valore, tag…")} />
          <CommandList>
            <CommandEmpty>{t("Nessun dato con questo nome")}</CommandEmpty>
            {gruppi.map((g) => (
              <CommandGroup key={g.titolo} heading={g.titolo}>
                {g.campi.map((c) => (
                  <CommandItem key={c.value} value={`${c.label} ${c.value}`} onSelect={() => { onScegli(c.value); setAperto(false); }}>
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>{c.value === valore && <Check className="h-4 w-4 shrink-0" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
