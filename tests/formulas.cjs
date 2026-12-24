/** The result on the right must remain reachable even in a narrow column. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {execFileSync,spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {chromium,webkit}=require('playwright-core');

async function repeated(browser,file){
  // Same number, same sentence, different experimental groups. Compare
  // the complete manual and connected previews without sending to a model.
  const agent=spawn(process.env.PYTHON||'python3',['-B',path.join(__dirname,'reader_fixture.py'),file],
    {stdio:['pipe','pipe','inherit']});
  const out=createInterface({input:agent.stdout})[Symbol.asyncIterator]();
  async function issue(command){
    if(command)agent.stdin.write(command+'\n');
    return JSON.parse((await out.next()).value);
  }
  const select=(page,index)=>page.locator('#sentence-s6 .math').nth(index).evaluate(n=>{
    const r=new Range();r.selectNodeContents(n);getSelection().removeAllRanges();getSelection().addRange(r);
  });
  try{
    const {url}=await issue();
    for(const [i,group] of ['retrieval practice','rereading'].entries()){
      let manual;
      for(const connected of [false,true]){
        const page=await browser.newPage({offline:!connected,viewport:{width:960,height:750},reducedMotion:'reduce'});
        page.setDefaultTimeout(5000);
        try{
          await page.route(/^https?:/,r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
          await page.goto((connected?url:pathToFileURL(file).href)+'#paragraph/p3/s6');
          await select(page,i);
          await page.click('#ask-selection');
          await page.fill('[name=question]','Which group does the marked sample size refer to?');
          const name='Match '+(i+1)+' of 2 in this sentence';
          assert.equal(await page.innerText('#discussion .occurrence'),name);
          await page.click('.preview-question');
          const prompt=await page.getByLabel('Full prompt',{exact:true}).inputValue();
          const data=JSON.parse(prompt.split('\nINPUT\n')[1]),match=data.target.occurrence;
          assert.equal(await page.innerText('#drawer .occurrence'),name);
          assert.equal(data.reader_excerpt,'$n=24$');assert.equal(match.index,i+1);assert.equal(match.total,2);
          assert.ok(match.before.endsWith(group+' ('));assert.ok(match.after.startsWith(')'));
          assert.ok(data.passages[0].text.includes(match.before+data.reader_excerpt+match.after));
          assert.doesNotMatch(prompt,/pin:plain:|file:\/\/|127\.0\.0\.1/);
          if(connected)assert.deepEqual(match,manual);else manual=match;
        }finally{await page.close()}
      }
    }
    console.log('Both question previews distinguished the two equal sample sizes in one sentence.');
    const p=await browser.newPage({viewport:{width:1150,height:790},reducedMotion:'reduce'});
    p.setDefaultTimeout(6000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const paint=(color,index)=>p.waitForFunction(([color,index])=>{
      const math=document.querySelectorAll('#sentence-s6 .math')[index];
      const ink=Array.from(CSS.highlights.get('ink-'+color)||[]);
      return ink.length===1&&math?.contains(ink[0].startContainer)&&math.contains(ink[0].endContainer);
    },[color,index]);
    const saved=()=>p.locator('.book-sync').filter({hasText:'Saved locally'}).waitFor();
    try{
      await p.route(/^https?:/,r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
      await p.goto(url+'#paragraph/p3/s6');
      const [second]=await issue('formula');
      await paint('sage',1);
      const pin=p.locator('.annotation-pin[data-at=s6]');
      await pin.waitFor();
      assert.match(await pin.getAttribute('aria-label'),/Match 2 of 2/);
      await pin.click();
      assert.equal(await p.innerText('.annotation-entry .occurrence'),'Match 2 of 2');
      assert.equal(await p.innerText('.annotation-entry p'),'Check allocation.');
      await p.click('.annotation-card .ask-passage');
      await p.fill('[name=question]','What does this formula mean?');
      await p.click('.preview-question');
      const prompt=await p.getByLabel('Full prompt',{exact:true}).inputValue();
      assert.doesNotMatch(prompt,/Check allocation/);
      assert.equal(JSON.parse(prompt.split('\nINPUT\n')[1]).target.occurrence.index,2);
      await p.reload();await paint('sage',1);
      await pin.click();await p.click('.annotation-card [data-ink=sky]');
      await p.click('#notes');await saved();await paint('sky',1);
      assert.equal(await p.innerText('.note-row .occurrence'),'Match 2 of 2');
      const [updated]=await issue('read-highlight');
      assert.equal(second.id,updated.id);
      assert.equal(updated.target,second.target.replace(':sage:',':sky:'));
      assert.equal(updated.text,'Check allocation.');
      await p.click('[aria-label="Close notes"]');
      await select(p,0);await p.click('#selection-actions [data-ink=gold]');
      await p.click('#notes');await saved();await paint('gold',0);
      const left=(await issue('read-highlight')).find(x=>x.id!==second.id);
      assert.match(left.target,/^mark:gold:\d+:s6:\d+:src$/);
      await issue('formula-first');await paint('sage',0);await paint('sky',1);
      const all=await issue('read-highlight');
      assert.equal(all.length,2);
      assert.equal(all.find(x=>x.id===left.id).target,left.target.replace(':gold:',':sage:'));
      await saved();
      await p.locator('.book-foot').getByRole('button',{name:'Export'}).click();
      const download=p.waitForEvent('download');
      await p.getByRole('button',{name:'Markdown',exact:true}).click();
      const md=fs.readFileSync(await (await download).path(),'utf8');
      assert.match(md,/Green highlight   \/   Match 1 of 2/);
      assert.match(md,/Blue highlight   \/   Match 2 of 2/);
      assert.deepEqual(errors,[]);
      console.log('Two equal sample sizes stayed separate across skill, reader, Ask and reload.');
    }finally{await p.close()}
  }finally{agent.stdin.end('stop\n')}
}
async function test(){
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'paper-logic-math-'));
  const file=path.join(root,'study.html');
  const report=process.argv[2]||path.resolve('examples/demo/report.html');
  let browser;
  try{
    const expected=execFileSync(process.env.PYTHON||'python3',['-B','-c',[
      'from pathlib import Path',
      'import sys',
      'sys.path.insert(0,"skills/paper-logic/scripts")',
      'import paper',
      'b=paper.saved_report(Path(sys.argv[1]))',
      'd,r=b["doc"],b["review"]',
      'term=r"\\frac1n\\sum_{t=1}^n |x_t-y_t|"',
      'math="$"+"+".join([term]*5)+"=11$"',
      'd["paragraphs"][4]["sentences"][0]["text"]="Simulated sum "+math+"."',
      'd["paragraphs"][2]["sentences"][0]["text"]=r"Group 𝑥 in \\Cref{sec:prior} used \\textbf{retrieval practice ($n=24$)} or rereading ($n=24$)."',
      'd["paragraphs"][1]["sentences"][0]["text"]=r"Use \\textcite{karpicke2011} and \\citep[see][p.~2]{karpicke2011} to compare \\Cref{eq:recall}. See \\eqref{eq:y} for \\textbf{the $n=24$ students}."',
      'd["paragraphs"][4]["sentences"][2]["text"]=r"Compare \\eqref{eq:gap} with the score in \\Cref{sec:prior}."',
      'd["sectionLabels"]={"sec:prior":dict(name="Introduction",sid="s3")}',
      'd["paragraphs"][3]["sentences"][0]["text"]=r"We set \\[x=y\\] where $x$ is known."',
      'eq=r"\\Delta_{\\mathrm{recall}} = \\bar x_R - \\bar x_S = 8.1 - 6.4 = 1.7."',
      'd["displays"]=[dict(after="s9",key="eq:recall",tex=eq),dict(after="s9",key="eq:x",aliases=["eq:y"],tex="x=y",file="loss.tex",line=4,inline=True),dict(after="s11",key="eq:gap",tex="1.7")]',
      'r["labels"]["eq:recall"]="3"',
      'd["source_id"]=r["source_id"]=paper.source_id(d)',
      'r["flow"][4]["tldr"]="Measured sum "+math+"."',
      'r["flow"][4]["sentenceMap"][1]["label"]="$"+"+".join(["W_i"]*16)+"$"',
      'r["flow"][4]["moves"][0]="Compare "+math+"."',
      'Path(sys.argv[2]).write_text(paper.viewer(paper.bundle_data(d,r)),encoding="utf-8")',
      'print(math)'
    ].join('\n'),report,file],{encoding:'utf8'}).trim();
    browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
      ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
    const p=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:320,height:630}});
    const errors=[],at=s=>p.locator(s).first();
    p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4500);
    await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.copied=value}}));
    const url=pathToFileURL(file).href;
    await p.goto(url+'#paragraph/p5/s11');
    for(const sel of ['#sentence-s11 .math-run','.paragraph-lead .math-run','.track-point.central']){
      const row=at(sel+'.scroll-math');
      await row.waitFor();
      assert.equal(await row.getAttribute('aria-keyshortcuts'),'ArrowLeft ArrowRight');
      assert.ok(await row.evaluate(n=>n.scrollHeight<=n.clientHeight+1),'A subscript is cut off in '+sel);
      await row.press('ArrowRight');assert.ok(await row.evaluate(n=>n.scrollLeft>0));
      await row.press('ArrowLeft');assert.equal(await row.evaluate(n=>n.scrollLeft),0);
      await row.locator('.math').evaluate(el=>{
        const range=new Range();range.selectNodeContents(el);
        getSelection().removeAllRanges();getSelection().addRange(range);
      });
      await at('#tex-selection').click();
      const formula=sel==='.track-point.central'?'$'+Array(16).fill('W_i').join('+')+'$':expected;
      assert.equal(await p.evaluate(()=>window.copied),formula);
      await p.evaluate(()=>window.copied=null);
    }
    assert.ok(await at('#sentence-s11 .math-run').evaluate(n=>n.textContent.endsWith('.')));
    for(const pane of ['#page','#analysis'])assert.ok(await at(pane).evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await p.setViewportSize({width:1200,height:760});
    await p.goto(url+'#precise/causal/s12');
    const jump=at('.arm .source-jump');
    const href=await jump.getAttribute('href');
    await jump.press('Enter');await at('.paragraph-sheet').waitFor();
    await at('#back').press('Enter');await at('.trace-root').waitFor();
    assert.equal(await p.evaluate(()=>document.activeElement.getAttribute('href')),href);
    const target=at('.arm .follow-edge'),node=await target.getAttribute('data-node');
    await target.press('Enter');await at('.trace-root[data-node="'+node+'"]').waitFor();
    await at('.trace-back').press('Enter');
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.node),node);
    await p.goto(url+'#paragraph/p2/s3');
    assert.equal(await p.locator('#sentence-s3 .bibliography-link').count(),2);
    assert.match(await at('#sentence-s3').innerText(),/Use \[1\] and see \[1\], p. 2 to compare Equation \(3\)/);
    assert.doesNotMatch(await at('#sentence-s3').innerText(),/textbf|eq:y/);
    for(const [origin,target,label] of [['s3','s9','(3)'],['s13','s11','(gap)']]){
      if(origin==='s13')await p.goto(url+'#paragraph/p5/s13');
      const link=at('#sentence-'+origin+' .equation-link');
      assert.equal(await link.textContent(),label);
      await link.press('Enter');
      await at('.found-math[data-sid="'+target+'"]').waitFor();
      await at('#sentence-'+target+'.picked').waitFor();
      if(origin==='s3')assert.ok(await at('.found-math .math').evaluate(n=>n.scrollWidth<=n.clientWidth+1),'The last comparison value must fit');
      await at('#back').press('Enter');
      await at('#sentence-'+origin+'.picked').waitFor();
      assert.equal(await link.evaluate(e=>document.activeElement===e),true);
      assert.equal(await p.locator('.found-math').count(),0);
    }
    const section=at('#sentence-s13 .section-link');
    assert.doesNotMatch(await section.innerText(),/sec:prior/);
    await section.press('Enter');
    await at('#sentence-s3.picked').waitFor();
    await p.locator('#sentence-s3 .equation-link').last().press('Enter');
    assert.match(p.url(),/#paragraph\/p4\/s9\/equation\/2$/);
    await p.reload();
    assert.equal(await at('.found-math .eq-number').textContent(),'(x, y)');
    assert.equal(await p.locator('#sentence-s9 .found-math').count(),1);
    assert.equal(await p.locator('#para-p4 .display-math').count(),2);
    assert.match(await at('#file').textContent(),/loss\.tex, line 4/);
    const cli=(...args)=>execFileSync(process.env.PYTHON||'python3',
      ['-B','skills/paper-logic/scripts/paper.py','notes',file,...args],{encoding:'utf8'});
    cli('--sentence','s11','--highlight','purple');
    cli('--sentence','s3','--highlight','blue','--add','Check the referenced formula.');
    cli('--sentence','s6','--highlight','green','--selection','$n=24$','--occurrence','2');
    const backup=JSON.parse(cli('--highlights','--json'));
    const legacy=backup.items.find(x=>x.sid==='s6');
    assert.match(legacy.target,/:src$/);
    // A notebook saved before source offsets used displayed math characters.
    legacy.target=await p.locator('#sentence-s6').evaluate(sentence=>{
      const node=sentence.cloneNode(true);
      node.querySelectorAll('.ordinal,.eq-number,annotation,annotation-xml').forEach(n=>n.remove());
      const value=node.querySelectorAll('.math')[1].textContent,i=node.textContent.lastIndexOf(value);
      return 'mark:sage:'+i+':s6:'+(i+value.length);
    });
    await p.setViewportSize({width:1220,height:820});
    await p.click('#notes');
    await p.setInputFiles('.book-foot input[type=file]',{name:'Notes.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(backup))});
    await p.getByRole('button',{name:'Add 3 entries'}).click();
    await p.locator('.note-row').nth(2).waitFor();
    const visible=()=>p.evaluate(()=>['lilac','sky'].map(color=>{
      const ranges=Array.from(CSS.highlights.get('ink-'+color)||[]);
      if(ranges.length!==1)return false;
      const range=ranges[0],node=document.querySelector(color==='sky'?'#sentence-s3':'#sentence-s11');
      const text=node.cloneNode(true);
      text.querySelectorAll('.ordinal,.eq-number').forEach(n=>n.remove());
      return range.toString()===text.textContent&&range.startContainer.parentElement.closest('.s')===node;
    }));
    assert.deepEqual(await visible(),[true,true]);
    await p.reload();await p.locator('.note-row').nth(2).waitFor();
    assert.deepEqual(await visible(),[true,true]);
    assert.equal(await p.innerText('.note-row.sage .occurrence'),'Match 2 of 2');
    assert.ok(await p.locator('#sentence-s6 .math').last().evaluate(n=>{
      const [r]=CSS.highlights.get('ink-sage');
      return n.contains(r.startContainer)&&n.contains(r.endContainer);
    }));
    console.log('Skill highlights span exact typeset sentences with inline math, labels and references.');
    assert.deepEqual(errors,[]);
    await p.close();await repeated(browser,file);
    console.log('Inline formula, TeX selection, keyboard scrolling and exact return passed.');
  }finally{
    if(browser)await browser.close();
    fs.rmSync(root,{recursive:true,force:true});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
