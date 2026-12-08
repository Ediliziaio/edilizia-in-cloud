import { describe, expect, it, vi } from "vitest";
import { prepareOperationsApproval, claimOperationsApproval } from "../../../supabase/functions/_shared/operationsApprovals";
const company = "company";
const queue = "queue";
const ready = { state: "approved", proposal_id: "proposal", hash: "hash" };
const metadata = { multilevel_schema_version: 1, approval_levels_total: 2 };
const snapshot = { source: { id: "source" }, node_config: { item_id: "crea_task" } };
describe("independent multilayer worker compatibility", () => {
  it("rejects an approved receipt from an older server that does not attest ordered approval support", async () => {
    const db = { rpc: vi.fn().mockResolvedValue({ data: ready, error: null }) };
    await expect(prepareOperationsApproval(db, company, queue, 2)).rejects.toThrow();
    expect(db.rpc).toHaveBeenCalledWith("operations_approval_prepare", { p_company: company, p_queue: queue });
  });
  it.each([{ multilevel_schema_version: 2, approval_levels_total: 2 }, { multilevel_schema_version: 1, approval_levels_total: 3 }])("rejects unsupported or different approval metadata %j", attestation => {
    const db = { rpc: vi.fn().mockResolvedValue({ data: { ...ready, ...attestation }, error: null }) };
    return expect(prepareOperationsApproval(db, company, queue, 2)).rejects.toThrow();
  });
  it("accepts the exact attested sequence and retains historical single-step compatibility", async () => {
    const db = { rpc: vi.fn().mockResolvedValue({ data: { ...ready, ...metadata }, error: null }) };
    expect((await prepareOperationsApproval(db, company, queue, 2)).state).toBe("approved");
    db.rpc.mockResolvedValue({ data: ready, error: null });
    expect((await prepareOperationsApproval(db, company, queue)).state).toBe("approved");
  });
  it("does not consume an unverified claim snapshot from an older or differently configured server", async () => {
    const db = { rpc: vi.fn().mockResolvedValue({ data: { claimed: true, snapshot }, error: null }) };
    await expect(claimOperationsApproval(db, company, queue, "token", 2)).rejects.toThrow();
    db.rpc.mockResolvedValue({ data: { claimed: true, snapshot, ...metadata, approval_levels_total: 3 }, error: null });
    await expect(claimOperationsApproval(db, company, queue, "token", 2)).rejects.toThrow();
  });
  it("accepts a verified two-stage claim without passing a client approval bypass flag to the RPC", async () => {
    const db = { rpc: vi.fn().mockResolvedValue({ data: { claimed: true, snapshot, ...metadata }, error: null }) };
    expect((await claimOperationsApproval(db, company, queue, "token", 2)).claimed).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith("operations_approval_claim", { p_company: company, p_queue: queue, p_token: "token" });
  });
});
