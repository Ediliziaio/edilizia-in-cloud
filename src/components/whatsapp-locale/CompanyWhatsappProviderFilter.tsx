import { useId } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
export type ConversationProvider = 'other' | 'meta' | 'openwa';
export function CompanyWhatsappProviderFilter({ value, allowLocal, onChange }: {
  value: ConversationProvider;
  allowLocal: boolean;
  onChange: (provider: ConversationProvider) => void;
}) {
  const id = useId();
  return <div className="space-y-1">
    <Label htmlFor={id}>Canale o numero collegato</Label>
    <Select value={value === 'openwa' && !allowLocal ? 'other' : value} onValueChange={v=>onChange(v as ConversationProvider)}>
      <SelectTrigger id={id}><SelectValue/></SelectTrigger><SelectContent>
      <SelectItem value="other">Tutti i canali</SelectItem>
      <SelectItem value="meta">WhatsApp Meta</SelectItem>
      {allowLocal && <SelectItem value="openwa">WhatsApp QR Code aziendale</SelectItem>}
      </SelectContent></Select>
    {value === 'meta' && <p className="text-xs text-muted-foreground">
      Il filtro riguarda l’elenco. Per rispondere con Meta, scegli WhatsApp nel composer della conversazione.
    </p>}
  </div>;
}
