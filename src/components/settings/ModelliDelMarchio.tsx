/**
 * «Preventivi che usano questi colori»: quali modelli seguono il marchio e quali hanno un colore loro (22/12/2026).
 * Il colore scelto in un modello vince sul marchio: qui si vede, e con un clic il modello torna a seguirlo.
 * Niente cambia da solo: solo quando l'azienda preme, e si può annullare dal messaggio di conferma.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  coloriPerSeguire, leggiRigheModelli, modelliDelMarchio, scriviColoriModello, type ModelloDelMarchio,
} from "@/lib/marchio/modelliDelMarchio";

export function ModelliDelMarchio({ azienda, primario, secondario, salvati, puoModificare }: {
  azienda: string | undefined;
  /** I colori come sono nella pagina, anche non ancora salvati: l'elenco dice cosa succederà. */
  primario: string;
  secondario: string;
  /** I colori dell'azienda sono stati scelti e salvati: solo allora ha senso applicarli ai modelli. */
  salvati: boolean;
  puoModificare: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const chiave = ["modelli-del-marchio", azienda];
  const [daConfermare, setDaConfermare] = useState<ModelloDelMarchio[] | null>(null);
  const [inCorso, setInCorso] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: chiave, enabled: !!azienda, staleTime: 30_000, queryFn: () => leggiRigheModelli(azienda!),
  });

  const modelli = modelliDelMarchio(data ?? [], { primario, secondario });
  const diversi = modelli.filter((m) => m.coloriSuoi.length > 0);
  const nomeDi = (m: ModelloDelMarchio) => (m.daTradurre ? t(m.nome) : m.nome);

  /** Scrive un modello alla volta e restituisce quelli riusciti: se uno non passa, gli altri restano fatti. */
  const scrivi = async (scelti: ModelloDelMarchio[], valori: (m: ModelloDelMarchio) => Record<string, unknown>) => {
    if (!azienda) return [];
    setInCorso(true);
    try {
      const esiti = await Promise.allSettled(scelti.map((m) => scriviColoriModello(azienda, m, valori(m))));
      const riusciti = scelti.filter((_, i) => esiti[i].status === "fulfilled");
      await Promise.all([
        qc.invalidateQueries({ queryKey: chiave }),
        ...riusciti.map((m) => qc.invalidateQueries({ queryKey: m.famiglia.cache })),
      ]);
      return riusciti;
    } finally {
      setInCorso(false);
    }
  };

  const annulla = async (fatti: ModelloDelMarchio[]) => {
    const tornati = await scrivi(fatti, (m) => m.prima);
    if (tornati.length === fatti.length) toast.success(t("Colori di prima rimessi"));
    else toast.error(t("Alcuni modelli non sono tornati ai colori di prima. Riprova."));
  };

  const applica = async (scelti: ModelloDelMarchio[]) => {
    setDaConfermare(null);
    const fatti = await scrivi(scelti, (m) => coloriPerSeguire(m.famiglia));
    const azione = fatti.length > 0
      ? { action: { label: t("Annulla"), onClick: (): void => { void annulla(fatti); } }, duration: 10_000 } : undefined;
    if (fatti.length === scelti.length) {
      toast.success(fatti.length === 1
        ? t("«{nome}» ora usa i colori del marchio", { nome: nomeDi(fatti[0]) })
        : t("{n} modelli ora usano i colori del marchio", { n: fatti.length }), azione);
    } else {
      toast.error(t("Modelli aggiornati: {n} su {totale}. Riprova con gli altri.", { n: fatti.length, totale: scelti.length }), azione);
    }
  };

  const bloccato = !puoModificare || !salvati || inCorso;
  return (
    <Card>
      <CardHeader className="gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold leading-none tracking-tight">{t("Preventivi che usano questi colori")}</h2>
          <CardDescription>{t("Un modello con un colore suo non segue il marchio.")}</CardDescription>
        </div>
        {diversi.length > 1 && (
          <Button size="sm" variant="outline" className="shrink-0" disabled={bloccato} onClick={() => setDaConfermare(diversi)}>
            {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {t("Usa i colori del marchio in tutti")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {isLoading ? (
          <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Caricamento…")}</p>
        ) : isError ? (
          <div className="flex flex-wrap items-center gap-3" role="alert">
            <p>{t("Non riesco a leggere i modelli di preventivo.")}</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
          </div>
        ) : diversi.length === 0 ? (
          <p className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{t("Tutti i modelli di preventivo seguono il marchio.")}</p>
        ) : (
          <>
            <p className="font-medium">{t("Con un colore loro: {n} su {totale}", { n: diversi.length, totale: modelli.length })}</p>
            {!salvati && puoModificare && (
              <p className="text-xs text-muted-foreground">{t("Scegli i tuoi colori e salva: poi li puoi applicare ai modelli.")}</p>
            )}
            <ul className="divide-y rounded-md border">
              {diversi.map((m) => (
                <li key={`${m.famiglia.tabella}-${m.id}`} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex shrink-0 gap-1" aria-hidden="true">
                      {m.coloriSuoi.map((c) => <span key={c} title={c} className="h-4 w-4 rounded-full border" style={{ backgroundColor: c }} />)}
                    </span>
                    <span className="truncate">{nomeDi(m)}</span>
                  </span>
                  <Button size="sm" variant="ghost" className="h-8 shrink-0 px-2 text-xs" disabled={bloccato}
                    aria-label={t("Usa i colori del marchio in «{nome}»", { nome: nomeDi(m) })} onClick={() => setDaConfermare([m])}>
                    {t("Usa il marchio")}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>

      <AlertDialog open={!!daConfermare} onOpenChange={(aperto) => { if (!aperto) setDaConfermare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Usare i colori del marchio?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Cambiano i colori di: {nomi}. Vale anche per i PDF dei preventivi già fatti, quando li riapri. Testi e foto restano come sono.", { nomi: (daConfermare ?? []).map(nomeDi).join(", ") })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daConfermare) void applica(daConfermare); }}>{t("Usa i colori del marchio")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
