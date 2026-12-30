import { test, expect } from '@playwright/test';

test.use({ locale: 'nl-NL', serviceWorkers: 'block', storageState: {cookies: [], origins: []} });

const user = { id: 'repair-test-user', name: 'Testbedrijf', email: 'test@example.invalid', paid: true };
const key = 'vakento.v3.' + user.id;
const base = () => new URL(test.info().project.use.baseURL);

test.beforeEach(async ({ page }) => {
  expect(['localhost', '127.0.0.1']).toContain(base().hostname);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base().origin) return route.abort();
    if (url.pathname === '/api/me') return route.fulfill({ json: user });
    if (url.pathname === '/api/contacts') return route.fulfill({ json: { contacts: [] } });
    if (url.pathname === '/api/cloud') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status:404, json: { error: 'Test API ontbreekt' } });
    return route.continue();
  });
});

async function seed(page) {
  await page.goto('/');
  return page.evaluate(async ({ key, user }) => {
    sessionStorage.setItem('vakento.uid', user.id);
    const { load, save } = await import('/js/store.js');
    const data = load();
    data.klanten = [{ id:'local-1', name:'Bestaande klant' }, { id:'local-2', name:'Andere klant' }];
    data.klussen = [{ id:'klus-1', klant:'local-1', title:'Bestaande opdracht', people:[] }];
    data.facturen = [{ id:'fac-1', klant:'local-2', nr:'FAC-880', bedrag:12.34, status:'open' }];
    save(data);
    return JSON.parse(localStorage.getItem(key));
  }, { key, user });
}

test('lege contactenlijst verwijdert niets en doet geen automatische POST @ci', async ({ page }) => {
  const before = await seed(page);
  const apiWrites = [];
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/contacts' && r.method() !== 'GET') apiWrites.push(r.method()); });
  await page.goto('/werk.html#/contacten');
  await expect(page.locator('[data-contacts-db-text]')).toContainText('2 lokale contacten bewaard');
  await expect(page.locator('[data-contact-list]')).toContainText('Bestaande klant');
  expect(apiWrites).toEqual([]);
  const after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  expect(after.klanten).toEqual(before.klanten);
  expect(after.klussen).toEqual(before.klussen);
  expect(after.facturen).toEqual(before.facturen);
});

test('gedeeltelijke serverlijst voegt toe zonder bestaande relaties te verbreken @ci', async ({ page }) => {
  const before = await seed(page);
  await page.route('**/api/contacts', route => route.fulfill({ json:{contacts:[{id:'server-3',name:'Servercontact'}]} }));
  await page.goto('/werk.html#/contacten');
  await expect(page.locator('[data-contact-list]')).toContainText('Servercontact');
  await expect(page.locator('[data-contact-list]')).toContainText('Bestaande klant');
  const after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  expect(after.klanten.map(c=>c.id)).toEqual(['local-1','local-2','server-3']);
  expect(after.klussen).toEqual(before.klussen);
  expect(after.facturen).toEqual(before.facturen);
});

test('ongeldig sessieantwoord opent geen administratie @ci', async ({ page }) => {
  const before = await seed(page);
  await page.route('**/api/me?*', route => route.fulfill({ json:{ paid:true,email:user.email } }));
  await page.goto('/werk.html');
  await expect(page.locator('#stage')).toContainText('gebruikers-ID');
  expect(await page.evaluate(()=>sessionStorage.getItem('vakento.uid'))).toBeNull();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)).toEqual(before);
  expect(await page.evaluate(()=>localStorage.getItem('vakento.v3'))).toBeNull();
});

test('serverstoring toont fout in plaats van abonnementsredirect @ci', async ({ page }) => {
  await page.route('**/api/me?*', route => route.fulfill({ status:500, json:{error:'Teststoring'} }));
  await page.goto('/werk.html');
  await expect(page.locator('#stage')).toContainText('server is tijdelijk niet bereikbaar');
  expect(new URL(page.url()).pathname).toBe('/werk.html');
});

test('onjuiste opslagvorm wordt niet overschreven en centen blijven zichtbaar @ci', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async ({ key, user }) => {
    sessionStorage.setItem('vakento.uid', user.id);
    const { load, euro } = await import('/js/store.js');
    const inputs = ['', 'null', '[]', '{"klanten":{}}'];
    const untouched = inputs.map(raw=>{
      localStorage.setItem(key,raw);
      try {load(); return false;} catch {return localStorage.getItem(key)===raw;}
    });
    return {untouched, amount:euro(12.34)};
  }, { key, user });
  expect(result.untouched).toEqual([true,true,true,true]);
  expect(result.amount).toContain('12,34');
});

test('FAQ verwijst naar de bestaande sectie @ci', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a[href="#veelgestelde-vragen"]')).toHaveCount(1);
  await expect(page.locator('#veelgestelde-vragen')).toBeAttached();
});

test('mobiele app gebruikt juiste gebruiker bij verouderde sessie-ID @ci', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(()=>{sessionStorage.setItem('vakento.uid','oude-sessie');localStorage.setItem('vakento.app.recent','[{"title":"Oude privébestanden","path":"privé"}]');});
  await page.goto('/app.html');
  await expect(page.locator('[data-app-user]')).toHaveText(user.name);
  expect(await page.evaluate(()=>sessionStorage.getItem('vakento.uid'))).toBe(user.id);
  await expect(page.locator('[data-recent]')).not.toContainText('Oude privébestanden');
  expect(await page.evaluate(()=>localStorage.getItem('vakento.app.recent'))).not.toBeNull();
});

test('aanbetalingspercentage verschijnt voordat de factuur is opgeslagen @ci', async ({ page }) => {
  await seed(page);
  await page.goto('/facturen.html');
  const form=page.locator('[data-factuur-editor]');
  await expect(form).toBeVisible();
  await form.locator('[name="factuurSoort"]').selectOption('aanbetaling');
  await expect(form.locator('[data-aanbetaling-percentage]')).toBeVisible();
  await form.locator('[name="bedragBasis"]').fill('1000');
  await form.locator('[name="aanbetalingPercentage"]').fill('40');
  await form.locator('[name="btw"]').selectOption('9');
  await expect(form.locator('[data-aanbetaling-incl]')).toContainText('436,00');
});

test('alle hoofdmodules openen zonder JavaScript-crash met testadministratie @ci', async ({ page }) => {
  await seed(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Niet opslaan, uploaden, factureren of betalen in deze test.
  for (const hash of ['', '/bord', '/klussen', '/contacten', '/offertes', '/facturen',
    '/uren','/ploeg','/spullen','/winst','/berichten','/brein','/inkoop','/stam',
    '/geld','/geld-overzicht','/meer','/boekhouding','/boekhouding-plus','/boekhouder',
    '/calculatie','/belastingcontrole','/ritten','/taken','/cloud','/slim','/rompslomp']) {
    await page.goto('/werk.html?repair-route='+encodeURIComponent(hash)+'#'+(hash||'/'));
    await expect(page.locator('#stage h1').first(), hash).toBeVisible();
    await expect(page.locator('#stage'), hash).not.toContainText('Vakento kon dit onderdeel niet laden');
  }
  expect(errors).toEqual([]);
});

test('Rompslomp kan lokaal importeren zonder bestaande facturen te wijzigen @ci', async ({page})=>{
  test.setTimeout(30000);
  page.setDefaultTimeout(10000);
  const before=await seed(page);
  let uploaded=0, analysed=0, imported=0;
  let batch;
  const data={contacts:[{id:'romp-c-new',name:'Importklant'}],invoices:[
    {id:'duplicate',nr:'FAC-880',bedrag:999},
    {id:'romp-f-new',nr:'FAC-881',klantNaam:'Importklant',bedrag:100,regels:[{tekst:'Test',bedrag:100,btw:0}],status:'open'}
  ],expenses:[],hours:[],products:[],documents:[]};
  const summary={contacts:1,invoices:2,expenses:0,hours:0,products:0,documents:0};
  await page.route('**/api/import/rompslomp/**',async route=>{
    const url=new URL(route.request().url()), name=url.pathname.split('/').pop();
    if(name==='status')return route.fulfill({json:{ok:true}});
    if(name==='upload'){uploaded++;batch=url.searchParams.get('batch');return route.fulfill({json:{ok:true,batch}});}
    if(name==='analyse'){analysed++;return route.fulfill({json:{batch,summary,warnings:[],duplicates:{}}});}
    if(name==='import'){imported++;return route.fulfill({json:{ok:true,batch,summary,data}});}
    return route.fulfill({status:404,json:{error:'Onbekend'}});
  });
  const contactWrites=[];
  page.on('request',req=>{if(new URL(req.url()).pathname==='/api/contacts'&&req.method()!=='GET')contactWrites.push(req.method());});
  await page.goto('/werk.html#/meer');
  await page.locator('#cookie-bar [data-cookie="needed"]').click();
  await expect(page.locator('#cookie-bar')).toHaveCount(0);
  await page.getByRole('link',{name:/Rompslomp importeren/}).click();
  await expect(page.locator('#stage h1')).toContainText('Overstappen van Rompslomp');
  await page.locator('[data-rompslomp-files]').setInputFiles({name:'facturen.csv',mimeType:'text/csv',buffer:Buffer.from('Factuurnummer;Bedrag\nFAC-881;100')});
  await page.locator('[data-rompslomp-analyse]').click();
  await expect(page.locator('[data-rompslomp-import]')).toBeDisabled();
  await page.locator('[data-rompslomp-confirm]').check();
  await page.locator('[data-rompslomp-import]').click();
  await expect(page.locator('[data-rompslomp-result]')).toContainText('Import opgeslagen in deze browser');
  const after=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  expect(after.facturen[0]).toEqual(before.facturen[0]);
  expect(after.facturen.map(f=>f.nr)).toEqual(['FAC-880','FAC-881']);
  expect(after.klanten.map(c=>c.id)).toEqual(['local-1','local-2','romp-c-new']);
  expect([uploaded,analysed,imported]).toEqual([1,1,1]);
  expect(contactWrites).toEqual([]);
});

test('KOR-documenten en dubbele ondertekening op locatie @ci', async ({page})=>{
  await seed(page);
  await page.goto('/offertes.html');
  page.on('dialog',d=>d.accept());
  await page.locator('[data-kor-settings] [name=kor]').check();
  await page.locator('[data-kor-settings] button').click();
  const offer=page.locator('[data-offerte-editor]');
  await offer.locator('[name=titel]').fill('KOR-testofferte');
  await offer.locator('[name=regel_tekst]').fill('Werk');
  await offer.locator('[name=regel_prijs_incl]').fill('100');
  await expect(offer.locator('[data-offer-incl]')).toContainText('100,00');
  await expect(offer.locator('[name=regel_btw]')).toBeHidden();
  await offer.locator('button[type=submit]').click();
  for(const [role,name] of [['uitvoerder','Test uitvoerder'],['klant','Test klant']]){
    await page.locator('[data-sign-offerte$="|'+role+'"]').click();
    const dialog=page.locator('dialog[open]');
    await dialog.locator('[name=naam]').fill(name);
    const box=await dialog.locator('canvas').boundingBox();
    await page.mouse.move(box.x+20,box.y+30);
    await page.mouse.down();
    await page.mouse.move(box.x+100,box.y+65,{steps:5});
    await page.mouse.move(box.x+150,box.y+30,{steps:5});
    await page.mouse.up();
    await dialog.locator('[name=akkoord]').check();
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toBeHidden();
    const o=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).offertes[0],key);
    expect(o.ondertekening.handtekeningen[role].naam).toBe(name);
    expect(o.status).toBe(role==='klant'?'akkoord':'wacht op ondertekening');
    await expect(page.locator('[data-offerte-delete]')).toBeDisabled();
  }
  await page.goto('/facturen.html');
  const invoice=page.locator('[data-factuur-editor]');
  await invoice.locator('[name=titel]').fill('KOR-aanbetaling');
  await invoice.locator('[name=bedragBasis]').fill('1000');
  await invoice.locator('[name=factuurSoort]').selectOption('aanbetaling');
  await invoice.locator('[name=aanbetalingPercentage]').fill('40');
  await expect(invoice.locator('[data-aanbetaling-incl]')).toContainText('400,00');
  await invoice.locator('button[type=submit]').click();
  const state=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  expect(state.facturen[0].btwRegime).toBe('kor');
  expect(state.facturen[0].bedrag).toBe(400);
  expect(state.facturen[1].nr).toBe('FAC-880');
  expect(state.facturen[1].bedrag).toBe(12.34);
});
