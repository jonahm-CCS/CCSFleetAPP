export class SupplyError extends Error {constructor(message,status=400){super(message);this.status=status}}
const fail=(message,status)=>{throw new SupplyError(message,status)};
const norm=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const text=(value,label,max=300,required=true)=>{
 if(typeof value!=='string')fail('Enter '+label+'.');
 const cleaned=value.trim();
 if((required&&!cleaned)||cleaned.length>max)fail('Enter '+label+' (up to '+max+' characters).');
 return cleaned;
};
const integer=(value,label,min=0,max=1000000)=>{
 if(!Number.isSafeInteger(value)||value<min||value>max)fail('Enter a valid '+label+'.');
 return value;
};
const idString=value=>typeof value==='string'&&/^[a-z0-9-]{1,80}$/i.test(value);
const requireId=(value,label)=>{if(!idString(value))fail('Choose a valid '+label+'.');return value};
const lookup=(rows,id,label)=>{
 const row=rows.find(r=>r.id===id);if(!row)fail(label+' was not found.',404);return row;
};
const day=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('Enter a valid date.');
 const d=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)fail('Enter a valid date.');
 return value;
};
const encrypted=value=>{
 if(typeof value!=='string'||value.length>12000||value&&!/^v1\.[A-Za-z0-9+/=]+$/.test(value))fail('Invalid encrypted access information.');
 return value;
};
const warehouseFor=(state,id)=>lookup(state.warehouses,requireId(id,'location'),'Location');
// Keep actual on-hand value separate from the latest expected purchase price.
// Existing records without a cost basis inherit the current recorded quantity * estimate.
const stockValue=item=>Number.isSafeInteger(item.inventoryValueCents)&&item.inventoryValueCents>=0?item.inventoryValueCents:item.quantity*item.unitCostCents;
const releasedValue=(item,quantity)=>quantity===item.quantity?stockValue(item):Math.round(stockValue(item)/item.quantity*quantity);
const sameCategory=(a,b)=>norm(a.name)===norm(b.name)&&norm(a.variant)===norm(b.variant);
const existingCategoryItem=(state,locationId,category)=>state.items.find(i=>i.warehouseId===locationId&&sameCategory(i,category));
function addCategoryPlaceholder(state,location,category,id=crypto.randomUUID(),now=new Date().toISOString()){
 const existing=existingCategoryItem(state,location.id,category);
 if(existing){if(category.id)existing.categoryId=category.id;return existing}
 const item={id,warehouseId:location.id,name:category.name,variant:category.variant,unitCostCents:category.unitCostCents,lowStock:category.lowStock,quantity:0,inventoryValueCents:0,verified:false,placeholder:true,source:'Expected supply — awaiting first stock count',updatedAt:now};
 if(category.id)item.categoryId=category.id;
 state.items.push(item);
 return item;
}
const itemFor=(state,id,warehouseId)=>{
 const item=lookup(state.items,requireId(id,'supply'),'Supply');
 if(item.warehouseId!==warehouseId)fail('Choose a supply from this warehouse.');
 return item;
};
export function applySupplyOperation(previous,operation,now=new Date().toISOString()){
 if(!operation||typeof operation!=='object'||Array.isArray(operation))fail('Invalid supply request.');
 const requestId=requireId(operation.requestId,'request ID');
 if((previous.operations||[]).includes(requestId))return previous;
 const state=structuredClone(previous);state.catalog=state.catalog||[];const whid=operation.warehouseId;
 const actor=()=>text(operation.actor,'name of person recording this movement',120);
 const movement=(entry)=>state.movements.unshift({id:requestId,createdAt:now,...entry});
 const itemLine=(item,quantity,unitCostCents=item.unitCostCents,lineValueCents=quantity*unitCostCents)=>({itemId:item.id,name:item.name,variant:item.variant,quantity,unitCostCents,lineValueCents});
 function recordReceipt(warehouse,item,quantity){
  if(item.quantity+quantity>1000000)fail('Quantity exceeds the supported inventory limit.');
  // Old clients receiving an existing item retain its expected purchase price.
  const receiptPrice=operation.receiptUnitCostCents===undefined?item.unitCostCents:integer(operation.receiptUnitCostCents,'receipt unit cost',0,100000000);
  const receiptDate=day(operation.date),expectedPrice=item.unitCostCents,recordedBy=actor(),receiptNote=text(operation.note??'','receipt notes',500,false);
  item.inventoryValueCents=stockValue(item)+quantity*receiptPrice;
  item.quantity+=quantity;item.placeholder=false;item.updatedAt=now;
  item.unitCostCents=receiptPrice;item.lastReceiptCostCents=receiptPrice;item.lastReceiptDate=receiptDate;item.lastReceiptId=requestId;
  movement({kind:'Receipt',warehouseId:warehouse.id,warehouseName:warehouse.name,regionId:warehouse.regionId,actor:recordedBy,date:receiptDate,note:receiptNote,lines:[{...itemLine(item,quantity,receiptPrice),expectedUnitCostCents:expectedPrice}]});
 }
 if(operation.action==='warehouse'){
  const regionId=requireId(operation.regionId,'region');lookup(state.regions,regionId,'Region');
  const name=text(operation.name,'location name',120);
  const kind=operation.kind;if(!['Warehouse','Office'].includes(kind))fail('Choose a location type.');
  const address=text(operation.address,'address',500,false);
  const phones=text(operation.phones,'phone numbers',300,false);
  const access=encrypted(operation.access);
  const existing=operation.warehouseId?warehouseFor(state,operation.warehouseId):null;
  if(state.warehouses.some(w=>w.id!==existing?.id&&w.regionId===regionId&&norm(w.name)===norm(name)))fail('A location with this name already exists in this region.',409);
  if(existing)Object.assign(existing,{regionId,name,kind,address,phones,access,updatedAt:now});
  else{
   const location={id:requestId,regionId,name,kind,address,phones,access,updatedAt:now};
   state.warehouses.push(location);
   for(const category of state.catalog)addCategoryPlaceholder(state,location,category,undefined,now);
  }
 }else if(operation.action==='region'){
  const name=text(operation.name,'region name',100);
  if(state.regions.some(r=>norm(r.name)===norm(name)))fail('This region already exists.',409);
  state.regions.push({id:requestId,name});
 }else if(operation.action==='category'){
  const warehouse=warehouseFor(state,whid),scope=operation.scope;
  if(!['location','all'].includes(scope))fail('Choose whether to add the category to this location or all locations.');
  const category={name:text(operation.name,'supply category name',120),variant:text(operation.variant,'size or variant',80,false),unitCostCents:integer(operation.unitCostCents,'unit cost',0,100000000),lowStock:integer(operation.lowStock,'low-stock threshold')};
  const initialQuantity=integer(operation.initialQuantity??0,'starting quantity',0);
  let currentItem;
  if(scope==='location'){
   if(existingCategoryItem(state,warehouse.id,category))fail('This supply category already exists at this location.',409);
   const shared=state.catalog.find(c=>sameCategory(c,category));
   currentItem=addCategoryPlaceholder(state,warehouse,shared||category,requestId,now);
  }else{
   let shared=state.catalog.find(c=>sameCategory(c,category));
   if(shared&&state.warehouses.every(w=>existingCategoryItem(state,w.id,shared)))fail('This standard category already exists at every location.',409);
   if(!shared){shared={...category,id:requestId};state.catalog.push(shared)}
   for(const location of state.warehouses){
    const item=addCategoryPlaceholder(state,location,shared,undefined,now);
    if(location.id===warehouse.id)currentItem=item;
   }
  }
  // The category and any initial receipt share one revision-checked saved operation.
  // All other locations remain zero-quantity placeholders.
  if(initialQuantity>0)recordReceipt(warehouse,currentItem,initialQuantity);
 }else if(operation.action==='receive'){
  const warehouse=warehouseFor(state,whid);
  const quantity=integer(operation.quantity,'quantity',1);
  let item;
  if(operation.itemId)item=itemFor(state,operation.itemId,whid);
  else{
   const name=text(operation.name,'supply name',120),variant=text(operation.variant,'size or variant',80,false);
   if(state.items.some(i=>i.warehouseId===whid&&norm(i.name)===norm(name)&&norm(i.variant)===norm(variant)))fail('This item already exists. Choose it to add stock.');
   item={id:requestId,warehouseId:whid,name,variant,quantity:0,inventoryValueCents:0,unitCostCents:integer(operation.receiptUnitCostCents??operation.unitCostCents,'unit cost',0,100000000),lowStock:integer(operation.lowStock,'low-stock threshold'),verified:true};
   state.items.push(item);
  }
  recordReceipt(warehouse,item,quantity);
 }else if(operation.action==='count'){
  const warehouse=warehouseFor(state,whid),item=itemFor(state,operation.itemId,whid);
  const quantity=integer(operation.quantity,'physical count');
  const previousQuantity=item.quantity,delta=quantity-previousQuantity,previousValue=stockValue(item);
  const nextPrice=integer(operation.unitCostCents,'expected unit cost',0,100000000);
  const valueChange=delta<0?-releasedValue(item,-delta):delta*nextPrice;
  item.inventoryValueCents=previousValue+valueChange;
  item.quantity=quantity;item.verified=true;item.placeholder=false;item.updatedAt=now;
  item.unitCostCents=nextPrice;
  item.lowStock=integer(operation.lowStock,'low-stock threshold');
  movement({kind:'Stock count',warehouseId:whid,warehouseName:warehouse.name,regionId:warehouse.regionId,actor:actor(),date:day(operation.date),note:text(operation.note,'count or correction reason',500,true),lines:[{...itemLine(item,delta,delta?Math.round(valueChange/delta):nextPrice,valueChange),previousQuantity,newQuantity:quantity}]});
 }else if(operation.action==='deliver'){
  const warehouse=warehouseFor(state,whid);
  const destinationType=operation.destinationType??'Property';
  if(!['Property','CCS location','Person / other'].includes(destinationType))fail('Choose a delivery destination type.');
  let destination=null;
  if(destinationType==='CCS location'){
   destination=warehouseFor(state,operation.destinationWarehouseId);
   if(destination.id===warehouse.id)fail('Choose a different destination location.');
  }
  const destinationName=destination?destination.name:text(operation.destinationName??operation.property,'destination name',180);
  const enteredAddress=text(operation.address??'','delivery address',500,false);
  const address=text(enteredAddress||destination?.address||'','delivery address',500);
  const recipient=text(operation.recipient??'','receiving person or contact',120,false)||(destinationType==='Person / other'?destinationName:'');
  const contactPhone=text(operation.contactPhone??'','receiving contact phone',100,false);
  const date=day(operation.date),person=actor(),note=text(operation.note,'delivery notes',500,false);
  if(!Array.isArray(operation.lines)||!operation.lines.length||operation.lines.length>200)fail('Select at least one supply and quantity.');
  const seen=new Set();
  const lines=operation.lines.map(line=>{
   if(!line||typeof line!=='object')fail('Invalid delivery line.');
   const item=itemFor(state,line.itemId,whid);
   if(seen.has(item.id))fail('An item can only appear once per delivery.');
   seen.add(item.id);
   const quantity=integer(line.quantity,'delivery quantity',1);
   if(quantity>item.quantity)fail('Not enough '+item.name+' '+item.variant+' in stock. Available: '+item.quantity+'.',409);
   return {item,quantity};
  });
  const recordedLines=[];
  for(const {item,quantity} of lines){
   const amount=releasedValue(item,quantity),valueBefore=stockValue(item);
   const recorded=itemLine(item,quantity,Math.round(amount/quantity),amount);
   if(destination){
    // A completed CCS-to-CCS delivery is a stock transfer; keep both sides atomic.
    const shared=item.categoryId?state.catalog.find(c=>c.id===item.categoryId):null;
    const target=addCategoryPlaceholder(state,destination,shared||{name:item.name,variant:item.variant,unitCostCents:item.unitCostCents,lowStock:item.lowStock},undefined,now);
    if(target.quantity+quantity>1000000)fail('Receiving location quantity exceeds the supported inventory limit.');
    target.inventoryValueCents=stockValue(target)+amount;target.quantity+=quantity;target.placeholder=false;target.updatedAt=now;
    recorded.destinationItemId=target.id;
   }
   item.inventoryValueCents=valueBefore-amount;item.quantity-=quantity;item.updatedAt=now;recordedLines.push(recorded);
  }
  movement({kind:'Delivery',warehouseId:whid,warehouseName:warehouse.name,regionId:warehouse.regionId,
   destinationType,destinationName,property:destinationName,destinationWarehouseId:destination?.id||null,
   address,recipient,contactPhone,actor:person,date,note,lines:recordedLines});
 }else fail('Unknown supply action.');
 state.operations=[...(state.operations||[]),requestId].slice(-2000);
 return state;
}
