import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import './server.mjs';
import {chromium} from 'playwright';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const qa=mkdtempSync(join(tmpdir(),'vq-rescue-ui-')),project=fileURLToPath(new URL('../../',import.meta.url));
console.log('Test artifacts:',qa);
mkdirSync(qa+'/screens',{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.RESCUE_BROWSER_EXECUTABLE?{executablePath:process.env.RESCUE_BROWSER_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--ignore-gpu-blocklist','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:{width:1440,height:1000},geolocation:{latitude:21.03,longitude:105.81},permissions:['geolocation']});
const page=await context.newPage(),errors=[],results=[],a11y=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',dialog=>dialog.accept());
const origin='http://127.0.0.1:4333';
async function capture(name,screenshot=true){
 await page.waitForTimeout(350);
 const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2&&getComputedStyle(e).position!=='absolute').slice(0,8).map(e=>e.className)}));
 results.push({name,overflow});assert(overflow.scroll<=overflow.width+1,name+': horizontal overflow '+JSON.stringify(overflow));
 if(screenshot)await page.screenshot({path:qa+'/screens/'+name+'.png',fullPage:true});
 await page.addScriptTag({path:project+'/node_modules/axe-core/axe.min.js'});
 const audit=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});return r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({html:n.html,summary:n.failureSummary}))}));});
 a11y.push({name,violations:audit});
}
try {
 for(const width of [1440,390,768]){
  await page.setViewportSize({width,height:width===390?844:1000});
  for(const section of ['','requests','map','teams','history','reports','settings','audit','requests/vq-demo-20261217-req-1']){
   await page.goto(origin+'/staff/rescue'+(section?'/'+section:''));await page.locator('.rq-workspace').waitFor();
   await page.waitForFunction(()=>document.querySelector('.rq-workspace').children.length>2);
   await capture((section.replaceAll('/','-')||'overview')+'-'+width,width!==768);
  }
 }
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+'/rescue/new');await page.locator('.rq-wizard-progress').waitFor();
 await page.waitForFunction(()=>document.querySelector('input[type=number]')?.value!=='');
 await capture('create-location-mobile');
 await page.getByRole('button',{name:'Tiếp tục',exact:true}).click();
 await page.getByRole('button',{name:'Tiếp tục',exact:true}).click();
 assert(await page.getByText('Vui lòng chọn tình trạng xe.',{exact:true}).isVisible());
 await page.getByRole('radio',{name:'Hết ắc quy',exact:true}).check();
 await page.getByLabel('Hãng xe / dòng xe',{exact:true}).fill('Mitsubishi Xpander');
 await capture('create-incident-mobile');
 await page.getByRole('button',{name:'Tiếp tục',exact:true}).click();
 await page.getByLabel('Số điện thoại liên hệ *',{exact:true}).fill('0912345678');
 await capture('create-contact-mobile');
 await page.getByRole('button',{name:'Quay lại',exact:true}).click();
 assert.equal(await page.getByLabel('Hãng xe / dòng xe',{exact:true}).inputValue(),'Mitsubishi Xpander');
 await page.getByRole('button',{name:'Tiếp tục',exact:true}).click();
 await page.getByRole('button',{name:'Gửi yêu cầu cứu hộ',exact:true}).click();
 await page.waitForURL(/\/rescue\/[a-f0-9-]+/);await page.getByRole('heading',{name:'Theo dõi cứu hộ',exact:true}).waitFor();
 const trackingUrl=page.url();results.push({test:'wizard submission with actual local API, validation and retained values',passed:true,urlPath:new URL(trackingUrl).pathname});
 await capture('tracking-mobile');
 await page.setViewportSize({width:1440,height:1000});await capture('tracking-desktop');
 await page.goto(origin+'/staff/rescue-mobile');await page.getByText('Web Mobile dành cho tài khoản có vai trò nhân viên cứu hộ.').waitFor();await capture('staff-no-permission');
 await context.addCookies([{name:'qa-staff',value:'1',domain:'127.0.0.1',path:'/'}]);
 await page.goto(origin+'/staff/rescue-mobile');await page.locator('.rq-staff-nav').waitFor();await capture('staff-desktop');
 await page.setViewportSize({width:390,height:844});
 for(const [tab,label]of [['tasks','Nhiệm vụ'],['map','Bản đồ'],['history','Lịch sử'],['account','Tài khoản']]){
  await page.locator('.rq-staff-nav').getByRole('button',{name:label,exact:true}).click();await capture('staff-'+tab+'-mobile');
 }
 assert.equal(errors.length,0,errors.join('\n'));
} catch(error){results.push({failure:error.stack});await page.screenshot({path:qa+'/failure.png',fullPage:true});console.error(error);}
writeFileSync(qa+'/browser-results.json',JSON.stringify({results,a11y,errors},null,2));
console.log(JSON.stringify({checks:results.length,violations:a11y.filter(x=>x.violations.length).map(x=>({name:x.name,ids:x.violations.map(v=>v.id)})),errors,failures:results.filter(x=>x.failure)},null,2));
await browser.close();process.exit(results.some(x=>x.failure)?1:0);
