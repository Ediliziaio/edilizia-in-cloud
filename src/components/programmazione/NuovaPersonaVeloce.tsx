import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * «Persona non in elenco»: un operaio occasionale, un aiuto per un giorno. Crea una scheda vera nel Personale
 * (stessa funzione di Manodopera e Mezzi, stesso permesso) e la mette nel cantiere scelto, così compare in
 * rapportini, timbrature, riepilogo e messaggi. Finché la scheda non è completa, la giornata lo segnala.
 */
import { useState } from "react";
import { Building2, ShieldAlert, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSalvaOperaio } from "@/hooks/useOperai";
import { MANSIONI_VELOCI, personeSimili } from "@/lib/programmazione/personaVeloce";
import type { Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";

export function NuovaPersonaVeloce({ aperto, onChiudi, persone, interventi, interventoIniziale, onMetti }: {
  aperto: boolean;
  onChiudi: () => void;
  persone: PersonaGiorno[];
  interventi: Intervento[];
  interventoIniziale?: string | null;
  /** La persona (nuova o già esistente) va messa in questo intervento; null = solo creata. */
  onMetti: (personaId: string, interventoId: string | null) => void;
}) {
  const [nome, setNome] = useState("");
  const [cognome, setCognome] = useState("");
  const [telefono, setTelefono] = useState("");
  const [mansione, setMansione] = useState<string>("Manovale");
  const [dove, setDove] = useState<string>(interventoIniziale ?? interventi[0]?.id ?? "");
  const [altraDitta, setAltraDitta] = useState(false);
  const salva = useSalvaOperaio();
  const simili = personeSimili(persone, nome, cognome, telefono);
  const pronto = nome.trim().length > 0 && cognome.trim().length > 0 && !salva.isPending;

  const crea = async () => {
    try {
      const id = await salva.mutateAsync({ id: null, dati: { nome: nome.trim(), cognome: cognome.trim(), telefono: telefono.trim() || undefined, mansione, lavora_in_cantiere: true } });
      onMetti(id, dove || null);
      toast.success(`${nome.trim()} ${cognome.trim()} aggiunto`, { description: "La scheda è da completare nel Personale: contratto, documenti di sicurezza, idoneità e formazione." });
      onChiudi();
    } catch (e) {
      toast.error("Persona non creata", { description: (e as Error).message });
    }
  };

  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5 text-orange-500" aria-hidden="true" />Persona non in elenco</DialogTitle>
          <DialogDescription>Un operaio occasionale o un aiuto per qualche giorno. Si crea la sua scheda nel Personale e lo metti subito nel cantiere.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm font-medium text-slate-700">Nome<Input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus aria-label="Nome" /></label>
            <label className="grid gap-1 text-sm font-medium text-slate-700">Cognome<Input value={cognome} onChange={(e) => setCognome(e.target.value)} aria-label="Cognome" /></label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm font-medium text-slate-700">Telefono <span className="text-xs font-normal text-slate-400">per mandargli il programma</span><Input value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" aria-label="Telefono" /></label>
            <label className="grid gap-1 text-sm font-medium text-slate-700">Mansione
              <UniformSelect value={mansione} onChange={(e) => setMansione(e.target.value)} aria-label="Mansione" className="h-10 rounded-md border border-input bg-background px-2 text-sm">
                {MANSIONI_VELOCI.map((m) => <option key={m}>{m}</option>)}
              </UniformSelect>
            </label>
          </div>
          {interventi.length > 0 && (
            <label className="grid gap-1 text-sm font-medium text-slate-700">Mettilo nel cantiere
              <UniformSelect value={dove} onChange={(e) => setDove(e.target.value)} aria-label="Cantiere" className="h-10 rounded-md border border-input bg-background px-2 text-sm">
                {interventi.map((i) => <option key={i.id} value={i.id}>{i.titolo}</option>)}
                <option value="">Per ora in nessun cantiere</option>
              </UniformSelect>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={altraDitta} onChange={(e) => setAltraDitta(e.target.checked)} className="accent-orange-500" />È di un'altra ditta
          </label>
          {altraDitta && (
            <p className="flex items-start gap-2 rounded-lg bg-violet-50 p-3 text-sm text-violet-900 ring-1 ring-violet-200">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Se lavora per un'altra impresa, mettilo come subappaltatore: la ditta tiene i suoi documenti e il cantiere risulta coperto. <Link to="/azienda/manodopera?tab=subappaltatori" className="font-medium underline">Vai ai subappaltatori</Link></span>
            </p>
          )}
          {simili.length > 0 && (
            <div className="rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200" role="status">
              <p className="text-sm font-medium text-amber-900">Forse c'è già:</p>
              <ul className="mt-1 space-y-1">
                {simili.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                    <span>{p.nome} {p.cognome}{p.mansione ? <span className="text-amber-800/70"> · {p.mansione}</span> : null}{p.telefono ? <span className="text-amber-800/70"> · {p.telefono}</span> : null}</span>
                    <Button size="sm" variant="outline" className="h-7 bg-white" onClick={() => { onMetti(p.id, dove || null); onChiudi(); }}>Usa questa</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="flex items-start gap-2 text-xs text-slate-500"><ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />Finché non completi la scheda (contratto, documenti di sicurezza, idoneità, formazione) la giornata mostra l'avviso.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onChiudi}>Annulla</Button>
          <Button disabled={!pronto} onClick={() => void crea()} className="bg-orange-500 hover:bg-orange-600">{salva.isPending ? "Creo…" : simili.length ? "Crea comunque" : "Crea e metti nel cantiere"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
