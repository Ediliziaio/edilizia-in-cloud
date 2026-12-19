/**
 * «Crea commessa» dentro il popover di «+ Intervento» (29/11/2026).
 *
 * Quando la commessa non esiste ancora, si fa qui in pochi secondi: cliente,
 * cosa si fa, dove, da quando. Il resto (fasi, importi, rate) si mette dopo
 * dalla commessa — ogni campo in più qui è un motivo per cui la creazione
 * fallisce la sera, quando si prepara il giorno dopo.
 */
import { useMemo, useState } from "react";
import { ArrowLeft, Building2, Check, Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { useCompanyCustomers, type CompanyCustomer } from "@/hooks/useCompanyCustomers";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCreaCommessaVeloce } from "@/hooks/useCreaCommessaVeloce";
import type { EsitoCommessaVeloce } from "@/lib/orders/commessaVeloce";
import type { CommessaGiorno } from "@/lib/programmazione/giornata";
import { cn } from "@/lib/utils";

function nomeCliente(c: CompanyCustomer): string {
  return c.business_name?.trim() || `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || c.email || "Cliente";
}

export function NuovaCommessaVeloce({ testo, giorno, onFatto, onIndietro, submitLabel = "Crea e aggiungi alla giornata" }: {
  /** Quello che l'utente aveva già scritto nella ricerca. */
  testo: string;
  /** Il giorno che si sta programmando: diventa l'inizio dei lavori. */
  giorno: string;
  onFatto: (c: CommessaGiorno, esito: EsitoCommessaVeloce) => void;
  onIndietro: () => void;
  submitLabel?: string;
}) {
  const companyId = useEffectiveCompanyId();
  const clienti = useCompanyCustomers(companyId);
  const { crea, fase, errori, errore } = useCreaCommessaVeloce();

  // Il testo digitato nella ricerca è quasi sempre il lavoro, non il cliente:
  // precompilarlo anche qui faceva nascere clienti chiamati «Rifacimento bagno».
  const [cercaCliente, setCercaCliente] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [clienteNome, setClienteNome] = useState<string | null>(null);
  const [descrizione, setDescrizione] = useState(testo.trim());
  const [indirizzo, setIndirizzo] = useState("");
  const [punto, setPunto] = useState<{ lat: number; lng: number } | null>(null);
  const [dal, setDal] = useState(giorno);
  const [al, setAl] = useState("");

  const lavora = fase !== "ferma";
  const trovati = useMemo(() => {
    const q = cercaCliente.trim().toLowerCase();
    const tutti = clienti.data ?? [];
    if (!q) return tutti.slice(0, 5);
    return tutti.filter((c) => nomeCliente(c).toLowerCase().includes(q)).slice(0, 5);
  }, [clienti.data, cercaCliente]);
  const esatto = trovati.some((c) => nomeCliente(c).toLowerCase() === cercaCliente.trim().toLowerCase());

  const scegli = (c: CompanyCustomer) => {
    setClienteId(c.id);
    setClienteNome(nomeCliente(c));
    setCercaCliente(nomeCliente(c));
    if (!indirizzo) setIndirizzo(c.site_address || c.address || "");
  };

  const invia = async () => {
    const r = await crea({
      clienteId,
      clienteNuovo: clienteId ? null : cercaCliente.trim() || null,
      descrizione,
      indirizzo: indirizzo.trim() || null,
      lat: punto?.lat ?? null,
      lng: punto?.lng ?? null,
      dal: dal || null,
      al: al || null,
    });
    if (r) onFatto(r.commessa, r.esito);
  };

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => { e.preventDefault(); void invia(); }}
    >
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onIndietro} aria-label="Torna alla ricerca">
          <ArrowLeft className="h-3.5 w-3.5" />
        </Button>
        <p className="text-xs font-semibold text-slate-800">Nuova commessa</p>
      </div>

      {/* Cliente */}
      <div>
        <Label htmlFor="cv-cliente" className="text-[10px] font-semibold text-slate-500">Cliente</Label>
        <Input
          id="cv-cliente" autoFocus value={cercaCliente} disabled={lavora}
          onChange={(e) => { setCercaCliente(e.target.value); setClienteId(null); setClienteNome(null); }}
          placeholder="Cerca o scrivi un nome nuovo" className="h-8 text-xs"
          aria-invalid={!!errori?.cliente}
        />
        {clienteId ? (
          <p className="mt-1 flex items-center gap-1 text-[10px] text-emerald-700">
            <Check className="h-3 w-3" aria-hidden="true" /> {clienteNome}
          </p>
        ) : (
          <>
            {trovati.length > 0 && (
              <ul className="mt-1 max-h-28 overflow-y-auto rounded-md border border-slate-100">
                {trovati.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => scegli(c)} className="flex w-full items-center gap-1.5 px-2 py-1 text-left hover:bg-slate-50">
                      <Building2 className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate text-[11px] text-slate-700">{nomeCliente(c)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {cercaCliente.trim() && !esatto && (
              <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                <UserPlus className="h-3 w-3" aria-hidden="true" /> Creo il cliente «{cercaCliente.trim()}»
              </p>
            )}
          </>
        )}
        {errori?.cliente && <p className="mt-1 text-[10px] text-rose-600">{errori.cliente}</p>}
      </div>

      {/* Lavoro */}
      <div>
        <Label htmlFor="cv-lavoro" className="text-[10px] font-semibold text-slate-500">Cosa si fa</Label>
        <Input id="cv-lavoro" value={descrizione} disabled={lavora} onChange={(e) => setDescrizione(e.target.value)}
          placeholder="Rifacimento bagno" className="h-8 text-xs" aria-invalid={!!errori?.descrizione} />
        {errori?.descrizione && <p className="mt-1 text-[10px] text-rose-600">{errori.descrizione}</p>}
      </div>

      {/* Indirizzo */}
      <div>
        <Label htmlFor="cv-indirizzo" className="text-[10px] font-semibold text-slate-500">Indirizzo del cantiere</Label>
        <CampoIndirizzo
          id="cv-indirizzo" value={indirizzo} disabled={lavora}
          onChange={(t) => { setIndirizzo(t); setPunto(null); }}
          onScegli={(i) => {
            setIndirizzo(i.testo || i.etichetta || indirizzo);
            setPunto(typeof i.lat === "number" && typeof i.lng === "number" ? { lat: i.lat, lng: i.lng } : null);
          }}
          placeholder="Via, città" className="h-8 text-xs"
        />
      </div>

      {/* Date */}
      <div className="grid grid-cols-2 gap-1.5">
        <div>
          <Label htmlFor="cv-dal" className="text-[10px] font-semibold text-slate-500">Dal</Label>
          <Input id="cv-dal" type="date" value={dal} disabled={lavora} onChange={(e) => setDal(e.target.value)} className="h-8 text-xs" />
        </div>
        <div>
          <Label htmlFor="cv-al" className="text-[10px] font-semibold text-slate-500">Al (se si sa)</Label>
          <Input id="cv-al" type="date" value={al} disabled={lavora} min={dal || undefined} onChange={(e) => setAl(e.target.value)} className="h-8 text-xs" aria-invalid={!!errori?.date} />
        </div>
      </div>
      {errori?.date && <p className="text-[10px] text-rose-600">{errori.date}</p>}
      {errore && <p role="alert" className="rounded bg-rose-50 px-2 py-1 text-[10px] text-rose-700">{errore}</p>}

      <p className="text-[10px] text-slate-400">Codice e stato li mette il sistema. Fasi, importi e rate si mettono dalla commessa.</p>
      <Button type="submit" size="sm" disabled={lavora} className={cn("h-8 w-full gap-1.5 bg-orange-500 text-xs hover:bg-orange-600")}>
        {lavora && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
        {fase === "cliente" ? "Creo il cliente…" : fase === "commessa" ? "Creo la commessa…" : submitLabel}
      </Button>
    </form>
  );
}
