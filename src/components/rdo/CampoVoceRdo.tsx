import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { opzioniUnita, unitaNormalizzata } from "@/lib/orders/rigaAcquisto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";

type Props = {
  campo: "descrizione" | "quantita" | "unita_misura";
  valore: string | number;
  disabled: boolean;
  onSave: (value: string | number) => Promise<unknown>;
};

/** Una cella fallita torna al dato salvato; non deve sembrare già salvata. */
export function CampoVoceRdo(props: Props) {
  // Solo un nuovo valore realmente salvato rimonta la cella, anche dopo refetch.
  return <Cella key={String(props.valore)} {...props} />;
}
function Cella({ campo, valore, disabled, onSave }: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const numerico = campo === "quantita";
  const label = numerico ? t("Quantità richiesta") : campo === "descrizione" ? t("Descrizione voce richiesta") : t("Unità di misura richiesta");

  // L'unità si sceglie, non si scrive: a mano erano usciti «ml» e «ML» nello
  // stesso archivio, e il fornitore legge due cose diverse (09/11/2026).
  if (campo === "unita_misura") {
    const scelta = unitaNormalizzata(String(valore)) || "pz";
    return <OfficeSelect
      label={label}
      value={scelta}
      disabled={disabled || busy}
      className="h-10 w-24 px-2 [&_.spiega]:hidden"
      options={opzioniUnita(scelta).map((o) => ({
        value: o.value,
        label: <>{o.breve}{o.nota && <span className="spiega"> — {o.nota}</span>}</>,
      }))}
      onValueChange={async (v) => {
        if (saving.current || disabled || v === scelta) return;
        saving.current = true;
        setBusy(true);
        try {
          await onSave(v);
        } catch {
          toast.error(t("Voce non salvata. Ho ripristinato il valore precedente: riprova."));
        } finally {
          saving.current = false;
          setBusy(false);
        }
      }}
    />;
  }

  const mostra = (v: string | number) => numerico ? testoDelNumero(Number(v)) : String(v);
  const salva = async (input: HTMLInputElement | HTMLTextAreaElement) => {
    if (saving.current || disabled) return;
    const raw = input.value.trim();
    const next = numerico ? numeroScritto(raw) ?? 0 : raw;
    if (numerico ? !(Number(next) > 0) : !raw) {
      input.value = mostra(valore);
      toast.error(numerico ? t("Indica una quantità maggiore di zero.") : campo === "descrizione" ? t("Inserisci la descrizione dell’articolo.") : t("Inserisci l’unità di misura."));
      return;
    }
    if (mostra(next) === mostra(valore)) { input.value = mostra(valore); return; }
    saving.current = true;
    setBusy(true);
    try {
      await onSave(next);
      input.value = mostra(next);
    } catch {
      input.value = mostra(valore);
      toast.error(t("Voce non salvata. Ho ripristinato il valore precedente: riprova."));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  if (campo === "descrizione") {
    return <Textarea
      aria-label={label}
      aria-busy={busy}
      defaultValue={valore}
      disabled={disabled || busy}
      rows={1}
      className="min-h-9 min-w-0 flex-1 resize-y py-2 text-sm max-sm:basis-[calc(100%-2rem)]"
      onBlur={async e => salva(e.currentTarget)}
    />;
  }

  return <Input
    aria-label={label}
    aria-busy={busy}
    type="text"
    inputMode={numerico ? "decimal" : undefined}
    defaultValue={mostra(valore)}
    disabled={disabled || busy}
    className={numerico ? "w-20 text-right tabular-nums max-sm:ml-7" : "w-16"}
    onBlur={async e => salva(e.currentTarget)}
  />;
}
