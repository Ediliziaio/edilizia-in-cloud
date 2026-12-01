import { useId } from 'react';
import { Label } from '@/components/ui/label';
export type ConversationProvider = 'other' | 'meta' | 'openwa';
export function CompanyWhatsappProviderFilter({ value, allowLocal, onChange }: {
  value: ConversationProvider;
  allowLocal: boolean;
  onChange: (provider: ConversationProvider) => void;
}) {
  const id = useId();
  return <div className="space-y-1">
    <Label htmlFor={id}>Filtra elenco per canale</Label>
    <select id={id} className="w-full rounded-md border bg-background p-2 text-sm"
      value={value === 'openwa' && !allowLocal ? 'other' : value}
      onChange={(e) => onChange(e.target.value as ConversationProvider)}>
      <option value="other">Altri canali (email, SMS e WhatsApp)</option>
      <option value="meta">WhatsApp Meta</option>
      {allowLocal && <option value="openwa">WhatsApp Locale aziendale</option>}
    </select>
    {value === 'meta' && <p className="text-xs text-muted-foreground">
      Il filtro riguarda l’elenco. Per rispondere con Meta, scegli WhatsApp nel composer della conversazione.
    </p>}
  </div>;
}
