/**
 * «Controlli dell'incarico» nella scheda del cliente: quali dei cinque controlli della revisione fanno parte
 * del lavoro dello studio per quel cliente. Uno fuori incarico vale «non applicabile» in ogni periodo, col
 * motivo scritto una volta sola. Lo decidono titolare e amministratori; gli altri lo leggono.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatoLettura } from "@/components/accountant/area/comuni";
import { useAzioneStudio, usePerimetroClienti } from "@/hooks/accountant/useAreaStudio";
import { CONTROLLI_REVISIONE, type ChiaveControllo, type RigaPerimetro } from "@/lib/commercialista/revisioneMese";
import { dataBreve } from "@/lib/periodoReport";

function Voce({ azienda, controllo, label, cosa, escluso, puoDecidere }: {
  azienda: string; controllo: ChiaveControllo; label: string; cosa: string; escluso: RigaPerimetro | undefined; puoDecidere: boolean;
}) {
  const salva = useAzioneStudio("studio_perimetro_cliente");
  const [togli, setTogli] = useState(false);
  const [motivo, setMotivo] = useState("");
  const manda = (fuori: boolean) => salva.mutate({ p_azienda: azienda, p_controllo: controllo, p_escluso: fuori, p_motivo: fuori ? motivo : null },
    { onSuccess: () => { setTogli(false); setMotivo(""); } });
  return (
    <li className="space-y-1 py-2">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-blue-600 disabled:cursor-default" checked={!escluso && !togli}
          disabled={!puoDecidere || salva.isPending} onChange={(e) => (e.target.checked ? (escluso ? manda(false) : setTogli(false)) : setTogli(true))} />
        <span className="min-w-0">
          <span className="font-medium">{label}</span>
          <span className="block text-xs text-muted-foreground">
            {escluso ? `Fuori incarico: ${escluso.motivo}${escluso.deciso_il ? ` · deciso${escluso.deciso_da ? ` da ${escluso.deciso_da}` : ""} il ${dataBreve(escluso.deciso_il)}` : ""}` : cosa}
          </span>
        </span>
      </label>
      {togli && !escluso && (
        <div className="flex flex-wrap gap-2 pl-6">
          <Input aria-label={`Perché ${label} non fa parte dell’incarico`} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)}
            placeholder="Perché non fa parte dell’incarico" className="h-9 min-w-0 flex-[1_1_10rem]" />
          <Button size="sm" className="h-9" disabled={salva.isPending || motivo.trim().length < 5} onClick={() => manda(true)}>Togli</Button>
        </div>
      )}
    </li>
  );
}

export function PerimetroIncarico({ azienda, puoDecidere }: { azienda: string; puoDecidere: boolean }) {
  const perimetro = usePerimetroClienti();
  if (perimetro.assente) return <p className="text-sm text-muted-foreground">Il perimetro dell’incarico non è ancora attivo su questo server.</p>;
  const esclusi = (perimetro.data ?? []).filter((x) => x.company_id === azienda);
  return (
    <StatoLettura q={perimetro}>
      <ul aria-label="Controlli dell’incarico" className="divide-y text-sm">
        {CONTROLLI_REVISIONE.map((c) => <Voce key={c.value} azienda={azienda} controllo={c.value} label={c.label} cosa={c.cosa}
          escluso={esclusi.find((x) => x.controllo === c.value)} puoDecidere={puoDecidere} />)}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        {puoDecidere ? "Un controllo tolto vale «non applicabile» in ogni revisione del cliente." : "Lo decidono il titolare e gli amministratori dello studio."}
      </p>
    </StatoLettura>
  );
}
