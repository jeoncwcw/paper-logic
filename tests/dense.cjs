/** Keep every relation discoverable when dozens of passages support one claim. */
'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');

async function test(){
  const apple=process.env.ENGINE==='webkit';
  const browser=apple?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'paper-logic-dense-'));
  try{
    const target=path.join(dir,'dense.html');
    const report=path.resolve(process.argv[2]||path.join(__dirname,'../examples/demo/report.html'));
    // Use the real review validator, renderer and discussion targets.
    const link=execFileSync(process.env.PYTHON||'python3',['-B','-c',[
      'import sys,pathlib',
      'sys.path.insert(0,"skills/paper-logic/scripts")',
      'import paper',
      'b=paper.saved_report(pathlib.Path(sys.argv[1]))',
      'r=b["review"]',
      'delta=r"$\\Delta=11$"',
      'r["flow"][4]["sentenceMap"][0]["label"]="Gap "+delta',
      'for i in range(36):',
      '    key="group"+str(i)',
      '    value=" "+delta if i==35 else ""',
      '    if i==33:value=r" $\\frac{1}{n}\\sum_{t=1}^n |x_t-y_t|-\\frac{1}{n}\\sum_{t=1}^n |z_t-y_t|=11$"',
      '    r["nodes"].append(dict(id=key,label="Cohort "+str(i)+value,at=["s9"],note="Synthetic example.",',
      '        locator="Results",role="result",basis="experiment"))',
      '    r["edges"].append({"from":key,"to":"causal","kind":"limits" if i%2 else "supports",',
      '        "status":"partial","why":"Evidence for cohort "+str(i)+value+"."})',
      'print(len(r["edges"])-1)',
      'pathlib.Path(sys.argv[2]).write_text(paper.viewer(paper.bundle_data(b["doc"],r)),encoding="utf-8")'
    ].join('\n'),report,target],{cwd:path.join(__dirname,'..'),encoding:'utf8'}).trim();
    const p=await browser.newPage({reducedMotion:'reduce'});
    p.setDefaultTimeout(4500);
    const errors=[],at=s=>p.locator(s).first();
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()});
    const next=p.getByLabel('Next connections'),filter=p.getByLabel('Filter connections');
    const jump=p.getByLabel('Jump to a connection'),chosen='.edge-info:not([hidden])';
    const rendered=async(selector,key)=>{
      const node=at(selector);
      if(key)assert.equal(await node.getAttribute('data-discuss'),key);
      return node.evaluate(t=>{
        const visible=t.cloneNode(true);
        visible.querySelectorAll('annotation').forEach(a=>a.remove());
        return visible.textContent;
      });
    };
    const url=pathToFileURL(target).href;
    for(const width of [1280,320]){
      await p.setViewportSize({width,height:width===320?568:810});
      await p.goto(url+'#precise/causal/s12');await next.waitFor();
      await next.press('Enter');assert.ok(await next.evaluate(b=>b===document.activeElement));
      await p.getByLabel('Previous connections').press('Enter');
      assert.equal(await p.evaluate(()=>{
        const ids=new Set();
        for(let turn=0;turn<20;turn++){
          const cards=[...document.querySelectorAll('.trace-pane .arm')];
          if(!cards.length||cards.length>4||cards.length!==document.querySelectorAll('.trace-pane .branch-wire').length)return -1;
          for(const c of cards){
            const a=c.querySelector('.source-jump').getBoundingClientRect(),b=c.querySelector('.edge-line').getBoundingClientRect();
            if(a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)return -1;
            const key=c.querySelector('.follow-edge').dataset.node;
            if(key.startsWith('group'))ids.add(key);
          }
          const more=document.querySelector('[aria-label="Next connections"]');
          if(more.disabled)return ids.size;
          more.click();
        }
      }),36);
      await filter.selectOption('Limited by');
      const choice=await jump.evaluate(s=>[...s.options].find(o=>o.text.startsWith('Cohort 35 ')).text);
      assert.match(choice,/Cohort 35 Δ=11 /);
      await jump.selectOption({label:choice});await at(chosen).waitFor();
      assert.equal(await rendered(chosen+' .edge-reason','edge:'+link),'Evidence for cohort 35 Δ=11.');
      assert.equal(await rendered(chosen+' .edge-subject'),'Cohort 35 Δ=11');
      assert.ok(p.url().endsWith('/'+link));
      await at(chosen+' .source-jump').press('Enter');await at('.passage-map .trace-root[data-node=group35]').waitFor();
      assert.ok(await at('#page').evaluate(b=>b===document.activeElement));
      await at('#back').click();await at(chosen).waitFor();assert.equal(await filter.inputValue(),'Limited by');
      await p.reload();await at(chosen).waitFor();
      assert.equal(await rendered('.arm.active .follow-edge'),'Cohort 35 Δ=11');
      await at(chosen+' .close-relation').click();
      assert.equal(await jump.evaluate(s=>s.selectedIndex),0);
      await at('.arm:has([data-node="group35"]) .edge-line').click();
      await at(chosen).waitFor();
      await at('.arm.active .follow-edge').press('Enter');
      await at('.trace-root[data-node=group35] .read-anchor:focus').waitFor();
      await at('.trace-back').press('Enter');await at(chosen).waitFor();
      if(width===320){
        const long=await jump.evaluate(s=>[...s.options].find(o=>o.text.startsWith('Cohort 33 ')).text);
        await jump.selectOption({label:long});
        const card=at('.arm.active .follow-edge.scroll-math');
        await card.press('ArrowRight');assert.ok(await card.evaluate(b=>b.scrollLeft>0&&!b.querySelector('[tabindex="0"]')));
      }
      await p.goto(url+'#paragraph/p5/s12');await at('.passage-map .connection-tools').waitFor();
      assert.equal(await rendered('[data-sentence=s11] .stage-idea','move:s11'),'Gap Δ=11');
      await jump.selectOption({label:choice});await at(chosen+' .source-jump').click();
      await at('.passage-map .trace-root[data-node=group35]').waitFor();
      await at('#back').click();await at('.passage-map .arm.active .follow-edge[data-node=group35]').waitFor();
    }
    await p.setViewportSize({width:800,height:580});
    await p.goto(url+'#network');await at('.net-root').waitFor();
    const fold=at('.net-fold:not([hidden])');
    await fold.press('Enter');assert.ok(await fold.evaluate(b=>b===document.activeElement));
    await at('.net-summary').click();
    const before=await at('.net-root').evaluate(c=>c.clientHeight);
    await p.evaluate(()=>{
      const sheet=new CSSStyleSheet();
      sheet.replaceSync('body :not(.ph){letter-spacing:.12em!important;word-spacing:.16em!important;line-height:1.5!important}');
      document.adoptedStyleSheets=[sheet];
    });
    await p.waitForFunction(h=>{
      const root=document.querySelector('.net-root');
      return root.clientHeight!==h&&[...document.querySelectorAll('.net-card:not([hidden])')].every(c=>c.scrollHeight<=c.clientHeight+2);
    },before);
    await at('.net-fit').click();await at('.net-card[data-key=group35]').waitFor();
    // At the end of a shared line, a click must select this card's link.
    assert.equal(await p.evaluate(last=>{
      const view=document.querySelector('.network-viewport'),layer=view.firstElementChild;
      let reached=0;
      for(const g of document.querySelectorAll('.net-line:not(.extra)')){
        if(Number(g.dataset.edge)<=last-36)continue;
        const wire=g.querySelector('path'),pt=wire.getPointAtLength(wire.getTotalLength()-4);
        view.scrollTo(pt.x-view.clientWidth/2,pt.y-view.clientHeight/2);
        const box=layer.getBoundingClientRect();
        const hit=document.elementFromPoint(box.x+pt.x,box.y+pt.y)?.closest('[data-edge]');
        if(hit?.dataset.edge===g.dataset.edge)reached++;
      }
      return reached;
    },Number(link)),36);
    await at('.net-match').focus();await at('.net-match').selectOption('group35');
    await at('.net-match:focus').waitFor();
    await at('.net-context').press('Enter');await at('.net-node[aria-pressed=true]:focus').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Dense claim, named evidence jumps, source links, keyboard, return paths and graph spacing passed.');
  }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1});
