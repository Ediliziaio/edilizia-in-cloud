// src/components/orders/generali/condominio/CampiAmministratore.tsx
// Chi amministra il palazzo: uno già scritto (lo stesso studio ne segue tanti) o uno nuovo.
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAmministratori, type AmministratoreScelto } from "@/hooks/useCondominio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const NUOVO = "nuovo";

export function CampiAmministratore({ valore, onCambia, senzaTitolo = false }: { valore: AmministratoreScelto; onCambia: (a: AmministratoreScelto) => void; /** Il titolo lo mette già il riquadro che lo contiene. */ senzaTitolo?: boolean }) {
  const t = useT();
  const id = useId();
  const { data: elenco = [] } = useAmministratori();
  // Il nome di uno già scritto non si cambia da qui: riscrivendolo si rinominava lo studio in tutti i suoi palazzi.
  const scelto = valore.id ? elenco.find((a) => a.id === valore.id) ?? { ...valore, id: valore.id, palazzi: 0 } : undefined;
  const scelte = scelto && !elenco.some((a) => a.id === scelto.id) ? [scelto, ...elenco] : elenco;
  return (
    <fieldset className="grid gap-2">
      <legend className={senzaTitolo ? "sr-only" : "mb-1.5 text-sm font-medium"}>{t("Amministratore del condominio")} <span className="font-normal text-muted-foreground">{t("(facoltativo)")}</span></legend>
      {scelte.length > 0 && (
        <Select value={valore.id ?? NUOVO} onValueChange={(v) => {
          const a = elenco.find((x) => x.id === v);
          onCambia(a ? { id: a.id, nome: a.nome, telefono: a.telefono ?? "", email: a.email ?? "" } : { id: null, nome: "", telefono: "", email: "" });
        }}>
          <SelectTrigger aria-label={t("Scegli un amministratore")} className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NUOVO}>{t("Uno nuovo")}</SelectItem>
            {scelte.map((a) => <SelectItem key={a.id} value={a.id}>{a.nome}{a.palazzi > 1 ? ` · ${t("{n} palazzi", { n: a.palazzi })}` : ""}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {!scelto && <Label htmlFor={`${id}-nome`} className="sr-only">{t("Nome o studio")}</Label>}
      {!scelto && <Input id={`${id}-nome`} className="h-9" maxLength={200} placeholder={t("Nome o studio")} value={valore.nome} onChange={(e) => onCambia({ ...valore, nome: e.target.value })} />}
      <div className="grid grid-cols-2 gap-2">
        <Input className="h-9" type="tel" maxLength={60} aria-label={t("Telefono")} placeholder={t("Telefono")} value={valore.telefono} onChange={(e) => onCambia({ ...valore, telefono: e.target.value })} />
        <Input className="h-9" type="email" maxLength={200} aria-label={t("Email")} placeholder={t("Email")} value={valore.email} onChange={(e) => onCambia({ ...valore, email: e.target.value })} />
      </div>
      {scelto && scelto.palazzi > 1 && <p className="text-xs text-muted-foreground">{t("Se cambi i recapiti, cambiano in tutti i suoi palazzi.")}</p>}
    </fieldset>
  );
}
