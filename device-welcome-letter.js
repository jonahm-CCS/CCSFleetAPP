// Generate the completed welcome letter locally from the original CCS PDF.
// The static template contains no employee data or credentials.
const encoder=new TextEncoder();
const blank=x=>{const s=String(x??'').trim();return /^(?:n\/?a|unknown|not recorded|—|-)$/i.test(s)?'':s;};
export function deviceWelcomeValues(fields={}){
 const keys=Object.keys(fields);
 const passKey=['iphone pw','device password','device passcode','phone pw','phone password','phone passcode'].map(k=>keys.find(key=>key.trim().toLowerCase()===k)).find(k=>k&&blank(fields[k]));
 return {name:blank(fields['Assigned User']),phone:blank(fields['Phone Number']),passcode:passKey?blank(fields[passKey]):''};
}
// Standard PDF Helvetica with WinAnsi encoding: common Latin names and punctuation
// can be represented without a remote font or external library.
const extra=new Map([...('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ')].map((ch,i)=>[ch,[128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159][i]]));
function pdfHex(value){
 let hex='';
 for(const ch of String(value).normalize('NFC')){
  const cp=ch.codePointAt(0),byte=(cp>=32&&cp<=126||cp>=160&&cp<=255)?cp:extra.get(ch);
  if(byte===undefined)throw Error('The welcome letter contains characters not supported by the PDF font. Please correct the device record or fill the form manually.');
  hex+=byte.toString(16).padStart(2,'0');
 }
 return '<'+hex+'>';
}
const widths=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
function field(value,x,y,width=370,maxSize=11){
 if(!value)return '';
 const text=String(value).replace(/[\r\n\t]+/g,' ');
 const hex=pdfHex(text);
 const widthAtOne=(hex.slice(1,-1).match(/../g)||[]).reduce((n,b)=>n+(widths[parseInt(b,16)]||600),0)/1000;
 const size=Math.min(maxSize,width/Math.max(1,widthAtOne));
 if(size<6)throw Error('A welcome letter field is too long to print legibly.');
 return `BT /CCSFill ${size.toFixed(2)} Tf 1 0 0 1 ${x} ${y} Tm ${hex} Tj ET\n`;
}
function joinBytes(...parts){const output=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;for(const part of parts){output.set(part,offset);offset+=part.length;}return output;}
// The prepared template preserves the original page artwork and has a dedicated
// empty overlay stream (38 0 obj) and /CCSFill font resource. Append only an
// incremental revision of that stream and xref, leaving the rest untouched.
export function buildDeviceWelcomeLetter(template,fields,{includePasscode=false}={}){
 const bytes=template instanceof Uint8Array?template:new Uint8Array(template);
 const text=new TextDecoder('windows-1252').decode(bytes);
 const prev=text.match(/startxref\s+(\d+)\s+%%EOF\s*$/)?.[1];
 if(!prev||!text.includes('38 0 obj')||!text.includes('% CCS device details overlay')||!text.includes('/CCSFill'))throw Error('The welcome letter template is not valid. Refresh the app and try again.');
 const values=deviceWelcomeValues(fields);
 const passcode=includePasscode?values.passcode:'';
 const overlay='q\n0 0 0 rg\n'+field(values.phone,158,329,385)+field(passcode,169,312,155)+field(values.name,166,211,375)+(passcode?field('Private copy - do not post in Slack.',335,312,205,9):'')+'Q\n';
 const stream=encoder.encode(overlay),prefix=encoder.encode('\n'),start=bytes.length+prefix.length;
 const object=joinBytes(encoder.encode(`38 0 obj\n<< /Length ${stream.length} >>\nstream\n`),stream,encoder.encode('endstream\nendobj\n'));
 const xrefOffset=start+object.length;
 const tail=encoder.encode(`xref\n0 1\n0000000000 65535 f \n38 1\n${String(start).padStart(10,'0')} 00000 n \ntrailer\n<< /Size 39 /Root 1 0 R /Prev ${prev} >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
 return joinBytes(bytes,prefix,object,tail);
}
export function welcomeLetterFilename(fields,deviceId,includePasscode=false){
 const values=deviceWelcomeValues(fields),slug=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,70);
 return 'CCS-Device-Welcome-'+(slug(values.name)||'Unassigned')+'-'+(slug(fields?.['Device ID #']||deviceId)||'Device')+(includePasscode?'-Private':'')+'.pdf';
}
