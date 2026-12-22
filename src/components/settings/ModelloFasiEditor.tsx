// src/components/settings/ModelloFasiEditor.tsx
import { useState } from "react";
import { AnteprimaModelloFasi } from "./AnteprimaModelloFasi";
import { StatoSalvataggio } from "@/components/impostazioni/StatoSalvataggio";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import {
  rimuovi, sostituisci, sposta, validaBozza,
  type BozzaModello, type FaseModello, type PayloadModello, type SottofaseModello,
} from "@/lib/orders/modelliFasi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { traduciMessaggio } from "@/lib/campo/lingua/traduciMessaggio";

interface ModelloFasiEditorProps {
  aperto: boolean;
  bozzaIniziale: BozzaModello | null;
  salvataggio: boolean;
  onChiudi: () => void;
  onSalva: (payload: PayloadModello) => void;
}

function Comandi({ etichetta, indice, totale, onSu, onGiu, onElimina, eliminaDisabilitato }: {
  etichetta: string; indice: number; totale: number; onSu: () => void; onGiu: () => void; onElimina: () => void; eliminaDisabilitato?: boolean;
}) {
  const t = useT();
  return (
    <>
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={t("Sposta su {etichetta}", { etichetta: String(etichetta ?? "") })} disabled={indice === 0} onClick={onSu}>
        <ArrowUp className="h-4 w-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={t("Sposta giù {etichetta}", { etichetta: String(etichetta ?? "") })} disabled={indice === totale - 1} onClick={onGiu}>
        <ArrowDown className="h-4 w-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-rose-600" aria-label={t("Elimina {etichetta}", { etichetta: String(etichetta ?? "") })} disabled={eliminaDisabilitato} onClick={onElimina}>
        <Trash2 className="h-4 w-4" />
      </Button>
    </>
  );
}

/** Si monta solo da aperto: ogni apertura riparte dalla sua bozza, senza un effetto che la ricopi. */
export default function ModelloFasiEditor({ aperto, bozzaIniziale, ...resto }: ModelloFasiEditorProps) {
  if (!aperto || !bozzaIniziale) return null;
  return <EditorAperto bozzaIniziale={bozzaIniziale} {...resto} />;
}

function EditorAperto({ bozzaIniziale, salvataggio, onChiudi, onSalva }: Omit<ModelloFasiEditorProps, "aperto" | "bozzaIniziale"> & { bozzaIniziale: BozzaModello }) {
  const t = useT();
  const [bozza, setBozza] = useState<BozzaModello>(bozzaIniziale);
  const modificato = JSON.stringify(bozza) !== JSON.stringify(bozzaIniziale);
  const conferma = useSettingsDraftGuard(salvataggio || modificato);
  const chiudi = () => { if (!salvataggio && conferma()) onChiudi(); };
  const fasi = bozza.fasi;
  const cambiaFasi = (nuove: FaseModello[]) => setBozza({ ...bozza, fasi: nuove });
  const cambiaFase = (i: number, patch: Partial<FaseModello>) => cambiaFasi(sostituisci(fasi, i, patch));
  const cambiaSotto = (i: number, nuove: SottofaseModello[]) => cambiaFase(i, { sottofasi: nuove });

  const salva = () => {
    if (salvataggio) return;
    const esito = validaBozza(bozza);
    // Con strictNullChecks spento `!esito.ok` non restringe il tipo: si confronta con false.
    if (esito.ok === false) { toast.error(traduciMessaggio(esito.errore, t)); return; }
    onSalva(esito.payload);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) chiudi(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{bozza.id ? t("Modifica il modello") : t("Nuovo modello di fasi")}</DialogTitle>
          <DialogDescription>
            {t("Le sottofasi misurano l'avanzamento: più pesano, più contano. Con i giorni si mettono in fila da sole.")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={salvataggio} className="m-0 min-w-0 space-y-4 border-0 p-0">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="modello-nome">{t("Nome del modello")}</Label>
              <Input id="modello-nome" value={bozza.nome} maxLength={80} onChange={(e) => setBozza({ ...bozza, nome: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="modello-desc">{t("A cosa serve (facoltativo)")}</Label>
              <Input id="modello-desc" value={bozza.descrizione} maxLength={200} onChange={(e) => setBozza({ ...bozza, descrizione: e.target.value })} />
            </div>
          </div>

          <ol className="space-y-3">
            {fasi.map((fase, i) => (
              <li key={i} className="rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                  <Input
                    value={fase.nome} maxLength={160} placeholder={t("Nome della fase")} aria-label={t("Nome fase {i}", { i: i + 1 })}
                    onChange={(e) => cambiaFase(i, { nome: e.target.value })} className="h-9 min-w-0 flex-1 basis-[calc(100%-1.625rem)] sm:basis-0"
                  />
                  <div className="ml-auto flex items-center gap-1.5">
                  <Comandi
                    etichetta={t("fase {i}", { i: i + 1 })} indice={i} totale={fasi.length} eliminaDisabilitato={fasi.length === 1}
                    onSu={() => cambiaFasi(sposta(fasi, i, -1))} onGiu={() => cambiaFasi(sposta(fasi, i, 1))} onElimina={() => cambiaFasi(rimuovi(fasi, i))}
                  />
                  </div>
                </div>
                <ul className="mt-2 space-y-1.5 sm:ml-6">
                  {fase.sottofasi.map((s, j) => (
                    <li key={j} className="flex flex-wrap items-center gap-1.5">
                      <Input
                        value={s.nome} maxLength={160} placeholder={t("Sottofase")} aria-label={t("Nome sottofase {i}.{j}", { i: i + 1, j: j + 1 })}
                        onChange={(e) => cambiaSotto(i, sostituisci(fase.sottofasi, j, { nome: e.target.value }))} className="h-9 min-w-[120px] flex-1 basis-full text-sm sm:basis-auto"
                      />
                      <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                        {t("Peso")}
                        <Input
                          type="number" min={1} max={100} value={s.peso} aria-label={t("Peso sottofase {i}.{j}", { i: i + 1, j: j + 1 })}
                          title={t("Quanto pesa nell'avanzamento della fase")}
                          onChange={(e) => cambiaSotto(i, sostituisci(fase.sottofasi, j, { peso: Number(e.target.value) }))} className="h-8 w-16 shrink-0 text-sm"
                        />
                      </label>
                      <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                        <Input
                          type="number" min={1} max={3650} placeholder="—" value={s.giorni ?? ""} aria-label={t("Giorni sottofase {i}.{j}", { i: i + 1, j: j + 1 })}
                          title={t("I giorni di lavoro che servono: nella commessa la sottofase si mette in fila con questi")}
                          onChange={(e) => cambiaSotto(i, sostituisci(fase.sottofasi, j, { giorni: e.target.value === "" ? null : Number(e.target.value) }))}
                          className="h-8 w-16 text-sm"
                        />{t("gg")}
                      </label>
                      <Comandi
                        etichetta={t("sottofase {i}.{j}", { i: i + 1, j: j + 1 })} indice={j} totale={fase.sottofasi.length}
                        onSu={() => cambiaSotto(i, sposta(fase.sottofasi, j, -1))} onGiu={() => cambiaSotto(i, sposta(fase.sottofasi, j, 1))}
                        onElimina={() => cambiaSotto(i, rimuovi(fase.sottofasi, j))}
                      />
                    </li>
                  ))}
                </ul>
                <Button
                  type="button" variant="ghost" size="sm" className="ml-5 mt-1.5 h-8 text-xs" aria-label={t("Aggiungi sottofase alla fase {i}", { i: i + 1 })}
                  onClick={() => cambiaSotto(i, [...fase.sottofasi, { nome: "", peso: 1 }])}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />{t("Sottofase")}
                </Button>
              </li>
            ))}
          </ol>
          <Button type="button" variant="outline" size="sm" onClick={() => cambiaFasi([...fasi, { nome: "", sottofasi: [] }])}>
            <Plus className="mr-1 h-4 w-4" />{t("Aggiungi fase")}
          </Button>
        </fieldset>

        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-medium">{t("Anteprima della sequenza")}</summary>
          <div className="mt-4"><AnteprimaModelloFasi fasi={fasi} /></div>
        </details>
        <DialogFooter className="sticky -bottom-6 z-10 border-t bg-background py-3">
          <StatoSalvataggio modificato={modificato} inCorso={salvataggio} descrizione={bozza.id ? t("Modifica i campi e salva il modello") : t("Il nuovo modello si crea con Salva modello")} />
          <Button variant="outline" disabled={salvataggio} onClick={chiudi}>{t("Annulla")}</Button>
          <Button onClick={salva} disabled={salvataggio}>{t("Salva modello")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
