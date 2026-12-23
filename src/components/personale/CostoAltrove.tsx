import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import type { DoveCosto } from "@/hooks/usePagheScoperte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Il costo del mese non passa dalla prima nota paghe: dove sta? La risposta cambia i conti. Se è in una scrittura,
 * stipendi e F24 pagati chiudono i suoi debiti; se sono i pagamenti stessi, restano fra i costi.
 */
export function CostoAltrove({ bottone, disabled, onSalva }: {
  bottone: string;
  disabled?: boolean;
  onSalva: (scelta: { dove: DoveCosto; motivo: string }, fatto: () => void) => void;
}) {
  const t = useT();
  const [dove, setDove] = useState<DoveCosto | "">("");
  const [motivo, setMotivo] = useState("");
  return (
    <form className="ml-auto flex min-w-0 grow basis-[26rem] flex-wrap items-center justify-end gap-2 sm:flex-nowrap" onSubmit={(e) => {
      e.preventDefault();
      if (dove) onSalva({ dove, motivo: motivo.trim() }, () => { setDove(""); setMotivo(""); });
    }}>
      <UniformSelect aria-label={t("Dove sta il costo del mese")} className="h-8 w-full shrink-0 rounded-md border bg-background px-2 text-left text-sm sm:w-56"
        value={dove} onChange={(e) => setDove(e.target.value as DoveCosto | "")}>
        <option value="">{t("Dove sta il costo?")}</option>
        <option value="scrittura">{t("In una scrittura: i pagamenti ne chiudono i debiti")}</option>
        <option value="pagamenti">{t("Nei pagamenti di stipendi e F24: restano fra i costi")}</option>
      </UniformSelect>
      <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className="h-8 min-w-0 flex-1 basis-40 sm:max-w-64"
        aria-label={t("Dove è registrato il costo del personale")} placeholder={t("Es. registrato dal commercialista")} />
      <Button type="submit" size="sm" variant="outline" disabled={disabled || !dove || motivo.trim().length < 5}>{bottone}</Button>
    </form>
  );
}
