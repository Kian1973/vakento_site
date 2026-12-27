import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVakentoProPayment,getMolliePayment,isMolliePaymentPaid,molliePaymentMetadata} from '../server/mollie.mjs';

test('Mollie-aanvraag en betaalstatus via fictieve API, geen externe betaling', async(t)=>{
  const prior={api:process.env.MOLLIE_API_KEY,base:process.env.VAKENTO_BASE_URL,amount:process.env.VAKENTO_PRO_AMOUNT};
  t.after(()=>{
    for(const [k,v] of Object.entries({MOLLIE_API_KEY:prior.api,VAKENTO_BASE_URL:prior.base,VAKENTO_PRO_AMOUNT:prior.amount})) {
      if(v===undefined)delete process.env[k];else process.env[k]=v;
    }
  });
  process.env.MOLLIE_API_KEY='test_fictief';
  process.env.VAKENTO_BASE_URL='https://vakento.nl';
  process.env.VAKENTO_PRO_AMOUNT='19.95';
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push({url,options});
    return new Response(JSON.stringify(options.method==='POST'?
      {id:'tr_fictief',status:'open',_links:{checkout:{href:'https://example.invalid/betalen'}}}:
      {id:'tr_fictief',status:'paid',metadata:{userId:'fictieve-user',token:'fictief-token'}}),{status:200});
  });
  await assert.rejects(createVakentoProPayment({userId:'fictieve-user'}),/token/);
  const p=await createVakentoProPayment({userId:'fictieve-user',token:'fictief-token'});
  assert.equal(p.paymentId,'tr_fictief');
  const body=JSON.parse(calls[0].options.body);
  assert.deepEqual(body.amount,{currency:'EUR',value:'19.95'});
  assert.equal(body.metadata.userId,'fictieve-user');
  assert.equal(new URL(body.redirectUrl).searchParams.get('token'),'fictief-token');
  assert.equal(isMolliePaymentPaid(p),false);
  const actual=await getMolliePayment(p.paymentId);
  assert.equal(isMolliePaymentPaid(actual),true);
  assert.equal(molliePaymentMetadata(actual).userId,'fictieve-user');
  await assert.rejects(getMolliePayment('invalid'),/Ongeldig/);
});
