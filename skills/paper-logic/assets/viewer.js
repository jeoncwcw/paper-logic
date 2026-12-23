(() => {
'use strict';
const $=id=>document.getElementById(id);
const bundle=JSON.parse($('bundle').textContent);
const {doc,review:r,figures,roles,kinds,levels,meta,live,basis,coherence,status}=bundle;
const index=arr=>new Map(arr.map(o=>[o.id,o]));
const nodes=index(r.nodes),issues=index(r.issues),paras=index(doc.paragraphs),flows=index(r.flow);
const sentences=new Map(),owner=new Map(),sectionFor=new Map(),paraEls=new Map(),sentEls=new Map(),sections=[];
const eqs=new Map();
for(const eq of doc.displays||[]){
  if(!eqs.has(eq.after))eqs.set(eq.after,[]);
  eqs.get(eq.after).push(eq);
}
doc.paragraphs.forEach((p,i)=>{
  p.pos=i;
  p.sentences.forEach(s=>{sentences.set(s.id,s);owner.set(s.id,p)});
});
const marks={supported:'Supported',partial:'Conditional',open:'Insufficient evidence',conflict:'Conflicting evidence',neutral:'Topic'};
const edgeMarks={partial:'Limited scope',open:'Unverified',conflict:'Conflict'};
const match=(a,b)=>a.some(v=>b.includes(v));
const edge=(a,b)=>r.edges.find(e=>e.from===a&&e.to===b);
const serifTitle=doc.title||r.title;
const NS='http://www.w3.org/2000/svg';
const mobile=()=>matchMedia('(max-width:760px)').matches;
function el(tag,cls='',txt){
  const o=document.createElement(tag);
  if(cls)o.className=cls;
  if(txt!==undefined)o.textContent=txt;
  return o;
}
function vec(tag,attrs){
  const o=document.createElementNS(NS,tag);
  for(const [k,v] of Object.entries(attrs||{}))o.setAttribute(k,v);
  return o;
}
function icon(name){
  const v=el('i','ph ph-'+name);v.setAttribute('aria-hidden','true');return v;
}
function btn(txt,cls,action,label=''){
  const b=el('button',cls,txt);b.type='button';
  if(label)b.setAttribute('aria-label',label);
  b.addEventListener('click',action);return b;
}
function action(txt,ico,func,cls='rowlink'){
  const b=btn('',cls,func);b.append(icon(ico),el('span','',txt));return b;
}
function textLink(txt,func){
  const b=btn(txt,'jump',func);b.append(icon('jump'));return b;
}
function fold(heading,fill){
  const d=el('details');d.append(el('summary','',heading));
  d.addEventListener('toggle',()=>{if(d.open&&d.children.length===1)fill(d)});
  return d;
}
function external(label,url){
  if(!url||!url.startsWith('https://'))return el('span','attribution',label);
  const a=el('a','jump',label);a.append(icon('jump'));a.href=url;a.rel='noreferrer noopener';a.target='_blank';return a;
}
function byNumber(pid){return paras.get(pid).pos+1}
function locate(sid,short=false){
  const p=owner.get(sid), s=sentences.get(sid), f=flows.get(p.id);
  const pg=f?.page?(/[–-]/.test(f.page)?'pp. ':'p. ')+f.page:'';
  if(short)return pg||'Paragraph '+byNumber(p.id);
  const file=p.file+(p.file.endsWith('.pdf')?'':', '+(s.line===s.end?'line ':'lines ')+s.line+(s.line===s.end?'':'–'+s.end));
  return (pg?pg+'   ':'')+file;
}
function normalized(text){
  return text.replace(/\\(?:textbf|emph|textit|texttt|textrm|mbox|textsc|underline)\{([^{}]+)\}/g,'$1')
    .replace(/\\([%_&#$])/g,'$1').replace(/~/g,' ').replace(/\\[,;:]|\\ /g,' ')
    .replace(/\\(ref|eqref|[cC]ite\w*)\{([^{}]+)\}/g,(raw,cmd,key)=>{
      const keys=key.split(',').map(s=>s.trim()),isCite=/cite/i.test(cmd);
      const labels=keys.map(k=>r.labels?.[k]??(isCite?k:null));
      if(labels.some(v=>v===null))return raw;
      if(isCite&&labels.every(x=>/^\d+$/.test(x)))labels.sort((a,b)=>Number(a)-Number(b));
      const t=labels.join(', ');
      return cmd==='eqref'?'('+t+')':isCite?'['+t+']':t;
    }).replace(/---/g,'—').replace(/--/g,'–').replace(/\\@/g,'');
}
// Only overflowing display equations need a tab stop for arrow-key scrolling.
const equationSize=new ResizeObserver(entries=>{
  for(const {target} of entries){
    if(!target.isConnected){equationSize.unobserve(target);continue}
    if(target.clientWidth&&target.scrollWidth>target.clientWidth+1)target.tabIndex=0;
    else target.removeAttribute('tabindex');
  }
});
function formula(tex,display=false){
  const span=el('span','math');
  try{
    if(tex.length>9000)throw Error('Long formula');
    katex.render(tex,span,{output:'mathml',displayMode:display,maxSize:12,maxExpand:800,
                           trust:false,strict:'ignore',throwOnError:true});
  }catch{
    span.textContent=tex;span.classList.add('raw-math');
  }
  if(display)equationSize.observe(span);
  return span;
}
function typeset(target,text){
  let start=0;
  for(const m of text.matchAll(/(?<!\\)\$((?:\\.|[^$\\])+?)\$|\\\(([\s\S]*?)\\\)/g)){
    if(m.index>start)target.append(normalized(text.slice(start,m.index)));
    target.append(formula(m[1]||m[2])); start=m.index+m[0].length;
  }
  target.append(normalized(text.slice(start)));
}
const legacy=()=>{
  let choices=r.nodes.filter(n=>['interpretation','conclusion','limit'].includes(n.role));
  if(!choices.length)choices=r.nodes;
  return choices.map(n=>({id:n.id,statement:n.label,why:n.note,verdict:'neutral',cite:roles[n.role],
    links:r.edges.filter(e=>e.to===n.id).map(e=>[e.from,e.to])}));
};
const guided=r.version===3, guide=guided?r.overview:null;
const statements=r.claims||legacy(), contributions=guided?r.contributions:[];
const research=guide?statements.find(c=>c.id===guide.thesis):null;
const findings=guide?guide.findings.map(id=>statements.find(c=>c.id===id)):[];
const remaining=guide?statements.filter(c=>c!==research&&!findings.includes(c)):[];
const claims=guide?[research,...contributions,...findings,...remaining]:statements;
const claimIndex=index(claims);
const isContribution=item=>item&&nodes.get(item.id)?.basis==='contribution';
const labelFor=n=>n.mapLabel||n.label;
const stripPeriod=v=>v.replace(/\.$/,'');
const tagOf=(sid,compact=false)=>{
  const p=owner.get(sid), parts=p.section.split(' › ');
  const title=parts.at(-1).replace(/\.$/,'');
  const tag=parts.slice().reverse().map(part=>r.sections?.[part]).find(Boolean);
  const section=tag?(/^\d/.test(tag)?'§':compact?'App. ':'Appendix ')+tag:'';
  if(compact)return section||locate(sid,true);
  return (section?section+'  ':'')+title;
};
const page=$('page'), paper=$('paper'), analysis=$('analysis'),field=$('field'),dialog=$('drawer');
const desk=$('desk'), gutter=$('gutter');
const articleName=r.mapTitle||'Manuscript';
let state={view:'overview',id:null,sid:null,point:null},trail=[], highlighted=[], activeParas=[];
let currentPara=doc.paragraphs[0],scrollFrame=0,readingWidth=0,trackingSelection=false;
let mapDepth=bundle.initialView==='galaxy';
let depth=false,stage=null,spaceSelection=null,frame=0,showAll=false;
let noticeTimer=0;
function announce(text){
  clearTimeout(noticeTimer);$('notice').textContent=text;
  noticeTimer=setTimeout(()=>$('notice').textContent='',3000);
}
// Mount a single companion over the map. Returning restores the original
// camera, claim path and reading position, including a comparison detour.
let panel='',chatOpen=false,panelScroll=0,spot=null,returnFocus=null,selectedReview='';
const author=$('author'),discussion=$('discussion'),selectionButton=$('selection-actions');
function tagTarget(node,key){
  if(Object.hasOwn(bundle.targets,key))node.dataset.discuss=key;
  return node;
}
function marked(tag,cls,txt,key){return tagTarget(el(tag,cls,txt),key)}
function askItem(key,label='Ask',cls='quiet-action'){
  const b=action(label,'chat',()=>openDiscussion(key),cls);
  b.title='Discuss this passage with Codex or Claude';b.hidden=!Object.hasOwn(bundle.targets,key);return b;
}
function activeTarget(){
  if(panel==='notes'&&spot&&trackingSelection)return spot;
  if(panel==='author'&&selectedReview)return selectedReview;
  const selected=depth&&spaceSelection;
  if(selected){
    if(selected.item)return 'claim:'+selected.item.id;
    if(selected.term!=null)return selected.step!=null?'step:'+state.id+':'+selected.term+':'+selected.step:'term:'+state.id+':'+selected.term;
    if(selected.node)return 'node:'+selected.node;
    if(selected.sid)return selected.sid;
  }
  if(state.view==='precise')return state.link!=null?'edge:'+state.link:state.sid&&state.sid!==nodes.get(state.id).at[0]?state.sid:'node:'+state.id;
  if(state.view==='overview'&&state.step!=null&&state.sid)return bundle.targets['overview:'+state.step]?'overview:'+state.step:state.sid;
  if(state.view==='paragraph')return state.sid||'summary:'+state.id;
  if(state.view==='claim'){
    if(selectedStep())return 'step:'+state.id+':'+state.term+':'+state.step;
    if(state.point)return 'node:'+state.point;
    return 'claim:'+state.id;
  }
  return currentPara.pos>0?currentPara.sentences[0].id:research?'claim:'+research.id:currentPara.sentences[0].id;
}
function dropSpot(){
  if(spot)sentEls.get(spot)?.classList.remove('spotlight');
  spot=null;desk.classList.remove('inspecting');globalThis.CSS?.highlights?.delete('excerpt');
}
function spotlight(sid,quote=''){
  dropSpot();
  const node=sentEls.get(sid);if(!node)return;
  if(desk.classList.contains('wide'))wide(false);
  spot=sid;desk.classList.add('inspecting');node.classList.add('spotlight');
  reveal(sid,true);
  // Match literal manuscript text across markup and clickable references.
  // If TeX has no literal equivalent on screen the whole sentence remains selected.
  if(!quote?.trim()||!globalThis.CSS?.highlights||!globalThis.Highlight)return;
  const inline=el('span');typeset(inline,quote);
  inline.querySelectorAll('annotation,annotation-xml').forEach(n=>n.remove());
  const phrase=inline.textContent.trim();if(!phrase)return;
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  const runs=[];let text='',t;
  while((t=walker.nextNode())){
    if(t.parentElement.closest('.ordinal,annotation,annotation-xml'))continue;
    runs.push({t,start:text.length});text+=t.data;
  }
  const start=text.indexOf(phrase);if(start<0)return;
  const end=start+phrase.length,a=runs.findLast(v=>v.start<=start),b=runs.findLast(v=>v.start<end);
  if(!a||!b)return;
  const range=new Range();range.setStart(a.t,start-a.start);range.setEnd(b.t,end-b.start);
  CSS.highlights.set('excerpt',new Highlight(range));
  const rr=range.getBoundingClientRect(),frame=page.getBoundingClientRect();
  if(rr.height&&rr.height<frame.height-20&&(rr.top<frame.top||rr.bottom>frame.bottom)){
    page.scrollTop+=rr.top-frame.top-Math.max(12,(frame.height-rr.height)*.4);
  }
}
function showPanel(name,restore=true){
  if(panel===name)return;
  if(!panel&&name){
    if(desk.classList.contains('wide'))wide(false);
    panelScroll=page.scrollTop;returnFocus=document.activeElement;
  }
  dropSpot();selectionButton.hidden=true;
  stage?.pause(Boolean(name));
  panel=name;desk.classList.toggle('with-panel',!!name);
  desk.classList.toggle('spatial',depth&&!name);
  $('review').setAttribute('aria-pressed',String(name==='author'));
  $('notes').setAttribute('aria-pressed',String(name==='notes'));
  syncLocation();
  for(const id of ['plot','space-view','analysis','crumb','view-mode','map-guide','precise-map'])$(id).inert=!!name;
  author.hidden=name!=='author';$('notebook').hidden=name!=='notes';
  if(!name){
    if(restore){
      page.scrollTop=panelScroll;
      if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    }
    returnFocus=null;
  }
  updatePosition();writeLocation();
}
const closePanel=()=>{if(panel)showPanel('')};
function leaveChat(){
  if(!chatOpen)return;
  chatOpen=false;desk.classList.remove('chat-open');
  discussion.classList.remove('engaged','roomy');
  chat.conceal();dropSpot();
  if(panel==='author')restoreReview();
  else if(state.sid&&trackingSelection)reveal(state.sid,true);
}
const readSentence=sid=>openPara(owner.get(sid).id,sid);
const bridge=paperBridge(bundle);
const book=paperNotebook({bundle,bridge,el,btn,action,icon,typeset,owner,sentences,byNumber,tagOf,activeTarget,
  container:$('notebook'),locate:spotlight,read:readSentence,show:()=>showPanel('notes'),close:closePanel,
  resume:(...args)=>chat.resume(...args),announce,onView:writeLocation,onMarks:keys=>{
    const changed=keys.length!==reviewed.size||keys.some(k=>!reviewed.has(k));
    reviewed.clear();for(const k of keys)reviewed.add(k);
    if(changed&&panel==='author')drawReview();
  }});
const atlasMap=paperArgument({bundle,el,btn,action,icon,typeset,owner,sentences,nodes,flows,claims,
  claimIndex,research,tagOf,byNumber,previewLink,tagTarget,askItem,openClaim,openPara,showWorks,
  nodeKind,openSpaceExample,exhibits,edgeMarks,marks,book,
  read:readSentence,review:openAuthor,retreat,updateURL:writeLocation,hasTrail:()=>!!trail.length,
  outline:showOutline,vec,trace,selectOnMap,networkScreen,
  step:(i,sid)=>{
    state.step=i;state.sid=sid;
    dropSpot();highlight(!!sid);updatePosition();writeLocation();followFocus();
  },
  source:sid=>{state.sid=sid;dropSpot();highlight(true);updatePosition();writeLocation();followFocus()}
});
const chat=paperDiscussion({bundle,el,btn,action,icon,typeset,normalized,owner,sentences,nodes,book,bridge,
  byNumber,tagOf,container:discussion,spotlight,read:readSentence,close:leaveChat,copyText,announce,
  getFocus:()=>{
    if(panel==='author'||trackingSelection||!currentPara)return activeTarget();
    const sid=flows.get(currentPara.id)?.main?.[0]||currentPara.sentences[0].id;
    return currentPara.pos===0&&state.view==='overview'&&state.step==null?activeTarget():sid;
  },open:openDiscussion,returnTo:restoreQuestionSource,
  onModel:()=>{
    if(live.agent!=='codex')return;
    const box=$('review-control');
    if(box&&state.view==='paragraph')liveControl(paras.get(state.id),box);
  },
  onPair:(first,other)=>{
    for(const el of $('paper').querySelectorAll('.pair-primary,.pair-compared'))el.classList.remove('pair-primary','pair-compared');
    sentEls.get(first)?.classList.add('pair-primary');
    sentEls.get(other)?.classList.add('pair-compared');
  }});
function restoreQuestionSource(target){
  const sid=bundle.targets[target]?.ids?.[0];
  if(!sid||!owner.has(sid))return;
  if(state.sid===sid&&activeTarget()===target){reveal(sid,true);return}
  const [kind,id,part,at]=target.split(':');
  if(kind==='node'&&nodes.has(id)){trace(id,sid);return}
  if(kind==='edge'&&r.edges[id]){trace(r.edges[id].to,null,Number(id));return}
  if(kind==='claim'&&claimIndex.has(id)){openClaim(id,null,true,sid);return}
  if(kind==='overview'&&guide?.path?.[id]){
    navigate({view:'overview',id:null,step:Number(id),point:null,sid});return;
  }
  if(['step','term'].includes(kind)&&claimIndex.get(id)?.terms?.[part]){
    navigate({view:'claim',id,point:null,term:Number(part),step:Number(at||0),sid});
    showInAnalysis(analysis.querySelector('.proof-step[aria-pressed=true]'),45);return;
  }
  // Like a bookmark, resuming a saved thread never triggers live reassessment.
  navigate({view:'paragraph',id:owner.get(sid).id,point:null,sid});
}
function followFocus(){
  if(chatOpen)chat.follow(activeTarget());
}
function openDiscussion(key,excerpt='',other=''){
  if(!Object.hasOwn(bundle.targets,key))key=state.sid||currentPara.sentences[0].id;
  if(desk.classList.contains('wide'))wide(false);
  chatOpen=true;desk.classList.add('chat-open');discussion.classList.add('engaged');
  chat.select(key,excerpt,other);
  const sid=bundle.targets[key].ids[0];
  if(excerpt||!trackingSelection||sid!==state.sid)spotlight(sid,excerpt);
  else reveal(sid,true);
  chat.typing();
}
$('notes').onclick=()=>panel==='notes'?closePanel():book.open();
$('review').onclick=()=>panel==='author'?closePanel():openAuthor();
// Selecting a phrase never triggers paragraph navigation or sends a request.
let pendingSelection=null;
function inspectSelection(){
  selectionButton.hidden=true;pendingSelection=null;
  const s=getSelection();
  if(s.isCollapsed||!s.rangeCount||dialog.open)return;
  const range=s.getRangeAt(0),parent=n=>(n.nodeType===Node.ELEMENT_NODE?n:n.parentElement)?.closest('[data-discuss]');
  const a=parent(range.startContainer),b=parent(range.endContainer);
  if(!a||a!==b||a.closest('[hidden],[inert]'))return;
  const excerpt=s.toString().trim();
  if(!excerpt||excerpt.length>600)return;
  pendingSelection={key:a.dataset.discuss,excerpt};
  const rect=range.getBoundingClientRect();selectionButton.hidden=false;
  const w=selectionButton.offsetWidth,h=selectionButton.offsetHeight;
  selectionButton.style.left=Math.max(8,Math.min(innerWidth-w-8,rect.left+(rect.width-w)/2))+'px';
  selectionButton.style.top=(rect.top>h+14?rect.top-h-7:Math.min(rect.bottom+7,innerHeight-h-7))+'px';
}
document.addEventListener('selectionchange',inspectSelection);
document.addEventListener('click',ev=>{
  if(ev.detail&&!getSelection().isCollapsed&&ev.target.closest('[data-discuss]')&&pendingSelection){
    ev.preventDefault();ev.stopPropagation();
  }
},true);
document.addEventListener('scroll',()=>{selectionButton.hidden=true},true);
selectionButton.onpointerdown=e=>e.preventDefault();
$('note-selection').onclick=()=>{
  if(!pendingSelection)return;
  const {key,excerpt}=pendingSelection;getSelection().removeAllRanges();book.newNote(key,excerpt);
};
$('ask-selection').onclick=()=>{
  if(!pendingSelection)return;
  const {key,excerpt}=pendingSelection;getSelection().removeAllRanges();openDiscussion(key,excerpt);
};
async function copyText(text,success){
  try{await navigator.clipboard.writeText(text);announce(success)}
  catch{
    const a=el('textarea');a.value=text;a.readOnly=true;a.setAttribute('aria-label','Text to copy');
    popup('Copy to clipboard').append(a);a.select();
  }
}
// Keep the author queue separate from the reader's main line of argument.
const reviews=[
  {id:'issues',title:'Revisions',rows:r.issues.map(i=>({key:'issue:'+i.id,summary:i.title,level:levels[i.level],why:i.why,at:i.at,issue:i}))},
  {id:'scope',title:'Claim scope',rows:statements.filter(c=>edgeMarks[c.verdict]).map(c=>({
    key:'scope:'+c.id,summary:c.statement,level:marks[c.verdict],why:c.why,claim:c,
    at:[...new Set([...nodes.get(c.id).at.slice(0,1),...c.links.filter(pair=>edgeMarks[edge(...pair).status]).map(([a])=>nodes.get(a).at[0])])]}))},
  {id:'flow',title:'Flow',rows:r.flow.filter(f=>f.flags?.length).map(f=>({
    key:'note:'+f.id,summary:f.point,level:coherence[f.coherence],why:f.note,at:f.flags}))},
  {id:'checks',title:'Evidence',rows:r.checks.map((c,i)=>({key:'check:'+i,summary:c.claim,level:status[c.status],why:c.why,at:c.at,check:c}))
    .sort((a,b)=>Number(a.check.status==='supported')-Number(b.check.status==='supported'))}
].filter(g=>g.rows.length);
let reviewTab=reviews[0]?.id,reviewSid='',reviewOffset=0;
const reviewed=new Set();
function restoreReview(){if(reviewSid)spotlight(reviewSid)}
function openAuthor(id){
  showPanel('author');
  if(id&&r.issues.some(i=>i.id===id)){
    reviewTab='issues';selectedReview='issue:'+id;reviewOffset=0;
  }
  drawReview();
}
function reviewDetail(where,row){
  const {issue,claim,at,check}=row;
  const selectSource=(sid,locateText=true)=>{
    reviewSid=sid;if(locateText)spotlight(sid);
    for(const option of where.querySelectorAll('[data-review-sid]'))option.setAttribute('aria-pressed',String(option.dataset.reviewSid===sid));
  };
  const bar=el('div','review-sources');
  const sorted=[at[0],...at.slice(1).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)))];
  const primary=sorted[0],others=sorted.slice(1);
  function passage(sid,preview){
    const choice=btn('','review-source',()=>selectSource(sid));
    choice.title=tagOf(sid)+'  '+normalized(sentences.get(sid).text);
    choice.dataset.reviewSid=sid;
    choice.append(el('span','',sid.toUpperCase()),icon('jump'));
    if(preview){
      const text=el('span','review-quotation');
      typeset(text,sentences.get(sid).text);
      choice.append(text);
    }
    return choice;
  }
  const primaryLink=passage(primary,false);
  primaryLink.setAttribute('aria-label','Focus on '+primary.toUpperCase());
  bar.append(primaryLink);
  const related=el('div','review-related');
  related.hidden=true;
  if(others.length){
    const more=btn('','related-toggle',()=>{
      related.hidden=!related.hidden;
      more.setAttribute('aria-expanded',String(!related.hidden));
      if(related.hidden&&reviewSid!==primary)selectSource(primary);
    });
    more.setAttribute('aria-expanded','false');
    more.append(others.length+' related '+(others.length===1?'passage':'passages'),icon('down'));
    bar.append(more);
    for(const sid of others)related.append(passage(sid,true));
  }
  bar.append(el('span','space'),action('Read paragraph','book',()=>readSentence(reviewSid),'quiet-action'));
  where.append(bar,related,marked('p','review-reason',row.why,row.key));
  if(issue){
    const instruction=marked('p','repair',issue.action,'repair:'+issue.id);
    instruction.prepend(el('strong','','Suggested edit '));
    where.append(instruction);
    if(issue.rewrite){
      const proposed=el('details','proposed');
      const text=marked('blockquote','','','rewrite:'+issue.id);
      typeset(text,issue.rewrite);
      proposed.append(el('summary','','Proposed wording'),text,
        action('Copy wording','copy',()=>copyText(issue.rewrite,'Proposed wording copied.'),'quiet-action'),
        askItem('rewrite:'+issue.id,'Discuss wording'));
      proposed.ontoggle=()=>{if(proposed.open)selectSource(primary)};
      where.append(proposed);
    }
    if(issue.logic){
      const logic=el('details','review-logic');
      logic.append(el('summary','','Reasoning'),marked('p','inference',issue.logic,'logic:'+issue.id));
      where.append(logic);
    }
  }
  if(check)where.append(external(check.source,check.url));
  if(claim)where.append(action('Trace this claim','path',()=>followClaim(claim,at)));
  exhibits(where,at);
  const actions=el('div','review-actions');
  const acknowledge=btn('','quiet-action',()=>{
    if(reviewed.has(row.key))reviewed.delete(row.key);else reviewed.add(row.key);
    updateCheck();book.mark(row.key,row.at[0],row.summary,reviewed.has(row.key));
  });
  function updateCheck(){
    const seen=reviewed.has(row.key);
    acknowledge.replaceChildren(icon('check'),seen?'Reviewed':'Mark reviewed');
    acknowledge.setAttribute('aria-pressed',String(seen));acknowledge.title='Remember this review decision locally';
    where.parentElement.classList.toggle('reviewed',seen);
  }
  updateCheck();actions.append(acknowledge,action('Add note','pen',()=>book.newNote(row.key),'quiet-action'));where.append(actions);
  selectSource(at.includes(reviewSid)?reviewSid:at[0]);
}
function drawReview(){
  const top=el('div','comp-head'),close=btn('','icon',closePanel,'Close review');
  close.append(icon('x'));
  top.append(el('h2','sr-only','Author review'));
  const group=reviews.find(g=>g.id===reviewTab);
  if(group){
    const copy=action('Copy notes','copy',()=>{
    const rows=group.rows.map(row=>'- ['+(reviewed.has(row.key)?'x':' ')+'] '+row.summary+' ('+row.at.join(', ')+')\n  '+
      [row.why,row.issue?.logic,row.issue?.action,row.issue?.rewrite,row.check?.source].filter(Boolean).join('\n  '));
    copyText('# '+serifTitle+'\n\n## '+group.title+'\n\n'+rows.join('\n\n'),'Review notes copied.');
    },'quiet-action');
    copy.title='Copy notes';copy.setAttribute('aria-label','Copy notes');
    top.append(copy);
  }
  top.append(close);author.replaceChildren(top);
  if(!group){author.append(el('p','empty-review','There are no review notes for this manuscript.'));return}
  const tabs=el('nav','review-tabs'),list=el('div','review-list');
  list.onscroll=()=>{reviewOffset=list.scrollTop};
  for(const g of reviews){
    const tab=btn(g.title,'',()=>{
      if(g.id===reviewTab)return;
      reviewTab=g.id;reviewOffset=0;selectedReview='';reviewSid='';drawReview();
    });
    tab.id='review-'+g.id;tab.setAttribute('aria-pressed',String(group===g));
    tab.append(el('span','',g.rows.length));tabs.append(tab);
  }
  tabs.setAttribute('aria-label','Review categories');top.prepend(tabs,el('span','space'));
  author.append(list);
  if(!group.rows.some(row=>row.key===selectedReview))selectedReview=group.rows[0].key;
  for(const row of group.rows){
    const box=el('article','review-item'),head=btn('','review-title',()=>{
      const target=head.getBoundingClientRect().top;
      if(selectedReview===row.key){
        head.setAttribute('aria-expanded','false');head.lastChild.replaceWith(icon('next'));
        details.hidden=true;selectedReview='';reviewSid='';dropSpot();return;
      }
      selectedReview=row.key;reviewSid='';drawReview();
      const active=author.querySelector('.review-title[aria-expanded=true]');
      const viewport=author.querySelector('.review-list');
      viewport.scrollTop+=active.getBoundingClientRect().top-Math.min(target,viewport.getBoundingClientRect().top+18);
      active.focus({preventScroll:true});
    });
    const on=selectedReview===row.key,sid=row.at[0];
    box.classList.toggle('reviewed',reviewed.has(row.key));
    head.setAttribute('aria-expanded',String(on));
    const item=el('span','review-item-label');
    const meta=el('small','',tagOf(sid,true)+'   Paragraph '+byNumber(owner.get(sid).id));
    meta.append(el('span','note-level',row.level));
    item.append(meta,el('strong','',row.summary));
    head.append(item,icon(on?'down':'next'));
    const details=el('div','review-body');details.hidden=!on;
    box.append(head,details);list.append(box);
    if(on)reviewDetail(details,row);
  }
  list.scrollTop=reviewOffset;
  const open=list.querySelector('[aria-expanded=true]');
  if(open&&open.getBoundingClientRect().top>=list.getBoundingClientRect().bottom-40)list.scrollTop+=open.getBoundingClientRect().top-list.getBoundingClientRect().top;
}
function buildPaper(){
  $('title').textContent=normalized(serifTitle);
  let prior=[];
  const frag=document.createDocumentFragment();
  const edition=doc.edition;
  if(edition&&typeof edition.credit==='string'&&/^\d{4}\.\d{4,5}(v\d+)?$/.test(edition.arxiv)){
    const line=el('div','source-credit',edition.credit+' ');
    const link=external('arXiv '+edition.arxiv,'https://arxiv.org/abs/'+edition.arxiv);
    link.title=edition.title||'Open the published paper';
    line.append(link);frag.append(line);
  }
  insertFigures(frag,'title');
  for(const p of doc.paragraphs){
    const parts=p.section.split(' › ').map(normalized);
    for(let j=0;j<parts.length;j++){
      if(prior.slice(0,j+1).join('\n')===parts.slice(0,j+1).join('\n'))continue;
      const label=parts[j];
      if(!label||label==='Main text'||label==='본문')continue;
      const heading=el('h'+Math.min(4,2+j));
      const sectionTag=r.sections?.[label]||'';
      if(sectionTag)heading.append(el('span','section-no',sectionTag));
      heading.append(label);
      sections.push({label,tag:sectionTag,level:j,el:heading,p});
      frag.append(heading);
    }
    prior=parts;
    sectionFor.set(p.id,parts[0]||'Main text');
    const par=el('div','par');par.id='para-'+p.id;par.dataset.pid=p.id;
    par.setAttribute('role','group');
    const name=flows.get(p.id)?.point||p.section;
    par.setAttribute('aria-label','Paragraph '+byNumber(p.id));
    const no=btn(String(byNumber(p.id)),'margin',ev=>{
      ev.stopPropagation();openPara(p.id,null,'if-needed');
    },'Paragraph '+byNumber(p.id)+'. '+name);
    no.setAttribute('aria-pressed','false');no.title='Analyze paragraph '+byNumber(p.id);par.append(no);
    p.sentences.forEach((s,i)=>{
      const t=el('span','s');t.dataset.sid=s.id;t.id='sentence-'+s.id;
      t.title=locate(s.id)+'  /  Sentence '+(i+1);
      const seq=el('span','ordinal',String(i+1));seq.setAttribute('aria-hidden','true');
      t.append(seq);typeset(t,s.text);linkReferences(t);linkCitations(t,s);tagTarget(t,s.id);par.append(t,' ');sentEls.set(s.id,t);
      for(const eq of eqs.get(s.id)||[]){
        const display=el('div','display-math');
        display.append(formula(eq.tex,true));
        const tag=r.equationNumbers?.[s.id]||r.labels?.[eq.key];
        if(tag)display.append(el('span','eq-number','('+tag+')'));
        par.append(display);
      }
    });
    par.addEventListener('click',ev=>{
      if(!window.getSelection().isCollapsed)return;
      const sid=ev.target.closest('[data-sid]')?.dataset.sid;
      if(chatOpen&&sid&&chat.pairing()){chat.fromPaper(sid);return}
      if(panel&&sid)showPanel('',false);
      if(state.view==='precise'&&state.catalog==='graph'&&sid&&selectOnMap(sid))return;
      if(state.view==='paragraph'&&state.id===p.id&&sid){pickSentence(sid,false);return}
      openPara(p.id,sid||null,'if-needed');
    });
    par.addEventListener('pointerenter',()=>previewPara(p));
    par.addEventListener('pointerleave',()=>previewPara(null));
    frag.append(par);paraEls.set(p.id,par);insertFigures(frag,p.id);
  }
  paper.append(frag);updatePosition();
}
for(const event of ['pointerover','pointerout'])paper.addEventListener(event,e=>{
  if(e.pointerType==='touch'||state.view!=='paragraph')return;
  const sid=e.target.closest('.reading .s')?.dataset.sid;
  if(sid)analysis.querySelector('.track-point[data-sentence="'+sid+'"]')?.cue?.(event==='pointerover');
});
$('paper-node').onclick=()=>{
  if(state.view==='precise'&&state.catalog!=='trace')return trace(state.id,state.sid);
  const graph=(state.view==='paragraph'?analysis:$('precise-map')).querySelector('.trace-root');
  if(!graph)return;
  const pane=graph.closest('.trace-pane,#analysis'),diagram=graph.parentElement;
  (diagram.offsetHeight<pane.clientHeight-50?diagram:graph).scrollIntoView({block:'center'});
};
function updatePosition(){
  scrollFrame=0;
  const readingId=spot||(depth&&spaceSelection?spaceSelection.sid:state.sid);
  if(page.clientWidth===readingWidth&&readingId){
    const s=sentEls.get(readingId).getBoundingClientRect(),frame=page.getBoundingClientRect();
    trackingSelection=s.bottom>frame.top&&s.top<frame.bottom;
  }else if(!readingId)trackingSelection=false;
  let low=0,high=doc.paragraphs.length,cut=page.getBoundingClientRect().top+Math.min(108,page.clientHeight*.28);
  while(low+1<high){
    const m=(low+high)>>1;
    if(paraEls.get(doc.paragraphs[m].id).getBoundingClientRect().top<cut)low=m;else high=m;
  }
  currentPara=doc.paragraphs[low];
  const p=readingId&&trackingSelection?owner.get(readingId):currentPara;
  const chosenId=readingId;
  const chosen=chosenId&&owner.get(chosenId)===p?chosenId:p.sentences[0].id;
  const section=sectionFor.get(p.id),ref=r.sections?.[section];
  const compact=ref?(/^\d/.test(ref)?'§'+ref:'App. '+ref):section;
  const name=$('section-name');
  if(name.dataset.full!==section){
    name.dataset.full=section;
    name.replaceChildren(el('span','chapter-title',section),el('span','chapter-short',compact.length<=16?compact:'Contents'));
    $('toc').title=section+'. Open contents';
  }
  const location=locate(chosen).replace(/^pp?\. [\d–-]+\s+/,'');
  const selected=chosen===readingId&&trackingSelection;
  $('file').textContent=(selected?'¶'+byNumber(p.id)+'   ':'')+location;
  $('file').title=selected?chosen.toUpperCase()+'  /  '+tagOf(chosen)+'  /  '+location:location;
  const marker=$('paper-node');
  marker.hidden=!selected||!!panel||depth||!['paragraph','precise'].includes(state.view);
  if(!marker.hidden){
    const inline=state.view==='paragraph';
    const n=atlasMap.nodeAt(chosen,inline?state.node:state.id);
    const key=n?.id||chosen;
    if(marker.dataset.node!==key){
      marker.dataset.node=key;
      marker.replaceChildren(el('span','',n?labelFor(n):'Sentence connections'),icon('path'));
      marker.title='Show connections for '+(n?n.label:chosen.toUpperCase());
    }
  }
  const f=flows.get(p.id);
  $('page-number').textContent=f?.page?(/[–-]/.test(f.page)?'pp. ':'p. ')+f.page:'Paragraph '+byNumber(p.id);
  $('progress').style.width=(100*page.scrollTop/Math.max(1,page.scrollHeight-page.clientHeight))+'%';
}
// Match the saved reading to deliberate manuscript scrolling. A camera
// jump, in-page link or resize must never select a new paragraph for the user.
const follow=$('follow');
let scrollingByHand=false,followTimer;
function syncPassage(){
  scrollingByHand=false;
  if(panel||dialog.open||state.view!=='paragraph'||follow.getAttribute('aria-pressed')!=='true')return;
  const pageRect=page.getBoundingClientRect(),focus=pageRect.top+pageRect.height*.33;
  let p=currentPara;
  while(p.pos+1<doc.paragraphs.length){
    const after=doc.paragraphs[p.pos+1];
    if(paraEls.get(after.id).getBoundingClientRect().top>focus)break;
    p=after;
  }
  const rect=paraEls.get(p.id).getBoundingClientRect();
  if(rect.bottom<pageRect.top||rect.top>pageRect.bottom||p.id===state.id)return;
  const sid=flows.get(p.id)?.main?.[0]||p.sentences[0].id;
  navigate({view:'paragraph',id:p.id,point:null,sid},{push:false,scroll:false});
}
follow.onclick=()=>{
  const value=follow.getAttribute('aria-pressed')!=='true';
  follow.setAttribute('aria-pressed',String(value));
  follow.lastElementChild.textContent=value?'Following':'Follow text';
  if(value){updatePosition();syncPassage()}
};
function armScroll(){
  if(follow.getAttribute('aria-pressed')!=='true')return;
  scrollingByHand=true;
  clearTimeout(followTimer);
  followTimer=setTimeout(()=>{scrollingByHand=false},350);
}
for(const name of ['wheel','touchmove','keydown'])page.addEventListener(name,armScroll,{passive:true});
page.addEventListener('pointerdown',ev=>{if(ev.target===page)armScroll()},{passive:true});
page.addEventListener('scroll',()=>{
  if(!scrollFrame)scrollFrame=requestAnimationFrame(updatePosition);
  if(!scrollingByHand)return;
  clearTimeout(followTimer);followTimer=setTimeout(syncPassage,135);
},{passive:true});
function reveal(sid,ifNeeded=false){
  if(!sid)return;
  clearTimeout(followTimer);scrollingByHand=false;
  const s=sentEls.get(sid),pr=page.getBoundingClientRect(),p=paraEls.get(owner.get(sid).id).getBoundingClientRect();
  const rect=s.getBoundingClientRect(),h=pr.height;
  if(ifNeeded&&rect.top>=pr.top+8&&rect.bottom<=pr.bottom-12){
    // Two different citations can fit in the same viewport. The footer
    // and chapter still need to follow the new source without a scroll event.
    updatePosition();return;
  }
  const display=s.nextElementSibling?.classList.contains('display-math')?s.nextElementSibling.getBoundingClientRect().height+25:0;
  let top=p.height<h*.83?p.top-Math.min(74,(h-p.height)*.41):rect.top-Math.max(16,Math.min((h-rect.height-display)*.44,h*.34));
  // Keep the local heading with a short paragraph without showing the tail of the preceding line.
  const heading=paraEls.get(owner.get(sid).id).previousElementSibling;
  if(heading?.matches('h2,h3,h4')&&top<=p.top){
    const edge=heading.getBoundingClientRect().top-18;
    if(edge>=top-10&&rect.bottom+display<edge+h-8)top=edge;
    else if(top<heading.getBoundingClientRect().bottom+4)top=p.top-12;
  }
  if(p.top<top&&h>110){
    let nearest=top,dist=18;
    for(const line of paraEls.get(owner.get(sid).id).querySelectorAll(':scope > .s')){
      for(const box of line.getClientRects()){
        const aim=box.top-6,d=Math.abs(aim-top);
        if(d<dist&&aim<rect.top-3&&rect.bottom+display<aim+h-6){nearest=aim;dist=d}
      }
    }
    top=nearest;
  }
  page.scrollTop+=top-pr.top;updatePosition();
}
function previewPara(p){
  if(depth||state.view!=='overview')return;
  const ids=p?(flows.get(p.id)?.topics||[]):[];
  $('vertices').querySelectorAll('[data-node]').forEach(o=>o.classList.toggle('near',ids.includes(o.dataset.node)));
}
function previewLink(b,sid){
  const t=sentEls.get(sid);if(!t)return;
  b.addEventListener('pointermove',e=>{if(e.pointerType!=='touch')t.classList.add('peek')});
  b.addEventListener('pointerleave',()=>t.classList.remove('peek'));
}
function highlight(scroll){
  for(const t of highlighted)t.classList.remove('key','picked','weak','peek');
  for(const t of activeParas){t.classList.remove('reading','current','linked','context');t.querySelector('.margin').setAttribute('aria-pressed','false')}
  highlighted=[];activeParas=[];
  paper.querySelectorAll('.peek').forEach(t=>t.classList.remove('peek'));
  const mark=(sid,name)=>{
    const t=sentEls.get(sid);if(!t)return;
    t.classList.add(name);highlighted.push(t);
    const p=t.parentElement;p.classList.add('linked');activeParas.push(p);
  };
  if(state.view==='paragraph'){
    const p=paraEls.get(state.id),f=flows.get(state.id);
    p.classList.add('reading','current');p.querySelector('.margin').setAttribute('aria-pressed','true');activeParas.push(p);
    p.classList.toggle('context',!f?.main?.length);
    f?.main?.forEach(s=>mark(s,'key'));
    f?.flags?.forEach(s=>mark(s,'weak'));
  }else if(depth&&spaceSelection){
    mark(spaceSelection.sid,'key');
    if(spaceSelection.warn)mark(spaceSelection.sid,'weak');
  }else if((state.view==='precise'||state.view==='overview')&&state.sid){
    mark(state.sid,'key');
  }else if(state.view==='claim'){
    const step=selectedStep();
    const id=step?.node||state.point||state.id;
    // A claim may cite a whole paragraph. Keep only the selected
    // sentence highlighted, just as it is in the 3D view.
    if(state.sid)mark(state.sid,'key');
    const pair=claimIndex.get(state.id).links.find(([a])=>a===id);
    if(pair&&edgeMarks[edge(...pair).status])mark(state.sid,'weak');
  }
  const pick=depth&&spaceSelection?spaceSelection.sid:state.sid;
  if(pick)mark(pick,'picked');
  if(scroll&&pick)reveal(pick,scroll==='if-needed');
}
function updateSeparator(){
  const m=mobile();
  gutter.setAttribute('aria-orientation',m?'horizontal':'vertical');
  gutter.setAttribute('aria-label',m?'Adjust manuscript height':'Adjust manuscript width');
  gutter.setAttribute('aria-valuenow',String(Math.round((m?$('reader').clientHeight/desk.clientHeight:$('reader').clientWidth/desk.clientWidth)*100)));
}
function resizeTo(n){
  n=Math.min(65,Math.max(35,n));const m=mobile();
  if(m)desk.style.setProperty('--height',n+'%');else desk.style.setProperty('--split',n+'%');
  updateSeparator();schedule();
}
gutter.onpointerdown=e=>{gutter.setPointerCapture(e.pointerId);desk.classList.add('dragging')};
gutter.onpointermove=e=>{
  if(!gutter.hasPointerCapture(e.pointerId))return;
  resizeTo(100*(mobile()?e.clientY/desk.clientHeight:e.clientX/desk.clientWidth));
};
gutter.onlostpointercapture=()=>desk.classList.remove('dragging');
gutter.onkeydown=e=>{
  const v=Number(gutter.getAttribute('aria-valuenow'));
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();resizeTo(v+(['ArrowLeft','ArrowUp'].includes(e.key)?-3:3))}
};
gutter.ondblclick=()=>{
  desk.style.removeProperty(mobile()?'--height':'--split');updateSeparator();schedule();
};
function wide(on){
  desk.classList.toggle('wide',on);
  const b=$('wide'),name=on?'Show manuscript':'Expand map';
  b.title=!on&&state.view==='paragraph'?'Expand analysis':name;b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(on));
  b.replaceChildren(icon(on?'min':'max'));schedule();
  if(state.view==='precise')atlasMap.centerNode($('precise-map').querySelector('.trace-root'));
  if(state.view==='paragraph')revealStep();
}
$('wide').onclick=()=>{
  const on=!desk.classList.contains('wide');
  if(state.catalog==='graph')state.camera.wide=on;
  wide(on);
};


// The article stays mounted. A single location controls its highlights and the map.
function navigate(next,{push=true,scroll=true,spatial=false}={}){
  if(panel)showPanel('',false);
  dropSpot();
  if(push&&(state.view!==next.view||state.id!==next.id||spatial!==depth||state.link!==next.link||state.catalog&&state.catalog!=='trace')){
    trail.push({state:{...state},left:page.scrollTop,right:rightPage().scrollTop,depth});
    if(trail.length>32)trail.shift();
  }
  if(!['overview','precise','outline'].includes(next.view)&&!spatial&&desk.classList.contains('wide'))wide(false);
  state=next;depth=spatial;paint(scroll);
}
function selectedStep(){
  if(state.term==null||state.step==null)return null;
  return claimIndex.get(state.id)?.terms?.[state.term]?.steps?.[state.step];
}
function root(restore=false){
  if(restore){
    const top=trail.find(o=>o.state.view==='overview');
    if(top)page.scrollTop=top.left;
  }
  trail=[];navigate({view:'overview',id:null,point:null,sid:null},{push:false,scroll:false});
}
function retreat(){
  const old=trail.pop();
  if(!old){root();return}
  navigate(old.state,{push:false,scroll:false,spatial:old.depth});
  page.scrollTop=old.left;rightPage().scrollTop=old.right;updatePosition();updateTrailLabel();
}
function openClaim(id,point=null,push=true,sid=null){
  const n=nodes.get(point||id);
  navigate({view:'claim',id,point,sid:n.at.includes(sid)?sid:n.at[0]},{push});
  if(point)showInAnalysis($('evidence-'+point),170);
}
function followClaim(claim,ids){
  // Keep the evidence the reader started from if it belongs to this path.
  const candidates=[claim.id,...claim.links.map(([from])=>from)];
  for(const sid of [state.sid,...ids]){
    if(claim.terms&&!nodes.get(claim.id).at.includes(sid)){
      for(const [term,t] of claim.terms.entries()){
        const step=t.steps.findIndex(s=>s.sid===sid);
        if(step<0)continue;
        navigate({view:'claim',id:claim.id,point:null,term,step,sid});
        showInAnalysis(analysis.querySelector('.proof-step[aria-pressed=true]'),45);
        return;
      }
    }
    const node=candidates.find(n=>nodes.get(n).at.includes(sid));
    if(node){openClaim(claim.id,node===claim.id?null:node,true,sid);return}
  }
  openClaim(claim.id);
}
function openPara(pid,sid=null,scroll=true,push=true,node=''){
  const p=paras.get(pid);
  if(!node&&state.view==='precise'&&nodes.get(state.id).at.includes(sid))node=state.id;
  navigate({view:'paragraph',id:pid,node,point:null,sid:sid||flows.get(pid)?.main?.[0]||p.sentences[0].id},{scroll,push});
  revealStep(true);
  if(live)ensureReading(pid);
}
function showInAnalysis(target,reserve=15){
  if(!target)return;
  const a=analysis.getBoundingClientRect(),b=target.getBoundingClientRect();
  if(b.top<a.top||b.bottom>a.bottom-reserve)analysis.scrollTop+=b.top-a.top-a.height*.19;
}
function revealStep(preferMain=false){
  const b=analysis.querySelector('.track-point[aria-pressed=true]');
  if(!b)return;
  const rect=e=>e.getBoundingClientRect(),a=rect(analysis),box=rect(b);
  const root=rect(analysis.querySelector('.paragraph-hub')),detail=rect(analysis.querySelector('.reading-detail'));
  const top=Math.min(root.top,box.top),end=Math.max(root.bottom,box.bottom);
  if(top>=a.top&&end<=a.bottom)return;
  let start=top;
  if(end-top+12>a.height){
    if(preferMain)start=root.top;
    else if(box.top>root.top)start=end-a.height+6;
  }
  analysis.scrollTop+=start-a.top-Math.max(6,Math.min(34,a.height-(detail.bottom-start)-8));
}
function pickSentence(sid,scroll=true){
  dropSpot();state.node='';state.sid=sid;highlight(scroll);updatePosition();writeLocation();followFocus();
  analysis.querySelector('.paragraph-sheet')?.update();
  revealStep();
}
function shift(delta){
  if(state.view==='claim'){
    const i=claims.findIndex(c=>c.id===state.id);
    openClaim(claims[(i+delta+claims.length)%claims.length].id,null,false);
  }else if(state.view==='paragraph'){
    const j=byNumber(state.id)-1+delta;
    if(doc.paragraphs[j])openPara(doc.paragraphs[j].id,null,true,false);
  }
}
$('prev').onclick=()=>shift(-1);$('next').onclick=()=>shift(1);$('back').onclick=retreat;
$('skip-text').onclick=()=>{if(desk.classList.contains('wide'))wide(false);page.focus()};
$('skip-notes').onclick=()=>$('atlas').focus();
$('home').onclick=()=>{
  if(panel)closePanel();
  wide(false);page.scrollTop=0;trail=[];
  navigate({view:'overview',id:null,point:null,sid:null},{push:false,scroll:false,spatial:bundle.initialView==='galaxy'});
};
if(live&&location.search==='?library=1'){
  const home=$('home');
  home.replaceChildren(icon('back'),'Library');
  home.setAttribute('aria-label','Return to library');
  home.onclick=()=>history.back();
}
$('read-current').onclick=()=>{
  const sid=spot||(depth&&spaceSelection?.sid)||state.sid;
  const row=sid&&sentEls.get(sid)?.getBoundingClientRect(),viewport=page.getBoundingClientRect();
  const here=row&&row.bottom>viewport.top&&row.top<viewport.bottom&&row.width;
  if(!panel&&here&&state.view==='paragraph'){analysis.scrollTop=0;return}
  openPara(here?owner.get(sid).id:currentPara.id,here?sid:null,'if-needed');
};
$('overview').onclick=()=>{
  if(panel){closePanel();if(state.view!=='paragraph')return}
  if(state.view==='paragraph'){
    const last=trail.findLastIndex(o=>o.state.view!=='paragraph');
    if(last>=0){trail.length=last+1;retreat();return}
  }
  if(!mapDepth){root(true);return}
  trail=[];navigate({view:'overview',id:null,point:null,sid:null},{push:false,scroll:false,spatial:true});
};
function showOutline(){
  navigate({view:'outline',id:null,sid:null},{scroll:false});
}
function selectOnMap(sid,preferred=state.id,jump=false){
  const n=atlasMap.nodeAt(sid,preferred);
  if(!n)return false;
  const camera={...state.camera,pan:null,active:n.id,match:jump?null:sid};
  navigate({...state,id:n.id,sid,camera},{scroll:jump?'if-needed':false,push:false});
  return true;
}
// On small phones a map needs the whole height. Respect an explicit split
// and return the manuscript when leaving a map we expanded automatically.
function networkScreen(camera){
  const expand=(camera.wide??mobile())&&!desk.classList.contains('wide');
  if(expand)wide(true);
  return ()=>{if(expand&&desk.classList.contains('wide'))wide(false)};
}
function trace(id,sid=null,link=null,push=true,catalog='trace',camera){
  const node=nodes.get(id)||nodes.get(research?.id)||r.nodes[0];
  const e=Number.isInteger(link)?r.edges[link]:null;
  navigate({view:'precise',catalog,camera,id:node.id,sid:node.at.includes(sid)?sid:node.at[0],
    link:e&&[e.from,e.to].includes(node.id)?link:null},{push,scroll:'if-needed'});
}
$('flat').onclick=()=>root(true);
$('outline').onclick=showOutline;
$('precise').onclick=()=>{
  const target=(depth?spaceSelection?.node||spaceSelection?.item?.id:null)||
    (state.view==='overview'&&state.step!=null?guide?.path?.[state.step]?.node:null)||
    (state.view==='paragraph'?atlasMap.nodeAt(state.sid,state.node)?.id:null)||selectedStep()?.node||state.point||state.id||research?.id;
  trace(target,spaceSelection?.sid||state.sid);
};
$('spatial').onclick=()=>{
  if(depth)return;
  const id=claimIndex.has(state.id)?state.id:null;
  const next=state.view==='claim'?{...state}:id?{view:'claim',id,sid:nodes.get(id).at[0]}:{view:'overview',id:null,sid:null};
  navigate(next,{scroll:false,spatial:true});
};
function rightPage(){
  if(depth)return $('space-view');
  if(state.view==='overview')return $('map-guide');
  if(state.view==='precise')return $('precise-map').querySelector('.trace-pane:has(.trace-root)')||$('precise-map');
  if(state.view==='outline')return $('plot');
  return analysis;
}
function slug(s){return s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
let readingFragment=false;
function writeLocation(){
  if(readingFragment)return;
  let path;
  if(panel)path=panel==='author'?'review':book.fragment();
  else if(state.view==='paragraph')path='paragraph/'+state.id+'/'+state.sid+(state.node&&state.node!==atlasMap.nodeAt(state.sid)?.id?'/'+state.node:'');
  else if(state.view==='precise'){
    const graph=state.catalog==='graph',mode=graph&&state.camera?.mode;
    path=(graph?'network/':'precise/')+state.id+'/'+state.sid+
      (mode===true?'/all':mode?'/branch/'+mode:state.link!=null?'/'+state.link:'');
  }
  else if(state.view==='outline')path='claims';
  else if(state.view==='claim'){
    const t=claimIndex.get(state.id)?.terms?.[state.term];
    path=(depth?'galaxy':'claim')+'/'+state.id+(t?'/'+slug(t.phrase)+(state.step!=null?'/'+state.sid:''):'');
  }else path=depth?'galaxy':state.step!=null?'map/'+(state.step+1):'map';
  if(location.hash!=='#'+path){try{history.replaceState(null,'','#'+path)}catch{}}
}
function updateTrailLabel(){
  const title=$('path-name');
  title.hidden=analysis.hidden||depth||analysis.scrollTop<85;
  if(!title.hidden)title.textContent=state.view==='claim'?labelFor(nodes.get(state.id)):flows.get(state.id)?.point||'';
}
analysis.addEventListener('scroll',updateTrailLabel,{passive:true});
$('path-name').onclick=()=>{
  if(depth){depth=false;paint(false)}
  analysis.scrollTop=0;
};
function syncLocation(){
  const reading=state.view==='paragraph';
  $('overview').setAttribute('aria-pressed',String(!panel&&!reading));
  $('read-current').setAttribute('aria-pressed',String(!panel&&reading));
}
function paint(scroll){
  atlasMap.cleanup();
  for(const map of document.querySelectorAll('.focus-graph'))map.dispose?.();
  const overview=state.view==='overview',inside=state.view==='paragraph',precise=state.view==='precise',outline=state.view==='outline';
  if(!inside)mapDepth=depth;
  syncLocation();
  $('crumb').hidden=overview||depth||precise||outline;
  $('view-mode').hidden=inside;
  desk.classList.toggle('paragraph-view',inside);
  follow.hidden=!inside;
  $('wide').title=inside?'Expand analysis':'Expand map';
  if(!desk.classList.contains('wide'))$('wide').setAttribute('aria-label',$('wide').title);
  $('flat').setAttribute('aria-pressed',String(overview&&!depth));
  $('precise').setAttribute('aria-pressed',String(precise));
  $('outline').setAttribute('aria-pressed',String(!depth&&(outline||state.view==='claim')));
  $('spatial').setAttribute('aria-pressed',String(depth));
  $('plot').hidden=!outline||depth;
  $('map-guide').hidden=!overview||depth;
  $('precise-map').hidden=!precise||depth;
  analysis.hidden=overview||depth||precise||outline;
  for(const pane of [analysis,$('precise-map')])if(pane.hidden&&pane.querySelector('.focus-graph'))pane.replaceChildren();
  $('space-view').hidden=!depth;
  desk.classList.toggle('spatial',depth&&!panel);
  if(stage){stage.destroy();stage=null}
  spaceSelection=null;
  if(!analysis.hidden){
    const previous=trail.at(-1)?.state.view;
    $('back').hidden=inside&&!previous;
    $('back').querySelector('span').textContent=previous==='paragraph'?'Paragraph':previous==='precise'?'Precise map':previous==='claim'?'Back':previous==='outline'?'Claims':'Map';
    $('where').textContent=inside?'Paragraph '+byNumber(state.id)+' of '+paras.size:
          (guided?'':'Claim ')+(claims.findIndex(c=>c.id===state.id)+1)+' / '+claims.length;
    $('prev').disabled=inside&&byNumber(state.id)===1;
    $('next').disabled=inside&&byNumber(state.id)===paras.size;
  }
  if(depth){
    stage=mountSpace();
  }else if(overview){
    atlasMap.overview($('map-guide'),state.step);
  }else if(precise){
    atlasMap.precise($('precise-map'),state);
  }else if(!analysis.hidden){
    const sheet=el('div','sheet');
    if(inside)paragraphReading(sheet);else claimReading(sheet);
    analysis.replaceChildren(sheet);analysis.scrollTop=0;
  }else{
    $('plot').scrollTop=0;
    field.classList.toggle('guided',guided);
    $('plot').setAttribute('aria-label',guided?'Thesis, contributions and findings':articleName+' claims');
    renderLegend();draw();
  }
  highlight(scroll);updatePosition();updateTrailLabel();writeLocation();followFocus();
}
function mark(key){
  const i=el('i','mark '+key);i.setAttribute('aria-hidden','true');return i;
}
function sourceButton(sid,txt){
  const b=textLink(txt||locate(sid),()=>openPara(owner.get(sid).id,sid));previewLink(b,sid);return b;
}
function nodeKind(n){
  const key=n?.basis;
  if(key==='citation'){
    const ids=(n.cites||[]).map(c=>r.labels?.[c]).filter(Boolean);
    return 'Prior work'+(ids.length?' ['+ids.join(', ')+']':'');
  }
  return basis[key]||roles[n?.role]||'Source';
}
function provenance(n,edge=null,compact=false){
  const row=el('span','provenance');
  row.append(el('span','',n.basis==='experiment'?'Experimental evidence':nodeKind(n)));
  const location=n.locator?.replace(/\s*·\s*/g,', ');
  if(location&&!/^§/.test(location)&&n.basis!=='citation'&&!(compact&&/^(Table|Fig)/.test(location)))row.append(el('span','kind-detail',location));
  if(edge&&edgeMarks[edge.status]&&n.basis!=='missing')row.append(el('span','kind-detail review-limit',edgeMarks[edge.status]));
  return row;
}
// Resolve only bibliography keys already present in this exact sentence.
// A link to a title is distinct from a recorded check of an external source.
function linkCitations(t,s){
  if(!s.cites?.length)return;
  const known=new Map(s.cites.map(k=>[r.labels?.[k]||k,k]));
  for(const node of Array.from(t.childNodes)){
    if(node.nodeType!==Node.TEXT_NODE)continue;
    const str=node.textContent,out=document.createDocumentFragment();let pos=0;
    for(const m of str.matchAll(/\[([^\[\]\n]{1,400})\]/g)){
      const keys=m[1].split(',').map(label=>known.get(label.trim()));
      if(!keys.every(Boolean))continue;
      const b=btn(m[0],'bibliography-link',ev=>{ev.stopPropagation();showWorks(keys,s.id)},'Cited work '+m[0]);
      b.title=keys.map(k=>doc.references?.[k]?.title||k).join('\n');
      b.dataset.cites=keys.join(' ');out.append(str.slice(pos,m.index),b);pos=m.index+m[0].length;
    }
    if(pos){out.append(str.slice(pos));node.replaceWith(out)}
  }
}
function showWorks(keys,origin=null,n=null){
  const body=popup(keys.length>1?'Cited works':'Cited work','works');
  for(const key of keys){
    const record=doc.references?.[key],number=r.labels?.[key],data=meta?.records?.[key];
    const work=el('section','work-entry');
    const title=el('h3');typeset(title,(number?'['+number+']  ':'')+(record?.title||data?.title||key));
    work.append(title);
    const source=el('div','work-meta');
    if(record?.year||data?.year)source.append(el('span','attribution',record?.year||data.year));
    const doi=record?.doi||data?.doi;
    if(doi)source.append(external('DOI record','https://doi.org/'+doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'')));
    if(source.childElementCount)work.append(source);
    if(n)work.append(el('p','',n.note));
    const checks=r.checks.filter(c=>c.cites?.includes(key));
    for(const c of checks){
      const note=el('section','citation-check'),heading=el('h4','',status[c.status]+'  /  '+c.claim);
      note.append(heading,el('p','',c.why),external(c.source,c.url));
      note.append(action('Discuss this check','chat',()=>{dialog.close();openDiscussion('check:'+r.checks.indexOf(c))},'quiet-action'));
      work.append(note);
    }
    if(!checks.length)work.append(el('p','attribution',record||data?'The bibliography identifies this work. Its findings have not been independently checked here.':'No matching bibliography record was available.'));
    const used=[...sentences.values()].filter(s=>s.cites?.includes(key));
    used.sort((a,b)=>Number(b.id===origin)-Number(a.id===origin));
    if(used.length)work.append(el('h4','',used.length>1?'Where this paper cites it':'Citation in context'));
    for(const s of used){
      const line=btn('','choice',()=>{dialog.close();readSentence(s.id)});
      line.append(el('small','',tagOf(s.id)+'  /  '+s.id.toUpperCase()),el('span',''));
      typeset(line.lastElementChild,s.text);work.append(line);
    }
    body.append(work);
  }
}
function citeSource(n,cls='exhibit-link'){
  if(!n?.cites?.length)return null;
  const label=n.locator?.includes('[')?n.locator:nodeKind(n);
  return action(label,'book',()=>showWorks(n.cites,n.at[0],n),cls);
}
function renderLegend(){
  const key=$('legend');key.replaceChildren();
  key.hidden=guided;
  if(!guided){
    const types=[...new Set(claims.map(c=>c.verdict))];
    for(const k of ['supported','partial','open','conflict'].filter(id=>types.includes(id))){
      const row=el('div','legend-row');row.append(mark(k),marks[k]);key.append(row);
    }
  }
}
function vertex(claim){
  const b=btn('','vertex',()=>openClaim(claim.id),claim.statement+' / '+marks[claim.verdict]);
  b.dataset.node=claim.id;
  const label=el('span','label');
  label.append(el('strong','',claim.statement));
  b.append(mark(claim.verdict),label,icon('jump'));
  previewLink(b,nodes.get(claim.id).at[0]);
  return b;
}
function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw()})}
function draw(){
  if($('plot').hidden)return;
  const W=field.clientWidth;
  if(!W)return;
  const focused=document.activeElement?.dataset.node;
  const wires=$('wires'),verts=$('vertices');
  wires.replaceChildren();verts.replaceChildren();
  if(guided)drawOutline(wires,verts);else drawClaims(W,wires,verts);
  if(focused)Array.from(verts.children).find(b=>b.dataset.node===focused)?.focus({preventScroll:true});
}
function curve(wires,x1,y1,x2,y2,color,dashed=false,width=1.5){
  const d=(x2-x1);
  const path=vec('path',{d:'M '+x1+' '+y1+' C '+(x1+d*.52)+' '+y1+' '+(x1+d*.38)+' '+y2+' '+x2+' '+y2,
      fill:'none',stroke:color,'stroke-width':width,'stroke-linecap':'round'});
  if(dashed)path.setAttribute('stroke-dasharray','4 4');
  wires.append(path);return path;
}
function drawClaims(W,wires,verts){
  field.classList.remove('tall');
  const narrow=W<460,span=Math.min(W,890),g=(W-span)/2;
  const x0=g+span*(narrow?.141:.155), x=g+span*(narrow?.30:.338);
  const labelWidth=span-(x-g)-(narrow?16:30);
  const rootNode=el('div','root');
  rootNode.style.left=x0+'px';rootNode.style.transform='translateX(-50%)';
  rootNode.style.maxWidth=Math.min(176,span*.27)+'px';
  rootNode.append(el('span','hub'),el('strong','',articleName),el('small','',claims.length+(claims.length===1?' claim':' claims')));
  verts.append(rootNode);
  const buttons=claims.map(c=>{const b=vertex(c);b.style.width=labelWidth+'px';verts.append(b);return b});
  const heights=buttons.map(b=>b.offsetHeight);
  const minGap=narrow?5:11,pad=narrow?13:24;
  const total=heights.reduce((a,b)=>a+b,0);
  field.style.setProperty('--map-h',Math.ceil(total+Math.max(0,buttons.length-1)*minGap+2*pad)+'px');
  const H=field.clientHeight, gap=Math.min((H-total-pad*2)/Math.max(1,buttons.length-1),narrow?27:52);
  const y0=H*.5-(narrow?12:19);
  rootNode.style.top=(y0-14)+'px';
  let y=(H-total-gap*(buttons.length-1))/2;
  buttons.forEach((b,i)=>{
    const c=claims[i],cy=y+heights[i]/2,dist=cy-y0;
    const offset=span*(narrow?.02:.04)*Math.pow(Math.abs(dist)*2/H,1.55);
    const xx=x+offset;
    b.style.left=(xx-6.5)+'px';b.style.top=y+'px';
    const color=c.verdict==='supported'?'var(--line)':c.verdict==='partial'?'var(--amber-line)':c.verdict==='neutral'?'var(--line)':'var(--accent-rule)';
    const path=curve(wires,x0,y0,xx,cy,color,['partial','conflict','open'].includes(c.verdict),1.45);
    function emphasize(on){
      path.setAttribute('stroke',on?'var(--accent)':color);
      path.setAttribute('stroke-width',on?'2.3':'1.45');
    }
    b.onpointerenter=b.onfocus=()=>emphasize(true);
    b.onpointerleave=b.onblur=()=>emphasize(false);
    y+=heights[i]+gap;
  });
}
function pairs(claim,parent){return claim.links.filter(([,b])=>b===parent).map(([child])=>child)}


// The lead proposition, the work it describes and the tests of its scope
// have different roles. Give them separate branches, with no repeated metadata.
function drawOutline(wires,verts){
  field.style.removeProperty('--map-h');
  const sheet=el('div','outline'),anchors=[];
  const prompt=el('p','purpose',guide.question);
  sheet.append(prompt);
  function entry(c,cls=''){
    const b=btn('','entry '+cls,()=>openClaim(c.id));
    b.dataset.node=c.id;tagTarget(b,'claim:'+c.id);
    const sign=mark(isContribution(c)?'contribution':c.verdict);
    const title=el('span','name',cls==='headline'?c.statement:stripPeriod(c.statement));
    b.append(sign,title,icon('next'));
    previewLink(b,nodes.get(c.id).at[0]);
    b.title=c.meaning;
    anchors.push({b,sign,c});
    sheet.append(b);
  }
  entry(research,'headline');
  if(contributions.length){
    sheet.append(el('h3','work-label','Contributions'));
    contributions.forEach(c=>entry(c,'work'));
  }
  if(findings.length){
    sheet.append(el('h3','','What the results show'));
    findings.forEach(c=>entry(c,'result'));
  }
  if(remaining.length){
    const more=btn('','further',()=>{
      const offset=more.getBoundingClientRect().top;
      showAll=!showAll;draw();
      const q=$('all-results');
      $('plot').scrollTop+=q.getBoundingClientRect().top-offset;
      q.focus({preventScroll:true});
    });
    more.id='all-results';
    more.setAttribute('aria-expanded',String(showAll));
    more.append(icon('down'),el('span','',showAll?'Fewer findings':'Further findings'));
    sheet.append(more);
    if(showAll)remaining.forEach(c=>entry(c,'result'));
  }
  verts.append(sheet);
  const area=field.getBoundingClientRect();
  const pos=o=>{
    const b=o.sign.getBoundingClientRect();
    return {x:b.left+b.width/2-area.left,y:b.top+b.height/2-area.top};
  };
  const first=pos(anchors[0]);
  const x=first.x,y=first.y;
  let trunk=y;
  for(const a of anchors.slice(1)){
    const p=pos(a),r=Math.min((p.x-x)*.55,16);
    const warn=a.c.verdict&&a.c.verdict!=='supported';
    const path=vec('path',{fill:'none',stroke:warn?'var(--amber-line)':'var(--line)',
      'stroke-width':1.45,'stroke-linecap':'round',
      d:'M'+x+' '+(p.y-r)+' q0 '+r+' '+r+' '+r+' H'+(p.x-6)});
    if(warn)path.setAttribute('stroke-dasharray','3 3');
    wires.append(path);
    const emphasize=on=>{
      path.setAttribute('stroke-width',on?'2.6':'1.45');
      path.setAttribute('opacity',on?'1':'.88');
    };
    a.b.onfocus=a.b.onpointerenter=()=>emphasize(true);
    a.b.onblur=a.b.onpointerleave=()=>emphasize(false);
    trunk=p.y-r+.5;
  }
  wires.prepend(vec('path',{d:'M'+x+' '+y+' V'+trunk,fill:'none',stroke:'var(--line)','stroke-width':1.45}));
}


let askForExample=false,arrivalView=null;
function openSpaceExample(){
  askForExample=true;depth=true;paint(false);
}
// Keep all paper-specific navigation in the reader. The renderer works with
// short labels, world-space coordinates, and a callback for each selection.
function mountSpace(){
  const area=$('space-view');
  area.replaceChildren();
  const current=state.view==='claim'?claimIndex.get(state.id):null;
  const available=guide?.illustration;
  let illustrating=Boolean(available&&askForExample),termIndex=state.term??null;
  askForExample=false;
  const toolbar=el('div','orbit-bar'),modes=el('div','orbit-tabs'),tools=el('div','orbit-tools');
  const surface=el('div','world'),summary=el('div','world-summary');
  surface.tabIndex=0;surface.setAttribute('role','group');
  surface.setAttribute('aria-label','Select a star to find its passage. Drag or use the arrow keys to rotate. Use plus or minus to zoom.');
  const note=el('div','world-readout');
  const hint=el('div','world-foot');
  summary.append(note,hint);
  const intro=el('div','sky-intro');
  area.append(toolbar,intro,surface,summary);
  const space=paperSpace(surface,choose);

  function tool(name,text,go){
    const button=btn('','icon',go,text);button.title=text;
    button.append(icon(name));return button;
  }
  function clearPoint(){
    space.clear();surface.focus({preventScroll:true});
  }
  const dismiss=tool('x','Clear selection',clearPoint);
  dismiss.classList.add('clear-star');dismiss.hidden=true;
  summary.append(dismiss);
  const mapTab=action('Star map','back',()=>switchMode(false),'sky-tab');
  const demoTab=action('Motion example','example',()=>switchMode(true),'sky-tab');
  const toOverview=action('Full map','back',()=>$('overview').click(),'sky-tab');
  const up=action('All questions','back',()=>{
    termIndex=null;state.term=state.step=state.point=null;
    state.sid=nodes.get(current.id).at[0];spaceSelection=null;
    drawMap();visualGuide();space.reset(false,true);highlight(true);updatePosition();writeLocation();followFocus();
  },'sky-tab');
  modes.append(up,toOverview);
  if(available)modes.append(mapTab,demoTab);
  const auto=tool('play','Auto rotate',()=>{
    const play=auto.getAttribute('aria-pressed')!=='true';
    const set=on=>{
      auto.setAttribute('aria-pressed',String(on));
      auto.replaceChildren(icon(on?'pause':'play'),el('span','tool-text',on?'Pause':'Rotate'));
      auto.title=on?'Pause rotation':'Auto rotate';
    };
    set(play);space.auto(play,()=>set(false));
  });
  auto.setAttribute('aria-pressed','false');
  auto.append(el('span','tool-text','Rotate'));
  const reset=tool('focus','Reset view',()=>space.reset());
  tools.append(auto,tool('minus','Zoom out',()=>space.zoom(1/1.19)),
    tool('plus','Zoom in',()=>space.zoom(1.19)),reset);
  tools.setAttribute('role','group');
  tools.setAttribute('aria-label','View controls');
  toolbar.append(modes,el('div','space'),tools);
  let expanded=false,expandForFit=false;
  function makePoint(c,level,parent){
    const n=nodes.get(c.id);
    return {id:c.id,label:labelFor(n),title:c.statement,level,parent,
      kind:isContribution(c)?'work':'claim',warn:edgeMarks[c.verdict],sid:n.at[0],item:c,why:c.meaning||c.why};
  }
  function overviewPoints(){
    const root=research||{id:'@root',statement:articleName};
    const rows=research?[makePoint(root,0,null)]:[{id:'@root',label:articleName,title:articleName,level:0,why:r.summary}];
    for(const c of contributions)rows.push(makePoint(c,1,root.id));
    const peers=guided?(expanded?[...findings,...remaining]:findings):claims;
    const load=new Map(contributions.map(c=>[c.id,0]));
    for(const c of peers){
      // A related finding evaluates the contribution. This association
      // does not count as proof or change the verdict on any claim.
      const options=contributions.filter(k=>k.related?.includes(c.id)).sort((a,b)=>load.get(a.id)-load.get(b.id));
      const p=options[0];
      if(p)load.set(p.id,load.get(p.id)+1);
      const o=makePoint(c,contributions.length?2:1,p?.id||root.id);
      o.related=options.slice(1).map(t=>t.id);
      rows.push(o);
    }
    return rows;
  }
  function branchPoints(){
    const rows=[makePoint(current,0,null)];
    if(!current.terms){
      for(const [id,parent] of current.links){
        const n=nodes.get(id);
        rows.push({id,parent,level:parent===current.id?1:2,label:labelFor(n),title:n.label,why:n.note,
          kind:'source',node:id,sid:n.at[0],warn:edgeMarks[edge(id,parent).status]});
      }
      return rows;
    }

    const parts=current.terms.map((t,i)=>({id:'@part'+i,parent:current.id,level:1,kind:'term',term:i,
      label:termIndex===i?t.mapLabel||t.phrase[0].toUpperCase()+t.phrase.slice(1):t.question,
      title:t.question,why:t.answer,sid:t.steps[0].sid}));
    if(termIndex==null)return rows.concat(parts);
    const topic=parts[termIndex];
    topic.level=0;topic.parent=null;
    const group=[topic];
    current.terms[termIndex].steps.forEach((s,j)=>{
      const n=nodes.get(s.node),pair=current.links.find(([a])=>a===s.node);
      const risk=pair&&edgeMarks[edge(...pair).status];
      group.push({id:'@step'+j,level:1,kind:'source',node:s.node,parent:topic.id,
        term:termIndex,step:j,why:s.why,title:s.mapLabel||labelFor(n),sid:s.sid,warn:risk,
        label:s.mapLabel||labelFor(n)});
    });
    return group;
  }
  // Small panes use a key when the individual type captions do not fit.
  function visualGuide(){
    note.replaceChildren();hint.replaceChildren();
    summary.classList.add('idle');dismiss.hidden=true;
    const add=(kind,title)=>{
      const label=el('span','legend-row');
      const sample=el('i','key-sample '+kind);
      sample.setAttribute('aria-hidden','true');
      label.append(sample,title);label.classList.add('key-'+kind);hint.append(label);
    };
    const rows=current?branchPoints():overviewPoints();
    if(current){
      if(current.terms&&termIndex==null)add('piece','Questions');
      else add('leaf','Sources');
    }else{
      if(research)add('core','Main claim');
      if(contributions.length)add('piece','Contributions');
      if(rows.some(v=>v.level&&v.kind==='claim'))add('leaf','Claims');
    }
    if(rows.some(v=>v.level&&v.warn))add('limited','Limited support');
    hint.append(el('div','space'));
    if(!current&&remaining.length){
      const b=btn(expanded?'Show less':'Show all','link show-all',()=>{
        expanded=!expanded;
        // On a small split screen, showing every finding needs the full map.
        // Restore the reader when returning to the main findings.
        if(expanded&&!desk.classList.contains('wide')&&
           (surface.clientHeight<420||surface.clientWidth<450&&surface.clientHeight<540)){
          expandForFit=true;wide(true);
        }else if(!expanded&&expandForFit){
          expandForFit=false;wide(false);
        }
        drawMap();visualGuide();space.reset();
      });
      b.setAttribute('aria-expanded',String(expanded));
      if(!expanded)b.append(el('span','show-more-detail',' findings'));
      b.title=expanded?'Return to the main findings':'Include '+remaining.length+' more findings';
      hint.append(b);
    }
  }
  function explore(item,point){
    arrivalView=space.depart(point.id);
    if(expandForFit)wide(false);
    navigate({view:'claim',id:item.id,point:null,sid:point.sid},{spatial:true});
  }
  function inspect(point){
    note.replaceChildren();hint.replaceChildren();summary.scrollTop=0;note.scrollTop=0;
    if(!point){visualGuide();readout(null);return}
    readout(point);
    dismiss.hidden=false;
    summary.classList.remove('idle');
    const n=nodes.get(point.node||point.id);
    const pair=current?.links.find(([from])=>from===point.node);
    const role=n?provenance(n,pair?edge(...pair):null,true):el('span','provenance',point.kind==='term'?'First source':point.role||'');
    if(point.item?.verdict&&marks[point.item.verdict]&&point.item.verdict!=='neutral')role.append(el('span','kind-detail',marks[point.item.verdict]));
    note.append(role);
    if(point.kind!=='term'&&(point.title!==point.label||point.item))note.append(marked('h3','',point.title||point.label,point.target));
    if(point.kind==='term')note.append(marked('p','',current.terms[point.term].steps[0].why,'step:'+current.id+':'+point.term+':0'));
    else if(point.why)note.append(marked('p','',point.why,point.item?'meaning:'+point.item.id:point.target));
    if(pair&&point.why!==edge(...pair).why){
      const connection=edge(...pair);
      const relation=btn('','reason-link',()=>{
        openClaim(current.id,point.node,true,point.sid);
      });
      relation.append(icon('path'),el('span','','Connection to the claim'),icon('jump'));
      relation.title=connection.why;note.append(relation);
    }
    if(point.sid){
      const src=sourceButton(point.sid,tagOf(point.sid,true));
      src.title=tagOf(point.sid);hint.append(src);
    }
    if(point.node&&point.sid){
      const n=nodes.get(point.node),figs=figures.filter(f=>f.at.includes(point.sid));
      const direct=figs.filter(f=>isDirectFigure(n.locator,f));
      for(const f of (direct.length?direct:figs.slice(0,1)).slice(0,2)){
        hint.append(action(figTag(f),isTable(f)?'table':'photo',()=>displayFigure(f),'link exhibit-link'));
      }
      const prior=citeSource(n,'link exhibit-link');if(prior)hint.append(prior);
    }
    hint.append(el('div','space'));
    if(point.item){
      hint.append(btn('Read explanation','link',()=>openClaim(point.item.id)));
      if(point.item.terms&&current!==point.item){
        const b=btn('Explore','link explore',()=>explore(point.item,point));
        b.title='Trace in 3D';b.append(icon('arrow'));hint.append(b);
      }
    }else if(current&&point.node&&!current.terms){
      hint.append(btn('View evidence','link',()=>openClaim(current.id,point.node)));
    }else if(current&&point.term!=null){
      hint.append(btn('Read claim','link',()=>{
        if(desk.classList.contains('wide'))wide(false);
        depth=false;state.point=null;state.term=point.term;state.step=point.step??0;
        state.sid=point.sid;paint(true);
        const target=point.step==null?$('question-'+state.term):analysis.querySelector('.proof-step[aria-pressed=true]');
        showInAnalysis(target,point.step==null?150:45);
      }));
    }
  }
  function choose(point,repeat){
    if(repeat&&point?.item?.terms&&current!==point.item){explore(point.item,point);return}
    spaceSelection=point?.sid?point:null;
    if(current&&point?.term!=null){
      state.term=point.term;state.step=point.step??0;state.point=null;state.extra=false;
      state.sid=point.sid;
    }
    if(point?.kind==='term'&&point.term!==termIndex){
      const departure=space.depart(point.id);
      termIndex=point.term;drawMap(point.id);space.reset(false,true,departure);
    }
    dropSpot();inspect(point);highlight(Boolean(point?.sid));updatePosition();writeLocation();followFocus();
  }
  function readout(point){
    intro.replaceChildren();
    intro.hidden=illustrating||!current?.terms;
    if(intro.hidden)return;
    const term=current.terms[termIndex];
    const line=el('div','sky-lead');
    if(!term){
      line.append(el('h3','',current.statement));
      const start=action('Start with the first question','arrow',()=>space.select('@part0'),'begin-path');
      line.append(start);intro.append(line);return;
    }
    const j=point?.step??-1;
    line.append(el('h3','',term.question));
    const counter=el('div','sky-count');
    const prev=tool('prev','Previous source',()=>space.select(j>0?'@step'+(j-1):'@part'+termIndex));
    prev.disabled=j<0;
    const next=tool('next',j===-1?'Read first source':'Next source',()=>space.select('@step'+(j+1)));
    next.disabled=j>=term.steps.length-1;
    counter.append(prev,el('span','',j===-1?'Start':(j+1)+' / '+term.steps.length),next);
    line.append(counter);
    intro.append(line,marked('p','',term.answer,'term:'+current.id+':'+termIndex));
  }
  function drawMap(initial){
    up.hidden=termIndex==null;
    toOverview.hidden=termIndex!=null||!current;
    if(available)mapTab.hidden=true;
    const rows=current?branchPoints():overviewPoints();
    for(const p of rows){
      const n=nodes.get(p.node||p.id);
      const type=p.kind==='term'?'term':n?.basis;
      const role=type==='term'?(p.level===0?'Topic':'Question '+(p.term+1)):!n?'Paper':p.item===research?'Main claim':nodeKind(n);
      p.role=p.step!=null?(p.step+1)+'. '+role:role;

      p.target=p.kind==='term'?'term:'+current.id+':'+p.term:
        p.step!=null?'step:'+current.id+':'+p.term+':'+p.step:p.node?'node:'+p.node:'claim:'+p.id;
    }
    const selected=initial||(current?.terms&&termIndex!=null?(state.step!=null?'@step'+state.step:'@part'+termIndex):null);
    readout();space.graph(rows,selected);
    return rows.find(o=>o.id===selected);
  }
  function switchMode(enabled){
    illustrating=enabled;dismiss.hidden=true;auto.hidden=enabled;up.hidden=true;mapTab.hidden=!enabled;
    toOverview.hidden=enabled;demoTab.hidden=enabled;
    summary.classList.remove('idle');
    mapTab.setAttribute('aria-pressed',String(!enabled));
    demoTab.setAttribute('aria-pressed',String(enabled));
    area.classList.toggle('example-mode',enabled);intro.hidden=enabled;
    spaceSelection=null;
    note.replaceChildren();hint.replaceChildren();
    if(illustrating){
      spaceSelection={sid:available.at};
      const labels=Object.fromEntries(['camera','object','result'].map(k=>[k,{sid:nodes.get(available[k]).at[0]}]));
      space.example(note,hint,(k)=>{
        spaceSelection=labels[k]||{sid:available.at};highlight(true);updatePosition();
      });
      const figure=figures.find(f=>f.at.includes(available.at));
      if(figure)hint.append(btn(figTag(figure),'link',()=>displayFigure(figure)));
    }else{
      const selected=drawMap();
      if(selected&&state.term!=null){
        spaceSelection=selected;inspect(selected);
      }else visualGuide();
    }
    space.reset(false,!enabled,arrivalView);arrivalView=null;
    highlight(enabled||Boolean(spaceSelection));updatePosition();
  }
  switchMode(illustrating);
  return {
    pause:space.pause,
    back(){
      if(illustrating){switchMode(false);return true}
      if(!dismiss.hidden){clearPoint();return true}
      if(termIndex!=null){up.click();return true}
      return false;
    },
    destroy(){if(expandForFit&&desk.classList.contains('wide'))wide(false);space.destroy();area.replaceChildren()}
  };
}


// Phrase labels must be unique literal spans of the statement. The Python
// validator checks both the span and the path to every manuscript sentence.
function topicButton(c,ids){
  return action(stripPeriod(c.statement),'map',()=>ids?followClaim(c,ids):openClaim(c.id));
}
function chooseTerm(i,source){
  const c=claimIndex.get(state.id);
  const same=state.term===i;
  state.term=same?null:i;
  state.step=same?null:0;
  state.point=null;state.extra=false;
  state.sid=same?nodes.get(c.id).at[0]:c.terms[i].steps[0].sid;
  paint(true);
  const b=$((source==='title'?'phrase-':'question-')+i);
  if(!mobile())b.focus({preventScroll:true});
  if(!same){
    const question=$('question-'+i);
    const rect=question.getBoundingClientRect(),bounds=analysis.getBoundingClientRect();
    if(rect.bottom>bounds.bottom-188)analysis.scrollTop+=rect.top-bounds.top-14;
  }else if(source!=='title')showInAnalysis(b);
}
function selectProof(i,j){
  const t=claimIndex.get(state.id).terms[i];
  dropSpot();state.step=j;state.sid=t.steps[j].sid;
  highlight(true);updatePosition();writeLocation();followFocus();
  for(const b of analysis.querySelectorAll('.proof-step')){
    b.setAttribute('aria-pressed',String(b.dataset.step===String(j)));
  }
}
function titleWithTerms(c){
  const title=el('h2','phrased');
  const spans=c.terms.map((t,i)=>({t,i,index:c.statement.indexOf(t.phrase)})).sort((a,b)=>a.index-b.index);
  let pos=0;
  for(const {t,i,index} of spans){
    title.append(c.statement.slice(pos,index));
    const b=btn(t.phrase,'term',()=>chooseTerm(i,'title'));
    b.id='phrase-'+i;b.title=t.question;
    b.setAttribute('aria-expanded',String(state.term===i));
    b.setAttribute('aria-controls','question-'+i);
    b.onpointerenter=b.onfocus=()=>$('question-'+i)?.classList.add('matching');
    b.onpointerleave=b.onblur=()=>$('question-'+i)?.classList.remove('matching');
    title.append(b);pos=index+t.phrase.length;
  }
  title.append(c.statement.slice(pos));return title;
}
function proofRow(c,t,i,s,j){
  const n=nodes.get(s.node),pair=c.links.find(([a])=>a===n.id);
  const e=pair?edge(...pair):null,flag=e&&edgeMarks[e.status];
  const box=el('li',flag?'weak':'');
  const step=btn('','proof-step',()=>selectProof(i,j));
  step.dataset.step=j;step.setAttribute('aria-pressed',String(j===state.step));
  const label=el('span','step-label');
  const location=el('span','step-where',tagOf(s.sid,true));
  location.append(icon('jump'));
  label.append(el('span','',s.mapLabel||labelFor(n)),location);
  const target='step:'+c.id+':'+i+':'+j;
  const passage=marked('span','step-why',s.why,target);
  step.append(provenance(n,e,figures.some(f=>f.at.includes(s.sid))),label,passage);
  step.title=tagOf(s.sid)+' — '+locate(s.sid);
  previewLink(step,s.sid);box.append(step);
  const actions=el('div','step-actions');
  const dest=claimIndex.get(n.id);
  if(dest&&dest.id!==c.id){
    const other=btn(isContribution(dest)?'Explore contribution':'Explore finding','jump',()=>openClaim(n.id,null,true,s.sid));
    other.title=dest.statement;actions.append(other);
  }
  const options=figures.filter(f=>f.at.includes(s.sid));
  const direct=options.filter(f=>isDirectFigure(n.locator,f));
  for(const f of (direct.length?direct:options).slice(0,2)){
    const display=action(figTag(f),isTable(f)?'table':'photo',()=>{selectProof(i,j);displayFigure(f)},'exhibit-link');
    display.title=caption(f);actions.append(display);
  }
  if(n.expression){
    const eq=el('div','display-math proof');
    eq.append(formula(n.expression,true));box.append(eq);
  }
  const prior=citeSource(n);if(prior)actions.append(prior);
  const ask=askItem(target,'Ask','exhibit-link');
  ask.classList.add('context-ask');actions.append(ask);
  if(actions.childElementCount)box.append(actions);
  return box;
}
function guidedReading(parent,c,n){
  const work=isContribution(c);
  const top=el('div','eyeline guide-top');
  if(work)top.append(c.origin==='stated'?'Author contribution':'Inferred contribution');
  else top.append(mark(c.verdict),marks[c.verdict]);
  top.append(el('span','space'));
  const back=btn('View in text','jump',()=>{
    state.point=null;state.term=null;state.step=null;state.sid=n.at[0];state.extra=false;paint(true);
  });
  back.append(icon('jump'));previewLink(back,n.at[0]);top.append(back);
  parent.append(top,tagTarget(titleWithTerms(c),'claim:'+c.id),marked('p','lede meaning',c.meaning,'meaning:'+c.id));
  const questions=el('div','questions');
  c.terms.forEach((t,i)=>{
    const selected=state.term===i;
    const box=el('section','question'+(selected?' active':''));
    const q=btn('','ask',()=>chooseTerm(i,'list'));
    q.id='question-'+i;
    q.setAttribute('aria-expanded',String(selected));
    q.onpointerenter=q.onfocus=()=>$('phrase-'+i)?.classList.add('matching');
    q.onpointerleave=q.onblur=()=>$('phrase-'+i)?.classList.remove('matching');
    q.append(el('span','query-dot'),el('span','',t.question),icon(selected?'down':'next'));
    box.append(q);
    if(selected){
      const answer=el('div','answer');
      answer.append(marked('p','',t.answer,'term:'+c.id+':'+i));
      const path=el('ol','proof-path');
      t.steps.forEach((s,j)=>path.append(proofRow(c,t,i,s,j)));
      answer.append(path);
      if(t.caveat)answer.append(marked('p','scope-note',t.caveat,'caveat:'+c.id+':'+i));
      box.append(answer);
    }
    questions.append(box);
  });
  parent.append(questions);
  const scope=el('div','scope-line');
  scope.append(el('h3','',work?'What this adds':c.verdict==='supported'?'What the evidence supports':c.verdict==='partial'?'Where the claim holds':'What remains unresolved'),marked('p','',c.why,'scope:'+c.id));
  parent.append(scope);
  if(guide.illustration&&(c===research||c.links.some(([a])=>a===guide.illustration.object))){
    const show=action('See how the two motions combine','example',()=>openSpaceExample(),'rowlink see-scene');
    parent.append(show);
  }
  if(c.origin==='synthesis')parent.append(el('p','attribution origin','This wording summarizes the cited passages.'));
}
function crossTopics(parent,c){
  const related=isContribution(c)?c.related.map(id=>claimIndex.get(id)):
    c===research?contributions:contributions.filter(w=>w.related.includes(c.id));
  if(related.length){
    const h=el('div','cross-topics');
    h.append(el('h3','',isContribution(c)?'Findings to examine':'Related contributions'));
    for(const q of related)h.append(topicButton(q));
    parent.append(h);
  }
}


function caption(figure){return figure.title.replace(/\s*[·—]\s*/,' ')}
function isDirectFigure(location,figure){
  const tag=figTag(figure).toLowerCase(),loc=String(location||'').toLowerCase();
  const start=loc.indexOf(tag);
  return start>=0&&!/[a-z0-9]/.test(loc.charAt(start+tag.length));
}
function exhibits(parent,ids,locator='',compact=false){
  const options=figures.filter(f=>match(ids,f.at));
  if(!options.length)return;
  const direct=options.filter(f=>isDirectFigure(locator,f));
  const row=el('div',compact?'panel-actions direct-exhibits':'panel-actions');
  for(const f of (direct.length?direct:options)){
    if(compact&&!direct.length&&!f.at.includes(ids[0]))continue;
    const label=compact?figTag(f):caption(f);
    const button=action(label,isTable(f)?'table':'photo',()=>displayFigure(f),compact?'quiet-action':'rowlink');
    if(compact){button.title=caption(f);button.setAttribute('aria-label',caption(f))}
    row.append(button);
  }
  if(!row.childElementCount)return;
  parent.append(row);
}
function sourceList(parent,ids,title='Related passages'){
  if(!ids.length)return;
  const block=fold(title,d=>{
    for(const sid of ids){
      const p=owner.get(sid),s=sentences.get(sid);
      const line=sourceButton(sid,locate(sid)+'  /  Paragraph '+byNumber(p.id));
      const q=el('blockquote');typeset(q,s.text);d.append(line,q);
    }
  });
  parent.append(block);
}
function issueBlock(parent,issue){
  parent.append(fold(issue.title,d=>{
    d.append(marked('p','',issue.why,'issue:'+issue.id));
    if(issue.logic)d.append(marked('p','connection',issue.logic,'logic:'+issue.id));
    d.append(marked('p','proposal',issue.action,'repair:'+issue.id));
    if(issue.rewrite)d.append(marked('blockquote','',issue.rewrite,'rewrite:'+issue.id));
    exhibits(d,issue.at);sourceList(d,issue.at,'Compare with the text');
  }));
}
function checkBlock(parent,check){
  parent.append(fold(check.claim,d=>{
    d.append(el('h4','',status[check.status]),marked('p','',check.why,'check:'+r.checks.indexOf(check)));
    d.append(external(check.source,check.url));exhibits(d,check.at);
    sourceList(d,check.at,'View in context');
  }));
}
function references(parent,ids,skip=new Set()){
  const related=r.issues.filter(i=>match(i.at,ids)&&!skip.has(i.id));
  const checks=r.checks.filter(c=>match(c.at,ids));
  const citations=[...new Set(ids.flatMap(s=>sentences.get(s).cites||[]))];
  if(related.length||checks.length||citations.length){
    parent.append(fold('Sources and review notes',d=>{
      related.forEach(i=>issueBlock(d,i));checks.forEach(c=>checkBlock(d,c));
      for(const k of citations){
        const rec=doc.references[k],m=meta?.records?.[k];
        if(!rec&&!m)continue;
        d.append(el('p','',rec?.title||k));
        if(m)d.append(el('p','attribution','Crossref  '+m.state+'   '+[m.year,m.doi].filter(Boolean).join('  ')));
      }
    }));
  }
}
function threadBlock(parent,t){
  parent.append(fold('Across sections  '+t.title,d=>{
    d.append(el('p','',t.summary));
    for(const step of t.steps)d.append(sourceButton(step.sid,step.label),el('p','',step.why));
  }));
}
function otherLinks(parent,id,claim){
  const remaining=r.edges.filter(e=>(e.from===id||e.to===id)&&
    !claim.links.some(([a,b])=>e.from===a&&e.to===b));
  if(!remaining.length)return;
  parent.append(fold('Related arguments',d=>{
    for(const e of remaining){
      const other=e.from===id?e.to:e.from,n=nodes.get(other);
      const path=claims.find(c=>c.id===other)||claims.find(c=>c.links.some(([a,b])=>a===e.from&&b===e.to))
                ||claims.find(c=>c.links.some(([a])=>a===other));
      const jump=action(n.label,path?'map':'page',()=>{
        if(path)openClaim(path.id,other===path.id?null:other);
        else openPara(owner.get(n.at[0]).id,n.at[0]);
      });
      previewLink(jump,n.at[0]);
      const why=el('p','connection'+(edgeMarks[e.status]?' warn':''));
      why.append(el('strong','',e.from===id?kinds[e.kind]+' →':'← '+kinds[e.kind]),e.why);
      d.append(jump,why);
    }
  }));
}
function claimReading(parent){
  const claim=claimIndex.get(state.id),n=nodes.get(state.id);
  if(guided)guidedReading(parent,claim,n);
  else{
    const anchor=state.point?n.at[0]:state.sid;
    const top=el('div','eyeline');top.append(mark(claim.verdict),marks[claim.verdict],el('span','space'),sourceButton(anchor,'Source  '+locate(anchor,true)));
    const title=el('h2');
    const head=btn(claim.statement,'',()=>{state.sid=n.at[0];state.point=null;paint(true)},'Locate the claim in the text');
    title.append(head);parent.append(top,title,el('p','lede',claim.why));

  }
  const graph=el('div','evidence');
  const tip=el('div','tip');
  tip.append(el('i'),isContribution(claim)?'How it works':'Evidence and assumptions');
  graph.append(tip);
  function branch(id){
    const children=pairs(claim,id);
    if(!children.length)return null;
    const tree=el('ul','tree');
    for(const child of children){
      const p=nodes.get(child),e=edge(child,id),current=child===state.point;
      const cls=e.status||'neutral',warning=edgeMarks[cls];
      const item=el('li',cls+(warning?' flag':'')+(current?' current':''));
      item.dataset.basis=p.basis||'';
      const b=btn('','point',()=>{
        const pos=b.getBoundingClientRect().top;
        const next=current?null:child;
        state.term=null;state.step=null;state.extra=true;
        state.point=next;state.sid=nodes.get(next||claim.id).at[0];
        paint(true);
        const target=$('evidence-'+child),box=target.getBoundingClientRect();
        const bounds=analysis.getBoundingClientRect();
        analysis.scrollTop+=box.top-Math.max(bounds.top+12,Math.min(pos,bounds.top+Math.max(20,bounds.height*.29)));
        if(analysis.scrollTop<105&&box.bottom<bounds.top+bounds.height*.58)analysis.scrollTop=0;
        updateTrailLabel();
        if(!mobile())target.focus({preventScroll:true});
      });
      b.id='evidence-'+child;b.setAttribute('aria-expanded',String(current));
      b.title=kinds[e.kind]+' → '+nodes.get(id).label;
      const text=el('span'),line=el('span','line-title');
      line.append(el('b','',nodeKind(p)));
      if(p.locator&&/^(Eq|Table|Fig|§|Appendix)/.test(p.locator))line.append(el('span','',p.locator));
      if(warning)line.append(el('span','edge-alert',warning));
      if(line.childElementCount)text.append(line);
      text.append(el('strong','',p.label));
      b.append(mark(cls),text,icon(current?'down':'next'));item.append(b);
      previewLink(b,p.at[0]);
      if(current){
        const more=el('div','more');
        const narrative=tagTarget(el('p'),'node:'+p.id);typeset(narrative,p.note);more.append(narrative);
        if(p.expression){
          const eq=el('div','display-math proof');
          eq.append(formula(p.expression,true));more.append(eq);
        }
        const reason=el('p','connection'+(warning?' warn':''));
        reason.append(el('strong','',kinds[e.kind]||e.kind),e.why);more.append(tagTarget(reason,'edge:'+r.edges.indexOf(e)));
        const links=el('div','panel-actions');
        links.append(sourceButton(state.sid,locate(state.sid)),askItem('node:'+p.id,'Ask','exhibit-link'));
        const prior=citeSource(p);if(prior)links.append(prior);
        if(claimIndex.has(child))links.append(btn(isContribution(claimIndex.get(child))?'Explore contribution':'Explore claim','link',()=>openClaim(child)));
        more.append(links);
        exhibits(more,p.at,p.locator);
        if(e.issue)issueBlock(more,issues.get(e.issue));
        sourceList(more,p.at.filter(id=>id!==state.sid),'Other passages');
        otherLinks(more,child,claim);
        references(more,p.at,new Set([e.issue]));
        item.append(more);
      }
      const subtree=branch(child);if(subtree){item.classList.add('parent');item.append(subtree)}
      tree.append(item);
    }
    return tree;
  }
  const list=branch(n.id);
  graph.append(list||el('p','fineprint','The reviewed passages contain no direct support for this claim.'));
  if(guided){
    const full=el('details','all-paths');
    full.open=!!(state.extra||state.point);
    full.append(el('summary','',isContribution(claim)?'Full contribution map':'Full evidence map'),graph);
    parent.append(full);
    crossTopics(parent,claim);
  }else parent.append(graph);
  if(claim.issue)issueBlock(parent,issues.get(claim.issue));
  sourceList(parent,n.at,isContribution(claim)?'Where the authors describe it':'Where the claim appears');
  otherLinks(parent,n.id,claim);
  for(const t of r.threads||[])if(t.steps.some(o=>o.node===n.id))threadBlock(parent,t);
  references(parent,n.at,new Set([claim.issue]));
}
function readingKey(f,key){
  const target=(f?.prefix||'live:')+key;
  return f?.targets&&Object.hasOwn(f.targets,target)?target:key;
}
function reasoningGroups(p,f){
  let start=0;
  return (f.structure||p.sentences.map((s,i)=>({role:'Sentence '+(i+1),text:f.moves[i],end:i+1}))).map((row,i)=>{
    const ids=p.sentences.slice(start,row.end).map(s=>s.id);
    const key=f.structure?'group:'+p.id+':'+i:'move:'+ids[0];
    const group={...row,start,ids,key:readingKey(f,key)};start=row.end;return group;
  });
}
function paragraphReading(parent){
  const p=paras.get(state.id),f=flows.get(p.id),ids=p.sentences.map(s=>s.id);
  parent.classList.add('paragraph-sheet');
  const liveRow=el('div','panel-actions');liveRow.id='review-control';
  if(!f){
    parent.append(el('h2','','Paragraph '+byNumber(p.id)),el('p','lede','This paragraph falls outside the saved review.'),liveRow);
    const map=el('div','passage-map');parent.append(map);
    parent.update=()=>atlasMap.neighborhood(map,state);parent.update();liveControl(p,liveRow);return;
  }
  const main=f.main||[],flags=f.flags||[],taken=readingKey(f,'summary:'+p.id);
  const hub=el('article','paragraph-hub'),intro=el('div','point-kicker');
  const askSummary=askItem(taken,'Ask about summary');
  askSummary.classList.add('ask-summary');askSummary.title='Ask about the summary';askSummary.lastChild.className='sr-only';
  intro.append(el('h3','',main.length?'Main point':'Context'),el('span','space'));
  const anchor=ids.length===1?ids[0]:main.length===1?main[0]:null;
  if(main.length){
    const keys=el('span','keylist',main.length===1?'Sentence ':'Key ');
    for(const id of main){
      const num=ids.indexOf(id)+1;
      const jump=btn(String(num),'keyjump',()=>pickSentence(id),'Go to key sentence '+num);
      jump.dataset.sentence=id;previewLink(jump,id);keys.append(jump);
    }
    intro.append(keys);
  }
  intro.append(askSummary);
  const gist=tagTarget(el('h2','gist'),taken);
  const groups=reasoningGroups(p,f);
  function sentence(id,i){
    const b=btn('','track-point',()=>{if(getSelection().isCollapsed)pickSentence(id)});
    b.dataset.sentence=id;b.title=f.moves[i];b.classList.toggle('central',main.includes(id));
    previewLink(b,id);b.setAttribute('aria-description',f.moves[i]);return b;
  }
  const center=anchor?sentence(anchor,ids.indexOf(anchor)):gist;
  typeset(center,f.tldr||f.purpose||f.point);
  if(anchor)gist.append(center);
  hub.append(intro,gist);
  const flow=el('section','sentence-trace'),heading=el('div','flow-heading');
  const selected=el('div','reading-detail'),route=el('div','passage-map');
  const leaves=[];
  const roles=ids.map((id,i)=>{
    const g=groups.find(g=>g.ids.includes(id));
    const role=f.sentenceMap?.[i]?.role||g.role;
    if(id!==anchor){
      const b=sentence(id,i);
      const label=f.sentenceMap?.[i]?.label||(g.ids.length===1?g.text:f.moves[i]);
      b.append(el('span','flow-index',i+1),el('span','stage-role',role),marked('span','stage-idea',label,readingKey(f,'move:'+id)));
      leaves.push(b);
    }
    return role;
  });
  heading.append(el('h3','',ids.length>1?'Paragraph flow':'Sentence role'));
  const diagram=atlasMap.focusGraph(hub,leaves);flow.append(heading,diagram,selected);parent.append(flow);
  const order=el('details','reading-order'),pairs=el('span');
  if(ids.length>1){
    const summary=el('summary','','In reading order');summary.append(pairs);
    order.append(summary);parent.append(order);
    for(const g of groups){
      const line=btn('','order-step',()=>pickSentence(g.ids[0]));
      line.append(el('strong','',(g.start+1)+(g.ids.length>1?'–'+g.end:'')+'  '+g.role),marked('span','',g.text,g.key));order.append(line);
    }
  }
  if(f.rest&&ids.length>1){
    const rest=el('div','rest-summary');
    rest.append(el('h3','',main.length?'What the rest adds':'How it fits'),marked('p','',f.rest,readingKey(f,'rest:'+p.id)));
    parent.append(rest);
  }
  parent.append(route);
  function focus(){
    const id=state.sid,index=ids.indexOf(id);
    for(const b of hub.parentElement.querySelectorAll('[data-sentence]')){
      const on=b.dataset.sentence===id;
      b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));
    }
    diagram.highlight();
    const cursor=btn('Sentence '+(index+1),'flow-cursor',()=>revealStep());
    cursor.title='Show this sentence in the paragraph flow';
    const position=btn('Paragraph '+byNumber(p.id),'paragraph-cursor',()=>{analysis.scrollTop=0;showInAnalysis(hub)});
    position.title='Summary of paragraph '+byNumber(p.id)+' of '+paras.size;
    $('where').replaceChildren(position,cursor);
    const tools=el('div','local-focus');
    const ask=askItem(readingKey(f,'move:'+id),'Ask'),note=action('Note','pen',()=>book.newNote(id),'quiet-action');
    ask.setAttribute('aria-label','Ask how sentence '+(index+1)+' relates to the main point');note.setAttribute('aria-label','Note on sentence '+(index+1));
    tools.append(el('strong','', 'Sentence '+(index+1)),el('span','step-role',roles[index]),el('span','space'),ask,note);
    selected.replaceChildren(tools,marked('p','step-reason',f.moves[index],readingKey(f,'move:'+id)));
    pairs.replaceChildren();
    for(const prior of order.querySelectorAll('.logical-link'))prior.remove();
    for(const j of [index-1,index]){
      if(!f.bridges?.[j])continue;
      const to=j<index?ids[j]:ids[j+1],weak=flags.includes(ids[j+1]);
      const row=el('div','logical-link'+(weak?' weak':''));
      const change=btn((j+1)+' → '+(j+2),'bridge-step',()=>pickSentence(to));
      pairs.append((pairs.childNodes.length?'    ':'')+change.textContent);
      change.title='Read sentence '+(ids.indexOf(to)+1);previewLink(change,to);
      const why=marked('p','',f.bridges[j],readingKey(f,'bridge:'+ids[j]));
      const role=f.bridgeLabels?.[j]||(weak?(f.coherence==='gap'?'Gap':'Shift'):'');
      if(role)why.prepend(el('strong','bridge-role',role),' ');
      row.append(change,why);order.insertBefore(row,order.querySelector('.order-step'));
    }
    atlasMap.neighborhood(route,state);
  }
  parent.update=focus;
  const reading=el('section','editor-note'+(flags.length?' warn':''));
  const verdict=el('h4','coherence');
  if(flags.length)verdict.textContent=coherence[f.coherence]||'Check this step';
  else verdict.textContent='Coherence';
  reading.append(verdict,marked('p','',f.note,readingKey(f,'note:'+p.id)));
  if(f.purpose&&f.tldr&&f.tldr!==f.purpose&&(main.length||ids.length===1)){
    const purpose=el('section','context-note');
    purpose.append(el('h4','','Role in the paper'),marked('p','',f.purpose,readingKey(f,'purpose:'+p.id)));
    parent.append(purpose);
  }
  parent.append(reading);
  const near=r.issues.filter(i=>owner.get(i.at[0])===p);
  near.forEach(i=>issueBlock(parent,i));
  references(parent,ids,new Set(near.map(i=>i.id)));
  exhibits(parent,ids);
  parent.append(liveRow);liveControl(p,liveRow);
  focus();
}
dialog.addEventListener('close',()=>{if(!panel&&!dialog.open)stage?.pause(false)});
function popup(title,mode=''){
  if(dialog.open)dialog.close();
  stage?.pause(true);
  dialog.className=mode;
  $('drawer-title').textContent=title;
  const body=$('inside');body.replaceChildren();
  dialog.showModal();body.scrollTop=0;return body;
}
$('dismiss').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){
  const box=dialog.getBoundingClientRect();
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dialog.close();
}};
// Index the visual evidence once. Never fetch a network image or create a
// broken link for a manuscript reference with no matching PDF crop.
const isTable=f=>/^Table\b/i.test(f.title)||/^tab:/.test(f.ref||'');
const figTag=f=>f.title.split(/\s*[·—]\s*/,2)[0];
const figTarget=f=>'figure:'+(f.index??figures.indexOf(f));
const figName=f=>f.title.split(/\s*[·—]\s*/,2).slice(1).join(' ');
const figureGroups=[figures.filter(f=>!isTable(f)),figures.filter(isTable)];
const figKeys=new Map(),placed=new Map();
for(const f of figures){
  const number=r.labels?.[f.ref]||figTag(f).match(/\b([a-z]?\d+[a-z]?)\b/i)?.[1];
  if(number)figKeys.set((isTable(f)?'t':'f')+String(number).toLowerCase(),f);
  if(isTable(f)&&!f.after)continue;
  const pid=f.after==='title'?'title':owner.get(f.after||f.at[0])?.id;
  if(!pid)continue;
  if(!placed.has(pid))placed.set(pid,[]);
  placed.get(pid).push(f);
}
function linkReferences(t){
  if(!figKeys.size)return;
  for(const node of Array.from(t.childNodes)){
    if(node.nodeType!==Node.TEXT_NODE)continue;
    const str=node.textContent,out=document.createDocumentFragment();let pos=0;
    for(const m of str.matchAll(/\b(Fig(?:ure|\.)?|Tab(?:le|\.)?)\s+([a-z]?\d+[a-z]?)\b/gi)){
      const f=figKeys.get((m[1][0]+m[2]).toLowerCase());if(!f)continue;
      const b=btn(m[0],'reference',ev=>{ev.stopPropagation();displayFigure(f)},'Open '+m[0]);
      b.title=caption(f);
      const preceding=str.slice(pos,m.index);
      if(preceding.endsWith('(')&&str[m.index+m[0].length]===')'){
        const group=el('span','ref-group');group.append('(',b,')');
        out.append(preceding.slice(0,-1),group);pos=m.index+m[0].length+1;
      }else{
        out.append(preceding,b);pos=m.index+m[0].length;
      }
    }
    if(pos){out.append(str.slice(pos));node.replaceWith(out)}
  }
}
function figureImage(f,lazy=false){
  const im=el('img');im.alt=figName(f)||figTag(f);
  im.loading=lazy?'lazy':'eager';im.decoding='async';
  if(f.width&&f.height){im.width=f.width;im.height=f.height}
  else if(f.box){im.width=f.box[2]*(f.caption?3:2);im.height=f.box[3]*(f.caption?3:2)}
  im.src='data:image/'+(f.format==='jpeg'?'jpeg':'png')+';base64,'+f.image;return im;
}
function insertFigures(parent,key){
  for(const f of placed.get(key)||[]){
    const fig=el('figure','in-paper');
    const image=btn('','image-hit',()=>displayFigure(f),'Enlarge '+figTag(f));
    const photo=figureImage(f,key!=='title');
    if(key==='title')photo.fetchPriority='high';
    image.append(photo,icon('max'));
    const note=el('figcaption');note.append(el('strong','',figTag(f)),'  ');
    typeset(note,f.caption||figName(f));tagTarget(note,figTarget(f));
    if(key==='title'){
      fig.classList.add('front-figure');
      const compact=btn('','figure-shortcut',()=>displayFigure(f));
      compact.append(icon(isTable(f)?'table':'photo'),el('strong','',figTag(f)),el('span','',figName(f)||f.caption||'Open'),icon('max'));
      fig.append(compact);
    }
    fig.append(image,note);parent.append(fig);
  }
}
function showGallery(group=figureGroups[0].length?0:1){
  const items=figureGroups[group];
  const body=popup('Figures and tables','gallery'),head=el('div','fig-actions');
  for(const [i,label] of ['Figures','Tables'].entries()){
    if(!figureGroups[i].length)continue;
    const t=btn(label,'fig-filter',()=>{
      if(group===i)return;
      showGallery(i);
      $('inside').querySelector('.fig-filter[aria-pressed=true]')?.focus({preventScroll:true});
    });
    t.append(el('span','',String(figureGroups[i].length)));
    t.setAttribute('aria-pressed',String(i===group));head.append(t);
  }
  const grid=el('div','thumbnails');
  for(const f of items){
    const b=btn('','thumb',()=>displayFigure(f));
    const pic=el('span','thumbnail');pic.append(figureImage(f,true));
    const title=el('strong','',figTag(f));if(f.page)title.append(el('small','','p. '+f.page));
    b.append(pic,title,el('span','',figName(f)));grid.append(b);
  }
  body.append(head,grid);
}
$('gallery').hidden=figures.length===0;
$('gallery').onclick=()=>showGallery();
function displayFigure(f){
  const group=isTable(f)?1:0,list=figureGroups[group],idx=list.indexOf(f);
  const body=popup(caption(f),'figure');
  const actions=el('div','fig-actions');
  const im=figureImage(f),area=el('div');area.id='snapshot';area.tabIndex=0;
  const zoom=()=>{const full=im.classList.toggle('full');zoomImage.textContent=full?'Fit to window':'Actual size'};
  const zoomImage=btn('Actual size','link',zoom);
  im.onclick=zoom;area.append(im);
  const step=dir=>{if(list[idx+dir])displayFigure(list[idx+dir])};
  const prev=btn('','icon',()=>step(-1),'Previous exhibit'),next=btn('','icon',()=>step(1),'Next exhibit');
  prev.append(icon('prev'));next.append(icon('next'));prev.disabled=idx===0;next.disabled=idx===list.length-1;
  actions.append(action(group?'Tables':'Figures','gallery',()=>showGallery(group)),el('span','attribution',f.page?'PDF p. '+f.page:''),
                 el('span','space'),zoomImage,prev,next);
  body.append(actions,area);
  if(f.caption){const note=el('p','fig-description');typeset(note,f.caption);body.append(note)}
  const sid=f.at[0],related=claims.filter(c=>c.links.some(([id])=>nodes.get(id).at.includes(sid))||nodes.get(c.id).at.includes(sid));
  const foot=el('div','fig-actions');
  foot.append(action('Read in context','book',()=>{dialog.close();openPara(owner.get(sid).id,sid)}));
  if(related.length)foot.append(action('Trace argument','path',()=>{dialog.close();followClaim(related[0],f.at)}));
  foot.append(action('Ask about '+figTag(f),'chat',()=>{dialog.close();openDiscussion(figTarget(f))}));
  body.append(foot);
  body.onkeydown=ev=>{
    if(im.classList.contains('full')||ev.altKey||ev.ctrlKey||ev.metaKey)return;
    if(['ArrowLeft','ArrowRight'].includes(ev.key)){ev.preventDefault();step(ev.key==='ArrowLeft'?-1:1)}
  };
  area.focus({preventScroll:true,focusVisible:false});
}
$('toc').onclick=()=>{
  const body=popup('Contents');
  body.append(btn('Beginning of paper','choice',()=>{dialog.close();page.scrollTop=0;root()}));
  for(const s of sections){
    if(s.level>1)continue;
    const b=btn([s.tag,s.label].filter(Boolean).join('   '),'choice'+(s.level?' nested':''),()=>{
      dialog.close();page.scrollTop+=s.el.getBoundingClientRect().top-page.getBoundingClientRect().top-20;
      if(state.view==='paragraph')openPara(s.p.id,null,false,false);
      updatePosition();
    });body.append(b);
  }
};
$('lookup').onclick=()=>{
  const body=popup('Search manuscript'),input=el('input'),results=el('div');
  input.type='search';input.placeholder='Search text, paragraph (p2), or sentence (s4)';input.setAttribute('aria-label','Search');
  body.append(input,results);
  input.oninput=()=>{
    const q=input.value.trim().toLowerCase();results.replaceChildren();
    if(!q)return;
    const exact=/^[ps]\d+$/.test(q),found=[];
    for(const p of paras.values()){
      const hit=p.sentences.find(s=>exact?s.id===q:(s.text+' '+normalized(s.text)).toLowerCase().includes(q));
      if(hit||(exact&&p.id===q)||(!exact&&(p.section+' '+(flows.get(p.id)?.point||'')).toLowerCase().includes(q)))found.push([p,hit||p.sentences[0]]);
    }
    results.append(el('p','attribution',found.length+(found.length===1?' paragraph':' paragraphs')));
    for(const [p,s] of found){
      const choice=btn('','choice',()=>{dialog.close();openPara(p.id,exact&&q.startsWith('p')?null:s.id)});
      choice.append(el('small','','Paragraph '+byNumber(p.id)+'   '+locate(s.id)),el('span','',normalized(s.text).slice(0,230)));
      results.append(choice);
    }
  };
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();results.querySelector('button')?.click()}};
  input.focus();
};
$('info').onclick=()=>{
  const body=popup('About this review');
  body.append(el('p','',r.summary),el('h3','','Reading the map'),
    el('p','','Start with Overview for the paper’s argument. Claims separates contributions from findings. In Precise map or Paragraph, select a title to follow a node, a line to see the reasoning or a sentence number to read the source. Amber dashes mark qualifications or review issues. Dotted lines show context. Use Browse to find any node, link or paragraph.'),
    el('p','','Full graph starts with the main claim and its branches. Read the arrows toward the point they address. The verb opens the reasoning, a title opens its connections and a sentence number opens the paper. Choose All nodes to reveal the full network. Drag the miniature or select a node by name, then follow the relationship below it. Other links lists cross-links. Select a linked sentence in the paper to find its roles on the map. The margin number opens Paragraph.'),
    el('p','','Start at the main point in the center of Paragraph flow. Select any sentence or its line to see how it relates to that point. Peach marks the current sentence. Open In reading order to check the transitions around it. The paragraph and sentence numbers above return you to the map. Use Follow text to keep the saved review in sync as you scroll, or J and K to step through paragraphs.'),
    el('p','','In 3D, the thesis, contributions and findings appear as connected points in a field of stars. Dashed amber lines mark a qualification or an unresolved step. Select a point and choose Explore to follow its sources. When space is tight, select a star to reveal its label or expand the map. Drag or use the arrow keys to rotate the view. Press / to search or Esc to go back.'),
    el('h3','','Reading and revision'),
    el('p','','Open a numbered figure or table in the text, or use the gallery by Search. Review collects revisions, limits on claims, transitions and source checks. Notes holds your saved excerpts and conversations. Select Continue conversation to restore a discussion.'),
    el('p','',live?.notebook?'Your local reader saves notes, conversations and review marks in the .paper-logic folder beside this paper. The skill can read them again in another chat. Drafts stay in this browser.':'Notes, conversations and review marks stay in this browser. Export a backup to bring them into the local reader or another browser.'),
    el('p','','Type beneath the paper, or highlight a passage to ask about it or write a note. In the question bar, choose Compare and select another sentence in the paper. Answer links lead back to the quoted source. If the wording cannot be matched, the reader shows the whole sentence.'),
    el('h3','','Scope'),el('p','',r.scope),el('p','attribution',r.flow.length+' of '+paras.size+' passages reviewed   Source '+doc.source_id),
    el('p','',live&&live.agent!=='host'?'Send shares the question, selected text, up to ten linked sentences, relevant equations, reference titles, argument links and up to four prior turns with your chosen CLI. '+(live.automatic?'When automatic review is on, selecting a paragraph also requests a new reading. ':'Use Reassess to request a new paragraph reading. ')+'A reassessment shares that paragraph, its equations, one neighboring sentence on each side, the title, section, claims and contributions with '+live.name+'. Account usage may apply.':'The analysis is stored in this file. Selecting a passage makes no network request. Copy question prepares a prompt and its sources for your current AI chat.'));
  if(doc.warnings?.length||doc.omissions?.length){
    body.append(fold('Source extraction',d=>{
      d.append(el('p','',doc.omissions.length+' blocks were excluded from the prose index. The reader restores '+(doc.displays||[]).length+' display equations. Consult the linked exhibits for the original tables and figures.'));
      for(const w of doc.warnings)d.append(el('p','attribution',w));
    }));
  }
  if(r.issues.length||r.checks.length)body.append(fold('Review notes and sources',d=>{
    r.issues.forEach(i=>issueBlock(d,i));r.checks.forEach(c=>checkBlock(d,c));
    for(const t of r.threads||[])threadBlock(d,t);
  }));
  if(meta)body.append(fold('Crossref metadata',d=>{
    for(const [k,row] of Object.entries(meta.records))d.append(el('p','',k+'   '+row.state),el('p','attribution',[row.title,row.doi,row.year].join('  ')));
  }));
};
function requestText(p){
  const equations=(doc.displays||[]).filter(e=>owner.get(e.after)===p);
  const lines=p.sentences.map((s,i)=>String(i+1)+'. '+s.text+equations.filter(e=>e.after===s.id).map(e=>'\n'+e.tex).join(''));
  return 'Use Paper Logic to review paragraph '+p.id+' of '+serifTitle+' ('+doc.source_id+'). '+locate(p.sentences[0].id)+'\nIdentify the main point and its key sentence(s). For each sentence give a short label and explain how it supports, explains, qualifies or otherwise relates to the main point. Check adjacent transitions separately. Cite the specific premise or comparison at issue. Suggest a minimal repair only where needed.\n\n'+lines.join('\n');
}
async function copyRequest(p){
  const text=requestText(p);
  try{
    await navigator.clipboard.writeText(text);announce('Paragraph and review prompt copied.');
  }catch{
    const body=popup('Copy passage and prompt'),a=el('textarea');a.value=text;a.readOnly=true;body.append(a);a.select();
  }
}
const requested=new Map(),requestFailures=new Map();
let liveEnabled=Boolean(live?.automatic),inFlight=null,debounce=0;
function liveButton(){
  if(!live?.automatic)return;
  const b=$('live');
  b.hidden=false;
  b.textContent=live.name+(liveEnabled?' on':' off');
  b.title=liveEnabled?'Pause new requests':'Send selected paragraphs and context to '+live.name;
  b.setAttribute('aria-pressed',String(liveEnabled));
  b.onclick=()=>{
    liveEnabled=!liveEnabled;liveButton();
    if(state.view==='paragraph'){
      const box=$('review-control');if(box)liveControl(paras.get(state.id),box);
      if(liveEnabled)ensureReading(state.id);
    }
    announce(liveEnabled?'Selected paragraphs will be sent to '+live.name+'.':'New requests paused.');
  };
}
function liveControl(p,box){
  box.replaceChildren();
  const progress=requested.get(p.id);
  const model=live?.agent==='codex'?live.model||'':'';
  if(progress==='done'&&(live.model==null||flows.get(p.id).prefix==='live:'+(model?model+':':''))){
    box.append(el('span','attribution',(flows.get(p.id).prefix.split(':')[1]||live.name)+' review in this session'));return;
  }
  if((!liveEnabled||progress==='done')&&progress!=='waiting'&&progress!=='error'){
    if(live&&live.agent!=='host')box.append(action('Reassess with '+(model||live.name),'pen',()=>{if(!inFlight)fetchReading(p.id);else announce('Another review is running.')}));
    box.append(action('Copy paragraph prompt','copy',()=>copyRequest(p)));return;
  }
  if(progress==='error'){
    const code=requestFailures.get(p.id);
    const reason=code===401?'Sign in to '+live.name+' to reassess.':
      code===409?'Another request is in progress.':
      code===422?'Provider or model unavailable. Check the selection in Ask.':
      code===504?live.name+' timed out.':'Live review unavailable. Showing the saved analysis.';
    box.append(el('span','attribution',reason),
      btn('Retry','link',()=>{if(!inFlight){requested.delete(p.id);fetchReading(p.id)}}),
      action('Copy paragraph prompt','copy',()=>copyRequest(p)));return;
  }
  box.append(el('span','attribution',inFlight&&inFlight!==p.id?'Waiting for the previous review to finish.':live.name+' is reviewing this paragraph…'));
}
function ensureReading(pid){
  if(!liveEnabled||requested.has(pid)||inFlight)return;
  clearTimeout(debounce);
  debounce=setTimeout(()=>{
    if(liveEnabled&&!inFlight&&state.view==='paragraph'&&state.id===pid)fetchReading(pid);
  },320);
}
async function fetchReading(pid){
  inFlight=pid;requested.set(pid,'waiting');
  const box=$('review-control');
  if(box)liveControl(paras.get(pid),box);
  try{
    const fresh=await bridge.request('/paragraph',{pid});
    if(fresh.id!==pid)throw Error('Mismatched passage');
    Object.assign(bundle.targets,fresh.targets||{});
    flows.set(pid,fresh);requested.set(pid,'done');
    paraEls.get(pid).querySelector('.margin').setAttribute('aria-label','Paragraph '+byNumber(pid)+'  /  '+fresh.point);
  }catch(error){requested.set(pid,'error');requestFailures.set(pid,error.status)}
  inFlight=null;
  if(state.view==='paragraph'&&state.id===pid){
    const top=analysis.scrollTop,previous=analysis.querySelector('[data-sentence]:focus')?.dataset.sentence;
    paint(false);analysis.scrollTop=top;
    if(previous)analysis.querySelector('[data-sentence="'+previous+'"]')?.focus({preventScroll:true});
  }else if(state.view==='paragraph')ensureReading(state.id);
}
document.addEventListener('keydown',e=>{
  if(dialog.open||e.metaKey||e.ctrlKey||e.altKey||e.defaultPrevented)return;
  if(e.key==='Escape'&&!e.isComposing){
    if(chatOpen&&(!panel||discussion.contains(e.target))){e.preventDefault();leaveChat();return}
    if(panel){e.preventDefault();if(panel!=='notes'||!book.closeEditor())closePanel();return}
  }
  if(e.target.closest?.('input,textarea,select,[contenteditable]')||e.isComposing)return;
  if(!panel&&state.view==='paragraph'&&(e.key==='j'||e.key==='k')){
    e.preventDefault();shift(e.key==='j'?1:-1);return;
  }
  if(e.key==='/'){e.preventDefault();$('lookup').click()}
  if(e.key==='Escape'){
    const close=document.querySelector('.edge-info:not([hidden]) .close-relation, #precise-map:not([hidden]) .network-info .close-relation');
    if(close){close.click();return}
    if(depth&&stage?.back())return;
    if(depth&&trail.at(-1)?.depth)retreat();
    else if(depth){depth=false;paint(Boolean(state.sid))}
    else if(desk.classList.contains('wide'))wide(false);
    else if(state.term!=null)chooseTerm(state.term,'title');
    else retreat();
  }
});
new ResizeObserver(()=>{
  const resize=readingWidth!==page.clientWidth;
  readingWidth=page.clientWidth;
  const pivot=spot||(depth&&spaceSelection?spaceSelection.sid:state.sid);
  if(resize&&readingWidth&&trackingSelection&&pivot)reveal(pivot,true);
  schedule();updatePosition();updateSeparator();
}).observe($('reader'));
new ResizeObserver(schedule).observe($('plot'));
// Fragments address a saved view locally. They only select IDs and
// phrases already present in the review and never request live inference.
function sceneFromLink(){
  // Only publish the final view. A reload during navigation must not pick
  // up the temporary overview behind a notebook or an author review.
  readingFragment=true;
  try{return resolveScene()}
  finally{readingFragment=false}
}
function resolveScene(){
  if(dialog.open)dialog.close();
  const first=bundle.initialView==='galaxy'?'galaxy':'map';
  const [mode,id,part,sid,branch]=(location.hash.slice(1)||first).split('/');
  if(mode==='network'){
    const level=sid==='all'?true:sid==='branch'&&nodes.has(branch)?branch:null;
    trail=[];trace(id,part,null,false,'graph',{mode:level});return true;
  }
  if(mode==='precise'){trail=[];trace(id,part,sid!=null?Number(sid):null,false);return true}
  if(mode==='claims'){trail=[];navigate({view:'outline',id:null,sid:null},{push:false,scroll:false});return true}
  if(mode==='paragraph'&&paras.has(id)){
    trail=[];const p=paras.get(id);
    // Shared links always use saved analysis, even in a review-on-click session.
    navigate({view:'paragraph',id,point:null,node:nodes.get(sid)?.at.includes(part)?sid:'',sid:owner.get(part)===p?part:flows.get(id)?.main?.[0]||p.sentences[0].id},{push:false});
    document.fonts.ready.then(()=>revealStep(true));
    return true;
  }
  if(['review','figure','table','ask','citation','gallery','notes','conversations'].includes(mode)){
    trail=[];navigate({view:'overview',id:null,point:null,sid:null},{push:false,scroll:false,spatial:first==='galaxy'});
    if(mode==='review')openAuthor(id);
    else if(mode==='notes'||mode==='conversations')book.open(mode==='notes'?'notes':'threads',id);
    else if(mode==='ask')openDiscussion(id);
    else if(mode==='citation'){
      const key=Object.keys(doc.references||{}).find(k=>r.labels?.[k]===id||k===id);
      if(key)showWorks([key]);
    }
    else{
      const f=figKeys.get(mode[0]+(id||'').toLowerCase());
      if(f)displayFigure(f);else if(figures.length)showGallery();
    }
    return true;
  }
  if(!['galaxy','motion','map','claim'].includes(mode))return false;
  trail=[];
  const item=mode==='galaxy'||mode==='claim'?claimIndex.get(id):null;
  const next={view:'overview',id:null,point:null,sid:null};
  if(mode==='map'&&id&&guide?.path?.[Number(id)-1]){
    next.step=Number(id)-1;next.sid=guide.path[next.step].sid;
  }
  if(item){
    Object.assign(next,{view:'claim',id:item.id,sid:nodes.get(item.id).at[0]});
    const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const i=part?item.terms?.findIndex(t=>slug(t.phrase)===part):-1;
    if(i>=0){
      const t=item.terms[i],j=t.steps.findIndex(s=>s.sid===sid);
      next.term=i;next.step=j<0?(mode==='claim'?0:null):j;next.sid=t.steps[Math.max(j,0)].sid;
    }
  }
  askForExample=mode==='motion'&&Boolean(guide?.illustration);
  navigate(next,{push:false,scroll:Boolean(next.sid),spatial:mode==='galaxy'||mode==='motion'});
  if(mode==='claim'&&next.term!=null)showInAnalysis(analysis.querySelector('.proof-step[aria-pressed=true]'),45);
  return true;
}
window.addEventListener('hashchange',sceneFromLink);
buildPaper();liveButton();updateSeparator();$('overview').setAttribute('aria-pressed','true');
chat.select(activeTarget());book.start();
if(!sceneFromLink())paint(false);
// Webfonts can change wrapping after a link first positions the manuscript.
document.fonts.ready.then(()=>{
  const sid=spot||(depth&&spaceSelection?.sid)||state.sid;
  if(sid&&!scrollingByHand)reveal(sid);
  schedule();updatePosition();
});
})();
