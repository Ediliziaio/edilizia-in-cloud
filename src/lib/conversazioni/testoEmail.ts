export function htmlDaTestoEmail(text:string){return `<p>${text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\r?\n/g,'<br/>')}</p>`;}
export function haFormattazioneEmail(html:string|undefined){return !!html&&/<(?:strong|b|em|i|u|s|a|ul|ol|li|blockquote|h[1-6]|table|img|span|font|pre)\b|text-align\s*:/i.test(html);}

/** Read logical line breaks, independently of CSS paragraph margins. */
export function testoDaHtmlEmail(html:string):string {
 const root=new DOMParser().parseFromString(html,'text/html').body;
 const block=/^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|TR)$/;
 const read=(node:Node):string=>{
  if(node.nodeType===3)return node.textContent??'';
  if(node.nodeName==='BR')return '\n';
  let text='';
  for(const child of Array.from(node.childNodes)){
   const isBlock=block.test(child.nodeName);
   if(isBlock&&text&&!text.endsWith('\n'))text+='\n';
   text+=read(child);
  }
  if(block.test(node.nodeName)&&!text.endsWith('\n'))text+='\n';
  return text;
 };
 return read(root).replace(/\n$/,'').replace(/\u00a0/g,' ');
}
