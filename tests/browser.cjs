/** Run the actual local library with a disposable home and synthetic provider. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline');
const {chromium,webkit}=require('playwright-core');
async function test(){
  const root=path.resolve(__dirname,'..'),python=process.env.PYTHON||'python3';
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'paper-logic-browser-')));
  const env={HOME:tmp,USERPROFILE:tmp,PATH:tmp+':'+process.env.PATH,LANG:'en_US.UTF-8',PYTHONDONTWRITEBYTECODE:'1'};
  const run=(...args)=>execFileSync(python,['-B',...args],{env,cwd:args[0]==='-c'?root:tmp,encoding:'utf8'});
  const example=path.join(tmp,'overleaf-example.zip');
  // Include a second real root. Do not guess or run the provider before selection.
  run('-c','import zipfile,pathlib,sys; sys.path[:0]=["tests","tools"]; from package import make,SAMPLE; make("overleaf-example",{s:"examples/manuscript/"+s for s in SAMPLE},pathlib.Path.home())');
  run('-c',String.raw`import zipfile,sys
with zipfile.ZipFile(sys.argv[1],"a") as z:
    z.writestr("empty.tex",r"\begin{document}\end{document}")
    z.writestr("extras/supplement.tex",r"\begin{document}Supplement.\end{document}")`,example);
  const mock=[
    '#!/usr/bin/env python3','import sys,json,pathlib,time','home=pathlib.Path.home()',
    'if sys.argv[1]=="login": print("Logged in using API key" if (home/"api-route").exists() else "Logged in using ChatGPT")',
    'elif sys.argv[1]=="debug":',
    '    name,title=("new-test","New model") if (home/"new-catalog").exists() else ("local-test","Example model")',
    '    print(json.dumps(dict(models=[dict(visibility="list",slug=name,display_name=title)])))',
    'elif sys.argv[1]=="exec":',
    '    assert sys.argv[sys.argv.index("--model")+1]=="local-test"',
    '    sys.path.insert(0,'+JSON.stringify(path.join(root,'tests'))+')',
    '    from test_generate import reply',
    '    data=json.loads(sys.stdin.read().split("\\nINPUT\\n")[-1])',
    '    schema=json.loads(pathlib.Path(sys.argv[sys.argv.index("--output-schema")+1]).read_text())',
    '    assert "paragraphs" in data',
    '    stage="flow" if "ideas" in data else "map"',
    '    with (home/"attempts").open("a") as f: f.write("x")',
    '    deadline=time.monotonic()+24',
    '    while (home/"pause").exists() and time.monotonic()<deadline: time.sleep(.04)',
    '    with (home/"calls").open("a") as f: f.write(stage+"\\n")',
    '    result=reply(data["paragraphs"])',
    '    fields=schema["properties"]',
    '    if stage=="map":',
    '        assert "checks" in fields and "paragraphs" not in fields',
    '        result["ideas"][0].pop("terms")',
    '        result.pop("paragraphs")',
    '        if "issues" not in fields: result.pop("issues")',
    '    else:',
    '        result=dict(paragraphs=result["paragraphs"])',
    '        for paragraph in result["paragraphs"]:',
    '            for line in paragraph["lines"]: line.pop("bridge");line.pop("bridgeLabel")',
    '    print(json.dumps(result))',
    'else: sys.exit(1)'
  ];
  fs.writeFileSync(path.join(tmp,'codex'),mock.join('\n')+'\n',{mode:0o700});
  fs.writeFileSync(path.join(tmp,'claude'),'#!/bin/sh\necho \'{"loggedIn":false}\'\n',{mode:0o700});
  const cli=path.join(root,'skills/paper-logic/scripts/paper.py');
  let child;
  const launch=async()=>{
    child=spawn(python,['-B',path.join(root,'reader.py'),'--no-open'],{env,stdio:['ignore','pipe','inherit']});
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
    await lines.next();return (await lines.next()).value;
  };
  const browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
  const errors=[];
  try{
    const context=await browser.newContext({viewport:{width:1120,height:824},reducedMotion:'reduce'});
    context.setDefaultTimeout(11000);
    await context.route(/^https?:/,r=>{
      if(new URL(r.request().url()).hostname==='127.0.0.1')return r.continue();
      errors.push('Unexpected external request');return r.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    const click=s=>page.locator(s).first().click();
    const wait=s=>page.locator(s).first().waitFor({state:'visible'});
    const shelf=async()=>{
      await page.locator('#list:visible, #browse:visible').first().waitFor();
      if(await page.isVisible('#browse'))await click('#browse');
      await wait('#list');
    };
    const choose=async file=>{
      if(!await page.isVisible('#choose-file'))await click('#file');
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('#choose-file')]);
      await picker.setFiles(file);
    };
    const url=await launch();
    assert.ok(url?.startsWith('http://127.0.0.1:'));
    const hasTab=()=>run('-c','import reader,library;print(reader.current(library.settings().parent/"browser.json")["active"])').trim()==='True';
    const expectTab=async open=>{
      for(let tries=0;tries<12;tries++){
        if(hasTab()===open)return;
        await new Promise(r=>setTimeout(r,120));
      }
      assert.fail(open?'Relaunch missed the open tab':'Relaunch did not detect a closed tab');
    };
    await expectTab(false);
    assert.ok(run(path.join(root,'reader.py'),'--no-open').trim().endsWith(url),'Second launch should reuse the server');
    assert.equal((await fetch(new URL(url).origin)).status,404);
    assert.equal((await fetch(url+'request',{method:'POST',body:'{}'})).status,403);
    await page.goto(url);
    await expectTab(true);
    await click('#elsewhere');await wait('#folder-input:focus');
    await page.fill('#folder-input','relative name');await click('#folder-confirm');
    await page.locator('#folder-issue').filter({hasText:'full path'}).waitFor();
    await page.fill('#folder-input',example);await page.press('#folder-input','Enter');
    await page.locator('#folder-issue').filter({hasText:'points to a file'}).waitFor();
    assert.equal(await page.inputValue('#folder-input'),example);
    await page.keyboard.press('Escape');await wait('#elsewhere:focus');
    assert.equal(JSON.parse(run(cli,'library')).state,'setup');
    await click('#default');await wait('#recent');
    assert.equal(await page.title(),'Paper Logic');
    assert.ok(await page.isHidden('#channel'));
    await click('#settings');await click('#change');await wait('#folder-input:focus');
    await click('#folder-cancel');await wait('#change:focus');
    await click('#change');await wait('#folder-input:focus');
    await page.fill('#folder-input','"~/연습 서재"');
    await page.setViewportSize({width:320,height:568});
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'choose-folder.png')});
    await page.press('#folder-input','Enter');
    await page.waitForFunction(()=>document.getElementById('folderpath').textContent.endsWith('/연습 서재'));
    assert.equal(JSON.parse(run(cli,'library')).folder,path.join(tmp,'연습 서재'));
    await page.setViewportSize({width:1120,height:824});
    console.log('Folder selection, wrong path, file rejection, cancellation, Unicode and skill pickup passed.');
    await shelf();await wait('#demo');
    assert.ok(await page.locator('#sample-art').evaluate(async n=>{await n.decode();return n.naturalWidth>100}));
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'first.png')});
    await click('#demo');await wait('.digest-step');
    const sampleOrigin=new URL(page.url()).origin;
    assert.equal(await page.locator('#title').textContent(),'Inside MoCA4D');
    assert.equal(await page.locator('.digest-step').count(),5);
    assert.equal(await page.locator('#home').innerText(),'Paper Logic');
    await wait('#back-to-library');
    await click('#home');await wait('#recent');await shelf();await wait('#papers .row');
    const saved=run('-c','import sys;sys.path.insert(0,"macos");import engine;d,x=next(engine.library.inventory());print(engine.reading_id(d,x["source_id"]))').trim();
    assert.match(saved,/^[a-f0-9]{32}$/);
    // Start from an empty tab like the native browser action. Never pass the
    // library URL or another paper's address to the unprivileged reader.
    await page.goto('about:blank');
    await expectTab(false);
    await page.goto(url+'#saved/'+saved+'/review/issue:scope/s46');
    await wait('#sentence-s46.spotlight');
    await expectTab(true);
    assert.equal(new URL(page.url()).hash,'#review/issue:scope/s46');
    assert.equal(await page.evaluate(()=>document.referrer),'');
    assert.ok(await page.evaluate(()=>history.state.fromLibrary));
    await page.reload();await wait('#sentence-s46.spotlight');
    await click('#home');await shelf();await wait('#papers .row');
    assert.ok(page.url()===url&&context.pages().length===1);
    await page.goto('about:blank');
    await expectTab(false);
    await page.goto(url+'#saved/'+'a'.repeat(32)+'/map');
    await wait('#error');
    assert.match(await page.innerText('#error'),/reading moved/);
    assert.ok(page.url()===url);
    await shelf();await wait('#papers .row');
    console.log('Saved review opens at the exact evidence and returns to its library. Missing copies stay on the shelf.');
    assert.equal(JSON.parse(run(cli,'title','MoCA4D')).state,'missing');
    await choose(path.join(root,'examples/moca4d/report.html'));await wait('.digest-step');
    await click('#home');await shelf();await wait('#papers .row');
    assert.equal(await page.locator('#papers .row').count(),1);
    await choose(example);await wait('#choices');
    assert.equal(await page.textContent('#choices h2'),'Choose the main TeX file');
    assert.equal(await page.locator('#candidates .row').count(),3);
    await page.getByText('empty.tex',{exact:true}).click();
    await page.getByText(/No prose found/).waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.querySelector('strong')?.textContent),'empty.tex');
    assert.equal(await page.locator('#candidates .row').count(),3);
    assert.ok(!fs.existsSync(path.join(tmp,'calls')));
    await page.getByText('main.tex',{exact:true}).click();await wait('#runModel');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'filename');
    assert.match(await page.textContent('#origin'),/overleaf-example\.zip \/ main\.tex/);
    await page.keyboard.press('Enter');
    await page.focus('#analyse');
    await page.evaluate(()=>{
      const dataTransfer=new DataTransfer();
      for(const name of ['a.tex','b.tex'])dataTransfer.items.add(new File(['New draft.'],name));
      document.body.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
    });
    await wait('#error');assert.equal(await page.evaluate(()=>document.activeElement.id),'error');
    await page.keyboard.press('Enter');
    await click('#change-root');await wait('#choices');
    await page.getByText('main.tex',{exact:true}).click();await wait('#runModel');
    assert.equal(await page.isVisible('#missing-files'),false);
    await click('#coverage summary');
    assert.match(await page.textContent('#samples'),/Mean recall scores were 8.1/);
    assert.match(await page.textContent('#samples'),/The observed difference was therefore 1.7 points/);
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'complete.png')});
    await click('#coverage summary');
    await page.selectOption('#runModel','local-test');
    await page.locator('#analyse:not(:disabled)').waitFor();
    assert.equal(JSON.parse(run(cli,'models')).model,'local-test');
    assert.equal(fs.existsSync(path.join(tmp,'calls')),false);
    const title='Retrieval Practice and Delayed Recall';
    await click('#settings');await wait('#analysis-settings');await click('#analysis-settings summary');
    assert.ok(await page.isChecked('#checks'));
    for(const id of ['fullAnalysis','terms','readingOrder','readingLinks','transitions'])assert.ok(!await page.isChecked('#'+id));
    await click('#close');
    await page.check('#run-review');
    // A reload must recover the active call, its cancellation and the result.
    const pause=path.join(tmp,'pause'),attempts=path.join(tmp,'attempts');
    const resume=async count=>{
      await click('#analyse');
      if(count===1){
        await wait('#first-analysis');
        assert.ok(await page.isChecked('#map-first'));
        assert.ok(!fs.existsSync(attempts));
        await click('#scope-cancel');await wait('#analyse:focus');
        await click('#analyse');await wait('#first-analysis');await click('#scope-start');
      }
      for(let i=0;i<140&&(!fs.existsSync(attempts)||fs.statSync(attempts).size<count);i++)await page.waitForTimeout(50);
      assert.equal(fs.readFileSync(attempts,'utf8'),'x'.repeat(count));
      await page.reload();
      await wait('#cancel');
      await page.waitForFunction(()=>document.querySelector('#phase').textContent.includes('Tracing claims'));
      assert.equal(await page.textContent('#working-title'),title);
      assert.match(await page.textContent('#working-source'),/main\.tex.*Codex.*local-test/);
    };
    fs.writeFileSync(pause,'');
    await resume(1);
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'reconnect.png')});
    await click('#cancel');
    await page.locator('#phase').filter({hasText:'Analysis stopped'}).waitFor();
    assert.ok(!fs.existsSync(path.join(tmp,'calls')));
    await click('#work-home');await wait('#recent');
    const draftRow=page.locator('#recent .home-paper').filter({hasText:title});
    assert.match(await draftRow.innerText(),/Analysis paused/);
    await draftRow.click();await wait('#runModel');
    assert.equal(await page.innerText('#analyse'),'Create map');
    await page.check('#run-review');
    await resume(2);
    const address=new URL(url);
    await fetch(url+'request',{method:'POST',headers:{Origin:address.origin,'X-Paper-Logic':'1','X-Paper-Job':'stale'},
      body:JSON.stringify({op:'cancel'})});
    fs.unlinkSync(pause);await wait('.digest-step');
    assert.equal(fs.readFileSync(attempts,'utf8'),'xx');
    assert.equal(fs.readFileSync(path.join(tmp,'calls'),'utf8'),'map\n');
    await click('#home');await wait('#recent .home-row .plain');
    await click('#recent .home-row .plain');await wait('#runModel');
    assert.ok(await page.isVisible('#read-existing'));
    await click('#analyse');await wait('.digest-step');
    assert.equal(fs.readFileSync(path.join(tmp,'calls'),'utf8'),'map\nflow\n');
    const report=JSON.parse(run(cli,'title',title));
    assert.equal(report.state,'ready');
    run(cli,'notes',report.report,'--sentence','s1','--add','A note from the skill');
    await click('#home');await shelf();await wait('#papers .row');
    await page.fill('#title','Inside MoCA4D');
    await click('#submit');await wait('.digest-step');
    assert.equal(new URL(page.url()).origin,sampleOrigin,'Model selection replaced an active server');
    await page.focus('[name=question]');
    await page.waitForFunction(()=>document.querySelector('.provider')?.value==='codex:local-test');
    assert.equal(await page.getAttribute('.provider','title'),'Codex / Example model');
    // A changed account must never silently switch billing in an open reader.
    fs.writeFileSync(path.join(tmp,'api-route'),'');
    const draft='How did the ablation isolate the camera motion?';
    await page.fill('[name=question]',draft);
    await page.press('[name=question]','Enter');
    await page.locator('.chat-status').filter({hasText:/Could not verify/}).waitFor();
    assert.equal(await page.inputValue('[name=question]'),draft);
    assert.equal(fs.readFileSync(path.join(tmp,'calls'),'utf8'),'map\nflow\n');
    fs.unlinkSync(path.join(tmp,'api-route'));
    fs.writeFileSync(path.join(tmp,'new-catalog'),'');
    run(cli,'models','--set','new-test');
    await page.reload();await wait('.digest-step');
    assert.equal(new URL(page.url()).origin,sampleOrigin);
    await page.focus('[name=question]');
    await page.waitForFunction(()=>document.querySelector('.provider')?.value==='codex:new-test');
    assert.equal(await page.getAttribute('.provider','title'),'Codex / New model');
    assert.equal(await page.inputValue('[name=question]'),draft);
    assert.ok(await page.locator('.digest-step').first().isVisible(),'Restoring the same question should leave the overview open');
    await click('#home');await shelf();await wait('#papers .row');
    await page.fill('#title',title);
    await click('#submit');await wait('.digest-step');await click('#notes');
    await page.getByText('A note from the skill',{exact:true}).first().waitFor({state:'visible'});
    await require('./collections.cjs')(page,()=>JSON.parse(run(cli,'collection','list')));
    // Simulate a different browser origin with no per-tab settings after restart.
    await click('#settings');await page.uncheck('#public');
    await page.check('input[name=provider][value=claude]');
    await page.waitForFunction(()=>!savingChoices);
    await page.evaluate(()=>localStorage.clear());await page.goto('about:blank');
    await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGINT')});
    await page.goto(await launch());await wait('#recent');await click('#settings');
    await page.waitForSelector('input[name=provider][value=claude]:checked');
    assert.ok(!(await page.isChecked('#public')),'arXiv opt-out must survive a new port');
    await click('#close');await shelf();await page.fill('#title','A new private draft');
    assert.match(await page.textContent('#submit'),/Find locally/);
    await page.fill('#title','');
    await choose({name:'broken.zip',mimeType:'application/zip',buffer:Buffer.from('bad')});
    await wait('#error');assert.match(await page.textContent('#error'),/Export the full project/);
    const partial='\\title{Estimating motion}\\begin{document}\\section{Introduction}We track a moving ball.\\input{sections/method}\\input{sections/results}\\end{document}';
    await choose({name:'draft.tex',mimeType:'text/plain',buffer:Buffer.from(partial)});
    await wait('#missing-files');
    assert.match(await page.textContent('#missing-files'),/2 missing files.*method.*results/);
    assert.ok(await page.isVisible('#replace.primary'));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'filename');
    assert.ok(await page.isHidden('#error'));
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'partial.png')});
    await click('#back-library');await wait('#papers .row');
    assert.equal(await page.locator('#papers .row').count(),2);
    await choose({name:'appendix.tex',mimeType:'text/plain',buffer:Buffer.from('An isolated paragraph.')});
    await wait('#missing-files');assert.match(await page.textContent('#missing-files'),/section of a paper/);
    await click('#back-library');
    assert.equal(await page.locator('#papers .row').count(),2);
    assert.equal(fs.readFileSync(path.join(tmp,'calls'),'utf8'),'map\nflow\n');
    const first=page.locator('#papers .entry').first();
    const deleted=await first.locator('strong').innerText();
    await first.locator('.details').click();await click('#delete-paper');
    await wait('#trash-confirm');assert.ok((await page.textContent('#trash-title')).includes(deleted));
    assert.ok(await page.isVisible('#trash-cancel:focus'));
    await page.keyboard.press('Escape');assert.equal(await page.locator('#papers .row').count(),2);
    await click('#delete-paper');
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'delete.png')});
    await click('#trash-accept');await wait('#paper-status button');
    assert.equal(await page.locator('#papers .row').count(),1);
    await click('#paper-status button');await page.waitForSelector('#papers .entry:nth-child(2)');
    await first.locator('.details').click();await click('#delete-paper');await click('#trash-accept');
    await page.waitForFunction(()=>document.querySelectorAll('#papers .entry').length===1);
    await click('#home-button');await wait('#recent');
    assert.ok(!(await page.innerText('#recent')).includes(deleted));
    await click('#browse');await click('[data-scope=trash]');await wait('.restore-paper');
    await page.reload();await wait('.restore-paper');
    assert.equal(await first.locator('strong').innerText(),deleted);
    await page.fill('#title','Private query');await page.press('#title','Enter');await wait('#empty');
    assert.ok(await page.isHidden('#submit'));
    await page.fill('#title','');
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'trash.png')});
    await click('.restore-paper');await wait('#paper-status button');await click('#paper-status button');
    await wait('#papers button.row:focus');
    assert.equal(await page.locator('#papers .row').count(),2);
    assert.equal(context.pages().length,1);
    assert.deepEqual(errors,[]);
    console.log('Browser library, local sample, file import, model selection, analysis, skill notes and one-tab reopen passed.');
  }finally{
    await browser.close();
    child?.kill('SIGINT');
    for(const title of ['Inside MoCA4D','Retrieval Practice and Delayed Recall']){
      try{run(cli,'stop',title)}catch{}
    }
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
