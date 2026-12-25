import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { formatPrezzoUnitario as formatCurrency } from "@/lib/tariffe/economiaTariffa";
import { calcolaCostoLavorazione, MODALITA_COSTO_LABEL, numeroCosto, type CostoLavorazione, type ModalitaCostoLavorazione } from "@/lib/tariffe/costoLavorazione";
import type { CostoUfficiale } from "@/lib/prezzario/manodoperaPerProvincia";
import { CostoUfficialeManodopera } from "./CostoUfficialeManodopera";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface DipendenteCostoLavorazione { id: string; first_name: string; last_name: string; costo_orario: number | null; costo_calcolato?: boolean; costo_nota?: string }
interface Props {
  value: CostoLavorazione;
  onChange: (value: CostoLavorazione) => void;
  costoManuale: string;
  onCostoManuale: (value: string) => void;
  unita: string;
  dipendenti?: DipendenteCostoLavorazione[];
  erroreDipendenti?: boolean;
  costoModificato?: boolean;
  /** Costo orario ufficiale nella provincia dell'azienda: solo un confronto, non cambia i calcoli. */
  costoUfficiale?: CostoUfficiale | null;
  /** L'azienda non ha la provincia: al posto del confronto si dice dove inserirla. */
  mancaProvincia?: boolean;
}

export function CostoLavorazioneEditor({ value, onChange, costoManuale, onCostoManuale, unita, dipendenti = [], erroreDipendenti, costoModificato, costoUfficiale, mancaProvincia }: Props) {
  const t = useT();
  const calcolo = calcolaCostoLavorazione(value, numeroCosto(costoManuale));
  const [confronto, setConfronto] = useState(false);
  const scenari = { manuale: numeroCosto(costoManuale), interna: calcolo.interno, subappalto: calcolo.subappalto };
  const aggiornaRisorsa = (index: number, patch: Partial<CostoLavorazione["risorse"][number]>) => onChange({
    ...value, risorse: value.risorse.map((r, i) => i === index ? { ...r, ...patch } : r),
  });
  return (
    <section className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4" aria-label={t("Calcolo del costo della lavorazione")}>
      <div>
        <h3 className="font-semibold">{t("Come esegui il lavoro?")}</h3>
        <p className="text-xs text-muted-foreground">{t("Calcola il costo aziendale per")} <strong>1 {unita}</strong>{t(". Il prezzo al cliente si imposta separatamente.")}</p>
      </div>
      {costoModificato && <p role="status" className="rounded-md bg-orange-50 p-2 text-xs text-orange-900">{t("Il costo è stato modificato da un'altra funzione: manteniamo il valore attuale come costo diretto. Puoi riapplicare uno dei calcoli salvati.")}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label={t("Metodo di costo")}>
        {(["manuale", "interna", "subappalto"] as ModalitaCostoLavorazione[]).map(m => (
          <Button key={m} type="button" variant={value.modalita === m ? "scelta" : "outline"} className="h-auto flex-col items-start gap-1 px-3 py-2.5" aria-pressed={value.modalita === m} onClick={() => onChange({ ...value, modalita: m })}>
            <span>{t(MODALITA_COSTO_LABEL[m])}</span><span aria-hidden="true" className="text-xs font-normal opacity-80">{scenari[m] == null ? t("Da impostare") : `${formatCurrency(scenari[m]!)} / ${unita}`}</span>
          </Button>
        ))}
      </div>
      {value.modalita === "manuale" && <label className="block space-y-1 text-sm">
        <span>{t("Costo diretto (€ per {unita})", { unita: String(unita ?? "") })}</span>
        <CampoNumeroIT aria-label={t("Costo diretto")} testo={costoManuale} onTesto={onCostoManuale} />
        <span className="block text-xs text-muted-foreground">{t("Conserva il costo già presente oppure inserisci un importo diretto. Non lo consideriamo automaticamente costo di un dipendente.")}</span>
      </label>}
      {mancaProvincia && (value.modalita === "interna" || (value.modalita === "manuale" && unita === "h")) && (
        <p role="note" className="text-xs text-muted-foreground">
          {t("Per confrontarti col costo ufficiale della manodopera manca la provincia dell'azienda.")}{" "}
          {/* In un'altra scheda: la voce che si sta scrivendo resta aperta. */}
          <a href="/azienda/impostazioni/profilo" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">{t("Inseriscila nel profilo")}</a>
        </p>
      )}
      {value.modalita === "manuale" && unita === "h" && costoUfficiale && (
        <CostoUfficialeManodopera ufficiale={costoUfficiale} costo={numeroCosto(costoManuale)} onUsa={(costo) => onCostoManuale(testoDelNumero(costo))} />
      )}
      <div className="grid gap-3">
        {(value.modalita === "interna" || confronto) && <div className={`space-y-3 rounded-lg border bg-background p-3 ${value.modalita === "interna" ? "border-primary" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">{t("Squadra interna")}</h4>
            <span className="text-sm font-semibold">{calcolo.interno == null ? t("Da calcolare") : `${formatCurrency(calcolo.interno)} / ${unita}`}</span>
          </div>
          <p className="text-xs text-muted-foreground">{t("Ore per persona × operatori × costo orario aziendale, per 1 {unita}. Usa il costo aziendale, non la paga netta. Per una voce a corpo inserisci le ore dell'intero lavoro; per m² le ore necessarie a un solo m².", { unita: String(unita ?? "") })}</p>
          {erroreDipendenti && <p role="status" className="text-xs text-orange-700">{t("Anagrafica dipendenti non disponibile. Puoi compilare manualmente operatore e costo orario.")}</p>}
          {value.risorse.map((r, index) => (
            <div key={r.id} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">{t("Operatore / qualifica {index}", { index: index + 1 })}</span>
                <Button type="button" variant="ghost" size="icon" aria-label={t("Rimuovi operatore {index}", { index: index + 1 })} onClick={() => onChange({ ...value, risorse: value.risorse.filter((_, i) => i !== index) })}><Trash2 className="h-4 w-4" /></Button>
              </div>
              {dipendenti.length > 0 && <label className="block text-xs">
                {t("Copia il costo dall'anagrafica (facoltativo)")}
                <UniformSelect aria-label={t("Dipendente per operatore {index}", { index: index + 1 })} value="" className="mt-1 h-10 w-full min-w-0 rounded-md border bg-background px-2 text-sm" onChange={e => {
                  const d = dipendenti.find(d => d.id === e.target.value);
                  if (d) aggiornaRisorsa(index, { nome: `${d.first_name} ${d.last_name}`.trim(), dipendente_id: d.id, operatori: 1, costo_orario: d.costo_orario });
                }}>
                  <option value="">{t("Scegli dipendente…")}</option>
                  {dipendenti.map(d => <option key={d.id} value={d.id}>{d.first_name} {d.last_name} · {d.costo_orario == null ? t("costo da impostare") : `${formatCurrency(d.costo_orario)}/h${d.costo_calcolato ? ` · ${t("calcolato")}` : ""}`}</option>)}
                </UniformSelect>
              </label>}
              {r.dipendente_id && dipendenti.find(d => d.id === r.dipendente_id)?.costo_nota && <p className="text-xs text-muted-foreground">{t("Costo copiato: {costo_nota}. La tariffa mantiene questo valore finché la modifichi.", { costo_nota: String(dipendenti.find(d => d.id === r.dipendente_id)?.costo_nota ?? "") })}</p>}
              <label className="block space-y-1 text-xs">{t("Operatore o qualifica")}
                <Input aria-label={t("Nome operatore {index}", { index: index + 1 })} value={r.nome} placeholder={t("Es. operaio specializzato")} onChange={e => aggiornaRisorsa(index, { nome: e.target.value, dipendente_id: undefined })} />
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="space-y-1 text-xs">{t("N. operatori")}
                  <Input aria-label={t("Numero operatori {index}", { index: index + 1 })} type="number" min="1" step="1" value={r.operatori ?? ""} onChange={e => aggiornaRisorsa(index, { operatori: numeroCosto(e.target.value) })} />
                </label>
                <label className="space-y-1 text-xs">{t("Ore per persona / {unita}", { unita: String(unita ?? "") })}
                  <CampoDecimale aria-label={t("Ore per operatore {index}", { index: index + 1 })} leggi={numeroScritto} value={r.ore} onCommit={(n, nonSiLegge) => aggiornaRisorsa(index, { ore: nonSiLegge ? Number.NaN : n })} />
                </label>
                <label className="space-y-1 text-xs">{t("Costo aziendale €/h")}
                  <CampoDecimale aria-label={t("Costo orario operatore {index}", { index: index + 1 })} leggi={numeroScritto} value={r.costo_orario} onCommit={(n, nonSiLegge) => aggiornaRisorsa(index, { costo_orario: nonSiLegge ? Number.NaN : n, dipendente_id: undefined })} />
                </label>
              </div>
              {costoUfficiale && <CostoUfficialeManodopera ufficiale={costoUfficiale} costo={r.costo_orario} nome={r.nome}
                onUsa={(costo, qualifica) => aggiornaRisorsa(index, { costo_orario: costo, dipendente_id: undefined, nome: r.nome.trim() || qualifica })} />}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...value, risorse: [...value.risorse, { id: crypto.randomUUID(), nome: "", operatori: 1, ore: null, costo_orario: null }] })}><Plus className="mr-1 h-4 w-4" />{t("Aggiungi operatore / qualifica")}</Button>
          <label className="block space-y-1 text-xs">{t("Altri costi interni (€ per {unita}, facoltativi)", { unita: String(unita ?? "") })}
            <CampoDecimale aria-label={t("Altri costi interni")} leggi={numeroScritto} value={value.altri_costi_interni} onCommit={(n, nonSiLegge) => onChange({ ...value, altri_costi_interni: nonSiLegge ? Number.NaN : n })} />
          </label>
          <p className="text-xs text-muted-foreground">{t("Il costo orario copiato è una fotografia del valore corrente: non cambia automaticamente quando aggiorni il dipendente. Non conteggiare qui materiali o servizi già inseriti in altre voci.")}</p>
        </div>}
        {(value.modalita === "subappalto" || confronto) && <div className={`space-y-2 rounded-lg border bg-background p-3 ${value.modalita === "subappalto" ? "border-primary" : ""}`}>
          <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold"><h4>{t("Subappalto")}</h4><span>{calcolo.subappalto == null ? t("Da impostare") : `${formatCurrency(calcolo.subappalto)} / ${unita}`}</span></div>
          <label className="block space-y-1 text-xs">{t("Importo concordato col subappaltatore (€ per {unita})", { unita: String(unita ?? "") })}
            <CampoDecimale aria-label={t("Costo subappalto")} leggi={numeroScritto} value={value.subappalto} onCommit={(n, nonSiLegge) => onChange({ ...value, subappalto: nonSiLegge ? Number.NaN : n })} />
          </label>
          <p className="text-xs text-muted-foreground">{t("Non si somma al costo della squadra interna: viene usata solo la modalità selezionata. Associa una squadra nel campo “Listino di” se questa voce è riservata a quel subappaltatore.")}</p>
        </div>}
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={() => setConfronto(!confronto)} aria-expanded={confronto}>{confronto ? t("Nascondi il confronto") : t("Confronta le altre modalità")}</Button>
      <div className="rounded-lg bg-primary/5 p-3 text-sm" role="status">
        <span>{t("Costo usato per il margine:")} <strong>{calcolo.applicato == null ? t("Completa i dati") : `${formatCurrency(calcolo.applicato)} / ${unita}`}</strong> · {t(MODALITA_COSTO_LABEL[value.modalita])}</span>
        {value.modalita === "interna" && calcolo.oreUomo != null && <p className="mt-1 text-xs text-muted-foreground">{t("Impegno interno: {oreUomo} ore-uomo per {unita}.", { oreUomo: calcolo.oreUomo.toLocaleString(intlCampo()), unita: String(unita ?? "") })}</p>}
      </div>
    </section>
  );
}
