import {test} from 'node:test';
import assert from 'node:assert/strict';
test('served official app has isolation CSP and no remote DNS hints',async()=>{const r=await fetch('http://127.0.0.1:8086/azienda/attivita?tab=regia');assert.equal(r.status,200);const html=await r.text();assert.match(html,/http-equiv="Content-Security-Policy"[^>]+default-src 'self'/);assert.match(html,/frame-src 'none'/);assert.doesNotMatch(html,/<link\b[^>]*rel=["'](?:preconnect|dns-prefetch)["'][^>]*>/i);assert.match(html,/Collaudo locale · dati di prova/);});
test('native root aliases preserve origin protection and return APIs rather than HTML',async()=>{
 for(const prefix of ['/__os360','']){
  const denied=await fetch('http://127.0.0.1:8086'+prefix+'/rest/v1/orders_visibili?select=id&limit=1',{headers:{Origin:'https://foreign.invalid'}});
  assert.equal(denied.status,403);assert.match(denied.headers.get('content-type'),/application\/json/);
  const anonymous=await fetch('http://127.0.0.1:8086'+prefix+'/rest/v1/orders_visibili?select=id&limit=1');
  assert.match(anonymous.headers.get('content-type'),/application\/json/);
  const data=await anonymous.json();assert.ok(anonymous.status>=400||Array.isArray(data)&&data.length===0);
 }
 const auth=await fetch('http://127.0.0.1:8086/auth/v1/health');assert.equal(auth.status,200);assert.match(auth.headers.get('content-type'),/application\/json/);
});
