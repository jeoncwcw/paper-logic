/** Offline MoCA4D reader. Table S3 appears first at S39 and again at S43. */
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');
const report=pathToFileURL(process.argv[2]||path.resolve(__dirname,'../examples/moca4d/report.html')).href;
const engine=process.env.ENGINE||'chrome';

async function trial(browser,width,height){
  const touch=width<760,errors=[];
  const page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,
    reducedMotion:'reduce',offline:true,serviceWorkers:'block'});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,r=>{errors.push('Unexpected request');return r.abort()});
  const at=s=>page.locator(s),dialog=at('#drawer'),paper=at('#page');
  const button=name=>dialog.getByRole('button',{name,exact:true});
  const click=item=>touch?item.tap():item.click();
  const citation=at('#sentence-s43').getByRole('button',{name:/Table S3/});
  const ready=()=>page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  const shot=async name=>{
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,`exhibit-${engine}-${width}x${height}-${name}.png`)});
  };
  // Auto-scrolling before a click can hide an image or action obscured by the sticky footer.
  const unobscured=async item=>assert.ok(await item.evaluate(e=>{
    const r=e.getBoundingClientRect();
    return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&[r.top+2,r.bottom-2].every(y=>
      e.contains(document.elementFromPoint(r.x+r.width/2,y)));
  }),item+' is clipped or covered');
  async function readAt(sid){
    await click(button('Read in context'));
    assert.equal(await at('.s.picked').getAttribute('data-sid'),sid);
  }
  let phase='reading position';
  try{
    await page.goto(report+'#paragraph/p14/s44');await ready();
    const top=await paper.evaluate(e=>{e.scrollBy(0,430);return e.scrollTop});
    await page.reload();await ready();
    assert.ok(Math.abs(await paper.evaluate(e=>e.scrollTop)-top)<=1,'Reload jumped back to the selected sentence');

    phase='ask from a later citation';
    await click(citation);await click(button('Ask about Table S3'));
    await at('#sentence-s43.spotlight').waitFor();
    const question=page.getByLabel('Question',{exact:true}),draft='Which rows are about moving objects?';
    await question.fill(draft);await question.press('Escape');
    await click(citation);await click(button('Add note'));
    const note='Check the moving-object split.';
    await page.getByLabel('Note text').fill(note);
    await click(page.getByRole('button',{name:'Save note',exact:true}));await at('.note-row').waitFor();

    phase='restore the note and its original citation';
    await page.reload();await ready();
    const row=at('.note-row').filter({hasText:note});
    await click(row.locator('.notebook-source').filter({hasText:/Table S3/}));
    await dialog.getByRole('heading',{name:/Table S3/}).waitFor();
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.ok(await row.isVisible());
    await click(row.locator('.note-excerpt'));await readAt('s43');
    await click(await question.isVisible()?question:at('#discuss'));assert.equal(await question.inputValue(),draft);
    await click(at('.focus-line .context-label'));
    await dialog.getByRole('heading',{name:/Table S3/}).waitFor();
    await readAt('s43');

    phase='long caption and zoom';
    await page.goto(report+'#figure/2');
    const image=at('#snapshot img');
    await image.evaluate(img=>img.decode());await ready();
    await at('.fig-description').waitFor();await unobscured(image);await unobscured(button('Add note'));await shot('caption');
    await click(button('Actual size'));await unobscured(button('Read in context'));
    await click(button('Fit to window'));await unobscured(image);await unobscured(button('Ask about Figure 2'));

    phase='browse neighboring tables and return';
    await page.goto(report+'#table/s3');
    await click(button('Read data'));await ready();
    assert.equal(await dialog.getByRole('columnheader').count(),4);
    assert.equal(await dialog.getByRole('rowheader').count(),8);
    assert.equal(await dialog.getByRole('cell',{name:'365.33 → 298.62'}).count(),1);
    await shot('data');
    await click(button('Show image'));await at('#snapshot img').waitFor();
    await page.setViewportSize({width:320,height:256});
    await click(button('Actual size'));await ready();
    await unobscured(at('#snapshot'));
    await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowRight');
    assert.ok(await at('#snapshot').evaluate(n=>n===document.activeElement&&n.scrollTop>0&&n.scrollLeft>0));
    await page.setViewportSize({width,height});await ready();
    await readAt('s39');
    await click(citation);
    if(touch)await click(button('Next exhibit'));else await page.keyboard.press('ArrowRight');
    await dialog.getByRole('heading',{name:/Table S4/}).waitFor();
    await click(button('Previous exhibit'));await readAt('s43');

    phase='Review and annotate the stationary counterexample';
    for(const viaTab of [false,true]){
      await page.goto(report+'#paragraph/p14/s44');await ready();
      await click(at('#sentence-s46 .ordinal'));assert.equal(await at('.s.picked').getAttribute('data-sid'),'s46');
      await click(at('#review'));
      const related=at('.related-toggle').first();
      if(await related.getAttribute('aria-expanded')!=='true')await click(related);
      const choice=at('.review-source[data-review-sid=s46]').first();
      assert.match(await choice.locator('.review-cue').textContent(),/stationary|static/i);
      await click(choice);await at('#sentence-s46.spotlight').waitFor();
      if(viaTab){await click(at('#notes'));await click(at('.add-note'))}
      else await click(at('.review-actions').getByRole('button',{name:'Add note'}).first());
      assert.match(await at('.book-anchor').innerText(),/¶14, sentence 4/);
      assert.match(await at('.book-editor .note-excerpt').innerText(),/On static pairs/);
      assert.match(await at('.book-editor .note-context').innerText(),/Paper Logic \/ Revision/);
      await page.getByLabel('Note text').fill('Limit in paragraph fourteen');
      await click(at('.book-save'));
      const saved=at('.note-row').filter({hasText:'Limit in paragraph fourteen'}).first();
      await click(saved.locator('.note-excerpt'));
      await at('#sentence-s46.spotlight').waitFor();
      await page.reload();await ready();
      const reviewButton=saved.getByRole('button',{name:'View review'});
      if(viaTab)await reviewButton.press('Enter');else await click(reviewButton);
      await at('#sentence-s46.spotlight').waitFor();
      assert.match(page.url(),/#review\/issue:scope\/s46$/);
      await at('.review-title[aria-expanded=true]:focus').waitFor();
      assert.equal(await at('.review-related .review-source').first().getAttribute('data-review-sid'),'s46');
      await click(at('#review-scope'));
      assert.match(page.url(),/#review\/scope:motion3d\/s46$/);
      await at('.review-source[data-review-sid=s46][aria-pressed=true]').waitFor();
      await at('.review-source[data-review-sid=s44]').waitFor();
      await at('.review-body .panel-actions').getByRole('button',{name:/Table S3\b/}).first().waitFor();
      await click(at('#review-issues'));
      const rounding=at('.review-item').filter({hasText:'Check the last decimal'});
      await click(rounding.locator('.review-title'));await at('#sentence-s7.spotlight').waitFor();
      const how=rounding.locator('.table-comparisons button').filter({hasText:'ADT'});
      await how.scrollIntoViewIfNeeded();await ready();await shot('rounding');
      assert.equal(await rounding.locator('.table-comparisons button').count(),2);
      await click(how);await ready();
      assert.deepEqual(await at('.compared .metric-value').allTextContents(),['1.640','1.004']);
      await click(at('#dismiss'));await ready();
      await click(at('#review-checks'));
      await at('#sentence-s7.spotlight').waitFor();
      assert.match(page.url(),/#review\/check:\d+\/s7$/);
      assert.equal(await at('.review-unmatched').count(),0);
      await at('.review-body:not([hidden]) .table-comparisons').waitFor();
      await click(at('#review-issues'));
      assert.equal(await rounding.locator('.review-title').getAttribute('aria-expanded'),'true');
      await at('#sentence-s7.spotlight').waitFor();
    }
    phase='retain math in the saved quote';
    await page.goto('about:blank');await page.goto(report+'#paragraph/p5/s22');await ready();
    const s=at('#sentence-s22');
    await s.evaluate(row=>row.scrollIntoView({block:'center'}));await ready();
    const source=await s.evaluate(row=>{
      const nodes=Array.from(row.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE);
      const first=nodes.find(n=>n.data.includes('RGB')),last=nodes.find(n=>n.data.includes('associated'));
      const r=new Range();r.setStart(first,first.data.indexOf('RGB'));r.setEnd(last,last.data.indexOf('associated')+10);
      getSelection().removeAllRanges();getSelection().addRange(r);
      return row.querySelector('annotation').textContent;
    });
    await click(at('#selection-actions [data-ink=gold]'));await ready();
    await page.reload();await ready();
    await click(at('.annotation-pin[data-at=s22]'));
    assert.equal(await at('.annotation-card .ink-quote annotation').textContent(),source);
    await click(at('.annotation-card').getByRole('button',{name:/^(Show in Notes|Read full highlight)$/}));
    assert.equal(await at('.note-row .ink-quote annotation').textContent(),source);
    await click(at('.note-row .ink-quote'));
    assert.equal(await page.evaluate(()=>CSS.highlights.get('excerpt')?.size),1);

    phase='display equation alone and inside a quotation';
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
      value:{writeText:async text=>{window.copied=text}}}));
    await page.goto('about:blank');await page.goto(report+'#paragraph/p7/s26');await ready();
    if(touch){
      await page.setViewportSize({width:320,height:568});await ready();
      const wide=at('#para-p8 .display-math .math');
      if(await wide.evaluate(e=>e.scrollWidth>e.clientWidth+1)){
        assert.equal(await wide.getAttribute('tabindex'),'0');
        await wide.focus();await page.keyboard.press('ArrowRight');
        assert.ok(await wide.evaluate(e=>e.scrollLeft>0));
        await page.keyboard.press('ArrowLeft');assert.equal(await wide.evaluate(e=>e.scrollLeft),0);
      }
      await page.setViewportSize({width,height});await ready();
    }
    const eq=at('#para-p7 .display-math .math'),tex=await eq.locator('annotation').textContent();
    const selectDisplay=async cross=>{
      await eq.evaluate(e=>e.scrollIntoView({block:'center'}));await ready();
      await eq.evaluate((e,cross)=>{
        const first=id=>Array.from(document.getElementById('sentence-'+id).childNodes).find(n=>n.nodeType===3);
        const range=new Range();
        if(cross){range.setStart(first('s26'),0);range.setEnd(first('s27'),17)}
        else range.selectNodeContents(e);
        getSelection().removeAllRanges();getSelection().addRange(range);
      },cross);
      await at('#selection-actions').waitFor();
    };
    const count=color=>page.evaluate(key=>CSS.highlights.get(key)?.size,color);
    await selectDisplay(false);
    assert.ok(await at('#selection-actions').evaluate(n=>n.getBoundingClientRect().right<=innerWidth));
    await click(at('#tex-selection'));
    assert.equal(await page.evaluate(()=>window.copied),'\\['+tex+'\\]');
    await selectDisplay(false);await click(at('#selection-actions [data-ink=sage]'));
    await selectDisplay(true);await click(at('#selection-actions [data-ink=lilac]'));
    await page.reload();await ready();
    assert.equal(await count('ink-sage'),1);assert.equal(await count('ink-lilac'),3);
    await shot('equation');
    await click(at('#notes'));
    const quote=color=>at('.note-row.'+color+' .ink-quote');
    for(const color of ['sage','lilac'])assert.equal(await quote(color).locator('annotation').textContent(),tex);
    await click(quote('sage'));assert.equal(await count('excerpt'),1);
    assert.ok(await eq.evaluate(e=>e.contains([...CSS.highlights.get('excerpt')][0].commonAncestorContainer)));

    phase='reopen an older quotation that skipped the intervening equation';
    await page.evaluate(tex=>{
      const key=Object.keys(localStorage).find(k=>k.endsWith(':notebook')),book=JSON.parse(localStorage[key]);
      const mark=book.items.find(x=>x.target.startsWith('mark:lilac:'));
      mark.text=mark.text.replace(' \\['+tex+'\\] ',' ');
      localStorage[key]=JSON.stringify(book);
    },tex);
    await page.goto('about:blank');await page.goto(report+'#paragraph/p7/s26');await ready();
    assert.equal(await count('ink-lilac'),2);
    await selectDisplay(true);await click(at('#selection-actions [data-ink=sky]'));await ready();
    assert.equal(await count('ink-lilac'),2);assert.equal(await count('ink-sky'),3);
    phase='copy a question with the equation in TeX';
    await selectDisplay(true);await click(at('#ask-selection'));
    assert.equal(await dialog.locator('blockquote').innerText(),draft);
    await unobscured(button('Keep original'));await unobscured(button('Use new passage'));await shot('switch-source');
    await click(button('Use new passage'));assert.equal(await question.inputValue(),draft);
    await question.fill('How does the transform follow?');await click(at('.compose .send'));
    await page.waitForFunction(()=>window.copied?.includes('INPUT'));
    const input=await page.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n')[1]));
    assert.equal(input.target.primary,'s26');assert.equal(input.target.through,'s27');
    assert.equal(input.target.compare,undefined);
    assert.ok(input.reader_excerpt.includes(' \\['+tex+'\\] Define the shared'));
    const unfinished='Partial reply about the transform';
    await page.getByLabel('Paste reply',{exact:true}).fill(unfinished);
    phase='reload a reviewed source and retain the strength of its evidence';
    await page.goto('about:blank');await page.goto(report+'#paragraph/p14/s44');await ready();
    await click(at('#review'));await at('#review-checks').press('Enter');
    await at('#review-checks:focus').waitFor();
    const claim=at('.review-item').filter({hasText:'ranks first on MOVi-F'});
    await click(claim.locator('.review-title'));await click(claim.locator('.related-toggle'));
    await click(claim.locator('[data-review-sid=s41]'));
    await click(claim.getByRole('button',{name:'Mark reviewed',exact:true}));
    await click(at('#author [aria-label="Copy notes"]'));
    await page.waitForFunction(()=>window.copied?.includes('## Evidence'));
    const copy=await page.evaluate(()=>window.copied);
    assert.match(copy,/- \[x\] Unverified \/ The dynamic branch ranks first on MOVi-F/);
    assert.match(copy,/check mark records/);
    await page.reload();await ready();
    await claim.locator('[data-review-sid=s41][aria-pressed=true]').waitFor();
    await at('#sentence-s41.spotlight').waitFor();
    assert.equal(await claim.locator('.review-actions [aria-pressed]').getAttribute('aria-pressed'),'true');
    await click(at('#review'));await at('#sentence-s44.picked').waitFor();
    phase='return to the driving claim after checking its arithmetic';
    await page.goto(report+'#paragraph/p1/s7/gain');await ready();
    await click(at('#review'));await at('#sentence-s7.spotlight').waitFor();
    await click(at('#review-checks'));
    const decimals=at('.review-item').filter({hasText:'last decimal'});
    assert.match(await decimals.locator('.check-rating').textContent(),/Unverified/);
    if(await decimals.locator('.review-title').getAttribute('aria-expanded')==='false')
      await click(decimals.locator('.review-title'));
    await click(decimals.locator('.related-toggle'));await click(decimals.locator('[data-review-sid=s54]'));
    await click(decimals.getByRole('button',{name:'Read paragraph'}));
    await at('#sentence-s54.picked').waitFor();
    await click(at('#back'));await ready();
    await at('#sentence-s7.picked').waitFor();
    assert.ok(await at('#sentence-s7').evaluate(s=>{
      const a=s.getBoundingClientRect(),b=document.querySelector('#page').getBoundingClientRect();
      return Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>8;
    }),'Back left the text at the measurement while the map returned to the claim');
    phase='open the final summary step from a link';
    await page.goto(report+'#map/5');await ready();
    const selected=at('.digest-step[aria-expanded=true]');
    assert.ok(await selected.evaluate(b=>{
      const box=b.getBoundingClientRect(),frame=b.closest('#map-guide').getBoundingClientRect();
      return box.top>=frame.top-2&&box.top<frame.bottom-12;
    }),'Selected takeaway is outside the reader');
    phase='reopen a shared evidence link with the same sentence and reasoning';
    if(width!==1024)for(const [id,claim,sid] of [
      ['figure/1','motion3d','s1'],['figure/2','refine','s14'],['table/3','effect','s35'],
      ['table/S3','motion3d','s39'],['table/S4','motion3d','s45'],['table/S6','gain','s48'],['table/S9','effect','s57']
    ]){
      await page.goto(report+'#'+id);await click(button('Trace argument'));
      const href=page.url();
      assert.ok(href.includes('#claim/'+claim+'/'),id+' leads to the wrong claim');
      const proof=at('.proof-step[aria-pressed=true],.point[aria-expanded=true]').first();
      const reading=await proof.count()?await proof.innerText():null;
      assert.equal(await at('.s.picked').getAttribute('data-sid'),sid);
      await page.goto('about:blank');await page.goto(href);await ready();
      assert.equal(await at('.s.picked').getAttribute('data-sid'),sid);
      if(reading)assert.equal(await proof.innerText(),reading);
    }
    phase='compare exact velocity measurements without confusing position error and velocity';
    for(const [route,sid,v,w] of [['claim/gain/about-38','s54','1.640','1.004'],
      ['galaxy/gain/about-38','s52','8.179','5.059'],['galaxy/gain/about-38','s7','1.640','1.004'],
      ['precise/all','s54','1.640','1.004']]){
      await page.goto(report+'#'+route+'/'+sid);await ready();
      const context=route.startsWith('claim')?'.proof-step[aria-pressed=true]':route.startsWith('galaxy')?'.world-foot':null;
      if(context)assert.match(await at(context).innerText(),/Context/);
      const scope=route.startsWith('claim')?context+'~.step-actions':context||'.direct-exhibits';
      await click(at(scope+' button').filter({hasText:'Compare in Table S6'}));await ready();
      const cells=at('.compared .metric-value'),control=at('.value-pair button');
      const chosen=at('.cell-hit button');
      assert.deepEqual(await cells.allTextContents(),[v,w]);
      assert.equal(await chosen.textContent(),w);await unobscured(chosen);
      assert.equal(await control.last().getAttribute('aria-pressed'),'true');
      await click(control.first());await ready();
      assert.equal(await chosen.textContent(),v);await unobscured(chosen);
      assert.match(await chosen.getAttribute('aria-description'),/Kalman.*CME ↓/);
      await click(button('Show image'));await click(button('Read data'));await ready();
      assert.equal(await chosen.textContent(),v);assert.equal(await cells.count(),2);
      await click(control.last());await ready();
      if(sid==='s7')await shot('adt-derivation');
      await readAt(sid==='s7'?'s54':sid);
    }
    phase='selecting a different method clears the earlier result sentence';
    await page.goto(report+'#table/S6');await click(button('Read data'));
    await click(at('#snapshot tbody tr').nth(1).locator('button').first());
    assert.match(await button('Read result').getAttribute('title'),/S55/);
    await click(button('Note on value'));
    const groupMemo='Check which rows share the inputs.';
    await page.getByLabel('Note text').fill(groupMemo);
    await click(page.getByRole('button',{name:'Save note',exact:true}));
    await click(at('.note-row').filter({hasText:groupMemo}).locator('.notebook-source'));
    assert.match(await button('Read result').getAttribute('title'),/S55/);
    await click(button('6.173'));await shot('extra-input');
    assert.equal(await button('Read result').count(),0);
    await readAt('s48');
    phase='return from a claim to the selected rotation interval';
    await page.goto('about:blank');await page.goto(report+(touch?'':'#table/S9'));
    const change='+0.386 [+0.020, +0.746]';
    if(touch){
      await click(at('#lookup'));await page.fill('#inside input','+0.386');
      await click(at('.find-list .choice').filter({hasText:'AV2'}));
    }else{
      await click(button('Read data'));await click(button(change));
    }
    await click(button('Trace argument'));await ready();
    await at('#sentence-s59.picked').waitFor();
    const goBack=at('.proof-step[aria-pressed=true]~.step-actions .exhibit-link').filter({hasText:'+0.386'});
    assert.match(await goBack.getAttribute('aria-label'),/Table S9.*ΔRME \(°\/s\) \+0.386.*AV2/);
    await shot('revisit-claim');await unobscured(goBack);
    assert.match(new URL(page.url()).hash,/\/_value-\d+-data-\d+-\d+$/);
    await page.reload();await ready();await goBack.waitFor();
    await click(goBack);
    await button(change).waitFor();
    assert.equal(await button(change).getAttribute('aria-pressed'),'true');
    assert.equal((await at('.cell-hit button').innerText()).replace(/\s+/g,' '),change);
    await shot('revisit-value');await page.keyboard.press('Escape');
    phase='portable question about an interval and the cited comparison';
    await page.goto('about:blank');await page.goto(report+'#table/S9');
    await click(button('Read data'));
    await click(button('−387.25 [−472.71, −307.03]'));
    await click(button('Ask about value'));
    await shot('hold-draft');
    await click(button('Save and switch'));
    assert.equal(await question.inputValue(),'');
    await question.fill('Which control was used for this difference?');
    await click(at('.compose .send'));
    await page.waitForFunction(()=>window.copied?.includes('\nINPUT\n'));
    const payload=await page.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n').at(-1)));
    assert.equal(payload.target.primary,'s60');
    assert.match(payload.reader_excerpt,/AV2 \/ A only \/ ΔCE \(mm\)\n−387.25 \[−472.71, −307.03\]/);
    assert.equal(payload.target.table.rows.length,8);
    assert.equal(payload.target.table.rows[0][3],'−387.25 [−472.71, −307.03]');
    assert.ok(!('image' in payload.target)&&!JSON.stringify(payload).includes(groupMemo));
    assert.ok(!JSON.stringify(payload).includes(unfinished));
    phase='return to a held reply without overwriting a newer one';
    const pending=page.getByLabel('Paste reply',{exact:true});
    const other='The control is the camera-only variant.';
    await pending.fill(other);
    await page.goto('about:blank');await page.goto(report+'#conversations');
    const before=()=>page.evaluate(()=>Object.entries(localStorage).filter(([k])=>/:(held:|draft:host)/.test(k)).sort());
    const original=await before();
    assert.equal(original.length,2);
    await page.evaluate(()=>{
      const put=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k.endsWith(':draft:host'))throw new DOMException('Storage full','QuotaExceededError');
        return put.call(this,k,v);
      };
    });
    await click(at('.held-draft'));
    await at('#notice').filter({hasText:'Both drafts are still here'}).waitFor();
    assert.deepEqual(await before(),original);
    assert.equal(await question.inputValue(),'Which control was used for this difference?');
    await click(at('.resume-reply:visible, #discuss:visible').first());
    assert.equal(await pending.inputValue(),other);
    await page.goto('about:blank');await page.goto(report+'#conversations');
    await click(at('.held-draft').filter({hasText:'How does the transform follow?'}));
    assert.equal(await pending.inputValue(),unfinished);
    assert.equal(await question.inputValue(),'How does the transform follow?');
    await page.goto('about:blank');await page.goto(report+'#conversations');
    await shot('later');
    await click(at('.held-draft').filter({hasText:'Which control was used'}));
    assert.equal(await pending.inputValue(),other);
    await click(at('.context-label'));
    assert.match(await at('.cell-hit').textContent(),/−387\.25/);
    assert.deepEqual(errors,[]);assert.equal(page.context().pages().length,1);
    console.log(width+'x'+height+' exhibit navigation, notes, Ask and reading position passed');
  }catch(e){
    await shot('failure');throw Error(width+'x'+height+' '+phase+' '+errors.join(', ')+'\n'+e.stack);
  }finally{await page.close()}
}
(async()=>{
  const b=engine==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  try{for(const size of [[1024,565],[1250,710],[390,440]])await trial(b,...size)}
  finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
