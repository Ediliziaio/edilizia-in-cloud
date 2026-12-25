/** Nuova persona, prima domanda: che rapporto ha con l'azienda. Decide quali contratti si possono scegliere; una ditta non è una scheda del personale. */
import { Link } from "react-router-dom";
import { Building2, ChevronRight, Handshake, IdCard } from "lucide-react";
import { UniformSelect } from "@/components/ui/uniform-select";
import { TIPI_CONTRATTO } from "@/lib/personale/schedaPersona";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Campo } from "./CampiScheda";

export type Rapporto = "dipendente" | "collaboratore";
const COLLABORATORI: readonly string[] = ["collaborazione", "partita_iva"];
const VOCE = "flex min-h-16 w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function SceltaRapporto({ onScelta }: { onScelta: (rapporto: Rapporto) => void }) {
  const t = useT();
  const testo = (nome: string, aiuto: string) => <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{nome}</span><span className="block text-xs text-muted-foreground">{aiuto}</span></span>;
  const freccia = <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 max-sm:px-4">
      <h3 className="mb-3 text-sm font-semibold">{t("Chi stai aggiungendo?")}</h3>
      <div className="grid gap-2">
        <button type="button" className={VOCE} onClick={() => onScelta("dipendente")}><IdCard className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />{testo(t("Dipendente"), t("Assunto: indeterminato, a termine, apprendista, stagionale."))}{freccia}</button>
        <button type="button" className={VOCE} onClick={() => onScelta("collaboratore")}><Handshake className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />{testo(t("Collaboratore"), t("Una persona sola, con collaborazione o partita IVA."))}{freccia}</button>
        <Link className={VOCE} to="/azienda/manodopera?tab=subappaltatori"><Building2 className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />{testo(t("Ditta"), t("Un'impresa o una squadra esterna: si aggiunge fra i subappaltatori."))}{freccia}</Link>
      </div>
    </div>
  );
}

/** Subito sotto la scelta, solo i contratti che le corrispondono. */
export function ContrattoNuovaPersona({ rapporto, valore, onCambia }: { rapporto: Rapporto; valore: string; onCambia: (valore: string | null) => void }) {
  const t = useT();
  const tipi = TIPI_CONTRATTO.filter((x) => COLLABORATORI.includes(x.value) === (rapporto === "collaboratore"));
  return (
    <Campo id="hr-nuovo-contratto" etichetta={t("Contratto")}>
      <UniformSelect className="w-full" value={valore} onChange={(e) => onCambia(e.target.value || null)}>
        <option value="">{t("Da definire")}</option>
        {tipi.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
      </UniformSelect>
    </Campo>
  );
}
