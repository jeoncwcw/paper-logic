/** Exercise a real multi-file extraction alone and with a simulated page attachment. */
'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');
const audit=process.env.AXE==='1'&&require('./accessibility.cjs');

function build(root){
  execFileSync(process.env.PYTHON||'python3',['-B','-c',String.raw`
import sys,shutil,json
from pathlib import Path
sys.path.insert(0,"skills/paper-logic/scripts")
import paper
root=Path(sys.argv[1])
shutil.copytree("examples/manuscript",root,dirs_exist_ok=True)
p=root/"sections/results.tex"
p.write_text(r"""Mean scores out of ten appear in Table~\ref{tab:scores}.
The gap was 1.7 points in \cref{tab:scores,fig:groups}.
\begin{table}\caption{Mean scores on delayed recall. Higher scores indicate better recall.}
\label{tab:scores}
\begin{tabular}{lrrr}\toprule Practice & Score & Retest & Accuracy \\
\midrule Retrieval & $8.1$ & $8.1$ & 81\% \\
Rereading & $6.4$ & & 64\% \\ \bottomrule\end{tabular}\end{table}
\begin{figure}\includegraphics{never-read.png}
\caption{The two groups completed the same test.}\label{fig:groups}\end{figure}
""")
d=paper.extract(root/"main.tex")
r=json.loads(Path("examples/demo/review.json").read_text())
r["source_id"]=d["source_id"]
report=root/"report.html"
b=paper.bundle_data(d,r)
report.write_text(paper.viewer(b))
assert paper.saved_report(report)==b
item=dict(title='Table 1',ref='tab:scores',caption='Mean scores on delayed recall.',after='s9',
          at=['s9','s10'],page=2,box=[0,0,30,50],captionAt=[.17,.4])
figure=dict(item,title='Figure 1',ref='fig:groups',caption='The two groups completed the same test.',
            pageImage=0,at=['s10'],after='s10',captionAt=[.32,.7])
r.update(labels={'tab:scores':'1','fig:groups':'1'},exhibits=[item,figure])
b=paper.bundle_data(d,r)
b['figures']=[dict(item,index=0,format='png',width=1,height=1,
    image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')]
paired=root/'paired.html'
paired.write_text(paper.viewer(b))
assert paper.saved_report(paired)==b
`,root]);
  return pathToFileURL(path.join(root,'report.html')).href;
}
async function run(browser,url,width,height){
  const paired=url.endsWith('paired.html');
  const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',offline:true});
  p.setDefaultTimeout(4500);
  const at=s=>p.locator(s).first(),btn=name=>p.locator('#drawer').getByRole('button',{name,exact:true});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(/^https?:/,r=>{errors.push(r.request().url());return r.abort()});
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}}));
  const shot=async label=>{
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,(paired?'paired-':'source-')+width+'-'+label+'.png')});
  };
  try{
    await p.goto(url+'#paragraph/p4/s10');await at('#sentence-s10.picked').waitFor();
    await p.evaluate(()=>document.fonts.ready);
    assert.equal(await p.locator('#para-p4 .source-link').count(),3);
    assert.doesNotMatch(await at('#para-p4').innerText(),/\\(?:c)?ref|tab:|fig:/);
    await shot('links');
    const link=at('#sentence-s10 .source-link');
    await link.press('Enter');
    const area=at('#snapshot');
    if(paired){
      await area.locator('img').waitFor();await shot('page');
      await btn('Zoom in').click();await btn('Fit width').click();
      await btn('Fit page').click();await btn('Go to caption').click();
      assert.doesNotMatch(await btn('Read in context').getAttribute('title'),/\\(?:c)?ref|tab:/);
      await btn('Ask about Table 1').click();
      await p.getByLabel('Question',{exact:true}).fill('Which scores are reported?');
      await at('.compose .send').click();await p.waitForFunction(()=>window.copied?.includes('INPUT'));
      const direct=await p.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n')[1]));
      assert.equal(direct.target.table.rows[1][2],'$8.1$');
      assert.equal(direct.target.primary,'s10');
      assert.doesNotMatch(JSON.stringify(direct),/image\/png|iVBORw0K|results\.tex|never-read/);
      await p.locator('.handoff').getByText('Cancel',{exact:true}).click();
      await p.getByLabel('Question',{exact:true}).fill('');
      await p.keyboard.press('Escape');await p.evaluate(()=>window.copied='');
      await link.click();
      await btn('Read TeX table').click();
      assert.match(await at('.attribution').textContent(),/results\.tex, line/);
    }
    await area.locator('table').waitFor();await shot('table');
    assert.equal(await area.locator('tr').count(),3);
    assert.equal(await area.locator('tr').nth(1).locator('annotation').first().textContent(),'8.1');
    assert.equal(await area.locator('tr').nth(2).locator('td').last().innerText(),'64%');
    assert.ok(await area.evaluate(a=>a.closest('#inside').scrollWidth<=a.closest('#inside').clientWidth+1));
    if(audit)await audit.audit(p,'TeX table '+width);
    await btn('Read in context').click();await at('#sentence-s10.picked').waitFor();
    await at('#lookup').click();
    const field=at('#inside input'),matches=p.locator('.find-list .choice');
    await field.fill('81%');await matches.filter({hasText:'Row 2 / Column 4'}).waitFor();
    await field.fill('8.1');
    assert.equal(await matches.filter({hasText:'Row 2 / Column'}).count(),2);
    await matches.filter({hasText:'Row 2 / Column 3'}).click();
    assert.match(await at('.selected-value').textContent(),/Row 2 \/ Column 3/);
    await at('.cell-hit button').press('ArrowLeft');
    await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowRight');
    assert.equal(await area.locator('button:focus').innerText(),'64%');
    await btn('Read in context').click();await at('#sentence-s9.picked').waitFor();
    if(paired){
      await at('.image-hit').press('Enter');
      await p.getByText(/Choose the figure or table/).waitFor();
      await shot('page-choice');assert.equal(await p.locator('#inside .thumb').count(),2);
      await p.locator('#inside .thumb').filter({hasText:'Figure 1'}).press('Enter');
      await btn('Ask about Figure 1').waitFor();
      assert.match(await btn('Read in context').getAttribute('title'),/S10/);
      await btn('Zoom in').click();
      assert.ok(await area.evaluate(el=>Math.abs(2*el.scrollLeft+el.clientWidth-el.scrollWidth)<3),
        'Centre button zoom on the figure, even when its caption starts farther right');
      assert.ok(await area.evaluate(el=>Math.abs(el.scrollWidth-2*el.clientWidth)<3),
        'Button zoom should keep the central half of a figure in view on narrow screens');
      await shot('figure-zoom');
      await btn('Fit width').click();
    }else{
      await p.locator('#sentence-s10 .source-link').last().press('Enter');
      await p.getByText(/Only the caption/).waitFor();
      assert.equal(await area.locator('img').count(),0);await shot('caption');
    }
    await btn('Figures').click();await at('.thumb').waitFor();
    await p.locator('#inside .fig-filter').filter({hasText:'Tables'}).click();await shot('gallery');
    await at('#inside .thumb').press('Enter');
    if(paired)await btn('Read TeX table').click();
    await area.locator('table').waitFor();
    await btn('Read in context').click();await at('#sentence-s9.picked').waitFor();
    await link.click();
    if(paired)await btn('Read TeX table').click();
    const value=area.locator('tr').nth(1).locator('button').nth(1);
    await value.press('Space');await shot('value');
    assert.match(await at('.selected-value').textContent(),/Row 2 \/ Column 2/);
    await value.press('ArrowDown');
    assert.equal(await area.locator('button:focus annotation').textContent(),'6.4');
    if(paired){
      await btn('Show image').click();
      await area.locator('img').waitFor();
      await btn('Zoom in').click();await btn('Fit width').click();
      await btn('Fit page').click();await btn('Go to caption').click();
      assert.match(await at('.selected-value').textContent(),/Row 2 \/ Column 2/);
    }
    await btn('Note on value').click();
    await p.getByLabel('Note text').fill('Check whether the scores are means.');
    await p.getByRole('button',{name:'Save note',exact:true}).click();await at('.note-row').waitFor();
    if(paired&&width>1000){
      const search=p.getByLabel('Search notes and highlights in this paper');
      await search.fill('Table 1');await at('.note-row').waitFor();
      await p.locator('.book-foot').getByRole('button',{name:'Export'}).click();
      const saved=p.waitForEvent('download');
      await btn('Markdown').click();
      const md=fs.readFileSync(await (await saved).path(),'utf8');
      assert.match(md,/Table 1\s+\/\s+¶4, sentence 2/);
      assert.match(md,/Row 2 \/ Column 2/);
      await p.keyboard.press('Escape');await search.fill('');
    }
    await p.reload();await at('.note-row .notebook-source').press('Enter');
    await area.locator('table').waitFor();
    assert.equal(await area.locator('.cell-hit annotation').textContent(),'8.1');
    assert.match(await at('.selected-value').textContent(),/Row 2 \/ Column 2/);
    await btn('Ask about value').click();
    await p.getByLabel('Question',{exact:true}).fill('Which group had the higher score?');
    await at('.compose .send').click();await p.waitForFunction(()=>window.copied?.includes('INPUT'));
    const data=await p.evaluate(()=>JSON.parse(window.copied.split('\nINPUT\n')[1]));
    assert.equal(data.target.primary,'s10');
    assert.equal(data.target.table.rows[1][1],'$8.1$');
    assert.equal(data.reader_excerpt,'Row 2 / Column 2\n$8.1$');
    assert.doesNotMatch(JSON.stringify(data),/results\.tex|never-read/);
    assert.deepEqual(errors,[]);
  }finally{await p.context().close()}
}
async function test(){
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pl-source-'));
  let browser;
  try{
    const url=build(temp);
    browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
      ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
    for(const size of [[1240,820],[820,645],[390,700],[320,520]])await run(browser,url,...size);
    for(const size of [[1240,820],[600,375],[390,844],[320,520]])await run(browser,new URL('paired.html',url).href,...size);
    if(audit)audit.report();
    console.log('TeX cells, captions, gallery, note and selected question passed alone and with a simulated page.');
  }finally{if(browser)await browser.close();fs.rmSync(temp,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1});
