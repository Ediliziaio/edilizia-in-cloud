/**
 * «Dati del contratto» (22/12/2026): i valori che cambiano da un documento all'altro — la penale, i millesimi,
 * la data di inizio di QUESTO appartamento. Il testo resta quello del modello: qui si compilano solo i punti
 * che l'azienda ci ha lasciato aperti.
 */
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  GRUPPI_CAMPI, campiContratto, campoDaCompilare, erroriCampiContratto, gruppoDelCampo, leggiValoriContratto, riempiAMano, riempiAutomatici,
  segnapostiRimasti, valoriConNoti,
  type DatiAutomatici, type TipoCampoContratto,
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

/**
 * I campi {{contratto.…}} del testo, coi valori di questo documento. Non mostra niente se il testo non ne ha.
 * Nessuno è obbligatorio: si segnala solo una data o un numero scritto male.
 */
export function DatiDelContratto({ testo, valori, preventivo, onChange, disabled }: {
  testo: string | null | undefined; valori: unknown; onChange: (valori: Record<string, string>) => void; disabled?: boolean;
  /** Il preventivo, per trovare già scritti il comune, la provincia e il CAP del cantiere. Si possono correggere. */
  preventivo?: unknown;
}) {
  const t = useT();
  const id = useId();
  const campi = useMemo(() => campiContratto(testo), [testo]);
  const scritti = leggiValoriContratto(valori);
  if (campi.length === 0) return null;
  const mostrati = valoriConNoti(valori, preventivo);
  const gruppi = GRUPPI_CAMPI.map((nome) => ({ nome, campi: campi.filter((c) => gruppoDelCampo(c.nome) === nome) })).filter((g) => g.campi.length > 0);
  return (
    <section aria-label={t("Dati del contratto")} className="space-y-2.5 border-t px-3 py-2.5">
      <div>
        <h4 className="text-xs font-semibold">{t("Dati del contratto")}</h4>
        <p className="text-xs text-muted-foreground">{t("Scrivi solo quello che ti serve: il resto esce come riga da riempire a penna.")}</p>
      </div>
      {gruppi.map((g) => (
        <div key={g.nome} role="group" aria-label={t(g.nome)} className="space-y-1.5">
          {gruppi.length > 1 && <p className="text-xs font-medium text-muted-foreground">{t(g.nome)}</p>}
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
            {g.campi.map((c) => {
              const errore = erroriCampiContratto([c], mostrati).length > 0;
              return (
                <div key={c.nome}>
                  <CampoValore id={`${id}-${c.nome}`} etichetta={t(c.etichetta)} tipo={c.tipo} valore={mostrati[c.nome] ?? ""} disabled={disabled}
                    errore={errore} onChange={(v) => onChange({ ...scritti, [c.nome]: v })} />
                  {errore && <p role="alert" className="mt-0.5 text-xs text-amber-800">{t("Controlla il valore, oppure lascialo vuoto.")}</p>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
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
    <section aria-label={t("Dati del contratto")} className={cn("space-y-2 rounded-lg border bg-muted/30 p-3", className)}>
      <p className="text-xs text-muted-foreground">
        {campi.length === 1 ? t("Nel testo c'è 1 campo: compilalo se ti serve, altrimenti esce una riga da riempire.")
          : t("Nel testo ci sono {n} campi: compila quelli che ti servono, gli altri escono come righe da riempire.", { n: campi.length })}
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
