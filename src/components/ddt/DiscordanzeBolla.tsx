import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, Check, Mail, RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  chiaveDiscordanza,
  useDecidiDiscordanza,
  useDecisioniDiscordanze,
  useDiscordanzeBolle,
  type DecisioneDiscordanza,
  type DiscordanzaBolla,
} from "@/hooks/useControlliBolle";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/**
 * L5 (07/12/2026): le righe di QUESTA bolla dove la fattura dice altro, riga per riga, con la
 * differenza in euro. Le calcola `ddt_discordanze` (20290820310000), che tiene conto dei resi,
 * delle note di credito e delle soglie dell'azienda, e risponde solo a chi vede i costi o gestisce
 * gli acquisti: per gli altri qui non compare niente.
 *
 * 07/12/2026 (sera): ogni differenza si chiude con una decisione (`discordanza_decidi`, 20290821240000).
 * «Accetta» la toglie dall'elenco e dai conteggi; «Nota chiesta» la lascia in vista, segnata, finché
 * la nota di credito non arriva e la compensa. Le accettate restano consultabili e si riaprono.
 */
export function DiscordanzeBolla({ ddtId }: { ddtId: string }) {
  const t = useT();
  const q = useDiscordanzeBolle(ddtId);
  const decisioni = useDecisioniDiscordanze(ddtId);
  const decidi = useDecidiDiscordanza();
  const [mostraAccettate, setMostraAccettate] = useState(false);
  const righe = q.data ?? [];
  const accettate = (decisioni.data ?? []).filter((d) => d.esito === "accettata");
  if (righe.length === 0 && accettate.length === 0) return null;

  const num = (n: number | null | undefined, max = 3) => Number(n ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: max });
  const euro = (n: number | null | undefined, max = 2) =>
    Number(n ?? 0).toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: max });
  const segno = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + euro(Math.abs(n));
  const data = (s: string) => new Date(s).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit" });
  const decisione = (r: DiscordanzaBolla): DecisioneDiscordanza | undefined =>
    decisioni.data?.find((d) => d.fattura_id === r.fattura_id && d.tipo === r.tipo && d.chiave === chiaveDiscordanza(r.descrizione));

  const aperte = righe.filter((r) => decisione(r)?.esito !== "nota_chiesta");
  const totale = aperte.reduce((s, r) => s + Number(r.differenza_euro ?? 0), 0);
  const fatture = [...new Map(righe.map((r) => [r.fattura_id, r.numero_fattura])).entries()];

  const esegui = (r: { fattura_id: string; tipo: "quantita" | "prezzo"; descrizione: string; differenza_euro?: number | null }, esito: "accettata" | "nota_chiesta" | "riapri") =>
    decidi.mutate(
      { ...r, esito },
      {
        onSuccess: () =>
          toast.success(
            esito === "accettata" ? t("Differenza accettata") : esito === "nota_chiesta" ? t("Segnata: nota di credito chiesta") : t("Differenza riaperta"),
          ),
        onError: (e: Error) => toast.error(t("Decisione non salvata"), { description: e.message }),
      },
    );

  const confronto = (r: DiscordanzaBolla) => {
    const um = r.unita ?? "";
    if (r.tipo === "quantita")
      return t("Consegnati {b} {um} · fatturati {f} {um}", { b: num(r.quantita_bolla), f: num(r.quantita_fattura), um });
    const rif = r.fonte_riferimento === "ordine" ? t("Ordine") : t("Bolla");
    const qp = Math.min(Number(r.quantita_bolla), Math.max(Number(r.quantita_fattura), 0));
    return t("{rif} {pr} · fattura {pf} · su {q} {um}", { rif, pr: euro(r.prezzo_riferimento, 4), pf: euro(r.prezzo_fattura, 4), q: num(qp), um });
  };

  const link = (numero: string | null) => (
    <Link to={`/azienda/documenti/fatture-ricevute?cerca=${encodeURIComponent(numero ?? "")}`} className="underline underline-offset-2">
      {t("fattura {n}", { n: numero ?? "—" })}
    </Link>
  );

  return (
    <section aria-label={t("Bolla e fattura non tornano")} className="mt-2 rounded-lg border border-orange-200 bg-card text-xs">
      {righe.length > 0 && (
        <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-orange-200 px-2.5 py-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
          <span className="font-medium">
            {aperte.length === 0
              ? t("Bolla e fattura: in attesa della nota di credito")
              : t("Bolla e fattura non tornano")}
          </span>
          {fatture.length === 1 && <span className="text-orange-800">· {link(fatture[0][1])}</span>}
          {aperte.length > 0 && (
            <span className="ml-auto font-semibold tabular-nums">
              {totale >= 0 ? t("{e} in più", { e: euro(totale) }) : t("{e} in meno", { e: euro(-totale) })}
            </span>
          )}
        </header>
      )}
      {righe.length > 0 && (
        <ul className="divide-y divide-orange-200/70">
          {righe.map((r) => {
            const d = decisione(r);
            const inAttesa = d?.esito === "nota_chiesta";
            const diff = Number(r.differenza_euro ?? 0);
            return (
              <li key={`${r.fattura_id}-${r.tipo}-${r.descrizione}`} className={`px-2.5 py-1.5 ${inAttesa ? "opacity-70" : ""}`}>
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium" title={r.descrizione}>{r.descrizione}</span>
                  <span className={`shrink-0 font-semibold tabular-nums ${diff > 0 ? "text-red-700" : "text-emerald-700"}`}>{segno(diff)}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-orange-800">
                  <span className="tabular-nums">{confronto(r)}</span>
                  {fatture.length > 1 && <span>· {link(r.numero_fattura)}</span>}
                  <span className="ml-auto flex items-center gap-1">
                    {inAttesa ? (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-1.5 py-0.5 font-medium text-orange-800">
                          <Mail className="h-3 w-3" aria-hidden="true" />
                          {t("Nota chiesta il {d}", { d: data(d.deciso_il) })}
                        </span>
                        <BottoneAzione onClick={() => esegui(r, "riapri")} disabled={decidi.isPending} icona={<RotateCcw className="h-3 w-3" />}>
                          {t("Riapri")}
                        </BottoneAzione>
                      </>
                    ) : (
                      <>
                        <BottoneAzione onClick={() => esegui(r, "accettata")} disabled={decidi.isPending} icona={<Check className="h-3 w-3" />}
                          title={r.tipo === "prezzo" ? t("Il nuovo prezzo va bene: non è più una differenza") : t("La quantità fatturata è giusta: non è più una differenza")}>
                          {r.tipo === "prezzo" && diff > 0 ? t("Accetta il rincaro") : t("Accetta")}
                        </BottoneAzione>
                        {diff > 0 && (
                          <BottoneAzione onClick={() => esegui(r, "nota_chiesta")} disabled={decidi.isPending} icona={<Mail className="h-3 w-3" />}
                            title={t("Hai chiesto la nota di credito al fornitore: resta in vista finché non arriva")}>
                            {t("Nota chiesta")}
                          </BottoneAzione>
                        )}
                      </>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {aperte.length > 0 && (
        <p className="border-t border-orange-200 px-2.5 py-1.5 text-[11px] text-orange-800">
          {totale < 0
            ? t("Il resto può arrivare in un'altra fattura: se no, va chiesto.")
            : aperte.every((r) => r.tipo === "prezzo")
              ? t("Accetta il rincaro se era concordato, altrimenti chiedi la nota di credito e segnalo qui.")
              : t("Chiedi la nota di credito al fornitore, o correggi la bolla se il conteggio era sbagliato.")}
        </p>
      )}
      {accettate.length > 0 && (
        <div className={`px-2.5 py-1.5 text-[11px] text-muted-foreground ${righe.length > 0 ? "border-t border-orange-200" : ""}`}>
          <button type="button" className="underline underline-offset-2" onClick={() => setMostraAccettate((v) => !v)} aria-expanded={mostraAccettate}>
            {accettate.length === 1 ? t("1 differenza accettata") : t("{n} differenze accettate", { n: accettate.length })}
          </button>
          {mostraAccettate && (
            <ul className="mt-1 space-y-0.5">
              {accettate.map((a) => (
                <li key={`${a.fattura_id}-${a.tipo}-${a.chiave}`} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    {a.descrizione}
                    {a.differenza_euro != null ? ` · ${segno(Number(a.differenza_euro))}` : ""}
                    {" · "}
                    {a.deciso_da_nome
                      ? t("accettata da {chi} il {d}", { chi: a.deciso_da_nome, d: data(a.deciso_il) })
                      : t("accettata il {d}", { d: data(a.deciso_il) })}
                  </span>
                  <BottoneAzione onClick={() => esegui(a, "riapri")} disabled={decidi.isPending} icona={<RotateCcw className="h-3 w-3" />}>
                    {t("Riapri")}
                  </BottoneAzione>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function BottoneAzione({ children, icona, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icona: ReactNode }) {
  return (
    <button
      type="button"
      {...p}
      className="inline-flex h-6 items-center gap-1 rounded-md border segno-avviso border-orange-200 bg-white px-1.5 font-medium text-orange-800 hover:bg-orange-100 disabled:opacity-50"
    >
      {icona}
      {children}
    </button>
  );
}
