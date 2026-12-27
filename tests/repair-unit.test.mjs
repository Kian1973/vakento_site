import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { load, save, euro, klant } from '../js/store.js';
import { mergeContacts, parseContactCsv } from '../js/contacten.js';
import { me, hasWorkspaceAccess, setSessionIdentity, clearSessionIdentity } from '../js/api.js';
import { htmlFactuur } from '../js/papier.js';
import { invoiceTotals, ubl } from '../js/boekhouder.js';
import { invoiceCalc } from '../js/boekhouding-plus.js';

function storage() {
  const values = new Map();
  return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};
}
beforeEach(()=> {
  globalThis.window={};
  globalThis.localStorage=storage();
  globalThis.sessionStorage=storage();
  sessionStorage.setItem('vakento.uid','test');
});

test('alle opgeslagen data blijft bij foutieve JSON of structuur onaangetast', ()=>{
  for(const raw of ['','{','null','[]','{"klanten":{}}']) {
    localStorage.setItem('vakento.v3.test',raw);
    assert.throws(()=>load(),/beschadigd|onleesbaar/i);
    assert.equal(localStorage.getItem('vakento.v3.test'),raw);
  }
});
test('opslag per account en centen',()=>{
  const data=load();data.klanten.push({id:42,name:'Voorbeeld'});save(data);
  assert.equal(klant(load(),'42').name,'Voorbeeld');
  sessionStorage.setItem('vakento.uid','ander');
  assert.equal(load().klanten.length,0);
  sessionStorage.setItem('vakento.uid','test');
  assert.equal(load().klanten.length,1);
  assert.match(euro(65.43),/65,43/);
});
test('lege en gedeeltelijke contactenlijst bewaart lokale IDs en records',()=>{
  const local=[{id:1,name:'A',extra:'archief'},{id:'oud-2',name:'B'}];
  assert.deepEqual(mergeContacts(local,[]),{contacts:local,localOnly:2});
  const result=mergeContacts(local,[{id:'1',name:'A bijgewerkt'},{id:'3',name:'C'}]);
  assert.deepEqual(result,{contacts:[{id:1,name:'A bijgewerkt',extra:'archief'},local[1],{id:'3',name:'C'}],localOnly:1});
  assert.throws(()=>mergeContacts(local,[{id:'a'},{id:'a'}]),/dubbele/i);
});
test('CSV met puntkomma, komma, geciteerde en meerregelige velden',()=>{
  assert.deepEqual(parseContactCsv('Naam;Notitie\r\n"Jan; Piet";"regel 1\nregel ""2"""'),[['Naam','Notitie'],['Jan; Piet','regel 1\nregel "2"']]);
  assert.deepEqual(parseContactCsv('Naam,Adres\n"A,B","C"'),[['Naam','Adres'],['A,B','C']]);
  assert.throws(()=>parseContactCsv('Naam;Notitie\n"Niet afgesloten'),/aanhalingsteken/);
});
test('serverfout is geen geldige sessie; gast is wel herkenbaar',async()=>{
  globalThis.fetch=async()=>new Response('{"error":"storing"}',{status:500});
  assert.deepEqual(await me(),{paid:false,sessionUnavailable:true});
  globalThis.fetch=async()=>new Response('{"error":"niet ingelogd"}',{status:401});
  assert.deepEqual(await me(),{paid:false});
  assert.equal(hasWorkspaceAccess({paid:true,email:'t@example.invalid'}),false);
  assert.equal(hasWorkspaceAccess({paid:true,email:'t@example.invalid',id:'1'}),true);
  assert.throws(()=>setSessionIdentity({paid:true,email:'t@example.invalid'}),/gebruikers-ID/);
  setSessionIdentity({paid:true,email:'t@example.invalid',id:'1'});
  assert.equal(sessionStorage.getItem('vakento.uid'),'1');
  clearSessionIdentity();
  assert.equal(sessionStorage.getItem('vakento.uid'),null);
});
test('berekening en export behouden 0%, verlegd en centen',()=>{
  const data=load();data.klanten=[{id:'c',name:'Test',land:'NL'}];
  const f={id:'f',nr:'FAC-880',klant:'c',titel:'Werk',dag:'2026-12-27',regels:[
    {tekst:'9%',bedrag:100.01,btw:9},
    {tekst:'21%',bedrag:80.02,btw:21},
    {tekst:'0%',bedrag:10.20,btw:0},
    {tekst:'verlegd',bedrag:50.10,btw:'verlegd'}
  ]};
  const totals=invoiceTotals(f);
  assert.equal(totals.net,240.33);assert.equal(totals.vat,25.80);assert.equal(totals.gross,266.13);
  assert.deepEqual(invoiceCalc(f),{ex:240.33,vat:25.8,gross:266.13});
  assert.match(htmlFactuur(data,f),/266,13/);
  const x=ubl(data,f);assert.match(x,/<cbc:ID>AE<\/cbc:ID>/);assert.match(x,/<cbc:ID>Z<\/cbc:ID>/);
  assert.match(x,/<cbc:PayableAmount currencyID="EUR">266.13<\/cbc:PayableAmount>/);
  assert.equal(invoiceTotals({bedrag:50,btw:0}).gross,50);
  assert.equal(invoiceCalc({bedrag:50,btwVerlegd:true}).gross,50);
});
test('een verouderd tabblad kan geen recentere administratie overschrijven',()=>{
  const first=load(), second=load();
  first.klanten.push({id:'c',name:'Nieuwe klant'});save(first);
  second.facturen.push({id:'f',nr:'FAC-880'});
  assert.throws(()=>save(second),/elders gewijzigd/);
  const actual=load();
  assert.equal(actual.klanten.length,1);assert.equal(actual.facturen.length,0);
  sessionStorage.setItem('vakento.uid','andere');
  assert.throws(()=>save(first),/andere of niet-gecontroleerde sessie/);
  assert.equal(localStorage.getItem('vakento.v3.andere'),null);
});
