/** Safe anchoring and true two-way interaction with the synthetic printed edition. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

function matching(){
  const js=fs.readFileSync(path.resolve(__dirname,'../skills/paper-logic/assets/pdf.js'),'utf8');
  const match=vm.runInNewContext(js+'\nmapPrintedWords');
  const find=(query,where,...texts)=>{
    const pages=texts.map(text=>({lines:[text.split(' ').map((w,i)=>[i*30,40,24,10,w])]}));
    return match(pages,[{id:'s',line:where}],()=>query,true).get('s');
  };
  const query='These molecules become ﬂuorescent.';
  const hit=find(query,1,'These molecules become fluorescent.');
  assert.equal(hit[3].start,23);
  assert.equal(hit[3].end,query.length);
  const cite=find('Robotic manipulation [1], [2].',1,'Robotic manipulation [1], [2].');
  assert.equal(cite[1].end,'Robotic manipulation'.length);
  assert.equal(cite[2].start,'Robotic manipulation '.length);
  assert.equal(find('The effect was 1.0 percent.',1,'The effect was 10 percent.'),undefined);
  assert.equal(find('The effect was -2 percent.',1,'The effect was 2 percent.'),undefined);
  assert.equal(find('Same phrase.',1,'Same phrase. Same phrase.'),undefined);
  assert.equal(match([{lines:[[[0,0,30,10,'Ambiguous.']]]}],
    [{id:'s1',line:1},{id:'s2',line:1}],()=>'Ambiguous.',true).size,0);
  assert.equal(find('Same phrase.',2,'Same phrase.','Another phrase.'),undefined);
  assert.equal(find('Only',1,'OnlyOne'),undefined);
  assert.equal(find('Rotation noise.',1,'Rotation noise. We measure rotation noise here.').length,2);
  assert.equal(find('The camera moved.',2,'The camera moved.','The camera moved.').length,3);
  assert.equal(find('No evidence',1,'The result offers minimal evidence.'),undefined);
  const cut=find('The method first locates the object before estimating its orientation. Equation x y z.',1,
    'The method first locates the object before estimating its orientation. (5) ∆. Multiple other words.');
  assert.equal(cut.at(-1)[4],'orientation.');
  assert.equal(cut.partial,true);
}

module.exports=async function printed(page,click,wait,snap){
  matching();
  const at=s=>page.locator(s).first();
  const paper='.pdf-sheet .pdf-image[src]';
  const ink=(color='gold')=>page.evaluate(c=>[...CSS.highlights.get('ink-'+c)||[]].map(r=>r.toString()),color);
  async function checkAnchor(){
    await page.waitForFunction(()=>{
      const word=document.querySelector('.pdf-word.picked')?.getBoundingClientRect();
      const band=document.querySelector('.pdf-band.picked')?.getBoundingClientRect();
      const box=document.querySelector('#page').getBoundingClientRect();
      return word&&band&&Math.abs(word.y-band.y)<1.5&&word.top>=box.top-2&&word.bottom<=box.bottom+2&&
        word.left>=box.left&&word.left<box.right;
    });
  }
  await checkAnchor();
  const width=()=>at('.pdf-sheet').evaluate(s=>s.clientWidth);
  const natural=await width();
  await click('.pdf-nav [aria-label="Zoom in"]');
  await checkAnchor();
  assert.ok(await width()>natural*1.18);
  for(const width of [1020,761,390,320,1340]){
    await page.setViewportSize({width,height:840});
    await checkAnchor();
    assert.ok(await at('.pdf-toolbar').evaluate(n=>n.scrollWidth<=n.clientWidth+1&&
      [...n.querySelectorAll('button')].every(b=>!b.clientWidth||b.scrollWidth<=b.clientWidth+1&&b.scrollHeight<=b.clientHeight+1)));
  }
  // Comparing layouts must not undo a zoom or move a manually panned page.
  const position=()=>at('#page').evaluate(n=>[n.scrollTop,n.scrollLeft]);
  await at('#page').evaluate(n=>{n.scrollTop+=42;n.scrollLeft=35});
  const before=await position();
  await page.getByRole('group',{name:'Reading layout'}).getByRole('button',{name:'Paper Logic'}).press('Enter');
  await wait('#sentence-s10');await wait('.pdf-reflow[aria-pressed=true]');
  await at('.pdf-original').press('Space');await wait(paper);
  assert.deepEqual(await position(),before);
  assert.match(await at('.pdf-fit').textContent(),/120%/);
  await click('.pdf-fit');await checkAnchor();
  assert.equal(await width(),natural);
  // Zoom further than the full-page limit. Only the visible region should
  // be rendered at screen resolution. The base page stays while it loads.
  const current='.pdf-sheet:nth-child(2)';
  const measureWord=()=>at(current+' .pdf-word.picked').evaluate(word=>({
    fontSize:getComputedStyle(word).fontSize,
    height:word.getBoundingClientRect().height,
    sheetWidth:word.closest('.pdf-sheet').getBoundingClientRect().width,
  }));
  const fitted=await measureWord();
  await at(current).evaluate(n=>{for(let i=0;i<8;i++)document.querySelector('.pdf-nav [aria-label="Zoom in"]').click()});
  await checkAnchor();
  const zoomed=await measureWord(),scale=zoomed.sheetWidth/fitted.sheetWidth;
  assert.ok(scale>3.9);
  assert.equal(zoomed.fontSize,fitted.fontSize);
  assert.ok(Math.abs(zoomed.height-fitted.height*scale)<.5);
  await page.waitForFunction(selector=>{
    const tile=document.querySelector(selector+' .pdf-patch');
    const text=document.querySelector(selector+' .pdf-word.picked')?.getBoundingClientRect();
    const a=tile?.getBoundingClientRect();
    return a&&text&&a.top<=text.top&&a.bottom>=text.bottom&&a.left<=text.left&&a.right>=text.right&&
      tile.naturalWidth<=4096&&tile.naturalHeight<=4096&&Math.abs(tile.naturalWidth-a.width*devicePixelRatio)<1;
  },current);
  await click('.pdf-fit');await checkAnchor();
  await page.waitForFunction(selector=>{
    const s=document.querySelector(selector),img=s.querySelector('.pdf-image');
    return !s.querySelector('.pdf-patch')&&Math.abs(img.naturalWidth-s.getBoundingClientRect().width*devicePixelRatio)<=1;
  },current);
  async function select(sid,start,end){
    const words=page.locator('.pdf-word[data-sid='+sid+']');
    // Drag between the visible edges of printed words, excluding the extra
    // transparent hit area that makes the intervening spaces selectable.
    const bounds=index=>words.nth(index).evaluate(n=>{
      const r=new Range();r.selectNodeContents(n);return r.getBoundingClientRect().toJSON();
    });
    const a=await bounds(start),b=await bounds(end);
    await page.mouse.move(a.x+.15,a.y+a.height*.46);await page.mouse.down();
    await page.mouse.move(b.x+b.width-.15,b.y+b.height*.46,{steps:10});await page.mouse.up();
    await wait('#selection-actions');
  }
  await select('s10',1,2);
  await click('#selection-actions [data-ink=gold]');await wait('.annotation-pin');
  const selected='groups differed';
  assert.deepEqual(await ink(),[selected]);
  await click('.annotation-pin');await page.getByRole('button',{name:'Add note',exact:true}).click();
  await page.getByLabel('Note text').fill('Look for random assignment.');
  await click('.book-save');await wait('.marked-note .note-text');
  await click('[aria-label="Close notes"]');
  for(const color of ['orange','rose','teal','slate','gold']){
    await click('.annotation-pin');
    assert.match(await at('.annotation-card').innerText(),/random assignment/);
    await click('.annotation-card [data-ink='+color+']');
    await page.waitForFunction(c=>CSS.highlights.get('ink-'+c)?.size===1,color);
    assert.deepEqual(await ink(color),[selected]);
  }
  assert.deepEqual(await page.locator('.pdf-tabs button').allTextContents(),['Paper Logic','PDF']);
  await click('.pdf-reflow');await wait('#sentence-s10');await wait('.pdf-reflow[aria-pressed=true]');
  assert.deepEqual(await ink(),[selected]);
  await page.reload();await wait('#sentence-s10');await wait('.pdf-reflow[aria-pressed=true]');await wait('.pdf-original:enabled');
  await click('.pdf-original');await wait(paper);await wait('.pdf-original[aria-pressed=true]');
  await page.reload();await wait(paper);await wait('.annotation-pin');
  assert.deepEqual(await ink(),[selected]);
  await click('.annotation-pin');assert.match(await at('.annotation-card').innerText(),/random assignment/);
  await page.keyboard.press('Escape');
  await at('.pdf-number').fill('1');await at('.pdf-number').press('Enter');
  await page.waitForFunction(()=>document.querySelector('.pdf-number').value==='1');
  await select('s1',1,2);await click('#ask-selection');await wait('[name=question]');
  assert.equal(await at('.focus-text').textContent(),'class compared');
  await at('[name=question]').fill('What did the class compare?');
  await click('.pdf-reflow');await wait('#sentence-s1');
  await click('.pdf-original');await wait(paper);
  assert.equal(await at('.focus-text').textContent(),'class compared');
  assert.equal(await at('[name=question]').inputValue(),'What did the class compare?');
  await click('.compose .send');await wait('.exchange .answer');
  assert.match(await at('.exchange .answer').innerText(),/two study methods/);
  await click('.exchange .show-quotes');
  await wait('.exchange .citation-text');
  await click('.exchange .answer-link');
  await wait('.pdf-word.picked[data-sid=s1],.pdf-word.spotlight[data-sid=s1]');
  await snap('printed-ask');
  // Renderer failures must not lose a note or leave a blank reading pane.
  const images=/\/original\/1\/\d+$/;
  const unavailable=route=>route.fulfill({status:503,body:'Page unavailable'});
  await page.route(images,unavailable);
  await page.reload();await wait('.pdf-hint button');
  await page.unroute(images,unavailable);
  await click('.pdf-hint button');await wait('.pdf-sheet:first-child .pdf-image[src]');
  await wait('.annotation-pin');
  await page.route(/\/original$/,unavailable);
  await page.reload();await wait('#sentence-s1');
  await page.waitForFunction(()=>!document.querySelector('.pdf-toolbar'));
  await wait('.annotation-pin');
  assert.deepEqual(await ink(),[selected]);
};
if(require.main===module)matching();
