/** Synthetic entries check scoring. These are never counted as human trials. */
'use strict';
const path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');
(async()=>{
  const browser=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  const p=await browser.newPage(),errors=[];
  p.setDefaultTimeout(4500);
  await p.route(/^https?:/,r=>{errors.push('Network');return r.abort()});
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  try{
    await p.goto(pathToFileURL(path.resolve(__dirname,'../docs/reader-trial.html')).href);
    for(const width of [1280,800,683,500,390,320]){
      await p.setViewportSize({width,height:795});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await p.evaluate(()=>[...document.querySelectorAll('select')].every(x=>x.getBoundingClientRect().height>=44)));
      assert.ok(await p.evaluate(()=>{
        const [a,b]=['outcome','elapsed'].map(id=>document.getElementById(id).getBoundingClientRect());
        return Math.abs(a.top-b.top)<1||b.top>a.bottom;
      }));
      if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'study-'+width+'.png'),fullPage:true});
    }
    await p.selectOption('#mode',{label:'Reader trial'});
    assert.ok(await p.isDisabled('#action'));assert.ok(await p.isDisabled('#download'));
    await p.check('#consent');
    await p.fill('#build','Sample');
    for(let i=0;i<6;i++){
      if(i>0){
        await p.click('#next');
        assert.ok(await p.evaluate(()=>document.activeElement.id==='prompt'&&document.activeElement.getBoundingClientRect().top<innerHeight));
      }
      await p.selectOption('#outcome',{label:'Independent'});
      assert.equal(await p.innerText('#progress'),i+' of 6 independent');
      assert.match(await p.innerText('#result'),/first action/);
      await p.fill('#action','Choose the source');
      await p.fill('#observation','Example result\n# This stays plain text.');
    }
    assert.equal(await p.innerText('#progress'),'6 of 6 independent');
    assert.ok(await p.isDisabled('#mode'));
    await p.uncheck('#consent');assert.ok(await p.isDisabled('#download'));
    assert.match(await p.innerText('#result'),/permission/);await p.check('#consent');
    await p.check('#stop');await p.reload();
    assert.equal(await p.innerText('#progress'),'5 of 6 independent');
    assert.match(await p.innerText('#result'),/^Stop/);
    const file=p.waitForEvent('download');await p.click('#download');
    const download=await file,report=await fs.readFile(await download.path(),'utf8');
    assert.match(report,/Reader trial/);assert.match(report,/Decide \/ Stop/);
    assert.match(report,/\n    # This stays plain/);await download.delete();
    await p.click('#discard');await p.selectOption('#product',{label:'Another product'});
    assert.ok(await p.isVisible('#scenario'));assert.equal(await p.inputValue('#observation'),'');
    await p.selectOption('#outcome',{label:'Needed a hint'});
    await p.fill('#action','Keyboard');await p.fill('#observation','Needed help.');
    assert.match(await p.innerText('#result'),/fresh reader/);
    await p.selectOption('#outcome',{label:'Blocked or incorrect'});
    assert.match(await p.innerText('#result'),/^Stop/);await p.click('#discard');
    assert.equal(await p.inputValue('#mode'),'Developer walkthrough');
    assert.equal(await p.inputValue('#product'),'Paper Logic Preview');
    assert.equal(await p.innerText('#progress'),'0 of 6 independent');
    await p.evaluate(()=>{Object.defineProperty(window,'sessionStorage',{get(){throw Error('disabled')}})});
    await p.fill('#action','Study run');
    assert.match(await p.innerText('#storage'),/unavailable/);assert.ok(await p.isEnabled('#download'));
    assert.deepEqual(errors,[]);assert.equal(p.context().pages().length,1);
    console.log('Offline observer test passed for consent, evidence, stop conditions, export, reset and a second product.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
