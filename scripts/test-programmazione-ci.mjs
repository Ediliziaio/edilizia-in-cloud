#!/usr/bin/env node
// Offline application/SQL-fixture tests only. No hosted database or provider.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const linked = [
  'logic/accessGovernance.test.ts',
  'logic/campoAssignments.test.ts',
  'logic/campoMieiGiorni.test.ts',
  'logic/cronMancantiCampagneNotifiche.test.ts',
  'logic/funzioniInterneSoloAlServizio.test.ts',
  'logic/funzioniServerPermessoAzienda.test.ts',
  'logic/governanceThresholds.test.ts',
  'logic/personalEmailCalendarOwnership.test.ts',
  'logic/queryCacheIdentity.test.ts',
  'logic/routineOperativa.test.ts',
  'logic/senzaAziendaNonVuolDireTutte.test.ts',
  'logic/silvioENotificheSoloAChiServe.test.ts',
  'logic/whatsappIncarichiContinuativi.test.ts',
  'logic/whatsappMercePresa.test.ts',
  'logic/whatsappOperationsSafety.test.ts',
  'logic/whatsappSceltaCantiere.test.ts',
  'ui/assegnazioniFasi.test.tsx',
  'ui/campoRottePerRuolo.test.tsx',
  'ui/mioProgramma.test.tsx',
  'ui/pianificaAssegnazione.test.tsx',
  'ui/ruoloCantiereCampo.test.tsx',
  'ui/settingsNotificationsSafety.test.tsx',
].map(path => `src/test/${path}`);
const dedicated = ['logic', 'ui'].flatMap(area => readdirSync(join(root, 'src/test', area))
  .filter(name => /^programmazione.*\.test\.tsx?$/.test(name))
  .map(name => `src/test/${area}/${name}`));
assert(dedicated.some(path => path.includes('/logic/')), 'Scheduling logic tests are missing');
assert(dedicated.some(path => path.includes('/ui/')), 'Scheduling UI tests are missing');
const files = [...new Set([...dedicated, ...linked])].sort();
for (const path of files) assert(existsSync(join(root, path)), `Required regression missing: ${path}`);

// Keep the gate unconditional and fail closed for both existing main-only deploys.
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const job = name => {
  const match = workflow.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [a-z][a-z0-9-]*:|$(?![\\s\\S]))`, 'm'));
  assert(match, `Required CI job missing: ${name}`);
  return match[1];
};
const checks = job('programmazione');
assert(!/^    (?:if|needs|continue-on-error):/m.test(checks), 'Scheduling gate must run without job-level skipping or tolerated failure');
assert(checks.includes('run: node scripts/test-programmazione-ci.mjs'), 'Scheduling job must run this verifier');
assert(checks.includes('run: bun install --frozen-lockfile'), 'Scheduling gate must install frozen dependencies');
assert(!/^        (?:continue-on-error|if):/m.test(checks.split('      - name: Verify scheduling')[1]?.split('      - name: Save synthetic')[0] ?? ''), 'Verification step must not skip or tolerate failure');
for (const name of ['deploy-frontend', 'deploy-functions']) {
  const deploy = job(name);
  const needs = deploy.match(/^    needs: \[([^\]]+)\]/m)?.[1].split(',').map(value => value.trim());
  assert(needs?.includes('programmazione'), `${name} must require scheduling verification`);
  assert(deploy.includes("github.ref == 'refs/heads/main'"), `${name} must remain restricted to main`);
  assert(!deploy.includes('always()'), `${name} must not bypass failed dependencies`);
}
if (process.argv.includes('--verify-only')) {
  console.log(JSON.stringify({ files, maxWorkers: 2, workflowGate: 'programmazione', deployments: ['deploy-frontend', 'deploy-functions'] }, null, 2));
  process.exit(0);
}

const output = join(root, 'work/programmazione-ci');
mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'selected-tests.json'), JSON.stringify({ files, maxWorkers: 2 }, null, 2) + '\n');
const result = spawnSync(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), 'run',
  ...files, '--maxWorkers=2', '--reporter=default', '--reporter=json',
  `--outputFile.json=${join(output, 'results.json')}`], { cwd: root, stdio: 'inherit' });
if (result.error) console.error('Unable to start scheduling verification:', result.error.message);
process.exit(result.error ? 1 : (result.status ?? 1));
