// Sorgenti editoriali leggibili in content/blog-2027; il frontend usa solo TS.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const entries = JSON.parse(readFileSync(resolve(root, "content/blog-2027/manifest.json"), "utf8"));
function parse(source) {
  const sections = source.trim().split(/^## /m);
  const result = [];
  for (let i=0;i<sections.length;i++) {
    let text=sections[i].trim();
    if (!text) continue;
    let heading;
    if (i>0) { const split=text.indexOf("\n"); heading=text.slice(0,split).trim(); text=text.slice(split+1).trim(); }
    if (text.startsWith("!{")) {
      const image=JSON.parse(text.slice(1)); result.push({type:"image",...image}); continue;
    }
    if (text.startsWith("|")) {
      const lines=text.split("\n").filter(Boolean);
      const cells=line=>line.replace(/^\||\|$/g,"").split("|").map(x=>x.trim());
      result.push({type:"table",heading,headers:cells(lines[0]),rows:lines.slice(2).map(cells)}); continue;
    }
    result.push({type:i===0?"intro":"section",...(heading?{heading}:{}),body:text});
  }
  return result;
}
const updates={}; const fresh=[]; const counts=[];
for (const item of entries) {
  const {file,id,...meta}=item;
  const content=parse(readFileSync(resolve(root,"content/blog-2027",file),"utf8"));
  const words=content.map(b=>[b.heading,b.body,...(b.headers||[]),...(b.rows||[]).flat(),b.caption].filter(Boolean).join(" ")).join(" ").replace(/\[([^\]]+)\]\([^)]*\)/g,"$1").split(/\s+/).filter(Boolean).length;
  if(words<2000) throw new Error(`${file}: ${words} parole, minimo 2000`);
  const post={...meta,updatedAt:"2026-12-01",readTime:Math.ceil(words/180),content,faqs:[]};
  if(id) fresh.push({id,...post,publishedAt:"2026-12-01",author:{name:"Florin Andriciuc",role:"Fondatore di Edilizia in Cloud"}});
  else updates[meta.slug]=post;
  counts.push({slug:meta.slug,words,readTime:post.readTime});
}
const out=`// GENERATO da scripts/build-blog-2027.mjs. Modificare le sorgenti editoriali.\nimport type { BlogPost } from "./blogPosts";\nimport { FLO_AVATAR } from "./blogAuthor";\nexport const blogPosts2027Updates: Record<string, Partial<BlogPost>> = ${JSON.stringify(updates,null,2)};\nexport const blogPosts2027New: BlogPost[] = ${JSON.stringify(fresh,null,2)};\nfor (const post of blogPosts2027New) post.author.avatar = FLO_AVATAR;\n`;
writeFileSync(resolve(root,"src/data/blogPosts2027.ts"),out);
console.log(JSON.stringify(counts,null,2));
