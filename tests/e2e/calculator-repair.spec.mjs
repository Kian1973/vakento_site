import { test, expect } from '@playwright/test';

test.use({locale:'nl-NL',serviceWorkers:'block',storageState:{cookies:[],origins:[]}});

async function fixture(page, { paid=false, quotaAvailable=true }={}) {
  const base = new URL(test.info().project.use.baseURL);
  expect(['localhost','127.0.0.1']).toContain(base.hostname);
  let used=0, statusCalls=0, consumeCalls=0;
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base.origin) return route.abort();
    if(url.pathname==='/api/me') return route.fulfill({json:{paid}});
    if(url.pathname==='/api/public-calculators/status'){
      statusCalls++;
      return route.fulfill({status:quotaAvailable?200:503,json:{limit:3,used,remaining:3-used}});
    }
    if(url.pathname==='/api/public-calculators/consume'){
      consumeCalls++;
      if(used>=3)return route.fulfill({status:409,json:{limit:3,used,remaining:0,allowed:false}});
      used++;
      return route.fulfill({json:{limit:3,used,remaining:3-used,allowed:true}});
    }
    return route.continue();
  });
  return ()=>({used,statusCalls,consumeCalls});
}

test('drie gratis berekeningen delen hetzelfde serverquotum @ci',async({page})=>{
  const count=await fixture(page);
  await page.goto('/calculators.html');
  await expect(page.locator('#remaining')).toContainText('Nog 3 gratis berekeningen');
  await page.locator('#hour-form button[type=submit]').click();
  await expect(page.locator('#remaining')).toContainText('Nog 2 gratis berekeningen');
  await page.goto('/schilder-en-kluscalculator.html');
  await expect(page.locator('#remaining')).toContainText('Nog 2 gratis berekeningen');
  await page.locator('#calculate').click();
  await expect(page.locator('#remaining')).toContainText('Nog 1 gratis berekening');
  await expect(page.locator('#result')).toBeVisible();
  await page.goto('/calculators.html');
  await page.locator('#profit-form button[type=submit]').click();
  await expect(page.locator('#remaining')).toContainText('Je 3 gratis berekeningen zijn gebruikt');
  await expect(page.locator('#member-gate')).toBeVisible();
  expect(count().used).toBe(3);
  await page.reload();
  await expect(page.locator('#hour-form button[type=submit]')).toBeDisabled();
});

test('betaalde leden kunnen rekenen wanneer de gratis quotumservice uitvalt @ci',async({page})=>{
  const count=await fixture(page,{paid:true,quotaAvailable:false});
  await page.goto('/calculators.html');
  await expect(page.locator('#remaining')).toContainText('onbeperkt rekenen');
  await page.locator('#hour-form button[type=submit]').click();
  await expect(page.locator('#hour-form + .result')).toBeVisible();
  await page.goto('/schilder-en-kluscalculator.html');
  await expect(page.locator('#remaining')).toContainText('onbeperkt rekenen');
  await page.locator('#calculate').click();
  await expect(page.locator('#result')).toBeVisible();
  expect(count()).toEqual({used:0,statusCalls:0,consumeCalls:0});
});

test('gratis quotumservice niet beschikbaar betekent geen gratis gebruik @ci',async({page})=>{
  const count=await fixture(page,{quotaAvailable:false});
  for(const [path,button] of [['/calculators.html','#hour-form button[type=submit]'],['/schilder-en-kluscalculator.html','#calculate']]){
    await page.goto(path);
    await expect(page.locator('#remaining')).toContainText('tijdelijk niet beschikbaar');
    await expect(page.locator(button)).toBeDisabled();
  }
  expect(count()).toEqual({used:0,statusCalls:2,consumeCalls:0});
});
