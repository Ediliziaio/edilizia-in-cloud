import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";

interface Props {
  companyId: string;
  ddtId: string;
  /** Quanto si può rendere: mai più del ricevuto, né della giacenza libera. */
  massimo: number;
  unita: string;
  /** Articolo di magazzino a matricola: al posto della quantità si scelgono i pezzi. */
  stockMatricolaId: string | null;
  inCorso: boolean;
  onConferma: (quantita: number, matricole?: string[]) => void;
  onAnnulla: () => void;
}

export function RendiConsegna({ companyId, ddtId, massimo, unita, stockMatricolaId, inCorso, onConferma, onAnnulla }: Props) {
  const t = useT();
  const [testo, setTesto] = useState(() => testoDelNumero(massimo));
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const pezzi = useQuery<{ serial_number: string }[]>({
    queryKey: ["ddt-consegne-matricole", companyId, ddtId, stockMatricolaId],
    enabled: !!stockMatricolaId,
    queryFn: async () => {
      const { data, error } = await db.from("stock_units").select("serial_number")
        .eq("company_id", companyId).eq("stock_item_id", stockMatricolaId!)
        .eq("purchase_ddt_ricezione_id", ddtId).eq("status", "available")
        .order("serial_number");
      if (error) throw error;
      return data ?? [];
    },
  });
  const quantita = stockMatricolaId ? scelte.size : numeroScritto(testo) ?? 0;
  const valida = Number.isFinite(quantita) && quantita > 0 && quantita <= massimo + 0.000001;
  const massimoScritto = massimo.toLocaleString(intlCampo(), { maximumFractionDigits: 4, useGrouping: true });
  return (
    <div className="mt-1.5 w-full space-y-1.5 rounded-md border bg-background p-2 text-xs">
      {stockMatricolaId ? (
        <fieldset disabled={inCorso} className="space-y-1">
          <legend>{t("Scegli le matricole da rendere")}</legend>
          {pezzi.isError && <p role="alert" className="text-destructive">{t("Impossibile verificare le matricole.")}</p>}
          {(pezzi.data ?? []).map((p) => (
            <label key={p.serial_number} className="mr-3 inline-flex items-center gap-1 font-mono">
              <input type="checkbox" checked={scelte.has(p.serial_number)} onChange={(e) => setScelte((prima) => {
                const n = new Set(prima);
                if (e.target.checked) n.add(p.serial_number); else n.delete(p.serial_number);
                return n;
              })} />
              {p.serial_number}
            </label>
          ))}
          {pezzi.isSuccess && !pezzi.data.length && <p>{t("Nessuna matricola di questa bolla è disponibile in magazzino.")}</p>}
        </fieldset>
      ) : (
        <label className="block max-w-40 space-y-1">
          {t("Quantità da rendere")}
          <Input inputMode="decimal" className="h-8" value={testo} disabled={inCorso} onChange={(e) => setTesto(e.target.value)} />
        </label>
      )}
      <p className={valida || !quantita ? "text-muted-foreground" : "text-destructive"}>
        {t("Puoi rendere al massimo {massimo} {um}.", { massimo: massimoScritto, um: unita })}
      </p>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={!valida || inCorso}
          onClick={() => onConferma(quantita, stockMatricolaId ? [...scelte] : undefined)}>
          {inCorso && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("Conferma reso")}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={inCorso} onClick={onAnnulla}>{t("Annulla")}</Button>
      </div>
    </div>
  );
}
