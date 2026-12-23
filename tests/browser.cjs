/** Run the actual local library with a disposable home and synthetic provider. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline');
const {chromium}=require('playwright-core');
async function test(){
  const root=path.resolve(__dirname,'..'),python=process.env.PYTHON||'python3';
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'paper-logic-browser-')));
  const env={...process.env,HOME:tmp,PAPER_LOGIC_HOME:'',PATH:tmp+':'+process.env.PATH,PYTHONDONTWRITEBYTECODE:'1'};
  const run=(...args)=>execFileSync(python,['-B',...args],{env,cwd:args[0]==='-c'?root:tmp,encoding:'utf8'});
  const example=path.join(tmp,'overleaf-example.zip');
  run('-c','import zipfile,pathlib,sys; sys.path[:0]=["tests","tools"]; from package import make,SAMPLE; make("overleaf-example",{s:"examples/manuscript/"+s for s in SAMPLE},pathlib.Path.home())');
  const mock=[
    '#!/usr/bin/env python3','import sys,json,pathlib','home=pathlib.Path.home()',
    'if sys.argv[1]=="login": print("Logged in using ChatGPT")',
    'elif sys.argv[1]=="debug": print(json.dumps(dict(models=[dict(visibility="list",slug="local-test",display_name="Example model")])))',
    'elif sys.argv[1]=="exec":',
    '    assert sys.argv[sys.argv.index("--model")+1]=="local-test"',
    '    sys.path.insert(0,'+JSON.stringify(path.join(root,'tests'))+')',
    '    from test_generate import reply',
    '    data=json.loads(sys.stdin.read().split("\\nINPUT\\n")[-1])',
    '    with (home/"calls").open("a") as f: f.write("analysis\\n")',
    '    print(json.dumps(reply(data["paragraphs"])))',
    'else: sys.exit(1)'
  ];
  fs.writeFileSync(path.join(tmp,'codex'),mock.join('\n')+'\n',{mode:0o700});
  fs.writeFileSync(path.join(tmp,'claude'),'#!/bin/sh\necho \'{"loggedIn":false}\'\n',{mode:0o700});
  const cli=path.join(root,'skills/paper-logic/scripts/paper.py');
  const child=spawn(python,['-B',path.join(root,'reader.py'),'--no-open'],{env,stdio:['ignore','pipe','inherit']});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const browser=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
  const errors=[];
  try{
    const context=await browser.newContext({viewport:{width:1120,height:824},reducedMotion:'reduce'});
    context.setDefaultTimeout(11000);
    await context.route(/^https?:/,r=>{
      if(new URL(r.request().url()).hostname==='127.0.0.1')return r.continue();
      errors.push('Unexpected external request');return r.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    const click=s=>page.locator(s).first().click();
    const wait=s=>page.locator(s).first().waitFor({state:'visible'});
    const choose=async file=>{
      const event=page.waitForEvent('filechooser');
      await click('#file');await (await event).setFiles(file);
    };
    await lines.next();
    const {value:url}=await lines.next();
    assert.ok(url?.startsWith('http://127.0.0.1:'));
    assert.ok(run(path.join(root,'reader.py'),'--no-open').trim().endsWith(url),'Second launch should reuse the server');
    assert.equal((await fetch(new URL(url).origin)).status,404);
    assert.equal((await fetch(url+'request',{method:'POST',body:'{}'})).status,403);
    await page.goto(url);
    await click('#default');await wait('#demo');
    await click('#demo');await wait('.digest-step');
    assert.equal(await page.locator('#title').textContent(),'Inside MoCA4D');
    assert.equal(await page.locator('.digest-step').count(),5);
    assert.equal(await page.locator('#home').innerText(),'Library');
    await click('#home');await wait('#papers .row');
    assert.equal(JSON.parse(run(cli,'title','MoCA4D')).state,'missing');
    await choose(path.join(root,'examples/moca4d/report.html'));await wait('.digest-step');
    await click('#home');await wait('#papers .row');
    assert.equal(await page.locator('#papers .row').count(),1);
    await choose(example);await wait('#runModel');
    await page.selectOption('#runModel','local-test');
    await page.locator('#analyse:not(:disabled)').waitFor();
    assert.equal(JSON.parse(run(cli,'models')).model,'local-test');
    assert.equal(fs.existsSync(path.join(tmp,'calls')),false);
    await click('#analyse');await wait('.digest-step');
    const title='Retrieval Practice and Delayed Recall';
    const report=JSON.parse(run(cli,'title',title));
    assert.equal(report.state,'ready');
    run(cli,'notes',report.report,'--sentence','s1','--add','A note from the skill');
    await click('#home');await wait('#papers .row');
    await page.fill('#title',title);
    await click('#submit');await wait('.digest-step');await click('#notes');
    await page.getByText('A note from the skill',{exact:true}).first().waitFor({state:'visible'});
    assert.equal(fs.readFileSync(path.join(tmp,'calls'),'utf8'),'analysis\n');
    assert.equal(context.pages().length,1);
    assert.deepEqual(errors,[]);
    console.log('Browser library, local sample, file import, model selection, analysis, skill notes and one-tab reopen passed.');
  }finally{
    await browser.close();
    child.kill('SIGINT');
    for(const title of ['Inside MoCA4D','Retrieval Practice and Delayed Recall']){
      try{run(cli,'stop',title)}catch{}
    }
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
