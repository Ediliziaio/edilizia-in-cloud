import { bloccoCadLibero, LICENZA_BLOCCHI_CAD } from "../../../shared/planimetrie/blocchiCadLiberi";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { modelliArredo, modelloArredo } from "../../../shared/planimetrie/modelliArredo";

export function SceltaModelloArredo({ tipo, valore, misto, conSagomaImportata, label, disabled, onChange }: { tipo: string; valore?: string; misto?: boolean; conSagomaImportata?: boolean; label: string; disabled?: boolean; onChange: (id?: string) => void }) {
  const t = useT();
  const opzioni = modelliArredo(tipo, conSagomaImportata);
  if (!opzioni.length) return null;
  const scelta = modelloArredo(tipo, valore);
  const cad = misto ? undefined : bloccoCadLibero(tipo, valore);
  return <div className="w-full space-y-1.5">
    <label className="block text-xs font-medium">{label}
      <UniformSelect disabled={disabled} value={misto ? "__misto__" : valore ?? ""} onChange={e => onChange(e.target.value || undefined)} className="mt-1 h-9 w-full">
        {misto && <option value="__misto__" disabled>{t("Modelli diversi")}</option>}
        <option value="">{t("Modello di base")}</option>
        {valore && !scelta && <option value={valore}>{valore}</option>}
        {opzioni.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
      </UniformSelect>
    </label>
    {!misto && scelta?.anteprima && <img src={import.meta.env.BASE_URL + scelta.anteprima} alt={scelta.nome}
      className="h-24 w-full rounded-md bg-muted/30 object-contain" loading="lazy" />}
    {scelta?.schedaCostruttore && <a className="text-xs text-primary underline" href={scelta.schedaCostruttore} target="_blank" rel="noreferrer">{t("Misure del costruttore")}</a>}
    {scelta?.schedaModello && <a className="text-xs text-primary underline" href={scelta.schedaModello} target="_blank" rel="noreferrer">{t("Scheda del modello 3D")}</a>}
    {scelta && <p className="text-xs text-muted-foreground">{scelta.descrizione}</p>}
    {cad && <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-primary underline">
      <a href={`${import.meta.env.BASE_URL}planimetrie/blocchi-cad/${cad.file}.svg`} download>{t("Scarica SVG")}</a>
      <a href={`${import.meta.env.BASE_URL}planimetrie/blocchi-cad/${cad.file}-mm.dxf`} download>{t("Scarica DXF (mm)")}</a>
      <a href={LICENZA_BLOCCHI_CAD} target="_blank" rel="noreferrer">{t("Licenza CC0")}</a>
    </div>}
  </div>;
}
