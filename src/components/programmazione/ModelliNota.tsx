import { useState } from "react";
import { Button } from "@/components/ui/button";
import { operativa } from "@/hooks/useModalitaProgrammazione";

type Modello = { id: string; nome: string; giorno: string; versione: number };
export function ModelliNota(p: {
  company: string;
  giorno: string;
  versione: number;
  pronta: boolean;
  importa: (g: string, v: number) => Promise<unknown>;
}) {
  const [lista, set] = useState<Modello[]>([]);
  const [nome, scrivi] = useState("");
  const [errore, segnala] = useState("");
  const [attesa, attendi] = useState(false);
  const [salvando, salvaNome] = useState(false);
  const [elimina, scegli] = useState("");
  async function aggiorna(args: Record<string, unknown> = {}) {
    attendi(true);
    segnala("");
    salvaNome(!!args.p_nome);
    try {
      set(
        await operativa<Modello[]>("programmazione_modelli", {
          p_company_id: p.company,
          ...args,
        }),
      );
      if (args.p_nome) scrivi("");
      scegli("");
    } catch (e) {
      segnala(
        (e as { code?: string })?.code === "23505"
          ? "Nome già usato. Scegline un altro."
          : "Modelli non disponibili. Verifica la connessione e riprova.",
      );
    } finally {
      salvaNome(false);
      attendi(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !attesa) void aggiorna();
      }}
    >
      <summary className="cursor-pointer">Modelli personali</summary>
      <p className="mb-2 text-xs leading-5 text-slate-600">
        Salva una nota come modello. Quando lo riusi, controlla nomi, orari e
        date prima di confermare.
      </p>
      <input
        readOnly={salvando}
        aria-label="Nome del modello"
        className="w-full h-9 min-w-0 rounded-md border bg-card px-2.5 text-sm"
        maxLength={80}
        placeholder="Squadra posa serramenti"
        value={nome}
        onChange={(e) => scrivi(e.target.value)}
      />
      <fieldset
        disabled={attesa}
        aria-busy={attesa}
        className="grid gap-2 my-2"
      >
        {attesa && <span role="status">Aggiornamento modelli…</span>}
        <Button
          variant="outline"
          className="h-9 justify-self-start"
          disabled={!nome.trim() || !p.pronta || lista.length >= 50}
          onClick={() =>
            void aggiorna({
              p_nome: nome.trim(),
              p_giorno: p.giorno,
              p_versione: p.versione,
            })
          }
        >
          Salva nota come modello
        </Button>
        {lista.map((m) => (
          <div key={m.id} className="flex flex-wrap gap-2 items-center">
            <span className="break-all">{m.nome}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                attendi(true);
                try {
                  await p.importa(m.giorno, m.versione);
                } finally {
                  attendi(false);
                }
              }}
            >
              Usa modello
            </Button>
            {elimina === m.id ? (
              <>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => void aggiorna({ p_elimina: m.id })}
                >
                  Conferma eliminazione
                </Button>
                <Button size="sm" variant="ghost" onClick={() => scegli("")}>
                  Annulla
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => scegli(m.id)}>
                Elimina modello
              </Button>
            )}
          </div>
        ))}
      </fieldset>
      {errore && <p role="alert" className="py-1 text-xs text-orange-800">{errore}</p>}
    </details>
  );
}
