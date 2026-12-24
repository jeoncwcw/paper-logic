'use strict';
// Exercise the real browser library with synthetic files, accounts and delayed replies.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const root=path.resolve(__dirname,'..'),apple=process.env.ENGINE==='webkit';
const origin='http://127.0.0.1:32101';
const markup=fs.readFileSync(path.join(root,'macos/library.html'),'utf8')
  .replace('<script src="library.js">','<script src="web.js"></script><script src="library.js">');

async function run(page){
  const errors=[];
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(url.origin===origin){
      if(!file)return route.fulfill({contentType:'text/html',body:markup});
      if(['library.js','web.js','library.css'].includes(file))
        return route.fulfill({path:path.join(root,'macos',file)});
      if(['icons.css','type.css','pdf.css','pdf.js'].includes(file))
        return route.fulfill({path:path.join(root,'skills/paper-logic/assets',file)});
    }
    errors.push('Unexpected network request');return route.abort();
  });
  await page.addInitScript(()=>{
    window.requests=[];window.pending=[];window.accountsMock={codex:'connected',claude:'missing'};
    window.open=url=>requests.push({op:'open',url});
    const output=row=>new Response(JSON.stringify(row)+'\n');
    const items=['Exact title','Two editions','Two editions'].map((title,i)=>({
      title,id:'paper'+i,key:'papers/edition'+i,ready:true,notes:0}));
    window.fetch=async (route,{headers,body})=>{
      if(route==='presence')return new Response();
      if(route==='import'){
        requests.push({op:'import',name:headers['X-Filename'],size:headers['X-Size'],bytes:body.size});
        // Ignore abort so a stale success can still arrive after the next selection.
        return new Promise((resolve,reject)=>pending.push(file=>file?resolve(output({event:'file',file})):reject(Error())));
      }
      if(route!=='request')throw Error('Unexpected route');
      const req=JSON.parse(body);requests.push(req);
      if(req.op==='library')return output({state:'configured',folder:'/synthetic',items});
      if(req.op==='accounts')return output({state:'accounts',providers:accountsMock,models:{test:'Test model'},model:'test'});
      if(req.op==='login')return output({state:'account',agent:req.agent,connection:accountsMock[req.agent]});
      if(req.op==='preference')return output({state:'preference'});
      if(req.op==='read'&&req.file)return output({state:'confirm',title:req.file,key:'papers/'+req.file,id:req.file,paragraphs:3,steps:1});
      return output({state:'error',message:'Simulated stop'});
    };
  });
  await page.goto(origin);
  const last=()=>page.evaluate(()=>requests.at(-1));
  const calls=op=>page.evaluate(op=>requests.filter(row=>row.op===op).length,op);
  const click=s=>page.locator(s).click();
  const checked=()=>page.locator('input[name=provider]:checked').inputValue();
  const status=async claude=>{
    await page.evaluate(claude=>{accountsMock.claude=claude},claude);
    await click('#refresh');await page.waitForSelector('#refresh:enabled');
  };
  const shot=async name=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'import-'+name+'.png')});
  };
  const drop=name=>page.evaluate(name=>{
    const dataTransfer=new DataTransfer();
    dataTransfer.items.add(new File(['fake'],name));
    return !window.dispatchEvent(new DragEvent('drop',{dataTransfer,cancelable:true}));
  },name);
  const choose=async names=>{
    if(!await page.isVisible('#choose-file'))await click('#file');
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('#choose-file')]);
    await picker.setFiles(names.map(name=>({name,mimeType:'text/plain',buffer:Buffer.from('data')})));
  };
  const finish=file=>page.evaluate(file=>pending.shift()(file),file);
  await page.fill('#title','exact TITLE');await page.press('#title','Enter');
  assert.deepEqual(await last(),{op:'read',key:'papers/edition0',id:'paper0',agent:'codex'});
  await page.fill('#title','Two editions');await page.press('#title','Enter');
  assert.equal(await calls('read'),1);
  assert.equal(await page.locator('#candidates .row').count(),2);
  await click('#candidates .row:last-child');
  assert.equal((await last()).id,'paper2');
  assert.equal((await last()).public,undefined);

  await choose(['paper.tex','wrong.pdf']);
  assert.ok(await page.isVisible('#error'));assert.equal(await calls('import'),0);
  await choose(['paper.pdf','paper.tex']);
  assert.deepEqual(await last(),{op:'import',name:'paper.tex',size:'4',bytes:8});
  assert.ok(await page.isHidden('#error')&&await page.isVisible('#progress'));
  assert.ok(await page.evaluate(()=>document.querySelector('#compose').inert));
  await shot('waiting');
  assert.ok(await drop('ignored.pdf'));assert.equal(await calls('import'),1);
  await click('#cancel');assert.ok(await page.isHidden('#progress'));
  assert.equal(await calls('cancel'),0);
  await drop('chosen.tex');await finish('old.tex');
  assert.ok(await page.isVisible('#progress'));assert.equal(await calls('read'),2);
  await finish('chosen.tex');await page.waitForSelector('#selection');
  assert.equal(await page.textContent('#filename'),'chosen.tex');
  await drop('cancelled.pdf');await click('#cancel');await finish('cancelled.pdf');
  assert.equal(await page.textContent('#filename'),'chosen.tex');assert.equal(await calls('read'),3);

  await click('#settings');await click('#accounts label:last-child button');
  assert.match((await last()).url,/claude\.com/);assert.equal(await checked(),'codex');
  await status('intelOnly');
  assert.match(await page.textContent('#accounts label:last-child'),/Apple silicon/);
  assert.equal(await calls('login'),0);assert.equal(await checked(),'codex');
  await shot('arm-update');
  await status('signedOut');await click('#accounts label:last-child button');
  assert.equal((await last()).agent,'claude');assert.equal(await checked(),'codex');
  await click('#close');assert.match(await page.textContent('#notice'),/Codex/);
  await click('#analyse');
  const analysis=await last();
  assert.equal(analysis.agent,'codex');assert.equal(analysis.model,'test');assert.equal(analysis.analyze,'chosen.tex');

  await click('#settings');await page.press('input[value=codex]','ArrowDown');
  assert.equal(await checked(),'claude');
  assert.equal(await page.evaluate(()=>document.activeElement.value),'claude');
  await click('#close');assert.match(await page.textContent('#analyse'),/Sign in/);
  assert.ok(await page.isHidden('#error'));
  await shot('sign-in');await click('#analyse');await page.waitForSelector('#preferences');
  assert.equal(await calls('read'),4);
  await status('missing');await click('#close');assert.match(await page.textContent('#analyse'),/Set up/);
  await click('#analyse');await page.waitForSelector('#preferences');assert.equal(await calls('read'),4);
  await status('connected');await click('#close');assert.match(await page.textContent('#notice'),/Claude Code/);
  assert.ok(await page.isHidden('#runModel'));await click('#analyse');
  const changed=await last();
  assert.equal(changed.analyze,'chosen.tex');assert.equal(changed.agent,'claude');assert.equal(changed.model,undefined);
  await page.reload();await page.waitForSelector('#refresh:enabled',{state:'attached'});
  await click('#settings');assert.equal(await checked(),'claude');
  assert.deepEqual(errors,[]);
}

(async()=>{
  const b=apple?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  try{
    await run(await b.newPage({viewport:{width:760,height:600}}));
    console.log('Local title routing, provider identity, setup, pending drafts, import ordering and cancellation passed.');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
