/** Offline layout regressions. Exercise long and short editions without asking a provider. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');
const original=fs.readFileSync(process.argv[2],'utf8');
const tag='type="application/json" id="bundle">',head=original.indexOf(tag)+tag.length,end=original.indexOf('</script>',head);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'reading-test-'));
const first='The second test lowers error from 10.5 to 8.9 mm in the selected sample.';
const rest='A separate group followed the original protocol. The change in task difficulty prevents a direct comparison across both groups.';
const long='A controlled comparison of two unrelated sets of observations can reveal a relationship between the reported scores and the outcome under the original conditions without establishing a causal link.';
function edition(id,text,anchor=false){
  const b=JSON.parse(original.slice(head,end));
  b.review.overview.takeaway=text;
  b.readingLayout={p2:{credit:true},p4:{before:'Supplementary materials can be found on the project website:',join:true,section:'Introduction'}};
  b.figures[0].after='title';
  b.figures[0].caption=rest.repeat(5);
  if(anchor)b.figures[0].captionAt=[.1,.48];
  const file=path.join(temp,id+'.html');
  fs.writeFileSync(file,original.slice(0,head)+JSON.stringify(b).replaceAll('<','\\u003c')+original.slice(end));
  return pathToFileURL(file).href;
}
async function main(){
  const b=process.env.ENGINE==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome',chromiumSandbox:true});
  try{
    const errors=[];
    const page=await b.newPage({offline:true,viewport:{width:1430,height:880},reducedMotion:'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(4800);
    const url=edition('combined',first+' '+rest);
    await page.goto(url+'#map');
    const one=s=>page.locator(s).first();
    const caption=one('.front-figure .caption-toggle');
    await caption.waitFor();
    assert.equal(await one('.digest h2').innerText(),first);
    assert.equal(await one('.takeaway-detail').innerText(),rest);
    assert.equal(await one('.takeaway-toggle').isVisible(),false);
    assert.equal(await one('#sentence-s10').isVisible(),false);
    assert.equal(await one('#sentence-s1').getAttribute('title'),null);
    assert.ok(await one('#sentence-s1').getAttribute('aria-description'));
    assert.equal(await page.locator('#paper h2').filter({hasText:'website'}).count(),0);
    assert.ok(await one('#para-p4').evaluate(p=>[...p.childNodes].some(n=>n.nodeType===3&&n.textContent.startsWith('Supplementary materials'))));
    await caption.click();
    assert.equal(await caption.getAttribute('aria-expanded'),'true');
    assert.equal(await one('.front-figure .caption-words').innerText(),rest.repeat(5));
    await caption.click();
    await one('.paper-details summary').click();
    assert.ok(await one('#sentence-s10').isVisible());
    await one('.paper-details summary').click();
    await page.setViewportSize({width:1760,height:880});
    await page.evaluate(()=>document.fonts.ready);
    const settleLayout=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const passage=one('#sentence-s43');
    const passageTop=()=>passage.evaluate(sentence=>sentence.getClientRects()[0].top-
      sentence.closest('#page').getBoundingClientRect().top);
    await passage.evaluate(sentence=>{
      const scroll=sentence.closest('#page');
      scroll.scrollTop+=sentence.getClientRects()[0].top-scroll.getBoundingClientRect().top-75;
    });
    await settleLayout();
    assert.equal(await page.locator('#paper .s.picked').count(),0);
    const readingTop=await passageTop();
    assert.ok(Math.abs(readingTop-75)<=2,`Unexpected starting reading position ${readingTop}`);
    const gutter=one('#gutter'),divider=await gutter.boundingBox();
    await page.mouse.move(divider.x+divider.width/2,divider.y+divider.height/2);
    await page.mouse.down();
    await page.mouse.move(1090,divider.y+divider.height/2,{steps:5});
    await page.mouse.up();
    await settleLayout();
    assert.ok((await gutter.boundingBox()).x>divider.x);
    const resizedTop=await passageTop();
    const lineHeight=await passage.evaluate(sentence=>parseFloat(getComputedStyle(sentence).lineHeight));
    assert.ok(Math.abs(resizedTop-readingTop)<=2*lineHeight,
      `Resizing moved the reading position from ${readingTop} to ${resizedTop} px`);
    await gutter.dblclick();
    await one('#sentence-s1').evaluate(sentence=>{
      sentence.scrollIntoView({block:'center'});
      const text=[...sentence.childNodes].find(node=>node.nodeType===Node.TEXT_NODE);
      const range=new Range();
      range.setStart(text,0);
      range.setEnd(text,6);
      const selection=getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await one('#selection-actions [data-ink=gold]').click();
    await one('.annotation-pin[data-at=s1]').waitFor();
    const measureReading=async()=>{
      await settleLayout();
      const metrics=await page.evaluate(()=>{
        const scroll=document.querySelector('#page'),paragraph=document.querySelector('#para-p1');
        const pageBox=scroll.getBoundingClientRect(),textBox=paragraph.getBoundingClientRect();
        const railBox=document.querySelector('.annotation-rail').getBoundingClientRect();
        const pinBox=document.querySelector('.annotation-pin[data-at=s1]').getBoundingClientRect();
        const sentence=document.querySelector('#sentence-s1');
        const firstLine=sentence.getClientRects()[0];
        return {readerWidth:scroll.clientWidth,textWidth:textBox.width,
          lines:Math.round(textBox.height/parseFloat(getComputedStyle(paragraph).lineHeight)),
          fit:scroll.scrollWidth<=scroll.clientWidth+1,
          aligned:Math.abs(railBox.right-pageBox.left-scroll.clientWidth)<=1&&
            pinBox.left>=textBox.right&&pinBox.right<=railBox.right&&Math.abs(pinBox.top-firstLine.top)<=2};
      });
      assert.ok(metrics.fit&&metrics.aligned,JSON.stringify(metrics));
      return metrics;
    };
    const before=await measureReading();
    assert.ok(before.readerWidth>842,JSON.stringify(before));
    for(let step=0;step<4;step++)await gutter.press('ArrowRight');
    const after=await measureReading();
    assert.ok(after.textWidth>before.textWidth&&after.lines<before.lines,JSON.stringify({before,after}));
    await gutter.dblclick();
    for(const width of [1430,1180,920,768,390]){
      await page.setViewportSize({width,height:815});
      await page.evaluate(()=>document.fonts.ready);
      if(width===390)await measureReading();
      const metrics=await page.evaluate(()=>{
        const heading=document.querySelector('.digest h2'),img=document.querySelector('.front-figure img');
        const label=document.querySelector('.front-figure figcaption');
        const bounds=img.getBoundingClientRect();
        const style=getComputedStyle(heading);
        return {fit:heading.scrollWidth<=heading.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1,
          size:parseFloat(style.fontSize),weight:Number(style.fontWeight),imgWidth:bounds.width,imgHeight:bounds.height,
          max:img.naturalWidth,ratio:img.naturalWidth/img.naturalHeight,clear:bounds.bottom<=label.getBoundingClientRect().top+.5};
      });
      assert.ok(metrics.fit&&metrics.size<=25&&metrics.weight<=550,JSON.stringify(metrics));
      assert.ok(metrics.imgWidth>50&&metrics.imgWidth<=metrics.max+1&&metrics.imgHeight<=336&&metrics.clear,JSON.stringify(metrics));
      assert.ok(Math.abs(metrics.imgHeight-metrics.imgWidth/metrics.ratio)<2,JSON.stringify(metrics));
    }
    await one('.takeaway-toggle').click();
    assert.ok(await one('.takeaway-detail').isVisible());
    await page.setViewportSize({width:1310,height:830});
    await page.goto(url+'#paragraph/p2/s10');
    await one('.paper-details[open] #sentence-s10').waitFor();
    await page.goto(edition('unsplit',long,true)+'#map');
    assert.equal(await one('.digest h2.long-takeaway').textContent(),long);
    assert.ok(await one('.digest h2').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)<=20));
    assert.equal(await page.locator('.front-figure img').count(),0);
    assert.ok(await one('.front-figure .page-open').isVisible());
    assert.deepEqual(errors,[]);
    console.log('Reader layout passed at six viewport widths, including manuscript reflow and annotation alignment.');
    console.log(`The split widened manuscript text from ${Math.round(before.textWidth)} to ${Math.round(after.textWidth)} px and reflowed the first paragraph from ${before.lines} to ${after.lines} lines.`);
  }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
