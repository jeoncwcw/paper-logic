/** Optional browser checks. Only the public, offline example is opened. */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const report = pathToFileURL(process.argv[2]||path.resolve(__dirname, '../examples/demo/report.html')).href;
const screens = [[320, 568], [390, 844], [867, 985], [1440, 900]];

// Exercise the drawn line itself, including hit testing in a scrolled pane.
async function selectLine(page, selector, touch) {
  const [x,y] = await page.locator(selector).evaluate(path => {
    const point = path.getPointAtLength(path.getTotalLength() / 2);
    const position = () => point.matrixTransform(path.getScreenCTM());
    const pane = path.closest('.trace-pane,#analysis');
    const box = pane.getBoundingClientRect();
    pane.scrollTop += position().y - box.top - box.height / 2;
    const {x,y} = position();
    if (document.elementFromPoint(x,y) !== path) throw Error('Covered connection');
    return [x,y];
  });
  if (touch) await page.touchscreen.tap(x,y);
  else await page.mouse.click(x,y);
}

async function check(browser, width, height) {
  const touch = width < 600;
  const page = await browser.newPage({
    viewport: {width, height}, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:/, route => {
    errors.push('Unexpected network request');
    return route.abort();
  });
  const button = name => page.getByRole('button', {name, exact: true});
  const select = async item => {
    if (touch) await item.tap();
    else await item.click();
    await settle();
  };
  const settle = () => page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const passages = () => page.locator('.s.picked').evaluateAll(elements => elements.map(e => e.dataset.sid));
  const layout = async () => {
    await settle();
    const problems = await page.locator('.world').evaluate(world => {
      const issues = [];
      const frame = world.getBoundingClientRect();
      if (world.querySelector('.distant')) issues.push('Star outside the default frame');
      const labels = Array.from(world.querySelectorAll('.space-label:not(.marker-only)'));
      const rects = labels.map(b => b.getBoundingClientRect());
      if (!rects.length) issues.push('All captions are hidden');
      rects.forEach((a, i) => {
        if (a.left < frame.left - 1 || a.right > frame.right + 1 ||
            a.top < frame.top - 1 || a.bottom > frame.bottom + 1) {
          issues.push('Clipped caption ' + labels[i].dataset.anchor);
        }
        rects.slice(0, i).forEach((b, j) => {
          if (Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) {
            issues.push('Overlapping captions ' + labels[j].dataset.anchor + ' and ' + labels[i].dataset.anchor);
          }
        });
      });
      for (const bar of document.querySelectorAll('.bar,.world-foot,.orbit-bar')) {
        if (getComputedStyle(bar).visibility === 'visible' && bar.scrollWidth > bar.clientWidth + 2) {
          issues.push('Overflow in ' + bar.className);
        }
      }
      return issues;
    });
    assert.deepEqual(problems, [], width + 'x' + height + ' ' + problems.join(', '));
  };
  try {
    await page.goto(report);
    await settle();
    const type = await page.evaluate(() => ({
      title: getComputedStyle(document.querySelector('#title')).fontFamily,
      ui: getComputedStyle(document.querySelector('#overview')).fontFamily,
      loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, ''))
    }));
    assert.match(type.title, /Source Serif 4/);
    assert.match(type.ui, /IBM Plex Sans/);
    assert.ok(type.loaded.includes('Source Serif 4') && type.loaded.includes('IBM Plex Sans'));
    assert.equal(await button('Overview').getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('#reader .compose textarea').isVisible());
    assert.ok(await page.locator('.digest h2').isVisible());
    assert.equal(await page.locator('.digest-step').count(),4);
    await select(page.locator('.digest-step').nth(2));
    assert.deepEqual(await passages(),['s9']);
    await select(page.locator('.step-info:visible .quiet-action').nth(1));
    assert.equal(await page.locator('#precise').getAttribute('aria-pressed'),'true');
    const branch=page.locator('.arm').first();
    await selectLine(page,'#precise-map .branch-wire:first-child .wire-hit',touch);
    await settle();
    assert.equal(await branch.locator('.edge-line').getAttribute('aria-expanded'),'true');
    assert.ok(await page.locator('.edge-reason:visible').first().isVisible());
    assert.equal(await page.locator('#precise-map .branch-wire.active').count(),1);
    if(touch)await select(page.locator('.close-relation:visible'));
    else await page.keyboard.press('Escape');
    assert.equal(await branch.locator('.edge-line').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.branch-wire.active').count(),0);
    const next=await branch.locator('.follow-edge').getAttribute('data-node');
    await select(branch.locator('.follow-edge'));
    assert.equal(await page.locator('.trace-root').getAttribute('data-node'),next);
    await select(page.locator('.graph-toggle'));
    assert.equal(await page.locator('.net-node').count(),19);
    await select(page.locator('.net-fit'));
    const other=page.locator('.net-node[aria-pressed=false]').first();
    const chosen=await other.getAttribute('data-node');
    await select(other);
    assert.equal(await page.locator('.trace-root').getAttribute('data-node'),chosen);
    const passage=page.locator('.arm .source-jump').first();
    const sid=await passage.getAttribute('data-destination');
    await select(passage);
    assert.deepEqual(await passages(),[sid]);
    assert.equal(await page.locator('.passage-map .trace-root .source-jump').first().getAttribute('data-destination'),sid);
    assert.ok(await page.locator('#back').getAttribute('aria-labelledby'));
    await select(page.locator('#back'));
    await select(page.locator('.browse-map'));
    await select(page.locator('[data-catalog="nodes"]'));
    assert.equal(await page.locator('.atlas-index [data-node]').count(),19);
    await select(page.locator('[data-catalog="links"]'));
    assert.equal(await page.locator('.atlas-index [data-edge]').count(),await page.evaluate(()=>JSON.parse(document.getElementById('bundle').textContent).review.edges.length));
    await select(page.locator('[data-catalog="text"]'));
    assert.equal(await page.locator('.catalog-paragraph').count(),6);
    await select(button('Overview'));
    await select(button('3D'));
    const surface = page.locator('.world');
    const thesis = page.locator('.space-label[data-anchor="causal"]');
    await layout();
    assert.equal(await page.locator('.space-label').count(), 5);
    if (width === 1440) {
      await page.emulateMedia({reducedMotion:'no-preference'});
      await select(button('Auto rotate'));
      assert.equal(await button('Auto rotate').getAttribute('aria-pressed'), 'true');
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.locator('[aria-label="Auto rotate"][aria-pressed=false]').waitFor();
      await select(button('Reset view'));
    }
    if (!touch) {
      // Hover may emphasize a branch, but the target must stay under the pointer.
      for (const label of await page.locator('.space-label:not(.marker-only)').all()) {
        const before = await label.boundingBox();
        await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
        await settle();
        assert.deepEqual(await label.boundingBox(), before);
      }
      await page.mouse.move(1, 1);
    }
    await surface.focus();
    for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'Home']) {
      await page.keyboard.press(key);
      await layout();
    }
    await select(thesis);
    assert.equal((await passages()).length, 1);
    await select(button('Clear selection'));
    assert.deepEqual(await passages(), []);
    await select(thesis);
    await select(button('Explore'));
    await layout();
    assert.equal(await page.locator('.space-label').count(), 4);
    await page.locator('.begin-path').press('Enter');
    await page.locator('.sky-count button:last-child:focus').waitFor();
    await page.keyboard.press('Enter');
    await page.locator('.sky-count button:focus').waitFor();
    await layout();
    assert.equal(await page.locator('.space-label[aria-pressed=true]').getAttribute('data-anchor'), '@step0');
    await button('Clear selection').press('Enter');
    await page.locator('.world:focus').waitFor();
    assert.deepEqual(await passages(), []);
    await page.reload();
    await page.locator('.sky-count').waitFor();
    await layout();
    assert.deepEqual(await passages(), []);
    assert.equal(await page.locator('.space-label[aria-pressed=true]').count(), 0);
    await select(button('All questions'));
    await select(button('Full map'));
    await layout();

    await page.goto(report + '#galaxy/causal/caused/s13');
    await layout();
    const expanded=await page.locator('#wide').getAttribute('aria-pressed');
    assert.deepEqual(await passages(), ['s13']);
    await select(page.locator('#read-current'));
    assert.equal(await page.locator('#read-current').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.par.current').getAttribute('data-pid'), 'p5');
    assert.deepEqual(await passages(), ['s13']);
    await select(page.locator('#overview'));
    await layout();
    assert.deepEqual(await passages(), ['s13']);
    assert.equal(await page.locator('#wide').getAttribute('aria-pressed'),expanded);
    if(expanded==='true')await select(button('Show manuscript'));
    await select(button('Expand map'));
    await layout();
    await select(button('Read claim'));
    assert.deepEqual(await passages(), ['s13']);
    assert.equal(await page.locator('#desk.wide, .perspective').count(), 0);
    await select(page.locator('#sentence-s13'));
    assert.equal(await page.locator('.par.current').count(), 1);
    assert.ok(await page.locator('[data-sentence="s13"]').count() > 0);
    assert.deepEqual(errors, []);
    console.log(width + 'x' + height + ' passed');
  } finally {
    await page.close();
  }
}

/** Walk a complete reading and authoring session without a network or a real clipboard. */
async function checkReader(browser,width,height) {
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
  page.setDefaultTimeout(5500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route(/^https?:/,route=>{errors.push('Unexpected request');return route.abort()});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied=text}}});
  });
  const first=selector=>page.locator(selector).first();
  const click=async selector=>{const item=first(selector);if(width<600)await item.tap();else await item.click()};
  const picked=()=>first('.s.picked').getAttribute('data-sid');
  const spot=()=>first('.s.spotlight').getAttribute('data-sid');
  try{
    await page.goto(report+'#paragraph/p5/s12');
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await picked(),'s12');
    assert.ok((await first('.gist').innerText()).includes('self-selection'));
    assert.equal(await page.locator('.sentence-trace .track-point').count(),3);
    assert.equal(await page.locator('.sentence-trace .branch-wire').count(),2);
    assert.equal(await first('.paragraph-hub .track-point').getAttribute('data-sentence'),'s12');
    assert.equal(await first('.point-kicker h3').innerText(),'Summary');
    assert.match(await first('.point-kicker .keylist').innerText(),/Key sentence\s*2/);
    assert.equal(await first('.rest-summary h3').innerText(),'What the rest adds');
    assert.ok(await first('.passage-map .arm .source-jump').isVisible());
    assert.equal(await page.getByText(/Suggested reading|Where to read next/i).count(),0);
    assert.equal(await first('.sentence-trace h3').innerText(),'Paragraph flow');
    assert.ok(!await first('.reading-order .bridge-role').isVisible());
    await click('.reading-order summary');
    assert.equal(await first('.reading-order .bridge-role').innerText(),'Causal gap');
    assert.equal(await page.locator('[class*="ph-art-"]').count(),0);
    await click('.paragraph-cursor');
    assert.ok(await first('#analysis').evaluate(e=>{
      const box=e.getBoundingClientRect(),hub=e.querySelector('.paragraph-hub').getBoundingClientRect();
      return hub.top>=box.top-1&&hub.top<box.bottom&&hub.bottom<=box.bottom+1;
    }),'The paragraph cursor returns to the main point');
    await click('.flow-cursor');
    await selectLine(page,'.sentence-trace .branch-wire:last-child .wire-hit',width<600);
    assert.equal(await picked(),'s13');
    const active='.sentence-trace .track-point.active';
    assert.equal(await first(active+' .stage-role').innerText(),'Alternative cause');
    assert.equal(await first(active+' .stage-idea').innerText(),'Prior knowledge');
    assert.match(await first(active).getAttribute('aria-description'),/Prior knowledge/);
    assert.match(await first('.step-reason').innerText(),/alternative explanation/);
    assert.equal(await first('.flow-cursor').innerText(),'Sentence 3');
    assert.equal(await first('.reading-order .bridge-role').innerText(),'Alternative cause');
    assert.equal(await page.locator('.reading-order .logical-link').count(),1);
    assert.equal(await page.locator('.sentence-trace .branch-wire.active').count(),1);
    await click('.reading-order .bridge-step');
    assert.equal(await picked(),'s12');
    assert.equal(await page.locator('.reading-order .logical-link').count(),2);
    assert.equal(await page.locator('.sentence-trace .branch-wire.active').count(),0);
    await click('#prev');
    assert.equal(await first('.par.current').getAttribute('data-pid'),'p4');
    await click('#next');
    await click('#sentence-s12');
    assert.equal(await picked(),'s12');
    await click('.point-kicker .ask-summary');
    assert.equal(await first('.paragraph-sheet').isVisible(),width>760);
    if(width<=760)assert.ok(await first('#gutter').isHidden());
    assert.ok(await first('#discussion .starter').isVisible());
    assert.equal(await page.locator('.preview-source').count(),0);
    await click('.focus-line .quiet-action');
    await click('#sentence-s6');
    assert.equal(await spot(),'s6');
    assert.equal(await page.locator('.comparison math').count(),2);
    const input=page.getByLabel('Question',{exact:true});
    await input.fill('Can I say this / why?');
    await input.press('/');
    assert.equal(await page.locator('dialog[open]').count(),0);
    await click('.send');
    const envelope=await page.evaluate(()=>window.copied);
    const message=JSON.parse(envelope.split('\nINPUT\n')[1]);
    assert.equal(message.target.kind,'Paragraph summary');
    assert.equal(message.target.compare,'s6');
    assert.equal(message.passages[1].sid,'s6');
    assert.ok(!envelope.includes('main.tex'));
    const invalid={answer:'Unverified.',links:[{sid:'s999',quote:'unseen',relation:'supports',why:'Unsupported.'}]};
    const paste=page.getByLabel('Paste reply',{exact:true});
    await paste.fill('This is an informal answer.');
    await click('.handoff .send');
    await first('.chat-status').getByText('Copy fix request').click();
    assert.equal(await paste.inputValue(),'This is an informal answer.');
    const fix=await page.evaluate(()=>window.copied);
    assert.ok(fix.includes('s6')&&!fix.includes('informal answer')&&!fix.includes('Can I say')&&!fix.includes('main.tex'));
    await paste.fill(JSON.stringify(invalid));
    await click('.handoff .send');
    assert.equal(await page.locator('.exchange').count(),0);
    assert.ok((await first('.chat-status').textContent()).includes('source IDs'));
    assert.equal(await paste.getAttribute('aria-invalid'),'true');
    const reply={answer:'Self-selection leaves another explanation. <b>Literal markup</b>',links:[
      {sid:'s6',quote:'chose either retrieval practice ($n=24$) or rereading ($n=24$)',relation:'explains',why:'Students chose the condition.'},
      {sid:'s13',quote:'prior knowledge',relation:'qualifies',why:'Prior knowledge might differ.'}
    ]};
    await paste.fill(JSON.stringify(reply));
    assert.equal(await paste.getAttribute('aria-invalid'),null);
    await click('.handoff .send');
    assert.equal(await first('.context-toggle').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.focus-text').count(),0);
    await click('.context-toggle');
    assert.ok(await first('.focus-text').isVisible());
    await click('.context-toggle');
    assert.equal(await page.locator('.exchange .answer b').count(),0);
    await click('.answer-link[data-source="s6"]');
    assert.equal(await spot(),'s6');
    const exact=await page.evaluate(()=>CSS.highlights.get('excerpt')?.values().next().value.toString());
    assert.ok(exact&&exact.includes('chose either retrieval practice')&&exact.includes('rereading'),exact);
    assert.match(await first('.question-text .context-label').innerText(), /Compared with ¶3, sentence 1/);
    await click('.focus-line .context-label');
    assert.notEqual(await spot(),'s6');
    await click('.question-text .context-label');
    assert.equal(await spot(),'s6');
    assert.match(await first('#file').innerText(),/¶3/);
    await click('.answer-link[data-source="s13"]');
    assert.equal(await spot(),'s13');
    assert.match(await first('.answer-link[data-source="s13"] .link-id').innerText(),/¶5/);
    assert.match(await first('#file').innerText(),/¶5/);
    assert.equal(await page.evaluate(()=>CSS.highlights.get('excerpt').values().next().value.toString()),'prior knowledge');
    await input.fill('How would you qualify it?');
    await click('.compose .send');
    const data=await page.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n')[1]));
    assert.equal(data.previous_turns.length,1);
    await click('.handoff .quiet-action');
    await click('[aria-label="Close discussion"]');
    assert.equal(await first('#discuss').getAttribute('aria-expanded'),'false');
    assert.ok(await first('#discuss').isVisible());
    assert.equal(await picked(),'s12');
    assert.ok(await first('.paragraph-sheet').isVisible());
    assert.equal(await page.locator('.spotlight').count(),0);
    await click('#review');
    assert.match(page.url(),/#review\/issue:cause\/s12$/);
    await click('.related-toggle');
    await click('.review-related [data-review-sid=s13]');
    await click('.review-sources .quiet-action');
    assert.equal(await picked(),'s13');
    await click('#back');
    assert.equal(await picked(),'s12');
    await click('#review');
    await click('.review-source');
    assert.equal(await spot(),await first('.review-source').getAttribute('data-review-sid'));
    assert.ok(await first('.review-related').isHidden());
    await click('.related-toggle');
    await click('.review-related .review-source');
    assert.equal(await spot(),await first('.review-related .review-source').getAttribute('data-review-sid'));
    await click('.related-toggle');
    assert.ok(await first('.review-related').isHidden());
    assert.equal(await spot(),await first('.review-source').getAttribute('data-review-sid'));
    await click('.review-actions .quiet-action[aria-pressed]');
    assert.equal(await page.locator('.reviewed').count(),1);
    await click('.proposed summary');
    await click('.proposed .quiet-action:last-child');
    assert.equal(await first('#drawer.switch-draft blockquote').textContent(),'How would you qualify it?');
    await click('#drawer.switch-draft .book-save');
    assert.match(await first('.context-label .full-reference').textContent(),/Proposed wording/);
    assert.equal(await input.inputValue(),'How would you qualify it?');
    await input.fill('');
    await page.keyboard.press('Escape');
    assert.ok(await first('#author').isVisible());
    await click('#review-scope');
    assert.ok(await first('.review-body:not([hidden])').isVisible());
    await click('#review');
    assert.equal(await picked(),'s12');
    if(width>600){
      await page.evaluate(()=>{
        const el=document.querySelector('.gist'),t=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();
        el.scrollIntoView({block:'center'});
        const r=new Range();r.setStart(t,4);r.setEnd(t,19);
        const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
      });
      await click('#ask-selection');
      assert.equal(await first('.focus-text').textContent(),'retrieval group');
    }
    assert.deepEqual(errors,[]);
    console.log(width+'x'+height+' reading, handoff and author review passed');
  }finally{await page.close()}
}

async function run() {
  const executable = process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {channel: 'chrome'};
  const browser = await chromium.launch({headless: true, chromiumSandbox: true, ...executable});
  try {
    for (const [width, height] of screens) {
      await check(browser, width, height);
      await checkReader(browser, width, height);
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
