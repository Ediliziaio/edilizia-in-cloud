import { useMemo, useState } from "react";
import { toast } from "sonner";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { aggiungiFeste, useDatiChiusura, useScalaFerie } from "@/hooks/useChiusuraFerie";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { festeDaAggiungere, personeChiusura, type PersonaChiusura } from "@/lib/personale/chiusuraFerie";
import { PiedeFesta } from "./PiedeFesta";

/** A chi scalano le ferie: tutti spuntati, e a parte chi non può con il motivo. Porta con sé i pulsanti della finestra. */
export function ScalaFerie({ dal, al, nome, onInCorso, onClose }: { dal: string; al: string; nome: string; onInCorso: (si: boolean) => void; onClose: () => void }) {
  const t = useT();
  const { dati, isError, rileggi } = useDatiChiusura(dal, al);
  const scala = useScalaFerie({ dal, al, nome });
  const [tolti, setTolti] = useState<ReadonlySet<string>>(new Set());
  const [errori, setErrori] = useState<Record<string, string>>({});

  const feste = useMemo(() => dati ? festeDaAggiungere(dati.festivita, dal, al) : [], [dati, dal, al]);
  const persone = useMemo(() => dati ? personeChiusura({ ...dati, nome, festivita: [...dati.festivita, ...feste] }) : [], [dati, feste, nome]);
  const fuori = persone.filter((p) => p.fuori), possibili = persone.filter((p) => !p.fuori), scelti = possibili.filter((p) => !tolti.has(p.id));
  const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  const unita = (p: PersonaChiusura) => p.saldo?.unita === "ore" ? t("ore") : t("giorni");
  const motivo = (p: PersonaChiusura) => p.fuori === "saldo" ? t("Non bastano: servono {n} {unita}, ne ha {saldo}", { n: numero(p.saldo!.consumo!), unita: unita(p), saldo: numero(p.saldo!.attuale) })
    : p.fuori === "scheda" ? t("Mancano giorni o ore di lavoro nella scheda") : p.fuori === "contratto" ? t("Manca il contratto collettivo nella scheda")
    : p.fuori === "richiesta" ? t("Ha già una richiesta in quei giorni") : p.fuori === "assenza" ? t("È già assente in quei giorni")
    : p.fuori === "lavorato" ? t("Ha già ore lavorate in quei giorni") : t("Entra o esce dall’azienda in quei giorni");

  const parti = () => {
    onInCorso(true);
    setErrori({});
    scala.mutate({ voci: scelti.map((p) => p.id), prima: feste.length ? aggiungiFeste(feste) : undefined }, {
      onSuccess: ({ riuscite, errori: nuovi }) => {
        setErrori(nuovi);
        if (riuscite) toast.success(riuscite === 1 ? t("Ferie scalate a 1 persona") : t("Ferie scalate a {n} persone", { n: riuscite }));
        if (!Object.keys(nuovi).length) onClose();
      },
      onError: (e) => toast.error(messaggioErrore(e, t("Ferie non registrate. Riprova."))),
      onSettled: () => onInCorso(false),
    });
  };

  if (isError) return <div className="grid gap-4"><HrQueryError label={t("Saldi non disponibili")} onRetry={rileggi} /><PiedeFesta onClose={onClose} salva={{ pronto: false, inCorso: false }} /></div>;
  if (!dati) return <div className="grid gap-4"><p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("Leggo i saldi…")}</p><PiedeFesta onClose={onClose} salva={{ pronto: false, inCorso: false }} /></div>;

  return <form className="grid min-h-0 gap-3" onSubmit={(e) => { e.preventDefault(); if (scelti.length && nome) parti(); }}>
    {feste.length > 0 && <p className="text-xs text-muted-foreground">{t("Non sono ancora in calendario: {feste}. Le aggiungo, così non scalano le ferie.", { feste: feste.map((f) => f.descrizione).join(", ") })}</p>}
    {fuori.length > 0 && <section aria-label={t("Da vedere a mano")}>
      <h3 className="text-sm font-medium">{t("Da vedere a mano")} · {fuori.length}</h3>
      <p className="text-xs text-muted-foreground">{t("A loro non scala niente: chi resta senza ferie né permesso risulta atteso al lavoro.")}</p>
      <ul className="mt-1 max-h-32 divide-y overflow-y-auto rounded-lg border">{fuori.map((p) => <li key={p.id} className="px-3 py-1.5 text-sm">
        <span className="font-medium">{p.nome}</span><span className="block text-xs text-amber-800">{motivo(p)}</span></li>)}</ul>
    </section>}
    {!persone.length ? <p className="py-4 text-center text-sm text-muted-foreground">{t("In quei giorni non c’è nessuno a cui scalare le ferie.")}</p> : possibili.length > 0 && <section>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm tabular-nums">{t("{n} scelti su {tutti}", { n: scelti.length, tutti: possibili.length })}</span>
        <Button type="button" size="sm" variant="ghost" disabled={scala.isPending} onClick={() => setTolti(scelti.length ? new Set(possibili.map((p) => p.id)) : new Set())}>{scelti.length ? t("Togli tutti") : t("Scegli tutti")}</Button>
      </div>
      <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border">{possibili.map((p) => <li key={p.id}>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5">
          <Checkbox aria-label={p.nome} checked={!tolti.has(p.id)} disabled={scala.isPending} onCheckedChange={(v) => setTolti((x) => { const n = new Set(x); if (v === true) n.delete(p.id); else n.add(p.id); return n; })} />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm">{p.nome}</span>{errori[p.id] && <span role="alert" className="block text-xs text-destructive">{errori[p.id]}</span>}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t("saldo {da} → {a}", { da: numero(p.saldo!.attuale), a: `${numero(p.saldo!.dopo!)} ${unita(p)}` })}</span>
        </label></li>)}</ul>
    </section>}
    {/* Con tante persone la finestra scorre: i pulsanti restano sempre in vista. */}
    <div className="sticky -bottom-4 -mx-4 -mb-4 border-t bg-background px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
    <PiedeFesta onClose={onClose} salva={{ pronto: scelti.length > 0 && !!nome, inCorso: scala.isPending, testo: scala.isPending ? t("{n} di {tutti}…", { n: scala.fatte, tutti: scelti.length })
      : scelti.length === 1 ? t("Scala le ferie a 1 persona") : t("Scala le ferie a {n} persone", { n: scelti.length }) }} />
    </div>
  </form>;
}
