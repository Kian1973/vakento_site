import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContactCsv, planContactImport, bindContacten, nextContactNumber } from '../js/contacten.js?v=repair20261227';
import { load, save, adoptSaved } from '../js/store.js?v=repair20261227';

const csv = 'Klantnummer;Type;Naam;Notitie\r\n1001;klant;Voorbeeld A;"twee; regels\r\nmet ""tekst"""\r\n1002;klant;Voorbeeld A;Andere relatie';
test('unieke klantnummers onderscheiden gelijknamige klanten, CSV-citaten blijven geldig', () => {
  const plan=planContactImport(parseContactCsv(csv), []);
  assert.equal(plan.additions.length,2);
  assert.equal(plan.additions[0].notitie,'twee; regels\r\nmet "tekst"');
  assert.equal(plan.additions[1].klantnr,'1002');
});
test('bestaande klanten blijven ongewijzigd en conflicten worden niet overschreven', () => {
  const existing=[{id:'a',klantnr:'1001',name:'Voorbeeld A',notitie:'Bewaren'},{id:'b',klantnr:'1002',name:'Iemand anders'}];
  const before=JSON.stringify(existing);
  const plan=planContactImport(parseContactCsv(csv), existing);
  assert.deepEqual(plan.skipped,['1001']);
  assert.deepEqual(plan.conflicts,['1002']);
  assert.deepEqual(plan.additions,[]);
  assert.equal(JSON.stringify(existing),before);
});
test('dubbele nummers, ontbrekende naam en kapotte rijen stoppen de hele import', () => {
  for(const raw of [
    'Klantnummer;Naam\n1;A\n1;B',
    'Naam\nA',
    'Klantnummer;Naam\n1;',
    'Klantnummer;Naam\n1;A;extra',
    'Klantnummer;Naam\n;A',
    'Klantnummer;Naam;Naam\n1;A;A',
    'Klantnummer;Naam\n1;"open'
  ]) assert.throws(()=>planContactImport(parseContactCsv(raw), []));
});

function makeStorage() {
  const map=new Map();
  return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
}
async function harness({approve=true, failAfterCommit=false, wrongUser=false,initialRemote=[],initialLocal=[]}={}) {
  globalThis.sessionStorage=makeStorage();
  globalThis.localStorage=makeStorage();
  globalThis.window={};
  globalThis.confirm=()=>approve;
  sessionStorage.setItem('vakento.uid','test-owner');
  const data=load();
  data.klanten.push(...initialLocal);
  data.facturen.push({id:'f',nr:'F123',bedrag:123});
  data.klussen.push({id:'k',titel:'Bewaren'});
  save(data);
  const remote=[...initialRemote], calls=[];
  let fail=failAfterCommit;
  globalThis.fetch=async (path,options)=>{
    const u=new URL(path,'http://127.0.0.1');
    calls.push([options.method,u.pathname]);
    if(u.pathname==='/api/me') return Response.json({id:wrongUser?'other':'test-owner',paid:true,email:'test@example.invalid'});
    if(u.pathname==='/api/contacts' && options.method==='GET') return Response.json({contacts:remote});
    if(u.pathname==='/api/contacts' && options.method==='POST') {
      const row={...JSON.parse(options.body),id:'remote-'+(remote.length+1)};
      remote.push(row);
      if(fail){fail=false;throw new Error('network error after commit');}
      return Response.json({contact:row});
    }
    throw new Error('unexpected request');
  };
  const handlers={};
  const list={isConnected:true,innerHTML:''};
  const input={value:'',addEventListener:(name,fn)=>handlers[name]=fn};
  const root={
    querySelector(sel) {return sel==='[data-contact-list]'?list:sel==='[data-contact-import]'?input:null;},
    querySelectorAll(){return [];}
  };
  const messages=[];
  bindContacten(root,{data,toast:s=>messages.push(s)});
  await new Promise(resolve=>setImmediate(resolve)); // init GET completed
  const run=raw=>handlers.change({target:{files:[{text:async()=>raw}],value:''}});
  return {run,remote,calls,messages,data};
}
test('annuleren voert geen POST uit',async()=>{
  const h=await harness({approve:false});
  await h.run(csv);
  assert.equal(h.remote.length,0);
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,0);
});
test('herhaalde import maakt geen dubbele contacten en bewerkt geen administratie',async()=>{
  const h=await harness();
  await h.run(csv);
  await h.run(csv);
  assert.equal(h.remote.length,2);
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,2);
  const data=load();
  assert.equal(data.klanten.length,2);
  assert.deepEqual(data.facturen,[{id:'f',nr:'F123',bedrag:123}]);
  assert.deepEqual(data.klussen,[{id:'k',titel:'Bewaren'}]);
});
test('onduidelijk netwerkantwoord stopt; herstart controleert server en maakt geen duplicaat',async()=>{
  const h=await harness({failAfterCommit:true});
  await h.run(csv);
  assert.equal(h.remote.length,1);
  assert.ok(h.messages.some(s=>s.includes('Import gestopt')));
  await h.run(csv);
  assert.equal(h.remote.length,2);
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,2);
});
test('afwijkende sessie blokkeert de import',async()=>{
  const h=await harness({wrongUser:true});
  await h.run(csv);
  assert.equal(h.remote.length,0);
});
test('beschadigde lokale opslag wordt niet gewist of overschreven',async()=>{
  const h=await harness();
  const key='vakento.v3.test-owner';
  localStorage.setItem(key,'{kapot');
  await h.run(csv);
  assert.equal(h.remote.length,0);
  assert.equal(localStorage.getItem(key),'{kapot');
});

test('na contactimport blijft de bestaande app-administratie opslaan', async () => {
  const h=await harness();
  await h.run(csv);
  h.data.facturen.push({id:'f2',nr:'F124',bedrag:55});
  save(h.data);
  assert.equal(load().klanten.length,2);
  assert.equal(load().facturen.length,2);
});
test('adoptie weigert onopgeslagen wijziging, oude snapshot of ander account', async () => {
  const h=await harness();
  const old=load(), fresh=load();
  fresh.klanten.push({id:'example',name:'Voorbeeld'});
  assert.throws(()=>adoptSaved(h.data,fresh));
  save(fresh);
  assert.throws(()=>adoptSaved(h.data,old));
  sessionStorage.setItem('vakento.uid','another');
  const other=load();
  assert.throws(()=>adoptSaved(h.data,other));
  sessionStorage.setItem('vakento.uid','test-owner');
  adoptSaved(h.data,fresh);
  h.data.facturen.push({id:'f2'});
  save(h.data);
  assert.equal(load().klanten.length,1);
});
test('CSV met ongeldige betaaltermijn wordt geweigerd; nul dagen blijft geldig', () => {
  assert.throws(()=>planContactImport(parseContactCsv('Klantnummer;Naam;Betaaltermijn\n1;A;-2'),[]));
  const p=planContactImport(parseContactCsv('Klantnummer;Naam;Betaaltermijn\n1;A;0'),[]);
  assert.equal(p.additions[0].betaaltermijn,0);
});

test('gedeeltelijke serverreactie behoudt adres, telefoon en betaaltermijn',async()=>{
  const h=await harness({initialLocal:[{id:'one',name:'Oud',adres:'Bewaren',tel:'123',land:'België',betaaltermijn:0,notitie:'Bewaren',klantnr:'1020'}],initialRemote:[{id:'one',name:'Nieuw'}]});
  assert.deepEqual(load().klanten,[{id:'one',name:'Nieuw',adres:'Bewaren',tel:'123',land:'België',betaaltermijn:0,notitie:'Bewaren',klantnr:'1020'}]);
});
test('nieuw klantnummer ligt boven bestaande nummers, ook bij verwijderde rijen',()=>{
  assert.equal(nextContactNumber([{klantnr:'1001'},{customer_number:'1044'},{id:'geen-nummer'}]),'1045');
  assert.equal(nextContactNumber([]),'1001');
});
