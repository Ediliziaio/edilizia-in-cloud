// @vitest-environment node
import { expect, it, vi } from "vitest";
import { operazioneProspetto } from "../../../supabase/functions/planimetria-genera/operazioneProspetto";

it.each([200, 422])("una sola lettura e un solo eventuale rimborso, stato %i", async status => {
  const registro = new Map<string, { hash: unknown; result?: unknown }>();
  const db = { rpc: async (name: string, args: Record<string, unknown>) => {
    const key = String(args.p_key);
    const r = registro.get(key);
    if (name === "ai_provider_request_finish") {
      r!.result = args.p_result;
      return { data: true };
    }
    if (!r) {
      registro.set(key, { hash: args.p_input_hash });
      return { data: { state: "claimed" } };
    }
    return { data: { state: r.hash !== args.p_input_hash ? "request_conflict" : r.result ? "completed" : "in_progress", result: r.result } };
  } };
  let sblocca!: () => void;
  const attesa = new Promise<void>(ok => { sblocca = ok; });
  const rimborso = vi.fn();
  const esegui = vi.fn(async () => {
    await attesa;
    if (status === 422) rimborso();
    return Response.json({ success: status === 200 }, { status });
  });
  const leggi = (foto = "abc", id = "1") => operazioneProspetto(db, "azienda", "tecnico", id, foto, esegui);
  const prima = leggi();
  await vi.waitFor(() => expect(esegui).toHaveBeenCalledOnce());
  await expect(leggi()).rejects.toMatchObject({ code: "in_progress" });
  sblocca();
  const esito = await prima;
  expect(esito.status).toBe(status);
  expect(await leggi()).toEqual(esito);
  await expect(leggi("altra")).rejects.toMatchObject({ code: "request_conflict" });
  expect(esegui).toHaveBeenCalledOnce();
  expect(rimborso).toHaveBeenCalledTimes(status === 422 ? 1 : 0);
  await leggi("abc", "2");
  expect(esegui).toHaveBeenCalledTimes(2);
});
