import { useState } from "react";
import { useModalita } from "@/hooks/useModalitaProgrammazione";
import { Button } from "@/components/ui/button";

export default function AliasNota({
  company,
  testo,
  nomi,
}: {
  company: string;
  testo: string;
  nomi: string[];
}) {
  const { read, save, company: attiva } = useModalita();
  const [breve, cambia] = useState("");
  const [nome, scegli] = useState("");
  const cfg = read.data;
  if (!cfg?.admin || company !== attiva || !cfg.attiva) return null;
  const k = breve.trim().toLowerCase();
  const duplicato = cfg.alias
    ?.split("\n")
    .some((l) => l.split("=")[0].trim().toLowerCase() === k);
  const nuovo = [cfg.alias, breve.trim() + " = " + nome]
    .filter(Boolean)
    .join("\n");
  const candidati = nomi.filter(
    (x, i) =>
      x &&
      nomi.indexOf(x) === i &&
      nomi.lastIndexOf(x) === i &&
      !/[=\n]/.test(x),
  );
  return (
    <details>
      <summary className="cursor-pointer">
        Ricorda un soprannome per l’azienda
      </summary>
      <p className="mb-2 text-xs leading-5 text-slate-600">
        Scegli un nome presente nella nota e la corrispondenza corretta. Tutti i
        pianificatori dell’azienda potranno usarla.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className="h-9 min-w-0 rounded-md border bg-card px-2.5 text-sm"
          aria-label="Soprannome nella nota"
          value={breve}
          onChange={(e) => cambia(e.target.value)}
          placeholder="Es. Ale"
          maxLength={70}
        />
        <select
          aria-label="Nome da associare"
          className="h-9 min-w-0 rounded-md border bg-card px-2.5 text-sm"
          value={nome}
          onChange={(e) => scegli(e.target.value)}
        >
          <option value="">Scegli nome o mezzo</option>
          {candidati.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>
      {duplicato && <p role="alert" className="py-1 text-xs text-orange-800">Già presente nel dizionario aziendale.</p>}
      <Button
        className="mt-2"
        variant="outline"
        disabled={
          save.isPending ||
          !candidati.includes(nome) ||
          k.length < 2 ||
          k.includes("=") ||
          !testo.toLowerCase().includes(k) ||
          duplicato ||
          nuovo.length > 4000
        }
        onClick={() =>
          save.mutate(
            { ...cfg, alias: nuovo },
            {
              onSuccess: () => {
                cambia("");
                scegli("");
              },
            },
          )
        }
      >
        Salva nel dizionario
      </Button>
    </details>
  );
}
