import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Plus, Trash2, GripVertical } from 'lucide-react';
import type { useTemplateFields } from '@/hooks/useDocumentoTemplates';
import type { DocumentoTemplate, FieldTipo } from '@/types/fea';
import { slugCampo } from '@/lib/documenti/templateCompilazione';
import { TemplatePdfPositions } from './TemplatePdfPositions';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TemplateFieldEditorProps {
  campi: ReturnType<typeof useTemplateFields>;
  templateId: string;
  companyId: string;
  template?: DocumentoTemplate;
}

const TIPI_CAMPO: { value: FieldTipo; label: string }[] = [
  { value: 'testo', label: 'Testo' },
  { value: 'numero', label: 'Numero' },
  { value: 'data', label: 'Data' },
  { value: 'valuta', label: 'Valuta (€)' },
  { value: 'scelta', label: 'Scelta multipla' },
  { value: 'email', label: 'Email' },
  { value: 'telefono', label: 'Telefono' },
];

function toSlug(s: string): string {
  return slugCampo(s);
}

export function TemplateFieldEditor({ templateId, companyId, template, campi }: TemplateFieldEditorProps) {
  const tr = useT();
  const { fields, isLoading, error: fieldsError, refetch, addField, removeField, updatePositions } = campi;
  const confirm = useConfirm();

  const [nome, setNome] = useState('');
  const [etichetta, setEtichetta] = useState('');
  const [tipo, setTipo] = useState<FieldTipo>('testo');
  const [obbligatorio, setObbligatorio] = useState(true);
  const [opzioniRaw, setOpzioniRaw] = useState('');
  const [nomeManuale, setNomeManuale] = useState(false);
  const [errore, setErrore] = useState('');

  const handleEtichettaChange = (v: string) => {
    setEtichetta(v);
    if (!nomeManuale) setNome(toSlug(v));
  };

  const handleNomeChange = (v: string) => {
    setNome(toSlug(v));
    setNomeManuale(true);
  };

  const segnaposto = nome ? `{{${nome}}}` : '';

  const handleAdd = () => {
    if (!nome || !etichetta) return;
    if (fields.some(f => f.nome.toLowerCase() === nome.toLowerCase())) { setErrore(tr("Esiste già un campo con questo nome.")); return; }
    const opzioniScelta = tipo === 'scelta'
      ? opzioniRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : null;
    if (tipo === 'scelta' && !opzioniScelta?.length) { setErrore(tr("Inserisci almeno un’opzione per il campo scelta.")); return; }
    setErrore('');

    addField.mutate({
      template_id: templateId,
      company_id: companyId,
      nome,
      etichetta,
      tipo,
      segnaposto: segnaposto || `{{${nome}}}`,
      opzioni_scelta: opzioniScelta,
      obbligatorio,
      valore_default: null,
      ordinamento: fields.length,
      posizioni_pdf: [],
    }, {
      onSuccess: () => {
        setNome('');
        setEtichetta('');
        setTipo('testo');
        setObbligatorio(true);
        setOpzioniRaw('');
        setNomeManuale(false);
      },
    });
  };

  return (
    <div className="space-y-6">
      {fieldsError && <p role="alert" className="text-sm text-red-700">{tr("Impossibile caricare i campi.")} <button className="underline" onClick={() => void refetch()}>{tr("Riprova")}</button></p>}
      {/* Lista campi esistenti */}
      {!isLoading && fields.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-medium text-slate-700">{tr("Campi configurati")}</h4>
          <div className="space-y-1.5">
            {fields.map((f) => (
              <div
                key={f.id}
                className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border"
              >
                <GripVertical className="h-4 w-4 text-slate-300 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-800">{f.etichetta}</p>
                  <p className="text-xs text-slate-500">
                    {f.segnaposto} · {f.tipo}
                    {f.obbligatorio && ` ${tr("· obbligatorio")}`}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-500 hover:bg-red-50 hover:text-red-700"
                  aria-label={tr("Elimina campo {etichetta}", { etichetta: String(f.etichetta ?? "") })}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: tr("Eliminare il campo dal template?"),
                        description: tr("Il campo \"{etichetta}\" ({segnaposto}) verrà rimosso dal template.", { etichetta: String(f.etichetta ?? ""), segnaposto: String(f.segnaposto ?? "") }),
                        confirmLabel: 'Elimina',
                        variant: 'destructive',
                      })
                    ) {
                      removeField.mutate(f.id);
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Form aggiungi campo */}
      <div className="space-y-4 border rounded-xl p-4 bg-slate-50">
        <h4 className="text-sm font-semibold text-slate-700">{tr("Aggiungi campo")}</h4>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="field-etichetta">{tr("Etichetta visibile *")}</Label>
            <Input
              id="field-etichetta"
              value={etichetta}
              onChange={(e) => handleEtichettaChange(e.target.value)}
              placeholder={tr("Es. Nome cliente")}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="field-nome">{tr("Nome tecnico")}</Label>
            <Input
              id="field-nome"
              value={nome}
              onChange={(e) => handleNomeChange(e.target.value)}
              placeholder="nome_cliente"
            />
            {segnaposto && (
              <p className="text-xs text-slate-500">{tr("Segnaposto:")} <code>{segnaposto}</code></p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>{tr("Tipo campo")}</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as FieldTipo)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPI_CAMPO.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="obbligatorio">{tr("Obbligatorio")}</Label>
            <div className="flex items-center gap-2 pt-2">
              <Switch
                id="obbligatorio"
                checked={obbligatorio}
                onCheckedChange={setObbligatorio}
              />
              <span className="text-sm text-slate-600">{obbligatorio ? tr("Sì") : tr("No")}</span>
            </div>
          </div>
        </div>

        {tipo === 'scelta' && (
          <div className="space-y-1.5">
            <Label htmlFor="opzioni">{tr("Opzioni (separate da virgola)")}</Label>
            <Input
              id="opzioni"
              value={opzioniRaw}
              onChange={(e) => setOpzioniRaw(e.target.value)}
              placeholder={tr("Opzione 1, Opzione 2, Opzione 3")}
            />
          </div>
        )}

        <Button
          type="button"
          onClick={handleAdd}
          disabled={!nome || !etichetta || addField.isPending || !!fieldsError || isLoading}
          className="gap-2 bg-orange-500 hover:bg-orange-600 text-white"
        >
          <Plus className="h-4 w-4" />
          {tr("Aggiungi campo")}
        </Button>
        {errore && <p role="alert" className="text-sm text-red-700">{errore}</p>}
      </div>
      {template?.file_type === 'pdf' && <TemplatePdfPositions template={template} fields={fields}
        busy={updatePositions.isPending} onPosition={(id, posizioni_pdf) => updatePositions.mutate({ id, posizioni_pdf })} />}
    </div>
  );
}
