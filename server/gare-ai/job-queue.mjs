import { randomUUID } from 'node:crypto';

const activeStatuses = new Set(['queued', 'running']);
const shutdown = new Error('Servizio locale in arresto');
const lostLease = new Error('Lease di elaborazione terminata');
const expiredSession = new Error('Sessione scaduta');
const coordinationUnavailable = () => Object.assign(new Error('Coordinamento AI Gare non disponibile'), { status: 503 });

function sessionCurrent(ctx) {
  try {
    return JSON.parse(Buffer.from(ctx.token.split('.')[1], 'base64url')).exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

function rpcError(error, status) {
  const mappedStatus = /^PT[45]\d\d$/.test(error.code) ? Number(error.code.slice(2)) : status;
  return Object.assign(new Error(error.message), { status: mappedStatus || 503, code: error.code });
}

// Each RPC can safely replay the same parameters after a lost response.
// The queue in this process merely attaches authenticated contexts to durable rows.
export function createJobQueue(service, { run, backend, model, heartbeatMs = 2000, pollMs = 750 }) {
  const pending = new Map();
  let live;
  let pump;
  let timer;
  let closing = false;

  async function rpc(name, ctx, args, { replay = true } = {}) {
    const params = { p_company_id: ctx.companyId, p_actor_id: ctx.userId, ...args };
    const send = () => service.rpc(name, params).abortSignal(AbortSignal.timeout(4000));
    let result = await send();
    if (replay && result.error && (result.status === 0 || result.status === 502 || result.status === 503 || result.status === 504)) {
      result = await send();
    }
    if (result.error) throw rpcError(result.error, result.status);
    return result.data;
  }

  async function claim(ctx, id, token, preparation) {
    const result = await rpc('gare_ai_job_claim', ctx, {
      p_job_id: id,
      p_token: token,
      p_preparation_id: preparation?.id ?? null,
      p_preparation_token: preparation?.token ?? null,
    });
    if (!result?.state) throw coordinationUnavailable();
    return result;
  }

  function write(ctx, id, token, change, data) {
    return rpc('gare_ai_job_write', ctx, {
      p_job_id: id,
      p_token: token,
      p_change: change,
      p_data: data ?? {},
    });
  }

  async function withLease(ctx, id, token, task) {
    const controller = new AbortController();
    const { signal } = controller;
    const execution = { ctx, id, token, controller };
    live = execution;
    let beat;
    const tick = async () => {
      try {
        if (!sessionCurrent(ctx)) throw expiredSession;
        if (!await write(ctx, id, token, 'heartbeat')) throw lostLease;
      } catch (error) {
        controller.abort(error);
      }
      if (!signal.aborted) {
        beat = setTimeout(tick, heartbeatMs);
        beat.unref();
      }
    };
    beat = setTimeout(tick, heartbeatMs);
    beat.unref();
    try {
      if (closing) controller.abort(shutdown);
      return await task({
        signal,
        async write(change, data) {
          if (!sessionCurrent(ctx)) controller.abort(expiredSession);
          signal.throwIfAborted();
          if (!await write(ctx, id, token, change, data)) {
            controller.abort(lostLease);
            throw lostLease;
          }
        },
      });
    } finally {
      clearTimeout(beat);
      // Prevent an in-flight heartbeat from scheduling another timer.
      controller.abort(lostLease);
      try {
        if (id && signal.reason !== lostLease) await write(ctx, id, token, 'stop', { status: 'interrupted' });
      } finally {
        await write(ctx, id, token, 'release').catch(() => {});
        if (live === execution) live = undefined;
      }
    }
  }

  function wake(delay = 0) {
    if (closing || timer || pump || !pending.size) return;
    timer = setTimeout(() => {
      timer = undefined;
      pump = drain().finally(() => {
        pump = undefined;
        wake(pollMs);
      });
    }, delay);
    timer.unref();
  }

  async function drain() {
    for (const [id, item] of pending) {
      if (closing || live) return;
      if (!sessionCurrent(item.ctx)) {
        pending.delete(id);
        continue;
      }
      let claimed;
      try {
        claimed = await claim(item.ctx, id, item.token, item.preparation);
      } catch (error) {
        if (error.status === 409 || error.status === 403 || error.status === 404) {
          pending.delete(id);
          continue;
        }
        return;
      }
      if (claimed.state === 'busy') return;
      pending.delete(id);
      if (claimed.state === 'claimed') {
        await withLease(item.ctx, id, item.token, lease => run(item.ctx, claimed.job, lease)).catch(() => {});
      }
    }
  }

  function attach(ctx, job, preparation) {
    if (closing || job.status !== 'queued' || job.execution_backend !== backend || job.model !== model
      || (job.preparation_run_id ?? null) !== (preparation?.id ?? null)
      || (job.created_by !== ctx.userId && !(preparation && ctx.role === 'admin')) || live?.id === job.id) return;
    const previous = pending.get(job.id);
    const token = previous?.ctx.userId === ctx.userId ? previous.token : randomUUID();
    pending.set(job.id, { ctx, token, preparation });
    wake();
  }

  async function read(ctx, id, { preparation } = {}) {
    const job = await rpc('gare_ai_job_status', ctx, { p_job_id: id, p_cancel: false });
    if (!job) throw coordinationUnavailable();
    attach(ctx, job, preparation);
    return job;
  }

  async function renew(ctx) {
    const { data, error } = await ctx.client.from('gare_ai_jobs').select('id')
      .eq('company_id', ctx.companyId).eq('created_by', ctx.userId).is('preparation_run_id', null)
      .in('status', [...activeStatuses]).order('created_at');
    if (error) throw Error(error.message);
    for (const job of data) await read(ctx, job.id);
  }

  async function cancel(ctx, id) {
    const job = await rpc('gare_ai_job_status', ctx, { p_job_id: id, p_cancel: true });
    if (!job) throw coordinationUnavailable();
    if (job.status === 'cancelled') {
      pending.delete(id);
      if (live?.id === id) live.controller.abort(new Error('Elaborazione annullata dall’utente'));
    }
    return { cancelled: job.status === 'cancelled', status: job.status };
  }

  async function request(ctx, data, preparation) {
    if (closing) throw Object.assign(shutdown, { status: 503 });
    const job = await rpc('gare_ai_job_request', ctx, { p_request: data }, {
      replay: Boolean(data.operation_id || data.retry_id || !data.input?.force),
    });
    if (job) attach(ctx, job, preparation);
    else if (data.input) throw coordinationUnavailable();
    return job;
  }

  async function filters(ctx, task) {
    if (closing) throw Object.assign(shutdown, { status: 503 });
    const token = randomUUID();
    const claimed = await claim(ctx, null, token);
    if (claimed.state !== 'claimed') {
      throw Object.assign(new Error('Il motore sta elaborando documenti: riprova al termine del lavoro.'), { status: 409 });
    }
    return await withLease(ctx, null, token, ({ signal }) => task(signal));
  }

  async function stop() {
    closing = true;
    clearTimeout(timer);
    pending.clear();
    const execution = live;
    execution?.controller.abort(shutdown);
    if (execution) {
      const { ctx, id, token } = execution;
      await write(ctx, id, token, id ? 'stop' : 'release', { status: 'interrupted' }).catch(() => {});
    }
    await pump;
  }

  return { request, read, renew, cancel, filters, stop };
}
