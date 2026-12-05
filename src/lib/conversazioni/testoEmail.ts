export function htmlDaTestoEmail(text:string){return `<p>${text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\r?\n/g,'<br/>')}</p>`;}
export function haFormattazioneEmail(html:string|undefined){return !!html&&/<(?:strong|b|em|i|u|s|a|ul|ol|li|blockquote|h[1-6]|table|img|span|font|pre)\b|text-align\s*:/i.test(html);}
