import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

/** Tailwind's candidate/context cache is useful for dev HMR, but retaining it
 * alongside every Rollup AST adds >1GB to this large app's production heap.
 * Compile the same source/config in a bounded child process, then let Vite
 * resolve assets and run the normal remaining PostCSS transforms. */
export function isolatedTailwind(root) {
  const require=createRequire(path.join(root,'package.json'));
  const cli=require.resolve('tailwindcss/lib/cli.js');
  return {
    name:'isolated-tailwind-build',
    apply:'build',
    enforce:'pre',
    transform(code,id) {
      const file=id.split('?')[0];
      if(!file.endsWith('.css')||!/^\s*@tailwind\s/m.test(code))return null;
      const work=path.join(root,'work','.tailwind-build');
      mkdirSync(work,{recursive:true});
      const temp=mkdtempSync(path.join(work,'css-'));
      try {
        const output=path.join(temp,'compiled.css');
        execFileSync(process.versions.bun?'node':process.execPath,['--max-old-space-size=3072',cli,'-i',file,'-o',output,'--config',path.join(root,'tailwind.config.ts'),'--no-autoprefixer'],{cwd:root,stdio:['ignore','pipe','pipe'],timeout:process.env.EIC_SLOW_BUILD === "1" ? 600_000 : 120_000,maxBuffer:2*1024*1024});
        return {code:readFileSync(output,'utf8'),map:null};
      } finally {rmSync(temp,{recursive:true,force:true});}
    },
  };
}
