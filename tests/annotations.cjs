/** Text marks must survive reflow and reload without rewriting the paper. */
'use strict';
const {chromium,webkit}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const assert=require('node:assert/strict');
const report=pathToFileURL(process.argv[2]||path.resolve(__dirname,'../examples/demo/report.html')).href;

async function trial(browser,width,height){
  const p=await browser.newPage({viewport:{width,height},hasTouch:width<760,reducedMotion:'reduce'});
  p.setDefaultTimeout(4000);
  const errors=[];
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
    value:{writeText:async text=>{window.copied=text}}}));
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(/^https?:/,r=>{errors.push('Network request');return r.abort()});
  const at=s=>p.locator(s).first();
  const click=s=>at(s).click();
  const shot=async name=>{
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'ink-'+width+'-'+name+'.png')});
  };
  const ready=()=>p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
  const text=()=>p.locator('#paper .s').allTextContents();
  const ink=color=>p.evaluate(c=>Array.from(CSS.highlights.get('ink-'+c)||[],r=>r.toString()),color);
  async function visiblePalette(toolbar){
    assert.equal(await toolbar.locator('.ink-choice').count(),8);
    const clipped=await toolbar.locator('button:visible').evaluateAll(buttons=>buttons.filter(b=>{
      const r=b.getBoundingClientRect();
      return r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||
        !b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }).map(b=>b.getAttribute('aria-label')||b.textContent));
    assert.deepEqual(clipped,[],'Highlighter controls outside the visible toolbar');
    assert.equal(await toolbar.locator('.ink-choice:visible').count(),8);
  }
  async function hit(sid,ink){
    await at('#sentence-'+sid).evaluate(n=>n.scrollIntoView({block:'center'}));await ready();
    const [x,y]=await p.evaluate(({sid,ink})=>{
      const sentence=document.getElementById('sentence-'+sid),r=new Range();
      r.selectNodeContents(Array.from(sentence.childNodes).find(n=>n.nodeType===3));
      const b=(ink?[...CSS.highlights.get('ink-'+ink)][0]:r).getClientRects()[0];
      return [b.left+b.width/2,b.top+b.height/2];
    },{sid,ink});
    if(width<760)await p.touchscreen.tap(x,y);else await p.mouse.click(x,y);
    await ready();
  }
  async function selection(sid,from,last,to,manual=false){
    await p.locator('#sentence-'+sid).scrollIntoViewIfNeeded();
    await ready();
    await p.evaluate(({sid,from,last,to})=>{
      const sentence=id=>document.getElementById('sentence-'+id);
      const text=id=>Array.from(sentence(id).childNodes).find(n=>n.nodeType===3);
      const rng=new Range();rng.setStart(text(sid),from);rng.setEnd(text(last),to);
      const s=getSelection();s.removeAllRanges();s.addRange(rng);
    },{sid,from,last,to});
    if(manual)return;
    const row=at('#selection-actions');await row.waitFor();
    const b=await row.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width);
    if(width===320)await visiblePalette(row);
  }
  async function drag(sid,from,to){
    const sentence=at('#sentence-'+sid);
    await sentence.evaluate(n=>n.scrollIntoView({block:'center'}));await ready();
    const [x,y,end]=await sentence.evaluate((n,[from,to])=>{
      const t=[...n.childNodes].find(x=>x.nodeType===3),r=new Range();
      r.setStart(t,from);r.setEnd(t,to);
      const b=r.getBoundingClientRect();return [b.left+1,b.top+b.height/2,b.right-1];
    },[from,to]);
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(end,y,{steps:6});
    assert.ok(await at('#selection-actions').isHidden());
    await p.mouse.up();await ready();
  }
  let phase='continuous highlighter';
  try{
    await p.goto(report+'#paragraph/p5/s12');await ready();
    const active=at('#ink-bar'),undo=p.getByLabel('Undo last highlight');
    await at('#highlighter').focus();await p.keyboard.press('Enter');
    await active.waitFor();
    assert.ok(await active.evaluate(n=>n.scrollWidth<=n.clientWidth&&n.getBoundingClientRect().right<=innerWidth));
    if(width===320)await visiblePalette(active);
    assert.ok(await active.locator('.text-button').evaluateAll(buttons=>buttons.every(b=>{
      const r=new Range();r.selectNodeContents(b);
      return r.getClientRects().length===1&&b.scrollWidth<=b.clientWidth;
    })),'Broken word in a highlighter button');
    await shot('start');
    assert.ok(await undo.isDisabled());
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.ink),'gold');
    await drag('s12',5,15);assert.deepEqual(await ink('gold'),['difference']);
    await click('#ink-bar [data-ink=sage]');
    await drag('s13',0,8);assert.deepEqual(await ink('sage'),['Students']);
    await shot('repeat');await drag('s12',5,15);
    assert.deepEqual(await ink('gold'),[]);assert.equal((await ink('sage')).length,2);
    await undo.click();assert.deepEqual(await ink('gold'),['difference']);
    await undo.click();assert.deepEqual(await ink('sage'),[]);
    await undo.click();assert.deepEqual(await ink('gold'),[]);
    assert.ok(await undo.isDisabled());
    await selection('s12',46,'s13',13,true);await ready();
    assert.deepEqual(await ink('sage'),[]);
    const swatch=at('#ink-bar [data-ink=sky]');
    if(width<760)await swatch.tap();else await swatch.click();
    assert.deepEqual(await ink('sky'),['caused better retention.','Students chos']);
    await undo.click();
    await at('#page').focus();await selection('s12',5,'s12',15,true);
    await p.keyboard.press('Enter');assert.deepEqual(await ink('sky'),['difference']);
    await undo.click();await p.keyboard.press('Escape');
    await active.waitFor({state:'hidden'});
    assert.equal(await p.evaluate(()=>document.activeElement.id),'highlighter');
    await click('#highlighter');await active.getByText('Done').click();assert.ok(await active.isHidden());
    await click('#highlighter');await p.reload();await ready();assert.ok(await active.isHidden());
    assert.equal(await p.locator('.annotation-pin').count(),0);
    phase='multi-sentence mark';
    await click('#sentence-s13 .ordinal');
    assert.equal(await at('.par.reading .s.picked').getAttribute('data-sid'),'s13');
    await click('#sentence-s12 .ordinal');
    assert.equal(await at('.par.reading .s.picked').getAttribute('data-sid'),'s12');
    const initial=await text();
    await selection('s12',46,'s13',13);
    await shot('select');await click('#selection-actions [data-ink=gold]');
    await at('.annotation-pin').waitFor();
    assert.match(await at('.annotation-pin').getAttribute('aria-label'),/Yellow highlight, Paragraph 5, sentence 2 .*caused better retention/);
    const multi=await ink('gold');assert.deepEqual(multi,['caused better retention.','Students chos']);
    await shot('new');await p.reload();await at('.annotation-pin').waitFor();
    await at('.annotation-pin').evaluate(n=>n.scrollIntoView({block:'center'}));await ready();
    assert.ok(await at('.annotation-pin').evaluate(n=>{
      const r=n.getBoundingClientRect();
      return r.width>=24&&[.5,r.width/2,r.width-.5].every(dx=>
        n.contains(document.elementFromPoint(r.left+dx,r.top+r.height/2)));
    }),'A scrollbar or other control covered part of the note pin');
    assert.deepEqual(await ink('gold'),multi);
    assert.deepEqual(await text(),initial);
    phase='recolor';
    const pin=await at('.annotation-pin').elementHandle();
    await click('.annotation-pin');await shot('popover');
    await p.keyboard.press('Shift+Tab');
    assert.ok(await at('.annotation-card .note-commands button:last-child').evaluate(v=>v===document.activeElement));
    for(let i=0;i<3;i++)await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.ink),'sage');
    await p.keyboard.press('Enter');await ready();
    assert.ok(await at('.annotation-pin').evaluate(v=>v===document.activeElement));
    assert.ok(await pin.evaluate(v=>v===document.activeElement&&v.isConnected),'Recolor replaced the active margin button');
    await pin.dispose();
    assert.deepEqual(await ink('gold'),[]);assert.deepEqual(await ink('sage'),multi);
    phase='convert to note';
    await click('.annotation-pin');
    await p.getByRole('button',{name:'Add note',exact:true}).click();
    await p.getByLabel('Note text').fill('Test whether selection could explain the difference.');
    await click('.book-save');await at('.marked-note .note-text').waitFor();
    assert.equal(await at('.marked-note .ink-key').innerText(),'Green highlight');
    await click('.marked-note .note-excerpt');
    assert.deepEqual(await p.evaluate(()=>[...CSS.highlights.get('excerpt')].map(r=>r.toString())),multi);
    if(width<761)await click('#back-to-place');
    await click('[aria-label="Close notes"]');await p.reload();await ready();
    assert.deepEqual(await ink('sage'),multi);
    await selection('s12',46,'s13',13);
    await click('#selection-actions [data-ink=lilac]');await ready();
    assert.deepEqual(await ink('sage'),[]);assert.deepEqual(await ink('lilac'),multi);
    assert.equal(await at('.annotation-pin').innerText(),'');
    assert.match(await at('.annotation-pin').getAttribute('aria-label'),/Purple highlight with note, Paragraph 5, sentence 2/);
    await click('.annotation-pin');await shot('note');
    assert.match(await at('.annotation-card p').textContent(),/selection/);
    phase='ask from a margin note without copying the private comment';
    await click('.annotation-card .ask-passage');
    assert.deepEqual(await p.evaluate(()=>[...CSS.highlights.get('excerpt')].map(r=>r.toString())),multi);
    assert.equal(await at('.focus-text').textContent(),multi.join(' '));
    assert.equal(await p.locator('.comparison').count(),0);
    await at('[name=question]').fill('Do these two sentences agree?');await shot('ask-mark');
    await click('.compose .send');await p.waitForFunction(()=>window.copied?.includes('INPUT'));
    const prompt=await p.evaluate(()=>window.copied);
    assert.ok(!prompt.includes('Test whether selection')&&!prompt.includes('pin:plain:'));
    const context=JSON.parse(prompt.split('\nINPUT\n')[1]);
    assert.equal(context.reader_excerpt,multi.join(' '));assert.equal(context.target.through,'s13');
    assert.equal(context.target.compare,undefined);
    assert.deepEqual(context.passages.slice(0,2).map(x=>x.sid),['s12','s13']);
    await p.locator('.handoff').getByRole('button',{name:'Cancel',exact:true}).click();
    await at('[name=question]').press('Escape');await click('#notes');
    await click('.marked-note .ask-passage');
    assert.equal(await at('[name=question]').inputValue(),'Do these two sentences agree?');
    assert.ok(await at('#drawer').isHidden());
    await at('[name=question]').fill('');
    assert.match(await at('#back-to-place').innerText(),/Back to notes/);
    await click('#back-to-place');await at('.marked-note .ask-passage:focus').waitFor();
    assert.ok(await at('.marked-note[aria-current]').isVisible());
    await click('[aria-label="Close notes"]');
    await p.evaluate(()=>{window.copied=''});
    await click('.annotation-pin');
    phase='move';
    await click('.annotation-card .note-commands button:nth-child(2)');
    await at('.place-note select').selectOption('s1');
    assert.deepEqual(await ink('lilac'),multi);
    await at('.place-note select').selectOption('s9');
    await p.keyboard.press('Tab');
    assert.ok(await at('.confirm-place').evaluate(e=>e===document.activeElement));
    await p.keyboard.press('Enter');
    await at('.annotation-pin[data-at=s9]').waitFor();
    assert.equal((await ink('lilac')).length,1);
    await p.setViewportSize({width:width>700?570:1024,height:726});await ready();
    await click('.annotation-pin[data-at=s9]');
    assert.ok(await at('.annotation-card').isVisible());
    await click('.annotation-card .ink-options .text-button');
    assert.deepEqual(await ink('lilac'),[]);
    await at('.annotation-pin[data-at=s9]').waitFor();
    await p.setViewportSize({width,height});
    phase='remove highlight keeps a note without intercepting clicks';
    await hit('s9');
    assert.ok(await at('.annotation-card').isHidden());
    assert.equal(await at('.s.picked').getAttribute('data-sid'),'s9');
    phase='same phrase twice';
    await selection('s9',86,'s9',91);
    await at('#page').evaluate(e=>e.scrollBy(0,8));await ready();
    assert.ok(await at('#selection-actions').isVisible());
    for(let i=0;i<3;i++)await p.keyboard.press('Tab');
    await p.keyboard.press('a');
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.ink),'sky');
    await p.keyboard.press('Enter');await ready();
    const phrase=await ink('sky');assert.deepEqual(phrase,['group']);
    const pos=await p.evaluate(()=>[...CSS.highlights.get('ink-sky')][0].startOffset);
    assert.equal(pos,86);await p.reload();await ready();assert.deepEqual(await ink('sky'),phrase);
    await click('#notes');await click('.ink-quote');
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('excerpt')][0].startOffset),86);
    assert.equal(await at('#paper').getAttribute('data-quote-ink'),'sky');
    if(width<761)await click('#back-to-place');
    await click('.place-action');await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(()=>document.activeElement.closest('#notebook')!==null),true);
    await click('.place-action');await click('#sentence-s7');
    await p.getByLabel('Note text').fill('A second pinned note');await click('.book-save');
    assert.equal(await p.locator('.note-row').count(),3);
    await click('[aria-label="Close notes"]');
    await at('.annotation-pin[data-at=s7]').waitFor();
    phase='move to a phrase and keep an unrelated highlight separate';
    await click('.annotation-pin[data-at=s7]');
    await click('.annotation-card .note-commands button:nth-child(2)');
    if(width<761)assert.ok((await at('#page').boundingBox()).height>height*.60);
    await selection('s6',0,'s6',11);
    assert.equal(await at('#note-selection').innerText(),'Move');
    await click('#note-selection');
    await at('.annotation-pin[data-at=s6]').waitFor();
    await click('.annotation-pin[data-at=s6]');
    await click('.annotation-card .note-commands button:nth-child(2)');
    await selection('s12',46,'s13',13);
    await click('#selection-actions [data-ink=gold]');
    assert.ok(await at('.place-note').isHidden());
    await hit('s7');
    assert.ok(await at('.annotation-pin[data-at=s6]').isVisible());
    phase='leaving move mode';
    await click('.annotation-pin[data-at=s6]');
    await click('.annotation-card .note-commands button:nth-child(2)');
    if(width<761){
      await selection('s6',0,'s6',11);await p.keyboard.press('Escape');
      assert.ok(await at('#selection-actions').isHidden());
    }
    await click('#notes');
    assert.ok(await at('.place-note').isHidden());
    const note=p.locator('.note-row').filter({hasText:'A second pinned note'});
    await note.getByRole('button',{name:'Delete',exact:true}).click();
    await note.getByRole('button',{name:'Delete note',exact:true}).click();
    await click('[aria-label="Close notes"]');await hit('s7');
    assert.equal(await p.locator('.annotation-pin[data-at=s7],.annotation-pin[data-at=s6]').count(),0);
    phase='compare a highlighted phrase';
    await click('#sentence-s11');await click('#sentence-s12 .ordinal');await click('.point-kicker .ask-summary');
    await click('.focus-line .quiet-action[aria-pressed]');await hit('s9','sky');
    assert.ok(await at('.annotation-card').isHidden());
    assert.equal(await at('.pair-compared').getAttribute('data-sid'),'s9');
    phase='preserve the second occurrence through Ask, draft recovery and notes';
    await p.keyboard.press('Escape');
    await selection('s9',86,'s9',91);await click('#ask-selection');
    await at('[name=question]').fill('Which group?');
    await click('.compose .send');
    await p.waitForFunction(()=>window.copied?.includes('INPUT'));
    assert.ok(!await p.evaluate(()=>window.copied.includes('pin:plain:')));
    await p.reload();await click('.resume-reply');
    const reply={answer:'Two groups, $\\Delta=11$, ~20%, $15 to $60, --model. $$\\Delta=11$$',
      links:[{sid:'s9',quote:'group',relation:'states',why:'The description names both groups ($n=2$).'}]};
    await at('.handoff textarea').fill(JSON.stringify(reply));
    await click('.handoff .send');
    assert.equal(await p.locator('.exchange .answer math').count(),2);
    assert.match(await at('.exchange .answer').innerText(),/~20%, \$15 to \$60, --model/);
    assert.equal(await p.locator('.exchange .link-why math').count(),1);
    await click('.save-turn');
    assert.equal(await p.getByLabel('Note text').inputValue(),reply.answer);
    await click('.book-save');
    const saved=p.locator('.note-row').filter({hasText:'Which group?'});
    assert.equal(await saved.locator('.note-text math').count(),2);
    await saved.locator('.note-excerpt').click();
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('excerpt')][0].startOffset),86);
    phase='a long highlight keeps its tools close and its full text in Notes';
    await p.goto('about:blank');await p.goto(report+'#paragraph/p1/s1');await ready();
    await selection('s1',0,'s12',25);
    assert.ok(await at('#ask-selection').isHidden());
    await click('#selection-actions [data-ink=sage]');await click('.annotation-pin[data-at=s1]');
    const menu=at('.annotation-card');
    assert.equal(await menu.locator('.ask-passage').textContent(),'Ask about first sentence');
    assert.ok(await menu.evaluate(c=>c.scrollHeight<=c.clientHeight+1),'Tools hidden below a long quote');
    const original=await menu.locator('.ink-quote').textContent();
    assert.ok(original.length>600);await shot('long-highlight');
    await menu.getByText('Read full highlight',{exact:true}).click();
    assert.equal(await at('.note-row[aria-current=true] .ink-quote').textContent(),original);
    assert.deepEqual(await text(),initial);assert.deepEqual(errors,[]);
    console.log(width+'x'+height+' multiple sentences, recolor, note placement, reflow and reload passed');
  }catch(e){
    await shot('failure');throw Error(phase+' '+width+': '+errors.join(', ')+'\n'+e.stack);
  }finally{await p.close()}
}
(async()=>{
  const b=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  try{for(const size of [[1280,800],[390,844],[320,568]])await trial(b,...size)}
  finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
