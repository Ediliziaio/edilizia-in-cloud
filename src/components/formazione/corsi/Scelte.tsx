import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AREE, PER_CHI } from "@/lib/formazione/corsi";
import type { PortalArea, PortalAudience } from "@/lib/portalLearningApi";

/** Una tendina con la sua etichetta, uguale in tutte le finestre dei corsi. */
export function Scelta<T extends string>({ etichetta, voci, value, onChange, disabled }: {
  etichetta: string; voci: Array<[T, string]>; value: T; onChange: (valore: T) => void; disabled?: boolean;
}) {
  const id = useId();
  return <div className="grid gap-1.5">
    <Label htmlFor={id}>{etichetta}</Label>
    <Select value={value} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent>{voci.map(([v, testo]) => <SelectItem key={v} value={v}>{testo}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

type Campo<T> = { value: T; onChange: (valore: T) => void; disabled?: boolean };

export function SceltaArea(props: Campo<PortalArea>) {
  const t = useT();
  return <Scelta etichetta={t("Area")} voci={(Object.keys(AREE) as PortalArea[]).map((a) => [a, t(AREE[a])])} {...props} />;
}

export function SceltaPerChi(props: Campo<PortalAudience>) {
  const t = useT();
  return <Scelta etichetta={t("Per chi")} voci={(Object.keys(PER_CHI) as PortalAudience[]).map((a) => [a, t(PER_CHI[a])])} {...props} />;
}
