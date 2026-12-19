import type { ProxyOptions } from 'vite';

export function gareLocalProxy(command: string): Record<string, ProxyOptions> {
  const origin = process.env.GARE_LOCAL_WORKER_ORIGIN;
  if (command !== 'serve' || !origin) return {};

  const url = new URL(origin);
  const secret = process.env.GARE_PROXY_SECRET;
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.origin !== origin ||
      !secret || !/^[a-f0-9]{64}$/.test(secret)) {
    throw new Error('Il servizio documentale di sviluppo richiede un’origine locale e il segreto del proxy.');
  }

  return {
    '/api/gare': {
      target: origin,
      headers: { 'X-Gare-Proxy-Key': secret },
      rewrite: pathname => pathname.replace(/^\/api\/gare\/([a-z]+)\//, '/api/gare-$1/'),
    },
  };
}
