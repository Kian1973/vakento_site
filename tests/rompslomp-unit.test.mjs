import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mergeImportedData } from '../js/rompslomp.js';

let dir, server, base;
const batch='rompslomp-12345-abcd';
before(async()=>{
  dir=await fs.mkdtemp(path.join(os.tmpdir(),'vakento-import-test-'));
  process.env.VAKENTO_IMPORT_DIR=dir;
  process.env.VAKENTO_IMPORT_MAX_FILE='1000';
  process.env.VAKENTO_IMPORT_MAX_BATCH='1200';
  const { handleRompslompImport }=await import('../backend/rompslomp-import.mjs');
  server=createServer((req,res)=>handleRompslompImport(req,res,{user:{id:req.headers['x-test-user']||'dummy-user'}}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base='http://127.0.0.1:'+server.address().port+'/api/import/rompslomp/';
});
after(async()=>{if(server) await new Promise(resolve=>server.close(resolve));if(dir)await fs.rm(dir,{recursive:true,force:true});});
async function post(route,body,user='dummy-user'){
  const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-test-user':user},body:JSON.stringify(body)});
  return {status:r.status,...await r.json()};
}
async function upload(name,file, b=batch){
  const r=await fetch(base+'upload?'+new URLSearchParams({batch:b,naam:name}),{method:'POST',body:file});
  return {status:r.status,...await r.json()};
}
test('originele upload blijft behouden; herhalen mag, overschrijven niet',async()=>{
  const text='Naam;E-mail\nTest;test@example.invalid';
  assert.equal((await upload('contacten.csv',text)).status,200);
  assert.equal((await upload('contacten.csv',text)).status,200);
  assert.equal((await upload('contacten.csv',text+'x')).status,409);
  assert.equal(await fs.readFile(path.join(dir,'dummy-user',batch,'contacten.csv'),'utf8'),text);
});
test('import vereist recente analyse en respecteert accounts, nullen en creditbedragen',async()=>{
  const csv=['Factuurnummer;Datum;Klant;Omschrijving;Totaal incl btw;Totaal excl btw;Btw bedrag;Btw percentage;Status',
    'F-1;01-12-2026;Test;"regel 1\nregel 2";100,00;100,00;0,00;0;onbetaald',
    'F-2;02-12-2026;Test;Credit;-121,00;-100,00;-21,00;21;betaald',
    'F-3;03-12-2026;Test;Gemengd;110,00;100,00;10,00;;open'].join('\r\n');
  assert.equal((await upload('facturen.csv',csv)).status,200);
  assert.equal((await post('import',{batch,overwriteExisting:false})).status,409);
  const a=await post('analyse',{batch});
  assert.equal(a.status,200);assert.equal(a.summary.contacts,1);assert.equal(a.summary.invoices,2);
  assert.ok(a.warnings.some(x=>x.includes('niet eenduidig')));
  const result=await post('import',{batch,overwriteExisting:false,archiveOriginals:true});
  assert.equal(result.status,200);
  assert.equal(result.data.invoices[0].status,'open');
  assert.equal(result.data.invoices[0].regels[0].btw,0);
  assert.equal(result.data.invoices[0].titel,'regel 1\nregel 2');
  assert.equal(result.data.invoices[1].bedrag,-100);
  assert.equal(result.data.invoices[1].bedragInclBtw,-121);
  assert.equal(result.data.invoices[1].status,'betaald');
  assert.equal((await post('import',{batch,overwriteExisting:false},'ander')).status,409);
  assert.equal((await post('import',{batch,overwriteExisting:false},'dummy/user')).status,401);
  assert.ok(await fs.stat(path.join(dir,'dummy-user',batch,'archive','facturen.csv')));
  await upload('extra.pdf','fake');
  assert.equal((await post('import',{batch,overwriteExisting:false})).status,409);
});
test('batchlimiet telt echte bytes en upload kan niet verbergen achter foutieve naam',async()=>{
  const b='rompslomp-12345-efgh';
  assert.equal((await upload('first.pdf','a'.repeat(800),b)).status,200);
  assert.equal((await upload('second.pdf','b'.repeat(500),b)).status,413);
  assert.equal((await upload('.hidden.pdf','abc',b)).status,400);
});
test('lokale merge overschrijft bestaande facturen niet en meldt onvolledige API-antwoorden',()=>{
  const data={klanten:[{id:'oud',name:'Test'}],facturen:[{id:'oud-f',nr:'F-1',bedrag:123}],inkoop:[],uren:[],artikelen:[],klussen:[],ploeg:[]};
  const result={contacts:[{id:'nieuw',name:'Nieuwe klant'}],invoices:[{id:'dubbel',nr:'F-1',bedrag:900},{id:'nieuw-f',nr:'F-2',klantNaam:'Nieuwe klant',bedrag:100}],expenses:[],hours:[],products:[]};
  mergeImportedData(data,result);
  assert.equal(data.facturen[0].bedrag,123);assert.equal(data.facturen.length,2);
  assert.equal(data.facturen[1].klant,'nieuw');
  assert.throws(()=>mergeImportedData(data,{contacts:[]}),/Onvolledig importantwoord/);
});
