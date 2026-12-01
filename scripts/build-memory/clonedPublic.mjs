import { constants,copyFileSync,existsSync,mkdirSync,readdirSync,statSync,realpathSync } from 'node:fs';
import { dirname,join,resolve,relative,isAbsolute } from 'node:path';

// COPYFILE_FICLONE uses APFS/Linux CoW when supported, and transparently falls
// back to a normal copy elsewhere. These are independent files, never hardlinks.
export function copyPublicTree(source,destination) {
 const src=realpathSync(source);
 let parent=resolve(destination),suffix=[];
 while(!existsSync(parent)){suffix.unshift(parent.slice(dirname(parent).length+1));parent=dirname(parent);}
 const target=resolve(realpathSync(parent),...suffix);
 const rel=relative(src,target),reverse=relative(target,src);
 const inside=value=>value===''||(!value.startsWith('..')&&!isAbsolute(value));
 if(inside(rel)||inside(reverse))throw new Error('Public source and build destination must not overlap');
 mkdirSync(destination,{recursive:true});
 for(const name of readdirSync(source)) {
  const from=join(source,name),to=join(destination,name);
  if(statSync(from).isDirectory())copyPublicTree(from,to);
  else copyFileSync(from,to,constants.COPYFILE_FICLONE);
 }
}
export function clonedPublic() {
 let config,enabled=true;
 return {
  name:'cloned-public-build',apply:'build',
  config(userConfig){enabled=userConfig.build?.copyPublicDir!==false;return {build:{copyPublicDir:false}};},
  configResolved(resolved){config=resolved;},
  // Vite empties outDir in renderStart(order:pre). Copy afterwards, before
  // generated bundles overwrite collisions and before PWA's closeBundle scan.
  renderStart:{order:'post',handler(output){
   if(!enabled||!config.build.write||!config.publicDir||!existsSync(config.publicDir))return;
   const destination=output.dir||(output.file?dirname(output.file):resolve(config.root,config.build.outDir));
   copyPublicTree(config.publicDir,destination);
  }},
 };
}
