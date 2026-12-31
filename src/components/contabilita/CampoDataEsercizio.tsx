import { useState } from "react";
import { Input } from "@/components/ui/input";

/**
 * Una data dentro l'esercizio. Mentre si riscrive l'anno il campo passa per «0002», «0020», «0202»:
 * quei valori restano nel campo e non arrivano alla pagina, che li rifiutava e rimetteva il 31 dicembre.
 */
export function CampoDataEsercizio({ id, anno, valore, onScelta }: { id: string; anno: number; valore: string; onScelta: (data: string) => void }) {
  const [scritta, setScritta] = useState<string | null>(null);
  return <Input id={id} type="date" className="h-8 w-36 text-xs" min={`${anno}-01-01`} max={`${anno}-12-31`} value={scritta ?? valore}
    onChange={e => { setScritta(e.target.value); if (e.target.value.startsWith(`${anno}-`)) onScelta(e.target.value); }}
    onBlur={() => setScritta(null)} />;
}
