import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { orePresenze, statoPresenzaHr } from "@/lib/personale/presenze";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import type { CellaMensile } from "@/lib/personale/hrMensile";

const centesimi = (n: number) => Math.round(n * 100) / 100;
const uguali = (a: number, b: number) => centesimi(a) === centesimi(b);

/** Ore, straordinario e cantiere della giornata si correggono qui: quello che nasce uguale resta uguale, finché non lo si cambia a mano. */
export function HrMensileRettifica({ profiloId, giorno, cella, cantieri, inizialmenteAperto = false, onSaved, onCancel, onPendingChange }: {
  profiloId: string; giorno: string; cella?: CellaMensile; inizialmenteAperto?: boolean;
  /** Nomi delle commesse, e se chi guarda può correggerne le ore. */
  cantieri?: { nomi: ReadonlyMap<string, string>; modificabili: boolean };
  onSaved?: () => void; onCancel?: () => void; onPendingChange?: (pending: boolean) => void;
}) {
  const t = useT();
  const id = useId();
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(inizialmenteAperto);
  const g = cella?.giornata;
  const [stato, setStato] = useState<string>(g?.stato ?? "presente");
  const righe = (cella?.oreCantiere ?? []).filter(r => !r.pending);
  const oreDaCantiere = centesimi(righe.reduce((n, r) => n + r.hours, 0));
  const orePrima = g?.ore_lavorate != null ? Number(g.ore_lavorate) : null;
  // Si parte uguali quando la giornata non c'è ancora o ha già le stesse ore dei rapportini approvati.
  const legate = righe.length > 0 && (orePrima == null || uguali(orePrima, oreDaCantiere));
  const [oreScritte, setOreScritte] = useState<string | null>(null);
  const [cantiereScritte, setCantiereScritte] = useState<Record<string, string>>({});
  const [straordinarioScritto, setStraordinarioScritto] = useState<string | null>(null);
  const [motivoScritto, setMotivoScritto] = useState<string | null>(null);
  const assente = stato === "assente";
  const correggibile = (reportId: string) => !!cantieri?.modificabili && righe.filter(r => r.reportId === reportId).length === 1;

  const sommaCantieri = (valore: (r: (typeof righe)[number]) => string) => String(centesimi(righe.reduce((n, r) => n + (Number(valore(r)) || 0), 0)));
  const ore = assente ? "0" : oreScritte ?? (legate ? sommaCantieri(r => cantiereScritte[r.key] ?? String(r.hours)) : orePrima != null ? String(orePrima) : "");
  const oreRiga = (r: (typeof righe)[number]) => cantiereScritte[r.key]
    ?? (legate && righe.length === 1 && correggibile(r.reportId) && ore !== "" ? ore : String(r.hours));
  const totaleCantieri = Number(sommaCantieri(oreRiga));
  const cambiati = righe.filter(r => correggibile(r.reportId) && !uguali(Number(oreRiga(r)), r.hours));

  // Le ore attese di un giorno ancora vuoto dipendono da orario, contratto e feste: le dice il database.
  const contesto = useQuery({
    queryKey: ["hr-assenza-presenze", companyId, profiloId, giorno, "previste"], enabled: aperto && !!companyId && !g, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("hr_contesto_assenza_presenze" as never, { p_company: companyId, p_profilo: profiloId, p_data: giorno } as never);
      if (error) throw error;
      return (data as { orePreviste?: number | null } | null)?.orePreviste ?? null;
    },
  });
  const previste = g ? g.ore_previste == null ? null : Number(g.ore_previste) : contesto.data ?? null;
  const oltre = (n: number) => previste == null ? 0 : centesimi(Math.max(0, n - previste));
  const extraPrima = Number(g?.ore_straordinario ?? 0);
  // Se lo straordinario era quello in più rispetto all'orario segue le ore; se l'aveva deciso l'ufficio resta, finché ci sta.
  const straordinario = assente ? "0" : straordinarioScritto
    ?? String(!g || uguali(extraPrima, oltre(orePrima ?? 0)) ? oltre(Number(ore) || 0) : Math.min(extraPrima, Number(ore) || 0));

  const [entrata, setEntrata] = useState(g?.prima_entrata?.slice(0, 5) ??
    cella?.timbrature.find(p => p.tipo === "entrata")?.ora_evento?.slice(0, 5) ?? "");
  const [uscita, setUscita] = useState(g?.ultima_uscita?.slice(0, 5) ??
    cella?.timbrature.filter(p => p.tipo === "uscita").at(-1)?.ora_evento?.slice(0, 5) ?? "");
  const oreIt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const motivo = motivoScritto ?? (orePrima != null && ore !== "" && !uguali(orePrima, Number(ore))
    ? t("Ore effettive: da {da} a {a}", { da: oreIt(orePrima), a: oreIt(Number(ore)) })
    : cambiati.length > 0 ? t("Ore di cantiere: da {da} a {a}", { da: oreIt(oreDaCantiere), a: oreIt(totaleCantieri) })
      : !g && legate ? t("Ore del cantiere confermate") : "");
  const azione = useMutation({
    onMutate: () => { onPendingChange?.(true); },
    onSettled: () => { onPendingChange?.(false); },
    mutationFn: async () => {
      if (!companyId) throw new Error(t("Azienda non disponibile"));
      const giornata = {
        p_company: companyId, p_profilo: profiloId, p_data: giorno,
        p_versione: g?.updated_at ?? null, p_stato: stato,
        p_ore: Number(ore), p_straordinario: Number(straordinario),
        p_entrata: (!assente && entrata) || null, p_uscita: (!assente && uscita) || null, p_motivo: motivo.trim(),
      };
      // Giornata e rapportini insieme: o cambiano tutti o nessuno.
      const { error } = cambiati.length
        ? await supabase.rpc("hr_correggi_ore_giorno" as never, { ...giornata,
          p_cantieri: cambiati.map(r => ({ id: r.reportId, versione: r.updatedAt, ore: Number(oreRiga(r)) })) } as never)
        : await supabase.rpc("hr_rettifica_giornata" as never, giornata as never);
      if (error) throw error;
    },
    onSuccess: async () => {
      for (const commessa of new Set(cambiati.map(r => r.orderId))) refreshWorkQueries(qc, commessa, companyId);
      await Promise.all(["hr-giornate", "hr-month-closure", "hr-labor-reconciliation", ...(cambiati.length ? ["daily-hours"] : [])].map(key =>
        qc.invalidateQueries({ queryKey: [key] })));
      setAperto(false);
      toast.success(cambiati.length ? t("Presenza e cantiere aggiornati") : t("Giornata HR aggiornata"));
      onSaved?.();
    },
  });
  const registra = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    azione.mutate();
  };

  if (!aperto) return <Button size="sm" variant="outline" className="justify-self-end" onClick={() => setAperto(true)}>
    {g ? t("Rettifica giornata HR") : oreDaCantiere > 0 ? t("Consolida le ore del cantiere") : t("Registra giornata HR")}
  </Button>;
  const stati = [...new Set([g?.stato ?? "presente", "presente", "assente"])];
  return <form className="space-y-3 border-t pt-3 text-sm" onSubmit={registra}>
    {!inizialmenteAperto && <h4 className="font-medium">{t("Aggiorna giornata HR")}</h4>}
    <fieldset className="grid gap-3 sm:grid-cols-6" disabled={azione.isPending}>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-stato`}>{t("Stato della giornata")}</Label>
        <UniformSelect className="w-full" id={`${id}-stato`} value={stato} onChange={event => setStato(event.target.value)}>
          {stati.map(s => <option value={s} key={s}>{t(statoPresenzaHr(s).label)}</option>)}
        </UniformSelect>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-ore`}>{t("Ore lavorate totali")}</Label>
        <Input id={`${id}-ore`} type="number" step=".01" min="0" max="24" required disabled={assente} value={ore} onChange={event => setOreScritte(event.target.value)} />
        {previste != null && !assente && <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground"><span>{t("Ore previste")}: {orePresenze(previste)}</span>
          {ore !== "" && Number(ore) < previste && <span className="text-orange-800">{t("Ore mancanti")}: {orePresenze(centesimi(previste - Number(ore)))}</span>}</p>}
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-straordinario`}>{t("Ore straordinarie incluse")}</Label>
        <Input id={`${id}-straordinario`} type="number" step=".01" min="0" max={ore || "24"} required disabled={assente} value={straordinario}
          onChange={event => setStraordinarioScritto(event.target.value)} />
      </div>
      {righe.length > 0 && <div className="space-y-2 rounded-md bg-slate-50 p-2 sm:col-span-6" role="group" aria-label={t("Ore di cantiere")}>
        <p className="text-xs font-medium text-slate-600">{t("Ore di cantiere")}</p>
        {righe.map(r => <div key={r.key} className="flex items-center justify-between gap-3">
          <Label htmlFor={`${id}-${r.key}`} className="min-w-0 truncate font-normal">{cantieri?.nomi.get(r.orderId) ?? t("Rapportino approvato")}</Label>
          {correggibile(r.reportId)
            ? <Input id={`${id}-${r.key}`} type="number" step=".01" min="0" max="24" required className="h-9 w-24 shrink-0 bg-white" value={oreRiga(r)}
              onChange={event => setCantiereScritte(v => ({ ...v, [r.key]: event.target.value }))} />
            : <span className="shrink-0 tabular-nums">{orePresenze(r.hours)}</span>}
        </div>)}
        {ore !== "" && !uguali(Number(ore), totaleCantieri) && <p className="text-xs text-orange-800">
          {t("In presenza {presenza}, sui cantieri {cantiere}.", { presenza: orePresenze(Number(ore)), cantiere: orePresenze(totaleCantieri) })}{" "}
          {!assente && <button type="button" className="font-medium underline" onClick={() => setOreScritte(String(totaleCantieri))}>{t("Usa le ore del cantiere")}</button>}
          {righe.length === 1 && correggibile(righe[0].reportId) && <>{!assente && " · "}
            <button type="button" className="font-medium underline" onClick={() => setCantiereScritte({ [righe[0].key]: ore })}>{t("Usa le ore della presenza")}</button></>}
        </p>}
      </div>}
      <div className="space-y-1 sm:col-span-3">
        <Label htmlFor={`${id}-entrata`}>{t("Entrata consolidata")}</Label>
        <Input id={`${id}-entrata`} type="time" required={!assente && !!uscita} disabled={assente} value={assente ? "" : entrata} onChange={event => setEntrata(event.target.value)} />
      </div>
      <div className="space-y-1 sm:col-span-3">
        <Label htmlFor={`${id}-uscita`}>{t("Uscita consolidata")}</Label>
        <Input id={`${id}-uscita`} type="time" required={!assente && !!entrata} disabled={assente} value={assente ? "" : uscita} onChange={event => setUscita(event.target.value)} />
      </div>
      <div className="space-y-1 sm:col-span-6">
        <Label htmlFor={`${id}-motivo`}>{t("Motivo della rettifica")}</Label>
        <Textarea id={`${id}-motivo`} rows={2} value={motivo} onChange={event => setMotivoScritto(event.target.value)} required minLength={5} maxLength={500} />
        <p className="text-xs text-muted-foreground">{t("Il motivo e i valori precedenti sono registrati nello storico. Per ferie e permessi usa la relativa sezione nelle Presenze.")}</p>
      </div>
    </fieldset>
    {azione.isError && <p role="alert" className="text-destructive">{messaggioErrore(azione.error, t("Giornata non salvata. Riprova."))}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" size="sm" variant="ghost" disabled={azione.isPending} onClick={() => { setAperto(false); onCancel?.(); }}>{t("Annulla")}</Button>
      <Button type="submit" size="sm" disabled={azione.isPending || motivo.trim().length < 5}>{t("Salva giornata HR")}</Button>
    </div>
  </form>;
}
