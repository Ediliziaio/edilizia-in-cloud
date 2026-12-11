import { fail } from './data.mjs';

export const preparationLeaseSeconds = 30;
export const leaseLost = Object.assign(new Error('La preparazione non è più in carico a questo servizio'), { status: 409 });

export async function preparationRpc(service, name, params) {
 const request = service.rpc(name, params);
 const { data, error, status } = await request.abortSignal(AbortSignal.timeout(4000));
 if (error) fail(error.message, Number(error.code?.match(/^PT(\d{3})$/)?.[1]) || status || 502);
 return data;
}

export function watchLease(controller, renew) {
 let pending = false;
 const timer = setInterval(async () => {
  if (pending || controller.signal.aborted) return;
  pending = true;
  try {
   if (!await renew()) controller.abort(leaseLost);
  } catch (error) {
   // Stop in-flight work when the worker can no longer renew its lease.
   controller.abort(sessionInterrupted(error) ? error : leaseLost);
  } finally {
   pending = false;
  }
 }, 2000);
 timer.unref();
 return () => clearInterval(timer);
}

export function sessionInterrupted(error) {
 return error.status === 401 || /JWT expired|sessione.*scadut/i.test(error.message || '');
}

export function requireSession(ctx) {
 let expires = 0;
 try {
  expires = JSON.parse(Buffer.from(ctx.token.split('.')[1], 'base64url')).exp * 1000;
 } catch { /* The authenticated context must have a JWT expiration. */ }
 if (!(expires > Date.now())) fail('Sessione scaduta', 401);
}
