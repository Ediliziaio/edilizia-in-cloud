import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ElencoSalute, Vuoto } from "@/components/admin/platform-health/Pezzi";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { nelPeriodo, type Periodo, type Persona } from "@/components/admin/report-lead/dati";
import { dataDi, gruppiVideo, gruppoVideo, misureVideo, nomeSettimana, ordineVideo, presenza, raggruppaRighe, serieVideo, type DatiReport, type GruppoVideo, type MisuraVideo, type Videochiamata } from "./dati";
import { useElenchi } from "./useElenchi";

const asse = { fill: "hsl(var(--muted-foreground))", fontSize: 11 };
const voci = [["fatte", "Fatte", "hsl(var(--chart-1))"], ["assenti", "Non presentate", "hsl(var(--chart-3))"], ["esito", "Senza esito", "hsl(var(--muted-foreground) / 0.45)"]] as const;

function Grafico({ righe }: { righe: Videochiamata[] }) {
  const serie = serieVideo(righe);
  if (serie.length < 2) return null;
  return (
    <div className="border-b px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <h3 className="text-sm font-semibold text-foreground">Settimana per settimana</h3>
        {voci.map(([chiave, nome, colore]) => <span key={chiave} className="flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: colore }} />{nome}</span>)}
      </div>
      <div role="img" aria-label="Videochiamate settimana per settimana. I valori sono nella tabella, divisa per settimana." className="mt-2">
        <ResponsiveContainer width="100%" height={130}>
          <BarChart data={serie} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="settimana" tickFormatter={(s: string) => nomeSettimana(s).split(" – ")[0]} tickLine={false} axisLine={false} minTickGap={20} tick={asse} height={20} />
            <YAxis allowDecimals={false} tickCount={3} tickLine={false} axisLine={false} width={28} tick={asse} />
            <Tooltip cursor={{ fill: "hsl(var(--muted))" }} isAnimationActive={false} content={({ active, payload }) => {
              const s = active ? payload?.[0]?.payload as (typeof serie)[number] | undefined : undefined;
              return s ? <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md">
                <p className="mb-1 text-muted-foreground">{nomeSettimana(s.settimana)}</p>
                {[...voci.map(([chiave, nome]) => [nome, s[chiave]] as const), ["Annullate", s.annullate] as const].map(([nome, n]) => <p key={nome} className="flex justify-between gap-4"><span className="text-muted-foreground">{nome}</span><strong className="tabular-nums">{n}</strong></p>)}
              </div> : null;
            }} />
            {voci.map(([chiave, , colore]) => <Bar key={chiave} dataKey={chiave} stackId="v" fill={colore} stroke="hsl(var(--card))" strokeWidth={1} maxBarSize={28} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function Videochiamate({ dati: { lead, vendita }, periodo, per, dentro, filtri, salvato }: {
  dati: DatiReport; periodo: Periodo; per: GruppoVideo; dentro: (percorso: string | null) => boolean; filtri: React.ReactNode; salvato: () => void;
}) {
  const { cella, finestra } = useElenchi(vendita, salvato);
  const persone = new Map<string, Persona>(lead.persone.map((p) => [p.id, p]));
  const righe = nelPeriodo(vendita.videochiamate.filter((v) => dentro(v.percorso) && v.esito !== "futura"), (v) => v.giorno, periodo, vendita.al);
  const poiRegistrata = (v: Videochiamata) => {
    const c = v.contatto ? persone.get(v.contatto)?.cliente : null;
    return !!c && !c.gia_cliente && dataDi(c.creata) >= v.giorno;
  };
  const celle = (nome: string, elenco: Videochiamata[]) => {
    const di = (m: MisuraVideo) => cella(nome + " · " + misureVideo[m].nome.toLowerCase(), "video", elenco.filter(misureVideo[m].filtro));
    return [nome, di("tenute"), di("annullate"), di("fatte"), di("assenti"), di("esito"), presenza(elenco), cella(nome + " · poi registrate", "video", elenco.filter(poiRegistrata))];
  };

  return (
    <>
      <ElencoSalute title="Videochiamate e presenze" description="Gli appuntamenti con la data già passata. Premi un numero per vedere chi e segnare l’esito." toolbar={filtri}>
        {righe.length ? <>
          <Grafico righe={righe} />
          <Tabella titolo="Videochiamate e presenze"
            colonne={[{ titolo: gruppiVideo[per] }, { titolo: "In agenda", largo: 85, numero: true }, { titolo: "Annullate", largo: 85, da: 700, numero: true }, { titolo: "Fatte", largo: 65, da: 440, numero: true },
              { titolo: "Non presentate", largo: 120, da: 600, numero: true }, { titolo: "Senza esito", largo: 95, da: 520, numero: true }, { titolo: "Presenza", largo: 80, da: 330, numero: true }, { titolo: "Poi registrate", largo: 110, da: 820, numero: true }]}
            righe={raggruppaRighe(righe, (v) => gruppoVideo(v, per, persone), ordineVideo(per)).map((g) => ({ chiave: per + g.chiave, nome: g.nome, celle: celle(g.nome, g.righe) }))}
            totale={celle("Totale", righe)} />
        </> : <Vuoto>Nessuna videochiamata in questo periodo.</Vuoto>}
      </ElencoSalute>
      <details className="px-1 text-xs text-muted-foreground">
        <summary className="cursor-pointer rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Come leggere i numeri</summary>
        <ul className="mt-1 list-disc space-y-1 pl-4">
          <li>Presenza: fatte su 100 fra fatte e non presentate. Quelle senza esito e le annullate non contano: più esiti mancano, meno il numero è affidabile.</li>
          <li>Qui si contano gli appuntamenti: chi ne ha avuti due conta due volte. In «Contatti» si contano le persone.</li>
          <li>L’esito è quello segnato qui o in calendario; se manca, vale il passo della trattativa (demo effettuata, no show) dal giorno della videochiamata in poi.</li>
          <li>Chi sposta la prenotazione a un altro giorno conta nella data nuova, non fra le annullate.</li>
          <li>Poi registrate: chi, dal giorno della videochiamata in poi, ha registrato un’azienda.</li>
        </ul>
      </details>
      {finestra}
    </>
  );
}
