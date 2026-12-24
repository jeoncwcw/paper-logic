/** Run the shipped preview launcher. Both HTTP servers and all files are disposable. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline');
const {once}=require('node:events');
const {chromium,webkit}=require('playwright-core');
const waitFor=require('node:timers/promises').setTimeout;

// Optional real-time test of a managed reader. The page sends its usual
// presence signal while the user leaves a question unsent. No synthetic
// requests extend the reader's idle timeout.
async function holdDraft(p,minutes){
  const field=p.locator('[name=question]'),draft='What limits this geometric argument?';
  await field.fill(draft);
  let pulses=0;
  p.on('response',r=>{if(new URL(r.url()).pathname==='/presence'&&r.ok())pulses++});
  const start=Date.now(),end=start+Math.round(minutes*60000);
  do{
    await waitFor(Math.min(end-Date.now(),600000));
    assert.equal(await field.inputValue(),draft);
    assert.equal(p.context().pages().length,1);
    assert.equal(await p.locator('.annotation-pin[data-at=s22]').count(),1);
    console.log(JSON.stringify({utc:new Date().toISOString(),seconds:Math.floor((Date.now()-start)/1000),
      pulses,draft:'intact',tabs:1}));
  }while(Date.now()<end);
  if(minutes>=3)assert.ok(pulses>0,'The page sent no presence signal');
  await p.locator('.compose .send').click();
  await p.locator('.exchange').filter({hasText:draft}).locator('.answer').waitFor();
  await p.locator('.history-open').click();
  await p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
  await p.locator('[aria-label="Close notes"]').click();
}

// Keep only the library open. No tab, browser or request keeps the managed
// reader alive. Observe its local marker without contacting the server.
async function closedInterval(minutes,folder){
  const papers=path.join(folder,'papers'),leases=[];
  for(const dir of fs.readdirSync(papers)){
    const root=path.join(papers,dir,'.paper-logic');
    if(!fs.existsSync(root))continue;
    for(const id of fs.readdirSync(root)){
      const sub=path.join(root,id);
      if(!fs.statSync(sub).isDirectory())continue;
      for(const name of fs.readdirSync(sub))if(/^\.active-\d+$/.test(name))leases.push(path.join(sub,name));
    }
  }
  assert.equal(leases.length,1);
  const marker=leases[0],book=path.join(path.dirname(marker),'notebook.json'),saved=fs.readFileSync(book);
  const start=Date.now(),elapsed=()=>Math.floor((Date.now()-start)/1000);
  for(const target of new Set([0,43140,43260,Math.round(minutes*60)])){
    if(target>minutes*60)continue;
    await waitFor(Math.max(0,target*1000-(Date.now()-start)));
    const active=fs.existsSync(marker);
    assert.ok(fs.readFileSync(book).equals(saved),'Closed notebook changed');
    console.log(JSON.stringify({utc:new Date().toISOString(),seconds:elapsed(),active,tabs:0,notebook:'intact'}));
    if(target<=43140)assert.ok(active,'The local reader exited too early');
    if(target>=43260)assert.ok(!active,'The local reader did not expire after 12 hours idle');
  }
}

// Follow the observer tasks without assigning a human score. Restart both
// servers and close the reading tab before looking for the annotated words.
async function revisit(p,restart){
  const at=s=>p.locator(s).first(),click=s=>at(s).click(),wait=s=>at(s).waitFor();
  const shot=async label=>{
    if(!process.env.SHOTS)return;
    if(await p.locator('#desk').count())await p.locator('#notice:empty').waitFor({state:'attached'});
    await p.screenshot({path:path.join(process.env.SHOTS,label+'.png')});
  };
  const select=name=>p.locator('#groups .scope').filter({hasText:name}).click();
  const entry=()=>p.locator('#papers .entry').filter({hasText:'Inside MoCA4D'});
  const mark='the identity transform gives lower errors',revision='Qualify the claim for moving pairs only.';
  const draft='Why would a stationary object need a different assumption?';
  await entry().locator('.row').click();await wait('#sentence-s22');
  await click('#overview');await click('.digest-step[data-step="3"]');await click('#step-info-3 .go-step');
  await click('#step-info-4 .quiet-action');await wait('#sentence-s46.picked');await shot('limit');
  await at('#sentence-s46').evaluate((node,quote)=>{
    const text=[...node.childNodes].find(n=>n.nodeType===3&&n.data.includes(quote));
    const from=text.data.indexOf(quote),s=getSelection(),r=new Range();
    r.setStart(text,from);r.setEnd(text,from+quote.length);s.removeAllRanges();s.addRange(r);
  },mark);
  await click('#selection-actions [data-ink=sage]');
  await click('.annotation-pin[data-at=s46]');await shot('add-note');
  assert.ok(await p.locator('.annotation-card').evaluate(n=>{
    const c=n.getBoundingClientRect(),paper=document.getElementById('page').getBoundingClientRect();
    return c.right<=paper.right&&c.top>=document.getElementById('para-p14').getBoundingClientRect().bottom;
  }),'An annotation covered its own paragraph or the open map');
  await p.getByRole('button',{name:'Add note',exact:true}).click();
  await p.getByLabel('Note text').fill(revision);await click('.book-save');
  await p.locator('.note-text').filter({hasText:revision}).waitFor();
  await click('[aria-label="Close notes"]');
  const ask='[name=question]';
  await click(ask);await p.fill(ask,draft);
  const start=await p.locator('#discussion').evaluate(n=>n.offsetHeight);
  await at('.ask-resize').press('ArrowUp');
  assert.ok(await p.locator('#discussion').evaluate(n=>n.offsetHeight)>start);
  await at('.ask-resize').press('ArrowDown');
  assert.equal(await p.inputValue(ask),draft);await shot('draft');
  const origin=new URL(p.url()).origin;
  await click('#home');await wait('#papers .row');
  await entry().locator('.details').click();
  assert.equal(await p.innerText('#comment'),revision);assert.equal(await p.innerText('#quote'),mark);
  for(const label of ['Geometry','Revision']){
    await click('#create-for-paper');await p.fill('#group-name',label);await click('#save-group');
    await at('#collection-form').waitFor({state:'hidden'});
    if(label==='Geometry')await click('#organize');
  }
  await at('#memberships label').waitFor();await shot('two-topics');
  await p.locator('#memberships label').filter({hasText:'Geometry'}).locator('input').uncheck();
  await p.locator('#saved').filter({hasText:/Removed from/}).waitFor();
  p=await restart();await wait('#papers .row');assert.equal(await entry().count(),1);
  await select('Geometry');assert.equal(await entry().count(),0);
  await select('Revision');assert.equal(await entry().count(),1);
  await entry().locator('.details').click();await shot('return');
  assert.equal(await p.innerText('#comment'),revision);
  await click('#source');await wait('#sentence-s46.spotlight');
  assert.ok(new URL(p.url()).origin===origin,'The saved address changed');
  await p.waitForFunction(()=>CSS.highlights.get('excerpt')?.size===1);
  assert.equal(await p.getAttribute('#paper','data-quote-ink'),'sage');
  assert.equal(await p.evaluate(()=>Array.from(CSS.highlights.get('excerpt'),r=>r.toString()).join('')),mark);
  await click(ask);assert.equal(await p.inputValue(ask),draft);await shot('restored');
  await click('.compose .send');await p.locator('.exchange').filter({hasText:draft}).locator('.open-codex').click();
  await wait('.transfer-preview textarea');
  const copied=await p.inputValue('.transfer-preview textarea');
  assert.ok(copied.includes(draft)&&copied.includes('[s46]')&&!copied.includes(revision));
  await p.keyboard.press('Escape');await click('#home');await wait('#papers .row');
  assert.equal(await p.innerText('#shelf'),'Revision');
  await p.locator('#scopes .scope').filter({hasText:'With notes'}).click();
  await p.selectOption('#note-group',{label:'Geometry'});await p.selectOption('#note-type','sage');
  await p.locator('#note-status').filter({hasText:'No highlights'}).waitFor();
  assert.equal(await p.locator('.result').count(),0);
  assert.equal(await p.isVisible('#chats'),false);
  await p.selectOption('#note-group',{label:'Revision'});
  await p.locator('.result .passage[data-color=sage]').filter({hasText:mark}).waitFor();
  await shot('green-highlights');
  await click('.result .row');await wait('#sentence-s46.spotlight');
  for(const metric of ['corner','rotation']){
    await p.locator('#sentence-s44').evaluate((sentence,metric)=>{
      sentence.scrollIntoView({block:'center'});
      const text=[...sentence.childNodes].find(n=>n.nodeType===3&&n.data.includes(metric+' error'));
      const start=text.data.indexOf(metric+' error')+metric.length+1,r=new Range();
      r.setStart(text,start);r.setEnd(text,start+5);getSelection().removeAllRanges();getSelection().addRange(r);
    },metric);
    await click('#selection-actions [data-ink=sky]');
  }
  await p.waitForFunction(()=>CSS.highlights.get('ink-sky')?.size===2);
  await click('#home');await wait('.result .row:focus');
  assert.equal(await p.inputValue('#note-type'),'sage');
  assert.equal(await p.innerText('#note-group option:checked'),'Revision');
  assert.equal(await p.inputValue('#title'),'');
  await p.selectOption('#note-type','sky');
  const metric=name=>p.locator('.result').filter({hasText:name+' error'});
  await metric('rotation').waitFor();
  assert.match(await metric('rotation').innerText(),/Match 2 of 2/);
  assert.match(await metric('corner').innerText(),/Match 1 of 2/);
  await metric('rotation').locator('.passage math').waitFor();
  assert.equal(await metric('rotation').locator('.passage mark').textContent(),'error');
  assert.match(await metric('corner').innerText(),/falls from 365 to 299/);
  await shot('two-errors');
  await metric('rotation').locator('.row').click();
  await p.waitForFunction(()=>CSS.highlights.get('excerpt')?.size===1);
  await wait('.annotation-pin.sky[aria-current=location]');
  await shot('selected-error');
  assert.equal(await p.evaluate(()=>{
    const [r]=CSS.highlights.get('excerpt');
    return r.startContainer.data.slice(r.startOffset-9,r.endOffset);
  }),'rotation error');
  await click('#home');await metric('rotation').locator('.row:focus').waitFor();
  await p.selectOption('#note-type','sage');
  await p.locator('.result .passage[data-color=sage]').waitFor();
  const find=async term=>{await p.fill('#title',term);await p.press('#title','Enter');await wait('.result')};
  await find('moving pairs only');
  assert.match(await p.innerText('.result .meta'),/¶14, sentence 4/);
  await p.locator('.result').filter({hasText:revision}).locator('.row').click();
  await wait('#sentence-s46.spotlight');
  await p.waitForFunction(()=>CSS.highlights.get('excerpt')?.size===1);
  assert.equal(await p.evaluate(()=>Array.from(CSS.highlights.get('excerpt'),r=>r.toString()).join('')),mark);
  await click('#home');await wait('.result .row:focus');
  assert.equal(await p.inputValue('#title'),'moving pairs only');
  assert.equal(await p.inputValue('#note-type'),'sage');
  await p.selectOption('#note-type','');await p.selectOption('#note-group','');
  await find('I_t');await wait('.passage mark math');await shot('find-highlight');
  await click('.result .row');await wait('#sentence-s22.spotlight');
  await click('#home');await wait('.result .row:focus');
  assert.equal(await p.inputValue('#title'),'I_t');
  const term='different assumption';
  await p.fill('#title',term);await p.press('#title','Enter');
  await p.locator('#note-status').filter({hasText:'No matches'}).waitFor();
  assert.ok(!await p.isChecked('#chats'));
  await p.check('#chats');await p.locator('.result').filter({hasText:draft}).waitFor();
  assert.equal(await p.textContent('.result .resume'),'Open conversation');
  await shot('find-conversation');await click('.result .row');
  await wait('.saved-exchange[aria-current=true]');
  assert.ok((await p.innerText('#notebook')).includes(draft));
  await click('#home');await wait('.result .row:focus');
  assert.equal(await p.inputValue('#title'),term);assert.ok(await p.isChecked('#chats'));
  await click('.result .plain');await wait('#sentence-s46.picked');
  await click('#home');await wait('.result .plain:focus');
  assert.equal(await p.textContent('.result .plain:focus'),'Read passage');
  await p.uncheck('#chats');await p.locator('#note-status').filter({hasText:'No matches'}).waitFor();
  await find('contribution');await click('.result .plain');await wait('.note-text');
  assert.match(await p.innerText('#notebook .note-row[aria-current]'),/From the saved review/);
  // One value should be addressable from the conversation, the library
  // search, and a separate annotation even after leaving the reader.
  const value='365.33 → 298.62',question='Why are the corners closer?',memo='Recheck corner accuracy for moving objects.';
  const cell=p.locator('#snapshot .cell-hit [aria-pressed=true]');
  const button=name=>p.getByRole('button',{name,exact:true});
  await click('#lookup');await p.fill('#inside input','298.62');
  await p.locator('.find-list .choice').filter({hasText:'Corner propagation (mm)'}).first().click();
  assert.equal(await cell.textContent(),value);
  await button('Ask about value').click();await p.fill(ask,question);await click('.compose .send');
  const answer=await p.locator('.exchange').filter({hasText:question}).locator('.answer').textContent();
  assert.match(answer,/From the saved review[\s\S]*AV2[\s\S]*365\.33 → 298\.62[\s\S]*rotation/);
  await click('#home');await wait('.result .plain:focus');
  assert.equal(await p.textContent('.result .plain:focus'),'View note');
  await p.fill('#title','298.62');await p.press('#title','Enter');
  await p.locator('#note-status').filter({hasText:'No matches'}).waitFor();
  await p.check('#chats');
  await p.locator('.result .plain').filter({hasText:'Open source'}).click();
  assert.equal(await cell.textContent(),value);
  await button('Note on value').click();await p.getByLabel('Note text').fill(memo);
  await button('Save note').click();await p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
  await click('#home');await wait('.result .plain:focus');
  assert.equal(await p.textContent('.result .plain:focus'),'Open source');
  await p.uncheck('#chats');await find('Recheck corner');
  await p.locator('.result').filter({hasText:memo}).waitFor();
  assert.equal(await p.textContent('.result .resume'),'Open source');await shot('find-table-note');
  await p.locator('.result').filter({hasText:memo}).locator('.row').click();
  assert.equal(await cell.textContent(),value);
  await p.keyboard.press('Escape');
  await p.evaluate(()=>history.replaceState(null,'',location.href));
  await click('#home');await wait('#inside code');
  assert.equal(await p.innerText('#inside code'),'python3 tools/lab.py trial --profile offline');
  console.log('Two topics, restart, draft, transfer, search, saved answer and exact table returns passed.');
}

async function privateCopy(p,url,folder,tmp,write){
  const root=path.join(folder,'papers'),dirs=fs.readdirSync(root);
  const demo=dirs.find(dir=>dir.includes('Retrieval Practice'));
  const report=path.join(root,demo,'report.html');
  const get=name=>p.getByRole('button',{name,exact:true});
  const shot=async name=>{
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'transfer-'+name+'.png')});
  };
  await p.goto(require('node:url').pathToFileURL(report).href+'#paragraph/p5/s12');
  assert.equal(await p.innerText('#storage'),'Browser copy');
  await p.locator('#sentence-s12').evaluate(node=>{
    node.scrollIntoView({block:'center'});
    const text=[...node.childNodes].find(n=>n.nodeType===3);
    const r=new Range();r.setStart(text,46);r.setEnd(text,70);
    getSelection().removeAllRanges();getSelection().addRange(r);
  });
  await p.click('#selection-actions [data-ink=sky]');
  await p.locator('.annotation-pin').waitFor();
  const draft='This is an unsent question.';
  await p.fill('[name=question]',draft);await p.click('[aria-label="Close discussion"]');
  await p.click('#storage');await shot('browser');
  async function save(){
    const [file]=await Promise.all([p.waitForEvent('download'),get('Save reading copy').click()]);
    const name=file.suggestedFilename();assert.ok(name.endsWith('.paperlogic'),name);
    const target=path.join(tmp,name);await file.saveAs(target);
    const raw=fs.readFileSync(target,'utf8'),copy=JSON.parse(raw);
    assert.equal(copy.paperLogic,2);assert.equal(copy.notebook.items.length,1);
    assert.equal(copy.notebook.items[0].target,'mark:sky:46:s12:70');
    assert.ok(!raw.includes(draft)&&!copy.report.live&&!copy.report.targets&&!raw.includes('http://127.0.0.1:'));
    return target;
  }
  const source=await save();
  const size=p.viewportSize();
  await p.click('#dismiss');await p.setViewportSize({width:390,height:844});
  await p.click('#notes');await p.locator('.book-foot').getByRole('button',{name:'Export'}).click();
  await shot('notes-phone');
  await save();
  await p.setViewportSize(size);
  await p.goto(url);await p.waitForSelector('#papers .row');
  async function choose(){
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#file')]);
    await picker.setFiles(source);await p.waitForSelector('#reading-copy[open]');
    assert.equal(await p.innerText('#copy-summary'),'Includes 1 highlight.');
  }
  await choose();await shot('confirm');await p.keyboard.press('Escape');
  assert.deepEqual(fs.readdirSync(root),dirs);
  for(let i=0;i<2;i++){
    await choose();await get('Import and open').click();await p.waitForSelector('#notebook .ink-quote');
    assert.equal(await p.locator('#notebook .note-row').count(),1);
    assert.equal(await p.innerText('#storage'),'Practice notes');
    assert.equal(await p.evaluate(color=>CSS.highlights.get('ink-'+color)?.size,i?'sage':'sky'),1);
    if(!i){
      await shot('saved');await p.click('#storage');await save();await p.keyboard.press('Escape');
      await p.click('.annotation-pin[data-at=s12]');await p.click('.annotation-card [data-ink=sage]');
      await p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
    }
    await p.click('#home');await p.waitForSelector('#papers .row');
  }
  assert.deepEqual(fs.readdirSync(root),dirs);
  console.log('Private reading copy from HTML, cancel, import twice, same ink and no drafts, tokens or duplicate entries.');
  const paper=p.locator('#papers .entry').filter({hasText:'Retrieval Practice'});
  await paper.locator('.details').click();
  await p.fill('#title','Retrieval');
  write(report,'Additional check in another chat.');
  await p.evaluate(()=>dispatchEvent(new Event('focus')));
  await p.locator('#comment').filter({hasText:'another chat'}).waitFor();
  assert.equal(await p.inputValue('#title'),'Retrieval');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'title');
  assert.match(await paper.innerText(),/1 note, 1 highlight/);
  await p.fill('#title','');
  await p.click('.scope[data-scope=notes]');await p.fill('#title','additional check');await p.press('#title','Enter');
  await p.waitForSelector('#papers .result');
  await p.locator('#papers .result .row').focus();
  write(report,'Additional check after changing windows.');
  await p.evaluate(()=>window.checkLibrary());
  await p.locator('#papers .result').filter({hasText:'changing windows'}).waitFor();
  assert.equal(await p.locator('#papers .result .row:focus').count(),1);
  await p.click('.scope[data-scope=all]');
  console.log('Library counts, details and a private search picked up skill edits on focus. Title and result focus stayed in place.');
}

async function test(){
  const closed=process.argv[2]==='--closed',managed=process.argv[2]==='--managed';
  const minutes=Number(((closed||managed)?process.argv[3]:process.argv[2])||0);
  assert.ok(Number.isFinite(minutes)&&minutes>=0&&minutes<=1440);
  const python=process.env.PYTHON||'python3',root=path.resolve(__dirname,'..');
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'paper-logic-preview-')));
  const env={...process.env,HOME:tmp,USERPROFILE:tmp,PAPER_LOGIC_HOME:path.join(tmp,'ordinary'),
    PYTHONDONTWRITEBYTECODE:'1',PATH:tmp+path.delimiter+process.env.PATH};
  for(const cmd of ['codex','claude'])fs.writeFileSync(path.join(tmp,cmd),
    '#!/bin/sh\ntouch "'+path.join(tmp,'provider-called')+'"\nexit 1\n',{mode:0o700});
  const launch=['-B',path.join(root,'tools/lab.py'),'trial','--profile','offline','--no-open'];
  // Use the same automatically retiring library process as Open in Browser.
  // The reader may stay active for longer than the library's own idle limit.
  const background=['-I','-S','-B','-c',`import os,sys
from pathlib import Path
root=Path(sys.argv[1])
sys.path.insert(0,str(root/"tools"))
import lab
print("Isolated library",lab.workspace("offline")/"Papers",flush=True)
os.execv(sys.executable,[sys.executable,"-I","-S","-B",str(root/"reader.py"),"--managed"])`,root];
  let ctx,folder,child;
  const errors=[];
  async function start(){
    child=spawn(python,managed?background:launch,{cwd:tmp,env,stdio:['ignore','pipe','inherit']});
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
    let url;
    for(let n=0;n<8;n++){
      const {done,value}=await lines.next();
      if(done)break;
      if(value.startsWith('Isolated library '))folder=value.slice(17);
      if(value.startsWith('http://127.0.0.1:')){url=value;break}
    }
    assert.ok(url&&folder&&folder.startsWith(tmp+path.sep)&&fs.existsSync(path.join(folder,'Paper Logic.md')));
    assert.ok(execFileSync(python,launch,{cwd:tmp,env,encoding:'utf8'}).trim().endsWith(url));
    return url;
  }
  async function stop(){
    if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGINT');await once(child,'exit')}
    if(!folder?.startsWith(tmp+path.sep)||!fs.existsSync(path.join(folder,'papers')))return;
    for(const name of fs.readdirSync(path.join(folder,'papers'))){
      const report=path.join(folder,'papers',name,'report.html');
      if(fs.existsSync(report))execFileSync(python,['-B',path.join(root,'skills/paper-logic/scripts/paper.py'),'stop',report],
        {env:{...env,PAPER_LOGIC_HOME:folder,PAPER_LOGIC_TRIAL:path.dirname(folder)},cwd:tmp,timeout:6000});
    }
  }
  async function openBrowser(){
    const apple=process.env.ENGINE==='webkit';
    const options=apple?{}:{chromiumSandbox:true,
      ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})};
    ctx=await (apple?webkit:chromium).launchPersistentContext(path.join(tmp,'browser'),{
      ...options,viewport:{width:1280,height:800},reducedMotion:'reduce'});
    ctx.setDefaultTimeout(7500);
    await ctx.route(/^https?:/,r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.hostname==='127.0.0.1'&&!['/discuss','/paragraph','/handoff'].includes(u.pathname))return r.continue();
      errors.push('Unexpected connection');return r.abort();
    });
    const check=tab=>tab.on('pageerror',e=>errors.push(e.message));
    for(const page of ctx.pages())check(page);
    ctx.on('page',check);
    return ctx.pages()[0]||ctx.newPage();
  }
  try{
    const url=await start();
    const p=await openBrowser();
    const pick=s=>p.locator(s).first(),click=s=>pick(s).click(),wait=s=>pick(s).waitFor();
    await p.goto(url);await wait('#papers .row');
    assert.equal(await p.locator('#papers .row').count(),2);
    if(!minutes)await privateCopy(p,url,folder,tmp,(report,text)=>
      execFileSync(python,['-B',path.join(root,'skills/paper-logic/scripts/paper.py'),'notes',report,'--sentence','s12','--add',text],
        {env:{...env,PAPER_LOGIC_HOME:folder,PAPER_LOGIC_TRIAL:path.dirname(folder)},cwd:tmp,timeout:6000}));
    await click('#settings');await wait('#preview-info');
    assert.equal(await pick('#public').isVisible(),false);
    assert.equal(await pick('#change').isVisible(),false);
    assert.equal(await pick('#folderpath').textContent(),folder);
    await click('#close');
    await p.fill('#title','Unknown title');assert.match(await pick('#submit').innerText(),/locally/i);
    await p.fill('#title','');
    const sample=p.locator('#papers .row').filter({hasText:'Inside MoCA4D'});
    await p.route('**/request',route=>route.abort(),{times:1});
    await sample.click();await wait('#error');
    assert.match(await p.innerText('#error'),/python3 tools\/lab\.py trial --profile offline/);
    await sample.click();
    await wait('.digest-step');
    assert.match(await p.title(),/^Preview/);
    assert.equal(await p.locator('a[href^="https:"],a[href^="codex:"]').count(),0);
    await click('[name=question]');await p.fill('[name=question]','What is the contribution?');
    assert.match(await pick('.compose .send').innerText(),/Try reply/);
    await click('.compose .send');await wait('.exchange .answer');
    assert.equal(await pick('.exchange .agent-name').textContent(),'Offline example');
    await click('.open-codex');await wait('.transfer-preview textarea');
    assert.equal(await p.locator('a[href^="codex:"]').count(),0);
    await p.keyboard.press('Escape');await click('.save-turn');await click('.book-save');
    await wait('.note-text');await click('#home');await wait('#papers .row');
    await p.locator('#papers .entry').filter({hasText:'Inside MoCA4D'}).locator('.details').click();
    await click('#show-note');await wait('.note-text');
    assert.match(await pick('.note-text').innerText(),/From the saved review/);
    await click('[aria-label="Close notes"]');
    await pick('#sentence-s22').evaluate(node=>{
      node.scrollIntoView({block:'center'});
      const formula=node.querySelector('.math'),r=new Range();
      r.selectNode(formula);
      getSelection().removeAllRanges();getSelection().addRange(r);
    });
    await click('#selection-actions [data-ink=lilac]');
    await wait('.annotation-pin[data-at=s22]');
    await click('#home');await wait('#papers .row');
    await p.locator('#papers .entry').filter({hasText:'Inside MoCA4D'}).locator('.details').click();
    await wait('#quote[data-color=lilac] math');
    await click('#source');await wait('#sentence-s22.spotlight');
    await p.waitForFunction(()=>CSS.highlights.get('excerpt')?.size===1);
    assert.equal(await p.getAttribute('#paper','data-quote-ink'),'lilac');
    if(!closed&&minutes)await holdDraft(p,minutes);
    await click('#home');await wait('#papers .row');
    await revisit(p,async()=>{
      await ctx.close();
      if(closed)await closedInterval(minutes,folder);
      else await stop();
      const fresh=await openBrowser();
      await fresh.goto(closed?url:await start());return fresh;
    });
    assert.equal(fs.existsSync(path.join(tmp,'provider-called')),false);
    assert.equal(fs.existsSync(env.PAPER_LOGIC_HOME),false);
    assert.equal(ctx.pages().length,1);assert.deepEqual(errors,[]);
    console.log('Isolated preview, sample reply, transfer preview, local note and single-tab return passed.');
  }finally{
    if(ctx)await ctx.close();
    await stop();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
test().catch(e=>{console.error(e.stack.replace(/http:\/\/127\.0\.0\.1:\d+\/[\w/-]+/g,'[local preview]'));process.exitCode=1});
