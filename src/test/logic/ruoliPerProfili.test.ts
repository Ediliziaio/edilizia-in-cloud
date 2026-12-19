import { beforeEach, expect, it, vi } from "vitest";
import { ruoliPerProfili } from "@/lib/auth/ruoliPerProfili";

const leggi = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ in: leggi }) }) },
}));
beforeEach(() => { leggi.mockReset(); });

it("divide 843 profili senza duplicare o perdere ruoli e senza richieste parallele", async () => {
  const ids = Array.from({length:843}, (_,i) => String(i).padStart(36, "0"));
  let inCorso = 0;
  leggi.mockImplementation(async (_: string, lotto: string[]) => {
    expect(++inCorso).toBe(1);
    expect(lotto.length).toBeLessThanOrEqual(100);
    await Promise.resolve();
    inCorso--;
    return { data: lotto.flatMap(user_id => ["employee", "company_staff"].map(role => ({user_id, role}))) };
  });
  const result = await ruoliPerProfili([...ids, ids[0]]);
  expect(leggi).toHaveBeenCalledTimes(9);
  expect(result.map(r => r.user_id)).toEqual(ids.flatMap(id => [id,id]));
});
it("un diniego interrompe il lotto senza restituire un elenco parziale", async () => {
  const error = { code: "42501" };
  leggi.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({error});
  await expect(ruoliPerProfili(Array.from({length:240},(_,i)=>String(i)))).rejects.toEqual(error);
  expect(leggi).toHaveBeenCalledTimes(2);
});
it("non interroga il database se il menu viene chiuso prima della lettura", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(ruoliPerProfili(["a"],controller.signal)).rejects.toMatchObject({name:"AbortError"});
  expect(leggi).not.toHaveBeenCalled();
});
