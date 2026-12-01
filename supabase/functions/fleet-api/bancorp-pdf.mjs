// Bancorp invoice text is extracted in the browser; identifiers are never repaired by OCR.
export function parseBancorpInvoice(text){
 const fail=m=>{throw Object.assign(new Error(m),{status:400})};
 if(!text?.trim())fail('No readable Bancorp invoice text. Upload the original PDF or portfolio Excel file.');
 const cleaned=text.replace(/Invoice\s*#\s*\d+[^\n]*Page\s+\d+\s+of\s+\d+/gi,'').replace(/\bPAGE\s+\d+\b/gi,'');
 const flat=cleaned.replace(/\s+/g,' '),date=s=>{const m=s.match(/(\d{2})\/(\d{2})\/(\d{4})/);return m?`${m[3]}-${m[1]}-${m[2]}`:''};
 const invoice=text.match(/Invoice\s*#\s*(\d+)/i)?.[1]||'',billing=date(flat.match(/Billing Date.{0,130}?(\d{2}\/\d{2}\/\d{4})/i)?.[1]||'');
 const expected=Number(flat.match(/Total Current Leases\s*=\s*(\d+)\s+Lease Rental/i)?.[1]);
 if(!invoice||!billing||!expected)fail('Bancorp PDF must include the billing date, invoice number and lease-count summary.');
 const blocks=[...flat.matchAll(/Contract\s*#\s*([\d-]+)([\s\S]*?)(?=Contract\s*#|$)/gi)],rows=[],contracts=new Set();
 for(const [,contract,block] of blocks){
  const vin=block.match(/VIN\s*:\s*([A-Z0-9]+)/i)?.[1]?.toUpperCase();
  const dates=block.match(/ISD\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*-\s*FINALPMT\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
  const charges=[...block.matchAll(/(\d{2}\/\d{2}\/\d{4})\s+([A-Za-z][A-Za-z /&-]*?)\s+\$([\d,]+\.\d{2})\s+\$([\d,]+\.\d{2})\s+\$([\d,]+\.\d{2})/g)].map(m=>({date:date(m[1]),description:m[2].trim(),amount:Number(m[3].replaceAll(',','')),tax:Number(m[4].replaceAll(',','')),payment:Number(m[5].replaceAll(',',''))}));
  const total=block.match(/CURRENT LEASE CHARGES\s*:\s*\$([\d,]+\.\d{2})/i)?.[1];
  if(!vin||!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)||!dates||!total||!charges.some(c=>/^Lease Rental$/i.test(c.description))||contracts.has(contract))fail(`Bancorp contract ${contract} is incomplete or duplicated. Use the original readable PDF or Excel report.`);
  const current=Number(total.replaceAll(',',''));if(charges.some(c=>Math.abs(c.amount+c.tax-c.payment)>.015)||Math.abs(charges.reduce((s,c)=>s+c.payment,0)-current)>.02)fail(`Charges did not reconcile for Bancorp contract ${contract}. No records imported.`);
  contracts.add(contract);
  rows.push({kind:'vehicle',locator:`Invoice ${invoice} · Contract ${contract}`,fields:{vin,ownership:'Bancorp, Lease'},raw:{'Contract number':contract,'Invoice number':invoice,'Billing date':billing,'In-service date':date(dates[1]),'Final payment date':date(dates[2]),'Current lease charges':current,'Charges':charges,'Reported vehicle / billing location':block.match(/VIN\s*:\s*[A-Z0-9]+\s+([\s\S]*?)ISD\s*:/i)?.[1]?.trim()||''}});
 }
 if(rows.length!==expected)fail(`Bancorp invoice lists ${expected} leases, but ${rows.length} complete records were extracted. No partial upload saved. Use the original PDF or Excel report.`);
 const summary=flat.match(/Total Current Leases\s*=\s*\d+\s+Lease Rental\s+\$([\d,]+\.\d{2})\s+\$([\d,]+\.\d{2})\s+\$([\d,]+\.\d{2})/i);
 if(!summary)fail('Bancorp invoice rental totals could not be read.');
 for(const [i,key] of ['amount','tax','payment'].entries()){const total=rows.flatMap(r=>r.raw.Charges).filter(c=>/^Lease Rental$/i.test(c.description)).reduce((s,c)=>s+c[key],0);if(Math.abs(total-Number(summary[i+1].replaceAll(',','')))>.02)fail('Bancorp rental totals do not match the invoice summary. No records imported.');}
 const invoiceTotal=flat.match(/INVOICE TOTAL\s*:\s*\$([\d,]+\.\d{2})/i)?.[1];if(invoiceTotal&&Math.abs(rows.reduce((sum,r)=>sum+r.raw['Current lease charges'],0)-Number(invoiceTotal.replaceAll(',','')))>.02)fail('Bancorp vehicle charges do not match the invoice total. No records imported.');
 return {rows,warnings:['Invoice charges are dated snapshots. Billing locations do not update confirmed vehicle locations. No plate or registration values are inferred from this PDF.']};
}
