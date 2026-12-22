/**
 * «Assegna un orario» a più persone in una volta. Chi non ce l'ha è già scelto, tranne chi è part time: a loro
 * l'orario pieno sarebbe sbagliato, quindi si sceglie apposta.
 */
import { useMemo, useState } from "react";
import { Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAggiornaSchede } from "@/hooks/useAggiornaSchede";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomePersona } from "@/lib/personale/datiConsulente";
import { calcolaOrario, GIORNI_LAVORO, orarioInBreve, orarioProposto, personePerOrario } from "@/lib/personale/orarioInsieme";
import type { HrProfilo } from "@/types/hr";
import { Campo } from "./scheda/CampiScheda";

/** Il 5 gennaio 2026 era lunedì. */
const giornoBreve = (i: number) => new Date(Date.UTC(2026, 0, 5 + i, 12)).toLocaleDateString(intlCampo(), { weekday: "short", timeZone: "UTC" });

export function AssegnaOrario() {
  const t = useT();
  const { data: profili } = useAllHrProfili();
  const permessi = usePermissions();
  const [aperto, setAperto] = useState(false);
  const n = useMemo(() => personePerOrario(profili ?? []).senza.length, [profili]);
  const scrive = !permessi.isLoading && !permessi.solaLettura && !!(permessi.isAdmin || permessi.canEditPersone);
  if (!scrive || !profili || (!n && !aperto)) return null;
  return (
    <>
      {n > 0 && <Button type="button" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => setAperto(true)}>
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />{t("Assegna un orario ({n})", { n })}
      </Button>}
      {aperto && <Finestra profili={profili} onClose={() => setAperto(false)} />}
    </>
  );
}

function Finestra({ profili, onClose }: { profili: HrProfilo[]; onClose: () => void }) {
  const t = useT();
  const salva = useAggiornaSchede();
  const { senza, con } = useMemo(() => personePerOrario(profili), [profili]);
  const [orario, setOrario] = useState(() => orarioProposto(profili));
  const [scelti, setScelti] = useState<ReadonlySet<string>>(() => new Set(senza.filter((p) => p.orario_tipo !== "part_time").map((p) => p.id)));
  const [rifiutate, setRifiutate] = useState<Record<string, string>>({});
  const esito = calcolaOrario(orario);
  const errore = "errore" in esito ? esito.errore : null;
  const num = (v: number) => v.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  const presi = [...senza, ...con].filter((p) => scelti.has(p.id));
  const alterna = (id: string) => setScelti((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const tutti = senza.length > 0 && senza.every((p) => scelti.has(p.id));

  const invia = async () => {
    if ("errore" in esito || !presi.length || salva.isPending) return;
    try {
      const { salvate, errori } = await salva.mutateAsync(presi.map((p) => ({ profilo: p, dati: esito.dati })));
      if (salvate.length) toast.success(salvate.length === 1 ? t("Orario assegnato a 1 persona") : t("Orario assegnato a {n} persone", { n: salvate.length }));
      if (!Object.keys(errori).length) { onClose(); return; }
      setRifiutate(errori);
      setScelti(new Set(Object.keys(errori)));
      toast.error(t("{n} schede non salvate: il motivo è accanto al nome.", { n: Object.keys(errori).length }));
    } catch { toast.error(t("Non sono riuscito a salvare. Riprova tra qualche secondo.")); }
  };

  const riga = (p: HrProfilo) => {
    const dettagli = [p.orario_tipo === "part_time" ? t("Part time") : null, p.mansione, orarioInBreve(p) || null].filter(Boolean).join(" · ");
    return (
      <li key={p.id}>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5">
          <Checkbox checked={scelti.has(p.id)} disabled={salva.isPending} onCheckedChange={() => alterna(p.id)} aria-label={nomePersona(p)} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{nomePersona(p)}</span>
            {dettagli && <span className="block truncate text-xs text-muted-foreground">{dettagli}</span>}
            {rifiutate[p.id] && <span role="alert" className="block text-xs text-destructive">{t(rifiutate[p.id])}</span>}
          </span>
        </label>
      </li>
    );
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !salva.isPending) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-4 overflow-hidden max-sm:h-[100dvh] max-sm:max-h-none sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Assegna un orario")}</DialogTitle>
          <DialogDescription>{t("Serve a presenze, ferie e straordinari. Le giornate già registrate non cambiano.")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
          <fieldset disabled={salva.isPending} className="space-y-3">
            <legend className="sr-only">{t("Giorni lavorativi")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {GIORNI_LAVORO.map(([g, nome], i) => {
                const si = orario.giorni.includes(g);
                return <button key={g} type="button" aria-pressed={si} aria-label={t(nome)}
                  onClick={() => setOrario((o) => ({ ...o, giorni: si ? o.giorni.filter((x) => x !== g) : [...o.giorni, g] }))}
                  className={`h-9 min-w-11 rounded-md border px-2 text-sm font-medium ${si ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}>{giornoBreve(i)}</button>;
              })}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Campo id="orario-insieme-inizio" etichetta={t("Inizio lavoro")}><Input type="time" value={orario.inizio} onChange={(e) => setOrario((o) => ({ ...o, inizio: e.target.value }))} /></Campo>
              <Campo id="orario-insieme-fine" etichetta={t("Fine lavoro")}><Input type="time" value={orario.fine} onChange={(e) => setOrario((o) => ({ ...o, fine: e.target.value }))} /></Campo>
              <Campo id="orario-insieme-pausa" etichetta={t("Pausa (minuti)")}><Input type="number" min="0" step="5" value={Number.isFinite(orario.pausa) ? orario.pausa : ""} onChange={(e) => setOrario((o) => ({ ...o, pausa: e.target.valueAsNumber }))} /></Campo>
            </div>
            <p role={errore ? "alert" : "status"} className={errore ? "text-sm text-destructive" : "text-sm font-medium"}>
              {"errore" in esito ? t(esito.errore) : t("{ore} ore al giorno, {settimana} a settimana", { ore: num(esito.ore), settimana: num(esito.settimana) })}
            </p>
          </fieldset>
          {senza.length > 0 && <section aria-label={t("Senza orario di lavoro")}>
            <div className="flex items-center justify-between gap-2 pb-1">
              <h3 className="text-sm font-medium">{t("Senza orario di lavoro")} · {senza.length}</h3>
              {senza.length > 1 && <Button type="button" size="sm" variant="ghost" disabled={salva.isPending}
                onClick={() => setScelti((s) => { const n = new Set(s); for (const p of senza) if (tutti) n.delete(p.id); else n.add(p.id); return n; })}>{tutti ? t("Togli tutti") : t("Scegli tutti")}</Button>}
            </div>
            <ul className="divide-y rounded-lg border">{senza.map(riga)}</ul>
          </section>}
          {con.length > 0 && <details className="rounded-lg border">
            <summary className="flex min-h-10 cursor-pointer items-center px-3 text-sm font-medium">{t("Cambia anche chi ha già un orario ({n})", { n: con.length })}</summary>
            <ul className="divide-y border-t">{con.map(riga)}</ul>
          </details>}
        </div>
        <div className="flex justify-end gap-2 border-t pt-3">
          <Button type="button" variant="outline" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="button" className="gap-2" disabled={!!errore || !presi.length || salva.isPending} onClick={() => void invia()}>
            {salva.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{presi.length === 1 ? t("Assegna a 1 persona") : t("Assegna a {n} persone", { n: presi.length })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
