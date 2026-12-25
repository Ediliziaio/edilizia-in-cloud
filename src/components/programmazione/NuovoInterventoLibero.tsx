/**
 * Un intervento che non è un cantiere (29/11/2026): assistenza, ritiro in
 * magazzino, acquisto, sopralluogo, o qualunque altra cosa da fare quel
 * giorno.
 *
 * Prima i quattro pulsanti del popover creavano solo un titolo: «Acquisto
 * materiale» e basta, senza dove e senza quando, da rimettere a posto scheda
 * per scheda. Qui si dice tutto in una volta — dove si va (con le coordinate,
 * così compare sulla mappa e prende il meteo), a che ora, e cosa sapere.
 */
import { useState } from "react";
import { ArrowLeft, MapPin, Package, ShoppingCart, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { ContatoreTesto } from "@/components/programmazione/ContatoreTesto";
import { MAX_NOTA, MAX_TITOLO } from "@/lib/programmazione/limitiTesto";
import type { Intervento, TipoIntervento } from "@/lib/programmazione/giornata";
import { cn } from "@/lib/utils";

/** Quello che si sceglie qui; «commissione» copre ritiri e acquisti. */
export type GenereLibero = "ritiro" | "acquisto" | "assistenza" | "sopralluogo" | "altro";

const GENERI: { chiave: GenereLibero; nome: string; tipo: TipoIntervento; predefinito: string; Icona: typeof Package }[] = [
  { chiave: "ritiro", nome: "Ritiro in magazzino", tipo: "commissione", predefinito: "Ritiro merce in magazzino", Icona: Package },
  { chiave: "acquisto", nome: "Acquisto", tipo: "commissione", predefinito: "Acquisto materiale", Icona: ShoppingCart },
  { chiave: "assistenza", nome: "Assistenza o manutenzione", tipo: "manutenzione", predefinito: "Assistenza", Icona: Wrench },
  { chiave: "sopralluogo", nome: "Sopralluogo", tipo: "sopralluogo", predefinito: "Sopralluogo", Icona: MapPin },
  { chiave: "altro", nome: "Altro", tipo: "altro", predefinito: "Da fare", Icona: MapPin },
];

function genereDi(chiave: GenereLibero) {
  return GENERI.find((g) => g.chiave === chiave) ?? GENERI[GENERI.length - 1];
}

export function NuovoInterventoLibero({ genere: genereIniziale, testo, onAggiungi, onIndietro, submitLabel = "Aggiungi alla giornata" }: {
  genere: GenereLibero;
  /** Quello che l'utente aveva già scritto nella ricerca. */
  testo: string;
  onAggiungi: (tipo: TipoIntervento, titolo: string, extra: Partial<Intervento>) => void;
  onIndietro: () => void;
  /** Nel percorso guidato prepara il riepilogo, senza inserire ancora nulla. */
  submitLabel?: string;
}) {
  const [genere, setGenere] = useState<GenereLibero>(genereIniziale);
  const scelto = genereDi(genere);
  const [titolo, setTitolo] = useState(testo.trim());
  const [indirizzo, setIndirizzo] = useState("");
  const [punto, setPunto] = useState<{ lat: number; lng: number } | null>(null);
  const [inizio, setInizio] = useState("");
  const [fine, setFine] = useState("");
  const [momento, setMomento] = useState<"prima" | "dopo" | null>(null);
  const [note, setNote] = useState("");
  const [servono, setServono] = useState("");

  const invia = () => {
    onAggiungi(scelto.tipo, titolo.trim() || scelto.predefinito, {
      indirizzo: indirizzo.trim() || null,
      punto: punto ?? null,
      inizio: inizio || null,
      fine: inizio && fine ? fine : null,
      momento: inizio ? null : momento,
      note: note.trim() || null,
      servono: servono ? Number(servono) : null,
    });
  };

  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); invia(); }}>
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={onIndietro} aria-label="Torna alla scelta">
          <ArrowLeft className="h-3.5 w-3.5" />
        </Button>
        <p className="text-xs font-semibold text-slate-800">Nuovo intervento</p>
      </div>

      <div>
        <p className="mb-1 text-[10px] font-semibold text-slate-500">Che cos'è</p>
        <div className="grid grid-cols-2 gap-1">
          {GENERI.map((g) => (
            <button key={g.chiave} type="button" onClick={() => setGenere(g.chiave)}
              aria-pressed={genere === g.chiave}
              className={cn("flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] leading-tight",
                genere === g.chiave ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 font-semibold" : "bg-slate-50 text-slate-700 hover:bg-orange-50",
                g.chiave === "altro" && "col-span-2 justify-center")}>
              <g.Icona className="h-3 w-3 shrink-0" aria-hidden="true" /> {g.nome}
            </button>
          ))}
        </div>
      </div>

      <div>
        <Label htmlFor="il-titolo" className="text-[10px] font-semibold text-slate-500">Cosa fare</Label>
        <Input id="il-titolo" autoFocus value={titolo} onChange={(e) => setTitolo(e.target.value)}
          placeholder={scelto.predefinito} className="h-8 text-xs" />
        <ContatoreTesto testo={titolo} max={MAX_TITOLO} />
      </div>

      <div>
        <Label htmlFor="il-dove" className="text-[10px] font-semibold text-slate-500">Dove si va</Label>
        <CampoIndirizzo
          id="il-dove" value={indirizzo}
          onChange={(t) => { setIndirizzo(t); setPunto(null); }}
          onScegli={(i) => {
            setIndirizzo(i.testo || i.etichetta || indirizzo);
            setPunto(typeof i.lat === "number" && typeof i.lng === "number" ? { lat: i.lat, lng: i.lng } : null);
          }}
          placeholder="Magazzino, fornitore, via…" className="h-8 text-xs"
        />
      </div>

      <div>
        <p className="mb-1 text-[10px] font-semibold text-slate-500">Quando</p>
        <div className="grid grid-cols-3 gap-1">
          {([["prima", "Prima del cantiere"], [null, "In giornata"], ["dopo", "Dopo il cantiere"]] as const).map(([m, etichetta]) => (
            <button key={etichetta} type="button" onClick={() => { setMomento(m); setInizio(""); setFine(""); }}
              aria-pressed={!inizio && momento === m}
              className={cn("rounded px-1 py-1 text-[10px] leading-tight",
                !inizio && momento === m ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 font-semibold" : "bg-slate-50 text-slate-700 hover:bg-orange-50")}>
              {etichetta}
            </button>
          ))}
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <Input aria-label="Ora d'inizio" type="time" value={inizio} onChange={(e) => { setInizio(e.target.value); if (e.target.value) setMomento(null); }} className="h-8 text-xs" />
          <span className="text-[10px] text-slate-400">→</span>
          <Input aria-label="Ora di fine" type="time" value={fine} disabled={!inizio} onChange={(e) => setFine(e.target.value)} className="h-8 text-xs" />
        </div>
        <p className="mt-0.5 text-[10px] text-slate-400">«Dopo il cantiere»: passare in magazzino stasera. Non si scontra con la giornata in cantiere.</p>
      </div>

      <div className="grid grid-cols-[1fr_7rem] gap-1.5">
        <div>
          <Label htmlFor="il-note" className="text-[10px] font-semibold text-slate-500">Cosa sapere</Label>
          <Textarea id="il-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Chiedere di Luca, bancale 3…" className="min-h-0 resize-none text-xs" />
          <ContatoreTesto testo={note} max={MAX_NOTA} />
        </div>
        <div>
          <Label htmlFor="il-servono" className="text-xs font-semibold text-slate-500">Persone necessarie</Label>
          <Input id="il-servono" type="number" min={1} max={20} value={servono} onChange={(e) => setServono(e.target.value)}
            placeholder="—" className="h-8 text-xs" />
        </div>
      </div>

      <Button type="submit" size="sm" className="min-h-10 w-full gap-1.5">
        {submitLabel}
      </Button>
    </form>
  );
}
