import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MutationCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ATTESA_AVVISO_MS, avvisaScritturaFallita } from "@/lib/avvisoScritturaFallita";

const GENERICO = "Operazione non riuscita. Riprova tra poco.";
const errori = (da: number) => toast.getHistory().slice(da).filter((t) => "type" in t && t.type === "error").map((t) => ("title" in t ? t.title : undefined));

/** Una mutation vera, con la stessa cache dell'app: l'ordine degli `onError` è quello della libreria. */
async function fallisce(opzioni: { onError?: () => void; dopo?: () => void }) {
  const da = toast.getHistory().length;
  const client = new QueryClient({ mutationCache: new MutationCache({ onError: (e) => avvisaScritturaFallita(e) }) });
  await client.getMutationCache().build(client, { mutationFn: async () => { throw { code: "22023", message: "Conferma prima la liquidazione" }; }, onError: opzioni.onError })
    .execute(undefined).catch(() => opzioni.dopo?.());
  await vi.advanceTimersByTimeAsync(ATTESA_AVVISO_MS + 10);
  return errori(da);
}

describe("una scrittura fallita dà un avviso solo", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("chi spiega l'errore nel suo onError non riceve anche il generico", async () => {
    expect(await fallisce({ onError: () => { toast.error("Conferma prima la liquidazione"); } })).toEqual(["Conferma prima la liquidazione"]);
  });
  it("vale anche per chi aspetta la risposta e la spiega nel catch", async () => {
    expect(await fallisce({ dopo: () => { toast.error("Conferma prima la liquidazione"); } })).toEqual(["Conferma prima la liquidazione"]);
  });
  it("un avviso già aperto che diventa errore conta come spiegazione", async () => {
    const id = toast.loading("Salvataggio…");
    const da = toast.getHistory().length;
    expect(await fallisce({ onError: () => { toast.error("Non salvato", { id }); } })).toEqual([]);
    expect(toast.getHistory().slice(0, da).some((t) => "title" in t && t.title === "Non salvato")).toBe(true);
  });
  it("se nessuno dice niente, esce il generico", async () => {
    expect(await fallisce({})).toEqual([GENERICO]);
  });
  it("un avviso verde nel frattempo non è una spiegazione", async () => {
    expect(await fallisce({ onError: () => { toast.success("Altra cosa salvata"); } })).toEqual([GENERICO]);
  });
});
