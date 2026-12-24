/** Run real library and reader endpoints with disposable CLIs and no network. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn,execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline');
const {chromium}=require('playwright-core');
const stable=process.env.PL_STABLE_CHECK==='1';
const profile=stable?'Stable':'Connected Preview';
const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pl-connected-')));
const root=path.resolve(__dirname,'..');
const file=name=>path.join(home,name);
const env={HOME:home,USERPROFILE:home,PATH:home+':'+process.env.PATH,LANG:'en_US.UTF-8',PYTHONDONTWRITEBYTECODE:'1'};
if(!stable)env.PAPER_LOGIC_PREVIEW='1';
const python=process.env.PYTHON||'python3';
const run=code=>execFileSync(python,['-I','-S','-B','-c','import sys;sys.path[:0]=["tests","tools","macos"];'+code],{env,cwd:root,encoding:'utf8'});
const toggle=(name,on)=>on?fs.writeFileSync(file(name),''):fs.rmSync(file(name),{force:true});
const calls=()=>fs.existsSync(file('calls'))?fs.readFileSync(file('calls'),'utf8'):'';
const mock=[
'#!/usr/bin/env python3',
'import json,sys,pathlib,time',
'h=pathlib.Path.home()',
'if sys.argv[1]=="login":',
'    if (h/"signed-out").exists(): print("Not logged in");sys.exit(1)',
'    print("Logged in using ChatGPT")',
'elif sys.argv[1]=="debug": print(json.dumps({"models":[{"visibility":"list","slug":"local-example","display_name":"Example model"}]}))',
'elif sys.argv[1]=="exec":',
'    sys.path.insert(0,'+JSON.stringify(path.join(root,'tests'))+')',
'    from test_generate import reply',
'    body=json.loads(sys.stdin.read().split("\\nINPUT\\n")[-1])',
'    schema=json.loads(pathlib.Path(sys.argv[sys.argv.index("--output-schema")+1]).read_text())',
'    assert "issue" not in body',
'    stage="flow" if "ideas" in body else "map" if "paragraphs" in body else "question"',
'    with (h/"calls").open("a") as f:f.write(stage+"\\n")',
'    until=time.monotonic()+100',
'    while (h/("pause-"+stage)).exists() and time.monotonic()<until:time.sleep(.05)',
'    if stage=="question":',
'        assert body["reader_excerpt"]=="class compared" and any(p["sid"]=="s1" for p in body["passages"])',
'        print(json.dumps(dict(answer="The class compared two study methods.",links=[dict(sid="s1",relation="states",quote="two study methods",why="The first sentence introduces the comparison.")])));sys.exit()',
'    result=reply(body["paragraphs"])',
'    if stage=="map":',
'        assert "issues" not in schema["properties"] and "checks" in schema["properties"]',
'        assert "terms" not in schema["properties"]["ideas"]["items"]["properties"]',
'        assert "readingLinks" not in schema["properties"]',
'        result["ideas"][0].pop("terms");result.pop("issues");result.pop("paragraphs")',
'    else:',
'        ps=result["paragraphs"];result=dict(paragraphs=ps)',
'        fields=schema["properties"]["paragraphs"]["items"]["properties"]',
'        assert "structure" not in fields and "bridge" not in fields["lines"]["items"]["properties"]',
'        for p in ps:',
'            for l in p["lines"]:l.pop("bridge");l.pop("bridgeLabel")',
'        ps[1].update(basis="citation",cites=["karpicke2011"])',
'        ps[1]["lines"][0]["main"]=False;ps[1]["lines"][1]["main"]=True',
'    print(json.dumps(result))',
'else: raise ValueError("Unexpected call")'
].join('\n');
async function main(){
  const errors=[];let server,browser,page;
  try{
    fs.writeFileSync(file('codex'),mock,{mode:0o700});
    fs.writeFileSync(file('claude'),'#!/bin/sh\necho \'{"loggedIn":false}\'\n',{mode:0o700});
    run([
      'import lab,library,pathlib,package',
      'h=pathlib.Path.home()',
      'folder=h/"reading room"',
      'assert library.settings().is_relative_to(h)',
      stable?'library.configure(folder)':'lab.preview(folder)',
      'assert library.location()==folder',
      'lab.seed(lab.ROOT/"examples/moca4d/report.html")',
      'package.make("overleaf-example",{s:"examples/manuscript/"+s for s in package.SAMPLE},h)'
    ].join(';'));
    server=spawn(python,['-I','-B','-S','reader.py','--no-open'],{env,cwd:root,stdio:['ignore','pipe','inherit']});
    const lines=createInterface({input:server.stdout})[Symbol.asyncIterator]();
    await lines.next();const url=(await lines.next()).value;
    browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
    const ctx=await browser.newContext({viewport:{width:1340,height:835},deviceScaleFactor:2,reducedMotion:'reduce'});
    await ctx.route(/^https?:/,r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
    page=await ctx.newPage();
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    const snap=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')})};
    const click=s=>page.locator(s).first().click();
    const wait=s=>page.locator(s).first().waitFor({state:'visible'});
    const poll=async text=>{for(let i=0;i<120&&!calls().includes(text);i++)await page.waitForTimeout(50);assert.ok(calls().includes(text))};
    await page.goto(url);await wait('#recent .home-paper');await snap('preview-home');
    await click('#settings');await wait('#model');assert.ok(await page.isChecked('#checks'));
    for(const id of ['terms','fullAnalysis','readingOrder','readingLinks','transitions'])assert.ok(!await page.isChecked('#'+id));
    await snap('preview-settings');
    const optional=page.locator('#analysis-settings summary');
    for(const [width,symbol] of [[1340,'\ue3d4'],[390,'\ue32a']]){
      await page.setViewportSize({width,height:835});
      const disclosure=await optional.evaluate(el=>{
        const style=getComputedStyle(el),mark=getComputedStyle(el,'::after');
        return [style.display,style.listStyleType,style.justifyContent,mark.content,el.scrollWidth<=el.clientWidth+1];
      });
      assert.deepEqual(disclosure,['flex','none','space-between','"'+symbol+'"',true]);
      await optional.press('Enter');
      assert.equal(await page.isVisible('#terms'),width===1340);
    }
    await page.setViewportSize({width:1340,height:835});
    await click('#close');await click('#file');
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('#choose-file')]);
    await picker.setFiles(file('overleaf-example.zip'));await wait('#runModel');await snap('preview-plan');
    toggle('pause-map',true);await click('#analyse');await wait('#first-analysis');await snap('preview-choices');
    assert.equal(calls(),'');await click('#scope-start');await poll('map');await wait('#work-p1');await snap('preview-progress');
    const progressPlace=await page.evaluate(()=>{
      const pane=document.querySelector('#work-paper'),p=document.querySelector('#work-p3');
      const box=p.getBoundingClientRect();
      pane.scrollTop+=box.top+0.4*box.height-pane.getBoundingClientRect().top-32;
      return box.width;
    });
    await page.waitForFunction(()=>work.position===3);
    const sameProgressPlace=()=>page.waitForFunction(()=>{
      const pane=document.querySelector('#work-paper').getBoundingClientRect();
      const box=document.querySelector('#work-p3').getBoundingClientRect();
      return Math.abs(box.top+0.4*box.height-pane.top-32)<3;
    });
    await click('#settings');await wait('#preferences');await snap('preview-settings-busy');
    await page.setViewportSize({width:2000,height:835});await sameProgressPlace();
    assert.ok(await page.locator('#work-p3').evaluate(p=>p.getBoundingClientRect().width)>progressPlace+200);
    assert.ok(await page.isDisabled('#change'));await page.selectOption('#model','local-example');await wait('#model:not(:disabled)');
    await page.selectOption('#model','');await wait('#model:not(:disabled)');await click('#close');
    await click('#home-button');await wait('#task-switch');
    await page.setViewportSize({width:900,height:835});await click('#task-switch');await sameProgressPlace();
    await page.setViewportSize({width:1340,height:835});await sameProgressPlace();
    await page.reload();await wait('#work-p1');await click('#home-button');await wait('#recent');await wait('#task-switch');await snap('preview-home-busy');
    await click('#shelf-link');await wait('#papers .row');await page.locator('#papers .row').filter({hasText:'MoCA4D'}).first().click();
    await wait('.digest-step');await wait('#home');await snap('preview-other');
    await click('#home');await wait('#task-switch');await click('#task-switch');await wait('#work-p1');
    assert.equal(calls(),'map\n');toggle('pause-map',false);await wait('.digest-step');
    await snap('preview-map');await click('#home');await wait('#recent .home-row .plain');await snap('preview-extend');
    await click('#recent .home-row .plain');await wait('#runModel');toggle('pause-flow',true);
    await click('#analyse');await poll('flow');await wait('#saved-ideas');await snap('preview-detail');
    await click('#home-button');await wait('#task-switch');toggle('pause-flow',false);
    await page.waitForFunction(()=>document.getElementById('task-switch')?.textContent==='Reading ready');
    assert.equal(calls(),'map\nflow\n');await snap('preview-ready');
    await click('#recent .home-paper');await wait('.digest-step');await snap('preview-done');
    await click('#review');await wait('#author');await snap('preview-citations');
    assert.match(await page.innerText('#author'),/Citation needs review/i);
    // A fresh PDF goes through the real extractor, background job and reader.
    // Only the provider is a local test double.
    if(process.platform==='darwin'||run('import shutil;print(int(all(map(shutil.which,["pdftotext","pdftoppm"]))))').trim()==='1'){
      run('import printed_fixture,pathlib;printed_fixture.write_pdf(pathlib.Path.home()/"Study Methods.pdf")');
      await click('#home');await wait('#recent');await click('#file');
      const [pdf]=await Promise.all([page.waitForEvent('filechooser'),click('#choose-file')]);
      await pdf.setFiles(file('Study Methods.pdf'));await wait('#runModel');
      toggle('pause-map',true);await click('#analyse');await page.locator('#work-p1').waitFor({state:'attached'});
      await wait('#work-copy .pdf-image[src]');await snap('printed-working');
      await click('#settings');await wait('#preferences');await click('#close');
      await click('#home-button');await wait('#task-switch');await click('#task-switch');
      await wait('#work-copy .pdf-image[src]');await click('.pdf-reflow');await wait('#work-p1');
      await page.reload();await wait('#work-p1');await wait('.pdf-reflow[aria-pressed=true]');
      await click('.pdf-original');await wait('#work-copy .pdf-image[src]');
      await click('.pdf-nav .pdf-fit');
      await click('.pdf-reflow');toggle('pause-map',false);await wait('#sentence-s1');
      await wait('.pdf-reflow[aria-pressed=true]');await wait('.pdf-original:enabled');
      await click('.pdf-original');await wait('#paper .pdf-image[src]');await snap('printed-saved');
      assert.equal(calls(),'map\nflow\nmap\n');
      await click('.digest-step[data-step="1"]');await wait('.pdf-word.picked[data-sid=s9]');
      await page.waitForFunction(()=>document.querySelector('.pdf-number').value==='2');
      await click('.pdf-word[data-sid=s10]');await wait('.paragraph-sheet');await snap('printed-linked');
      assert.equal(calls(),'map\nflow\nmap\n');
      await require('./printed.cjs')(page,click,wait,snap);
      assert.equal(calls(),'map\nflow\nmap\nquestion\n');
    }
    // In older libraries a checked map may exist without a finished report.
    // Recover it with both providers signed out, then reopen from the shelf.
    const before=calls();toggle('signed-out',true);
    run([
      'from test_preview_analysis import sample,response,DEFAULTS,generate,library,json',
      'doc,draft,rows=sample()',
      'folder=library.paper_folder(doc)',
      'assert not (folder/"report.html").exists()',
      '(folder/"source.json").write_text(json.dumps(doc))',
      'library.remember(folder,doc)',
      'generate.generate(doc,folder,"codex",None,lambda *a:None,response(draft,rows,[]),options=DEFAULTS,model="previous-model")',
      'key=generate.run_key("codex","previous-model")',
      '(folder/".analysis"/doc["source_id"]/(key+"-v1-2.json")).unlink()'
    ].join(';'));
    await page.goto(url);await wait('#recent .home-paper');
    const paused=page.locator('#recent .home-paper').filter({hasText:'Citation check'});
    await paused.click();await wait('#read-existing');await snap('saved-map');
    assert.equal(await page.innerText('#saved-heading'),'1 stage saved on this device');
    assert.ok(await page.isVisible('#read-existing.primary'));
    await click('#read-existing');await wait('.digest-step');
    await click('#home');await wait('#recent .home-paper');
    await paused.click();await wait('.digest-step');
    assert.equal(calls(),before);
    assert.deepEqual(errors,[]);
    assert.equal(ctx.pages().length,1);
    console.log(profile+' passed. Provider calls in the isolated fixture:',calls().trim().split('\n').join(', '));
  }catch(e){
    if(page){
      console.log('Calls',calls(),(await page.locator('body').innerText()).slice(0,620));
      if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'preview-error.png')});
    }
    throw e;
  }finally{
    if(browser)await browser.close();if(server)server.kill();
    fs.rmSync(home,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
