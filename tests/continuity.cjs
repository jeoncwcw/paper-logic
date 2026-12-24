/** Browser and library notebooks must survive repeat restores and two active windows. */
'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {chromium,webkit}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const path=require('node:path'),assert=require('node:assert/strict');
const {source_id:source,paragraphs}=require('../examples/demo/source.json');
const report=path.resolve(process.argv[2]||'examples/demo/report.html');
const apple=process.env.ENGINE==='webkit',errors=[];
const question=p=>p.getByLabel('Question',{exact:true});
const file=pathToFileURL(report).href;
const note=(id,text)=>({kind:'note',id,sid:'s12',target:'s12',text,created:100,updated:200});
const answer={...note('answer1','A result.'),kind:'answer',provider:'codex',model:'test-one',thread:'thread01',
  question:'Current question',links:[{sid:'s12',relation:'states',quote:'',why:'Claim.'}]};
const alternate={...answer,question:'Earlier question',model:'test-two',links:[{...answer.links[0],sid:'s6',relation:'qualifies'}]};
const linked={...note('memo1','Follow the comparison'),answerId:'answer1'};
const backup=[linked,alternate,note('memo2','Older text')]; // Dependent note first.

async function signedOut(browser){
  const child=spawn(process.env.PYTHON||'python3',['-B',path.join(__dirname,'reader_fixture.py'),report,'--signed-out'],
    {stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const p=await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5400);
  try{
    const {url}=JSON.parse((await lines.next()).value);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,route=>{
      if(new URL(route.request().url()).origin===new URL(url).origin)return route.continue();
      errors.push('External request');return route.abort();
    });
    await p.addInitScript(source=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copied=t}});
      localStorage.setItem('paper-logic:'+source+':draft:host',JSON.stringify({
        question:'Older question',target:'s3',sid:'s3',thread:'earlier',pending:true,pasted:'Private unfinished reply'}));
    },source);
    await p.goto(url+'?library=1#paragraph/p5/s12');
    await p.click('#discuss');await p.click('.focus-line .quiet-action[aria-pressed]');await p.selectOption('.compare-picker','s6');
    const draft='학생들의 사전 지식이 달랐을 가능성은 어떻게 확인하나요?';
    await question(p).fill(draft);await p.locator('.chat-scope').filter({hasText:'Sign in to Codex'}).waitFor();
    await p.click('.use-chat');
    await p.locator('.switch-draft').getByText('Older question',{exact:true}).waitFor();
    await p.getByRole('button',{name:'Save and switch'}).click();
    assert.equal(await p.locator('.provider').inputValue(),'host');
    assert.equal(await question(p).inputValue(),draft);
    assert.ok(!await p.evaluate(()=>window.copied));
    await p.click('.compose .send');
    const payload=await p.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n')[1]));
    assert.equal(payload.target.compare,'s6');assert.equal(payload.question,draft);
    assert.ok(!JSON.stringify(payload).includes('Private unfinished reply'));
    await p.setViewportSize({width:390,height:430});
    const paste=p.getByLabel('Paste reply');
    await paste.fill('A reply outside the agreed format');await p.click('.handoff .send');
    await p.getByRole('button',{name:'Copy fix request'}).waitFor();
    for(const selector of ['.chat-status button','.handoff .send'])assert.ok(await p.locator(selector).evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),'Hidden recovery control '+selector);
    await p.click('.chat-status button');
    const fix=await p.evaluate(()=>window.copied);
    assert.ok(fix.includes('s6')&&!fix.includes(draft)&&!fix.includes('unfinished reply'));
    assert.ok(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.includes(':held:')&&localStorage[k].includes('Private unfinished reply'))));
    child.stdin.write('status\n');
    assert.equal(JSON.parse((await lines.next()).value).calls.length,0);
    console.log('Signed-out mobile handoff retained both drafts and the comparison. No automatic copy or provider call.');
  }finally{child.stdin.end('stop\n');await p.close()}
}

async function throttledHistory(p){
  const block=()=>p.evaluate(()=>{
    const replace=history.replaceState.bind(history);
    window.writes=[];window.release=false;
    history.replaceState=(...args)=>{
      if(!window.release)throw new DOMException('Temporarily limited','SecurityError');
      window.writes.push(args[2]);replace(...args);
    };
  });
  await p.goto(file+'#paragraph/p5/s11');await block();
  await p.click('#sentence-s13 .ordinal');await p.click('#sentence-s12 .ordinal');
  assert.equal(new URL(p.url()).hash,'#paragraph/p5/s11');
  await p.evaluate(()=>window.release=true);
  await p.waitForURL('**#paragraph/p5/s12');
  assert.deepEqual(await p.evaluate(()=>window.writes),['#paragraph/p5/s12']);
  // A reload can precede the retry. Restore the panel and its underlying sentence.
  await block();await p.click('#sentence-s13 .ordinal');await p.click('#notes');
  assert.equal(new URL(p.url()).hash,'#paragraph/p5/s12');
  await p.reload();await p.locator('#notebook').waitFor();await p.click('#notes');
  await p.locator('#sentence-s13.picked').waitFor();
  assert.equal(new URL(p.url()).hash,'#paragraph/p5/s13');
  // A pasted passage takes priority even when a retry was scheduled.
  await block();await p.click('#sentence-s12 .ordinal');
  await p.goto(file+'#paragraph/p3/s6');await p.locator('#sentence-s6.picked').waitFor();
  await p.reload();await p.locator('#sentence-s6.picked').waitFor();
  console.log('Throttled history kept the last passage and the open notebook across reload.');
}

async function imports(p,url){
  await p.goto(url+'#notes');
  const disk=url!==file;
  const stored=()=>p.locator('.book-sync').filter({hasText:disk?'Saved locally':'Saved in this browser'}).waitFor();
  const restore=async(items,status)=>{
    await p.setInputFiles('.book-foot input[type=file]',{name:'backup.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({source,format:1,items,revision:items.length}))});
    if(status.endsWith('added')){
      const dialog=p.locator('#drawer[open]');
      await dialog.getByText('Cancel',{exact:true}).waitFor();
      assert.match(await dialog.innerText(),disk?/this paper’s folder/:/this browser/);
      await dialog.getByRole('button',{name:'Add '+status.replace(' added','')}).click();
    }
    await p.locator('#notice').filter({hasText:status}).waitFor();
    await stored();
  };
  await stored();
  if(!disk)assert.match(await p.innerText('.book-transfer'),/Notes\.md/);
  await restore([answer,note('memo2','Newer edit')],'2 entries added');
  await restore(backup,'3 entries added');
  await restore(backup,'already in your notebook');
  await restore([note('memo3','Newer edit')],'1 entry added'); // Two separate notes can have identical text.
  await restore([note('memo4','Discard this'),{...note('memo5','Invalid'),sid:'s999'}],'Choose a Paper Logic');
  await p.reload();await stored();
  if(!disk){
    await p.goto(url+'#notes/elsewhere');
    assert.match(await p.innerText('.book-transfer'),/Notes\.md/);
  }
  assert.equal(await p.locator('.note-row').count(),4);
  await p.getByRole('button',{name:'View conversation'}).click();
  await p.locator('.saved-exchange').first().waitFor();
  assert.equal(await p.locator('.saved-exchange').count(),1);
  const thread=await p.locator('.note-row').filter({has:p.locator('.saved-exchange')}).innerText();
  assert.match(thread,/Earlier question/);assert.match(thread,/test-two/);assert.match(thread,/qualifies/i);
  assert.doesNotMatch(thread,/Current question/);
  await p.locator('.book-foot').getByRole('button',{name:'Export'}).click();
  const [download]=await Promise.all([p.waitForEvent('download'),p.getByText('JSON backup',{exact:true}).click()]);
  await p.click('#dismiss');
  const snapshot=JSON.parse(require('node:fs').readFileSync(await download.path(),'utf8'));
  assert.equal(snapshot.items.length,6);
  const id=snapshot.items.find(i=>i.id==='memo1').answerId;
  assert.notEqual(id,'answer1');assert.equal(snapshot.items.find(i=>i.id===id).question,'Earlier question');
  assert.ok(snapshot.items.every(i=>i.created===100&&i.updated===200));
  console.log(disk?'Library':'Standalone','reference mapping, independent notes and repeat import passed.');
  const text=paragraphs.flatMap(p=>p.sentences).map(s=>s.text);
  const first={...answer,id:'range1',thread:'rangeChat',sid:'s9',compare:'s6',question:'Does the comparison support causality?',
    target:'pin:plain:0:s12:'+text[11].length,excerpt:text.slice(8,12).join(' '),links:[{...answer.links[0],sid:'s13'}]};
  const later={...answer,id:'range2',thread:first.thread,created:150};
  await restore([first,later],'2 entries added');
  await p.goto(url+'#conversations/rangeChat');
  await p.locator('.note-row').filter({has:p.locator('.saved-exchange')}).getByText('Continue conversation',{exact:true}).click();
  const early=p.locator('.exchange').first();
  const context=p.locator('.focus-line .context-label'),draft='Keep this question private';
  if(disk)await p.locator('.provider').selectOption('codex:test-two');
  await question(p).fill(draft);
  await early.locator('.open-codex').click();
  const preview=await p.locator('.transfer-preview textarea').inputValue();
  assert.ok(preview.includes('Question [s9, s10, s11, s12, s6]'));
  for(const n of [6,9,10,11,12,13])assert.ok(preview.includes('[s'+n+'] '+text[n-1]));
  assert.doesNotMatch(preview,/Current question|Follow the comparison|Keep this question private/);
  await p.keyboard.press('Escape');
  const previous=early.locator('.question-text .context-label');
  await previous.click();
  await p.locator('#drawer.switch-draft').getByText('Keep original').click();
  assert.match(await context.textContent(),/¶5, sentence 2/);assert.equal(await question(p).inputValue(),draft);
  await previous.click();
  await p.locator('#drawer.switch-draft').getByText('Use new passage').click();
  assert.equal(await context.textContent(),'¶4/1 – ¶5/2 + ¶3/1');
  assert.equal(await question(p).inputValue(),draft);
  await p.reload();
  assert.equal(await question(p).inputValue(),draft);await question(p).focus();
  await context.filter({hasText:'¶4/1 – ¶5/2 + ¶3/1'}).waitFor();
  assert.equal(await question(p).inputValue(),draft);
  const past=async()=>{
    await p.goto(url+'#conversations/thread01');
    await p.locator('[data-record=thread01]').getByText('Continue conversation',{exact:true}).click();
  };
  const dialog=p.locator('#drawer.switch-draft'),partial='{"answer":"unfinished';
  const pasted=p.getByLabel('Paste reply',{exact:true});
  if(!disk){await p.click('.compose .send');await pasted.fill(partial)}
  await past();
  await dialog.getByText(disk?'Keep editing':'Resume reply').click();
  assert.equal(await question(p).inputValue(),draft);
  if(!disk)assert.equal(await pasted.inputValue(),partial);
  await past();await dialog.getByText('Save and switch').click();
  await p.locator('.exchange').filter({hasText:'Current question'}).first().waitFor();
  assert.equal(await question(p).inputValue(),'');
  if(disk)await p.locator('.provider').selectOption('codex:test-one');
  await p.goto(url+'#conversations');await p.reload();
  await p.locator('.held-draft').filter({hasText:draft}).click();
  assert.equal(await question(p).inputValue(),draft);
  await context.filter({hasText:'¶4/1 – ¶5/2 + ¶3/1'}).waitFor();
  if(disk)assert.equal(await p.locator('.provider').inputValue(),'codex:test-two');
  else{
    assert.equal(await pasted.inputValue(),partial);
    await p.locator('.handoff').getByText('Cancel').click();
    await p.getByText('Discard reply',{exact:true}).click();
  }
  await question(p).fill('');await p.getByLabel('New chat',{exact:true}).click();
  console.log('Selected and compared sentences survived draft switching, restore and handoff preview.');
}

async function missingModel(p,url){
  const field=question(p),menu=p.locator('.provider'),text='Keep this draft on the device';
  await p.goto(url+'#ask/s6');await field.focus();
  await menu.selectOption('codex:test-two');await field.fill(text);
  await p.route('**/models',r=>r.fulfill({json:{models:{'test-one':'Test One'},model:''}}),{times:1});
  await p.reload();await field.focus();
  await menu.locator('option:checked:disabled').waitFor({state:'attached'});
  await field.press('Enter');
  await p.locator('.chat-status').filter({hasText:'Select a model'}).waitFor();
  assert.equal(await field.inputValue(),text);
  await menu.selectOption('codex:test-one');await field.fill('');
  console.log('Missing model with no configured fallback left the draft unsent.');
}

async function drafts(ctx){
  const a=await ctx.newPage(),b=await ctx.newPage();
  for(const p of [a,b]){
    await p.goto(file+'#paragraph/p5/s12');
    await p.locator('.track-point[data-sentence="s12"]').click();
    await question(p).focus();
  }
  await a.locator('.focus-line .quiet-action[aria-pressed]').click();
  await a.locator('#sentence-s6').click();
  await question(a).fill('First question');await a.locator('.compose .send').click();
  await a.getByLabel('Paste reply',{exact:true}).fill(JSON.stringify(require('../examples/demo/reply.json')));
  await question(b).fill('Keep this draft');
  await a.locator('.handoff .send').click();await a.locator('.exchange').first().waitFor();
  await b.reload();assert.equal(await question(b).inputValue(),'Keep this draft');
  await question(a).fill('Another draft');
  await b.reload();assert.equal(await question(b).inputValue(),'Keep this draft');
  await question(b).focus();
  const check=await ctx.newPage();
  await check.goto(file);assert.equal(await question(check).inputValue(),'Another draft');
  await check.close();
  await question(b).fill('More recent question');
  await a.getByLabel('New chat',{exact:true}).click();
  await a.getByText('Start new chat',{exact:true}).click();
  assert.equal(await question(a).inputValue(),'');
  await a.close();await b.close();
  const next=await ctx.newPage();await next.goto(file);
  assert.equal(await question(next).inputValue(),'More recent question');
  console.log('Unsent questions survived another window finishing, editing and starting fresh.');
  const second=await ctx.newPage();
  for(const p of [next,second]){
    await p.goto(file+'#notes');
    await p.locator('[data-record="memo1"]').getByRole('button',{name:'Edit',exact:true}).click();
    await p.getByLabel('Note text').fill(p===next?'First editor':'Second editor');
  }
  await next.locator('.book-save').click();
  await next.locator('.book-sync').filter({hasText:'Saved in this browser'}).waitFor();
  await second.reload();await second.locator('.note-draft').click();
  assert.equal(await second.getByLabel('Note text').inputValue(),'Second editor');
  await second.locator('.book-save').click();
  await second.locator('.book-sync').filter({hasText:'Saved in this browser'}).waitFor();
  for(const text of ['First editor','Second editor'])await second.getByText(text,{exact:true}).waitFor();
  await second.locator('#notice:not(.sr-only)').filter({hasText:'Both versions are saved'}).waitFor();
  await second.locator('.note-row').filter({hasText:'Second editor'}).locator('.notebook-source:focus').waitFor();
  assert.ok(await second.evaluate(()=>{
    const el=document.activeElement,box=el.closest('.book-list').getBoundingClientRect(),button=el.getBoundingClientRect();
    return button.top>=box.top-1&&button.bottom<=box.bottom+1;
  }));
  assert.equal(await second.locator('.note-draft').count(),0);
  console.log('Independent revisions of the same note survived a save and reload.');
}

async function returnToLibrary(p,url){
  // A copied link must never send someone to an arbitrary previous page.
  const home=p.locator('#home'),drawer=p.locator('#drawer');
  await p.goto('about:blank');await p.goto(url+'?library=1#paragraph/p5/s12');
  await home.click();await drawer.getByText('Open your library',{exact:true}).waitFor();
  await p.keyboard.press('Escape');await p.goto('about:blank');
  await p.goto(url+'?library=1#from-library/paragraph/p5/s12');
  await p.locator('#sentence-s12.picked').waitFor();assert.equal(new URL(p.url()).hash,'#paragraph/p5/s12');
  for(const sid of ['s13','s12']){
    await p.evaluate(s=>location.hash='paragraph/p5/'+s,sid);
    await p.locator('#sentence-'+sid+'.picked').waitFor();
  }
  await p.reload();await p.locator('#sentence-s12.picked').waitFor();
  // A provider that needs an update must not strand the reader or consume the draft.
  const field=question(p),text='What would make this claim stronger?';
  await p.route('**/discuss',r=>r.fulfill({status:424}),{times:1});
  await field.click();await field.fill(text);await field.press('Enter');
  await p.locator('.chat-status').filter({hasText:'Apple silicon'}).waitFor();
  assert.equal(await field.inputValue(),text);
  assert.equal(await p.locator('.exchange').count(),0);
  // Keep the retry open to check both the warning and subsequent recovery.
  let finish;
  const gate=new Promise(done=>{finish=done});
  await p.route('**/discuss',async r=>{await gate;return r.fallback()},{times:1});
  await field.press('Enter');
  await p.locator('.thinking').waitFor();
  assert.match(await p.evaluate(()=>window.readingWarning()),/still running/);
  await home.click();await drawer.getByText(/still running/).waitFor();
  await drawer.getByText('Stay here').click();finish();await p.locator('.exchange').first().waitFor();
  assert.equal(await p.evaluate(()=>window.readingWarning()),'');
  await p.evaluate(()=>{
    const original=Storage.prototype.setItem;
    window.restoreStorage=()=>Storage.prototype.setItem=original;
    Storage.prototype.setItem=function(k,v){
      if(/:(?:note-)?draft:/.test(k))throw new DOMException('Storage full','QuotaExceededError');
      return original.call(this,k,v);
    };
  });
  await field.fill('Storage unavailable');
  await home.click();await drawer.getByText(/question draft/).waitFor();
  await p.keyboard.press('Escape');assert.equal(await field.inputValue(),'Storage unavailable');await field.fill('');
  await p.click('#notes');await p.click('.add-note');
  const note=p.getByLabel('Note text');
  await note.fill('A note that must survive');await p.getByLabel('Back to notes').click();
  assert.equal(await note.inputValue(),'A note that must survive');
  await home.click();await drawer.getByText(/note draft/).waitFor();
  await drawer.getByText('Stay here').click();await p.evaluate(()=>window.restoreStorage());
  let release;
  const stalled=new Promise(resolve=>{release=resolve});
  await p.route('**/notebook',async r=>{await stalled;return r.fallback()},{times:1});
  await p.locator('#notebook .book-save').click();
  await home.click();await drawer.getByText(/queued in this browser/).waitFor();
  await drawer.getByText('Stay here').click();release();
  await p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
  await p.getByText('A note that must survive',{exact:true}).waitFor();
  await home.click();await p.waitForURL('about:blank');
  console.log('Copied links, library return after reload, in-flight replies and unavailable draft storage passed.');
}

async function importWhileEditing(p,url){
  const disk=url!==file,flag=disk?'Saved locally':'Saved in this browser';
  const ready=page=>page.locator('.book-sync').filter({hasText:flag}).waitFor();
  await p.goto(url+'#notes');await ready(p);
  const peer=await p.context().newPage();
  const text='Keep the note written during import.',incoming='Comment on an imported highlight.';
  try{
    await peer.goto(url+'#notes');await ready(peer);await peer.click('.add-note');
    await peer.getByLabel('Note text').fill(text);
    const item={...note('ink-note',incoming),target:'pin:sky:46:s12:70',excerpt:'caused better retention.'};
    const report=JSON.parse(await p.locator('#bundle').textContent());
    const saved={paperLogic:2,report:{doc:report.doc,review:report.review},notebook:{format:1,revision:1,source,items:[item]}};
    const choose=()=>p.setInputFiles('.book-foot input[type=file]',{name:'Private.paperlogic',
      mimeType:'application/octet-stream',buffer:Buffer.from(JSON.stringify(saved))});
    const dialog=p.locator('#drawer[open]'),add=dialog.getByRole('button',{name:'Add 1 entry'});
    await choose();await dialog.getByText(/1 highlight with note/).waitFor();
    await peer.click('.book-save');await ready(peer);
    await peer.getByText(text,{exact:true}).waitFor();
    await p.bringToFront();await add.click();
    await dialog.getByText(/Your notebook changed/).waitFor();
    await p.keyboard.press('Escape');await ready(p);
    assert.equal(await p.getByText(incoming,{exact:true}).count(),0);
    await choose();await add.click();await ready(p);
    await p.getByText(text,{exact:true}).waitFor();
    await p.getByText(incoming,{exact:true}).waitFor();
    await choose();await p.locator('#notice').filter({hasText:'already in your notebook'}).waitFor();
    assert.equal(await p.getByText(incoming,{exact:true}).count(),1);
    item.target='pin:lilac:46:s12:70';
    await choose();await p.locator('#notice').filter({hasText:'Kept your current highlight colors'}).waitFor();
    saved.notebook.items=[{...note(item.id,item.excerpt),target:'mark:gold:46:s12:70'}];
    await p.locator('#notice').evaluate(e=>e.textContent='');
    await choose();await dialog.waitFor({state:'hidden'});
    await p.locator('#notice').filter({hasText:'Kept your current highlight colors'}).waitFor();
    assert.equal(await p.evaluate(()=>CSS.highlights.has('ink-gold')),false);
    assert.equal(await p.evaluate(()=>CSS.highlights.get('ink-sky')?.size),1);
    assert.equal(await p.evaluate(()=>CSS.highlights.has('ink-lilac')),false);
    const mark={...note('from-one','Students chos'),sid:'s13',target:'mark:sage:0:s13:13'};
    saved.notebook.items=[mark,{...mark,id:'from-two',target:'mark:gold:0:s13:13'}];
    await choose();await add.click();await ready(p);
    assert.equal(await p.locator('.ink-quote').count(),1);
    assert.equal(await p.evaluate(()=>CSS.highlights.get('ink-sage')?.size),1);
    saved.notebook.items=[{...item,text:'A different interpretation of the same quote.'}];
    await choose();await add.click();await ready(p);
    assert.equal(await p.getByText(incoming,{exact:true}).count(),1);
    assert.equal(await p.getByText(saved.notebook.items[0].text,{exact:true}).count(),1);
    console.log(disk?'Library':'Browser','handled concurrent edits, repeat imports, recolored marks and distinct interpretations.');
  }finally{await peer.close()}
}

async function unreadNotebook(p,url,issue){
  let posts=0,blocked=true;
  const backlog=()=>p.locator('.book-unavailable').filter({hasText:'Retry'}).waitFor();
  const ready=()=>p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
  const exportBook=()=>p.locator('.book-foot').getByText('Export',{exact:true}).click();
  const dialog=p.locator('#drawer[open]');
  const add=async text=>{
    await p.click('.add-note');await p.getByLabel('Note text').fill(text);
    await p.click('.book-editor .book-save');
  };
  const download=async button=>{
    const [file]=await Promise.all([p.waitForEvent('download'),dialog.getByText(button,{exact:true}).click()]);
    await p.keyboard.press('Escape');
    return [file.suggestedFilename(),JSON.parse(require('node:fs').readFileSync(await file.path(),'utf8')).items];
  };
  await p.route('**/notebook',route=>{
    if(route.request().method()==='POST')posts++;
    else if(blocked)return route.abort();
    return route.fallback();
  });
  const before=(await issue('status')).entries;
  const mine='Queued while the full notebook was unavailable.';
  await p.goto(url+'#notes');await backlog();
  assert.equal(await p.locator('.book-empty').count(),0);
  await exportBook();await dialog.getByText('Notebook not fully loaded').waitFor();
  assert.doesNotMatch(await dialog.innerText(),/JSON|Save reading copy|Markdown/);
  await p.keyboard.press('Escape');await add(mine);
  await p.locator('.book-sync.trouble').waitFor();assert.equal(posts,0);
  await exportBook();await dialog.getByText('Save partial JSON').waitFor();
  assert.doesNotMatch(await dialog.innerText(),/JSON backup|Save reading copy/);
  const [name,partial]=await download('Save partial JSON');
  assert.match(name,/-partial\.json$/);assert.deepEqual(partial.map(x=>x.text),[mine]);
  await p.reload();await backlog();await p.getByText(mine,{exact:true}).waitFor();
  assert.equal(posts,0);
  blocked=false;await p.locator('.book-sync').click();await ready();
  await p.getByText('A later note.',{exact:true}).waitFor();
  assert.equal(posts,1);
  assert.equal((await issue('status')).entries,before+1);
  // Another writer advances the revision while our GETs are blocked. The
  // acknowledgement of a successful POST does not cover the missing change.
  blocked=true;
  await p.route('**/notebook',async route=>{
    if(route.request().method()==='POST')await issue('note');
    return route.fallback();
  });
  await add('Validate the whole notebook after a write gap.');
  await backlog();await exportBook();await dialog.getByText('Save partial JSON').waitFor();
  assert.doesNotMatch(await dialog.innerText(),/JSON backup|Save reading copy/);
  await p.keyboard.press('Escape');
  blocked=false;await p.locator('.book-sync').click();await ready();
  await p.getByText('A note from a different chat.',{exact:true}).first().waitFor();
  await exportBook();
  const [,full]=await download('JSON backup');
  assert.equal(full.filter(x=>x.text===mine).length,1);
  assert.equal(full.length,before+3);
  console.log('Unavailable snapshots prevented empty backups and incomplete reading copies. Pending work survived reopening and a revision gap.');
  await p.unroute('**/notebook');
  const text=p.getByLabel('Note text');
  const pending='My first offline draft.',saved='My edited draft after reconnect.',final='One saved revision, no duplicates.';
  const current=p.locator('.note-row').filter({hasText:pending});
  for(const resume of [false,true]){
    await p.route('**/notebook',r=>r.request().method()==='POST'?r.abort():r.fallback());
    if(!resume)await add(pending);
    else{
      await p.locator('.note-row').filter({hasText:saved}).getByText('Edit',{exact:true}).click();
      await text.fill('An earlier pass.');await p.click('.book-editor .book-save');
      await p.locator('.book-sync.trouble').waitFor();
      const earlier=p.locator('.note-row').filter({hasText:'An earlier pass.'});
      await earlier.getByText('Pin',{exact:true}).click();
      await earlier.getByText('Edit',{exact:true}).click();
      await text.fill(pending);await p.click('.book-editor .book-save');await p.locator('.book-sync.trouble').waitFor();
      await current.getByText('Unpin',{exact:true}).click();
    }
    await p.locator('.book-sync.trouble').waitFor();
    await current.getByText('Edit',{exact:true}).click();
    await text.fill(resume?final.slice(0,8):saved);
    await p.unroute('**/notebook');
    await p.evaluate(()=>dispatchEvent(new Event('online')));
    await p.waitForFunction(()=>!Object.keys(localStorage).some(key=>key.includes(':sync:')));
    assert.ok(await text.evaluate(e=>document.activeElement===e));
    if(resume){
      await text.pressSequentially(final.slice(8));
      await p.reload();await ready();
      await p.locator('.note-draft').filter({hasText:final}).click();
    }
    assert.equal(await text.inputValue(),resume?final:saved);
    await p.click('.book-editor .book-save');await ready();
    await p.getByText(resume?final:saved,{exact:true}).waitFor();
    assert.equal((await issue('status')).entries,before+4);
    assert.equal(await current.count(),0);
  }
  console.log('Reconnecting under an editor and reopening its draft kept one note and the last words.');
}

async function useExistingTab(p,url){
  const mac=await p.context().newPage();
  const send=async()=>{
    await mac.bringToFront();await mac.click('#storage');
    const dialog=mac.locator('#drawer[open]');
    await dialog.getByText('Send to open tab',{exact:true}).click();
    await dialog.getByText(/within two minutes/).waitFor();
    await mac.keyboard.press('Escape');await p.bringToFront();
    await p.evaluate(()=>dispatchEvent(new Event('focus')));
    await p.locator('.from-mac').waitFor();
  };
  try{
    const draft='Keep this in my browser while I check the other paragraph.';
    await p.goto(url+'?library=1#notes');await p.click('.add-note');
    await p.getByLabel('Note text').fill(draft);
    await mac.goto(url+'?desktop=1#paragraph/p5/s13');
    await mac.locator('#sentence-s13.picked').waitFor();
    await send();
    assert.equal(await p.getByLabel('Note text').inputValue(),draft);
    assert.match(p.url(),/#notes$/);
    await p.getByLabel('Keep my place',{exact:true}).click();
    assert.equal(await p.getByLabel('Note text').inputValue(),draft);
    await p.setViewportSize({width:320,height:568});await send();
    assert.match(await p.locator('.from-mac').innerText(),/¶5, sentence 3/);
    assert.ok(await p.locator('.from-mac').evaluate(e=>e.getBoundingClientRect().bottom<=90&&e.scrollWidth<=e.clientWidth));
    assert.ok(await p.locator('#notice').evaluate(e=>{
      e.textContent='Changes pending. Retry when connected.';
      const clear=e.getBoundingClientRect().top>=document.querySelector('.from-mac').getBoundingClientRect().bottom;
      e.textContent='';return clear;
    }));
    await p.locator('.from-mac').getByText('Open here',{exact:true}).click();
    await p.locator('#sentence-s13.picked').waitFor();
    await p.click('#notes');await p.locator('.note-draft').filter({hasText:'Keep this in my browser'}).click();
    assert.equal(await p.getByLabel('Note text').inputValue(),draft);
    assert.equal(p.context().pages().length,2);
    console.log('An already open tab accepted or declined the position without a reload or lost draft.');
  }finally{await mac.close()}
}

async function reviewByColor(browser){
  const p=await browser.newPage({viewport:{width:320,height:568},offline:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
  const items=[
    {...note('write','Assignment needs a control.'),sid:'s13',target:'s13',pinned:true},
    {...note('green','Check selection bias.'),target:'pin:sage:46:s12:70',excerpt:'caused better retention.'},
    {...note('older','This difference'),target:'mark:sage:0:s12:15',updated:150},
    {...note('early','retrieval group'),sid:'s11',target:'mark:sky:4:s11:19',updated:100},
    {...note('plain','Check method.'),sid:'s11',target:'pin:plain:20:s11:26',excerpt:'scored'},
    answer
  ];
  try{
    await p.addInitScript(book=>localStorage.setItem('paper-logic:'+book.source+':notebook',JSON.stringify(book)),
      {items,source,format:1,revision:6});
    await p.goto(file+'#notes');
    const color=p.getByLabel('Filter notes'),order=p.getByLabel('Sort notes');
    const rows=()=>p.locator('.note-row').evaluateAll(nodes=>nodes.map(n=>n.dataset.record));
    await color.selectOption('sage');assert.deepEqual(await rows(),['green','older']);
    await order.selectOption('paper');assert.deepEqual(await rows(),['older','green']);
    assert.equal(await p.locator('.book-refine span').textContent(),'2 of 5');
    await p.locator('.book-tools input').fill('selection');assert.deepEqual(await rows(),['green']);
    await p.locator('.book-tools input').fill('');
    await color.selectOption('all');assert.deepEqual(await rows(),['early','older','green']);
    await color.selectOption('written');assert.deepEqual(await rows(),['plain','green','write']);
    await color.selectOption('lilac');await p.getByText('No matches',{exact:true}).waitFor();
    await p.getByText('Show everything',{exact:true}).click();
    assert.deepEqual(await rows(),['early','plain','older','green','write']);
    await color.selectOption('sage');
    await p.locator('.book-tab').last().click();assert.equal(await color.isVisible(),false);
    assert.equal(await p.locator('.note-row').count(),1);
    await p.locator('.book-tab').first().click();assert.deepEqual(await rows(),['older','green']);
    const row=p.locator('[data-record=green]'),search=p.locator('.book-tools input');
    await search.fill('selection');
    for(const finish of ['cancel','save']){
      await row.getByText('Edit',{exact:true}).click();
      if(finish==='cancel')await p.keyboard.press('Escape');
      else{
        await p.getByLabel('Note text').fill('Check assignment and selection bias.');
        await p.click('.book-editor .book-save');
      }
      await row.waitFor();
      assert.equal(await color.inputValue(),'sage');assert.equal(await search.inputValue(),'selection');
      assert.equal(await order.inputValue(),'paper');assert.deepEqual(await rows(),['green']);
    }
    await search.fill('');
    for(const width of [320,390,1250]){
      await p.setViewportSize({width,height:width<400?568:820});
      assert.ok(await p.locator('.book-refine').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      assert.ok((await color.boundingBox()).height>=34);
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'green-'+width+'.png')});
    }
    await p.locator('.book-foot').getByText('Export',{exact:true}).click();
    const [download]=await Promise.all([p.waitForEvent('download'),p.getByText('JSON backup',{exact:true}).click()]);
    assert.equal(JSON.parse(require('node:fs').readFileSync(await download.path(),'utf8')).items.length,6);
    await p.reload();await order.waitFor();assert.equal(await order.inputValue(),'paper');
    assert.equal(await color.inputValue(),'');assert.equal((await rows()).length,5);
    console.log('Notes filtered by color, text and annotation. Paper order, full backup and reset passed.');
  }finally{await p.close()}
}

async function longNotebook(browser){
  const p=await browser.newPage({viewport:{width:1040,height:700},offline:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
  try{
    const notes=Array.from({length:1000},(_,i)=>({...note('memo'+i,'Observation '+i+'.'),updated:i+1}));
    const chats=Array.from({length:90},(_,i)=>({...answer,id:'reply'+i,thread:'thread'+i,updated:i+1}));
    const book={items:[...notes,...chats],format:1,revision:1090,source};
    await p.addInitScript(book=>{if(location.protocol==='file:')localStorage.setItem('paper-logic:'+book.source+':notebook',JSON.stringify(book))},book);
    const open=async hash=>{await p.goto('about:blank');await p.goto(file+'#'+hash)};
    const rows=p.locator('.note-row'),list=p.locator('.book-list'),search=p.locator('.book-tools input');
    await open('notes');
    await rows.first().waitFor();assert.ok(await rows.count()<=40);
    assert.match(await p.locator('.book-tab').first().textContent(),/1000/);
    await list.evaluate(el=>el.scrollTop=el.scrollHeight);
    await rows.nth(40).waitFor();assert.ok(await rows.count()<100);
    await search.fill('Observation 0.');await p.locator('[data-record=memo0]').waitFor();
    assert.equal(await rows.count(),1);
    await search.fill('');assert.ok(await rows.count()<=40);
    await p.locator('[data-more=below]').focus();await p.keyboard.press('Enter');
    await rows.nth(40).waitFor();
    assert.ok(await p.locator('.notebook-source:focus').count());
    await open('notes/memo1');
    const item=p.locator('[data-record=memo1][aria-current]');
    await item.waitFor();assert.ok(await rows.count()<=40);
    assert.ok(await item.evaluate(n=>n.getBoundingClientRect().top<n.parentElement.getBoundingClientRect().bottom));
    await p.locator('[data-more=above]').press('Enter');
    assert.ok(await rows.count()>32);
    assert.equal(await p.locator('.notebook-source:focus').count(),1);
    await search.fill('Observation');await p.getByLabel('Sort notes').selectOption('paper');
    const distant=p.locator('[data-record=memo29]');
    await distant.getByText('Edit',{exact:true}).click();await p.getByLabel('Note text').fill('Observation 29. Updated.');
    await p.click('.book-editor .book-save');
    await p.locator('.book-sync').filter({hasText:'Saved in this browser'}).waitFor();
    await distant.getByText('Observation 29. Updated.',{exact:true}).waitFor();
    assert.ok(await distant.evaluate(n=>{
      const a=n.getBoundingClientRect(),b=n.parentElement.getBoundingClientRect();return a.bottom>b.top&&a.top<b.bottom;
    }),'The just edited note disappeared below the viewport');
    await open('conversations/thread1/reply1');
    await p.locator('[data-record=reply1][aria-current]').waitFor();assert.ok(await rows.count()<=40);
    await p.locator('.book-foot').getByText('Export',{exact:true}).click();
    const [download]=await Promise.all([p.waitForEvent('download'),p.getByText('JSON backup',{exact:true}).click()]);
    const saved=JSON.parse(require('node:fs').readFileSync(await download.path(),'utf8'));
    assert.equal(saved.items.length,1090);
    console.log('1,000 notes and 90 chats kept old links, continuous scrolling, keyboard, search and full export.');
  }finally{await p.close()}
}

async function previewQuestion(browser,url){
  const manual=url===file;
  const p=await browser.newPage({viewport:{width:390,height:650},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const sent=[];
  p.setDefaultTimeout(6400);p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.copied=v}}));
  await p.route(/^https?:/,r=>{
    const u=new URL(r.request().url());
    if(u.origin!==new URL(url).origin){errors.push('External request');return r.abort()}
    if(u.pathname==='/discuss')sent.push(r.request().postDataJSON());
    return r.continue();
  });
  const shot=async name=>{
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,(manual?'manual':'connected')+'-'+name+'.png')});
  };
  try{
    await p.goto(url+'#ask/s12');
    const input=question(p),preview=p.getByLabel('Preview question and sources');
    const text='What limits this claim?',follow='How should I revise it?';
    await input.fill(text);await preview.click();
    const scope=p.locator('#drawer.sharing'),full=scope.locator('textarea');
    await full.waitFor({state:'attached'});await shot('first');
    assert.equal(sent.length,0);assert.equal(await p.evaluate(()=>window.copied),undefined);
    await scope.locator('summary').first().click();
    assert.match(await scope.locator('details').first().innerText(),/caused better retention/);
    const prompt=await full.inputValue();assert.ok(prompt.includes(text));
    await scope.getByText('Back to question').click();assert.equal(await input.inputValue(),text);
    await input.press('Enter');
    if(manual){
      await p.getByLabel('Paste reply').fill(JSON.stringify({answer:'An earlier reply.',links:answer.links}));
      assert.equal(await p.evaluate(()=>window.copied),prompt);
      await p.getByRole('button',{name:'Add reply'}).click();
    }
    await p.locator('.exchange').first().waitFor();await input.fill(follow);
    await shot('follow');await preview.click();
    const check=scope.locator('input[type=checkbox]');await full.waitFor({state:'attached'});
    assert.ok(await check.isChecked());assert.ok((await full.inputValue()).includes(text));
    assert.notEqual(await check.evaluate(e=>getComputedStyle(e).appearance),'none');
    assert.equal(await scope.getByText('Earlier messages',{exact:true}).count(),1);
    await shot('history');await check.uncheck();await full.waitFor({state:'attached'});
    const clean=await full.inputValue();
    assert.equal(await scope.getByText('Earlier messages',{exact:true}).count(),0);
    await shot('excluded');
    assert.ok(!clean.includes(text)&&clean.includes(follow));
    assert.equal(JSON.parse(clean.split('\nINPUT\n')[1]).previous_turns.length,0);
    await p.keyboard.press('Escape');assert.equal(sent.length,manual?0:1);
    await p.reload();await input.waitFor();assert.equal(await input.inputValue(),follow);
    await input.press('Enter');
    if(manual){
      const box=p.getByLabel('Paste reply');await box.waitFor();
      assert.equal(await p.evaluate(()=>window.copied),clean);
      await box.fill('A partial reply');
      await p.evaluate(source=>{
        const key='paper-logic:'+source+':notebook',saved=JSON.parse(localStorage.getItem(key));
        const stub=saved.items.find(x=>x.kind==='answer');
        saved.items.push({...stub,id:'other-reader',question:'Reply in another window',text:'Do not forward this.',
          updated:Date.now(),version:++saved.revision});
        localStorage.setItem(key,JSON.stringify(saved));
      },source);
      await p.reload();await box.waitFor();
      await p.getByText('Copy again',{exact:true}).click();
      assert.equal(await p.evaluate(()=>window.copied),clean);
      assert.equal(await box.inputValue(),'A partial reply');
      await p.locator('#notice').filter({hasText:'Your pasted reply is still here'}).waitFor();
      await shot('recopy');
    }else{
      await p.locator('.exchange').nth(1).waitFor();assert.equal(sent.length,2);
      assert.deepEqual(sent[1].history,[]);
    }
    console.log(manual?'Manual copy':'Connected preview','showed the included sources, kept prior messages out on request and survived a reload.');
  }catch(e){await shot('error');throw e}
  finally{await p.close()}
}

async function slowNotebook(p,url){
  // Hold the initial notebook request instead of relying on a timing delay.
  const requests=[],ask=question(p);
  await p.route('**/discuss',r=>{requests.push(r.request().postDataJSON());return r.fallback()});
  await p.goto(url+'#ask/claim:causal');
  await p.locator('.chat-log').waitFor();
  for(let i=1;i<=3;i++){
    await ask.fill('Which evidence is missing? '+i);await ask.press('Enter');
    await p.locator('.exchange').nth(i-1).waitFor();
  }
  await p.locator('.exchange .open-codex').last().click();
  const preview=await p.locator('.transfer-preview textarea').inputValue();
  assert.match(preview,/Paper Logic \/ Claim.*caused better retention/);
  await p.keyboard.press('Escape');
  await p.locator('.history-open').click();
  await p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
  await p.locator('[aria-label="Close notes"]').click();
  for(const edit of [true,false]){
    let release;
    const gate=new Promise(resolve=>{release=resolve});
    await ask.fill('x'.repeat(239)+'𝜃 is held constant. Does the comparison still hold?');
    await p.route('**/notebook',async r=>{await gate;return r.fallback()},{times:1});
    await p.reload();await ask.focus();await ask.press('Enter');
    await p.locator('.chat-status').filter({hasText:'Restoring'}).waitFor();
    assert.equal(requests.length,3);
    if(edit)await ask.fill('Keep editing');
    else await ask.press('Enter');
    release();
    await p.locator('.exchange').nth(edit?2:3).waitFor();
    if(edit){assert.equal(requests.length,3);assert.equal(await ask.inputValue(),'Keep editing')}
  }
  assert.deepEqual(requests.map(t=>t.history.length),[0,1,2,3]);
  const log=p.locator('.chat-log'),toggle=p.locator('.context-toggle');
  await log.evaluate(n=>n.scrollTop=140);
  await toggle.click();await toggle.click();
  assert.equal(await log.evaluate(n=>n.scrollTop),140);
  await p.locator('.exchange .save-turn').last().click();
  const title=await p.locator('.book-page input').first().inputValue();
  assert.equal(title,'x'.repeat(239),'A math symbol cannot be split at the heading limit');
  await p.locator('.book-save').click();
  const saved=()=>p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
  await saved();
  // Simulate a cut title left in a prior version's queue. Both edits must land.
  await p.evaluate(({source,items})=>{
    items[0].title='Old heading '+String.fromCharCode(0xd835);
    items.forEach((item,i)=>{
      const slot='slot'+i;
      localStorage.setItem('paper-logic:'+source+':sync:'+slot,
        JSON.stringify({slot,source,id:item.id,version:0,order:i,action:'put',item}));
    });
  },{source,items:[note('oldhead','Inspect this equation.'),note('nextedit','A later note.')]});
  await p.reload();await saved();
  await p.getByText('A later note.',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes(':sync:')).length),0);
  console.log('Restoring a draft waits for history, preserves edits and keeps the original claim.');
}

(async()=>{
  const browser=apple?await webkit.launch():await chromium.launch({channel:'chrome',chromiumSandbox:true});
  const child=spawn(process.env.PYTHON||'python3',['-B',path.join(__dirname,'reader_fixture.py'),report],{stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  try{
    const {url}=JSON.parse((await lines.next()).value);
    const ctx=await browser.newContext({viewport:{width:1250,height:840},reducedMotion:'reduce'});
    ctx.setDefaultTimeout(5500);
    ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
    await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}}));
    await ctx.route(/^https?:/,r=>{
      if(new URL(r.request().url()).origin===new URL(url).origin)return r.continue();
      errors.push('Unexpected external request');return r.abort();
    });
    const p=await ctx.newPage();
    await throttledHistory(p);
    await imports(p,file);await imports(p,url);
    await missingModel(p,url);
    child.stdin.write('status\n');
    const info=JSON.parse((await lines.next()).value);
    assert.equal(info.entries,8);assert.equal(info.calls.length,0);
    await slowNotebook(p,url);
    await returnToLibrary(p,url);
    await importWhileEditing(p,url);await importWhileEditing(p,file);
    await unreadNotebook(p,url,async cmd=>{child.stdin.write(cmd+'\n');return JSON.parse((await lines.next()).value)});
    await useExistingTab(p,url);
    await p.close();await drafts(ctx);await signedOut(browser);
    await previewQuestion(browser,file);await previewQuestion(browser,url);await longNotebook(browser);await reviewByColor(browser);
    assert.deepEqual(errors,[]);
  }finally{child.stdin.end('stop\n');await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
