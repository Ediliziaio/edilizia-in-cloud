/** Più giornate del mese con la stessa correzione. Una alla volta: se una non va, le altre restano fatte. */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { bloccoInsieme, valoriInsieme, type ComeCorreggere } from "@/lib/personale/correggiInsieme";
import type { CellaMensile, PersonaMensile } from "@/lib/personale/hrMensile";

export type GiornataScelta = { chiave: string; persona: PersonaMensile; giorno: string; cella?: CellaMensile };
const rpc = supabase.rpc.bind(supabase) as unknown as (nome: string, args: object) => PromiseLike<{ data: unknown; error: unknown }>;
const MODI = [{ id: "previste", nome: "Presenti, ore previste" }, { id: "ore", nome: "Presenti, scrivo le ore" }, { id: "assente", nome: "Assenti" }] as const;

export function CorreggiInsiemeDialog({ celle, onClose, onFatte }: { celle: GiornataScelta[]; onClose: () => void; onFatte: (chiavi: string[]) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const company = useEffectiveCompanyId();
  const [modo, setModo] = useState<(typeof MODI)[number]["id"]>("previste");
  const [ore, setOre] = useState("8");
  const [motivo, setMotivo] = useState("");
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [avanti, setAvanti] = useState(0);
  const elenco = celle.map((c) => ({ ...c, blocco: bloccoInsieme(c.cella) }));
  const pronte = elenco.filter((c) => !c.blocco);
  const oreValide = modo !== "ore" || (Number(ore) > 0 && Number(ore) <= 24);

  const salva = useMutation({
    mutationFn: async () => {
      const fatte: string[] = [], falliti: Record<string, string> = {};
      setAvanti(0);
      const come: ComeCorreggere = modo === "assente" ? { stato: "assente" } : { stato: "presente", ore: modo === "ore" ? Number(ore) : null };
      for (const c of pronte) {
        try {
          const g = c.cella?.giornata;
          let previste = g?.ore_previste == null ? null : Number(g.ore_previste);
          // Le ore attese di un giorno vuoto dipendono da orario, contratto e feste: le dice il database.
          if (!g && modo !== "assente") {
            const { data, error } = await rpc("hr_contesto_assenza_presenze", { p_company: company, p_profilo: c.persona.id, p_data: c.giorno });
            if (error) throw error;
            const lette = (data as { orePreviste?: number | null } | null)?.orePreviste;
            previste = lette == null ? null : Number(lette);
          }
          const v = valoriInsieme(c.cella, previste, come);
          if (!v) { falliti[c.chiave] = t("Non ha ore previste in questo giorno: scrivi le ore."); continue; }
          const { error } = await rpc("hr_rettifica_giornata", { p_company: company, p_profilo: c.persona.id, p_data: c.giorno, p_versione: g?.updated_at ?? null,
            p_stato: v.stato, p_ore: v.ore, p_straordinario: v.straordinario, p_entrata: v.entrata, p_uscita: v.uscita, p_motivo: motivo.trim() });
          if (error) throw error;
          fatte.push(c.chiave);
        } catch (e) { falliti[c.chiave] = messaggioErrore(e, t("Giornata non salvata. Riprova.")); }
        finally { setAvanti((n) => n + 1); }
      }
      return { fatte, falliti };
    },
    onSuccess: async ({ fatte, falliti }) => {
      setErrori(falliti);
      await Promise.all(["hr-giornate", "hr-month-closure", "hr-labor-reconciliation"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      onFatte(fatte);
      if (fatte.length) toast.success(fatte.length === 1 ? t("1 giornata corretta") : t("{n} giornate corrette", { n: fatte.length }));
      // Resta aperta solo se c'è ancora qualcosa da guardare.
      if (!Object.keys(falliti).length && pronte.length === elenco.length) onClose();
    },
  });

  return <Dialog open onOpenChange={(v) => { if (!v && !salva.isPending) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Correggi insieme")}</DialogTitle>
        <DialogDescription>{t("La stessa correzione per tutte le giornate scelte. I valori di prima restano nello storico.")}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("Tipo di correzione")}>
          {MODI.map((m) => <Button key={m.id} type="button" size="sm" className="max-sm:min-h-11" disabled={salva.isPending} variant={modo === m.id ? "secondary" : "ghost"} aria-pressed={modo === m.id} onClick={() => { setModo(m.id); setErrori({}); }}>{t(m.nome)}</Button>)}
        </div>
        {modo === "ore" && <div className="space-y-1"><Label htmlFor="insieme-ore">{t("Ore lavorate totali")}</Label>
          <Input id="insieme-ore" type="number" step=".01" min="0" max="24" className="w-32" disabled={salva.isPending} value={ore} onChange={(e) => setOre(e.target.value)} /></div>}
        <ul className="min-h-24 flex-1 divide-y overflow-y-auto rounded-lg border text-sm">
          {elenco.map((c) => <li key={c.chiave} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2">
            <span className="font-medium">{c.persona.nome} {c.persona.cognome}</span>
            <span className="tabular-nums text-muted-foreground">{c.giorno.split("-").reverse().join("/")}</span>
            {errori[c.chiave] ? <span role="alert" className="w-full text-xs text-destructive">{errori[c.chiave]}</span>
              : c.blocco && <span className="w-full text-xs text-orange-800">{t(c.blocco)}</span>}
          </li>)}
        </ul>
        <div className="space-y-1"><Label htmlFor="insieme-perche">{t("Motivo della rettifica")}</Label>
          <Input id="insieme-perche" disabled={salva.isPending} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={t("Es. uscita non timbrata")} /></div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
        <Button disabled={!pronte.length || !oreValide || motivo.trim().length < 5 || salva.isPending} onClick={() => salva.mutate()}>
          {salva.isPending ? t("{n} di {tutti}…", { n: avanti, tutti: pronte.length }) : pronte.length === 1 ? t("Correggi 1 giornata") : t("Correggi {n} giornate", { n: pronte.length })}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
