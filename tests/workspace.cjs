/** Reader workspace checks with public data and an in-memory clipboard. */
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');
const reports=process.argv[2]||path.resolve(__dirname,'../examples');
const url=id=>pathToFileURL(path.resolve(reports,id,'report.html')).href;
const apple=process.env.ENGINE==='webkit';
const sizes=[[1440,900],[1024,720],[820,640],[760,575],[390,844],[320,568],[390,440]];
const sizesToRun=process.env.COMPACT?[sizes[0],sizes[5]]:sizes;
const reply=require('../examples/demo/reply.json');

async function check(browser,width,height){
  const small=width<=760;
  const ctx=await browser.newContext({viewport:{width,height},isMobile:small,hasTouch:small,reducedMotion:'reduce'});
  const errors=[];
  await ctx.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
    value:{writeText:async text=>{window.copied=text}}}));
  const p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4800);
  const at=s=>p.locator(s).first(),click=s=>small?at(s).tap():at(s).click();
  const heightOf=s=>at(s).evaluate(v=>v.clientHeight),top=()=>at('#page').evaluate(v=>v.scrollTop);
  const active=s=>at(s).evaluate(v=>v===document.activeElement);
  const fit=s=>at(s).evaluate(v=>{
    const b=v.getBoundingClientRect();
    return b.width>0&&b.height>0&&b.left>=0&&b.top>=0&&b.bottom<=innerHeight+1&&b.right<=innerWidth+1&&
           v.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  });
  const question=at('[name=question]'),handle=at('.ask-resize'),paste=at('.handoff textarea');
  let step='opening';
  try{
    await p.goto(url('moca4d'));
    await p.evaluate(()=>document.fonts.ready);
    await click('[name=question]');
    assert.equal(await top(),0,'An empty question should not jump to a claim');
    assert.ok(await fit('.ask-resize'));
    assert.equal(await at('#gutter').isVisible(),!small);
    await question.press('Escape');
    assert.equal(await top(),0);
    assert.ok(await active('#discuss'));
    await handle.evaluate(v=>{if(v.offsetHeight)throw Error('Hidden divider occupies space')});
    await p.keyboard.press('a');assert.ok(await active('[name=question]'));
    step='resize';
    const h=()=>at('#discussion').evaluate(v=>v.offsetHeight);
    const first=await h();
    await handle.press('ArrowUp');
    assert.ok(await h()>first);await handle.press('End');
    assert.ok(await heightOf('#page')>=77);
    assert.equal(await top(),0);
    await handle.press('Home');assert.equal(await h(),Number(await handle.getAttribute('aria-valuemin')));
    await click('.ask-resize');await click('.size-tools .larger');
    const chosen=await h();assert.ok(chosen>=first);
    await click('.chat-expand');await click('.chat-expand');assert.equal(await h(),chosen);
    const b=await handle.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x,y-21,{steps:4});await p.mouse.up();
    const changed=await h();assert.equal(changed,chosen+21);
    await p.reload();await click('[name=question]');
    assert.equal(await h(),changed);
    await click('.ask-resize');await click('.size-tools button:nth-child(2)');
    assert.equal(await h(),first);
    await question.fill('A longer draft to stress the bottom of the viewport. '.repeat(22));
    assert.ok(await fit('.compose .send'));assert.ok(await heightOf('#page')>=77);
    step='a multiline draft, composition and a small dock';
    const bilingual='논문에서 framewise box lifting은\n어떤 좌표계를 쓰나요?\nWhy do static and moving\nobjects differ?';
    await question.fill(bilingual);
    for(const isComposing of [true,false])for(const key of ['Enter','Escape']){
      await question.dispatchEvent('keydown',{key,keyCode:229,isComposing});
    }
    assert.equal(await question.inputValue(),bilingual);
    assert.ok(await at('.handoff').isHidden());assert.ok(await at('.draft-source').isVisible());
    assert.ok(await at('.starter').isHidden());assert.ok(!await p.evaluate(()=>window.copied));
    await handle.press('Home');const preferred=await h();
    await click('.focus-line .quiet-action[aria-pressed]');
    assert.ok(await fit('.compare-picker'));assert.ok(await heightOf('.chat-log')>=85);
    await click('.focus-line .quiet-action[aria-pressed]');assert.equal(await h(),preferred);
    await click('.context-toggle');assert.ok(await heightOf('.chat-log')>=85);
    await click('.context-toggle');assert.equal(await h(),preferred);
    await question.press('Escape');

    step='pair and restore';
    await p.goto(url('demo')+'#paragraph/p5/s12');
    await click('.point-kicker .ask-summary');
    assert.ok(await at('.switch-draft').isHidden(),'A draft stays with its paper');
    await click('.focus-line .quiet-action[aria-pressed]');
    assert.ok(await active('.compare-picker'));
    await at('.compare-picker').selectOption('s6');
    assert.equal(await at('.pair-compared').getAttribute('data-sid'),'s6');
    assert.equal(await at('.focus-line .context-label').innerText(),'¶5/2 + ¶3/1');
    assert.match(await at('.focus-line .context-label').getAttribute('aria-description'),/Paragraph 5, sentence 2.*Paragraph 3, sentence 1/);
    assert.ok(await at('.focus-line .context-label').evaluate(v=>v.scrollWidth<=v.clientWidth));
    assert.ok(await heightOf('#page')>=77);
    const long='Does self-selection matter? '+('Could the groups differ before practice? '.repeat(17));
    await question.fill(long);
    await click('.compose .send');
    const payload=await p.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n').at(-1)));
    assert.equal(payload.question,long.trim());
    assert.ok(payload.reviewer.checks.length>0);
    assert.ok(await active('.handoff textarea'));
    assert.ok(await fit('.handoff .send'));assert.ok(await at('.handoff .send').evaluate(v=>parseFloat(getComputedStyle(v).fontSize)>=12));
    await paste.fill(JSON.stringify(reply));
    await paste.press('Escape');
    assert.ok(await fit('.resume-reply'));
    await p.reload();await click('.resume-reply');
    assert.equal(await paste.inputValue(),JSON.stringify(reply));
    await click('.pending-prompt [aria-expanded=false]');
    await click('.pending-prompt .text-button');
    await at('.pending-prompt [aria-expanded=false]').waitFor();
    assert.ok(await active('.handoff textarea'));assert.ok(await fit('.handoff textarea'));
    assert.equal(await paste.inputValue(),JSON.stringify(reply));
    await click('.handoff .send');
    await at('.exchange').waitFor();assert.ok(await heightOf('.chat-log')>=96);
    step='read the answer to a long question';
    assert.ok(await at('.exchange .answer').evaluate(v=>{
      const a=v.getBoundingClientRect(),b=v.closest('.chat-log').getBoundingClientRect();
      return a.top>=b.top-1&&Math.min(b.bottom,a.bottom)-a.top>=Math.min(46,a.height);
    }),'Reply should open at its first lines');
    await click('.open-codex');
    assert.ok(await fit('.transfer-actions>:first-child'),'Transfer action out of view');
    assert.ok((await at('.transfer-preview textarea').inputValue()).includes(long.trim()));
    await click('#dismiss');
    step='show and hide the supporting passages';
    assert.equal(await at('.show-quotes').getAttribute('aria-expanded'),'false');
    assert.equal(await at('.citation-text').isVisible(),false);
    const placeBefore=await top(),compactHeight=await h();
    await click('.show-quotes');
    if(width===1440)assert.ok(await h()>compactHeight);
    assert.equal(await top(),placeBefore);
    assert.ok(await at('.citation-text').isVisible()&&await at('.link-why').isVisible());
    assert.ok(await at('.source-prev').isDisabled());
    await click('.source-next');
    await p.waitForFunction(()=>document.querySelector('.source-count').textContent==='2 / 3');
    await at('.answer-link[data-source=s6]').press('ArrowRight');
    assert.ok(await active('.answer-link[data-source=s13]'));
    assert.ok(await at('.source-next').isDisabled());
    await click('.source-prev');await click('.answer-link[data-source=s6]');
    assert.ok(await at('#sentence-s6').evaluate(n=>n.classList.contains('spotlight')));
    assert.equal(await at('.answer-link[data-source=s6]').getAttribute('aria-pressed'),'true');
    assert.equal(await at('.source-meaning strong').innerText(),'AI interpretation');
    await click('.source-next');
    assert.equal(await at('.s.spotlight').getAttribute('data-sid'),'s13');
    await click('.source-prev');
    assert.equal(await at('.s.spotlight').getAttribute('data-sid'),'s6');
    await click('#back-to-place');
    assert.equal(await at('.answer-link[data-source=s6]').getAttribute('aria-pressed'),'false');
    await click('.show-quotes');
    assert.equal(await top(),placeBefore);assert.equal(await h(),compactHeight);
    if(width===1440){
      step='move, dock and resize the same conversation without losing the draft';
      const mini=at('#discussion.mini-ask'),box=await mini.boundingBox();
      assert.equal(box.x+box.width,1424);assert.equal(box.y+box.height,884);
      assert.ok(box.x>=(await at('#page').boundingBox()).width);
      const draft='두 집단의 사전 지식은 같은가요?';
      await question.fill(draft);
      await handle.press('ArrowLeft');assert.equal((await mini.boundingBox()).x,16);
      await handle.press('ArrowRight');
      const name=await at('.mini-name').boundingBox();
      await p.mouse.move(name.x+8,name.y+6);await p.mouse.down();
      await p.mouse.move(name.x-95,name.y-27,{steps:4});await p.mouse.up();
      assert.equal((await mini.boundingBox()).x,box.x-103);
      await at('.mini-name').dblclick();assert.equal((await mini.boundingBox()).x,box.x);
      await click('.ask-place');assert.ok(await mini.isHidden());
      assert.equal(await question.inputValue(),draft);
      await click('.ask-place');assert.ok(await mini.isVisible());
      await p.setViewportSize({width:776,height:630});
      await at('.ask-place').waitFor({state:'hidden'});assert.ok(await mini.isHidden());
      await p.setViewportSize({width,height});await mini.waitFor();
      assert.equal(await question.inputValue(),draft);assert.equal(await at('.exchange .answer').innerText(),reply.answer);
      await question.fill('');
    }
    step='keep a visible source when expanding a reply';
    await click('.focus-line .context-label');
    await handle.press('End');
    await p.waitForFunction(()=>{
      const target=document.querySelector('.s.spotlight'),frame=document.querySelector('#page').getBoundingClientRect();
      if(!target)return false;
      return Array.from(target.getClientRects()).some(x=>x.top>=frame.top&&x.bottom<=frame.bottom);
    });
    await click('.ask-resize');await click('.size-tools button:nth-child(2)');
    await click('#back-to-place');
    await question.fill('follow-up');
    await click('.focus-line [aria-label="New chat"]');
    await click('.chat-status button');
    assert.equal(await question.inputValue(),'follow-up');

    step='jump to evidence and return';
    const was=await top();
    await click('.answer-link[data-source=s6]');
    assert.ok(await fit('#back-to-place'));await click('#back-to-place');
    assert.equal(await top(),was);assert.equal(await question.inputValue(),'follow-up');
    await click('.save-turn');await at('.book-editor').waitFor();
    assert.ok(await fit('.book-save'));
    assert.ok(await heightOf('.book-page')>=140);
    assert.ok(await at('.book-editor textarea').evaluate(v=>{
      const a=v.getBoundingClientRect(),b=v.parentElement.getBoundingClientRect();
      return Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>70;
    }));
    await click('.book-save');await click('.note-compare .notebook-source');
    assert.equal(await at('.s.spotlight').getAttribute('data-sid'),'s6');
    await click('#back-to-place');assert.ok(await at('.note-text').isVisible());
    await click('[aria-label="Close notes"]');
    if(small)await click('[name=question]');
    assert.equal(await question.inputValue(),'follow-up');
    if(width===1440){
      step='keep the notebook editor focused when panes stack';
      await click('.dock-note');
      const draft=at('.book-editor textarea');
      await draft.fill('추가 메모');await p.setViewportSize({width:720,height:1024});
      await at('.book-editor textarea:focus').waitFor();
      assert.ok(await fit('.book-save'));assert.equal(await draft.inputValue(),'추가 메모');
      await p.setViewportSize({width,height});await click('.book-save');
      await click('[aria-label="Close notes"]');await click('#discuss');
      assert.equal(await question.inputValue(),'follow-up');
    }
    assert.deepEqual(errors,[]);
    assert.equal(ctx.pages().length,1);
    console.log(width+'x'+height+' resize, drafts, evidence and notes passed');
  }catch(e){
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'failure-'+width+'x'+height+'.png')});
    throw Error(width+'x'+height+' '+step+' '+errors.join(', ')+'\n'+e.stack);
  }finally{await ctx.close()}
}

async function shortScreen(browser){
  const p=await browser.newPage({offline:true,reducedMotion:'reduce'}),errors=[];
  const at=s=>p.locator(s).first(),click=s=>at(s).click();
  const rect=s=>at(s).evaluate(n=>{
    let {top,bottom}=n.getBoundingClientRect();
    for(let a=n.parentElement;a;a=a.parentElement)if(getComputedStyle(a).overflowY!=='visible'){
      const r=a.getBoundingClientRect();
      top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);
    }
    return Math.max(0,Math.min(bottom,innerHeight)-Math.max(top,0));
  });
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4400);
  try{
    for(const [width,height] of [[320,256],[740,330],[640,400],[1024,320]]){
      await p.setViewportSize({width,height});
      await p.goto('about:blank');await p.goto(url('moca4d')+'?library=1#claim/effect/adding-object-motion');
      await at('.proof-step[aria-pressed=true]').waitFor();await p.evaluate(()=>document.fonts.ready);
      const landscape=width>=600;
      await p.waitForSelector('#gutter[aria-orientation='+(landscape?'vertical':'horizontal')+']');
      assert.ok(await rect('#analysis')>=(landscape?150:78),'Evidence hidden at '+width);
      assert.ok(await rect('#page')>=79,'Source hidden at '+width);
      if(width>600&&width<=760){
        const size=await at('#page').boundingBox();
        await at('#gutter').press('ArrowRight');
        assert.ok((await at('#page').boundingBox()).width>size.width);
        await at('#gutter').dblclick();
      }
      const chosen=await at('#paper .s.picked').getAttribute('data-sid');
      await click('#wide');await click('#read-current');
      await at('.paragraph-hub').waitFor();
      assert.equal(await at('#paper .s.picked').getAttribute('data-sid'),chosen);
      await at('#page').waitFor();await click('#wide');await click('#read-current');await at('#page').waitFor();
      await click('#back');await at('.guide-top .jump').waitFor();
      await click('#wide');await click('.guide-top .jump');await at('#page').waitFor();
      assert.ok(await rect('#paper .s.picked')>12,'View in text did not reveal the claim');
      await p.goto('about:blank');await p.goto(url('moca4d')+'?library=1#precise');
      await at('.trace-root').waitFor();
      assert.equal(await at('#wide').getAttribute('aria-pressed'),String(width<=760));
      assert.ok(await rect('.trace-pane')>=100,'Trace covered at '+width);
      await click('.graph-toggle');await at('.net-node').waitFor();
      assert.ok(await rect('.network-viewport')>=75,'Branches covered at '+width);
      await click('.net-fit');await at('.net-nav').waitFor();
      assert.ok(await rect('.network-viewport')>=75,'All nodes covered at '+width);
      if(width>760)continue;
      await click('#wide');await at('#page').waitFor();
      const a=at('#gallery'),b=at('.dock-open');
      if(await a.isVisible()&&await b.isVisible()){
        const x=await a.boundingBox(),y=await b.boundingBox();
        assert.ok(x.y+x.height<=y.y||x.x+x.width<=y.x||y.x+y.width<=x.x,'Figures overlap Ask');
      }
      await click('.browse-map');await at('.atlas-search input').focus();
      assert.ok(await at('.atlas-search input').evaluate(n=>{
        const b=n.getBoundingClientRect();return document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===n;
      }),'Browse hides its search field');
      await click('.graph-toggle');
      const split=at('#gutter');
      for(let i=0;i<11;i++)await split.press('ArrowDown');
      assert.equal(await split.getAttribute('aria-valuenow'),'65');
      await at('.net-root .net-node').focus();
      assert.ok(await rect('.net-root .net-node')>=24,'Keyboard cannot reach a node after resizing');
    }
    assert.deepEqual(errors,[]);
    console.log('Short screens, split preference and keyboard access passed.');
  }finally{await p.close()}
}

(async()=>{
  const b=apple?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  try{
    await shortScreen(b);
    if(!process.env.SHORT_ONLY)for(const size of sizesToRun)await check(b,...size);
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
