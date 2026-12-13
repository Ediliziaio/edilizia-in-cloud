const root = process.cwd(),
  req = require('module').createRequire(root + '/package.json'),
  fs = require('fs');
const { chromium, firefox, webkit } = req('playwright');
const esbuild = req('esbuild');
// Browser locale, tutte le richieste intercettate. Nessun collegamento ai servizi reali.
const dir = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'eic-gare-smoke-'));
console.log('Artefatti locali', dir);
async function build() {
  await esbuild.build({
    stdin: {
      contents: `
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route} from 'react-router-dom'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import Gare from './src/pages/azienda/GareAppalti'
const cache=new QueryClient({defaultOptions:{queries:{retry:false}}})
createRoot(document.getElementById("app")).render(<BrowserRouter><QueryClientProvider client={cache}><Routes><Route path="/azienda/gare/*" element={<Gare/>}/></Routes></QueryClientProvider></BrowserRouter>)`,
      resolveDir: root,
      loader: 'tsx',
    },
    bundle: true,
    jsx: 'automatic',
    platform: 'browser',
    outfile: dir + '/app.js',
    tsconfig: 'tsconfig.app.json',
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env': JSON.stringify({
        VITE_SUPABASE_URL: 'https://gare.invalid',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'test',
      }),
    },
    loader: { '.ttf': 'dataurl', '.woff2': 'empty', '.svg': 'empty' },
    plugins: [
      {
        name: 'isolated',
        setup(b) {
          b.onResolve({ filter: /\/useGarePilot$/ }, (args) => ({
            path: args.path,
            namespace: 'pilot',
          }));
          b.onLoad({ filter: /.*/, namespace: 'pilot' }, () => ({
            resolveDir: root,
            contents: `
 import {createClient} from '@supabase/supabase-js'
 export const gareLocalOnly=false;
 export const gareClient=createClient('https://gare.invalid','local',{auth:{persistSession:false}})
 gareClient.auth.getSession=async()=>({data:{session:{access_token:'local'}}})
 export const useGarePilot=()=>({role:'editor',userId:'qa',company:{id:'qa'}})
 `,
          }));
        },
      },
    ],
  });
  const postcss = req('postcss'),
    tw = req('tailwindcss'),
    config = req('tailwindcss/loadConfig')(root + '/tailwind.config.ts');
  config.content = [
    './src/modules/gare-appalti/**/*.{ts,tsx}',
    './src/components/ui/*.tsx',
    './src/pages/azienda/GareAppalti.tsx',
  ];
  const css = await postcss([tw(config)]).process(fs.readFileSync('src/index.css', 'utf8'), {
    from: 'src/index.css',
  });
  fs.writeFileSync(dir + '/style.css', css.css + '\n' + fs.readFileSync(dir + '/app.css', 'utf8'));
}
const tender = {
  company_id: 'qa',
  title: 'Rifacimento tetti',
  source: 'Importazione manuale',
  authority: 'Comune di prova',
  territory: 'Lombardia',
  deadline_date: '2099-01-26',
  deadline_time: '12:00',
  timezone: 'Europe/Rome',
  base_amount: 500000,
  description: '',
  kind: 'gara_aperta',
  created_at: '2026-10-12',
  revision: 1,
};
const tables = {
  gare_sources: [{id:'s1',name:'TED',key:'TED',company_id:'qa',enabled:true}],
  gare_documents:[{id:'d',category:'fonte',document_kind:'bando',tender_id:'a',company_id:'qa',sha256:'abc',name:'Disciplinare.pdf',version:1,size_bytes:3000,created_at:'2026-10-12'}],
  gare_document_texts:[{pages:[{page:4,text:'Sopralluogo da concordare.'}],coverage:{status:'complete'}}],
  gare_companies: {
    id: 'qa',
    name: 'Prova locale',
    profile: { gare_worktags: 'tetti', gare_territories: 'Lombardia' },
  },
  gare_tenders: [
    { ...tender, id: 'a' },
    { ...tender, id: 'b', title: 'Impianti e manutenzione' },
  ],
  gare_participations: [
    {
      id: 'p',
      company_id: 'qa',
      tender_id: 'a',
      stage: 'in_preparazione',
      responsible: 'Prova',
      decision: 'partecipa',
      revision: 1,
      created_at: '2026-10-12',
    },
  ],
  gare_economic_scenarios: [
    {
      id: 's',
      title: 'Valutazione locale',
      participation_id: 'p',
      input: {
        discount: '10',
        rounding: 'half_up',
        round_per_line: false,
        rule_source: 'Prova',
        travel: '0',
        guarantees: '0',
        preparation: '0',
        other_costs: '0',
        items: [{ label: 'Opere', amount: '500000', industrial_cost: '390000', discountable: true }],
      },
    },
  ],
};
async function run() {
  await build();
  const browser = await { chromium, firefox, webkit }[process.env.ENGINE || 'chromium'].launch({
    headless: true,
  });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(7500);
    let errors = 0;
    page.on('pageerror', (err) => {
      errors++;
      console.log('ERROR', err.stack.slice(0, 450));
    });
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url()),
        path = u.pathname;
      if (u.hostname !== 'gare.invalid') return route.abort();
      if (path.startsWith('/azienda/gare'))
        return route.fulfill({
          contentType: 'text/html',
          body: '<html lang="it"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/style.css"><body><div id="app"></div><script src="/app.js"></script></body></html>',
        });
      if (path === '/style.css' || path === '/app.js') return route.fulfill({ path: dir + path });
      if(path.endsWith('/gare-pilot-tools')){
        const action=route.request().postDataJSON().action;
        return route.fulfill({json:action==='terms'?{terms:['sopralluogo']}:{notices:[],page:1,total:0,partial:false}});
      }
      const json =
        path.endsWith('/office/plan') && !process.env.BROKEN
          ? {
              participation: tables.gare_participations[0],
              cases: [],
              subjects: [],
              models: [],
              source_coverage: [],
              updates: [],
              blockers: [],
              measurements: [],
              latest_run: null,
            }
          : path.endsWith('/ai/status')
            ? { available: !process.env.BROKEN }
            : tables[path.split('/').pop()] || [];
      return route.fulfill({ json, headers: { 'content-range': '*/0' } });
    });
    for (const width of process.env.WIDTH ? [Number(process.env.WIDTH)] : [390, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      const cases = [
        ['', 'Gare attive'],
        ['/cerca', 'Riprendi da qui'],
        ['/esiti', 'Confronta gli esiti di mercato'],
        ['/scadenze', 'Agenda gare'],
        ['/fascicolo', 'Fascicolo interno'],
        ['/partecipazioni/p?tab=attivita', 'Pianifica a ritroso'],
        ['/partecipazioni/p?tab=offerta&busta=economica', 'Ribasso massimo'],
        ['/partecipazioni/p?tab=panoramica', 'Valutazione interna'],
        ['/partecipazioni/p?tab=ai', 'Cerca nei testi già estratti'],
      ];
      for (const [i, [url, label]] of cases.entries()) {
        try {
          await page.goto('https://gare.invalid/azienda/gare' + url);
          await page.getByText(label, { exact: false }).first().waitFor();
          if (i === 0) {
            await page.getByRole('button', { name: 'Assistente AI' }).click();
            if (process.env.BROKEN) await page.getByText('Analisi integrale non disponibile.', { exact:false }).waitFor();
            await page.getByRole('link', { name: 'Simula il ribasso' }).waitFor();
            await page.keyboard.press('Escape');
          }
          if (i === 1) {
            await page.getByLabel('Confronta Rifacimento').check();
            await page.getByLabel('Confronta Impianti').check();
            await page.getByText('Confronto · 2 di 3').waitFor();
            await page.getByRole('button',{name:'Consulta API TED'}).click();
            await page.getByText('Nessun avviso in questa pagina.',{exact:false}).waitFor();
          }
          if (i === 8) {
            await page.getByLabel('Testo da cercare nelle fonti').fill('sopralluogo');
            await page.getByRole('button',{name:'Cerca testo',exact:true}).click();
            await page.getByText('Sopralluogo da concordare.').waitFor();
            await page.getByLabel('Testo da cercare nelle fonti').fill('visita al sito');
            await page.getByRole('button',{name:'Espandi con AI gratuita'}).click();
            await page.getByText('Disciplinare.pdf · v1 · Pagina 4').waitFor();
          }
          if (i === 2) {
            await page.getByText(label).click();
            await page.getByText('Applica al campione').waitFor();
          }
          if (i === 5) {
            await page.getByText(label).click();
            await page.getByLabel('Prepara attività · Verifica requisiti').click();
            await page.locator('input[name=title]').waitFor();
            if ((await page.locator('input[name=due_date]').inputValue()) !== '2099-01-11')
              throw Error('wrong planning date');
          }
          if (i === 6) {
            await page.getByText('Confronta cinque ipotesi', { exact: false }).click();
            await page.getByText('Ribasso massimo 8,2352%').waitFor();
          }
          if (i === 7) {
            if (process.env.BROKEN)
              await page
                .getByText('Alcuni controlli non sono disponibili', { exact: false })
                .first()
                .waitFor();
            await page.getByText(label, { exact: false }).first().click();
            await page.getByText('GO condizionato', { exact: false }).waitFor();
          }
          const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (extra > 1) {
            console.log('overflow', width, i, extra);
            errors++;
          }
          await page.screenshot({ path: dir + '/' + width + '-' + i + '.png' });
          console.log('ok', width, i);
        } catch (e) {
          errors++;
          console.log(
            'FAIL',
            width,
            i,
            e.message.slice(0, 180),
            (await page.locator('body').innerText()).slice(0, 90),
          );
        }
      }
    }
    if (errors) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 400));
  process.exitCode = 1;
});
