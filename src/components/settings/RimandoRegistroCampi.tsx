/**
 * La riga che, dentro l'editor dei moduli di cantiere, dice quanti ALTRI campi personalizzati ha l'azienda e
 * porta al registro unico (Impostazioni → Campi personalizzati → «Rapportini e verbali»).
 *
 * Avvisa anche quando un campo scritto qui porta un nome che esiste già nell'altro impianto: avvisa, non
 * blocca — a volte lo stesso nome è voluto, ma va saputo.
 */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRegistroCampi } from "@/hooks/useRegistroCampi";
import { OBJECT_NAME_MAP } from "@/lib/custom-fields/objects";
import { OGGETTI_MODULO, nomiDoppiAltroImpianto } from "@/lib/custom-fields/registroCampi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const REGISTRO = "/azienda/impostazioni/campi-personalizzati";
const etichettaOggetto = (o: string) => OGGETTI_MODULO[o] ?? OBJECT_NAME_MAP[o] ?? o;

export function RimandoRegistroCampi({ etichette = [] }: { etichette?: string[] }) {
  const tr = useT();
  const { data = [] } = useRegistroCampi(true);

  const altri = useMemo(
    () => data.filter((c) => c.provenienza === "custom_field" && !c.archiviato),
    [data],
  );
  const doppi = useMemo(() => {
    const trovati = new Map<string, string[]>();
    for (const etichetta of etichette) {
      const nomi = nomiDoppiAltroImpianto(data, etichetta, "modulo_cantiere", etichettaOggetto);
      if (nomi.length) trovati.set(nomi[0].nome, nomi.map((n) => n.oggetto));
    }
    return [...trovati.entries()];
  }, [data, etichette]);

  if (altri.length === 0 && doppi.length === 0) return null;

  return (
    <div className="space-y-2">
      {altri.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
          <span>
            {altri.length === 1
              ? tr("La tua azienda ha anche 1 altro campo personalizzato, fuori dai moduli di cantiere.")
              : tr("La tua azienda ha anche {n} altri campi personalizzati, fuori dai moduli di cantiere.", { n: String(altri.length) })}
          </span>
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <Link to={REGISTRO}>{tr("Vedi tutti i campi")} <ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Link>
          </Button>
        </div>
      )}
      {doppi.map(([nome, oggetti]) => (
        <p key={nome} role="status" className="flex items-start gap-1.5 text-xs text-orange-700 dark:text-orange-400">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {tr("Esiste già un campo «{nome}» su «{oggetto}».", { nome, oggetto: tr(oggetti[0]) })}
            {" "}{tr("Puoi usarlo comunque: controlla che significhi la stessa cosa.")}
          </span>
        </p>
      ))}
    </div>
  );
}
