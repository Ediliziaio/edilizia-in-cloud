import { AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { useDiscordanzeBolle, type DiscordanzaBolla } from "@/hooks/useControlliBolle";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/**
 * L5 (07/12/2026): le righe di QUESTA bolla dove la fattura dice altro, riga per riga, con la
 * differenza in euro. Le calcola `ddt_discordanze` (20290820310000), che tiene conto dei resi,
 * delle note di credito e delle soglie dell'azienda, e risponde solo a chi vede i costi o gestisce
 * gli acquisti: per gli altri qui non compare niente.
 */
export function DiscordanzeBolla({ ddtId }: { ddtId: string }) {
  const t = useT();
  const q = useDiscordanzeBolle(ddtId);
  const righe = q.data ?? [];
  if (righe.length === 0) return null;
  const num = (n: number | null | undefined, max = 3) => Number(n ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: max });
  const euro = (n: number | null | undefined) => Number(n ?? 0).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
  const totale = righe.reduce((s, r) => s + Number(r.differenza_euro ?? 0), 0);

  const testo = (r: DiscordanzaBolla) => {
    const um = r.unita ?? "";
    if (r.tipo === "quantita") {
      const d = Number(r.quantita_fattura) - Number(r.quantita_bolla);
      return d > 0
        ? t("Fatturati {f} {um}, consegnati {b}: {d} {um} in più ({e})", { f: num(r.quantita_fattura), b: num(r.quantita_bolla), d: num(d), um, e: euro(r.differenza_euro) })
        : t("Fatturati {f} {um}, consegnati {b}: {d} {um} in meno ({e})", { f: num(r.quantita_fattura), b: num(r.quantita_bolla), d: num(-d), um, e: euro(-Number(r.differenza_euro)) });
    }
    const qp = Math.min(Number(r.quantita_bolla), Math.max(Number(r.quantita_fattura), 0));
    const rif = r.fonte_riferimento === "ordine" ? t("l'ordine") : t("la bolla");
    return Number(r.differenza_euro) > 0
      ? t("Prezzo in fattura {pf}, {rif} diceva {pr}: rincaro di {e} su {q} {um}", { pf: euro(r.prezzo_fattura), pr: euro(r.prezzo_riferimento), rif, e: euro(r.differenza_euro), q: num(qp), um })
      : t("Prezzo in fattura {pf}, {rif} diceva {pr}: {e} in meno su {q} {um}", { pf: euro(r.prezzo_fattura), pr: euro(r.prezzo_riferimento), rif, e: euro(-Number(r.differenza_euro)), q: num(qp), um });
  };

  return (
    <section aria-label={t("Bolla e fattura non tornano")} className="mt-2 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
      <p className="flex items-center gap-1.5 font-medium">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        {totale >= 0
          ? t("Bolla e fattura non tornano: {e} fatturati in più", { e: euro(totale) })
          : t("Bolla e fattura non tornano: {e} fatturati in meno", { e: euro(-totale) })}
      </p>
      <ul className="space-y-1">
        {righe.map((r) => (
          <li key={`${r.fattura_id}-${r.tipo}-${r.descrizione}`}>
            <span className="font-medium">{r.descrizione}</span>
            {" · "}
            <Link to={`/azienda/documenti/fatture-ricevute?cerca=${encodeURIComponent(r.numero_fattura ?? "")}`} className="underline">
              {t("fattura {n}", { n: r.numero_fattura ?? "—" })}
            </Link>
            <span className="block">{testo(r)}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-amber-800">
        {totale < 0
          ? t("Il resto può arrivare in un'altra fattura: se no, va chiesto.")
          : righe.every((r) => r.tipo === "prezzo")
            ? t("Il fornitore ha fatturato sopra il prezzo concordato: chiedi la nota di credito, o aggiorna l'ordine se il rincaro è accettato.")
            : t("Chiedi la nota di credito al fornitore, o correggi la bolla se il conteggio era sbagliato.")}
      </p>
    </section>
  );
}
