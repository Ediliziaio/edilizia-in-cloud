// Impostazioni → Acquisti e materiali → Numerazione ordini ai fornitori.
// Senza numerazione propria gli ordini prendono ODA-AAAA-NNNN, come sempre.
// Il numero vero lo dà il database (generate_oda_number); qui si vede in anteprima.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { RigaInterruttore } from "@/components/impostazioni/SezioneImpostazione";
import { useAnteprimaNumeroOda, useNumerazioneOda, type NumerazioneOda } from "@/hooks/useNumerazioneOda";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { erroreFormatoOda, erroreProssimoOda, formattaNumeroOda, FORMATO_ODA_PREDEFINITO } from "@/lib/acquisti/numerazioneOda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function NumerazioneOrdiniConfig({ puoModificare }: { puoModificare: boolean }) {
  const t = useT();
  const { numerazione, isLoading, isError, refetch, salva } = useNumerazioneOda();
  const anteprima = useAnteprimaNumeroOda(null);
  // Riparte dai valori salvati quando arrivano o cambiano.
  const chiave = numerazione ? `${numerazione.formato}-${numerazione.prossimo}` : "nessuna";
  if (isError) {
    return (
      <div id="numerazione-ordini" role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        {t("Non riesco a leggere la numerazione degli ordini. Non è cambiato niente.")}
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
      </div>
    );
  }
  return (
    <Modulo key={chiave} salvata={numerazione} isLoading={isLoading} salva={salva}
      anteprima={anteprima.data ?? null} puoModificare={puoModificare} />
  );
}

function Modulo({ salvata, isLoading, salva, anteprima, puoModificare }: {
  salvata: NumerazioneOda | null;
  isLoading: boolean;
  salva: ReturnType<typeof useNumerazioneOda>["salva"];
  anteprima: string | null;
  puoModificare: boolean;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [attiva, setAttiva] = useState(!!salvata);
  const [formato, setFormato] = useState(salvata?.formato ?? FORMATO_ODA_PREDEFINITO);
  const [prossimo, setProssimo] = useState(salvata ? String(salvata.prossimo) : "");
  const bloccato = !puoModificare || isLoading || salva.isPending;

  const accendi = async (v: boolean) => {
    if (!v) {
      if (salvata) {
        const ok = await confirm({
          title: t("Tornare a ODA-anno-numero?"),
          description: t("Il formato e il prossimo numero scritti qui si perdono. Gli ordini già fatti non cambiano."),
          confirmLabel: t("Torna a ODA-anno-numero"),
        });
        if (!ok) return;
        salva.mutate(null, { onError: () => setAttiva(true) });
      }
      setAttiva(false);
      return;
    }
    // Parte dal numero che l'ordine prenderebbe oggi: ODA-2026-0055 → 55.
    if (!prossimo) setProssimo(String(Number(anteprima?.match(/(\d+)$/)?.[1] ?? 0) || 1));
    setAttiva(true);
  };

  const erroreF = attiva ? erroreFormatoOda(formato) : null;
  const erroreP = attiva ? erroreProssimoOda(prossimo) : null;
  const modificata = attiva && (!salvata || salvata.formato !== formato.trim() || String(salvata.prossimo) !== prossimo.trim());
  useSettingsDraftGuard(modificata && puoModificare);
  // Finché non è salvata si vede il numero scritto; salvata, quello che darà il database
  // (salta i numeri già usati a mano).
  const prossimoNumero = modificata
    ? (!erroreF && !erroreP ? formattaNumeroOda(formato, Number(prossimo)) : null)
    : anteprima;

  return (
    <div id="numerazione-ordini" className="scroll-mt-28">
      <RigaInterruttore
        id="numerazione-ordini-propria"
        titolo={t("Numera gli ordini a modo tuo")}
        descrizione={t("Spento, il numero è ODA-anno-numero. Un fornitore può averne una sua, dalla sua scheda.")}
        checked={attiva}
        disabled={bloccato}
        onCheckedChange={accendi}
      >
        {attiva && (
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_9rem]">
            <div className="space-y-1">
              <Label htmlFor="numerazione-formato" className="text-xs">{t("Formato")}</Label>
              <Input id="numerazione-formato" value={formato} maxLength={40} disabled={bloccato}
                aria-invalid={!!erroreF} aria-describedby="numerazione-formato-aiuto"
                onChange={(e) => setFormato(e.target.value)} />
              <p id="numerazione-formato-aiuto" className="text-[11px] text-muted-foreground">
                {t("{a} il numero, {b} con gli zeri davanti, {c} 2026, {d} 26. Solo il numero: {a}.", { a: "{n}", b: "{n:4}", c: "{anno}", d: "{aa}" })}
              </p>
              {erroreF && <p role="alert" className="text-xs text-destructive">{erroreF}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="numerazione-prossimo" className="text-xs">{t("Prossimo numero")}</Label>
              <Input id="numerazione-prossimo" inputMode="numeric" className="text-right tabular-nums" value={prossimo}
                disabled={bloccato} aria-invalid={!!erroreP} onChange={(e) => setProssimo(e.target.value)} />
              {erroreP && <p role="alert" className="text-xs text-destructive">{erroreP}</p>}
            </div>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-xs" aria-live="polite">
            {t("Il prossimo ordine sarà:")} <span className="font-mono font-semibold">{prossimoNumero ?? "…"}</span>
          </p>
          {modificata && puoModificare && (
            <Button type="button" size="sm" className="ml-auto" disabled={bloccato || !!erroreF || !!erroreP}
              onClick={() => salva.mutate({ formato: formato.trim(), prossimo: Number(prossimo) })}>
              {salva.isPending ? t("Salvataggio…") : t("Salva numerazione")}
            </Button>
          )}
        </div>
      </RigaInterruttore>
    </div>
  );
}
