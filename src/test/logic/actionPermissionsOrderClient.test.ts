import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeAuthorizedOrderStatus,
  createAuthorizedOrder,
  saveAuthorizedOrder,
} from "@/lib/authorization/orders";
const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: m }));
const A = "a0000000-0000-4000-8000-000000000001",
  O = "ff210000-0000-4000-8000-000000000001";
const input = () => ({
  companyId: A,
  orderId: O,
  version: 3,
  patch: { internal_notes: "Draft" },
});

describe("bounded native order creation client", () => {
  const createInput = () => ({
    companyId: A,
    data: { company_id: A, description: "Draft", sede_id: null },
    items: [],
    installments: [],
  });
  const acknowledgement = () => ({
    company_id: A,
    order_id: O,
    version: 1,
    success: true,
  });
  it("sends the initial data once and accepts only the confirmed native creation", async () => {
    respond(acknowledgement());
    expect(await createAuthorizedOrder(createInput())).toEqual({
      id: O,
      version: 1,
      success: true,
    });
    expect(m.rpc).toHaveBeenCalledWith("authorization_order_create", {
      _company: A,
      _data: createInput().data,
      _items: [],
      _installments: [],
      _salesperson: null,
    });
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.from).not.toHaveBeenCalled();
  });
  it.each([
    { ...acknowledgement(), company_id: O },
    { ...acknowledgement(), order_id: "bad" },
    { ...acknowledgement(), version: null },
    { ...acknowledgement(), success: false },
    { ...acknowledgement(), total_amount: 100 },
  ])(
    "rejects an incomplete or excessive creation receipt: %j",
    async (data) => {
      respond(data);
      await expect(createAuthorizedOrder(createInput())).rejects.toThrow(
        /creazione/,
      );
      expect(m.rpc).toHaveBeenCalledOnce();
      expect(m.from).not.toHaveBeenCalled();
    },
  );
  it("keeps server denials and conflicts without a weaker fallback", async () => {
    const error = { code: "42501", message: "Denied" };
    respond(null, error);
    await expect(createAuthorizedOrder(createInput())).rejects.toBe(error);
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.from).not.toHaveBeenCalled();
  });
  it("refuses mismatched company data before sending", async () => {
    await expect(
      createAuthorizedOrder({ ...createInput(), data: { company_id: O } }),
    ).rejects.toThrow(/creazione/);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("bounded order status client", () => {
  const statusId = "ff230000-0000-4000-8000-000000000002";
  const statusInput = () => ({
    companyId: A,
    orderId: O,
    statusId,
    version: 3,
  });
  const statusReceipt = () => ({
    company_id: A,
    order_id: O,
    version: 4,
    status_id: statusId,
  });
  it("uses the loaded version and accepts only a matching status acknowledgement", async () => {
    respond(statusReceipt());
    expect(await changeAuthorizedOrderStatus(statusInput())).toEqual({
      version: 4,
      statusId,
    });
    expect(m.rpc).toHaveBeenCalledWith("authorization_order_status", {
      _company: A,
      _order: O,
      _status: statusId,
      _expected_version: 3,
    });
  });
  it("loads a minimal verified version when the list does not carry one", async () => {
    m.rpc.mockReturnValueOnce({
      abortSignal: vi.fn().mockResolvedValue({
        data: { ...statusReceipt(), version: 7 },
        error: null,
      }),
    });
    respond({ ...statusReceipt(), version: 8 });
    await changeAuthorizedOrderStatus({ ...statusInput(), version: undefined });
    expect(m.rpc).toHaveBeenNthCalledWith(
      1,
      "authorization_order_status_context",
      { _company: A, _order: O },
    );
    expect(m.rpc).toHaveBeenNthCalledWith(2, "authorization_order_status", {
      _company: A,
      _order: O,
      _status: statusId,
      _expected_version: 7,
    });
  });
  it("does not write after a denied context request", async () => {
    const error = { code: "42501" };
    respond(null, error);
    await expect(
      changeAuthorizedOrderStatus({ ...statusInput(), version: undefined }),
    ).rejects.toBe(error);
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.from).not.toHaveBeenCalled();
  });
  it.each([
    { ...statusReceipt(), status_id: O },
    { ...statusReceipt(), company_id: "other" },
    { ...statusReceipt(), internal_notes: "hidden" },
    { ...statusReceipt(), version: null },
  ])("rejects unrelated fields, status or company", async (data) => {
    respond(data);
    await expect(changeAuthorizedOrderStatus(statusInput())).rejects.toThrow(
      /non ha confermato/,
    );
  });
});
const receipt = () => ({
  company_id: A,
  order_id: O,
  version: 4,
  result: {
    commessa: O,
    rate: 0,
    bonus: 0,
    voci_inserite: 0,
    voci_aggiornate: 0,
    voci_rimosse: 0,
    movimenti_magazzino: 0,
  },
});
const respond = (data: unknown, error: unknown = null) =>
  m.rpc.mockReturnValue({
    abortSignal: vi.fn().mockResolvedValue({ data, error }),
  });
beforeEach(() => {
  vi.clearAllMocks();
  respond(receipt());
});
describe("bounded native order save client", () => {
  it("preserves absent installments, items and commissions with null and checks the receipt", async () => {
    expect(await saveAuthorizedOrder(input())).toEqual({ version: 4 });
    expect(m.rpc).toHaveBeenCalledWith("authorization_order_save", {
      _company: A,
      _order: O,
      _expected_version: 3,
      _patch: { internal_notes: "Draft" },
      _rates: null,
      _bonus: null,
      _items: null,
      _salesperson: null,
    });
  });
  it.each([undefined, null, -1, 1.2, NaN])(
    "rejects invalid versions before any server request: %s",
    async (version) => {
      await expect(
        saveAuthorizedOrder({ ...input(), version: version as number }),
      ).rejects.toThrow(/non ha confermato/);
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );
  it.each([
    { ...receipt(), company_id: "other" },
    { ...receipt(), order_id: "other" },
    { ...receipt(), version: null },
    { ...receipt(), actor: "forged" },
    { ...receipt(), result: { ...receipt().result, rate: -1 } },
    { ...receipt(), result: { ...receipt().result, private_notes: "hidden" } },
  ])("rejects mismatched and overbroad receipts", async (data) => {
    respond(data);
    await expect(saveAuthorizedOrder(input())).rejects.toThrow(
      /non ha confermato/,
    );
  });
  it.each(["42501", "PT409", "22023"])(
    "keeps %s failures without a broad legacy fallback",
    async (code) => {
      const error = { code, message: "Native rejection" };
      respond(null, error);
      await expect(saveAuthorizedOrder(input())).rejects.toBe(error);
      expect(m.rpc).toHaveBeenCalledOnce();
      expect(m.from).not.toHaveBeenCalled();
    },
  );
});
