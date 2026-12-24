/** Automated checks complement the manual tasks in docs/ux-evaluation.md. */
'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core'),axe=require('axe-core');
const examples=process.argv[2]||path.resolve(__dirname,'../examples');
const url=(sample,hash)=>pathToFileURL(path.resolve(examples,sample,'report.html')).href+'#'+hash;
const reply=require('../examples/demo/reply.json');
const manual=new Set(),failures=[];
let count=0;

async function audit(page,label){
  await settle(page);
  if(!await page.evaluate(()=>!!window.axe))await page.evaluate(axe.source);
  const result=await page.evaluate(async()=>{
    const {violations,incomplete}=await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
      resultTypes:['violations','incomplete']});
    return {violations:violations.map(v=>[v.id,...v.nodes.slice(0,4).map(n=>n.target.join(' '))]),
      manual:incomplete.map(v=>v.id)};
  });
  count++;
  for(const id of result.manual)manual.add(id);
  for(const issue of result.violations)failures.push([label,...issue]);
}
function report(){
  console.log('axe '+axe.version+' tested '+count+' states. Check manually:',[...manual].join(', ')||'see trial guide');
  assert.deepEqual(failures,[]);
}
module.exports={audit,report};

async function settle(page){
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });
}
async function open(page,hash,sample='moca4d'){
  if(page.url().startsWith('file:'))await page.evaluate(()=>{localStorage.clear();sessionStorage.clear()});
  await page.goto('about:blank');
  await page.goto(url(sample,hash));
  await settle(page);
}
async function keyboard(page,width,height){
  await page.setViewportSize({width,height});
  await open(page,'map');
  const key=k=>page.keyboard.press(k);
  async function visible(selector){
    await settle(page);
    const shown=await page.evaluate(sel=>{
      const node=document.activeElement,rect=node.getBoundingClientRect();
      return node.matches(sel)&&node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
    },selector);
    assert.ok(shown,width+'x'+height+' lost visible focus on '+selector);
  }
  for(const target of ['#skip-text','#skip-notes','#skip-ask']){await key('Tab');await visible(target)}
  await key('Enter');await visible('[name=question]');
  if(height===256){
    assert.ok(await page.locator('#page').evaluate(n=>n.inert||n.clientHeight>=36));
    await page.locator('#skip-text').press('Enter');await visible('#page');
    assert.ok(await page.locator('#page').evaluate(n=>!n.inert&&n.clientHeight>70));
    await page.locator('#skip-ask').press('Enter');await visible('[name=question]');
  }
  await page.keyboard.type('What qualifies the claim?');
  for(let n=0;n<16&&!await page.locator('.ask-resize:focus').count();n++)await key('Shift+Tab');
  await visible('.ask-resize');
  for(const k of ['ArrowUp','End','Home','Space','Tab','Escape'])await key(k);
  await visible('.ask-resize');
  await key('Escape');await visible('#discuss');
  await open(page,'paragraph/p14/s44');
  const body=await page.locator('#reader #page').boundingBox();
  assert.ok(body.height>=80,'Manuscript hidden at '+width+'x'+height);
  const exhibit='#sentence-s43 [aria-label="Open Table S3"]';
  await page.locator(exhibit).first().focus();
  await key('Enter');await page.locator('#drawer[open]').waitFor();
  await key('Escape');await visible(exhibit);
  await open(page,'notes');await page.locator('.add-note').press('Enter');
  await visible('[aria-label="Note text"]');
}
// Check focus and short count labels that automated audits could not resolve.
function contrast(fg,bg,min,tag){
  const luminance=x=>x.match(/[\d.]+/g).slice(0,3).map(v=>v/255)
    .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    .reduce((r,v,i)=>r+v*[.2126,.7152,.0722][i],.05);
  const a=luminance(fg),b=luminance(bg),value=Math.max(a/b,b/a);
  assert.ok(value>=min,tag+' contrast '+value.toFixed(3)+' against '+bg);
  return value.toFixed(2);
}
async function focusContrast(p){
  const ratio=async(selector,host=selector)=>{
    await p.keyboard.press('Tab');await p.locator(selector).first().focus();
    const [fg,bg,w]=await p.evaluate(s=>{
      const e=document.querySelector(s),v=getComputedStyle(e),b=getComputedStyle(e.closest('.net-root')||e);
      return [v.outlineColor,b.backgroundColor,parseFloat(v.outlineWidth)];
    },host);
    assert.ok(w>=2,selector+' lacks a clear focus outline');
    return contrast(fg,bg,3,selector);
  };
  await p.setViewportSize({width:1280,height:800});await open(p,'ask/s44');
  await ratio('[name="question"]','.chat-editor');
  await open(p,'network/motion3d/s9');
  for(const item of ['.net-node','.source-jump','.net-fold'])await ratio('.net-root '+item);
  const colors=['gold','sage','sky','lilac','orange','rose','teal','slate'];
  for(const ink of colors){
    await open(p,'paragraph/p14/s44');
    for(const [a,b]of [[3,9],[10,15]]){
      await p.locator('#sentence-s46').evaluate((s,[a,b])=>{
        const t=[...s.childNodes].find(x=>x.nodeType===3&&x.length>=b),r=new Range();
        r.setStart(t,a);r.setEnd(t,b);getSelection().removeAllRanges();getSelection().addRange(r);
      },[a,b]);
      await p.locator('#selection-actions [data-ink='+ink+']').click();
    }
    const pin=p.locator('.annotation-pin[data-at=s46]').filter({hasText:'2'});
    const [f,b]=await pin.evaluate(el=>{const v=getComputedStyle(el);return [v.color,v.backgroundColor]});
    contrast(f,b,4.5,ink+' count');
    if(ink==='sky'){
      await pin.click();
      await p.emulateMedia({forcedColors:'active',colorScheme:'dark'});
      if(await p.evaluate(()=>matchMedia('(forced-colors:active)').matches)){
        const groups=await p.locator('.annotation-card .ink-options').evaluateAll(opts=>opts.map(group=>
          Array.from(group.querySelectorAll('.ink-choice'),o=>{
            const style=getComputedStyle(o,'::before');
            return {ink:o.dataset.ink,key:style.content,fg:style.color,bg:style.backgroundColor};
          })));
        assert.equal(groups.length,2);
        for(const swatches of groups){
          assert.deepEqual(swatches.map(s=>s.ink),colors);
          assert.equal(new Set(swatches.map(s=>s.key)).size,colors.length,'Identical highlight swatches');
          for(const s of swatches){
            assert.match(s.key,/^"[A-Z]+"$/,'Missing forced-color key for '+s.ink);
            contrast(s.fg,s.bg,4.5,s.ink+' swatch key');
          }
        }
      }
      await p.emulateMedia({forcedColors:'none',colorScheme:'light'});
    }
  }
  await p.setViewportSize({width:320,height:256});await open(p,'ask/s44');
  await p.fill('[name=question]','What does the source say?');
  assert.ok(await p.locator('#page').evaluate(e=>e.inert||e.clientHeight>=36));
  await p.locator('#back-to-place').press('Enter');
  await p.waitForFunction(()=>{
    const p=document.querySelector('#page'),b=p.getBoundingClientRect(),r=document.getElementById('sentence-s44').getBoundingClientRect();
    return document.activeElement===p&&!p.inert&&r.bottom>b.top&&r.top<b.bottom;
  });
  assert.equal(await p.inputValue('[name=question]'),'What does the source say?');
}

async function main(){
  const browser=await chromium.launch({chromiumSandbox:true,
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'})});
  const errors=[];
  try{
    const ctx=await browser.newContext({offline:true,reducedMotion:'reduce'});
    await ctx.route(/^https?:/,r=>{errors.push('Network request');return r.abort()});
    await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}}));
    const p=await ctx.newPage();p.setDefaultTimeout(4600);
    p.on('pageerror',e=>errors.push(e.message));
    const common=['map','paragraph/p14/s44','ask/s44','notes','table/S3','review'];
    for(const [width,height] of [[1280,800],[640,400],[320,640]]){
      await p.setViewportSize({width,height});
      for(const hash of [...common,...(width===1280?['galaxy','precise','network/motion3d/s9']:[])]){
        await open(p,hash);await audit(p,width+' '+hash);
        if(hash==='map'){
          await p.click('#highlighter');await audit(p,width+' continuous highlighter');
          await p.keyboard.press('Escape');assert.ok(await p.locator('#highlighter').isVisible());
        }
        if(hash==='notes'){await p.click('.add-note');await audit(p,width+' editor')}
        if(hash==='table/S3'){
          await p.getByRole('button',{name:'Read data'}).click();
          await p.keyboard.press('ArrowRight');await p.keyboard.press('Space');
          assert.equal(await p.locator('.cell-hit button').textContent(),'365.33 → 298.62');
          await audit(p,width+' selected table value');
          await p.getByRole('button',{name:'Show image'}).click();
          await audit(p,width+' image with selected value');
        }
      }
      await open(p,'map');await p.click('#lookup');await p.fill('#inside input','Table S3');
      await audit(p,width+' search');
      await open(p,'ask/s12','demo');
      await p.fill('[name=question]','Which result limits the claim?');
      await p.locator('.focus-line .quiet-action[aria-pressed]').first().click();
      await audit(p,width+' compare');
      await p.click('#sentence-s6');await p.click('.compose .send');
      await audit(p,width+' paste');
      await p.getByLabel('Paste reply',{exact:true}).fill(JSON.stringify(reply));
      await p.click('.handoff .send');await p.locator('.answer-link').first().waitFor();
      await audit(p,width+' reply');
      await p.click('.show-quotes');
      await audit(p,width+' original passages');
      await p.click('.show-quotes');
      await p.click('.preview-question');await p.click('.sharing .include-earlier');
      await p.locator('.sharing details summary').first().click();
      await audit(p,width+' source preview');await p.keyboard.press('Escape');
      await p.click('.open-codex');await audit(p,width+' handoff');await p.keyboard.press('Escape');
      await p.click('.save-turn');await p.click('.book-save');await p.locator('.note-source-link').first().waitFor();
      await audit(p,width+' saved');
    }
    report();
    await focusContrast(p);
    for(const size of [[1280,800],[640,400],[640,360],[320,640],[320,256]])await keyboard(p,...size);
    assert.deepEqual(errors,[]);assert.equal(ctx.pages().length,1);
    console.log('Keyboard resizing, visible focus and return paths passed at five sizes.');
  }finally{await browser.close()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
