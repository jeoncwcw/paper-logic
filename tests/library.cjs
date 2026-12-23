'use strict';
/** Test the bundled local view with a recording bridge and no provider calls. */
const {chromium}=require('playwright-core');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const stage=fs.mkdtempSync(require('node:os').tmpdir()+'/paperlogic-ui-');
const root=path.resolve(__dirname,'..');
for(const file of ['library.html','library.css','library.js','icons.css','type.css']){
  const from=file.startsWith('library')?'macos':'skills/paper-logic/assets';
  fs.copyFileSync(path.join(root,from,file),path.join(stage,file));
}
const base={state:'configured',folder:'~/Documents/Paper Logic',items:[]};
const catalog={state:'accounts',providers:{codex:'connected',claude:'signedOut'},
  models:{'test-one':'Model One','test-two':'Model Two'},model:''};
const items=['Motion cues for monocular object tracking','Retrieval Practice and Delayed Recall','Learning representations from unlabeled videos'].map((title,i)=>({
  title,key:'papers/reading'+i,id:'item'+i,ready:i!==2,modified:new Date(2026,9,22-i).getTime(),notes:i===1?1:i===0?3:0
}));
async function main(){
 const browser=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
 const errors=[];
 try{
  for(const width of [1280,760]){
   const page=await browser.newPage({viewport:{width,height:width>1000?840:725}});
   page.setDefaultTimeout(4000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route(/^https?:/,r=>{errors.push('Unexpected network');r.abort()});
   await page.addInitScript(()=>{
     window.events=[];
     window.webkit={messageHandlers:{library:{postMessage(data){window.events.push(data)}}}};
   });
   await page.goto(pathToFileURL(path.join(stage,'library.html')).href);
   const receive=data=>page.evaluate(d=>window.receive(d),data);
   const last=()=>page.evaluate(()=>window.events.at(-1));
   const shot=async name=>{
     await page.evaluate(()=>document.fonts.ready);
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth),'No overflow');
     if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'-'+width+'.png')});
   };
   assert.equal((await last()).op,'library');
   await receive({state:'setup',suggested:base.folder});
   await shot('setup');await page.click('#elsewhere');assert.equal((await last()).op,'chooseFolder');
   await receive(base);await receive(catalog);
   await shot('empty');await page.click('#demo');assert.equal((await last()).demo,true);
   await receive({...base,items});
   await receive({...base,items,reopen:items[1].id});
   assert.deepEqual(await last(),{op:'read',key:items[1].key,id:items[1].id,recover:true,agent:'codex'});
   await receive({...base,items,reopen:items[2].id});
   assert.notEqual((await last()).id,items[2].id,'Do not generate a new review while recovering a reader');
   await receive({...base,items});
   await shot('shelf');await page.click('#provider');await receive(catalog);await shot('settings');
   await page.selectOption('#model','test-one');
   assert.deepEqual(await last(),{op:'model',model:'test-one'});
   await receive({...catalog,state:'model',model:'test-one'});
   await page.click('#close');
   assert.equal(await page.textContent('#service'),'Model One');
   await page.fill('#title','recall');
   assert.equal(await page.locator('.row').count(),1);
   await page.click('.row');
   assert.equal((await last()).id,'item1');
   await receive({event:'progress',label:'Tracing claims and evidence',step:1,count:3});
   await page.click('#cancel');assert.equal((await last()).op,'cancel');await receive({state:'cancelled'});
   await page.fill('#title','Test Title');await page.uncheck('#public');await page.click('#submit');
   assert.equal((await last()).public,false);
   await receive({state:'choose',candidates:[{title:'<em>not HTML</em>',arxiv:'2301.01234v1',authors:['Sample'],year:'2023'}]});
   assert.equal(await page.locator('#choices em').count(),0);
   await page.click('#candidates .row');assert.equal((await last()).arxiv,'2301.01234v1');
   await receive({state:'verify',arxiv:'2301.01234v1',title:'Study',file:'/tmp/Example.pdf'});
   await page.click('#inspect');assert.equal((await last()).op,'inspect');
   await page.click('#analyse');assert.equal((await last()).arxiv,'2301.01234v1');
   await receive({state:'error',message:'Choose another paper.'});
   await receive({event:'file',file:'/tmp/Example Paper.pdf'});
   assert.equal((await last()).file,'/tmp/Example Paper.pdf');
   assert.equal((await last()).analyze,undefined);
   await receive({state:'confirm',id:'item4',title:'Example paper',paragraphs:9,key:'papers/Example paper'});
   assert.ok(await page.isHidden('#list'));
   assert.equal(await page.inputValue('#title'),'');
   assert.equal(await page.inputValue('#runModel'),'test-one');
   await receive({...catalog,model:'retired'});
   assert.ok(await page.isDisabled('#analyse'));
   await page.selectOption('#runModel','test-two');
   assert.ok(await page.isDisabled('#analyse'));
   assert.deepEqual(await last(),{op:'model',model:'test-two'});
   await receive({...catalog,state:'model',model:'test-two'});
   await shot('confirm');
   await page.click('#analyse');assert.equal((await last()).analyze,'item4');
   assert.equal((await last()).model,'test-two');
   await receive({state:'account',agent:'codex',connection:'signedOut'});
   assert.ok(await page.locator('#preferences').isVisible());
   await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Library setup, accounts, file import, titles, local saves, cancellation and layout passed.');
 }finally{await browser.close();fs.rmSync(stage,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
