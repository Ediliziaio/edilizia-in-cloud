/**
 * Il giro guidato sulla differenza (07/12/2026).
 *
 * Il confronto sa dire riga per riga cos'è. Non diceva, in una frase, dove sta
 * la differenza della distinta: chi apriva il banco di lavoro leggeva «−242,35
 * €» in testa e tre gruppi di righe, e doveva ricostruirsi da sé quanta parte
 * di quei 242 € era già spiegata.
 *
 * Qui lo dice, e sul pezzo che non sta in nessuna riga chiede una cosa sola,
 * con tre risposte scritte in italiano: un insoluto tornato indietro, uno
 * sconto o arrotondamento, una fattura che non abbiamo. Chi non sa lascia
 * aperto, e non si scrive niente.
 *
 * Ogni risposta diventa una riga di `distinta_correzioni`, con il perché
 * scritto — «Una differenza si accetta solo con il perché scritto», e la nota
 * nasce già compilata ma si cambia — e si disfa dal registro, sotto
 * «Correzioni fatte»: `distinta_correzione_disfa` accetta una correzione senza
 * rata (provato il 07/12/2026 in una transazione annullata).
 *
 * Nessuna aritmetica nuova: i numeri vengono da `giroDifferenza`, che li
 * ricava dalle stesse colonne che la pagina mostra accanto.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { chiHaFatto, type DettaglioDistinta, type GiroDifferenza, type Strada } from "@/lib/finance/registroDistinte";

type Correzione = DettaglioDistinta["correzioni"][number];

/** Le tre risposte, in italiano leggibile. Scritte a mano dentro t(): il
 *  controllo delle traduzioni vede le frasi solo dove stanno in chiaro. */
function nomeStrada(t: ReturnType<typeof useT>, s: Strada): { titolo: string; spiega: string; nota: string } {
  if (s.famiglia === "insoluto") {
    return s.importo != null
      ? {
          titolo: t("Un insoluto tornato indietro"),
          spiega: t("La banca ha riaddebitato {importo} di questa distinta.", { importo: formatCurrency(s.importo) }),
          nota: t("Differenza spiegata dall'insoluto di {importo} riaddebitato dalla banca.", { importo: formatCurrency(s.importo) }),
        }
      : {
          titolo: t("Un insoluto tornato indietro"),
          spiega: t("La banca ha riaddebitato uno degli effetti, in un altro giorno."),
          nota: t("Differenza spiegata da un insoluto riaddebitato dalla banca."),
        };
  }
  if (s.famiglia === "fattura_mancante") {
    return {
      titolo: t("Una fattura che non abbiamo"),
      spiega: t("La banca ha ritirato l'effetto di una fattura non registrata."),
      nota: t("Differenza dovuta a una fattura non ancora registrata."),
    };
  }
  return {
    titolo: t("Uno sconto o un arrotondamento"),
    spiega: t("Il fornitore ha abbuonato la differenza, o è un arrotondamento."),
    nota: t("Differenza accettata come sconto o arrotondamento."),
  };
}

export function DistintaGiroResiduo({
  movimentoId, giro, decisioni, onFatto,
}: {
  movimentoId: string;
  giro: GiroDifferenza;
  /** Le correzioni già scritte sul residuo di questa distinta, non disfatte. */
  decisioni: Correzione[];
  onFatto: () => void;
}) {
  const t = useT();
  const [scelta, setScelta] = useState<Strada | null>(null);
  const testiScelta = scelta ? nomeStrada(t, scelta) : null;
  const [nota, setNota] = useState("");

  const scrivi = useMutation({
    mutationFn: async (s: Strada) => {
      // `distinta_correggi` è del 01/12/2026 e nei tipi generati non c'è.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc("distinta_correggi", {
        p_movimento: movimentoId,
        p_famiglia: s.famiglia,
        p_azione: "accetta_senza_modifica",
        // L'importo è il residuo, nel verso in cui sta in pagina; la nota è il
        // perché, e senza di essa `distinta_correggi` rifiuta.
        p_dati: { nota: nota.trim() || nomeStrada(t, s).nota, importo: Math.abs(giro.residuo) },
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("Scritto. Si disfa dal registro, sotto «Correzioni fatte»."));
      setScelta(null);
      setNota("");
      onFatto();
    },
    onError: (e: Error) => toast.error(e.message || t("Non sono riuscito a scrivere la decisione")),
  });

  const spiegato = giro.spiegate.quante > 0 || giro.daDecidere.quante > 0;

  return (
    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5 text-sm">
      {/* Primo: cosa è già spiegato. Senza questa frase il residuo sembra tutta
          la differenza, e chi legge cerca un errore da 1.082 € che non c'è. */}
      {spiegato && (
        <p className="text-muted-foreground">
          {giro.spiegate.quante > 0 && (
            t("{n} righe hanno già un nome e spiegano {importo}.",
              { n: giro.spiegate.quante, importo: formatCurrency(giro.spiegate.importo) })
          )}
          {giro.spiegate.quante > 0 && giro.daDecidere.quante > 0 ? " " : ""}
          {giro.daDecidere.quante > 0 && (
            t("{n} aspettano una decisione e valgono {importo}.",
              { n: giro.daDecidere.quante, importo: formatCurrency(giro.daDecidere.importo) })
          )}
        </p>
      )}

      {/* Poi il pezzo che non sta in nessuna riga: quello su cui si decide.
          Senza il foglio della banca nessuna riga è stata confrontata, e dire
          «non stanno in nessuna riga» sarebbe una mezza verità: lì la
          differenza verso la banca è tutta da spiegare, e quasi sempre è un
          insoluto. */}
      {/* Senza il foglio della banca la differenza è già scritta sopra, e
          ripeterla qui metterebbe lo stesso numero due volte nella stessa
          finestra: lì la domanda porta il numero, e la riga sparisce. */}
      {!giro.senzaDocumento && (
        <p className="font-medium">
          {t("Restano {importo} che non stanno in nessuna riga.", { importo: formatCurrency(giro.residuo) })}
          {giro.briciola && (
            <span className="ml-1 font-normal text-muted-foreground">
              {t("È meno di un euro: un arrotondamento, non un errore da cercare.")}
            </span>
          )}
        </p>
      )}

      {/* Chi ha già risposto non se lo sente richiedere. */}
      {decisioni.length > 0 ? (
        <div className="space-y-1">
          {decisioni.map((k) => (
            <p key={k.id} className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                {k.nota || t("Differenza accettata.")}
                {" · "}
                {formatDateIt(k.fatta_il)}
                {chiHaFatto(k) ? ` · ${chiHaFatto(k)}` : ""}
              </span>
            </p>
          ))}
          <p className="text-xs text-muted-foreground">
            {t("Si disfa dal registro, sotto «Correzioni fatte».")}
          </p>
        </div>
      ) : scelta && testiScelta ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{testiScelta.spiega}</p>
          <Textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder={testiScelta.nota}
            rows={2}
            className="text-xs"
            aria-label={t("Perché si accetta questa differenza")}
          />
          <p className="text-[11px] text-muted-foreground">
            {t("Resta scritto chi l'ha accettata e quando. Se lasci il campo vuoto vale la frase che vedi in grigio.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="h-7 text-xs" disabled={scrivi.isPending}
              onClick={() => scrivi.mutate(scelta)}>
              {scrivi.isPending && <Loader2 aria-hidden="true" className="mr-1 h-3 w-3 animate-spin" />}
              {t("Scrivilo")}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={scrivi.isPending}
              onClick={() => { setScelta(null); setNota(""); }}>
              {t("Indietro")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className={cn("text-xs", giro.senzaDocumento ? "font-medium" : "text-muted-foreground")}>
            {giro.senzaDocumento
              ? t("Cosa sono questi {importo}?", { importo: formatCurrency(giro.residuo) })
              : t("Cosa sono?")}
          </p>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap">
            {giro.strade.map((s) => {
              const x = nomeStrada(t, s);
              return (
                <button
                  key={s.famiglia}
                  type="button"
                  onClick={() => { setScelta(s); setNota(""); }}
                  className={cn(
                    "rounded-md border bg-background px-2.5 py-1.5 text-left text-xs transition-colors",
                    "hover:border-primary/50 hover:bg-muted/60",
                  )}
                >
                  <span className="block font-medium">{x.titolo}</span>
                  <span className="block text-[11px] text-muted-foreground">{x.spiega}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("Se non lo sai, lasciali aperti: non si scrive niente e la differenza resta in vista.")}
          </p>
        </div>
      )}
    </div>
  );
}
