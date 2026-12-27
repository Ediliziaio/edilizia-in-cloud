import { forwardRef, useEffect, useRef, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { dataScrittaPerIntero } from "@/lib/dataScritta";

type Props = Omit<ComponentProps<typeof Input>, "type" | "value" | "defaultValue" | "onChange" | "onBlur" | "onKeyDown"> & {
  valore: string | null | undefined;
  /** Salva la data. `false` = rifiutata (chi la rifiuta ha già detto perché): nel campo torna quella di prima. */
  onSalva: (valore: string | null) => boolean | void;
};

/**
 * Una data che si salva da sola quando si esce dal campo, o con Invio. A ogni tasto no: mentre si scrive l'anno il
 * valore è già una data («0002-01-12») e finiva salvata, o rifiutata prima di aver finito.
 */
export const CampoDataSalvata = forwardRef<HTMLInputElement, Props>(function CampoDataSalvata({ valore, onSalva, ...resto }, ref) {
  const salvata = valore ?? "";
  /** La data intera scritta e non ancora salvata: chiudendo la finestra con Esc il campo sparisce senza che se ne esca. */
  const inAttesa = useRef<string | null>(null);
  // Se la data cambia da fuori il campo riparte da quella: ciò che non si vede più non si salva.
  useEffect(() => { inAttesa.current = null; }, [salvata]);
  const onSalvaRef = useRef(onSalva);
  useEffect(() => { onSalvaRef.current = onSalva; });
  useEffect(() => () => {
    const data = inAttesa.current;
    inAttesa.current = null;
    if (data) onSalvaRef.current(data);
  }, []);
  return (
    <Input {...resto} ref={ref} type="date" key={salvata} defaultValue={salvata}
      onChange={(e) => { const v = e.currentTarget.value; inAttesa.current = v !== salvata && dataScrittaPerIntero(v) ? v : null; }}
      onBlur={(e) => {
        const campo = e.currentTarget, v = campo.value;
        inAttesa.current = null;
        // Scritta a metà risulta vuota: non deve cancellare quella salvata.
        if (campo.validity.badInput || (v && !dataScrittaPerIntero(v))) { campo.value = salvata; return; }
        if (v !== salvata && onSalva(v || null) === false) campo.value = salvata;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
      }} />
  );
});
