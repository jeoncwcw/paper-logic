/** Exercise the complete network offline, including the edges outside the tree. */
'use strict';
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
async function main(){
  const url=pathToFileURL(process.argv[2]||path.resolve(__dirname,'../examples/demo/report.html')).href;
  const apple=process.env.ENGINE==='webkit';
  const browser=apple?await webkit.launch():await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
  const errors=[];
  try{
    for(const [width,height] of [[1420,920],[867,985],[390,844],[320,568]]){
      const touch=width<600;
      const page=await browser.newPage({viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:'reduce'});
      page.on('pageerror',e=>errors.push(e.message));
      await page.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()});
      page.setDefaultTimeout(5000);
      const settle=()=>page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      });
      const hit=async selector=>{
        const item=page.locator(selector).first();
        if(touch)await item.tap();else await item.click();
        await settle();
      };
      await page.goto(url+'#network');
      await settle();
      const check=async (expanded=false,walk=false)=>page.evaluate(({expanded,walk})=>{
        const {review:r}=JSON.parse(document.getElementById('bundle').textContent);
        const nodes=new Map(r.nodes.map(n=>[n.id,n]));
        const one=(s,root=document)=>root.querySelector(s);
        const all=(s,root=document)=>Array.from(root.querySelectorAll(s));
        const ok=(v,msg)=>{if(!v)throw Error(msg)};
        const rect=t=>t.getBoundingClientRect();
        const display=t=>t.getClientRects().length>0;
        const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
        const map=one('.network-viewport'),cards=all('.net-card:not([hidden])');
        ok(cards.length>=1,'Empty graph');
        const ids=new Set(cards.map(t=>t.dataset.key)),tag=new Set();
        ok(ids.size===cards.length,'Duplicate node');
        if(expanded)ok(ids.size===nodes.size,'Unreachable nodes');
        else{
          ok(map.scrollWidth<=map.clientWidth+1,'Folded graph overflows');
          const folds=all('.net-fold').filter(display);
          ok(cards.length+folds.reduce((t,b)=>t+parseInt(b.textContent),0)===nodes.size,'Fold counts');
        }
        for(const t of cards){
          const id=t.dataset.key,role=one('.node-origin',t),s=one('.source-jump',t);
          ok(one('.net-label',t).textContent.trim()&&!/^\d+$/.test(one('.net-label',t).textContent),'Missing title '+id);
          ok(display(role)&&role.textContent.trim(),'Role '+id);
          ok(display(s)&&nodes.get(id).at.includes(s.dataset.destination),'Source '+id);
          for(const e of [t,role,one('.net-label',t)]){
            ok(e.scrollWidth<=e.clientWidth+2&&e.scrollHeight<=e.clientHeight+2,'Overflow '+id+' '+e.className);
          }
          ok(rect(t).left>=rect(map).left-map.scrollLeft-1,'Off canvas '+id);
          for(const b of cards)if(b!==t)ok(!overlap(rect(t),rect(b)),'Overlap '+id+' '+b.dataset.key);
        }
        const verbs=all('.net-verb').filter(display);
        for(const b of verbs){
          const i=Number(b.dataset.edge),e=r.edges[i];
          ok(ids.has(e.from)&&ids.has(e.to),'Unrelated label '+i);
          ok(b.textContent&&b.title===e.why,'Wrong link '+i);
          for(const c of [...cards,...verbs])if(c!==b)ok(!overlap(rect(b),rect(c)),'Obscured verb '+i);
          tag.add(i);
        }
        const lines=all('.net-line').filter(display);
        if(expanded)ok(lines.length===r.edges.length,'Missing lines');
        for(const g of lines){
          const i=Number(g.dataset.edge),e=r.edges[i],d=one('.net-head',g).getAttribute('d').match(/-?[\d.]+/g).map(Number);
          const to=one('.net-card[data-key="'+e.to+'"]');
          ok(d.every(Number.isFinite)&&one('path',g).getTotalLength()>1,'Invalid path '+i);
          ok(Math.abs(d[2]-parseFloat(to.style.left))<to.offsetWidth/2+1&&Math.abs(Math.abs(d[3]-parseFloat(to.style.top))-to.offsetHeight/2)<1,'Wrong destination '+i);
          if(['partial','conflict','open'].includes(e.status)||['limits','challenges'].includes(e.kind))ok(g.classList.contains('qualified'),'Lost qualification '+i);
        }
        const inspect=(b,i)=>{
          const e=r.edges[i];b.click();
          const ends=all('.net-end'),trace=one('.net-why');
          ok(ends.length===2&&ends[0].dataset.key===e.from&&ends[1].dataset.key===e.to,'Direction '+i);
          ok(one('[data-discuss]',trace)?.dataset.discuss==='edge:'+i&&trace.textContent&&one('.net-actions .quiet-action:not([hidden])'),'Missing reason or chat '+i);
          for(const t of ends)ok(nodes.get(t.dataset.key).at.includes(one('a',t).dataset.destination),'Evidence source '+i);
          if(e.fromSid)ok(one('a',ends[0]).dataset.destination===e.fromSid&&
            one('a',ends[1]).dataset.destination===e.toSid,'Evidence for this comparison '+i);
          const dismiss=one('.network-info .close-relation');
          ok(dismiss===document.activeElement&&dismiss.getAttribute('aria-label'),'Unreachable close button '+i);
          ok(one('.net-line.active')?.dataset.edge===String(i),'Wire '+i);
          dismiss.click();
          tag.add(i);
        };
        if(walk){
          for(const b of verbs)inspect(b,Number(b.dataset.edge));
          for(const b of all('.net-cross').filter(display)){
            b.click();const others=all('.net-out').map(c=>Number(c.dataset.edge));
            ok(others.length>0,'Empty cross-links');
            for(const i of others){
              b.click();inspect(one('.net-out[data-edge="'+i+'"]'),i);
            }
          }
          ok(tag.size===r.edges.length,'Inaccessible edge');
        }
        return [ids.size,tag.size,lines.length];
      },{expanded,walk});
      const start=await check();
      const view=page.locator('.network-viewport');
      const position=()=>view.evaluate(v=>[v.scrollLeft,v.scrollTop]);
      const folds=page.locator('.net-fold:visible');
      if(await folds.count()){
        await hit('.net-fold:visible');
        assert.ok(await page.locator('.net-node:visible').count()>start[0]);
        assert.match(page.url(),/\/branch\//);
        await hit('.net-summary');assert.deepEqual(await check(),start);
      }
      if(start[1]){
        await hit('.net-verb:visible');await page.locator('.net-actions').waitFor();
        await page.keyboard.press('Escape');await settle();
        assert.equal(await page.locator('.net-why').count(),0);
      }
      await hit('.net-fit');
      const end=await check(true,width===1420);
      assert.match(page.url(),/\/all$/);
      await settle();
      if(width===390||width===1420){
        // WebKit on Mac uses Option+Tab for links and controls.
        await view.focus();
        let checked=0;
        for(let i=0;i<180;i++){
          await page.keyboard.press(apple?'Alt+Tab':'Tab');
          await settle();
          const focused=await view.evaluate(v=>{
            const key=document.activeElement;
            if(!v.contains(key)||key===v)return null;
            const box=key.getBoundingClientRect(),bounds=v.getBoundingClientRect();
            return box.left>=bounds.left+1&&box.right<=bounds.right-1&&box.top>=bounds.top+1&&box.bottom<=bounds.bottom-1;
          });
          if(focused==null)break;
          assert.ok(focused,'Tab left a control outside the graph at '+width+' step '+i);checked++;
        }
        assert.ok(checked>=end[0]*2,'Missing graph keyboard targets');
      }
      const extra=page.locator('.net-cross:visible').first();
      if(await extra.count()){
        await page.keyboard.press(apple?'Alt+Tab':'Tab');
        await extra.focus();await settle();
        const baseline=await position();
        await extra.press('Enter');await page.locator('.net-out').last().press('Enter');await settle();
        const source=page.locator('.net-pair .source-jump').last();
        await source.focus();await settle();
        const details=()=>page.evaluate(()=>{
          const panel=document.querySelector('.network-info'),v=document.querySelector('.network-viewport');
          return [v.scrollLeft,v.scrollTop,panel.scrollTop,document.querySelector('.net-line.active')?.dataset.edge,
            document.activeElement.dataset.destination];
        });
        const pinned=await details();
        assert.ok(pinned[3]&&pinned[4]);
        await source.press('Enter');await page.locator('#back').press('Enter');await settle();
        assert.deepEqual(await details(),pinned,'Back must reopen the selected relationship and its source');
        await page.keyboard.press('Escape');await settle();
        const returned=await position();
        assert.ok(returned.every((v,i)=>Math.abs(v-baseline[i])<=1),
          'Closing a link must restore the previous view '+baseline+' vs '+returned);
      }
      const navigator=page.locator('.net-nav');
      await navigator.waitFor();
      const box=await navigator.boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
      await page.mouse.down();await page.mouse.move(box.x+box.width-1,box.y+box.height-1,{steps:4});
      await page.mouse.up();await settle();
      assert.ok(await view.evaluate(v=>v.scrollWidth-v.clientWidth-v.scrollLeft<2&&v.scrollHeight-v.clientHeight-v.scrollTop<2));
      if(end[1]){
        const node=page.locator('.net-node').last();
        const id=await node.getAttribute('data-node');
        await page.locator('.net-match').selectOption(id);await settle();
        assert.equal(await page.locator('.net-node[aria-pressed=true]').getAttribute('data-node'),id);
        await node.scrollIntoViewIfNeeded();const saved=await position();
        if(touch)await node.tap();else await node.click();
        await settle();
        assert.equal(await page.locator('.trace-root').getAttribute('data-node'),id);
        await hit('.trace-back');
        assert.deepEqual(await position(),saved);
        assert.match(page.url(),/\/all$/);
      }
      console.log(width,'branches',start,'full',end);
      await page.close();
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
