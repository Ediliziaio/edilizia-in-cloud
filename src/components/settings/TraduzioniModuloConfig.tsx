/**
 * Impostazioni → Rapportini e presenze: i campi che l'azienda aggiunge, nelle lingue del cantiere.
 *
 * Tutta l'app degli operai è tradotta (una decina di dizionari); i campi aggiunti dall'azienda non sono in
 * nessun dizionario, quindi l'operaio che lavora in arabo o in rumeno leggeva «Misure da ricontrollare» in
 * italiano. Qui si scrivono le traduzioni, una per lingua, e «Traduci con l'AI» le propone: restano tutte
 * correggibili a mano, e la proposta non tocca quello che è già scritto.
 *
 * La chiave di ogni traduzione è il testo italiano, come nei dizionari: cambiando l'italiano la sua traduzione
 * decade, e nessun documento già scritto cambia (l'etichetta sta dentro il valore salvato).
 */
import { useMemo, useState } from "react";
import { Languages, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useLingueAzienda } from "@/lib/campo/lingua/useLingueAzienda";
import {
  MAX_BYTE_SCHEMA, MAX_TRADUZIONE, applicaTraduzioni, pesoSchema, testiDaTradurre, traduzioniPerTesto,
  type ModuloSchema, type TraduzioniPerTesto,
} from "../../../supabase/functions/_shared/moduliCantiere";

interface Props {
  companyId: string | undefined;
  schema: ModuloSchema;
  bloccato: boolean;
  onChange: (schema: ModuloSchema) => void;
}

export function TraduzioniModuloConfig({ companyId, schema, bloccato, onChange }: Props) {
  const t = useT();
  const { data: lingue = [], isLoading } = useLingueAzienda(companyId);
  const [inCorso, setInCorso] = useState(false);
  const testi = useMemo(() => testiDaTradurre(schema), [schema]);
  const traduzioni = useMemo(() => traduzioniPerTesto([schema]), [schema]);
  const [aperto, setAperto] = useState<string | null>(null);

  const scrivi = (italiano: string, lingua: string, testo: string) =>
    onChange(applicaTraduzioni(schema, { [italiano]: { [lingua]: testo.slice(0, MAX_TRADUZIONE) } }, true));

  const traduci = async () => {
    if (!companyId || !testi.length || !lingue.length) return;
    setInCorso(true);
    try {
      const { data, error } = await supabase.functions.invoke("modulo-traduci-etichette", {
        body: { company_id: companyId, testi, lingue: lingue.map(l => l.codice) },
      });
      if (error) {
        let messaggio = error.message;
        try { messaggio = (await error.context?.json())?.error ?? messaggio; } catch { /* resta il messaggio dell'invocazione */ }
        throw new Error(messaggio);
      }
      if (data?.error) throw new Error(data.error);
      const proposte = (data?.traduzioni ?? {}) as TraduzioniPerTesto;
      const quante = Object.values(proposte).reduce((n, v) => n + Object.keys(v).length, 0);
      if (!quante) { toast.error(t("Nessuna traduzione proposta: riprova.")); return; }
      const dopo = applicaTraduzioni(schema, proposte);
      onChange(dopo);
      toast.success(t("{n} traduzioni proposte: controllale e salva.", { n: quante }));
      if (pesoSchema(dopo) > MAX_BYTE_SCHEMA) toast.warning(t("Il modello con le traduzioni è al limite: togli qualche lingua o qualche opzione."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Non sono riuscito a tradurre. Riprova tra poco."));
    } finally {
      setInCorso(false);
    }
  };

  if (isLoading || !companyId) return null;
  const spazio = Math.round((pesoSchema(schema) / MAX_BYTE_SCHEMA) * 100);
  const mancanti = testi.reduce((n, testo) => n + lingue.filter(l => !traduzioni[testo]?.[l.codice]).length, 0);

  return (
    <section role="region" aria-label={t("Lingue del cantiere")} className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Languages className="h-4 w-4 text-primary" aria-hidden="true" />
        <span className="text-sm font-semibold">{t("Lingue del cantiere")}</span>
        <span className="text-xs text-muted-foreground">{lingue.map(l => l.nomeItaliano).join(", ")}</span>
        {!bloccato && testi.length > 0 && (
          <Button type="button" size="sm" variant="outline" className="ml-auto h-8" disabled={inCorso} onClick={() => void traduci()}>
            {inCorso ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Languages className="mr-1.5 h-4 w-4" />}
            {t("Traduci con l’AI")}
          </Button>
        )}
      </div>
      {spazio >= 70 && (
        <p className={`text-xs ${spazio >= 100 ? "text-rose-600" : "text-orange-700 dark:text-orange-400"}`}>
          {spazio >= 100
            ? t("Il modello non si salva: le traduzioni non ci stanno. Togli qualche lingua, qualche opzione o qualche campo.")
            : t("Spazio usato dal modello: {n}%. Con tante opzioni tradotte si arriva al limite.", { n: spazio })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {testi.length === 0
          ? t("Scrivi prima i nomi dei campi: poi si traducono.")
          : mancanti === 0
            ? t("Tutti i testi sono tradotti in tutte le lingue.")
            : t("{n} traduzioni mancanti: dove manca, l’operaio legge l’italiano.", { n: mancanti })}
      </p>
      {testi.map(testo => {
        const fatte = lingue.filter(l => traduzioni[testo]?.[l.codice]).length;
        return (
          <div key={testo} className="rounded-lg border bg-muted/20">
            <button type="button" aria-expanded={aperto === testo} className="flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
              onClick={() => setAperto(aperto === testo ? null : testo)}>
              <span className="min-w-0 truncate font-medium">{testo}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{t("{fatte} di {tutte}", { fatte, tutte: lingue.length })}</span>
            </button>
            {aperto === testo && (
              <div className="grid gap-2 border-t p-3 sm:grid-cols-2">
                {lingue.map(l => (
                  <label key={l.codice} className="grid gap-1 text-xs text-muted-foreground">{l.nomeItaliano}
                    <Input aria-label={t("{testo} in {lingua}", { testo, lingua: l.nomeItaliano })} value={traduzioni[testo]?.[l.codice] ?? ""}
                      dir={l.rtl ? "rtl" : "ltr"} maxLength={MAX_TRADUZIONE} disabled={bloccato} className="h-9"
                      onChange={e => scrivi(testo, l.codice, e.target.value)} />
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
