/** A bounded, manually started local test. A single tab stays open across real
 * time, local process restarts, unsent drafts and simulated service failures.
 * Usage: [ENGINE=webkit] node tests/long-session.cjs [minutes] [rounds] */
'use strict';
const {chromium,webkit}=require('playwright-core');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const path=require('node:path');
const sleep=require('node:timers/promises').setTimeout;
const minutes=Number(process.argv[2]||0),rounds=Number(process.argv[3]||6);
assert.ok(Number.isFinite(minutes)&&minutes>=0&&minutes<=1440);
assert.ok(Number.isSafeInteger(rounds)&&rounds>=3&&rounds<=144);
const run=async()=>{
  const browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  const proc=spawn(process.env.PYTHON||'python3',['-B',path.join(__dirname,'reader_fixture.py')],{stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
  async function server(action){
    if(action)proc.stdin.write(action+'\n');
    const row=await lines.next();
    assert.ok(!row.done,'The local fixture stopped');
    return JSON.parse(row.value);
  }
  try{
    const {url}=await server(),origin=new URL(url).origin;
    const p=await browser.newPage({viewport:{width:1260,height:768},reducedMotion:'reduce'});
    const errors=[];let denied=0,retried=0;
    p.setDefaultTimeout(12000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()===403)retried++});
    await p.route(/^https?:/,r=>{
      if(new URL(r.request().url()).origin===origin)return r.continue();
      denied++;return r.abort();
    });
    const click=s=>p.locator(s).first().click();
    const wait=s=>p.locator(s).first().waitFor({state:'visible'});
    const q=p.locator('[name=question]');
    const saved=()=>p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
    const draft=n=>'Is the claim still justified after comparison '+n+'?';
    await p.goto(url+'#paragraph/p5/s12');
    await click('.point-kicker .ask-summary');
    await click('.focus-line .quiet-action[aria-pressed]');
    await p.locator('.compare-picker').selectOption('s6');
    await q.fill(draft(0));
    const start=Date.now(),elapsed=()=>Math.round((Date.now()-start)/1000);
    let extras=0;
    for(let i=0;i<=rounds;i++){
      const until=start+Math.ceil(60000*minutes*i/rounds);
      while(Date.now()<until)await sleep(Math.min(60000,until-Date.now()));
      assert.equal(await q.inputValue(),draft(i),'Unsent draft changed');
      assert.equal(await p.locator('.pair-compared').getAttribute('data-sid'),'s6');
      if(i)await p.locator('.exchange').first().evaluate(node=>{window.firstExchange=node});
      if(i%3===1){
        assert.equal((await server('restart')).url,url);
      }else if(i%3===2){
        await server('pause');await click('.compose .send');
        await p.locator('.chat-status').filter({hasText:/offline|retry/i}).waitFor();
        assert.equal(await q.inputValue(),draft(i));
        assert.equal((await server('start')).url,url);
      }
      const sent=Date.now();
      await click('.compose .send');
      await p.locator('.exchange .answer').filter({hasText:'Example answer '+(i+1)}).waitFor();
      const replyMs=Date.now()-sent;
      if(i)assert.ok(await p.locator('.exchange').first().evaluate(node=>window.firstExchange===node),'Replaced past answers');
      const after=await server('status');
      assert.equal(after.calls.length,i+1,'Duplicated or missing question');
      assert.deepEqual(after.calls.at(-1),['codex','s12','s6',Math.min(4,i)]);
      await click('#notes');await saved();
      if(i%4===0){
        await click('.add-note');await p.getByLabel('Note text').fill('Check the evidence '+i);
        await click('.book-save');await saved();extras++;
      }
      const checkpoint=await server('status');
      assert.equal(checkpoint.entries,i+1+extras);
      await click('[aria-label="Close notes"]');
      await q.fill(draft(i+1));
      if(i%3===0){
        await p.reload();await wait('[name=question]');await q.focus();await wait('.comparison');
        assert.equal(await p.locator('.exchange').count(),i+1);
      }
      const width=[900,1350,1100,820][i%4];
      await p.setViewportSize({width,height:i%2?640:885});
      await p.locator('.ask-resize').press(i%2?'ArrowUp':'ArrowDown');
      assert.equal(p.context().pages().length,1);
      assert.deepEqual(errors,[]);assert.equal(denied,0);
      console.log(JSON.stringify({utc:new Date().toISOString(),round:i,elapsed:elapsed(),answers:after.calls.length,
        notes:extras,retried,tabs:1,replyMs,externalRequests:denied,errors:errors.length}));
    }
    assert.ok(retried>0,'No stale key was exercised');
    assert.ok(Date.now()-start>=minutes*60000);
    console.log('PASS '+elapsed()+' seconds in one local '+browser.browserType().name()+' reader');
  }finally{
    proc.stdin.end('stop\n');
    if(proc.exitCode===null)await once(proc,'exit');
    await browser.close();
  }
};
run().catch(e=>{console.error(e.message.replace(/\/read\/[\w-]+/g,'/read/[private]'));process.exitCode=1});
