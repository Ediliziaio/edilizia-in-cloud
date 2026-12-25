/**
 * Tutti i pagamenti delle unità in una tabella sola (07/12/2026, richiesta di Florin: «fai lo stesso
 * anche nella commessa generale», come «Fatture e incassi» della commessa). Prima si vedevano solo
 * aprendo un'unità alla volta.
 *
 * Per prima la data, poi l'unità, chi paga, il movimento, l'importo e se è già in prima nota;
 * colonne a scelta e ordinamento col clic sulla testa. La riga apre l'unità sui suoi pagamenti,
 * dove si registrano, si stornano e si collegano alla prima nota: qui niente è scritto due volte.
 */
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { TabellaCommessa } from "@/components/orders/TabellaCommessa";
import { BottoneFattura } from "@/components/orders/generali/fatture/BottoneFattura";
import { dataBreve, euro } from "@/components/orders/generali/unita/aspetto";
import { NOMI_MOVIMENTO, etichettaPiano, type MovimentoUnita, type UnitaGenerale } from "@/lib/orders/generali/unita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type StatoCassa = "in_prima_nota" | "da_collegare" | "permuta";
interface RigaIncassoUnita { u: UnitaGenerale; m: MovimentoUnita; cassa: StatoCassa }

const STATO_CASSA: Record<StatoCassa, { etichetta: string; classe: string; ordine: number }> = {
  da_collegare: { etichetta: "Prima nota da collegare", classe: "bg-orange-50 text-orange-800 ring-orange-200", ordine: 0 },
  in_prima_nota: { etichetta: "In prima nota", classe: "bg-emerald-50 text-emerald-800 ring-emerald-200", ordine: 1 },
  permuta: { etichetta: "Permuta", classe: "bg-muted text-muted-foreground ring-border", ordine: 2 },
};

export function righeIncassiUnita(unita: UnitaGenerale[]): RigaIncassoUnita[] {
  return unita.flatMap((u) => u.movimenti.map((m) => ({
    u, m, cassa: m.tipo === "permuta" ? "permuta" as const : m.primaNotaId ? "in_prima_nota" as const : "da_collegare" as const,
  })));
}

export function IncassiUnita({ generaleId, unita, vedeImporti, gestisci, onApri }: {
  generaleId: string;
  unita: UnitaGenerale[];
  vedeImporti: boolean;
  gestisci: boolean;
  /** Apre l'unità sui suoi pagamenti. */
  onApri: (orderId: string) => void;
}) {
  const t = useT();
  const righe = useMemo(() => righeIncassiUnita(unita), [unita]);
  const incassato = righe.reduce((s, r) => s + (r.cassa !== "permuta" ? r.m.importo ?? 0 : 0), 0);
  const permute = righe.reduce((s, r) => s + (r.cassa === "permuta" ? r.m.importo ?? 0 : 0), 0);
  const daCollegare = righe.filter((r) => r.cassa === "da_collegare").length;
  // Il nome spesso comincia già con la sigla («V1 — Villetta di testa»): non si ripete.
  const nomeUnita = (u: UnitaGenerale) => !u.nome || u.nome === u.sigla ? u.sigla
    : u.nome.startsWith(u.sigla) ? u.nome : `${u.sigla} · ${u.nome}`;

  if (righe.length === 0) {
    return <div className="generale-panel p-6 text-sm text-muted-foreground">{t("Nessun pagamento registrato sulle unità.")}</div>;
  }
  return (
    <section aria-label={t("Incassi delle unità")} className="rounded-lg border bg-card p-3">
      <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{t("{n} pagamenti", { n: righe.length })}</span>
        {vedeImporti && <span>{t("Incassato")} <strong className="tabular-nums text-foreground">{euro(incassato)}</strong></span>}
        {vedeImporti && permute > 0 && <span>{t("Permute")} <strong className="tabular-nums text-foreground">{euro(permute)}</strong></span>}
        {daCollegare > 0 && <span className="text-orange-800 dark:text-orange-300">{t("{n} da collegare alla prima nota", { n: daCollegare })}</span>}
      </p>
      <TabellaCommessa nome="incassi_unita" ordinamentoIniziale={{ chiave: "data", crescente: false }}
        etichetta={t("Pagamenti delle unità")} righe={righe} chiave={(r) => `${r.u.orderId}:${r.m.id}`}
        onRiga={(r) => onApri(r.u.orderId)}
        colonne={[
          { titolo: t("Data"), chiave: "data", valore: (r) => r.m.data,
            cella: (r) => <span className="whitespace-nowrap tabular-nums">{dataBreve(r.m.data)}</span> },
          { titolo: t("Unità"), chiave: "unita", principale: true, valore: (r) => r.u.sigla,
            cella: (r) => <span className="font-medium">{nomeUnita(r.u)}</span> },
          { titolo: t("Edificio"), chiave: "edificio", spenta: true, valore: (r) => r.u.edificio, cella: (r) => r.u.edificio ?? "—" },
          { titolo: t("Piano"), chiave: "piano", spenta: true, valore: (r) => r.u.piano, cella: (r) => (r.u.piano ? etichettaPiano(r.u.piano) : "—") },
          { titolo: t("Acquirente"), chiave: "acquirente", valore: (r) => r.u.acquirente, cella: (r) => r.u.acquirente ?? "—" },
          { titolo: t("Movimento"), chiave: "movimento", valore: (r) => t(NOMI_MOVIMENTO[r.m.tipo]),
            cella: (r) => <span>{t(NOMI_MOVIMENTO[r.m.tipo])}{r.m.descrizione && <span className="block break-words text-xs text-muted-foreground">{r.m.descrizione}</span>}</span> },
          ...(vedeImporti ? [
            { titolo: t("Importo"), chiave: "importo", destra: true, valore: (r: RigaIncassoUnita) => r.m.importo,
              cella: (r: RigaIncassoUnita) => <span className="font-medium">{euro(r.m.importo)}</span> },
            { titolo: t("In cassa"), chiave: "cassa_importo", destra: true, spenta: true, soloComputer: true, valore: (r: RigaIncassoUnita) => r.m.importoCassa ?? null,
              cella: (r: RigaIncassoUnita) => (r.m.importoCassa != null ? euro(r.m.importoCassa) : "—") },
          ] : []),
          { titolo: t("Prima nota"), chiave: "prima_nota", valore: (r) => STATO_CASSA[r.cassa].ordine,
            cella: (r) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATO_CASSA[r.cassa].classe}`}>{t(STATO_CASSA[r.cassa].etichetta)}</span> },
          { titolo: t("Azioni"), chiave: "azioni", inFondo: true, destra: true, senzaEtichetta: true,
            cella: (r) => <div className="flex items-center justify-end gap-1">
              {r.m.tipo !== "permuta" && vedeImporti && <BottoneFattura generaleId={generaleId} origine="movimento" id={r.m.id} crea={gestisci} compatto />}
              <Button type="button" variant="outline" size="sm" onClick={() => onApri(r.u.orderId)}>{t("Apri unità")}</Button>
            </div> },
        ]} />
    </section>
  );
}
