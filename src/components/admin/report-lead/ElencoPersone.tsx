import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Cerca, FineElenco, Vuoto } from "@/components/admin/platform-health/Pezzi";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { cercaPersone, giorno, nomePersona, numero, provenienza, statoAzienda, testoDemo, type AziendaRegistrata, type Persona } from "./dati";
import type { Esito } from "./esiti";
import { SegnaEsito } from "./SegnaEsito";

const pagina = 30;
export const collegamento = "rounded underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const riquadro = "flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0";

/** La scheda azienda è solo dei superadmin: a chi fa marketing si mostra il testo, non un collegamento che lo respinge. */
export function Azienda({ id, title, evidenza, children }: { id: string; title?: string; evidenza?: boolean; children: ReactNode }) {
  const { role } = useAuth();
  return role === "super_admin"
    ? <Link to={"/admin/aziende/" + id} title={title} className={(evidenza ? "text-primary " : "") + collegamento}>{children}</Link>
    : <span title={title}>{children}</span>;
}

export function ElencoPersone({ titolo, persone, chiudi, salvato }: { titolo: string; persone: Persona[]; chiudi: () => void; salvato: () => void }) {
  const [segnati, segna] = useState<Record<string, Esito | undefined>>({});
  // La colonna c'è solo dove serve: l'elenco resta fermo mentre si segna, così le righe non saltano sotto il dito.
  const daSegnare = persone.some((p) => p.esito_demo === "da_segnare");
  const [cerca, scrivi] = useState("");
  const [mostrate, mostra] = useState(pagina);
  const trovate = cercaPersone(persone, cerca);

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
      <DialogContent className={riquadro}>
        <DialogHeader className="space-y-1 border-b p-4 pr-12 text-left sm:px-5 sm:pr-12">
          <DialogTitle>{titolo}</DialogTitle>
          <DialogDescription>{persone.length === 1 ? "1 persona" : numero(persone.length) + " persone"}, dalla più recente.</DialogDescription>
          {persone.length > 8 && <div className="flex pt-2"><Cerca label="Cerca nome, azienda o telefono" value={cerca} onChange={(v) => { scrivi(v); mostra(pagina); }} /></div>}
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          {trovate.length ? <Tabella
            titolo={titolo}
            colonne={[
              { titolo: "Persona" }, { titolo: "Azienda", largo: 160, da: daSegnare ? 1050 : 860 }, { titolo: "Telefono", largo: 145, da: daSegnare ? 760 : 640 },
              { titolo: "Provenienza", largo: 170, da: daSegnare ? 1350 : 1100 }, { titolo: "Arrivo", largo: 100, da: 520 }, { titolo: "Passo", largo: 130, da: daSegnare ? 900 : 400 },
              { titolo: "Demo", largo: daSegnare ? 110 : 165, da: daSegnare ? 640 : 760 }, ...(daSegnare ? [{ titolo: "Esito", largo: 190, da: 340 }] : []), { titolo: "Registrata", largo: 100, da: daSegnare ? 1150 : 1000 },
            ]}
            righe={trovate.slice(0, mostrate).map((p) => ({
              chiave: p.id,
              nome: nomePersona(p),
              celle: [
                <Link key="n" to={"/admin/marketing/contatti/" + p.id} className={"text-primary " + collegamento}>{nomePersona(p)}</Link>,
                p.azienda,
                p.telefono && <a key="t" href={"tel:" + p.telefono.replace(/[^\d+]/g, "")} className={collegamento}>{p.telefono}</a>,
                provenienza(p.fonte), giorno(p.arrivo), p.passo, daSegnare ? giorno(p.demo_il) : testoDemo(p),
                ...(daSegnare ? [p.esito_demo === "da_segnare" ? <SegnaEsito key="e" appuntamento={p.demo_id} stato={p.demo_stato} trattativa={p.trattativa} nome={nomePersona(p)} segnato={segnati[p.id]} salva={(e) => { segna((prima) => ({ ...prima, [p.id]: e ?? undefined })); salvato(); }} /> : testoDemo({ ...p, demo_il: null })] : []),
                p.cliente && <Azienda key="c" id={p.cliente.id} title={(p.cliente.nome ?? "") + ", " + statoAzienda(p.cliente)}>{statoAzienda(p.cliente)}</Azienda>,
              ],
            }))}
          /> : <Vuoto>Nessuna persona corrisponde alla ricerca.</Vuoto>}
          <FineElenco mostrati={mostrate} totale={trovate.length} onMore={() => mostra(mostrate + pagina)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ElencoAziende({ aziende, chiudi }: { aziende: AziendaRegistrata[]; chiudi: () => void }) {
  const titolo = "Aziende senza un contatto";
  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
      <DialogContent className={riquadro + " sm:max-w-3xl"}>
        <DialogHeader className="space-y-1 border-b p-4 pr-12 text-left sm:px-5 sm:pr-12">
          <DialogTitle>{titolo}</DialogTitle>
          <DialogDescription>Si sono registrate, ma nessun contatto ha la stessa email o lo stesso telefono: non sappiamo da dove arrivano.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          <Tabella titolo={titolo} colonne={[{ titolo: "Azienda" }, { titolo: "Registrata", largo: 120 }, { titolo: "Stato", largo: 100 }]}
            righe={aziende.map((a) => ({
              chiave: a.id, nome: a.nome ?? "Senza nome",
              celle: [<Azienda key="n" id={a.id} evidenza>{a.nome ?? "Senza nome"}</Azienda>, giorno(a.creata), statoAzienda(a)],
            }))} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
