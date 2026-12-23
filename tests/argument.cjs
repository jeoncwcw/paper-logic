/** Exhaustive consistency checks for a saved review. Never make model requests. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');

async function main(){
  const browser=await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
  const page=await browser.newPage({viewport:{width:1390,height:900},reducedMotion:'reduce'});
  const report=pathToFileURL(process.argv[2]||path.resolve(__dirname,'../examples/demo/report.html')).href;
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,route=>{errors.push('Unexpected network request');return route.abort()});
  page.setDefaultTimeout(6500);
  try{
    await page.goto(report+'#map');
    await page.evaluate(()=>document.fonts.ready);
    const stats=await page.evaluate(async()=>{
      const {review:r,doc}=JSON.parse(document.getElementById('bundle').textContent);
      const one=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
      const check=(b,reason)=>{if(!b)throw Error(reason)};
      const tap=s=>{const el=one(s);check(el&&!el.hidden&&!el.disabled,'Missing control '+s);el.click()};
      const chosen=s=>check(all('#paper .picked').length===1&&one('#paper .picked').dataset.sid===s,'Selection '+s);
      const ids=new Set(doc.paragraphs.flatMap(p=>p.sentences.map(s=>s.id)));
      const edgeCounts=r.edges.map(()=>0);
      const count={steps:0,nodes:0,edges:0,anchors:0,paragraphs:0,sentences:0,transitions:0,rest:0,links:0,references:0,exhibits:0,shared:0};
      for(const [i,row] of (r.overview?.path||[]).entries()){
        tap('.digest-step[data-step="'+i+'"]');chosen(row.sid);count.steps++;
      }
      tap('#precise');tap('.browse-map');
      check(all('.atlas-index [data-node]').length===r.nodes.length,'Every node is indexed');
      tap('[data-catalog="links"]');
      check(all('.atlas-index [data-edge]').length===r.edges.length,'Every edge is indexed');
      tap('[data-catalog="text"]');
      check(all('.atlas-index [data-paragraph]').length===doc.paragraphs.length,'Every paragraph is indexed');
      if(r.threads?.length){
        tap('[data-catalog="paths"]');
        check(all('.catalog-path').length===r.threads.length,'Every path is indexed');
      }
      for(const n of r.nodes){
        if(!one('.atlas-index'))tap('.browse-map');
        tap('[data-catalog="nodes"]');
        tap('.atlas-index [data-node="'+n.id+'"]');
        count.nodes++;
        check(one('#precise-map .trace-root').dataset.node===n.id,'Selected '+n.id);
        for(const sid of n.at){
          const select=one('#precise-map .source-select');
          if(n.at.length>1){
            check(select.options.length===n.at.length,'Sources of '+n.id);
            select.value=sid;select.dispatchEvent(new Event('change'));
          }
          chosen(sid);check(one('.read-anchor').dataset.destination===sid,'Source '+sid);
          count.anchors++;
          for(const b of all('.direct-exhibits button')){
            check(b.innerText.trim()&&b.title.includes(b.innerText.trim()),'Exhibit link '+sid);
            count.exhibits++;
          }
        }
        const branches=all('#precise-map .arm');
        check(all('#precise-map .branch-wire').length===branches.length,'One line per connection '+n.id);
        check(branches.every(b=>b.querySelector('.edge-role')?.textContent.trim()),'Named relationships '+n.id);
        for(const b of all('#precise-map .edge-line[data-edge]')){
          const index=Number(b.dataset.edge),e=r.edges[index];
          const id=e.from===n.id?e.to:e.from;
          check(e.from===n.id||e.to===n.id,'Wrong edge '+index);
          b.click();
          const text=document.getElementById(b.getAttribute('aria-controls'));
          check(one('#precise-map .branch-wire.active')&&one('#precise-map .trace-root').contains(text),'Active wire '+index);
          check(text&&!text.hidden&&text.querySelector('.edge-reason').textContent.trim(),'Empty reason '+index);
          const branch=b.closest('.arm'),source=branch.querySelector('.source-jump');
          check(branch.querySelector('.follow-edge').dataset.node===id,'Wrong destination '+id);
          check(branch.classList.contains('inward')===(e.to===n.id),'Direction '+index);
          check(r.nodes.find(v=>v.id===id).at.includes(source.dataset.destination),'Wrong link '+index);
          check(text.querySelector('.source-jump').hash===source.hash,'Wrong detail '+index);
          b.click();edgeCounts[index]++;
        }
        // A sentence can anchor both ends of an edge. Follow the intended node.
        for(const [i,branch] of branches.entries()){
          const target=branch.querySelector('.follow-edge').dataset.node;
          const sid=branch.querySelector('.source-jump').dataset.destination;
          if(!n.at.includes(sid)||!r.nodes.some(x=>x.id===target))continue;
          const link=all('#precise-map .arm .source-jump')[i],hash=link.hash;
          link.click();chosen(sid);
          check(location.hash===hash&&one('.passage-map .trace-root')?.dataset.node===target,'Shared source '+hash);
          tap('#back');count.shared++;
        }
      }
      check(edgeCounts.every(n=>n===2),'An edge is absent at one end');
      count.edges=edgeCounts.length;
      for(const p of doc.paragraphs){
        const f=r.flow.find(x=>x.id===p.id),many=p.sentences.length>1;
        document.getElementById('para-'+p.id).querySelector('.margin').click();
        check(one('.par.reading')?.dataset.pid===p.id&&one('.gist')?.textContent.trim(),'Reading '+p.id);
        count.paragraphs++;
        if(f.rest){
          check(one('.rest-summary')?.textContent.includes(f.rest),'Secondary summary '+p.id);
          count.rest++;
        }
        const root=one('.sentence-trace .focus-hub'),points=all('.sentence-trace .track-point');
        check(root&&points.length===p.sentences.length&&points.every(b=>b.clientHeight),'Whole paragraph '+p.id);
        const leaves=points.filter(b=>!root.contains(b));
        check(all('.sentence-trace .branch-wire').length===leaves.length,'Every sentence connected '+p.id);
        if(f.main?.length===1)check(root.querySelector('.track-point').dataset.sentence===f.main[0],'Center '+p.id);
        for(const [i,s] of p.sentences.entries()){
          if(many)tap('#sentence-'+s.id);
          check(one('.track-point[aria-pressed=true]')?.clientHeight,'Visible in flow '+s.id);
          const changes=[i-1,i].filter(j=>f.bridges?.[j]);
          const rows=all('.reading-order .logical-link');
          check(one('.step-reason').textContent===f.moves[i],'Role of '+s.id);
          const current=one('.sentence-trace .track-point.active');
          if(!root.contains(current)){
            check(one('.sentence-trace .branch-wire.active'),'Selected wire '+s.id);
            if(f.sentenceMap){
              check(current.querySelector('.stage-role').textContent===f.sentenceMap[i].role,'Relation '+s.id);
              check(current.querySelector('.stage-idea').textContent===f.sentenceMap[i].label,'Idea '+s.id);
            }
          }
          check(rows.length===changes.length,'Adjacent sentences '+s.id);
          changes.forEach((j,k)=>{
            check(rows[k].textContent.includes(f.bridges[j]),'Connection '+s.id);
            if(f.bridgeLabels)check(rows[k].querySelector('.bridge-role')?.textContent===f.bridgeLabels[j],'Transition label '+s.id);
            if(i===j)count.transitions++;
          });
          chosen(s.id);count.sentences++;
          if(many){
            const btn=one('.track-point[aria-pressed=true]');
            check(btn.dataset.sentence===s.id,'Sentence cursor '+s.id);
            check(btn.classList.contains('central')===!!f.main?.includes(s.id),'Key sentence '+s.id);
          }
          const graph=one('#analysis .connections');
          check(graph.querySelector('.trace-root .source-jump').dataset.destination===s.id,'Inline graph '+s.id);
          const linked=all('#analysis .related-node .source-jump');
          const refs=(r.readingLinks||[]).filter(v=>v.from===s.id);
          check(refs.slice(0,3).every((ref,i)=>linked[i]?.dataset.destination===ref.to),'Direct links first '+s.id);
          if(linked.length>3){
            const b=graph.querySelector('.more-links');
            check(b&&linked[2].clientHeight&&!linked[3].clientHeight,'Initially three connections '+s.id);
            b.click();check(linked[3].clientHeight,'Expand connections '+s.id);
            check(graph.querySelectorAll('.arm.solo').length===linked.length%2,'Expanded layout '+s.id);
            check(graph.querySelectorAll('.branch-wire').length===linked.length,'Expanded lines '+s.id);
          }
          for(const link of linked){
            const dest=link.dataset.destination;
            check(ids.has(dest)&&link.hash.startsWith('#paragraph/'+doc.paragraphs.find(p=>p.sentences.some(v=>v.id===dest)).id+'/'+dest),'Anchor '+dest);
            count.links++;
          }
          for(const ref of refs){
            const link=linked.find(b=>b.dataset.destination===ref.to);
            check(link,'Missing cross-reference '+s.id+' to '+ref.to);
            link.closest('.arm').querySelector('.edge-line').click();
            check(graph.querySelector('.edge-info:not([hidden])').textContent.includes(ref.why),'Why '+s.id);
            count.references++;
          }
        }
      }
      check(count.sentences===ids.size,'Coverage');
      return count;
    });
    console.log('Reading and trace checks passed',stats);
    await page.goto(report+'#notes');await page.locator('.add-note').click();
    await page.getByLabel('Note title',{exact:true}).fill('Conditions');
    await page.getByLabel('Note text',{exact:true}).fill('Controlled comparison');
    await page.locator('.book-save').click();
    await page.locator('.book-sync').filter({hasText:'Saved in this browser'}).waitFor();
    const save=async(name)=>{
      const promise=page.waitForEvent('download');
      await page.getByRole('button',{name,exact:true}).click();
      const d=await promise;
      return fs.readFile(await d.path(),'utf8');
    };
    const data=JSON.parse(await save('Backup'));
    assert.equal(data.items.length,1);
    assert.match(await save('Markdown'),/Controlled comparison/);
    await page.locator('.note-commands .text-button').click();
    await page.getByRole('button',{name:'Delete note',exact:true}).click();
    await page.locator('.book-empty').waitFor();
    const restore=async obj=>page.locator('.book-foot input[type="file"]').setInputFiles({
      name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))
    });
    await restore({...data,source:'another-paper'});
    await page.locator('#notice').filter({hasText:'for this manuscript'}).waitFor();
    assert.equal(await page.locator('.note-row').count(),0);
    await restore(data);await page.locator('.note-row').waitFor();
    await page.locator('.book-tools input').fill('no such note');
    await page.locator('.book-empty').waitFor();
    await page.locator('.book-tools input').fill('controlled');
    assert.equal(await page.locator('.note-text').innerText(),'Controlled comparison');
    await page.reload();await page.locator('.note-row').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Backup, restore, Markdown, search and source isolation passed.');
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
