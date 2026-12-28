// Browser-only XLSX export. Only explicitly selected report fields leave the registry.
const columns=[
 ['CCS number',15],['Model year',13],['Make',17],['Model',35],['VIN',23],['Plate',15],['CCS section',16],['Ownership / lease',25],
 ['Purchase year',17],['Asset price / value',22],['Price / value basis',53],['Mileage (mi)',16],['Mileage recorded',19]
];
const number=x=>{if(x==null||String(x).trim()==='')return null;const n=Number(String(x).replace(/[$,]/g,''));return Number.isFinite(n)&&n>=0?n:null;};
const year=x=>{const n=number(x);return n!==null&&Number.isInteger(n)&&n>=1900&&n<=2100?n:null;};
const date=x=>{const s=String(x??'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const t=Date.parse(s+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?s:null;};
const clean=x=>String(x??'').trim();
export function assetReportRows(vehicles,valueOf,ownershipOf=v=>v.ownership){
 return vehicles.filter(v=>!v.mergedInto).map(v=>{
  const value=valueOf(v)||{},amount=number(value.amount);
  // A model year, creation date or lease commencement date is not a purchase year.
  return [clean(v.unitNumber),year(v.year),clean(v.make),clean(v.model),clean(v.vin),[clean(v.plate),clean(v.plateState)].filter(Boolean).join(' · '),clean(v.section),clean(ownershipOf(v)),year(v.purchaseYear)??year(date(v.purchaseDate)?.slice(0,4)),amount,amount===null?'Not recorded':(value.estimated?'Estimate — ':'')+clean(value.basis||'Recorded value'),number(v.odometer),date(v.odometerDate)];
 });
}
const xml=x=>String(x??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/package/2006/relationships';
const docRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const letter=i=>String.fromCharCode(65+i);
const cell=(r,c,value,style=0)=>{const ref=letter(c)+r;return value==null||value===''?`<c r="${ref}" s="${style}"/>`:typeof value==='number'?`<c r="${ref}" s="${style}"><v>${value}</v></c>`:`<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;};
const row=(r,values,styles,height=18)=>`<row r="${r}" ht="${height}" customHeight="1">${values.map((v,i)=>cell(r,i,v,typeof styles==='number'?styles:styles[i])).join('')}</row>`;
const styleSheet=declaration+`<styleSheet xmlns="${ns}"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="mm/dd/yyyy"/></numFmts><fonts count="4"><font><sz val="10"/><color rgb="FF162C3B"/><name val="Calibri"/></font><font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF40596B"/><name val="Calibri"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF102D45"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF007EA5"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F6F9"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF1CC"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">${[[0,0,0],[0,1,2],[0,3,0],[0,2,3],[0,0,4],[164,0,0],[164,0,4],[3,0,0],[3,0,4],[165,0,0],[165,0,4],[0,0,5]].map(([numFmtId,fontId,fillId])=>`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" ${fontId===2?'wrapText="1"':''}/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
// ZIP STORE avoids a network dependency and produces an ordinary .xlsx package.
const encoder=new TextEncoder();
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let b=0;b<8;b++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function zip(files){
 const chunks=[],central=[];let offset=0,centralSize=0;
 for(const [name,content] of Object.entries(files)){
  const n=encoder.encode(name),b=encoder.encode(content),crc=crc32(b);
  const local=new Uint8Array(30+n.length),l=new DataView(local.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,b.length,true);l.setUint32(22,b.length,true);l.setUint16(26,n.length,true);local.set(n,30);
  const directory=new Uint8Array(46+n.length),d=new DataView(directory.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,b.length,true);d.setUint32(24,b.length,true);d.setUint16(28,n.length,true);d.setUint32(42,offset,true);directory.set(n,46);
  chunks.push(local,b);central.push(directory);offset+=local.length+b.length;centralSize+=directory.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 const result=new Uint8Array(offset+centralSize+22);let pos=0;for(const part of [...chunks,...central,end]){result.set(part,pos);pos+=part.length;}return result;
}
export function buildAssetReport(rows,{scope='All current vehicles',reportDate=new Date().toLocaleDateString('en-CA')}={}){
 const missing=i=>rows.filter(r=>r[i]==null||r[i]==='').length;
 const end=Math.max(6,6+rows.length);
 const titleRow=row(1,['CCS | VEHICLE ASSET REPORT'],1,32);
 const info=[`${scope} • ${rows.length} assets • As of ${reportDate}`,`Missing: ${missing(8)} purchase years | ${missing(9)} prices / values | ${missing(11)} mileage readings`,'Prices include recorded accounting cost and estimates; see basis. They are not necessarily purchase prices.','Blank cells mean not recorded. Mileage is the last saved reading, not necessarily current.'];
 const headers=row(6,columns.map(c=>c[0]),3,29);
 const detail=rows.map((r,i)=>{const values=[...r];const striped=i%2?4:0;const styles=values.map((v,j)=>[8,9,11].includes(j)&&(v==null||v==='')?11:j===9?(striped?6:5):j===11?(striped?8:7):j===12&&v?(striped?10:9):striped);if(values[12])values[12]=Date.parse(values[12]+'T00:00:00Z')/86400000+25569;return row(i+7,values,styles);}).join('');
 const sheet=declaration+`<worksheet xmlns="${ns}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:M${end}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A7" sqref="A7"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${columns.map((c,i)=>`<col min="${i+1}" max="${i+1}" width="${c[1]}" customWidth="1"/>`).join('')}</cols><sheetData>${titleRow}${info.map((s,i)=>row(i+2,[s],2)).join('')}${headers}${detail}</sheetData><autoFilter ref="A6:M${end}"/><mergeCells count="5">${[1,2,3,4,5].map(i=>`<mergeCell ref="A${i}:M${i}"/>`).join('')}</mergeCells><pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.15" footer="0.15"/><pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/></worksheet>`;
 return zip({
 '[Content_Types].xml':declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
 '_rels/.rels':declaration+`<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="${docRel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
 'xl/workbook.xml':declaration+`<workbook xmlns="${ns}" xmlns:r="${docRel}"><bookViews><workbookView/></bookViews><sheets><sheet name="Vehicle Assets" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'Vehicle Assets'!$1:$6</definedName></definedNames></workbook>`,
 'xl/_rels/workbook.xml.rels':declaration+`<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="${docRel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${docRel}/styles" Target="styles.xml"/></Relationships>`,
 'xl/styles.xml':styleSheet,'xl/worksheets/sheet1.xml':sheet
 });
}
