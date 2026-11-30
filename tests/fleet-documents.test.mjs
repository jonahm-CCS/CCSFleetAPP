import test from 'node:test';
import assert from 'node:assert/strict';
import {vehicleDocuments,driverInsuranceDocuments} from '../fleet-documents.js';
const docs=['CO','GA','NC','TX','SC','FL'].map(plateState=>({id:plateState,plateState,scope:'plate-state-insurance',active:true}));
test('all six plate states select only their matching card, including future vehicles',()=>{
 for(const plateState of ['CO','GA','NC','TX','SC','FL'])assert.deepEqual(vehicleDocuments({id:'new',plateState},docs).map(d=>d.id),[plateState]);
 assert.equal(vehicleDocuments({id:'new',plateState:'VA'},docs).length,0);
 assert.equal(vehicleDocuments({id:'new',plateState:''},docs).length,0);
 assert.equal(vehicleDocuments({id:'new',plateState:' North Carolina '},docs)[0].id,'NC');
});
test('driver cards change on reassignment, plate state changes, departure and disposal',()=>{
 const driver={id:'d',name:'Example'},a={id:'a',plateState:'NC',driverId:'d'},b={id:'b',plateState:'TX'};
 const ids=()=>driverInsuranceDocuments(driver,[a,b],docs).map(x=>x.document.id);
 assert.deepEqual(ids(),['NC']);a.driverId='';b.driverId='d';assert.deepEqual(ids(),['TX']);
 b.plateState='GA';assert.deepEqual(ids(),['GA']);driver.archived=true;assert.deepEqual(ids(),[]);
 driver.archived=false;b.operationalState='Disposed';assert.deepEqual(ids(),[]);delete b.operationalState;b.driverId='';assert.deepEqual(ids(),[]);
 a.driver=driver.name;assert.deepEqual(ids(),[]); // Name text alone is not a confirmed assignment.
});
test('replacement hides old shared card without dropping vehicle-specific documents',()=>{
 const documents=[...docs,{id:'old',scope:'plate-state-insurance',plateState:'NC',active:false},{id:'registration',vehicleId:'v'}];
 assert.deepEqual(vehicleDocuments({id:'v',plateState:'NC'},documents).map(d=>d.id),['registration','NC']);
 assert.deepEqual(driverInsuranceDocuments({id:'pool',isServiceDriver:true},[{id:'v',section:'Services',plateState:'NC',driver:'Service Driver'}],documents),[]);
});
