/** Scadenze raggruppate per data e titolo, con dentro i clienti: stato, incaricato e nota si cambiano sul posto. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, MessageSquareText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAzioneStudio, type useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { eAperta, perServer, raggruppaScadenze, STATI_SCADENZA, type VoceScadenzario } from "@/lib/commercialista/scadenzarioStudio";
import { formatCurrency } from "@/lib/formatters";
import { dataBreve } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";
import { Scelta } from "./comuni";

type Colleghi = ReturnType<typeof useStudioColleghi>;
export interface SceltaVoci { scelte: ReadonlySet<string>; cambia: (chiavi: string[], dentro: boolean) => void }

function Quando({ data, oggi, aperta }: { data: string; oggi: string; aperta: boolean }) {
  if (!aperta || data > oggi) return null;
  return data < oggi ? <span className="text-xs font-medium text-red-700 dark:text-red-300">Data passata, da chiudere</span> : <span className="text-xs font-medium text-amber-800 dark:text-amber-300">Oggi</span>;
}

function RigaVoce({ v, colleghi, oggi, mostraCliente, selezione }: { v: VoceScadenzario; colleghi: Colleghi; oggi: string; mostraCliente: boolean; selezione?: SceltaVoci }) {
  const segna = useAzioneStudio("studio_segna_scadenze"), elimina = useAzioneStudio("studio_elimina_attivita");
  const confirm = useConfirm();
  const [nota, setNota] = useState<string | null>(null);
  const cambia = (cambi: Record<string, unknown>) => segna.mutateAsync({ p_voci: [perServer(v)], p_cambi: cambi });
  const chi = `${v.titolo}, ${v.cliente}`, fermo = !colleghi.puoScrivere || segna.isPending;
  const uscito = v.assegnata_a && !colleghi.incaricabili.some((c) => c.user_id === v.assegnata_a);
  const responsabile = v.assegnata_a === null && v.incaricato ? colleghi.colleghi.find((c) => c.user_id === v.incaricato)?.nome : undefined;
  return (
    <li className="break-inside-avoid px-3 py-2 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {selezione && colleghi.puoScrivere && <input type="checkbox" aria-label={`Scegli ${chi}`} checked={selezione.scelte.has(v.k)} onChange={(e) => selezione.cambia([v.k], e.target.checked)} className="size-4 shrink-0 print:hidden" />}
        <div className="min-w-0 flex-[1_1_11rem]">
          <p className={cn("break-words text-sm", !eAperta(v) && "text-muted-foreground")}>
            {mostraCliente ? <Link className="font-medium hover:underline" to={`/commercialista/clienti/${v.company_id}`}>{v.cliente}</Link> : <><span className="tabular-nums text-muted-foreground">{dataBreve(v.scadenza)}</span> <span className="font-medium">{v.titolo}</span></>}
            {v.importo !== null && <span className="tabular-nums"> · {formatCurrency(v.importo)}</span>}
            {!mostraCliente && <> <Quando data={v.scadenza} oggi={oggi} aperta={eAperta(v)} /></>}
          </p>
          {(v.nota || v.superata || v.chiusa_da || v.statoDaAzienda) && <p className="break-words text-xs text-muted-foreground">{[
            v.statoDaAzienda && "Già segnata nel gestionale dell’azienda",
            !v.statoDaAzienda && v.chiusa_da && !eAperta(v) && `Segnata da ${v.chiusa_da}${v.chiusa_il ? ` il ${dataBreve(v.chiusa_il)}` : ""}`,
            v.superata && "Non risulta più nel calendario dell’azienda", v.nota,
          ].filter(Boolean).join(" · ")}</p>}
        </div>
        <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto sm:gap-1.5">
          <Scelta aria-label={`Incaricato: ${chi}`} disabled={fermo} value={v.assegnata_a ?? ""} onChange={(e) => void cambia({ assegnata_a: e.target.value || null }).catch(() => {})} className="h-8 w-36 flex-1 text-xs sm:flex-none">
            <option value="">{responsabile ?? "Nessun incaricato"}</option>
            {uscito && <option value={v.assegnata_a!}>Persona uscita</option>}
            {colleghi.incaricabili.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
          </Scelta>
          <Scelta aria-label={`Stato: ${chi}`} disabled={fermo || v.statoDaAzienda} value={v.stato} onChange={(e) => void cambia({ stato: e.target.value }).catch(() => {})} className="h-8 w-28 flex-1 text-xs sm:flex-none">
            {STATI_SCADENZA.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Scelta>
          {colleghi.puoScrivere && <>
            {eAperta(v) && <Button size="icon" variant="outline" className="size-8 shrink-0 print:hidden" aria-label={`Segna fatta: ${chi}`} title="Segna fatta" disabled={fermo} onClick={() => void cambia({ stato: "fatto" }).catch(() => {})}><Check aria-hidden="true" className="size-4" /></Button>}
            <Button size="icon" variant="ghost" className="size-8 shrink-0 print:hidden" aria-label={`Nota: ${chi}`} title="Nota" aria-expanded={nota !== null} onClick={() => setNota(nota === null ? v.nota ?? "" : null)}><MessageSquareText aria-hidden="true" className="size-4" /></Button>
            {v.tipo === "attivita" && v.id && <Button size="icon" variant="ghost" className="size-8 shrink-0 print:hidden" aria-label={`Elimina: ${chi}`} title="Elimina" disabled={elimina.isPending} onClick={async () => {
              if (await confirm({ title: "Eliminare questa attività?", description: `${v.titolo} · ${v.cliente} · ${dataBreve(v.scadenza)}`, confirmLabel: "Elimina", variant: "destructive" })) elimina.mutate({ p_id: v.id });
            }}><Trash2 aria-hidden="true" className="size-4" /></Button>}
          </>}
        </div>
      </div>
      {nota !== null && (
        <form className="mt-2 flex gap-2 print:hidden" onSubmit={(e) => { e.preventDefault(); void cambia({ nota }).then(() => setNota(null), () => {}); }}>
          <Input autoFocus aria-label={`Testo della nota: ${chi}`} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} className="h-9" placeholder="Nota interna dello studio" />
          <Button size="sm" className="h-9" disabled={segna.isPending}>Salva</Button>
        </form>
      )}
    </li>
  );
}

export function ElencoScadenze({ voci, colleghi, oggi, mostraCliente = true, selezione }: { voci: VoceScadenzario[]; colleghi: Colleghi; oggi: string; mostraCliente?: boolean; selezione?: SceltaVoci }) {
  // Nella scheda di un cliente la data sta sulla riga: un'intestazione per ogni voce occuperebbe il doppio.
  if (!mostraCliente) return <ul className="divide-y">{voci.map((v) => <RigaVoce key={v.k} v={v} colleghi={colleghi} oggi={oggi} mostraCliente={false} />)}</ul>;
  return (
    <ul className="divide-y">
      {raggruppaScadenze(voci).map((g) => {
        const tutte = g.voci.every((v) => selezione?.scelte.has(v.k)), aperta = g.voci.some(eAperta);
        return (
          <li key={g.k}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/50 px-3 py-2 sm:px-4">
              {selezione && colleghi.puoScrivere && <input type="checkbox" aria-label={`Scegli tutti i clienti: ${g.titolo}, ${dataBreve(g.data)}`} checked={tutte} onChange={(e) => selezione.cambia(g.voci.map((v) => v.k), e.target.checked)} className="size-4 shrink-0 print:hidden" />}
              <h3 className="min-w-0 max-w-[calc(100%-2rem)] break-words text-sm font-semibold"><span className="tabular-nums">{dataBreve(g.data)}</span> · {g.titolo}</h3>
              <Quando data={g.data} oggi={oggi} aperta={aperta} />
              <span className="ml-auto text-xs text-muted-foreground">{g.voci.length} {g.voci.length === 1 ? "cliente" : "clienti"}</span>
            </div>
            <ul className="divide-y divide-border/60">{g.voci.map((v) => <RigaVoce key={v.k} v={v} colleghi={colleghi} oggi={oggi} mostraCliente selezione={selezione} />)}</ul>
          </li>
        );
      })}
    </ul>
  );
}

