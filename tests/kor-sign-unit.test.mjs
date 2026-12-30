import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newDocument,documentLines,isKor,KOR_TEXT} from '../js/kor.js';
import {invoiceCalc} from '../js/boekhouding-plus.js';
import {invoiceTotals,ubl} from '../js/boekhouder.js';
import {htmlOfferte,htmlFactuur} from '../js/papier.js';
import {signingSnapshot,addSignature,fullySigned,hasSignatures} from '../js/offerte-handtekeningen.js';

globalThis.window={};
const data=()=>({firm:'Voorbeeldbedrijf',papier:{btw:'NL123',voet:'Prijzen excl. btw. Offerte 30 dagen geldig.'},klanten:[{id:'c',name:'Voorbeeldklant'}],taxSettings:{kor:true}});
const doc=()=>({id:'o1',nr:'OFF-1040',klant:'c',titel:'Werkzaamheden',status:'concept',datum:'2026-12-30',dag:'2026-12-30',regels:[{tekst:'Werk',aantal:2,stukprijs:500,bedrag:1000,btw:21},{tekst:'Materiaal',bedrag:100.50,btwVerlegd:true,btw:'verlegd'}]});
const signature='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NgYGD4DwABBAEAJmNCqAAAAABJRU5ErkJggg==';
const sign=(o,snapshot,role,name)=>addSignature(o,snapshot,{role,name,consent:true,image:signature},new Date('2026-12-30T12:00:00.000Z'));

test('KOR is afzonderlijk regime; bedragen en historische documenten blijven behouden',()=>{
 const d=data(), old=doc(), original=JSON.stringify(old);
 const fresh=newDocument(d,old);
 assert.equal(JSON.stringify(old),original);
 assert.equal(isKor(old),false); assert.equal(isKor(fresh),true);
 assert.equal(fresh.regels.every(r=>r.btw===0&&!r.btwVerlegd&&r.btwRegime==='kor'),true);
 assert.deepEqual(invoiceCalc(fresh),{ex:1100.5,vat:0,gross:1100.5});
 assert.equal(invoiceTotals(fresh).gross,1100.5);
 d.taxSettings.kor=false;
 assert.equal(invoiceTotals(fresh).gross,1100.5);
 assert.equal(invoiceTotals(old).gross,1310.5);
 assert.equal(isKor(newDocument(d,doc())),false);
});
test('KOR PDF en offerte tonen bedrag en vrijstelling, geen btw-tarief of btw-nummer',()=>{
 const d=data(), f=newDocument(d,doc());
 for(const html of [htmlFactuur(d,f),htmlOfferte(d,f)]){
   assert.ok(html.includes(KOR_TEXT)); assert.match(html,/1\.100,50/);
   assert.doesNotMatch(html,/0% btw|21% btw|Btw verlegd over|Totaal incl\. btw|Totaal excl\. btw|NL123|Prijzen excl\. btw/);
 }
 const xml=ubl(d,f);
 assert.match(xml,/<cbc:ID>E<\/cbc:ID>/);
 assert.doesNotMatch(xml,/<cbc:ID>Z<\/cbc:ID>|<cbc:ID>AE<\/cbc:ID>/);
 assert.ok(xml.includes(KOR_TEXT));
 assert.match(xml,/<cbc:PayableAmount currencyID="EUR">1100\.50<\/cbc:PayableAmount>/);
});
test('ook facturen zonder regels, aanbetaling en termijn behouden het KOR-bedrag',()=>{
 const d=data(), f=newDocument(d,{id:'f',titel:'Aanbetaling',bedrag:300,btw:21});
 assert.equal(invoiceTotals(f).gross,300);
 assert.equal(documentLines({...f,regels:[]})[0].btw,0);
 assert.equal(invoiceCalc({...f,regels:[],bedrag:120}).gross,120);
});
test('twee verschillende rollen tekenen dezelfde vastgelegde versie',()=>{
 const d=data(), o=newDocument(d,doc()), snapshot=signingSnapshot(d,o);
 const first=sign(o,snapshot,'uitvoerder','Uitvoerder A');
 assert.equal(first.status,'wacht op ondertekening');
 assert.equal(hasSignatures(first),true);assert.equal(fullySigned(first),false);
 assert.throws(()=>sign(first,snapshot,'uitvoerder','Uitvoerder B'),/al getekend/);
 assert.throws(()=>addSignature(first,snapshot,{role:'klant',name:'Klant B',consent:false,image:signature}),/akkoord/);
 assert.throws(()=>sign(first,{...snapshot,firm:'Gewijzigd'},'klant','Klant B'),/gewijzigd/);
 const second=sign(first,snapshot,'klant','Klant B');
 assert.equal(second.status,'akkoord');assert.equal(fullySigned(second),true);
 assert.equal(first.ondertekening.handtekeningen.klant,undefined);
 d.firm='Nieuwe firma'; d.klanten[0].name='Nieuwe naam';
 const html=htmlOfferte(d,{...second,titel:'Gewijzigde titel'});
 assert.match(html,/Voorbeeldbedrijf/);assert.match(html,/Voorbeeldklant/);
 assert.match(html,/Uitvoerder A/);assert.match(html,/Klant B/);
 assert.doesNotMatch(html,/Gewijzigde titel|Nieuwe firma|Nieuwe naam/);
});
test('klant mag ook als eerste tekenen',()=>{
 const d=data(),o=doc(),snap=signingSnapshot(d,o);
 const first=sign(o,snap,'klant','Klant A');
 assert.equal(fullySigned(first),false);
 assert.equal(fullySigned(sign(first,snap,'uitvoerder','Uitvoerder A')),true);
});
test('0%-offerte toont alleen totaal, zonder ten onrechte KOR te vermelden',()=>{
 const d=data(), o=doc(); o.regels=[{tekst:'Werk',bedrag:100,btw:0}];
 const html=htmlOfferte(d,o);
 assert.match(html,/<td>Totaal<\/td>/);
 assert.doesNotMatch(html,/0% btw|Totaal incl\. btw|Totaal excl\. btw|Prijzen excl\. btw|kleineondernemersregeling/);
 // Factuur met regulier 0%-tarief blijft een gewone 0%-factuur.
 assert.match(htmlFactuur(d,o),/0% btw/);
 assert.match(ubl(d,o),/<cbc:ID>Z<\/cbc:ID>/);
});
