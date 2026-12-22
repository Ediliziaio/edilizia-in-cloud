/** Ferie, permesso o presenza di oggi per più persone insieme. Una registrazione alla volta: se una non va, le altre restano fatte. */
import { useRef, useState } from "react";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { PersonaOggi } from "@/lib/personale/attesiOggi";
import type { ContestoAssenza } from "@/lib/personale/assenzePresenze";
import { controllaPersona, inFila, type TipoInsieme } from "@/lib/personale/registraInsieme";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TIPI: { tipo: TipoInsieme; titolo: string }[] = [{ tipo: "ferie", titolo: "Ferie" }, { tipo: "permesso", titolo: "Permesso" }, { tipo: "presente", titolo: "Presenti" }];
const rpc = supabase.rpc.bind(supabase) as unknown as (nome: string, args: object) => PromiseLike<{ data: unknown; error: unknown }>;
const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });

export function RegistraPiuPersoneDialog({ persone, giorno, onClose }: { persone: PersonaOggi[]; giorno: string; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const company = useEffectiveCompanyId();
  const [tipo, setTipo] = useState<TipoInsieme>("ferie");
  const [scelti, setScelti] = useState<ReadonlySet<string>>(new Set());
  const [motivo, setMotivo] = useState("Registrato dall'ufficio");
  const [fatti, setFatti] = useState<ReadonlySet<string>>(new Set());
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [avanti, setAvanti] = useState(0);
  // Lo stesso codice a ogni nuovo tentativo: se la risposta si perde, il saldo non scala due volte.
  const operazioni = useRef(new Map<string, string>());
  const [fila] = useState(() => inFila(4));

  const restano = persone.filter((p) => !fatti.has(p.id));
  const presi = restano.filter((p) => scelti.has(p.id));
  const contesti = useQueries({ queries: presi.map((p) => ({
    queryKey: ["hr-assenza-presenze", company, p.id, giorno], enabled: !!company, retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
    queryFn: () => fila(async () => {
      const { data, error } = await rpc("hr_contesto_assenza_presenze", { p_company: company, p_profilo: p.id, p_data: giorno });
      if (error) throw error;
      return data as ContestoAssenza;
    }),
  })) });
  const stato = new Map(presi.map((p, i) => [p.id, { q: contesti[i], esito: contesti[i].data ? controllaPersona(contesti[i].data!, tipo, giorno) : null }]));
  const pronti = presi.filter((p) => stato.get(p.id)?.esito && !stato.get(p.id)!.esito!.blocco);
  const caricamento = contesti.some((q) => q.isLoading);

  const salva = useMutation({
    mutationFn: async () => {
      const riusciti: string[] = [], falliti: Record<string, string> = {};
      setAvanti(0);
      for (const p of pronti) {
        const { previste } = stato.get(p.id)!.esito!;
        const k = `${p.id}|${tipo}|${motivo.trim()}`;
        if (!operazioni.current.has(k)) operazioni.current.set(k, crypto.randomUUID());
        try {
          const { error } = tipo === "presente"
            ? await rpc("hr_rettifica_giornata", { p_company: company, p_profilo: p.id, p_data: giorno, p_versione: null, p_stato: "presente", p_ore: previste, p_straordinario: 0, p_entrata: null, p_uscita: null, p_motivo: motivo.trim() })
            : await rpc("hr_salva_assenza_presenze", { p_company: company, p_profilo: p.id, p_data: giorno, p_operazione: operazioni.current.get(k), p_tipo: tipo, p_ore_assenza: previste, p_ore_lavorate: 0, p_motivo: motivo.trim(),
              p_versione_giornata: null, p_richiesta: null, p_versione_richiesta: null });
          if (error) throw error;
          riusciti.push(p.id);
        } catch (e) { falliti[p.id] = messaggioErrore(e, t("Registrazione non riuscita. Riprova.")); }
        setAvanti((n) => n + 1);
      }
      return { riusciti, falliti };
    },
    onSuccess: async ({ riusciti, falliti }) => {
      setFatti((v) => new Set([...v, ...riusciti])); setErrori(falliti);
      await Promise.all(["hr-giornate", "hr-richieste", "hr-registro-personale", "hr-profili", "hr-profili-all", "hr-assenza-presenze", "hr-month-closure", "hr-labor-reconciliation"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      if (riusciti.length) toast.success(riusciti.length === 1 ? t("1 persona registrata") : t("{n} persone registrate", { n: riusciti.length }));
      // Resta aperta solo se c'è ancora qualcuno di quelli scelti da guardare.
      if (!Object.keys(falliti).length && riusciti.length === presi.length) onClose();
    },
  });
  const tutti = presi.length === restano.length && restano.length > 0;

  return <Dialog open onOpenChange={(v) => { if (!v && !salva.isPending) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Registra più persone")}</DialogTitle>
        <DialogDescription>{t("Vale per oggi, tutta la giornata, con le ore scritte nella scheda di ognuno.")}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex gap-2" role="group" aria-label={t("Tipo di registrazione")}>
          {TIPI.map((x) => <Button key={x.tipo} type="button" disabled={salva.isPending} className="max-sm:min-h-11" variant={tipo === x.tipo ? "secondary" : "ghost"} aria-pressed={tipo === x.tipo} onClick={() => { setTipo(x.tipo); setErrori({}); }}>{t(x.titolo)}</Button>)}
        </div>
        <p className="text-xs text-muted-foreground">{tipo === "presente" ? t("Se poi qualcuno timbra, valgono le ore registrate qui e la giornata viene segnalata.") : t("L'assenza viene approvata subito e scala il saldo.")}</p>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm tabular-nums">{t("{n} scelti su {tutti}", { n: presi.length, tutti: restano.length })}</span>
          <Button type="button" size="sm" variant="ghost" disabled={salva.isPending} className="max-sm:min-h-11" onClick={() => setScelti(tutti ? new Set() : new Set(restano.map((p) => p.id)))}>{tutti ? t("Togli tutti") : t("Scegli tutti")}</Button>
        </div>
        <ul className="min-h-24 flex-1 divide-y overflow-y-auto rounded-lg border">
          {restano.map((p) => {
            const s = stato.get(p.id), nome = `${p.nome} ${p.cognome}`.trim(), saldo = s?.esito?.saldo;
            return <li key={p.id}><label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
              <Checkbox aria-label={nome} checked={scelti.has(p.id)} disabled={salva.isPending} onCheckedChange={(v) => setScelti((x) => { const n = new Set(x); if (v === true) n.add(p.id); else n.delete(p.id); return n; })} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{nome}</span>
                {errori[p.id] ? <span role="alert" className="block text-xs text-destructive">{errori[p.id]}</span>
                  : s?.q.isError ? <span role="alert" className="block text-xs text-destructive">{t("Dati non letti: togli e rimetti la spunta.")}</span>
                  : s?.esito?.blocco ? <span className="block text-xs text-amber-800">{t(s.esito.blocco)}</span> : null}
              </span>
              {s?.esito && !s.esito.blocco && <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {tipo === "presente" ? `${numero(s.esito.previste)} h` : saldo?.attuale != null && saldo.dopo != null ? t("saldo {da} → {a}", { da: numero(saldo.attuale), a: `${numero(saldo.dopo)} ${saldo.unita}` }) : t("saldo non scritto")}
              </span>}
            </label></li>;
          })}
        </ul>
        <div className="space-y-1"><Label htmlFor="insieme-motivo">{t("Motivo")}</Label><Input id="insieme-motivo" disabled={salva.isPending} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
        <Button disabled={!pronti.length || caricamento || salva.isPending || motivo.trim().length < 5} onClick={() => salva.mutate()}>
          {salva.isPending ? t("{n} di {tutti}…", { n: avanti, tutti: pronti.length }) : pronti.length === 1 ? t("Registra 1 persona") : pronti.length ? t("Registra {n} persone", { n: pronti.length }) : t("Registra")}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
