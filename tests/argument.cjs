/** Exhaustive consistency checks for a saved review. Never make model requests. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright-core');

async function checkClaimTrail(page,report){
  const review=await page.locator('#bundle').evaluate(el=>JSON.parse(el.textContent).review);
  const claim=review.claims.find(c=>c.id===review.overview?.thesis);
  if(review.version!==3||!claim?.links.some(([,to])=>to===claim.id))return;
  await page.goto(report+'#claim/'+claim.id);
  const trail=page.locator('.claim-trail');
  await trail.waitFor();
  const neighbors=trail.locator('.claim-neighbor');
  const indices=await neighbors.evaluateAll(buttons=>buttons.map(b=>Number(b.dataset.edge)));
  assert.ok(indices.length&&indices.length===new Set(indices).size,'Each trail card shows a distinct connection');
  for(const i of indices){
    const e=review.edges[i];
    assert.equal(e?.to,claim.id,'The connection points to the open claim');
    assert.ok(claim.links.some(([from,to])=>from===e.from&&to===e.to),'The claim includes this connection');
  }
  if(claim.id==='motion3d'){
    assert.equal(await trail.locator('.result').count(),1);
    assert.match(await trail.locator('.boundary .edge-alert').innerText(),/Unverified/);
  }
  const edge=review.edges[indices[0]],node=review.nodes.find(n=>n.id===edge.from),sid=edge.fromSid||node.at[0];
  await trail.locator('article').first().locator('.claim-kicker .jump').press('Enter');
  assert.equal(await page.locator('#paper .picked').getAttribute('data-sid'),sid);
  await page.locator('#back').press('Enter');
  await neighbors.first().press('Enter');
  await page.locator('#precise-map .trace-root[data-node="'+node.id+'"]').waitFor();
  assert.equal(page.url(),report+'#precise/'+node.id+'/'+sid+'/'+indices[0]);
  await page.goto(report+'#claim/'+claim.id);
  await page.getByRole('button',{name:'Show in Precise map',exact:true}).press('Enter');
  await page.locator('#precise-map .trace-root[data-node="'+claim.id+'"]').waitFor();
  console.log('Claims view connections, source and Precise map passed.');
}

async function main(){
  const apple=process.env.ENGINE==='webkit';
  const browser=apple?await webkit.launch():await chromium.launch({...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),chromiumSandbox:true});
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
      const {review:r,doc,targets}=JSON.parse(document.getElementById('bundle').textContent);
      const one=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
      const check=(b,reason)=>{if(!b)throw Error(reason)};
      // Compare the saved review literally, even when its TeX has become MathML.
      const sourceText=n=>n.paperSource??(n.nodeType===3?n.textContent:Array.from(n.childNodes,sourceText).join(''));
      async function eachBatch(host,visit){
        for(let turn=0;turn<=r.nodes.length+r.edges.length+(r.readingLinks?.length||0);turn++){
          await visit();
          const next=one(host+' [aria-label="Next connections"]');
          if(!next||next.disabled)return;
          next.click();
        }
        throw Error('Connections never reached the last page');
      }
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
        await eachBatch('#precise-map',async()=>{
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
            if(e.fromSid){
              const sid=e.from===n.id?e.toSid:e.fromSid;
              check(source.dataset.destination===sid,'Wrong comparison '+index);
              const ports=Array.from(text.querySelectorAll('.source-jump'),a=>a.dataset.destination);
              check([e.fromSid,e.toSid].every(x=>ports.includes(x)),'Missing endpoint '+index);
              const ids=targets['edge:'+index].ids;
              check(ids[0]===e.fromSid&&ids.includes(e.toSid),'Ask has different evidence '+index);
            }
            b.click();edgeCounts[index]++;
          }
          // A sentence can anchor both ends of an edge. Follow the intended node.
          for(const [i,branch] of branches.entries()){
            const target=branch.querySelector('.follow-edge').dataset.node;
            const sid=branch.querySelector('.source-jump').dataset.destination;
            if(!n.at.includes(sid)||!r.nodes.some(x=>x.id===target))continue;
            const link=all('#precise-map .arm .source-jump')[i],hash=link.hash;
            link.click();chosen(sid);
            // This exhaustive walk can visit more than 100 locations in
            // ten seconds. Verify that the latest fragment eventually wins.
            if(location.hash!==hash)for(let tries=0;tries<130&&location.hash!==hash;tries++)
              await new Promise(r=>setTimeout(r,100));
            check(location.hash===hash&&one('.passage-map .trace-root')?.dataset.node===target,'Shared source '+hash);
            tap('#back');count.shared++;
          }
        });
      }
      check(edgeCounts.every(n=>n===2),'An edge is absent at one end');
      count.edges=edgeCounts.length;
      for(const p of doc.paragraphs){
        const f=r.flow.find(x=>x.id===p.id),many=p.sentences.length>1;
        document.getElementById('para-'+p.id).querySelector('.margin').click();
        check(one('.par.reading')?.dataset.pid===p.id&&one('.gist')?.textContent.trim(),'Reading '+p.id);
        count.paragraphs++;
        if(f.rest){
          check(sourceText(one('.rest-summary')).includes(f.rest),'Secondary summary '+p.id);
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
          check(sourceText(one('.step-reason'))===f.moves[i],'Role of '+s.id);
          const current=one('.sentence-trace .track-point.active');
          if(!root.contains(current)){
            check(one('.sentence-trace .branch-wire.active'),'Selected wire '+s.id);
            if(f.sentenceMap){
              check(current.querySelector('.stage-role').textContent===f.sentenceMap[i].role,'Relation '+s.id);
              check(sourceText(current.querySelector('.stage-idea'))===f.sentenceMap[i].label,'Idea '+s.id);
            }
          }
          check(rows.length===changes.length,'Adjacent sentences '+s.id);
          changes.forEach((j,k)=>{
            check(sourceText(rows[k]).includes(f.bridges[j]),'Connection '+s.id);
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
          const refs=(r.readingLinks||[]).filter(v=>v.from===s.id);
          let seen=0;
          await eachBatch('#analysis',()=>{
            const linked=all('#analysis .related-node .source-jump');
            if(linked.length>3&&!graph.querySelector('.connection-tools')){
              const b=graph.querySelector('.more-links');
              check(b&&linked[2].clientHeight&&!linked[3].clientHeight,'Initially three connections '+s.id);
              b.click();check(linked[3].clientHeight,'Expand connections '+s.id);
            }
            check(graph.querySelectorAll('.arm.solo').length===(linked.length===2?2:linked.length%2),'Expanded layout '+s.id);
            check(graph.querySelectorAll('.branch-wire').length===linked.length,'Expanded lines '+s.id);
            for(const link of linked){
              const dest=link.dataset.destination,ref=refs[seen++];
              check(ids.has(dest)&&link.hash.startsWith('#paragraph/'+doc.paragraphs.find(p=>p.sentences.some(v=>v.id===dest)).id+'/'+dest),'Anchor '+dest);
              count.links++;
              if(!ref)continue;
              check(dest===ref.to,'Direct links first '+s.id+' to '+ref.to);
              if(ref.toNode&&graph.querySelector('.trace-root').dataset.node!==ref.toNode)
                check(link.closest('.related-node').querySelector('.follow-edge').dataset.node===ref.toNode,'Direct node '+s.id+' to '+ref.toNode);
              link.closest('.arm').querySelector('.edge-line').click();
              check(sourceText(graph.querySelector('.edge-info:not([hidden])')).includes(ref.why),'Why '+s.id);
              count.references++;
            }
          });
          check(seen>=refs.length,'Missing cross-reference '+s.id);
        }
      }
      check(count.sentences===ids.size,'Coverage');
      return count;
    });
    console.log('Reading and trace checks passed',stats);
    await checkClaimTrail(page,report);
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
    await page.locator('.book-foot').getByRole('button',{name:'Export'}).click();
    const data=JSON.parse(await save('JSON backup'));
    assert.equal(data.items.length,1);
    assert.match(await save('Markdown'),/Controlled comparison/);
    await page.click('#dismiss');
    await page.getByRole('button',{name:'Delete',exact:true}).click();
    await page.getByRole('button',{name:'Delete note',exact:true}).click();
    await page.locator('.book-empty').waitFor();
    const restore=async obj=>page.locator('.book-foot input[type="file"]').setInputFiles({
      name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))
    });
    await restore({...data,source:'another-paper'});
    await page.locator('#notice').filter({hasText:'for this manuscript'}).waitFor();
    assert.equal(await page.locator('.note-row').count(),0);
    await restore(data);await page.locator('#inside').getByText('Cancel',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Cancel');
    await page.keyboard.press('Escape');
    await page.locator('.book-sync').filter({hasText:'Saved in this browser'}).waitFor();
    assert.equal(await page.locator('.note-row').count(),0);
    await restore(data);await page.getByRole('button',{name:'Add 1 entry'}).click();
    await page.locator('.note-row').waitFor();
    await page.locator('.book-tools input').fill('no such note');
    await page.locator('.book-empty').waitFor();
    await page.locator('.book-tools input').fill('controlled');
    assert.equal(await page.locator('.note-text').innerText(),'Controlled comparison');
    await page.reload();await page.locator('.note-row').waitFor();
    if(stats.steps){
      await page.setViewportSize({width:390,height:420});
      await page.goto('about:blank');await page.goto(report+'#galaxy');
      const expanded=page.locator('#desk.spatial.wide'),split=page.locator('#desk.spatial:not(.wide)');
      const selected=()=>page.locator('#paper .picked').getAttribute('data-sid');
      await expanded.waitFor();
      await page.locator('.space-label.apex').click();
      const sid=await selected();
      await page.reload();await page.locator('.space-label.apex[aria-pressed=true]').waitFor();
      assert.equal(await selected(),sid);
      await page.locator('#read-current').click();
      assert.ok(await page.locator('#reader').isVisible());
      assert.equal(await selected(),sid);
      await page.locator('#overview').click();await expanded.waitFor();
      assert.equal(await selected(),sid);
      // Only an explicit resize should override the automatic full-height map.
      await page.locator('#wide').click();await split.waitFor();
      await page.locator('#read-current').click();await page.locator('#back').click();await split.waitFor();
      assert.equal(await selected(),sid);
      await page.locator('#flat').click();await page.locator('#spatial').click();await expanded.waitFor();
      await page.setViewportSize({width:390,height:844});await split.waitFor();
      await page.setViewportSize({width:390,height:420});await expanded.waitFor();
      await page.locator('#flat').click();
      assert.ok(await page.locator('#reader').isVisible());
      // A sentence can be both the reported result and the location of a
      // missing-evidence check. Restore the exact step, including after motion.
      const repeated=await page.evaluate(()=>{
        const {review:r}=JSON.parse(document.getElementById('bundle').textContent);
        for(const c of r.claims)for(const [term,t] of (c.terms||[]).entries()){
          const step=t.steps.findIndex((s,j)=>t.steps.findIndex(v=>v.sid===s.sid)<j);
          if(step>=0)return {id:c.id,term,step,node:t.steps[step].node,object:r.overview?.illustration?.object};
        }
      });
      if(repeated){
        const {id,term,step,node}=repeated;
        const activate=async key=>{
          const star=page.locator('.space-label[data-anchor="'+key+'"]');
          await star.waitFor();await star.press('Enter');
        };
        await page.goto(report+'#galaxy/'+id);
        await activate('@part'+term);await activate('@step'+step);
        const target=page.url();
        const motion=page.locator('.orbit-tabs').getByRole('button',{name:'Motion example',exact:true});
        if(await motion.count()){
          await motion.press('Enter');await page.reload();
          await page.locator('#space-view.example-mode').waitFor();
          await activate('object');await page.locator('#read-current').press('Enter');
          assert.equal(await page.locator('.passage-map .trace-root').getAttribute('data-node'),repeated.object);
          await page.locator('#overview').press('Enter');
          await page.locator('[data-anchor="object"][aria-pressed=true]').waitFor();
          await page.keyboard.press('Escape');
          assert.equal(page.url(),target);
        }
        await page.reload();
        await page.locator('.space-label[data-anchor="@step'+step+'"][aria-pressed=true]').waitFor();
        await page.locator('.world-foot .jump').first().press('Enter');
        await page.locator('#page:focus').waitFor();
        assert.equal(await page.locator('.passage-map .trace-root').getAttribute('data-node'),node);
        await page.locator('#back').press('Enter');assert.equal(page.url(),target);
        const source=await selected();
        await page.locator('#precise').press('Enter');
        await page.locator('.graph-toggle').press('Enter');
        await page.locator('#spatial').press('Enter');
        assert.equal(page.url(),target);assert.equal(await selected(),source);
        await page.locator('#flat').click();
      }
      console.log('Compact 3D source, return, resize and manuscript restoration passed.');
      const checkHeaders=async()=>assert.ok(await page.locator('.net-card:visible').evaluateAll(cards=>
        cards.length&&cards.every(card=>{
          const role=document.createRange(),jump=card.querySelector('.source-jump').getBoundingClientRect();
          role.selectNodeContents(card.querySelector('.node-origin'));
          return [...role.getClientRects()].every(r=>r.bottom<=jump.top||r.top>=jump.bottom||r.right+2<=jump.left);
        })),'Keep role text clear of source references');
      await page.locator('#precise').click();await page.locator('.graph-toggle').click();
      await page.locator('.net-summary[aria-pressed=true]').waitFor();
      await checkHeaders();
      await page.setViewportSize({width:320,height:420});
      await page.locator('.net-fit').click();
      for(let i=0;i<3;i++)await page.locator('.net-zoom [title="Zoom in"]').click();
      await checkHeaders();
      if(await page.locator('#sentence-s44').count()&&await page.evaluate(()=>
        JSON.parse(document.getElementById('bundle').textContent).review.overview.thesis==='motion3d')){
        await page.setViewportSize({width:820,height:730});
        await page.goto('about:blank');await page.goto(report+'#galaxy');
        await page.locator('.space-label.apex').waitFor();
        assert.equal(await page.locator('.space-label.marker-only').count(),0);
        await page.goto(report+'#network/oneStep/s44');
        await page.locator('.net-summary').first().waitFor();
        await page.locator('#spatial').press('Enter');
        assert.equal(page.url(),report+'#galaxy/motion3d/object-motion/s44');
        assert.match(await page.innerText('[data-anchor="@step2"] .star-type'),/Limit/);
        await page.setViewportSize({width:390,height:844});
        await page.goto(report+'#precise/motion3d/s1');
        await page.locator('#precise-map .trace-root').first().waitFor();
        await page.locator('#spatial').press('Enter');
        assert.equal(await selected(),'s1');
        const limit=page.locator('.space-label[data-anchor="link25"]');
        await limit.locator('.star-type').waitFor();
        assert.match(await limit.getAttribute('aria-label'),/Limited by/);
        await limit.press('Enter');assert.equal(await selected(),'s46');
        const route=page.url();
        await page.reload();await page.locator('.space-label[aria-pressed=true]').waitFor();
        assert.equal(await selected(),'s46');
        await page.getByRole('button',{name:'Inspect connection'}).press('Enter');
        assert.equal(page.url(),report+'#precise/still/s46/25');
        await page.locator('#spatial').press('Enter');assert.equal(page.url(),route);
        const next=page.locator('.orbit-page [title="Next connections"]');
        await next.press('Enter');
        assert.notEqual(await selected(),'s46');
        await page.getByRole('button',{name:'Inspect connection'}).press('Enter');
        const detail=page.locator('.trace-root .edge-info:visible');
        await detail.waitFor();
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        assert.ok(await detail.evaluate(d=>{
          const bounds=d.closest('.trace-pane').getBoundingClientRect(),heading=d.closest('.trace-root').querySelector('.node-title');
          return heading.getBoundingClientRect().top>=bounds.top&&d.getBoundingClientRect().bottom<=bounds.bottom+1;
        }),'Missing the endpoint of the selected connection');
        await page.locator('.trace-back').press('Enter');
        const previous=await selected();
        for(const [width,height] of [[568,320],[360,740],[390,844]]){
          await page.setViewportSize({width,height});
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
          assert.equal(await selected(),previous);
          assert.equal(await page.locator('.space-label.marker-only').count(),0);
          assert.equal(await page.locator('.space-label[aria-pressed=true]').count(),1);
        }
        await page.setViewportSize({width:640,height:370});
        await page.goto(report+'#galaxy/geometry/object-motion-followed-by-camera-motion/s29');
        await page.locator('.space-label[data-anchor="@step3"]').waitFor();
        assert.equal(await page.locator('.space-label.marker-only').count(),0);
        await page.setViewportSize({width:390,height:844});
        await page.goto(report+'#galaxy/gain/about-38/s54');
        await page.locator('.space-label[data-anchor="@step2"][aria-pressed=true]').waitFor();
        assert.equal(await page.locator('.space-label:not(.marker-only,.distant)').count(),5);
        for(const [width,height] of [[740,360],[844,390]]){
          await page.setViewportSize({width,height});await expanded.waitFor();
          const connection=page.locator('.world-readout .reason-link');
          await connection.waitFor();
          assert.ok(await connection.evaluate(b=>{
            const r=b.getBoundingClientRect();
            return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          }),'The connection to the claim is hidden inside a compact landscape view');
        }
        await page.setViewportSize({width:744,height:390});
        await page.goto(report+'#motion');
        await page.locator('.motion-car').click();
        await page.locator('.scrub').press('Home');await page.locator('.scrub').press('ArrowRight');
        await page.locator('[data-anchor=result]').click();
        const frame=page.url();
        assert.match(frame,/#motion\/_frame-camera-1-result$/);
        await page.reload();await page.locator('[data-anchor=result][aria-pressed=true]').waitFor();
        assert.equal(await page.locator('.motion-car').getAttribute('aria-pressed'),'false');
        assert.equal(await page.locator('.scrub').inputValue(),'1');
        await page.goto('about:blank');await page.goto(frame);
        await page.locator('[data-anchor=result][aria-pressed=true]').waitFor();
        assert.equal(await page.locator('.scrub').inputValue(),'1');
        await page.locator('.example-source').click();
        await page.locator('#sentence-s46.picked').waitFor();
        await page.locator('.passage-map .trace-root[data-node=still]').waitFor();
        await page.locator('#back').click();await expanded.waitFor();
        assert.equal(await page.locator('.scrub').inputValue(),'1');
        assert.equal(await page.locator('.motion-car').getAttribute('aria-pressed'),'false');
        await page.locator('[data-anchor=result][aria-pressed=true]').waitFor();
        assert.ok(await page.locator('.example-source').evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight+1));
        console.log('3D relations, alternate sources, compact steps and return to the same evidence passed.');
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Backup, restore, Markdown, search and source isolation passed.');
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
