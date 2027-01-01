/**
 * Cosa torna in magazzino: lo stesso elenco nel foglio «Riporta in magazzino» e dentro il rapportino.
 *
 * Tre provenienze, un gesto solo (01/01/2027). Ciò che è uscito dal magazzino: un tocco e la quantità è già l'avanzo.
 * Ciò che il fornitore ha consegnato direttamente in cantiere: lo dicono le bolle, la quantità la scrive chi lo vede.
 * Ciò che nessuno aveva registrato: si aggiunge a mano. Il limite vero lo ricontrolla il server all'invio.
 */
import { useState } from "react";
import { Check, Plus, Undo2 } from "lucide-react";
import { formatoInputQuantita, QuantitaMateriale } from "@/components/campo/QuantitaMateriale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useCampoDaRendere } from "@/hooks/campo/useCampoPrelievo";
import { useCodaCampo } from "@/hooks/campo/useCodaCampo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatoQuantitaMagazzino, quantitaPrelievo } from "@/lib/campo/magazzino";
import { chiaveLibera, idRigaReso, leggiChiaveLibera, materialiDaRiportare, type ArticoloReso, type MaterialeDaRiportare } from "@/lib/campo/resoInCoda";
import { cercaArticoli } from "@/lib/magazzino/cercaArticoli";
import { cn } from "@/lib/utils";

export type ScelteReso = Record<string, string>;
const NESSUNO: ReadonlyMap<string, number> = new Map();
/** Le bolle di un cantiere possono avere cento righe: se ne mostrano poche, il resto si cerca. */
const QUANTE_BOLLE = 6;

/** `usatiOra`: quanto se ne sta dichiarando usato nel rapportino aperto. */
// eslint-disable-next-line react-refresh/only-export-components
export function useElencoReso(companyId: string | null, userId: string | undefined, orderId: string | undefined, scelte: ScelteReso, attivo: boolean,
  usatiOra: (articolo: ArticoloReso) => number = () => 0) {
  const elenco = useCampoDaRendere(companyId ?? "", orderId ?? "", attivo);
  const coda = useCodaCampo(companyId, userId, "reso");
  const inCoda = new Map<string, number>();
  for (const voce of coda) if (voce.payload.order_id === orderId && voce.status !== "failed") {
    for (const riga of voce.payload.righe) inCoda.set(idRigaReso(riga), (inCoda.get(idRigaReso(riga)) ?? 0) + riga.quantita);
  }
  const noti = materialiDaRiportare(attivo ? elenco.data ?? [] : [], inCoda.size ? inCoda : NESSUNO, usatiOra)
    .filter(m => m.rendibile > 0 || scelte[m.chiave] !== undefined);
  const liberi = (attivo ? Object.keys(scelte) : []).flatMap((chiave): MaterialeDaRiportare[] => {
    const libero = leggiChiaveLibera(chiave);
    return libero ? [{ chiave, origine: "altro", stock_item_id: null, nome: libero.nome, unita_misura: libero.unita, magazzino: null, rendibile: Infinity, giaUsato: 0, proposto: 0 }] : [];
  });
  const materiali = [...noti, ...liberi];
  const scelti = materiali.filter(m => scelte[m.chiave] !== undefined);
  const inErrore = scelti.find(m => { const q = quantitaPrelievo(scelte[m.chiave]); return !(q > 0) || q > m.rendibile; });
  return {
    elenco, materiali, scelti, inErrore,
    righe: scelti.map(m => ({ stock_item_id: m.stock_item_id, ...(m.origine === "cantiere" ? { chiave: m.chiave } : {}), name: m.nome, unita: m.unita_misura,
      quantita: quantitaPrelievo(scelte[m.chiave]) })),
  };
}

/** Dal magazzino si propone sempre qualcosa; dalle bolle solo se si sa quanto se n'è usato. */
const quantoProposto = (m: MaterialeDaRiportare) => m.proposto > 0 ? formatoInputQuantita.format(m.proposto)
  : m.origine === "magazzino" ? formatoInputQuantita.format(Math.min(1, m.rendibile)) : "";

export function ElencoReso({ materiali, scelte, bloccato = false, onChange }: {
  materiali: MaterialeDaRiportare[];
  scelte: ScelteReso;
  bloccato?: boolean;
  onChange: (scelte: ScelteReso) => void;
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const conUnita = (m: MaterialeDaRiportare, n: number) => `${formatoQuantitaMagazzino.format(n)}${m.unita_misura ? ` ${m.unita_misura}` : ""}`;
  const dalMagazzino = materiali.filter(m => m.origine === "magazzino");
  const dalleBolle = materiali.filter(m => m.origine === "cantiere");
  const scritti = materiali.filter(m => m.origine === "altro");
  const daAggiungere = dalMagazzino.filter(m => scelte[m.chiave] === undefined && m.proposto > 0);
  const togli = (chiave: string) => onChange(Object.fromEntries(Object.entries(scelte).filter(([c]) => c !== chiave)));
  // Ciò che è già scelto resta in vista anche mentre si cerca altro.
  const trovate = new Set(cercaArticoli(dalleBolle.map(m => ({ name: m.nome, chiave: m.chiave })), cerca).slice(0, QUANTE_BOLLE).map(m => m.chiave));
  const bolleInVista = dalleBolle.filter(m => trovate.has(m.chiave) || scelte[m.chiave] !== undefined);
  const erroreDi = (m: MaterialeDaRiportare) => {
    if (!scelte[m.chiave].trim()) return undefined;
    const quantita = quantitaPrelievo(scelte[m.chiave]);
    if (!(quantita > 0)) return t("Inserisci una quantità maggiore di zero.");
    if (quantita > m.rendibile) return t("In cantiere ne restano {quantita}.", { quantita: conUnita(m, m.rendibile) });
  };
  const dettaglio = (m: MaterialeDaRiportare) => (m.origine === "magazzino" ? [
    t("Rimasti {quantita}", { quantita: conUnita(m, m.rendibile) }),
    m.giaUsato > 0 && t("{quantita} già usati, da approvare", { quantita: conUnita(m, m.giaUsato) }), m.magazzino,
  ] : m.origine === "cantiere" ? [
    t("Al massimo {quantita}", { quantita: conUnita(m, m.rendibile) }), m.giaUsato > 0 && t("{quantita} già usati", { quantita: conUnita(m, m.giaUsato) }),
  ] : []).filter(Boolean).join(" · ");

  const lista = (righe: MaterialeDaRiportare[]) => (
    <ul className="divide-y overflow-hidden rounded-xl border bg-background">
      {righe.map(m => {
        const id = m.chiave;
        const scelto = scelte[id] !== undefined;
        return (
          <li key={id} className={cn(scelto && "bg-primary/5")}>
            <button type="button" aria-pressed={scelto} aria-label={t("Riporta {nome}", { nome: m.nome })} aria-describedby={dettaglio(m) ? `avanzo-${id}` : undefined} disabled={bloccato}
              onClick={() => scelto ? togli(id) : onChange({ ...scelte, [id]: quantoProposto(m) })}
              className="flex min-h-12 w-full items-start gap-2 px-3 py-2 text-start text-sm">
              {scelto
                ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                : <span aria-hidden="true" className="mt-0.5 size-4 shrink-0 rounded border border-border" />}
              <span className="min-w-0 flex-1">
                <span className={cn("block break-words", scelto && "font-semibold text-primary")}>{m.nome}</span>
                {dettaglio(m) && <span id={`avanzo-${id}`} className="block break-words text-xs text-muted-foreground">{dettaglio(m)}</span>}
              </span>
            </button>
            {scelto && (
              <div className="px-3 pb-2">
                <QuantitaMateriale id={`reso-${id}`} articolo={{ name: m.nome, unita_misura: m.unita_misura }} valore={scelte[id]} disponibile={m.rendibile}
                  errore={erroreDi(m)} bloccata={bloccato} onChange={valore => onChange({ ...scelte, [id]: valore })} onRemove={() => togli(id)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-2">
      {dalMagazzino.length > 1 && daAggiungere.length > 0 && (
        <Button type="button" variant="outline" className="min-h-11 w-full gap-1.5 text-primary" disabled={bloccato}
          onClick={() => onChange({ ...scelte, ...Object.fromEntries(daAggiungere.map(m => [m.chiave, quantoProposto(m)])) })}>
          <Undo2 aria-hidden="true" className="size-4" />{t("Riporta tutto l’avanzo")}
        </Button>
      )}
      {dalMagazzino.length > 0 && lista(dalMagazzino)}
      {dalleBolle.length > 0 && (
        <div className="space-y-1.5">
          <p className="pt-1 text-xs font-semibold text-muted-foreground">{t("Arrivato direttamente in cantiere")}</p>
          {dalleBolle.length > QUANTE_BOLLE && (
            <Input type="search" value={cerca} onChange={e => setCerca(e.target.value)} disabled={bloccato} className="min-h-11 text-base sm:text-sm"
              aria-label={t("Cerca materiale")} placeholder={t("Cerca fra {n} materiali arrivati", { n: dalleBolle.length })} />
          )}
          {bolleInVista.length > 0 ? lista(bolleInVista) : <p role="status" className="text-xs text-muted-foreground">{t("Non c’è: aggiungilo qui sotto.")}</p>}
        </div>
      )}
      {scritti.length > 0 && lista(scritti)}
      <AltroMateriale bloccato={bloccato} onAggiungi={chiave => onChange({ ...scelte, [chiave]: scelte[chiave] ?? "" })} />
    </div>
  );
}

const UNITA = ["pz", "m", "mq", "mc", "kg", "sacchi", "l"];

/** L'avanzo che nessuna bolla racconta: si scrive cos'è, l'ufficio lo mette a posto quando lo riceve. */
function AltroMateriale({ bloccato, onAggiungi }: { bloccato: boolean; onAggiungi: (chiave: string) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [nome, setNome] = useState("");
  const [unita, setUnita] = useState("pz");
  const pronto = nome.trim().length > 1;
  const aggiungi = () => { if (pronto) { onAggiungi(chiaveLibera(nome, unita)); setNome(""); setAperto(false); } };
  if (!aperto) return (
    <Button type="button" variant="ghost" className="min-h-11 w-full justify-start gap-1.5 px-3 text-primary" disabled={bloccato} onClick={() => setAperto(true)}>
      <Plus aria-hidden="true" className="size-4" />{t("Altro materiale non in elenco")}
    </Button>
  );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Input autoFocus value={nome} maxLength={200} onChange={e => setNome(e.target.value)} aria-label={t("Nome del materiale")} placeholder={t("Cosa è avanzato?")}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); aggiungi(); } }} className="min-h-11 min-w-40 flex-1 text-base sm:text-sm" />
      <UniformSelect value={unita} onChange={e => setUnita(e.target.value)} aria-label={t("Unità")} className="min-h-11 w-24 text-base sm:text-sm">
        {UNITA.map(u => <option key={u} value={u}>{u}</option>)}
      </UniformSelect>
      <Button type="button" className="min-h-11" disabled={!pronto} onClick={aggiungi}>{t("Aggiungi")}</Button>
    </div>
  );
}
