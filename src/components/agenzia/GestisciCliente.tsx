/** Scegli un cliente e apri i suoi strumenti: si lavora dentro la sua azienda, coi permessi che ha dato. */
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { Loader2, Plus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { STRUMENTI, aziendeGestibili, clienteDaIndirizzo } from "@/lib/agenzia/strumenti";

export function GestisciCliente({ onAperto }: { onAperto?: () => void }) {
  const { multiCompanyAccesses } = useAuth();
  const { pathname, search } = useLocation();
  const { apri, inApertura } = useApriCliente();
  const [scelta, setScelta] = useState({ id: "", guardando: "" });
  const aziende = aziendeGestibili(multiCompanyAccesses);
  const guardato = clienteDaIndirizzo(pathname, search) ?? "";
  // Passando a guardare un altro cliente si gestisce quello: una scelta fatta prima non deve restare.
  const cliente = (guardato && scelta.guardando !== guardato ? [guardato, scelta.id] : [scelta.id, guardato]).map((id) => aziende.find((a) => a.id === id)).find(Boolean) ?? (aziende.length === 1 ? aziende[0] : undefined);
  if (aziende.length === 0) return null;
  return (
    <section aria-label="Gestisci un cliente" className="border-t border-white/10 p-3">
      <label className="block px-1 text-xs font-medium text-white/60" htmlFor={`gestisci-${onAperto ? "menu" : "barra"}`}>Lavora nel cliente</label>
      <select id={`gestisci-${onAperto ? "menu" : "barra"}`} value={cliente?.id ?? ""} onChange={(e) => setScelta({ id: e.target.value, guardando: guardato })}
        className="mt-1 h-10 w-full min-w-0 rounded-md border border-white/20 bg-[#101d30] px-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
        <option value="">Scegli il cliente…</option>
        {aziende.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
      </select>
      {cliente ? STRUMENTI.map((g) => (
        <div key={g.gruppo} role="group" aria-label={g.gruppo} className="mt-3">
          <p className="px-1 pb-1 text-xs font-medium text-white/60">{g.gruppo}</p>
          {g.voci.map((v) => (
            <button key={v.nome} type="button" disabled={inApertura !== null} onClick={() => void apri(cliente.id, v.pagina).then(onAperto)}
              className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 disabled:opacity-60 lg:min-h-8">
              {g.gruppo === "Crea" && <Plus aria-hidden="true" className="size-3.5 shrink-0" />}<span className="min-w-0 flex-1 truncate">{v.nome}</span>
            </button>
          ))}
        </div>
      )) : <p className="mt-2 px-1 text-xs text-white/60">Contatti, campagne, email e automazioni si aprono nella sua azienda.</p>}
      {inApertura && <p role="status" className="mt-2 flex items-center gap-2 px-1 text-xs text-white/70"><Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> Apro {cliente?.nome}…</p>}
    </section>
  );
}
