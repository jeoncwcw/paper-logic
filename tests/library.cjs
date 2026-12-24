'use strict';
/** Test the bundled local view with a recording bridge and no provider calls. */
const {chromium,webkit}=require('playwright-core');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const stage=fs.mkdtempSync(require('node:os').tmpdir()+'/paperlogic-ui-');
const root=path.resolve(__dirname,'..');
fs.copyFileSync(path.join(root,'skills/paper-logic/assets/math/katex.min.js'),path.join(stage,'katex.min.js'));
for(const file of ['library.html','library.css','library.js','icons.css','type.css','pdf.css','pdf.js']){
  const from=file.startsWith('library')?'macos':'skills/paper-logic/assets';
  fs.copyFileSync(path.join(root,from,file),path.join(stage,file));
}
const base={state:'configured',folder:'~/Documents/Paper Logic',items:[]};
const catalog={state:'accounts',providers:{codex:'connected',claude:'signedOut'},
  models:{'test-one':'Model One','test-two':'Model Two'},model:''};
const items=['Motion cues for monocular object tracking','Retrieval Practice and Delayed Recall','Learning representations from unlabeled videos'].map((title,i)=>({
  title,key:'papers/reading'+i,id:'item'+i,ready:i!==2,modified:new Date(2026,9,22-i).getTime(),notes:i===1?1:i===0?3:0
}));
async function addChecks(page,receive,last,shot){
 const data={...base,folder:base.folder+'/add',items:[{...items[0],arxiv:'2301.01234v2'}],collections:[{id:'topic',name:'My Paper',papers:['item0']}]};
 const title='Attention Is All You Need',arxiv='1706.03762v7';
 const result={state:'choose',reason:'arxiv',candidates:[{title,authors:['Ashish Vaswani','Noam Shazeer'],year:'2017',arxiv}]};
 await receive(data);
 await page.click('#groups [data-scope=topic]');
 await page.evaluate(()=>{window.events=[]});
 await page.click('#submit');
 await page.waitForSelector('#arxiv-query:focus');
 assert.ok(await page.isVisible('#choose-file'));
 assert.deepEqual(await page.evaluate(()=>window.events),[],'A blank search opened the network or file picker');
 await shot('add-paper');
 await page.fill('#arxiv-query',title);await page.press('#arxiv-query','Enter');
 assert.deepEqual(await last(),{op:'read',title,public:true,discover:true,agent:'codex'});
 await receive(result);
 await page.waitForSelector('#candidates .row:focus');
 assert.match(await page.textContent('#candidates'),/Vaswani.*2017.*1706.03762v7/);
 assert.equal(await page.innerText('.result-action'),'Download PDF');
 assert.equal(await page.evaluate(()=>window.events.length),1,'Exact title started a download automatically');
 await shot('arxiv-results');
 await page.click('#candidates .row');
 assert.deepEqual(await last(),{op:'read',title,arxiv,public:true,agent:'codex'});
 await receive({state:'error',message:'Try again.'});
 assert.equal(await page.inputValue('#arxiv-query'),title);
 await page.click('#arxiv-search');await receive({...result,candidates:[]});
 assert.match(await page.innerText('#error'),/No results on arXiv/);
 await page.fill('#arxiv-query','https://arxiv.org/abs');await page.keyboard.type('/'+arxiv);
 assert.equal(await page.inputValue('#arxiv-query'),'https://arxiv.org/abs/'+arxiv);
 assert.ok(await page.isHidden('#error'));
 await page.click('#arxiv-search');await receive(result);
 await page.fill('#arxiv-query','Other title');assert.ok(await page.isHidden('#choices'));
 await page.keyboard.press('Escape');
 assert.ok(await page.isVisible('#groups [data-scope=topic][aria-current]'));
 await page.click('#file');await page.click('#choose-file');
 assert.equal((await last()).op,'chooseFile');
 await page.click('#back-library');await page.click('[data-scope=notes]');
 await page.fill('#title','Personal question');await page.click('#file');
 assert.equal(await page.inputValue('#arxiv-query'),'');
 await page.click('#back-library');
 assert.equal(await page.inputValue('#title'),'Personal question');
 await page.click('[data-scope=all]');
 await page.fill('#title','Motion cues');await page.click('#submit');
 assert.equal((await last()).discover,true);
 await receive({...result,candidates:[{title:items[0].title,arxiv:'2301.01234v2'}]});
 assert.equal(await page.innerText('.result-action'),'Open saved paper');
 await page.click('.result-action');
 assert.deepEqual(await last(),{op:'read',id:items[0].id,key:items[0].key,agent:'codex'});
 await receive({...base,folder:base.folder+'/local',publicLookup:false});
 await page.click('#file');
 assert.ok(await page.isHidden('#online')&&await page.isVisible('#choose-file'));
 await page.click('#search-settings');await page.waitForSelector('#public:focus');
 await page.check('#public');await receive({state:'preference'});await page.click('#close');
 assert.ok(await page.isVisible('#online'));
 await page.click('#back-library');
 await receive(base);
}
async function collectionChecks(page,receive,last,shot){
 const answer='Motion helps on moving pairs. On stationary pairs, the identity transform gives lower errors.';
 const latest={id:'note1',sid:'s1',title:'When does motion help?',text:'From the saved review\n'+answer,
   color:'sky',quote:'On static pairs, identity outperforms $B_t$ on all three measures across all four datasets.'};
 const group={id:'motion',name:'Video tracking',papers:['item0']};
 const data={...base,folder:base.folder+'/editions',items:[
   {...items[0],key:'papers/'+items[0].title,origin:'main.tex',latest},
   {...items[1],notes:0,highlights:1,latest:{id:'mark1',sid:'s2',text:'',quote:'Prior knowledge could also explain the difference.'}},
   {...items[0],id:'revision',key:'papers/'+items[0].title+' 368fbb17',origin:'main.tex',notes:0}
 ],collections:[group,...Array.from({length:10},(_,i)=>({id:'topic'+i,name:'Reading group '+i,papers:[]}))]};
 const openAndReturn=async id=>{
   const row='[data-paper="'+id+'"] .row';
   await page.click(row);assert.equal((await last()).id,id);
   await page.evaluate(()=>window.returnToLibrary());await receive(data);
   await page.waitForSelector(row+':focus');
 };
 const visible=selector=>page.locator(selector).evaluate(node=>{
   const b=node.getBoundingClientRect();
   return b.top>=0&&b.bottom<=innerHeight&&node.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
 });
 const preview=async()=>{
   assert.equal(await page.textContent('#note-title'),latest.title);
   assert.equal(await page.textContent('#comment'),answer);
   assert.equal(await page.locator('#quote[data-color=sky] annotation').textContent(),'B_t');
   assert.ok(await visible('#note-title')&&await visible('#comment'),'Question and answer visible on open');
   await shot('note-preview');
 };
 await receive(data);
 await preview();
 const formula={...latest,title:'How big is $\\Delta$?',text:'~20%, $15 to $60, $$\\Delta=11$$'};
 await receive({...data,items:[{...data.items[0],latest:formula},...data.items.slice(1)]});
 assert.equal(await page.locator('#note-title annotation').textContent(),'\\Delta');
 assert.equal(await page.locator('#comment annotation').textContent(),'\\Delta=11');
 assert.match(await page.innerText('#comment'),/~20%, \$15 to \$60,/);
 await receive(data);
 await openAndReturn('item1');
 assert.equal(await page.textContent('#detail-title'),items[1].title);
 assert.ok(await page.isHidden('#note-title')&&await page.isHidden('#comment'));
 assert.equal(await page.textContent('#latest-heading'),'Latest highlight');
 await page.click('#close-details');await openAndReturn('item0');assert.ok(await page.isHidden('#details'));
 await page.setViewportSize({width:390,height:844});await openAndReturn('item1');
 assert.ok(await page.isHidden('#side-sheet'));
 await page.mouse.move(1,1);
 assert.ok(await page.evaluate(()=>getComputedStyle(document.activeElement.closest('.entry')).backgroundColor!==
   getComputedStyle(document.querySelector('.entry')).backgroundColor),'Returned paper is visibly marked');
 await page.click('[data-paper=item0] .details');await preview();
 await page.click('#memberships .member');await page.waitForSelector('#open-shelves:focus');
 await page.click('#manage');
 for(const selector of ['.details','input']){
   const labels=await page.locator('#papers '+selector).evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
   assert.equal(new Set(labels).size,3,'Every edition needs a distinct action name');
   assert.ok(labels.every(x=>x.split(items[0].title).length<3),'Scope labels should not repeat the paper title');
 }
 const hit=page.locator('[data-paper=revision] label'),box=await hit.boundingBox();
 assert.ok(box.width>=44&&box.height>=44);
 await hit.click({position:{x:2,y:22}});
 assert.ok(await page.isChecked('[data-paper=revision] input'));
 assert.deepEqual(await last(),{op:'collection',action:'add',source:'revision',collection:'motion'});
 const reject=async selector=>{
   await receive({state:'error',message:'Could not save this collection.'});
   await page.waitForSelector(selector+':focus');
   assert.ok(await visible(selector)&&await visible('.save-error'),'Failed control and error remain visible together');
 };
 await reject('[data-paper=revision] input');
 assert.ok(!await page.isChecked('[data-paper=revision] input'));
 assert.ok(await page.isVisible('[data-paper=revision]+.save-error'));
 await page.click('#manage');await page.click('[data-paper=item0] .details');await page.click('#organize');
 const check='#memberships input[data-group=motion]';
 await page.uncheck(check);await reject(check);assert.ok(await page.isChecked(check));await shot('collection-error');
 const another='#memberships input[data-group=topic0]',lastTopic='#memberships input[data-group=topic1]';
 await page.click(check);await page.check(another);await page.check(lastTopic);
 assert.equal((await last()).action,'remove');
 const empty={...data,collections:[{...group,papers:[]},...data.collections.slice(1)]};
 await receive(empty);
 await page.waitForFunction(()=>window.events.at(-1)?.collection==='topic0');
 await reject(another);
 assert.ok(!await page.isChecked(check)&&!await page.isChecked(another)&&!await page.isChecked(lastTopic));
 assert.match(await page.innerText('.save-error'),/Later changes were not saved/);
 await page.check(another);
 const one={...empty,collections:empty.collections.map(g=>g.id==='topic0'?{...g,papers:['item0']}:g)};
 // Let the first disk write finish while the second checkbox is pressed.
 const held=await page.locator(lastTopic).boundingBox();
 await page.mouse.move(held.x+held.width/2,held.y+held.height/2);await page.mouse.down();
 await receive(one);
 await page.mouse.up();await page.waitForFunction(()=>window.events.at(-1)?.collection==='topic1');
 assert.ok(await page.isChecked(lastTopic));await page.click('#organize');
 assert.equal((await last()).collection,'topic1');
 await receive({...one,collections:one.collections.map(g=>g.id==='topic1'?{...g,papers:['item0']}:g)});
 await page.waitForSelector('#manage:focus');assert.ok(await visible('#manage'));
 await page.click('#manage');await page.click('[data-paper=item0] .details');await page.click('#organize');
 await page.check(check);await receive(data);
 await page.click(check);await receive(empty);
 await page.waitForSelector(check+':focus');assert.ok(!await page.isChecked(check));
 await page.keyboard.press('Escape');await page.keyboard.press('Escape');await page.waitForSelector('#manage:focus');
 assert.ok(await visible('#manage'));
 await receive({...data,collections:[],collectionError:'Could not read collections.'});
 assert.ok(await page.isVisible('#collection-notice'));
}
async function findNotes(page,receive,last,shot){
 const width=320,copy={...items[0],key:'papers/personal copy',origin:'camera-ready.zip / main.tex'};
 const group={id:'copies',name:'Tracking',papers:[]};
 const data={...base,folder:base.folder+'/copies',collections:[group],resume:{key:copy.key,source_id:copy.id},items:[
   ...items,copy,...Array.from({length:90},(_,i)=>({...items[0],key:'papers/'+i,id:'r'+i,title:'Broad study '+i}))
 ]};
 await page.setViewportSize({width:1280,height:800});
 await page.waitForFunction(()=>!matchMedia('(max-width:1059px)').matches);
 await receive(data);
 assert.equal(await page.locator('#papers .entry').first().getAttribute('data-key'),copy.key);
 assert.equal(await page.locator('.entry .details[aria-expanded=true]').count(),1);
 await page.click('[data-key="papers/reading0"] .details');
 await page.click('#open-paper');assert.equal((await last()).key,'papers/reading0');
 await receive(data);await page.waitForSelector('[data-key="papers/reading0"] .row:focus');
 await receive({...data,reopen:{id:copy.id,key:copy.key}});
 assert.equal((await last()).key,copy.key);assert.ok((await last()).recover);
 await receive(data);
 assert.ok(await page.isVisible('#copy-hint'));
 await page.click('#groups .scope');await page.click('#manage');await page.fill('#title',copy.title);
 const checks=page.locator('#papers input[data-source=item0]');
 await checks.first().check();
 assert.equal(await checks.count(),2);assert.ok(await checks.last().isChecked());
 assert.equal((await last()).action,'add');
 await receive({...data,collections:[{...group,papers:[copy.id]}]});
 await page.click('#manage');
 assert.equal(await page.innerText('#membership-hint'),'Showing 2 of 2 papers');
 assert.equal(await page.innerText('#groups .scope span:last-child'),'2');
 await page.fill('#title','camera-ready');
 assert.equal(await page.innerText('#membership-hint'),'Showing 1 of 2 papers');
 await page.fill('#title','');assert.equal(await page.innerText('#membership-hint'),'2 papers in this collection');
 await shot('shared-collection');
 await page.click('#manage');await checks.last().uncheck();assert.ok(!await checks.first().isChecked());
 await receive(data);await page.click('#manage');
 assert.equal(await page.locator('#papers .row').count(),0);
 await page.click('#scopes .scope');
 await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
 await page.fill('#title','broad');assert.equal(await page.evaluate(()=>scrollY),0);
 assert.ok(await page.isVisible('#note-status button'));
 await page.fill('#title',copy.title);await page.press('#title','Enter');
 assert.match(await page.innerText('#candidates'),/camera-ready\.zip/);
 await page.click('#back-library');
 await page.fill('#title','broad');
 await page.evaluate(()=>{document.getElementById('public').checked=true;window.events=[]});
 await page.locator('#scopes .scope').filter({hasText:'With notes'}).click();
 assert.equal(await page.inputValue('#title'),'broad');
 const find=async q=>{
   await page.fill('#title',q);await page.press('#title','Enter');
   const call=await last();assert.equal(call.op,'findNotes');assert.equal(call.query,q);return call.token;
 };
 const stale=await find('A private remark'),current=await find('Strasse');
 const data1={state:'noteMatches',token:current,total:31,limit:30,offset:0,skipped:0};
 const hit={key:copy.key,source:copy.id,id:'note1',sid:'s10',updated:copy.modified,kind:'note',color:'sky',
   field:'text',snippet:'Die Straße zur Bibliothek',match:'Straße'};
 const second={...hit,id:'note2',sid:'s12',kind:'highlight',snippet:'Straße im Schnee. The reported error was $14.480^\\circ$/s.'};
 await receive({...data1,matches:[hit,second]});
 await receive({state:'noteMatches',token:stale,message:'Old response'});
 assert.equal(await page.locator('.result mark').first().innerText(),'Straße');
 await page.waitForSelector('.result math');
 assert.deepEqual(await page.locator('.result mark').allInnerTexts(),['Straße','Straße']);
 const controls=await page.locator('.result .plain').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label')));
 assert.ok(controls.every(x=>x.includes('camera-ready.zip'))&&new Set(controls).size===2);
 await shot('local-search');await page.setViewportSize({width,height:568});await shot('local-search');
 await page.click('#note-pages button:last-child');assert.equal((await last()).offset,30);
 await receive({...data1,offset:30,matches:[second],token:(await last()).token});
 await page.click('.result .row');
 assert.deepEqual(await last(),{op:'read',key:copy.key,id:copy.id,view:'s12/note/note2',agent:'codex'});
 await receive(data);assert.equal((await last()).offset,30);
 await receive({...data1,offset:30,matches:[hit],token:(await last()).token});
 assert.equal((await last()).offset,0,'Edited mark moved to the first page');
 await receive({...data1,matches:[second],token:(await last()).token});
 await page.waitForSelector('.result .row:focus');
 assert.ok(await page.locator('.result .row').evaluate(n=>n.getBoundingClientRect().top>=document.querySelector('header').getBoundingClientRect().bottom));
 const formula=await find('14.480°/s');
 await receive({...data1,token:formula,total:1,matches:[{...second,match:'14.480^\\circ$/s'}]});
 await page.waitForSelector('.result mark math');assert.equal(await page.locator('.result mark').last().innerText(),'/s');
 const late=await find('Only on my computer');
 await page.check('#chats');
 await page.click('#open-shelves');await page.locator('#scopes .scope').filter({hasText:'All papers'}).click();
 await receive({...data1,matches:[hit],token:late});
 assert.equal(await page.inputValue('#title'),'');assert.equal(await page.locator('.result').count(),0);
 assert.ok(!await page.isChecked('#chats'));
 await page.fill('#title','My margin remark');await page.press('#title','Enter');
 await page.waitForSelector('#empty button:focus');
 await shot('title-miss');
 await page.keyboard.press('Enter');
 const local=await last();
 assert.equal(local.op,'findNotes');assert.equal(local.query,'My margin remark');
 assert.equal(await page.inputValue('#title'),local.query);
 await receive({...data1,token:local.token,total:1,matches:[{...hit,snippet:local.query,match:local.query}]});
 await page.waitForSelector('.result .row:focus');
 assert.ok(await page.evaluate(()=>window.events.every(e=>e.op==='findNotes'||e.op==='read'&&!!e.key&&!e.title&&!e.public)));
 await receive({...data,folder:base.folder+'/empty-notes',items:[items[2]]});
 await page.fill('#title','Absent title');
 await page.evaluate(()=>{window.events=[]});
 await page.keyboard.down('Enter');await page.waitForSelector('#submit:focus');
 await page.keyboard.down('Enter');await page.keyboard.up('Enter');
 assert.deepEqual(await page.evaluate(()=>window.events),[],'Held Enter triggered a public search');
 await receive({...data,folder:base.folder+'/questions',items:[{...items[0],notes:0}]});
 await page.fill('#title','Where did I ask this?');await page.press('#title','Enter');
 await page.waitForSelector('#empty button:focus');
 assert.equal(await page.innerText('#empty button'),'Search saved conversations');
 assert.ok(!await page.isChecked('#chats'));
 assert.deepEqual(await page.evaluate(()=>window.events),[]);
 await page.keyboard.press('Enter');
 await page.waitForFunction(()=>window.events.at(-1)?.op==='findNotes');
 assert.ok(await page.isChecked('#chats'));
 assert.equal((await last()).query,'Where did I ask this?');
 await page.evaluate(()=>{window.events=[]});
 const sample={...items[0],title:'Inside MoCA4D',key:'papers/MoCA4D'};
 await receive({...base,folder:base.folder+'/sample',items:[sample]});
 await page.fill('#title','MoCA4D');await page.press('#title','Enter');
 await page.waitForSelector('#papers .row:focus');
 assert.match(await page.textContent('#submit'),/Find on arXiv/);
 assert.deepEqual(await page.evaluate(()=>window.events),[],'Folder name alone opened a partial reading');
 const full={...items[0],title:'MoCA4D: A paper',key:'papers/paper',id:'whole'};
 await receive({...base,folder:base.folder+'/sample',items:[sample,full]});
 await page.fill('#title','MoCA4D');await page.press('#title','Enter');
 assert.equal((await last()).key,full.key);
 await page.evaluate(async d=>{
   window.receive(d);
   document.getElementById('title').focus();
   await new Promise(resolve=>requestAnimationFrame(resolve));
 },{...base,folder:base.folder+'/sample',items:[full,{...full,key:'paper'}]});
 assert.equal(await page.evaluate(()=>document.activeElement.id),'title','Returning took focus from the next search');
 await page.fill('#title','MoCA4D');await page.press('#title','Enter');
 await page.waitForSelector('#candidates .row:focus');
 assert.deepEqual(await page.locator('#candidates .meta').allTextContents(),['papers/paper','paper']);
 await page.locator('#candidates .row').last().click();assert.equal((await last()).key,'paper');
}
async function deepReturn(page,receive,shot){
 const books=Array.from({length:136},(_,i)=>({...items[0],key:'papers/reading'+i,id:'p'+i,
   title:'How do long titles affect a reading list? Comparing trial '+i+' across three different displays'}));
 const groups=Array.from({length:42},(_,i)=>({id:'g'+i,name:'Reading list '+(i+1),papers:[]}));
 const long='Visual reasoning in three dimensions and video sequences, revised edition';
 groups.push({id:'topics',name:long,papers:books.map(x=>x.id)});
 const selected=books[125],line=page.locator('[data-paper=p125] .row');
 const steady=async()=>page.evaluate(async()=>{
   await document.fonts.ready;
   for(let i=0;i<5;i++)await new Promise(done=>requestAnimationFrame(done));
 });
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:740});
   await page.reload();
   const data={...base,folder:base.folder+'/deep'+width,items:books,collections:groups};
   await receive(data);await steady();
   if(width>734){
     await page.locator('#skip-shelves').press('Enter');await page.waitForSelector('#papers .row:focus');
     await page.locator('#scopes .scope').nth(1).press('Enter');await page.waitForSelector('#note-type:focus');
     await page.keyboard.press('/');await page.waitForSelector('#title:focus');
     await page.locator('#scopes .scope').first().press('Enter');
   }
   await line.evaluate(n=>n.scrollIntoView({block:'center'}));await steady();
   await line.evaluate(n=>n.scrollIntoView({block:'center'}));await steady();
   const top=(await line.boundingBox()).y;
   await line.click();await page.reload();
   // The just-edited notebook is first by modification time. Browsing
   // should still resume at its old position between the same neighbors.
   await receive({...data,items:[selected,...books.filter(x=>x!==selected)],resume:{key:selected.key,source_id:selected.id}});
   await page.waitForSelector('[data-paper=p125] .row:focus');await steady();
   assert.equal(await page.locator('#papers .entry').nth(125).getAttribute('data-paper'),'p125');
   assert.ok(Math.abs((await line.boundingBox()).y-top)<35,'The focused paper moved after the font loaded');
   if(width<=734)await page.click('#open-shelves');
   await page.locator('#groups .scope').last().click();
   await page.click('#manage');await shot('long-topic');
   if(width<=734)assert.ok(await page.locator('#open-shelves span').evaluate(n=>
     getComputedStyle(n).webkitLineClamp==='none'&&n.getBoundingClientRect().bottom<=n.parentElement.getBoundingClientRect().bottom));
   const deep=page.locator('[data-paper=p119] input');
   await deep.evaluate(n=>n.scrollIntoView({block:'center'}));await steady();
   await shot('edit-deep');
   const done=await page.locator('#manage').boundingBox(),heading=await page.locator('#list-heading').boundingBox();
   assert.ok(done.y>=0&&done.y+done.height<=740);
   assert.ok(heading.y>=0&&heading.y+heading.height<740/2);
   assert.ok(await page.locator('#manage').evaluate(n=>{
     const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.left+5,r.top+5));
   }));
   // Leave just the last line and metadata of a wrapped paper in view.
   // Neither the pinned heading nor a neighboring paper may own its controls.
   const partial=page.locator('[data-paper=p119]');
   await partial.evaluate(n=>scrollBy(0,n.getBoundingClientRect().bottom-
     document.getElementById('list-heading').getBoundingClientRect().bottom-62));
   await steady();
   for(const selector of ['label','.details']){
     assert.ok(await partial.locator(selector).evaluate(n=>{
       const r=n.getBoundingClientRect(),box=n.parentElement.getBoundingClientRect();
       return r.top>=document.getElementById('list-heading').getBoundingClientRect().bottom&&
         r.bottom<=box.bottom&&r.height>=36&&r.width>=36&&
         n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
     }),selector+' was hidden by the collection title');
   }
   await partial.locator('.row').focus();await steady();
   assert.ok((await partial.locator('.row').boundingBox()).y>=heading.y+heading.height);
   await page.click('#manage');await line.click();await page.reload();await receive(data);await steady();
   if(width<=734)await page.click('#open-shelves');
   const active=page.locator('#groups [aria-current]'),bounds=await active.boundingBox();
   assert.ok(bounds.y>0&&bounds.y+bounds.height<=740,'Active collection is out of view');
 }
}
async function main(){
 const browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
 const errors=[];
 try{
  for(const width of [1280,760]){
   const page=await browser.newPage({viewport:{width,height:width>1000?840:725}});
   page.setDefaultTimeout(4000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route(/^https?:/,r=>{errors.push('Unexpected network');r.abort()});
   await page.addInitScript(()=>{
     window.events=[];
     window.webkit={messageHandlers:{library:{postMessage(data){window.events.push(data)}}}};
   });
   await page.goto(pathToFileURL(path.join(stage,'library.html')).href);
   const receive=data=>page.evaluate(d=>window.receive(d),data);
   const last=()=>page.evaluate(()=>window.events.at(-1));
   const shot=async name=>{
     await page.evaluate(()=>document.fonts.ready);
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth),'No overflow');
     if(process.env.AXE==='1')await require('./accessibility.cjs').audit(page,name+' '+page.viewportSize().width);
     if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'-'+page.viewportSize().width+'.png')});
   };
   assert.equal((await last()).op,'library');
   await receive({state:'setup',suggested:base.folder});
   await shot('setup');await page.click('#elsewhere');assert.equal((await last()).op,'chooseFolder');
   await receive(base);await receive(catalog);
   await shot('empty');
   await addChecks(page,receive,last,shot);
   await page.fill('#title','Unpublished draft');
   await page.evaluate(()=>{window.events=[]});
   await page.press('#title','Enter');await page.waitForSelector('#submit:focus');
   await page.evaluate(()=>document.getElementById('compose').requestSubmit());
   assert.deepEqual(await page.evaluate(()=>window.events),[],'A new library sent a private title');
   await page.keyboard.press('Enter');
   assert.equal((await last()).public,true);assert.equal((await last()).title,'Unpublished draft');
   await receive(base);await page.fill('#title','');
   await page.click('#demo');assert.equal((await last()).demo,true);
   await receive({...base,items});
   await receive({...base,items,reopen:items[1].id});
   assert.deepEqual(await last(),{op:'read',key:items[1].key,id:items[1].id,recover:true,agent:'codex'});
   await receive({...base,items,reopen:items[2].id});
   assert.notEqual((await last()).id,items[2].id,'Do not generate a new review while recovering a reader');
   await receive({...base,items});
   await shot('shelf');await page.click('#provider');await receive(catalog);await shot('settings');
   await page.selectOption('#model','test-one');
   assert.deepEqual(await last(),{op:'model',model:'test-one'});
   await receive({...catalog,state:'model',model:'test-one'});
   await page.click('#close');
   assert.equal(await page.textContent('#service'),'Model One');
   await page.fill('#title','recall');
   assert.equal(await page.locator('.row').count(),1);
   await page.click('.row');
   assert.equal((await last()).id,'item1');
   await receive({event:'progress',label:'Tracing claims and evidence',step:1,count:3});
   await page.click('#cancel');assert.equal((await last()).op,'cancel');await receive({state:'cancelled'});
   await page.fill('#title','Test Title');await page.click('#settings');await receive({...catalog,model:'test-one'});
   await page.uncheck('#public');await page.click('#close');await page.click('#submit');
   assert.equal((await last()).public,false);
   await receive({state:'choose',candidates:[{title:'<em>not HTML</em>',arxiv:'2301.01234v1',authors:['Sample'],year:'2023'}]});
   assert.equal(await page.locator('#choices em').count(),0);
   await page.click('#candidates .row');assert.equal((await last()).arxiv,'2301.01234v1');
   await receive({state:'verify',arxiv:'2301.01234v1',title:'Study',file:'/tmp/Example.pdf'});
   await page.click('#inspect');assert.equal((await last()).op,'inspect');
   await page.click('#analyse');assert.equal((await last()).arxiv,'2301.01234v1');
   await receive({state:'error',message:'Choose another paper.'});
   await receive({event:'file',file:'/tmp/Example Paper.pdf'});
   assert.equal((await last()).file,'/tmp/Example Paper.pdf');
   assert.equal((await last()).analyze,undefined);
   const runs={'test-one':'session1','test-two':'session2'};
   await receive({...catalog,model:'test-one',runs});
   await receive({state:'confirm',id:'item4',title:'Example paper',paragraphs:9,key:'papers/Example paper',
     steps:4,sample:7,resume:true,savedStages:{session1:2}});
   assert.match(await page.innerText('#filehint'),/7 complete paragraphs/);
   assert.match(await page.innerText('#stageNote'),/2 of 4 stages saved/);
   assert.equal(await page.innerText('#analyse'),'Resume analysis');
   assert.ok(await page.isHidden('#list'));
   assert.equal(await page.inputValue('#title'),'');
   assert.equal(await page.inputValue('#runModel'),'test-one');
   await receive({...catalog,model:'retired'});
   assert.ok(await page.isDisabled('#analyse'));
   await page.selectOption('#runModel','test-two');
   assert.ok(await page.isDisabled('#analyse'));
   assert.deepEqual(await last(),{op:'model',model:'test-two'});
   await receive({...catalog,state:'model',model:'test-two',runs});
   assert.match(await page.innerText('#stageNote'),/starts a new analysis.*Model One.*2 saved stages/);
   assert.equal(await page.innerText('#analyse'),'Analyze paper');
   await shot('confirm');
   await page.click('#analyse');assert.equal((await last()).analyze,'item4');
   assert.equal((await last()).model,'test-two');
   await receive({state:'account',agent:'codex',connection:'signedOut'});
   assert.ok(await page.locator('#preferences').isVisible());
   await page.click('#close');
   await receive({state:'confirm',id:'item4',title:'Example paper',paragraphs:9,key:'papers/Example paper',
     steps:4,resume:true,savedStages:{session1:2,session2:1}});
   assert.ok(await page.isVisible('#saved-choice'));
   await page.selectOption('#saved-choice','session1');
   await shot('recover');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await page.click('#read-existing');
   const recovered=await last();
   assert.equal(recovered.restoreRun,'session1');
   assert.equal(recovered.analyze,undefined);
   assert.equal(recovered.id,'item4');
   await receive({state:'error',message:'Missing stage.'});
   if(width===1280){
     await collectionChecks(page,receive,last,shot);
     await findNotes(page,receive,last,shot);await deepReturn(page,receive,shot);
   }
   await page.close();
  }
  if(process.env.AXE==='1')require('./accessibility.cjs').report();
  assert.deepEqual(errors,[]);
  console.log('Library setup, paper return, note previews, collection controls, accounts, file import and cancellation passed.');
 }finally{await browser.close();fs.rmSync(stage,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
