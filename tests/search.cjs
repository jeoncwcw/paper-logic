/** Search from reader-facing labels, TeX and rendered math without leaving the local document. */
'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');
const file=pathToFileURL(path.resolve(process.argv[2]||'examples/moca4d/report.html')).href;
async function test(){
  const browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  try{
    const p=await browser.newPage({offline:true,reducedMotion:'reduce'}),errors=[];
    await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
      value:{writeText:async text=>{window.copied=text}}}));
    p.setDefaultTimeout(4600);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,r=>{errors.push('Unexpected connection');return r.abort()});
    const press=k=>p.keyboard.press(k),input=p.locator('#inside input'),choices=p.locator('.find-list .choice');
    const find=async text=>{await input.fill(text);return choices.count()};
    const shot=async label=>{
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'find-'+label+'.png')});
    };
    await p.goto(file);
    // Exercise DOM offsets independently from the public sample and saved notes.
    await p.locator('#sentence-s1').evaluate(s=>s.append(' Cafe\u0301 İstanbul, ﬁeld “객체”'.normalize('NFD')+' İstanbul camera-test 誤差！'));
    await press('/');
    for(const q of ['S44','¶14/2','p14/2','¶14, sentence 2','Paragraph 14, sentence 2 (S44)','0.088°']){
      assert.equal(await find(q),1,q);
      assert.match(await choices.innerText(),/¶14, sentence 2/);
      assert.ok(await choices.locator('math').count()>0);
    }
    for(const q of ['¶14/99','¶900/1','Paragraph 14, sentence 2 (S46)','[)(*','<button>']){
      assert.equal(await find(q),0,q);
      assert.match(await p.innerText('.find-status'),/No matches/);
    }
    await find('Introduction');assert.match(await choices.first().innerText(),/Section/);
    await find('Where predicted object motion');assert.match(await choices.first().innerText(),/Paper Logic main point/);
    assert.ok(await find('\\mathbf')>0);
    assert.ok(await choices.filter({hasText:/Equation/}).count()>0);
    for(const q of ['Eq. 2','(2)','Equation (2)','Eq. (2)']){
      assert.ok(await find(q));
      assert.match(await choices.first().innerText(),/^Equation \(2\)/);
    }
    await find('Eq. (1)');await press('Enter');
    await p.locator('#sentence-s26.picked').waitFor();
    assert.equal(await p.locator('.found-math .eq-number').textContent(),'(1)');
    for(const [term,visible,count=1] of [
      ['Café','Café'],['"객체"','“객체”'],['camera-test','camera-test'],['誤差!','誤差!'],['field‑of‑view','field-of-view'],
      ['14.480°/s','14.480∘/s'],['0.088°','0.088∘'],['camera coordinate frame','camera coordinate frame',2]
    ]){
      await press('/');assert.equal(await find(term),1,term);
      await input.dispatchEvent('keydown',{key:'Enter',keyCode:229});assert.ok(await input.isVisible());
      if(term==='camera-test')assert.equal(await choices.locator('mark').innerText(),term);
      await press('Enter');
      const marks=await p.evaluate(()=>[...CSS.highlights.get('found')].map(r=>{
        const text=r.cloneContents();text.querySelectorAll('annotation').forEach(n=>n.remove());
        return text.textContent.normalize('NFKC');
      }));
      assert.deepEqual(marks,Array(count).fill(visible));
    }
    await press('/');
    assert.equal(await find('[19]'),3);
    for(let i=0;i<4;i++){
      await press('Escape');await input.waitFor({state:'hidden'});
      await press('/');await input.waitFor({state:'visible'});assert.equal(await input.inputValue(),'[19]');
    }
    assert.match(await choices.first().innerText(),/^Cited work \[19\]/);
    assert.equal(await choices.nth(1).locator('mark').innerText(),'[6, 19, 20, 43, 46]');
    await choices.nth(1).click();
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('found')][0].toString()),'[6, 19, 20, 43, 46]');
    await p.click('#sentence-s10 .bibliography-link');
    assert.equal(await p.locator('#inside details').count(),5);
    await p.locator('#inside summary').nth(1).click();
    await p.locator('.work-entry').waitFor();
    assert.equal(await p.locator('.work-entry .choice').count(),2);
    assert.ok(await p.getByRole('button',{name:'Ask about [19]'}).isVisible());
    assert.equal(await p.locator('.work-entry h3').count(),0);
    await shot('citations');
    await p.getByRole('button',{name:'Ask about [19]'}).click();
    assert.match(await p.innerText('.focus-text'),/WildDet3D/);
    assert.match(await p.innerText('.starter'),/citation/);
    await p.fill('[name=question]','Which paper is this?');
    await p.click('.compose .send');
    const payload=await p.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n').at(-1)));
    assert.equal(payload.bibliography.count,1);
    assert.equal(payload.bibliography.entries[0].label,'19');
    assert.match(payload.bibliography.entries[0].entry,/WildDet3D/);
    assert.ok(payload.passages.every(row=>!row.cited_titles));
    await p.fill('.handoff textarea',JSON.stringify({answer:'A cited paper.',links:[
      {sid:'s10',quote:'',relation:'states',why:'This is where the citation appears.'}]}));
    await p.click('.handoff .send');await p.click('.open-codex');
    const transcript=await p.inputValue('.transfer-preview textarea');
    assert.match(transcript,/Selected bibliography\s+\[19\] WildDet3D/);
    assert.doesNotMatch(transcript,/\[6\] Omni3d:/);
    await press('Escape');await p.reload();
    await press('/');await find('Scaling Promptable');
    await choices.filter({hasText:'Cited work [19]'}).first().click();
    assert.match(await p.innerText('.work-entry h3'),/WildDet3D/);
    await press('Escape');
    await p.click('#info');
    const reviews=p.locator('#inside summary').filter({hasText:'Review notes and sources'});
    await reviews.click();await p.locator('#inside details[open] details').first().waitFor();
    await press('Escape');
    await press('/');
    assert.equal(await find('Table S3'),3);
    await press('ArrowDown');await press('ArrowDown');assert.ok(await choices.nth(1).evaluate(n=>n===document.activeElement));
    await press('ArrowUp');await press('Enter');await p.locator('#snapshot').waitFor();await press('Escape');
    await p.click('#lookup');assert.equal(await input.inputValue(),'Table S3');
    // An arrow key after viewing a table must move the caret, never change the exhibit.
    await find('365');await press('ArrowLeft');await press('Enter');await p.locator('#sentence-s44.picked').waitFor();
    assert.equal(await p.locator('.found-math').count(),0);
    assert.equal(await p.evaluate(()=>[...CSS.highlights.get('found')][0].toString()),'365');
    await press('/');await find('298.62');
    await choices.filter({hasText:'Corner propagation (mm)'}).first().click();
    const picked=p.locator('#snapshot .cell-hit .metric-value[aria-pressed=true]');
    assert.equal(await picked.textContent(),'365.33 → 298.62');
    assert.equal(await p.locator('#snapshot button[tabindex="0"]').count(),1);
    await shot('table-hit');
    await picked.focus();await press('ArrowDown');await press('ArrowLeft');
    assert.equal(await p.locator('#snapshot :focus').textContent(),'24.83 → 22.41');
    assert.equal(await picked.textContent(),'365.33 → 298.62');
    await press('Enter');assert.equal(await picked.count(),1);
    await press('Enter');assert.equal(await picked.count(),0);
    await press('ArrowRight');await press('ArrowUp');await press('Space');
    assert.equal(await picked.textContent(),'365.33 → 298.62');
    const button=name=>p.getByRole('button',{name,exact:true});
    await button('Show image').click();await shot('selected-image');
    assert.match(await button('Read result').getAttribute('title'),/S44/);
    assert.match(await p.locator('.selected-value').innerText(),/365\.33 → 298\.62/);
    await button('Read data').click();
    assert.equal(await picked.textContent(),'365.33 → 298.62');
    await button('Ask about value').click();
    assert.match(await p.textContent('.focus-text'),/Dynamic frame pairs.*AV2.*Corner propagation \(mm\)[\s\S]*365.33 → 298.62/);
    await shot('metric-ask');
    await p.locator('#sentence-s44.spotlight').waitFor();
    await p.click('.focus-line .context-label');await button('Note on value').click();
    const memo='Check the propagation result for AV2.';
    await p.getByLabel('Note text').fill(memo);
    await button('Save note').click();
    const metricNote=p.locator('.note-row').filter({hasText:memo});
    await metricNote.waitFor();await p.reload();
    await metricNote.locator('.notebook-source').click();
    assert.equal(await picked.textContent(),'365.33 → 298.62');
    await press('Escape');await metricNote.locator('.note-excerpt').click();
    assert.equal(await picked.textContent(),'365.33 → 298.62');
    await button('Read result').click();await p.locator('#sentence-s44.picked').waitFor();
    for(const query of ['-14.995','−14.995']){
      await press('/');await find(query);
      await choices.filter({hasText:'Table S9  /  HOI4D / Kalman / ΔRME'}).click();
      assert.match(await picked.textContent(),/−14\.995/);
      await press('Escape');
    }
    await press('/');await find('0.0018');
    assert.equal(await choices.filter({hasText:'Table S9'}).count(),2);
    await choices.filter({hasText:'HOI4D / A only / ΔCME'}).click();
    assert.match(await picked.textContent(),/−0\.0018/);
    await press('Escape');
    await press('/');await find('S46');await press('Enter');await p.locator('#sentence-s46.picked').waitFor();
    assert.ok(!await p.evaluate(()=>CSS.highlights.has('found')));
    await p.click('[name=question]');await p.fill('[name=question]','Why does the conclusion change?');
    await p.click('.focus-line [aria-pressed].quiet-action');await p.click('#lookup');
    await find('¶14/2');await press('Enter');await p.locator('.pair-compared[data-sid=s44]').waitFor();
    assert.equal(await p.inputValue('[name=question]'),'Why does the conclusion change?');
    await p.locator('[name=question]').press('Escape');
    for(const [width,height] of [[1280,790],[390,760],[320,568],[320,256]]){
      await p.setViewportSize({width,height});
      await p.click('#lookup');await find('Table S3');await shot(width+'-'+height);
      await find('mo');assert.equal(await choices.count(),31);
      const count=Number.parseInt(await p.innerText('.find-status'));
      for(let i=30;i<count;i+=30){
        await button('More results').click();
        assert.ok(await choices.nth(i).evaluate(n=>n===document.activeElement));
      }
      assert.equal(await choices.count(),count);
      assert.ok(await p.locator('.find-list').evaluate(n=>n.clientWidth>=n.scrollWidth-1&&n.clientHeight>=68));
      await p.click('#dismiss');
    }
    await p.setViewportSize({width:1120,height:755});
    await p.click('.dock-note');
    const note=p.getByLabel('Note text');
    await note.fill('운동 예측 “RME” $14.480^\\circ$/s $B=I$ rotation-motion');
    await note.dispatchEvent('keydown',{key:'Enter',keyCode:229,ctrlKey:true});assert.ok(await note.isVisible());
    await note.press('Control+Enter');
    for(const term of ['14.480°/s','\\circ','B = I','운동'.normalize('NFD'),'"RME"','rotation‑motion']){
      await p.fill('.book-tools input',term);assert.equal(await p.locator('.note-row').count(),1,term);
    }
    assert.deepEqual(errors,[]);assert.equal(p.context().pages().length,1);
    console.log('Passage labels, exact matches, equations, review labels, table, keyboard, comparison and pagination passed.');
  }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
