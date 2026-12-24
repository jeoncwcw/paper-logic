/** Two independent browser processes and origins, one private notebook. No accounts. */
'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {chromium,webkit}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const report=path.resolve(process.argv[2]||'examples/demo/report.html');
const palette=['sage','sky','lilac','orange','rose','teal','slate','gold'];
const rounds=Number(process.argv[3]||palette.length),minutes=Number(process.argv[4]||0);
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const color=(p,c)=>p.evaluate(k=>Array.from(CSS.highlights.get('ink-'+k)||[],r=>r.toString()),c);
const until=(p,c,n=1)=>p.waitForFunction(([k,n])=>(CSS.highlights.get('ink-'+k)?.size||0)===n,[c,n]);
const pin=p=>p.locator('.annotation-pin').first();
const shot=async(p,key)=>{
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'sync-'+key+'.png')});
};
async function highlight(p,activeColor){
  await p.locator('#sentence-s12').scrollIntoViewIfNeeded();
  await p.evaluate(()=>{
    const text=id=>Array.from(document.getElementById('sentence-'+id).childNodes).find(x=>x.nodeType===3);
    const range=new Range();range.setStart(text('s12'),46);range.setEnd(text('s13'),13);
    getSelection().removeAllRanges();getSelection().addRange(range);
  });
  await p.click(activeColor?'#ink-bar [data-ink='+activeColor+']':'#selection-actions [data-ink=gold]');
}
async function run(){
  const child=spawn(process.env.PYTHON||'python3',['-B',path.join(__dirname,'reader_fixture.py'),report],
    {stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  async function issue(line){
    if(line)child.stdin.write(line+'\n');
    return JSON.parse((await lines.next()).value);
  }
  const browsers=[],errors=[],times=[],counts={read:0,watch:0,change:0};
  let step='start';
  try{
    await issue();
    const {url,peer}=await issue('peer');
    assert.notEqual(new URL(url).origin,new URL(peer).origin);
    async function reader(browser,address,shell){
      browsers.push(browser);
      const page=await browser.newPage({viewport:{width:1230,height:790},reducedMotion:'reduce'});
      page.setDefaultTimeout(6800);
      page.on('pageerror',e=>errors.push(e.message));
      await page.route(/^https?:/,r=>{
        const req=r.request(),u=new URL(req.url());
        if(u.origin!==new URL(address).origin){errors.push('Unexpected request');return r.abort()}
        if(u.pathname==='/notebook')counts[req.method()==='GET'?'read':'change']++;
        if(u.pathname==='/notebook/watch')counts.watch++;
        return r.continue();
      });
      await page.goto(address+'?'+shell+'=1#paragraph/p5/s12');
      await page.waitForFunction(()=>!document.hidden&&document.fonts.status==='loaded');
      await page.evaluate(()=>{window.resets=0;addEventListener('focus',()=>window.resets++)});
      return page;
    }
    const chrome=()=>chromium.launch({chromiumSandbox:true,
      ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
    const useWebKit=(process.env.ENGINE||(process.platform==='darwin'?'chrome':'webkit'))==='webkit';
    console.log('Notebook readers: Chrome and '+(useWebKit?'WebKit':'a second Chrome process'));
    const a=await reader(await chrome(),url,'library');
    const b=await reader(await (useWebKit?webkit.launch():chrome()),peer,'desktop');
    const start=Date.now(),initial=await b.locator('#page').evaluate(e=>e.scrollTop);
    step='highlight across two sentences';
    await highlight(a);
    const exact=['caused better retention.','Students chos'];
    await until(b,'gold',2);assert.deepEqual(await color(b,'gold'),exact);
    assert.equal(await b.evaluate(()=>window.resets),0);
    assert.equal(await b.locator('#page').evaluate(e=>e.scrollTop),initial);
    let previous='gold';
    for(let i=0;i<rounds;i++){
      step='recolor '+i;
      if(minutes>0)await wait(Math.max(0,start+(i+1)*minutes*60000/rounds-Date.now()));
      const [editor,observer]=i%2?[a,b]:[b,a],key=palette[i%palette.length];
      if(i===0)await pin(observer).click();
      await pin(editor).click();
      const now=Date.now();
      await editor.click('.annotation-card [data-ink='+key+']');
      await until(observer,key,2);times.push(Date.now()-now);
      assert.deepEqual(await color(observer,key),exact);
      assert.deepEqual(await color(observer,previous),[]);
      await observer.locator('.annotation-card').waitFor({state:'hidden'});
      if(i===0)await shot(observer,'incoming');
      previous=key;
      console.log(JSON.stringify({utc:new Date().toISOString(),round:i+1,ink:key,latency:times.at(-1),counts,errors:errors.length}));
    }
    step='delete from the browser';
    await pin(a).click();await button(a,'Remove highlight').click();await button(a,'Confirm removal').click();
    await until(b,previous,0);await pin(b).waitFor({state:'detached'});
    step='undo a continuous highlight in both readers';
    await b.click('#highlighter');await highlight(b,'gold');await until(a,'gold',2);
    await button(b,'Undo last highlight').click();await until(a,'gold',0);
    step='preserve a local editor when the skill adds a note';
    await highlight(b,'gold');await until(a,'gold',2);await pin(a).click();await button(a,'Add note').click();
    const editor=a.getByLabel('Note text'),memo='Compare selection bias with the earlier control.';
    await editor.fill(memo);
    await highlight(b,'sky');
    await until(a,'sky',2);
    await issue('note');await a.locator('.annotation-pin[data-at=s1]').waitFor({state:'attached'});
    assert.equal(await editor.inputValue(),memo);assert.ok(await editor.evaluate(e=>e===document.activeElement));
    await a.click('.book-save');await a.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
    assert.equal(await a.locator('.note-row').count(),2,'A color edit split a note or hid the skill edit');
    assert.deepEqual(await color(a,'sky'),exact);
    await a.click('[aria-label="Close notes"]');
    step='prevent undo from discarding a newer note';
    await b.locator('.annotation-pin[data-at=s12][aria-label*="highlight with note"]').waitFor({state:'attached'});
    await button(b,'Undo last highlight').click();
    await b.locator('#notice').filter({hasText:'Kept the newer version'}).waitFor();
    assert.equal((await issue('read-highlight'))[0].text,memo);
    assert.deepEqual(await color(b,'sky'),exact);
    await b.locator('#ink-bar').getByText('Done').click();
    console.log('Both readers saw undo. A new comment in the other window took precedence.');
    step='move the note without losing the color';
    await b.click('.annotation-pin[data-at=s12]');
    if(!await button(b,'Move').isVisible()){
      await b.locator('.annotation-card').waitFor({state:'hidden'});await b.click('.annotation-pin[data-at=s12]');
    }
    await button(b,'Move').click();await b.selectOption('.place-note select','s9');await b.click('.confirm-place');
    await a.locator('.annotation-pin[data-at=s9]').waitFor({state:'attached'});await until(a,'sky');
    await a.click('.annotation-pin[data-at=s9]');await a.locator('.annotation-card').getByText(memo).waitFor();
    await shot(a,'moved');await button(a,'Remove highlight').click();await until(b,'sky',0);
    await b.click('.annotation-pin[data-at=s9]');await b.locator('.annotation-card').getByText(memo).waitFor();
    await button(b,'Show in Notes').click();
    const row=b.locator('.note-row').filter({hasText:memo});
    await row.getByText('Delete',{exact:true}).click();await row.getByText('Delete note',{exact:true}).click();
    await a.locator('.annotation-pin[data-at=s9]').waitFor({state:'detached'});
    step='a disconnected library keeps a pending mark, then syncs after restart';
    await issue('pause');await highlight(a);await until(a,'gold',2);
    await a.locator('#storage.trouble').waitFor();await shot(a,'paused');
    assert.deepEqual(await color(b,'gold'),[]);
    assert.equal((await issue('start')).url,url);
    if(await a.locator('#storage.trouble').isVisible()){
      await a.click('#storage');
      if(await button(a,'Retry').isVisible())await button(a,'Retry').click();else await a.keyboard.press('Escape');
    }
    await until(b,'gold',2);await a.locator('#storage.trouble').waitFor({state:'hidden'});
    await b.click('.annotation-pin[data-at=s12]');
    await button(b,'Remove highlight').click();await button(b,'Confirm removal').click();
    await until(a,'gold',0);
    const status=await issue('status');
    assert.equal(status.entries,1);assert.equal(status.calls.length,0);assert.ok(counts.watch>=2);
    step='read a long notebook during a remote update';
    for(let i=0;i<9;i++)await issue('note');
    await a.click('#notes');await a.locator('.note-row').nth(9).waitFor();
    const id=await a.locator('.note-row').nth(6).getAttribute('data-record');
    const entry=p=>p.locator('.note-row[data-record="'+id+'"]');
    await entry(a).evaluate(el=>el.scrollIntoView({block:'center'}));
    await button(entry(a),'Delete').click();
    const top=(await entry(a).boundingBox()).y;
    await issue('note');await a.locator('.note-row').nth(10).waitFor();
    assert.ok(await button(entry(a),'Keep').evaluate(el=>el===document.activeElement));
    assert.ok(Math.abs((await entry(a).boundingBox()).y-top)<2,'Incoming entry displaced the visible note');
    await button(entry(a),'Keep').click();
    assert.ok(await button(entry(a),'Delete').evaluate(el=>el===document.activeElement));
    await a.keyboard.press('Enter');
    if(!await b.locator('.book-list').isVisible())await b.click('#notes');
    await button(entry(b),'Edit').click();
    await b.getByLabel('Note text').fill('Updated by the other reader.');await b.click('.book-save');
    await entry(a).getByText('Updated by the other reader.').waitFor();
    assert.equal(await button(entry(a),'Delete note').count(),0,'Stale delete confirmation survived an edit');
    assert.ok(await a.locator('.book-list').evaluate(el=>el.contains(document.activeElement)));
    await shot(a,'notebook');
    assert.equal((await issue('status')).entries,11);
    console.log('Incoming edits kept the visible note and focus. A changed note cancelled its old delete confirmation.');
    step='a real skill command shares a highlight and reads a new color';
    const [created]=await issue('highlight');
    for(const page of [a,b]){
      await until(page,'sage');assert.deepEqual(await color(page,'sage'),[exact[0]]);
      await page.getByText('Check the control group.',{exact:true}).waitFor();
    }
    await b.click('.annotation-pin[data-at=s12]');await b.click('.annotation-card [data-ink=lilac]');
    await until(a,'lilac');await until(a,'sage',0);
    const read=await issue('read-highlight');
    assert.equal(read.length,1);assert.equal(read[0].id,created.id);
    assert.equal(read[0].target,'pin:lilac:46:s12:70');
    assert.equal(read[0].text,'Check the control group.');
    console.log('Skill selection and note reached both readers. The skill read the color change on the same ID.');
    step='replay queued colors without restoring an obsolete note';
    const note=p=>p.locator('.note-row[data-record="'+created.id+'"]');
    const save=p=>p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
    const repaint=async(p,ink)=>{
      await p.click('.annotation-pin[data-at=s12]');
      await p.click('.annotation-card [data-ink='+ink+']');await until(p,ink);
    };
    for(const [offline,online,colors,remove] of [[a,b,['sky','gold']],[b,a,['sage','lilac','sky']],[a,b,['sage','gold'],true]]){
      await offline.route('**/notebook',route=>route.request().method()==='POST'?route.abort():route.fallback());
      for(const shade of colors){
        await repaint(offline,shade);
        await offline.locator('.book-sync.trouble').waitFor();
      }
      if(remove){
        await button(note(offline),'Delete').click();await button(note(offline),'Delete note').click();
        await note(offline).waitFor({state:'detached'});await offline.locator('.book-sync.trouble').waitFor();
      }
      await button(note(online),'Edit').click();
      const updated=remove?'Keep the newer results.':'Check assignment before treatment '+colors.length;
      await online.getByLabel('Note text').fill(updated);
      await online.click('.book-save');await save(online);
      assert.equal((await issue('read-highlight'))[0].text,updated);
      await offline.unroute('**/notebook');
      await offline.locator('.book-sync').click();await save(offline);
      const changes=await issue('read-highlight');
      assert.equal(changes.length,1);assert.equal(changes[0].id,created.id);
      assert.equal(changes[0].text,updated,'An earlier color change undid the other reader’s edit');
      assert.equal(changes[0].target,'pin:'+colors.at(-1)+':46:s12:70');
      for(const page of [offline,online]){
        await note(page).getByText(updated,{exact:true}).waitFor();
        await until(page,colors.at(-1));
      }
    }
    console.log('Both readers preserved a remote edit through queued recolors and a stale delete.');
    step='reconnect during the next edit after a genuine conflict';
    for(const [offline,online,resume] of [[a,b,false],[b,a,true]]){
      const before=await issue('read-highlight');
      const start=async (p,text)=>{
        await button(note(p),'Edit').click();await p.getByLabel('Note text').fill(text);
      };
      await offline.route('**/notebook',r=>r.request().method()==='POST'?r.abort():r.fallback());
      const local='Local conclusion '+before.length,remote='Another reader’s conclusion '+before.length;
      await start(offline,'Early local pass');await offline.click('.book-editor .book-save');
      await offline.locator('.book-sync.trouble').waitFor();
      await start(offline,local);
      if(resume)await offline.keyboard.press('Escape');
      await start(online,remote);await online.click('.book-editor .book-save');await save(online);
      await offline.unroute('**/notebook');
      await offline.evaluate(()=>dispatchEvent(new Event('online')));
      await offline.waitForFunction(()=>!Object.keys(localStorage).some(k=>k.includes(':sync:')));
      if(resume){
        await offline.reload();await save(offline);await offline.locator('.note-draft').click();
      }
      assert.equal(await offline.getByLabel('Note text').inputValue(),local);
      await offline.click('.book-editor .book-save');await save(offline);
      const after=await issue('read-highlight');
      assert.equal(after.length,before.length+1);assert.equal(after.find(x=>x.id===created.id).text,remote);
      assert.ok(after.some(x=>x.text===local));assert.ok(!after.some(x=>x.text==='Early local pass'));
      for(const p of [online,offline])await p.getByText(local,{exact:true}).waitFor();
    }
    console.log('The open editor and a reopened draft continued their own copy during a real conflict.');
    for(const page of [a,b])assert.equal(page.context().pages().length,1);
    assert.deepEqual(errors,[]);
    console.log('Shared highlight, color, note, skill edit, move, removal and restart passed.',{maxMs:Math.max(...times),counts});
  }catch(e){console.error(step);for(const [i,b] of browsers.entries())await shot(b.contexts()[0].pages()[0],'failed-'+i);throw e}
  finally{child.stdin.end('stop\n');for(const browser of browsers)await browser.close()}
}
async function fromMac(){
  const fs=require('node:fs');
  const base=process.env.PAPER_LOGIC_MAC_CHECK;
  assert.ok(base&&base===process.argv[3]&&process.env.PAPER_LOGIC_MAC_PAIRED==='1');
  const signal=path.join(base,'.browser-test');
  for(let i=0;i<400&&!fs.existsSync(signal);i++)await wait(100);
  const url=new URL(fs.readFileSync(signal,'utf8'));
  fs.unlinkSync(signal);
  assert.ok(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port&&!url.username&&!url.password&&
    /^\/[\w-]{43}\/$/.test(url.pathname)&&!url.search&&/^#saved\/[a-f0-9]{32}\/.+\/s44$/.test(url.hash));
  const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
  try{
    const p=await browser.newPage({viewport:{width:1180,height:800},reducedMotion:'reduce'});
    p.setDefaultTimeout(9000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.name));
    await p.route(/^https?:/,r=>{
      const u=new URL(r.request().url());
      if(u.origin===url.origin||u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port)return r.continue();
      errors.push('External request');return r.abort();
    });
    await p.goto(url.href);
    await p.waitForSelector('#sentence-s44.picked');
    assert.notEqual(new URL(p.url()).origin,url.origin);
    assert.equal(await p.evaluate(()=>document.referrer),'');
    await p.evaluate(()=>window.loaded=document);
    await until(p,'gold');assert.deepEqual(await color(p,'gold'),['corner error']);
    assert.equal(await p.inputValue('[name=question]'),'');
    await shot(p,'from-mac');
    // A type or width change can place the table note on a separate line.
    const mark=p.locator('.annotation-pin[data-at=s44]:is(.gold,.sage)');
    await mark.click();await p.click('.annotation-card [data-ink=lilac]');
    await until(p,'sage');assert.deepEqual(await color(p,'sage'),['corner error']);
    await shot(p,'from-mac-green');
    await mark.click();await button(p,'Remove highlight').click();await button(p,'Confirm removal').click();
    await until(p,'sage',0);
    const paper=path.join(base,'Papers','papers','Inside MoCA4D','report.html');
    const notes=(...args)=>JSON.parse(require('node:child_process').execFileSync(process.env.PYTHON||'python3',
      ['-B','skills/paper-logic/scripts/paper.py','notes',paper,'--sentence','s44','--json',...args],{encoding:'utf8'})).items;
    const [added]=notes('--highlight','blue','--selection','error','--occurrence','2',
      '--add','Corner error falls while rotation error rises.');
    assert.match(added.target,/^pin:sky:\d+:s44:\d+:src$/);
    const offer=async label=>{
      await p.waitForFunction(()=>{
        if(document.querySelector('.from-mac'))return true;
        dispatchEvent(new Event('focus'));
      },null,{polling:300});
      assert.match(await p.innerText('.from-mac'),label);
      assert.equal(await p.inputValue('[name=question]'),'');
      assert.ok(await p.evaluate(()=>window.loaded===document));
    };
    await offer(/Marked passage .*14\/2/);
    await button(p,'Open here').click();
    await p.locator('.annotation-pin.sky[aria-current=location]').click();
    assert.equal(await p.innerText('.annotation-card .occurrence'),'Match 2 of 2');
    await p.click('.annotation-card [data-ink=gold]');
    await until(p,'gold');
    console.log('Received the highlighted word in Chrome and changed just the second error.');
    await until(p,'lilac');
    await p.locator('.annotation-pin.lilac[data-at=s44]').click();
    assert.equal(await p.innerText('.annotation-card .occurrence'),'Match 2 of 2');
    assert.equal(await p.locator('.annotation-entry:has(.occurrence) p').innerText(),added.text);
    assert.ok(await p.evaluate(()=>{
      const r=[...CSS.highlights.get('ink-lilac')][0];
      return r.toString()==='error'&&r.startContainer.data.slice(0,r.startOffset).endsWith('rotation ');
    }));
    await shot(p,'rotation-note');
    await p.keyboard.press('Escape');
    await offer(/Table S9.*ΔRME.*\+0\.386/);
    assert.equal(await p.locator('#drawer[open]').count(),0);
    await button(p,'Open here').click();
    await p.locator('.cell-hit button[aria-pressed=true]').waitFor();
    assert.equal((await p.innerText('.cell-hit button')).replace(/\s+/g,' '),'+0.386 [+0.020, +0.746]');
    await shot(p,'table-from-mac');
    await p.keyboard.press('Escape');
    await p.locator('.annotation-pin.lilac[data-at=s44]').click();
    await button(p,'Remove highlight').click();
    await until(p,'lilac',0);
    await offer(/Motion example/);
    assert.equal(await p.locator('#sentence-s59.picked').count(),1);
    const saved=notes().find(x=>x.id===added.id);
    assert.equal(saved.id,added.id);assert.equal(saved.text,added.text);
    assert.equal(saved.target,added.target.replace(':sky:',':plain:'));
    console.log('Skill, native reader and Chrome agreed on the second error in S44 and kept the same margin note.');
    await shot(p,'mac-offer');
    await button(p,'Open here').click();
    await p.locator('[data-anchor=result][aria-pressed=true]').waitFor();
    assert.equal(await p.inputValue('.scrub'),'38');
    assert.equal(await p.getAttribute('.motion-car','aria-pressed'),'false');
    await shot(p,'mac-example');
    assert.ok(await p.evaluate(()=>window.loaded===document));
    assert.equal(p.context().pages().length,1);assert.deepEqual(errors,[]);
    assert.equal(await p.evaluate(()=>window.readingWarning()),'');
    assert.equal(await p.innerText('#storage'),'Practice notes');
    await p.click('#home');
    await p.locator('#papers .row').first().waitFor();
    assert.ok(new URL(p.url()).origin===url.origin&&!new URL(p.url()).hash);
    assert.equal(p.context().pages().length,1);assert.deepEqual(errors,[]);
    console.log('One Chrome tab received the exact Mac reading, two colors and a parked car at 38%, kept drafts separate and returned to the library.');
  }finally{await browser.close()}
}
(process.argv[2]==='--from-mac'?fromMac():run()).catch(e=>{
  console.error(String(e.stack||e).replace(/http:\S+/g,'[local reader]'));process.exitCode=1;
});
