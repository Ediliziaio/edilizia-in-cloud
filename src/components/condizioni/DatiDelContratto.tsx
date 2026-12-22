/**
 * «Dati del contratto» (22/12/2026): i valori che cambiano da un documento all'altro — la penale, i millesimi,
 * la data di inizio di QUESTO appartamento. Il testo resta quello del modello: qui si compilano solo i punti
 * che l'azienda ci ha lasciato aperti.
 */
import { useId, useMemo, useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  campiContratto, campoDaCompilare, erroriCampiContratto, leggiValoriContratto, riempiAMano, riempiAutomatici, segnapostiRimasti,
  type CampoContratto, type DatiAutomatici, type TipoCampoContratto,
} from "@/lib/condizioni/campi";

function CampoValore({ id, etichetta, tipo, valore, errore, disabled, onChange }: {
  id: string; etichetta: string; tipo: TipoCampoContratto; valore: string; errore?: boolean; disabled?: boolean; onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{etichetta}</Label>
      <div className="relative">
        <Input id={id} type={tipo === "data" ? "date" : "text"} inputMode={tipo === "numero" || tipo === "importo" ? "decimal" : undefined}
          className={cn("h-9 max-md:h-11", tipo === "importo" && "pr-7", errore && "border-amber-400")} aria-invalid={errore || undefined}
          value={valore} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        {tipo === "importo" && <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">€</span>}
      </div>
    </div>
  );
}

/** I campi {{contratto.…}} del testo, coi valori di questo documento. Non mostra niente se il testo non ne ha. */
export function DatiDelContratto({ testo, valori, onChange, disabled }: {
  testo: string | null | undefined; valori: unknown; onChange: (valori: Record<string, string>) => void; disabled?: boolean;
}) {
  const t = useT();
  const id = useId();
  const campi = useMemo(() => campiContratto(testo), [testo]);
  const scritti = leggiValoriContratto(valori);
  if (campi.length === 0) return null;
  const incompleto = (c: CampoContratto) => erroriCampiContratto([c], scritti).length > 0;
  const mancano = campi.filter(incompleto).length;
  return (
    <section aria-label={t("Dati del contratto")} className="space-y-2 border-t px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <h4 className="text-xs font-semibold">{t("Dati del contratto")}</h4>
        <p role="status" className={cn("flex items-center gap-1 text-xs", mancano ? "text-amber-800" : "text-emerald-700")}>
          {mancano ? <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" /> : <Check aria-hidden="true" className="h-3.5 w-3.5" />}
          {mancano ? t("{n} su {totale} da compilare", { n: mancano, totale: campi.length }) : t("Tutti compilati")}
        </p>
      </div>
      <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
        {campi.map((c) => (
          <CampoValore key={c.nome} id={`${id}-${c.nome}`} etichetta={c.etichetta} tipo={c.tipo} valore={scritti[c.nome] ?? ""} disabled={disabled}
            errore={!!scritti[c.nome]?.trim() && incompleto(c)} onChange={(v) => onChange({ ...scritti, [c.nome]: v })} />
        ))}
      </div>
      {mancano > 0 && <p className="text-xs text-muted-foreground">{t("Finché sono vuoti, nel PDF esce una riga da riempire e il contratto non si manda in firma.")}</p>}
    </section>
  );
}

/**
 * Per i documenti che tengono una copia del testo (accordo col committente, lavori extra, fattura…): i campi
 * rimasti si scrivono qui e finiscono dentro il testo.
 */
export function CompilaCampiNelTesto({ testo, onTesto, dati, disabled, className }: {
  testo: string | null | undefined; onTesto: (testo: string) => void; disabled?: boolean; className?: string;
  /** I dati che il documento conosce già: si trovano scritti, e si possono correggere. */
  dati?: DatiAutomatici;
}) {
  const t = useT();
  const id = useId();
  const [scritti, setValori] = useState<Record<string, string>>({});
  const campi = useMemo(() => segnapostiRimasti(testo).map(campoDaCompilare), [testo]);
  if (campi.length === 0) return null;
  const valori: Record<string, string> = Object.fromEntries(campi.map((c) => {
    const noto = dati ? riempiAutomatici(`{{${c.chiave}}}`, dati) : "";
    return [c.chiave, scritti[c.chiave] ?? (noto.startsWith("{{") ? "" : noto)];
  }));
  const pronti = campi.some((c) => valori[c.chiave]?.trim());
  return (
    <section aria-label={t("Dati del contratto")} className={cn("space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3", className)}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-amber-900">
        <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" />
        {campi.length === 1 ? t("Nel testo c'è 1 campo da compilare") : t("Nel testo ci sono {n} campi da compilare", { n: campi.length })}
      </p>
      <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
        {campi.map((c) => (
          <CampoValore key={c.chiave} id={`${id}-${c.chiave}`} etichetta={t(c.etichetta)} tipo={c.tipo} valore={valori[c.chiave] ?? ""} disabled={disabled}
            onChange={(v) => setValori((x) => ({ ...x, [c.chiave]: v }))} />
        ))}
      </div>
      <Button type="button" size="sm" variant="outline" disabled={disabled || !pronti}
        onClick={() => { onTesto(riempiAMano(String(testo ?? ""), valori)); setValori({}); }}>
        {t("Inserisci nel testo")}
      </Button>
    </section>
  );
}
