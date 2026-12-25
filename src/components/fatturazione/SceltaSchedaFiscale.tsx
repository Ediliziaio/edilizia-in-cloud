/** Lettura della scheda fiscale in corso, fallita, o schede con dati diversi fra cui scegliere. Altrimenti niente. */
import { useId } from "react";
import { Button } from "@/components/ui/button";
import type { StatoSchedaFiscale } from "@/hooks/useSchedaFiscaleCliente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TIPO: Record<string, string> = { B2C: "Privato", B2B: "Azienda", PA: "Pubblica Amministrazione", Estero: "Estero" };

export function SceltaSchedaFiscale({ stato }: { stato: StatoSchedaFiscale }) {
  const t = useT();
  const gruppo = useId();
  if (stato.inLettura) return <span className="text-xs text-muted-foreground">{t("Verifica dell’anagrafica…")}</span>;
  if (stato.errore) return (
    <div role="alert" className="text-xs text-destructive">
      {t("Impossibile verificare l’anagrafica.")} <Button variant="link" size="sm" onClick={stato.riprova}>{t("Riprova")}</Button>
    </div>
  );
  if (!stato.diverse) return null;
  return (
    <fieldset className="mt-1 space-y-1">
      <legend className="text-xs font-medium text-orange-800">{t("Questo cliente ha più schede fiscali con dati diversi. Scegli quella giusta:")}</legend>
      {stato.schede.map((s) => (
        <label key={s.id} className="flex cursor-pointer items-start gap-2 rounded-md border bg-background px-2 py-1.5 text-xs">
          <input type="radio" name={gruppo} className="mt-0.5" checked={stato.scheda?.id === s.id} onChange={() => stato.scegli(s.id)} />
          <span className="min-w-0 break-words">
            <span className="font-medium">{s.ragione_sociale || [s.nome, s.cognome].filter(Boolean).join(" ") || "—"}</span>
            {" "}
            <span className="text-muted-foreground">
              {[
                s.tipo_cliente && t(TIPO[s.tipo_cliente] ?? s.tipo_cliente),
                s.partita_iva && `P.IVA ${s.partita_iva}`,
                s.codice_fiscale && `C.F. ${s.codice_fiscale}`,
                s.codice_sdi && `SDI ${s.codice_sdi}`,
                s.codice_ipa && `IPA ${s.codice_ipa}`,
                s.pec && `PEC ${s.pec}`,
                [s.indirizzo_via, s.indirizzo_numero_civico, s.indirizzo_cap, s.indirizzo_comune, s.indirizzo_provincia, s.indirizzo_nazione !== "IT" && s.indirizzo_nazione].filter(Boolean).join(" "),
                s.split_payment && "Split payment",
              ].filter(Boolean).join(" · ")}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
