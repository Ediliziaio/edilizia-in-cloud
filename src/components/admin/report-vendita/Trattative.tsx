import { ElencoSalute, Vuoto } from "@/components/admin/platform-health/Pezzi";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { nelPeriodo, numero, periodi, quota, type Periodo } from "@/components/admin/report-lead/dati";
import { aperta, chiuse, ferma, GIORNI_FERMA, perPasso, raggruppaRighe, tempi, testoGiorni, TUTTI, type DatiReport } from "./dati";
import { useElenchi } from "./useElenchi";

export function Trattative({ dati: { lead, vendita }, periodo, percorso, dentro, filtri, salvato }: {
  dati: DatiReport; periodo: Periodo; percorso: string; dentro: (percorso: string | null) => boolean; filtri: React.ReactNode; salvato: () => void;
}) {
  const { cella, finestra } = useElenchi(vendita, salvato);
  const trattative = vendita.trattative.filter((t) => dentro(t.percorso));
  const nel = (iso: string) => nelPeriodo([iso], (x) => x, periodo, vendita.al).length > 0;
  const righe = percorso === TUTTI ? [] : perPasso(vendita, trattative, percorso, nel);
  const gruppi = percorso === TUTTI ? raggruppaRighe(trattative, (t) => [t.percorso ?? "~", t.percorso ?? "Senza percorso"], "numero") : [];
  const aperte = trattative.filter(aperta);
  const attese = tempi(nelPeriodo(lead.persone.filter((p) => dentro(p.pipeline)), (p) => p.arrivo, periodo, lead.al), vendita.videochiamate.filter((v) => dentro(v.percorso)), nelPeriodo(vendita.aziende, (a) => a.creata, periodo, vendita.al), nel);

  return (
    <>
      <ElencoSalute title="Trattative passo per passo" description="Dove sono adesso e chi si è mosso nel periodo. Premi un numero per vedere chi." toolbar={filtri}>
        {!trattative.length ? <Vuoto>Nessuna trattativa in questo percorso.</Vuoto> : percorso === TUTTI ? <Tabella titolo="Trattative per percorso"
          colonne={[{ titolo: "Percorso" }, { titolo: "Aperte", largo: 75, numero: true }, { titolo: "Ferme", largo: 75, da: 330, numero: true }, { titolo: "Aperte nel periodo", largo: 140, da: 560, numero: true }, { titolo: "Vinte nel periodo", largo: 135, da: 440, numero: true }, { titolo: "Perse nel periodo", largo: 135, da: 680, numero: true }]}
          righe={gruppi.map((g) => ({ chiave: g.chiave, nome: g.nome, celle: [g.nome, cella(g.nome + " · aperte", "trattative", g.righe.filter(aperta)), cella(g.nome + " · ferme", "trattative", g.righe.filter(ferma(vendita.al))),
            cella(g.nome + " · aperte nel periodo", "trattative", g.righe.filter((t) => nel(t.creata))), cella(g.nome + " · vinte", "trattative", chiuse(g.righe, "won", nel)), cella(g.nome + " · perse", "trattative", chiuse(g.righe, "lost", nel))] }))} />
        : <Tabella titolo="Trattative passo per passo"
          colonne={[{ titolo: "Passo" }, { titolo: "Adesso", largo: 75, numero: true }, { titolo: "Ferme", largo: 70, da: 330, numero: true }, { titolo: "Ferme da, di solito", largo: 145, da: 700, numero: true },
            { titolo: "Entrate nel periodo", largo: 145, da: 540, numero: true }, { titolo: "Poi uscite", largo: 90, da: 800, numero: true }, { titolo: "% uscite", largo: 80, da: 880, numero: true }]}
          righe={righe.map((r) => ({ chiave: r.id, nome: r.nome, celle: [r.nome, cella(r.nome + " · adesso", "trattative", r.ora), cella(r.nome + " · ferme", "trattative", r.ferme), testoGiorni(r.daQuanto),
            cella(r.nome + " · entrate nel periodo", "trattative", r.entrate), cella(r.nome + " · poi uscite", "trattative", r.uscite), quota(r.uscite.length, r.entrate.length)] }))}
          totale={["Trattative aperte", cella("Trattative aperte", "trattative", aperte), cella("Tutte le ferme", "trattative", aperte.filter(ferma(vendita.al))), null, null, null, null]} />}
      </ElencoSalute>
      <ElencoSalute title="Quanto tempo ci vuole" description={"Persone arrivate, videochiamate prenotate e aziende registrate nel periodo. " + periodi[periodo] + "."}>
        <Tabella titolo="Quanto tempo ci vuole" colonne={[{ titolo: "Da un passo all’altro" }, { titolo: "Di solito", largo: 115, numero: true }, { titolo: "Casi", largo: 65, da: 420, numero: true }]}
          righe={attese.map((t) => ({ chiave: t.nome, nome: t.nome, celle: [t.nome, testoGiorni(t.mediana), numero(t.casi)] }))} />
      </ElencoSalute>
      <details className="px-1 text-xs text-muted-foreground">
        <summary className="cursor-pointer rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Come leggere i numeri</summary>
        <ul className="mt-1 list-disc space-y-1 pl-4">
          <li>Adesso: solo le trattative aperte. Vinte e perse contano nel giorno in cui sono state chiuse.</li>
          <li>Ferme: aperte e nello stesso passo da più di {GIORNI_FERMA} giorni.</li>
          <li>Di solito: metà dei casi ci mette meno, metà di più. Con pochi casi vale poco.</li>
          <li>Poi uscite: entrate nel passo durante il periodo e oggi in un altro passo, avanti o indietro.</li>
          <li>Importi e motivi di perdita non sono in tabella: nelle trattative non vengono compilati. Se il motivo c’è, si legge nell’elenco accanto al passo.</li>
        </ul>
      </details>
      {finestra}
    </>
  );
}
