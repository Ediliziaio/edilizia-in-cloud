// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const core = vi.hoisted(() => ({
  dispatch: vi.fn<(...args: any[]) => Promise<void>>(),
  maintain: vi.fn(async () => ({})), reconcile: vi.fn(async () => ({})),
  handler: vi.fn(), payload: vi.fn(async (_admin: any, job: any) => ({ action: 'send_text', company_id: job.company_id })),
}));
vi.mock('../../../supabase/functions/_shared/companyOpenWaQueue.ts', () => ({ dispatchCompanyOpenWaQueue: core.dispatch }));
vi.mock('../../../supabase/functions/_shared/companyOpenWaOperations.ts', () => ({ maintainCompanyOpenWa: core.maintain }));
vi.mock('../../../supabase/functions/_shared/companyOpenWaReconcile.ts', () => ({ reconcileCompanyOpenWa: core.reconcile }));
vi.mock('../../../supabase/functions/_shared/companyOpenWaHandler.ts', () => ({ createCompanyOpenWaHandler: core.handler }));
vi.mock('../../../supabase/functions/_shared/companyOpenWaQueueMedia.ts', () => ({ companyOpenWaQueuePayload: core.payload }));
import { startLocalWorkers, type LocalWorkerContext } from '../../../dev/company-openwa-local/workers';
const company = 'company-a', actor = 'actor-a';
const job = { id: 'job-a', company_id: company, actor_id: actor };
let stop: (() => void) | undefined;
function fixture() {
  const ready = [{ company_id: company, actor_id: actor }];
  const companyResult: { data: { id: string; status: string } | null; error: Error | null } = { data: { id: company, status: 'active' }, error: null };
  const getUser = vi.fn<() => Promise<{ data: { user: { id: string } | null }; error: Error | null }>>(async () => ({ data: { user: { id: actor } }, error: null }));
  const reader = { auth: { getUser }, from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => companyResult }) }) })) };
  const hybrid = { from: vi.fn(() => 'hybrid-query'), rpc: vi.fn(async () => ({ data: true, error: null })), auth: { admin: { marker: 'hybrid-auth' } }, storage: { marker: 'hybrid-storage' } };
  const ctx: LocalWorkerContext = { admin: hybrid, reader, userId: actor, verifiedAt: Date.now() };
  const contexts = new Map([[company + '|' + actor, ctx]]);
  let current = ready;
  const tx = { query: vi.fn(async (sql: string) => sql.includes('claim_jobs') ? { rows: [{ jobs: [job] }] } : { rows: current }) };
  const db = { query: vi.fn(async (sql: string) => ({ rows: sql.startsWith('SELECT') ? ready : [] })), transaction: vi.fn(async (work: (t: any) => Promise<any>) => work(tx)) };
  const local = { marker: 'local-maintenance-admin' };
  const remote = vi.fn(async () => ({ ok: true, status: 200, json: {}, text: '{}' }));
  const webhook = async () => ({ url: 'http://localhost:8799/hook', secret: 'private-test-secret' });
  return { ctx, contexts, reader, hybrid, db, local, remote, webhook, tx, companyResult, setCurrent: (rows: typeof ready) => { current = rows; },
    start: () => { stop = startLocalWorkers({ local, contexts, remote, webhook, db: db as any }); } };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T10:00:00Z')); vi.clearAllMocks();
  core.dispatch.mockImplementation(async (admin) => { await admin.rpc('company_openwa_claim_jobs', { p_token: 'claim-token', p_limit: 5 }); });
  core.handler.mockImplementation((deps: any) => async () => { await deps.authenticate(); return new Response('{}', { status: 200 }); });
});
afterEach(() => { stop?.(); stop = undefined; vi.useRealTimers(); });
describe('Local queue workers keep hosted access read-only and claims context-bound', () => {
  it('leaves ready jobs unchanged when an actor context is missing', async () => {
    const f = fixture(); f.contexts.clear(); f.start(); await vi.advanceTimersByTimeAsync(10_000);
    expect(core.dispatch).not.toHaveBeenCalled(); expect(f.db.transaction).not.toHaveBeenCalled(); expect(f.remote).not.toHaveBeenCalled();
  });
  it('does not refresh or claim an expired UI context', async () => {
    const f = fixture(); f.ctx.verifiedAt -= 61_000; f.start(); await vi.advanceTimersByTimeAsync(10_000);
    expect(f.reader.auth.getUser).not.toHaveBeenCalled(); expect(core.dispatch).not.toHaveBeenCalled();
  });
  it('does not claim if the remote identity or company read is unavailable', async () => {
    const f = fixture(); f.reader.auth.getUser.mockResolvedValue({ data: { user: null }, error: new Error('expired') });
    f.start(); await vi.advanceTimersByTimeAsync(10_000);
    expect(f.db.transaction).not.toHaveBeenCalled(); expect(core.dispatch).not.toHaveBeenCalled();
    f.reader.auth.getUser.mockResolvedValue({ data: { user: { id: actor } }, error: null }); f.companyResult.data = null;
    await vi.advanceTimersByTimeAsync(10_000); expect(f.db.transaction).not.toHaveBeenCalled();
  });
  it('atomically rejects a newly queued actor that was not preflighted', async () => {
    const f = fixture(); f.setCurrent([{ company_id: company, actor_id: 'another-actor' }]);
    f.start(); await vi.advanceTimersByTimeAsync(10_000);
    expect(f.tx.query.mock.calls.some(([sql]) => sql.includes('claim_jobs'))).toBe(false); expect(f.hybrid.rpc).not.toHaveBeenCalled();
  });
  it('forces a single claim and binds all subsequent operations and send auth to that job hybrid', async () => {
    const f = fixture();
    core.dispatch.mockImplementation(async (admin, deps) => {
      const claimed = await admin.rpc('company_openwa_claim_jobs', { p_token: 'claim-token', p_limit: 5 });
      expect(claimed.data).toEqual([job]);
      expect(admin.from('profiles')).toBe('hybrid-query');
      expect(admin.auth).toBe(f.hybrid.auth); expect(admin.storage).toBe(f.hybrid.storage);
      await admin.rpc('company_openwa_attempt_job', {}); await deps.send(job);
    });
    f.start(); await vi.advanceTimersByTimeAsync(10_000);
    expect(f.tx.query).toHaveBeenCalledWith('SELECT public.company_openwa_claim_jobs($1::uuid,1) AS jobs', ['claim-token']);
    expect(f.db.query).toHaveBeenCalledWith('UPDATE companies SET status=$1 WHERE id=$2', ['active', company]);
    expect(f.hybrid.rpc).toHaveBeenCalledWith('company_openwa_attempt_job', {});
    expect(core.payload).toHaveBeenCalledWith(f.hybrid, job);
    const deps = core.handler.mock.calls[0][0];
    expect(await deps.authenticate()).toEqual({ admin: f.hybrid, readClient: f.reader, userId: actor });
    expect(f.reader.from).toHaveBeenCalledWith('companies'); expect(f.remote).not.toHaveBeenCalled();
  });
  it('does not overlap queue ticks while identity validation is in flight', async () => {
    const f = fixture(); let release!: () => void;
    f.reader.auth.getUser.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ data: { user: { id: actor } }, error: null }); }));
    f.start(); await vi.advanceTimersByTimeAsync(20_000); expect(f.reader.auth.getUser).toHaveBeenCalledOnce();
    release(); await vi.advanceTimersByTimeAsync(0); expect(core.dispatch).toHaveBeenCalledOnce();
  });
  it('does not reconcile or stop sessions without a fresh verified company context', async () => {
    const f = fixture(); f.contexts.clear(); f.start(); await vi.advanceTimersByTimeAsync(60_000);
    expect(core.reconcile).not.toHaveBeenCalled(); expect(f.remote).not.toHaveBeenCalled(); expect(core.maintain).toHaveBeenCalledOnce();
  });
  it('runs maintenance and reconcile against local admin and stops every timer on cleanup', async () => {
    const f = fixture(); f.start(); await vi.advanceTimersByTimeAsync(60_000);
    expect(core.reconcile).toHaveBeenCalledTimes(2); expect(core.reconcile).toHaveBeenCalledWith(expect.objectContaining({marker:'local-maintenance-admin'}), expect.any(Function));
    expect(core.maintain).toHaveBeenCalledOnce(); expect(core.maintain).toHaveBeenCalledWith(f.local, f.remote);
    stop!(); await vi.advanceTimersByTimeAsync(60_000); expect(core.reconcile).toHaveBeenCalledTimes(2); expect(core.maintain).toHaveBeenCalledOnce();
  });
});
