(() => {
'use strict';
const $=id=>document.getElementById(id);
const bundle=JSON.parse($('bundle').textContent);
const {doc,review:r,figures,roles,kinds,levels,meta,live,basis,coherence,status}=bundle;
// Share a printed page without conflating its figure and table citations.
for(const [index,entry] of (r.exhibits||[]).entries()){
  if(entry.pageImage==null||figures.some(f=>f.index===index))continue;
  const page=figures.find(f=>f.index===entry.pageImage);
  if(page)figures.push({...entry,index,image:page.image,format:page.format,width:page.width,height:page.height});
}
figures.sort((a,b)=>a.index-b.index);
// Use the matched PDF page when available. A TeX caption alone is never an image.
const sourceRefs=new Map(),sourceFigures=new Map();
for(const [i,entry] of (doc.texExhibits||[]).entries()){
  const {title,ref,caption,at,file,line,rows}=entry,index='tex'+i;
  let f=figures.find(f=>f.ref===ref||f.aliases?.includes(ref));
  if(!f){
    f={index,title,ref,caption,at,file,line,rows,sourceOnly:true};
    figures.push(f);
  }else if(rows&&!f.table&&f.ref===ref){
    // The PDF shows the typeset page. Its paired source retains a distinct
    // target, so an answer can cite the TeX rows without reading the image.
    f.tex={...entry,index};
  }
  sourceRefs.set(ref,f);sourceFigures.set('figure:'+index,f);
}
if(live?.preview)document.title='Preview   /   '+document.title;
const index=arr=>new Map(arr.map(o=>[o.id,o]));
const nodes=index(r.nodes),issues=index(r.issues),paras=index(doc.paragraphs),flows=index(r.flow.map(f=>bundle.flowRepairs?.[f.id]||f));
const sentences=new Map(),owner=new Map(),sectionFor=new Map(),paraEls=new Map(),sentEls=new Map(),sections=[];
const eqs=new Map(),eqLabels=new Map(),eqElements=new Map();
const headingRefs=new Map(Object.entries(doc.sectionLabels||{}));
for(const eq of doc.displays||[]){
  if(!eqs.has(eq.after))eqs.set(eq.after,[]);
  eqs.get(eq.after).push(eq);
  for(const key of [eq.key,...eq.aliases||[]])if(key)eqLabels.set(key,eqLabels.has(key)?null:eq);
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
const compactReader=matchMedia('(max-width:760px)'),mobile=()=>compactReader.matches;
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
  if(live?.preview||!url||!url.startsWith('https://'))return el('span','attribution',label);
  const a=el('a','jump',label);a.append(icon('jump'));a.href=url;a.rel='noreferrer noopener';a.target='_blank';return a;
}
function byNumber(pid){return paras.get(pid).pos+1}
// Use the numbers printed in the paper. The global ID remains searchable and
// lives in permalinks, tooltips and machine-readable references.
function passageRef(sid,format=''){
  const p=owner.get(sid),number=byNumber(p.id),at=p.sentences.indexOf(sentences.get(sid))+1;
  if(format==='compact')return '¶'+number+'/'+at;
  if(format==='full')return 'Paragraph '+number+', sentence '+at+' ('+sid.toUpperCase()+')';
  return '¶'+number+', sentence '+at;
}
function locate(sid,short=false){
  const p=owner.get(sid), s=sentences.get(sid), f=flows.get(p.id);
  const page=f?.page||(p.file.toLowerCase().endsWith('.pdf')?String(s.line):'');
  const pg=page?(/[–-]/.test(page)?'pp. ':'p. ')+page:'';
  if(short)return pg||'Paragraph '+byNumber(p.id);
  const file=p.file+(p.file.endsWith('.pdf')?'':', '+(s.line===s.end?'line ':'lines ')+s.line+(s.line===s.end?'':'–'+s.end));
  return (pg?pg+'   ':'')+file;
}
function normalized(text){
  return text.replace(/\\(?:textbf|emph|textit|texttt|textrm|mbox|textsc|underline)\{([^{}]+)\}/g,'$1')
    .replace(/\\([%_&#$])/g,'$1').replace(/~/g,' ').replace(/\\[,;:]|\\ /g,' ')
    .replace(/\\((?:auto|[cC]|eq)?ref|[cC]ite\w*|(?:[aA]uto|[tT]ext|[pP]aren|[fF]oot)cite)\*?\s*(?:\[([^\]]*)\]\s*)?(?:\[([^\]]*)\]\s*)?\{([^{}]+)\}/g,(raw,cmd,a,b,key)=>{
      const keys=key.split(',').map(s=>s.trim()),isCite=/cite/i.test(cmd);
      if(/^(auto|c)ref$/i.test(cmd)){
        const names=keys.map(k=>figures.find(f=>f.ref===k||f.aliases?.includes(k))?.title.split(/\s*[·—]\s*/,1)[0]);
        return names.every(Boolean)?names.join(', '):raw;
      }
      const labels=keys.map(k=>r.labels?.[k]??(isCite?k:null));
      if(labels.some(v=>v===null))return raw;
      if(isCite&&labels.every(x=>/^\d+$/.test(x)))labels.sort((a,b)=>Number(a)-Number(b));
      const t=labels.join(', ');
      if(!isCite)return cmd==='eqref'?'('+t+')':t;
      const before=b==null?'':a,after=b??a;
      return (before?before+' ':'')+'['+t+']'+(after?', '+after:'');
    }).replace(/---/g,'—').replace(/--/g,'–').replace(/\\@/g,'');
}
// Keep long formulas within their column. The track shows how much is
// offscreen even on systems that hide native scrollbars.
function mathPosition({target:t}){
  t.style.setProperty('--math-offset',100*t.scrollLeft/Math.max(1,t.scrollWidth-t.clientWidth)+'%');
}
const equationSize=new ResizeObserver(entries=>{
  // Read the entire batch before any style changes. Hundreds of formulas
  // can resize at once when the reader moves its divider.
  const sizes=entries.map(({target:t})=>[t,t.clientWidth,t.scrollWidth,t.scrollLeft]);
  for(const [t,width,full,left] of sizes){
    if(!t.isConnected){equationSize.unobserve(t);continue}
    if(width&&full>width+1){
      t.classList.add('scroll-math');
      const key=t.closest('.net-node')?'Shift+':'';
      if(t.matches('.math,.math-run'))t.tabIndex=0;
      t.setAttribute('aria-keyshortcuts',key+'ArrowLeft '+key+'ArrowRight');
      if(!t.onscroll)t.mathHint=t.getAttribute('aria-description')||'';
      t.setAttribute('aria-description',(t.mathHint+' Scroll formula with '+key+'Left / '+key+'Right').trim());
      t.style.setProperty('--math-portion',100*width/full+'%');
      t.style.setProperty('--math-offset',100*left/(full-width)+'%');
      t.onscroll=mathPosition;
    }else if(t.onscroll){
      t.classList.remove('scroll-math');
      if(t.matches('.math,.math-run'))t.removeAttribute('tabindex');
      if(t.mathHint)t.setAttribute('aria-description',t.mathHint);else t.removeAttribute('aria-description');
      t.removeAttribute('aria-keyshortcuts');t.onscroll=null;
    }
  }
});
// A card uses its existing button as the keyboard target. Shift keeps
// arrow keys available for moving between nodes in the full graph.
document.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key)||e.altKey||e.metaKey||e.ctrlKey||!getSelection().isCollapsed)return;
  if(!e.target.matches?.('.scroll-math')||!!e.target.closest('.net-node')!==e.shiftKey)return;
  e.preventDefault();e.stopPropagation();
  e.target.scrollLeft+=e.key==='ArrowRight'?40:-40;
},true);
// Resolve the parent button once its children have been attached. Observing
// it from within a child resize callback creates a loop in WebKit.
const pendingMath=new Set();
function watchFormula(span){
  if(!pendingMath.size)queueMicrotask(()=>{
    for(const n of pendingMath)if(n.isConnected)equationSize.observe(n.closest('button,summary,a')||n);
    pendingMath.clear();
  });
  pendingMath.add(span);
}
function formula(tex,display=false){
  const span=el('span','math');
  try{
    if(tex.length>9000)throw Error('Long formula');
    katex.render(tex,span,{output:'mathml',displayMode:display,maxSize:12,maxExpand:800,
                           trust:false,strict:'ignore',throwOnError:true});
    // In WebKit a normal hat can stretch past its index. Leave explicit
    // wide accents alone.
    for(const op of span.querySelectorAll('mover[accent="true"] > mo:not([stretchy])'))
      if(op.textContent==='^')op.setAttribute('stretchy','false');
  }catch{
    span.textContent=tex;span.classList.add('raw-math');
  }
  if(display)watchFormula(span);
  return span;
}
function equationTag(eq,key=eq.key){
  if(Object.hasOwn(r.labels||{},key))return r.labels[key];
  return (eq.key===key&&r.equationNumbers?.[eq.after])||key?.replace(/^eq(?:uation)?[:_-]/i,'').replace(/[_-]/g,' ');
}
function equationLocation(eq){
  return eq.file&&eq.line?eq.file+', line '+eq.line:locate(eq.after);
}
function displayMath(math,eq){
  const display=el('span','display-math');
  display.append(math);
  if(eq){
    display.dataset.sid=eq.after;display.paperSource='\\['+eq.tex+'\\]';
    eqElements.set(eq,display);display.equation=eq;
    display.tabIndex=-1;display.title=equationLocation(eq);
    const tag=[eq.key,...eq.aliases||[]].map(k=>equationTag(eq,k)).filter(Boolean).join(', ');
    if(tag)display.append(el('span','eq-number','('+tag+')'));
  }
  return display;
}
function appendSource(target,text){
  let start=0;
  if(eqLabels.size||headingRefs.size||sourceRefs.size)for(const m of text.matchAll(/\\((?:[cC]|eq|auto)?ref)\*?\s*\{([^{}]+)\}/g)){
    const keys=m[2].split(',').map(k=>k.trim());
    const refs=m[1]==='eqref'?eqLabels:[sourceRefs,headingRefs,eqLabels].find(map=>keys.every(k=>map.has(k)));
    if(!refs)continue;
    const matched=keys.map(k=>refs.get(k)),section=refs===headingRefs;
    if(!matched.every(Boolean))continue;
    target.append(normalized(text.slice(start,m.index)));
    const kind=section?'Section':'Equation';
    if(refs!==sourceRefs&&/^(auto|c)ref$/i.test(m[1]))target.append(kind+(matched.length===1?' ':'s '));
    matched.forEach((ref,i)=>{
      if(i)target.append(', ');
      if(refs===sourceRefs){
        const title=m[1]==='ref'?figTag(ref).replace(/^(?:Figure|Table)\s+/i,''):figTag(ref);
        if(!target.classList?.contains('s')){target.append(title);return}
        const b=btn(title,'reference source-link',ev=>{ev.stopPropagation();displayFigure(ref,target.dataset.sid)},'Open '+figTag(ref));
        b.title=ref.caption||ref.title;target.append(b);return;
      }
      const sid=section?ref.sid:ref.after;
      const label=section?r.labels?.[keys[i]]||r.sections?.[ref.name]||'“'+normalized(ref.name)+'”':equationTag(ref,keys[i]);
      const title=section||m[1]==='ref'?label:'('+label+')';
      if(!target.classList?.contains('s')){target.append(title);return}
      const link=btn(title,section?'reference section-link':'reference equation-link',event=>{
        event.stopPropagation();
        if(chatOpen&&chat.pairing()){chat.fromPaper(sid);return}
        readSentence(sid,section?undefined:ref);
      },'Read '+kind.toLowerCase()+' '+(section?normalized(ref.name):label));
      link.title=(section?normalized(ref.name):keys[i])+' / '+passageRef(sid,'full');
      target.append(link);
    });
    start=m.index+m[0].length;
  }
  target.append(normalized(text.slice(start)));
}
function typeset(target,text,prose=false){
  // Reviewer prose and notes use punctuation like "~12%" and "--model" literally.
  const append=s=>prose?target.append(s):appendSource(target,s);
  // Drop a formatting wrapper before separating its inline math or citation.
  if(!prose)text=text.replace(/\\(?:textbf|emph|textit|texttt|textrm|mbox|textsc|underline)\{((?:[^{}]|\{[^{}]*\})+)\}/g,
    (raw,t)=>/\$|\\[([]|\\\w+\{/.test(t)?t:raw);
  const inline=target.classList?.contains('s')&&eqs.get(target.dataset.sid)?.filter(e=>e.inline);
  let start=0;
  for(const m of text.matchAll(/(?<!\\)\$\$((?:\\.|[^$\\])+?)\$\$|(?<!\\)\$((?:\\.|[^$\\])+?)\$(?!\d)|\\\(([\s\S]*?)\\\)|\\\[([\s\S]+?)\\\]/g)){
    if(m[2]&&prose&&/^\d[\s\S]*\s$/.test(m[2]))continue;
    if(m.index>start)append(text.slice(start,m.index));
    const displayMode=!!(m[1]||m[4]);
    const math=formula(m[1]??m[2]??m[3]??m[4],displayMode);math.paperSource=m[0];
    start=m.index+m[0].length;
    if(displayMode){
      target.append(displayMath(math,inline&&inline.shift()));
    }else{
      // Keep punctuation with its formula, including at the end of a long scroll.
      const run=el('span','math-run'),tail=text.slice(start).match(/^[.,;:!?)\]，。？！]+/)?.[0]||'';
      run.append(math,tail);target.append(run);start+=tail.length;
      watchFormula(run);
    }
  }
  append(text.slice(start));
  return target;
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
function stepLabel(t,s){
  const title=x=>x.mapLabel||labelFor(nodes.get(x.node)),name=title(s);
  if(!t.steps.some(x=>x!==s&&title(x)===name))return name;
  return passageRef(s.sid,'compact')+' / '+name;
}
// The fixed reading strip has room for one line. Keep long equations in
// the node and use its role and exact sentence here.
const stripLabel=(text,kind,sid)=>/\$|\\[[(]/.test(text)?kind+'   '+passageRef(sid,'compact'):text;
const stripPeriod=v=>v.replace(/\.$/,'');
const readingLayout=bundle.readingLayout||{};
const sectionOf=p=>readingLayout[p.id]?.credit?'Paper details':readingLayout[p.id]?.section||p.section;
const bodyRows=doc.paragraphs.filter(p=>!readingLayout[p.id]?.credit);
if(!bodyRows.length)bodyRows.push(...doc.paragraphs);
const tagOf=(sid,compact=false)=>{
  const p=owner.get(sid), parts=sectionOf(p).split(' › ');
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
let currentPara=bodyRows[0],scrollFrame=0,readingWidth=0,trackingSelection=false,reflowPlace;
let mapDepth=bundle.initialView==='galaxy';
let depth=false,stage=null,spaceSelection=null,frame=0,showAll=false;
let noticeTimer=0;
function announce(text,quiet=false,duration=quiet?1400:3000){
  const notice=$('notice');
  clearTimeout(noticeTimer);
  notice.classList.toggle('sr-only',quiet);
  notice.textContent=text;
  noticeTimer=setTimeout(()=>notice.textContent='',duration);
  const current=noticeTimer;
  return ()=>{if(current===noticeTimer){clearTimeout(current);notice.textContent=''}};
}
// Mount a single companion over the map. Returning restores the original
// camera, claim path and reading position, including a comparison detour.
let panel='',chatOpen=false,panelScroll=0,spot=null,returnFocus=null,selectedReview='',chatReturn=null;
const author=$('author'),discussion=$('discussion'),selectionButton=$('selection-actions');
function tagTarget(node,key){
  if(Object.hasOwn(bundle.targets,key))node.dataset.discuss=key;
  return node;
}
function marked(tag,cls,txt,key){
  const node=tagTarget(el(tag,cls),key);
  if(txt)typeset(node,txt,true);
  return node;
}
function askItem(key,label='Ask',cls='quiet-action'){
  const b=action(label,'chat',()=>chat.askPassage(key),cls);
  b.title='Discuss this passage with Codex or Claude';b.hidden=!Object.hasOwn(bundle.targets,key);return b;
}
function activeTarget(){
  if(panel==='notes'&&spot)return spot;
  if(panel==='author'&&selectedReview)return reviewSid||selectedReview;
  const selected=depth&&spaceSelection;
  if(selected){
    if(selected.link!=null)return 'edge:'+selected.link;
    if(state.orbit&&selected.sid!==nodes.get(state.orbit).at[0])return selected.sid;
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
let detour=null;
const backToPlace=$('back-to-place');
function dropSpot(clear=true){
  if(clear){detour=null;backToPlace.hidden=true}
  if(spot){sentEls.get(spot)?.classList.remove('spotlight');book.marks.pointTo()}
  delete paper.dataset.quoteInk;
  discussion.querySelector('.answer-link[aria-pressed=true]')?.setAttribute('aria-pressed','false');
  for(const n of paper.querySelectorAll('.quoted-math'))n.classList.remove('quoted-math');
  spot=null;desk.classList.remove('inspecting');globalThis.CSS?.highlights?.delete('excerpt');
}
function returnFromSource(){
  const old=detour;if(!old)return;
  if(panel==='notes'&&chatOpen&&(mobile()||$('notebook').contains(chatReturn)))return leaveChat();
  const collapsing=chatOpen&&page.clientHeight<78;
  if(collapsing)leaveChat(false);
  else dropSpot();
  if(old.sid)reveal(old.sid);else page.scrollTop=old.top;
  if(collapsing)page.focus({preventScroll:true});
  else if(old.focus?.isConnected&&old.focus!==document.body&&old.focus.offsetWidth)old.focus.focus({preventScroll:true});
  else (panel==='notes'?$('notes'):page).focus({preventScroll:true});
  updatePosition();
}
backToPlace.onclick=returnFromSource;
function renderedText(text,prose=false){
  const inline=typeset(el('span'),text,prose);
  inline.querySelectorAll('annotation,annotation-xml').forEach(n=>n.remove());
  return inline.textContent.trim();
}
function spotlight(sid,quote='',entry,preview=false){
  dropSpot(false);
  const node=sentEls.get(sid);if(!node)return;
  if(desk.classList.contains('wide'))wide(false);
  if(!preview&&!detour&&(chatOpen||panel==='notes')){
    detour={top:page.scrollTop,focus:document.activeElement};
    const notes=panel==='notes'&&(!chatOpen||mobile()||$('notebook').contains(chatReturn));
    backToPlace.replaceChildren(icon('return'),notes?'Back to notes':'Back to text');
    backToPlace.hidden=false;
  }
  spot=sid;desk.classList.add('inspecting');node.classList.add('spotlight');
  if(entry?.id)book.marks.pointTo(entry.id);
  reveal(sid,true);
  if(!preview&&panel==='notes'&&mobile()&&!chatOpen)backToPlace.focus({preventScroll:true});
  // Match literal manuscript text across markup and clickable references.
  // If TeX has no literal equivalent on screen the whole sentence remains selected.
  if(!quote?.trim()||!globalThis.CSS?.highlights||!globalThis.Highlight)return;
  const phrase=renderedText(quote);if(!phrase)return;
  const ranges=book.marks.ranges(sid,phrase,entry);
  if(!ranges.length)return;
  for(const range of ranges)range.commonAncestorContainer.closest?.('.display-math')?.classList.add('quoted-math');
  const excerpt=new Highlight(...ranges);excerpt.priority=1;
  const ink=entry&&book.marks.meta(entry)?.color;
  if(ink&&ink!=='plain'){
    paper.dataset.quoteInk=ink;
    excerpt.note=entry;
  }
  CSS.highlights.set('excerpt',excerpt);
  const rr=ranges[0].getBoundingClientRect(),frame=page.getBoundingClientRect();
  if(rr.height&&rr.height<frame.height-20&&(rr.top<frame.top||rr.bottom>frame.bottom)){
    page.scrollTop+=rr.top-frame.top-Math.max(12,(frame.height-rr.height)*.4);
  }
}
function showPanel(name,restore=true){
  if(name)book.marks.cancel();
  if(name&&chatOpen&&mobile())leaveChat(false);
  if(name==='notes'){detour=null;backToPlace.hidden=true}
  if(panel===name)return;
  if(!panel&&name){
    if(desk.classList.contains('wide'))wide(false);
    panelScroll=page.scrollTop;returnFocus=document.activeElement===document.body?$(name==='author'?'review':'notes'):document.activeElement;
  }
  // Keep the passage selected in Review or Ask when switching to Notes.
  noteReview=name==='notes'&&panel==='author'?reviewForNote(spot):null;
  if(name!=='notes'||!spot)dropSpot();
  selectionButton.hidden=true;
  stage?.pause(Boolean(name));
  panel=name;desk.classList.toggle('with-panel',!!name);
  desk.classList.toggle('notes-open',name==='notes');
  if(chatOpen)chat.fit();
  desk.classList.toggle('spatial',depth&&!name);
  if(depth&&!name&&restore)fitSpace();
  $('review').setAttribute('aria-pressed',String(name==='author'));
  $('notes').setAttribute('aria-pressed',String(name==='notes'));
  syncLocation();
  for(const id of ['plot','space-view','analysis','crumb','view-mode','map-guide','precise-map'])$(id).inert=!!name;
  author.hidden=name!=='author';$('notebook').hidden=name!=='notes';
  if(!name){
    if(restore){
      page.scrollTop=panelScroll;
      if(returnFocus?.isConnected&&returnFocus.offsetWidth)returnFocus.focus({preventScroll:true});
      else $('notes').focus({preventScroll:true});
    }
    returnFocus=null;
  }
  updatePosition();writeLocation();
}
const closePanel=()=>{if(panel)showPanel('')};
// If a split view collapses, keep the active notebook editor in front.
let noteFocus;
document.addEventListener('focusin',e=>{
  if(!dialog.open)noteFocus=$('notebook').contains(e.target)?e.target:null;
});
compactReader.addEventListener('change',()=>{
  if(!mobile()||panel!=='notes'||!chatOpen||!noteFocus?.isConnected)return;
  leaveChat(false);
  noteFocus.focus({preventScroll:true});
});
function leaveChat(restore=true){
  if(!chatOpen)return;
  page.inert=false;
  chatOpen=false;desk.classList.remove('chat-open');
  discussion.classList.remove('engaged');
  const origin=detour;
  chat.conceal();dropSpot();
  if(restore){
    if(panel==='author')restoreReview();
    else if(origin?.sid)reveal(origin.sid);
    else if(origin)page.scrollTop=origin.top;
    const fallback=panel==='notes'&&mobile()?$('notebook').querySelector('.book-tab[aria-pressed=true]'):null;
    const back=chatReturn?.isConnected&&chatReturn.offsetWidth&&!chatReturn.matches('.skip')&&!discussion.contains(chatReturn)
      &&(!fallback||$('notebook').contains(chatReturn))?chatReturn:fallback||$('discuss');
    back.focus({preventScroll:true});
  }
  chatReturn=null;
  updatePosition();
}
function readSentence(sid,eq){
  if(chatOpen&&mobile())leaveChat(false);
  const display=eqElements.get(eq);
  openPara(owner.get(sid).id,sid,true,true,'',display?.equation);
  (display?.querySelector('.scroll-math')||display||$('where').querySelector('.flow-cursor')||$('atlas')).focus({preventScroll:true});
}
const bridge=paperBridge(bundle,receivePosition);
const book=paperNotebook({bundle,bridge,el,btn,action,icon,typeset,renderedText,searchKey,owner,sentences,byNumber,tagOf,passageRef,activeTarget,popup,copyText,exhibit,selectedWorks,
  ask:(...args)=>chat.askPassage(...args),reviewForNote,reviewLink,
  pairing:()=>chatOpen&&chat.pairing(),
  clearSelection:()=>{if(pendingSelection)finishSelection()},
  container:$('notebook'),locate:spotlight,read:readSentence,show:()=>showPanel('notes'),close:closePanel,
  resume:(...args)=>chat.resume(...args),resumeDraft:d=>chat.resumeDraft(d),announce,onView:writeLocation,onMarks:items=>{
    const keys=reviews.flatMap(g=>g.rows).filter(row=>items.some(x=>sameReview(x,row))).map(row=>row.key);
    const changed=keys.length!==reviewed.size||keys.some(k=>!reviewed.has(k));
    reviewed.clear();for(const k of keys)reviewed.add(k);
    if(changed&&panel==='author')drawReview();
  }});
const atlasMap=paperArgument({bundle,el,btn,action,icon,typeset,owner,sentences,nodes,flows,claims,
  claimIndex,research,tagOf,passageRef,previewLink,tagTarget,askItem,openClaim,openPara,showWorks,
  nodeKind,openSpaceExample,exhibits,edgeMarks,marks,book,
  read:readSentence,review:openAuthor,retreat,updateURL:writeLocation,hasTrail:()=>!!trail.length,
  outline:showOutline,vec,trace,selectOnMap,networkScreen,
  step:(i,sid)=>{
    state.step=i;state.sid=sid;
    dropSpot();highlight(!!sid);updatePosition();writeLocation();followFocus();
  },
  source:sid=>{state.sid=sid;dropSpot();highlight(true);updatePosition();writeLocation();followFocus()}
});
const chat=paperDiscussion({bundle,el,btn,action,icon,typeset,normalized,owner,sentences,nodes,book,bridge,exhibit,popup,selectedWorks,
  byNumber,tagOf,passageRef,container:discussion,spotlight,read:readSentence,close:leaveChat,copyText,announce,
  getFocus:()=>{
    if(panel==='author'||panel==='notes'&&spot||trackingSelection||!currentPara)return activeTarget();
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
function openDiscussion(key,excerpt='',other='',locate=true,pin=''){
  book.marks.cancel();
  if(!Object.hasOwn(bundle.targets,key))key=state.sid||currentPara.sentences[0].id;
  if(desk.classList.contains('wide'))wide(false);
  if(!chatOpen)chatReturn=document.activeElement===document.body?null:document.activeElement;
  chatOpen=true;desk.classList.add('chat-open');discussion.classList.add('engaged');
  chat.select(key,excerpt,other,pin);
  const sid=bundle.targets[key].ids[0];
  if(locate){
    if(excerpt||!trackingSelection||sid!==state.sid)spotlight(sid,excerpt,book.marks.reference(key,excerpt,pin));
    else reveal(sid,true);
  }
  chat.typing();
}
$('notes').onclick=()=>panel==='notes'?closePanel():book.open();
$('review').onclick=()=>panel==='author'?closePanel():openAuthor();
// Selecting a phrase never triggers paragraph navigation or sends a request.
let pendingSelection=null;
function finishSelection(){
  const selected=pendingSelection;
  pendingSelection=null;selectionButton.hidden=true;
  getSelection().removeAllRanges();
  if(selected?.mark&&selectionButton.contains(document.activeElement))page.focus({preventScroll:true});
  return selected;
}
const inks=book.marks.colors(color=>{
  const mark=finishSelection()?.mark;
  if(!mark)return;
  book.marks.mark(mark,color);
});
selectionButton.prepend(inks);
function selectedAnalysis(range,node){
  const math=[...node.querySelectorAll('.math')].filter(m=>m.paperSource&&range.intersectsNode(m));
  if(!math.length)return range.toString().trim();
  // Include complete formulas even if a drag ended on just one subscript.
  const whole=range.cloneRange();
  if(math[0].contains(range.startContainer))whole.setStartBefore(math[0]);
  if(math.at(-1).contains(range.endContainer))whole.setEndAfter(math.at(-1));
  const fragment=whole.cloneContents();
  fragment.querySelectorAll('.math').forEach((m,i)=>m.replaceWith(math[i]?.paperSource||m.textContent));
  return fragment.textContent.trim();
}
function inspectSelection(){
  if(selectionButton.contains(document.activeElement))return;
  selectionButton.hidden=true;pendingSelection=null;
  const s=getSelection();
  if(s.isCollapsed||!s.rangeCount||dialog.open)return;
  const range=s.getRangeAt(0),parent=n=>(n.nodeType===Node.ELEMENT_NODE?n:n.parentElement)?.closest('[data-discuss]');
  if(book.marks.highlighting()&&paper.contains(range.commonAncestorContainer))return;
  const a=parent(range.startContainer),b=parent(range.endContainer);
  const mark=book.marks.capture(range);
  if(!mark&&(!a||a!==b||a.closest('[hidden],[inert]')))return;
  const excerpt=mark?.text||selectedAnalysis(range,a);
  if(!excerpt||excerpt.length>(mark?24000:600))return;
  inks.hidden=!mark;
  $('note-selection').lastChild.data=mark&&book.marks.moving()?'Move':'Note';
  $('ask-selection').hidden=excerpt.length>600;
  $('tex-selection').hidden=!/(?:\$[^$]+\$|\\[[(])/.test(excerpt);
  let clip=range.commonAncestorContainer.parentElement;
  while(clip&&!/auto|scroll/.test(getComputedStyle(clip).overflowY))clip=clip.parentElement;
  pendingSelection={key:mark?.sid||a.dataset.discuss,excerpt,mark,range:range.cloneRange(),clip};
  placeSelection();
}
function placeSelection(){
  if(!pendingSelection)return;
  const {range,clip}=pendingSelection,rect=range.getBoundingClientRect(),box=clip?.getBoundingClientRect();
  if(!rect.height||rect.top>=Math.min(innerHeight,box?.bottom??innerHeight)||rect.bottom<=Math.max(0,box?.top??0)){
    if(selectionButton.contains(document.activeElement))finishSelection();
    selectionButton.hidden=true;return;
  }
  selectionButton.hidden=false;
  const w=selectionButton.offsetWidth,h=selectionButton.offsetHeight;
  selectionButton.style.left=Math.max(8,Math.min(innerWidth-w-8,rect.left+(rect.width-w)/2))+'px';
  selectionButton.style.top=Math.max(7,Math.min(innerHeight-h-7,rect.top>h+14?rect.top-h-7:rect.bottom+7))+'px';
}
document.addEventListener('selectionchange',inspectSelection);
document.addEventListener('keydown',e=>{
  if(!pendingSelection||paperComposing(e)||e.metaKey||e.ctrlKey||e.altKey||selectionButton.hidden)return;
  if(e.key==='Escape'){
    e.preventDefault();finishSelection();return;
  }
  if(e.key!=='Tab')return;
  const controls=[...selectionButton.querySelectorAll('button')].filter(b=>b.offsetWidth);
  const current=controls.indexOf(document.activeElement);
  const next=current<0?(e.shiftKey?controls.length-1:0):current+(e.shiftKey?-1:1);
  e.preventDefault();
  if(controls[next])controls[next].focus({preventScroll:true});
  else finishSelection();
});
document.addEventListener('pointerdown',e=>{
  if(selectionButton.contains(document.activeElement)&&!selectionButton.contains(e.target)){
    selectionButton.hidden=true;pendingSelection=null;
  }
},true);
document.addEventListener('click',ev=>{
  if(ev.detail&&!getSelection().isCollapsed&&ev.target.closest('[data-discuss]')&&pendingSelection){
    ev.preventDefault();ev.stopPropagation();
  }
},true);
document.addEventListener('scroll',e=>{
  if(pendingSelection&&e.target.contains?.(pendingSelection.range.startContainer))placeSelection();
},true);
window.addEventListener('resize',placeSelection);
selectionButton.onpointerdown=e=>e.preventDefault();
$('tex-selection').onclick=()=>{
  if(pendingSelection)copyText(finishSelection().excerpt,'Selection copied with TeX');
};
$('note-selection').onclick=()=>{
  if(!pendingSelection)return;
  const {key,excerpt,mark}=finishSelection();
  if(mark)book.marks.note(mark);else book.newNote(key,excerpt);
};
$('ask-selection').onclick=()=>{
  if(!pendingSelection)return;
  const {key,excerpt,mark}=finishSelection();
  chat.askPassage(key,excerpt,book.marks.pin(mark));
};
async function copyText(text,success){
  try{await navigator.clipboard.writeText(text);if(success)announce(success);return true}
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
    at:[...new Set([nodes.get(c.id).at[0],...c.links.map(pair=>edge(...pair))
      .filter(e=>e.kind==='limits'||edgeMarks[e.status]).map(e=>e.fromSid||nodes.get(e.from).at[0])])]}))},
  {id:'flow',title:'Flow',rows:[...flows.values()].filter(f=>f.flags?.length).map(f=>({
    key:'note:'+f.id,summary:f.point,level:coherence[f.coherence],why:f.note,at:f.flags}))},
  {id:'checks',title:'Evidence',rows:r.checks.map((c,i)=>({key:'check:'+i,summary:c.claim,level:c.citationWarning?'Citation needs review':status[c.status],why:c.why,at:c.at,check:c}))
    .sort((a,b)=>Number(!!b.check.citationWarning)-Number(!!a.check.citationWarning)||
      Number(a.check.status==='supported')-Number(b.check.status==='supported'))}
].filter(g=>g.rows.length);
const citationAlerts=reviews.find(g=>g.id==='checks')?.rows.filter(x=>x.check.citationWarning)||[];
const evidenceOnly=r.analysisOptions?.issues===false||(live?.libraryTools&&!r.issues.length);
if(evidenceOnly){
  $('review').textContent='Evidence';
  $('review').title='Check evidence and limits against the paper';
  $('review').hidden=!reviews.length;
}
if(citationAlerts.length){
  const counter=el('span','citation-count',citationAlerts.length);
  counter.setAttribute('aria-label',citationAlerts.length===1?'1 citation needs review':citationAlerts.length+' citations need review');
  $('review').append(counter);
  $('review').title=counter.getAttribute('aria-label');
}
let reviewTab=reviews[0]?.id,reviewSid='',reviewOrigin='',reviewOffset=0,noteReview;
const reviewed=new Set();
const reviewText=row=>row.level+' / '+row.summary;
const ratingLabel={supported:'Supported claim',partial:'Qualified claim',open:'Unverified claim',conflict:'Conflicting evidence'};
function reviewContext(row,sid){
  const kind=row.issue?'Revision':row.check?'Evidence check':row.claim?'Claim scope':'Paragraph flow';
  const lines=[reviewText(row),row.why];
  if(row.issue?.action)lines.push('Suggested edit   '+row.issue.action);
  if(row.issue?.rewrite)lines.push('Proposed wording   “'+row.issue.rewrite+'”');
  return {key:row.key,sid,kind,text:paperPrefix(lines.join('\n'),2000)};
}
function reviewForNote(sid){
  if(panel==='notes')return sid===spot&&sid===noteReview?.sid?noteReview:null;
  if(panel!=='author'||!sid||reviewSid!==sid)return;
  const row=reviews.find(g=>g.id===reviewTab)?.rows.find(x=>x.key===selectedReview);
  return row&&reviewContext(row,sid);
}
function reviewLink(context){
  const {key,sid,text}=context;
  const row=reviews.flatMap(g=>g.rows).find(x=>x.key===key);
  // A regenerated check can reuse a numeric position for a different question.
  if(!row?.at.includes(sid))return;
  const earlier=[reviewText(row),row.why,row.issue?.action,row.issue?.rewrite].filter(Boolean).join('\n');
  if(reviewContext(row,sid).text===text||paperPrefix(earlier,2000)===text)return ()=>{
    openAuthor(key,sid);
    author.querySelector('.review-title[aria-expanded=true]')?.focus({preventScroll:true});
  };
}
const sameReview=(x,row)=>x.target===row.key&&x.sid===row.at[0]&&(x.text===row.summary||x.text===reviewText(row));
const reviewPath=()=>selectedReview?'review/'+selectedReview+'/'+reviewSid:'review';
function restoreReview(){if(reviewSid)spotlight(reviewSid)}
const matchRank=row=>row.at[0]===reviewOrigin?0:row.at.includes(reviewOrigin)?1:2;
function openAuthor(id,sid){
  // Keep a deliberate source selection, including the secondary source of a check.
  // A shared review link always names its own item.
  reviewOrigin='';
  if(!id&&citationAlerts.length){
    const alert=citationAlerts.find(x=>x.at.includes(spot))||citationAlerts.find(x=>!reviewed.has(x.key))||citationAlerts[0];
    id=alert.key;
  }else if(!id&&evidenceOnly&&r.checks.length){
    const checks=reviews.find(g=>g.id==='checks').rows;
    id=(checks.find(x=>x.at.includes(spot))||checks[0]).key;
  }
  if(id){
    const key=id.includes(':')?id:'issue:'+id;
    const group=reviews.find(g=>g.rows.some(row=>row.key===key));
    if(group){
      const row=group.rows.find(r=>r.key===key);
      reviewTab=group.id;selectedReview=key;reviewSid=row.at.includes(sid)?sid:row.at[0];reviewOffset=0;
      reviewOrigin=reviewSid;
    }
  }else if((reviewOrigin=spot||(depth&&spaceSelection?.sid)||state.sid||'')){
    const matches=reviews.flatMap(g=>g.rows).filter(row=>matchRank(row)<2);
    const row=matches.find(x=>x.key===selectedReview)||matches.sort((a,b)=>matchRank(a)-matchRank(b))[0];
    if(row)reviewTab=reviews.find(g=>g.rows.includes(row)).id;
    selectedReview=row?.key||'';reviewSid=reviewOrigin;reviewOffset=0;
  }
  showPanel('author');
  drawReview();
}
function reviewDetail(where,row){
  const {issue,claim,at,check}=row;
  const selectSource=(sid,locateText=true)=>{
    reviewSid=sid;writeLocation();if(locateText)spotlight(sid);
    if(chatOpen)chat.follow(sid);
    for(const option of where.querySelectorAll('[data-review-sid]'))option.setAttribute('aria-pressed',String(option.dataset.reviewSid===sid));
  };
  const bar=el('div','review-sources');
  const primary=at[0],others=at.slice(1).sort((a,b)=>
    Number(b===reviewSid)-Number(a===reviewSid)||Number(a.slice(1))-Number(b.slice(1)));
  function passage(sid,preview){
    const choice=btn('','review-source',()=>selectSource(sid));
    choice.title=passageRef(sid,'full')+'  '+tagOf(sid)+'  '+normalized(sentences.get(sid).text);
    choice.dataset.reviewSid=sid;
    if(preview){
      const p=owner.get(sid),i=p.sentences.indexOf(sentences.get(sid));
      const summary=flows.get(p.id)?.sentenceMap?.[i];
      const cue=r.readingLinks?.find(v=>v.from===primary&&v.to===sid)?.why;
      choice.append(el('span','review-cue',check?.citationCandidates?.includes(sid)?'Citation found here':cue||summary?.label||summary?.role||tagOf(sid)));
    }
    choice.append(el('span','',passageRef(sid)),icon('jump'));
    if(preview){
      const text=el('span','review-quotation');
      typeset(text,sentences.get(sid).text);
      choice.append(text);
    }
    return choice;
  }
  const primaryLink=passage(primary,false);
  primaryLink.setAttribute('aria-label','Focus on '+passageRef(primary,'full'));
  bar.append(primaryLink);
  const related=el('div','review-related');
  related.hidden=!check?.citationWarning&&!others.includes(reviewSid);
  if(others.length){
    const more=btn('','related-toggle',()=>{
      related.hidden=!related.hidden;
      more.setAttribute('aria-expanded',String(!related.hidden));
      if(related.hidden&&reviewSid!==primary)selectSource(primary);
    });
    more.setAttribute('aria-expanded',String(!related.hidden));
    more.append(others.length+' related '+(others.length===1?'passage':'passages'),icon('down'));
    bar.append(more);
    for(const sid of others)related.append(passage(sid,true));
  }
  bar.append(el('span','space'),action('Read paragraph','book',()=>readSentence(reviewSid),'quiet-action'));
  const reason=marked('p','review-reason',row.why,row.key);
  if(check?.citationWarning){
    where.append(reason,el('p','citation-help','This link is provisional. The mismatch may come from the analysis or text extraction. It does not establish an error in the paper.'),bar,related);
  }else where.append(bar,related,reason);
  if(issue){
    const instruction=marked('p','repair',issue.action,'repair:'+issue.id);
    instruction.prepend(el('strong','','Suggested edit '));
    where.append(instruction);
    if(issue.rewrite){
      const proposed=el('details','proposed');
      const text=marked('blockquote','',issue.rewrite,'rewrite:'+issue.id);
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
    updateCheck();book.mark(row.key,row.at[0],reviewText(row),reviewed.has(row.key),x=>sameReview(x,row));
  });
  function updateCheck(){
    const seen=reviewed.has(row.key);
    acknowledge.replaceChildren(icon('check'),seen?'Reviewed':'Mark reviewed');
    acknowledge.setAttribute('aria-pressed',String(seen));acknowledge.title='Remember this review decision locally';
    where.parentElement.classList.toggle('reviewed',seen);
  }
  updateCheck();actions.append(acknowledge,action('Add note','pen',()=>book.newNote(reviewSid||primary),'quiet-action'));where.append(actions);
  selectSource(at.includes(reviewSid)?reviewSid:at[0]);
}
function drawReview(){
  const top=el('div','comp-head'),close=btn('','icon',closePanel,'Close review');
  close.append(icon('x'));
  top.append(el('h2','sr-only',evidenceOnly?'Evidence':'Author review'));
  const group=reviews.find(g=>g.id===reviewTab);
  if(group){
    const copy=action('Copy notes','copy',()=>{
      const rows=group.rows.map(row=>'- ['+(reviewed.has(row.key)?'x':' ')+'] '+reviewText(row)+' ('+row.at.join(', ')+')\n  '+
        [row.why,row.issue?.logic,row.issue?.action,row.issue?.rewrite,row.check?.source].filter(Boolean).join('\n  '));
      const key='A check mark records that you reviewed the item. Its evidence rating stays the same.';
      copyText('# '+serifTitle+'\n\n## '+group.title+'\n\n'+key+'\n\n'+rows.join('\n\n'),'Review notes copied.');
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
      // Follow the passage the writer is inspecting now, even after a note
      // detour or a choice made in a different review category.
      reviewOrigin=reviewSid||reviewOrigin;
      group.last=selectedReview;
      selectedReview=g.rows.find(row=>row.key===g.last&&row.at.includes(reviewOrigin))?.key||'';
      reviewTab=g.id;reviewOffset=0;reviewSid=reviewOrigin;drawReview();
      $('review-'+g.id).focus({preventScroll:true});
    });
    tab.id='review-'+g.id;tab.setAttribute('aria-pressed',String(group===g));
    tab.append(el('span','',g.rows.length));tabs.append(tab);
  }
  tabs.setAttribute('aria-label','Review categories');top.prepend(tabs,el('span','space'));
  author.append(list);
  const rows=reviewOrigin?group.rows.slice().sort((a,b)=>matchRank(a)-matchRank(b)):group.rows;
  if(!rows.some(row=>row.key===selectedReview)){
    if(!reviewOrigin||matchRank(rows[0])<2)selectedReview=rows[0].key;
    else{
      selectedReview='';
      list.append(el('p','review-unmatched','No item in '+group.title+' cites '+passageRef(reviewOrigin)+'. Select another passage below.'));
      spotlight(reviewOrigin);writeLocation();
    }
  }
  for(const row of rows){
    const box=el('article','review-item'),head=btn('','review-title',()=>{
      const target=head.getBoundingClientRect().top;
      if(selectedReview===row.key){
        head.setAttribute('aria-expanded','false');head.lastChild.replaceWith(icon('next'));
        details.hidden=true;selectedReview='';reviewSid='';dropSpot();writeLocation();return;
      }
      selectedReview=row.key;reviewSid=row.at[0];drawReview();
      const active=author.querySelector('.review-title[aria-expanded=true]');
      const viewport=author.querySelector('.review-list');
      viewport.scrollTop+=active.getBoundingClientRect().top-Math.min(target,viewport.getBoundingClientRect().top+18);
      active.focus({preventScroll:true});
    });
    const on=selectedReview===row.key,sid=row.at[0];
    box.classList.toggle('reviewed',reviewed.has(row.key));
    head.setAttribute('aria-expanded',String(on));
    const item=el('span','review-item-label');
    const para='Paragraph '+byNumber(owner.get(sid).id),where=tagOf(sid,true);
    const meta=el('small','',where===para?para:where+'   '+para);
    if(row.check||row.claim){
      const rating=el('span','check-rating',row.check?.citationWarning?row.level:ratingLabel[row.check?.status||row.claim.verdict]);
      rating.dataset.rating=row.check?.status||row.claim.verdict;
      meta.prepend(rating);
    }else meta.append(el('span','note-level',row.level));
    item.append(meta,el('strong','',row.summary));
    head.append(item,icon(on?'down':'next'));
    const details=el('div','review-body');details.hidden=!on;
    box.append(head,details);list.append(box);
    if(on)reviewDetail(details,row);
  }
  list.scrollTop=reviewOffset;
  const open=list.querySelector('[aria-expanded=true]');
  if(open&&(!reviewOffset&&reviewOrigin||open.getBoundingClientRect().top>=list.getBoundingClientRect().bottom-40))list.scrollTop+=open.getBoundingClientRect().top-list.getBoundingClientRect().top;
}
function buildPaper(){
  $('title').textContent=normalized(serifTitle);
  let prior=[];
  const frag=document.createDocumentFragment();
  const credits=el('details','paper-details');
  credits.append(el('summary','','Paper details'));
  const edition=doc.edition;
  if(bundle.sourceNote)credits.append(el('p','source-credit',bundle.sourceNote));
  if(edition&&typeof edition.credit==='string'&&/^\d{4}\.\d{4,5}(v\d+)?$/.test(edition.arxiv)){
    const line=el('div','source-credit',edition.credit+' ');
    const link=external('arXiv '+edition.arxiv,'https://arxiv.org/abs/'+edition.arxiv);
    link.title=edition.title||'Open the published paper';
    line.append(link);credits.append(line);
  }
  if(credits.childElementCount>1||bodyRows.length<doc.paragraphs.length)frag.append(credits);
  insertFigures(frag,'title');
  for(const p of doc.paragraphs){
    const layout=readingLayout[p.id]||{},info=layout.credit&&bodyRows.length<doc.paragraphs.length;
    const parts=info?prior:sectionOf(p).split(' › ').map(normalized);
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
    sectionFor.set(p.id,info?'Paper details':parts[0]||'Main text');
    const par=el('div','par');par.id='para-'+p.id;par.dataset.pid=p.id;
    par.setAttribute('role','group');
    const name=flows.get(p.id)?.point||sectionOf(p);
    par.setAttribute('aria-label','Paragraph '+byNumber(p.id));
    const no=btn(String(byNumber(p.id)),'margin',ev=>{
      ev.stopPropagation();openPara(p.id,null,'if-needed');
    },'Paragraph '+byNumber(p.id)+'. '+name);
    no.setAttribute('aria-pressed','false');no.title='Analyze paragraph '+byNumber(p.id);par.append(no);
    if(citationAlerts.some(x=>owner.get(x.at[0])===p)){
      no.classList.add('citation-flag');
      no.title='Citation needs review in paragraph '+byNumber(p.id);
      no.setAttribute('aria-description',no.title);
    }
    if(layout.before)par.append(layout.before,' ');
    p.sentences.forEach((s,i)=>{
      const t=el('span','s');t.dataset.sid=s.id;t.id='sentence-'+s.id;
      t.setAttribute('aria-description',passageRef(s.id,'full')+'  /  '+locate(s.id));
      const seq=el('span','ordinal',String(i+1));seq.setAttribute('aria-hidden','true');
      const text=i===0&&layout.prefix?s.text.slice(layout.prefix.length):s.text;
      t.append(seq);typeset(t,text||s.text);linkReferences(t);linkCitations(t,s);tagTarget(t,s.id);par.append(t,' ');sentEls.set(s.id,t);
      for(const eq of eqs.get(s.id)||[])if(!eq.inline)par.append(displayMath(formula(eq.tex,true),eq));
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
    const last=frag.lastElementChild;
    if(info)credits.append(par);
    else if(layout.join&&last?.matches('.par,.continued')){
      const group=last.matches('.continued')?last:el('div','continued');
      if(group!==last){frag.append(group);group.append(last)}
      group.append(par);
    }else frag.append(par);
    paraEls.set(p.id,par);insertFigures(frag,p.id);
  }
  paper.append(frag);updatePosition();
}
for(const event of ['pointerover','pointerout'])paper.addEventListener(event,e=>{
  if(e.pointerType==='touch'||state.view!=='paragraph')return;
  const sid=e.target.closest('.reading .s')?.dataset.sid;
  if(sid)analysis.querySelector('.track-point[data-sentence="'+sid+'"]')?.paperLogicCue?.(event==='pointerover');
});
$('paper-node').onclick=()=>{
  if(state.view==='precise'&&state.catalog!=='trace')return trace(state.id,state.sid);
  const graph=(state.view==='paragraph'?analysis:$('precise-map')).querySelector('.trace-root');
  if(!graph)return;
  const pane=graph.closest('.trace-pane,#analysis'),diagram=graph.parentElement;
  (diagram.offsetHeight<pane.clientHeight-50?diagram:graph).scrollIntoView({block:'center'});
};
function textPosition(readingId,display){
  if(page.clientWidth===readingWidth&&readingId){
    const s=(display||sentEls.get(readingId)).getBoundingClientRect(),frame=page.getBoundingClientRect();
    trackingSelection=s.bottom>frame.top&&s.top<frame.bottom;
  }else if(!readingId)trackingSelection=false;
  const frame=page.getBoundingClientRect(),cut=frame.top+Math.min(108,page.clientHeight*.28);
  let low=0,high=bodyRows.length;
  while(low+1<high){
    const m=(low+high)>>1;
    if(paraEls.get(bodyRows[m].id).getBoundingClientRect().top<cut)low=m;else high=m;
  }
  currentPara=bodyRows[low];
  // A section heading can fill the entire reading threshold on a short split.
  // Never aim Ask at a paragraph above the page when its successor is visible.
  const next=bodyRows[low+1];
  if(next&&paraEls.get(currentPara.id).getBoundingClientRect().bottom<=frame.top&&
      paraEls.get(next.id).getBoundingClientRect().top<frame.bottom)currentPara=next;
  // A saved scrollTop can be dozens of sentences away after the split moves.
  // Capture the visible passage before reflow, even when no claim is selected.
  if(readingWidth&&page.clientWidth===readingWidth&&!desk.classList.contains('dragging')){
    const node=display&&trackingSelection?display:sentEls.get(layoutAnchor());
    const box=node?.getBoundingClientRect();
    reflowPlace=page.scrollTop>0&&box?.height?{node,y:box.top-frame.top}:null;
  }
}
function layoutAnchor(){
  if(trackingSelection)return spot||depth&&spaceSelection?.sid||state.sid;
  if(page.scrollTop<40)return null;
  if(paper.original)return paper.original.at();
  const frame=page.getBoundingClientRect(),line=frame.top+Math.min(108,frame.height*.28);
  const rows=currentPara.sentences;
  return (rows.find(s=>sentEls.get(s.id).getBoundingClientRect().bottom>line)||rows.at(-1)).id;
}
function updatePosition(){
  scrollFrame=0;
  const readingId=spot||(depth&&spaceSelection?spaceSelection.sid:state.sid);
  const display=!spot&&eqElements.get(state.equation);
  const original=paper.original;
  if(original){
    reflowPlace=null;
    const sid=original.at();
    if(sid)currentPara=owner.get(sid);
    trackingSelection=!!readingId&&original.visible(readingId);
  }else textPosition(readingId,display);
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
  const selected=chosen===readingId&&trackingSelection;
  const location=selected&&display?display.title:locate(chosen).replace(/^pp?\. [\d–-]+\s+/,'');
  $('file').textContent=original?.first()&&!selected?'Select a sentence to see its role.':(selected?passageRef(chosen)+'   ':'')+location;
  $('file').title=selected?passageRef(chosen,'full')+'  /  '+tagOf(chosen)+'  /  '+location:location;
  const marker=$('paper-node');
  marker.hidden=!selected||!!panel||depth||!['paragraph','precise'].includes(state.view);
  if(!marker.hidden){
    const inline=state.view==='paragraph';
    const n=atlasMap.nodeAt(chosen,inline?state.node:state.id);
    const key=n?n.id+'/'+chosen:chosen;
    if(marker.dataset.node!==key){
      marker.dataset.node=key;
      const name=n?stripLabel(labelFor(n),nodeKind(n),chosen):'Sentence connections';
      marker.replaceChildren(el('span','',name),icon('path'));
      marker.title='Show connections for '+(n?name:chosen.toUpperCase());
    }
  }
  const f=flows.get(p.id);
  $('page-number').textContent=original?'p. '+(original.update().i+1):f?.page?(/[–-]/.test(f.page)?'pp. ':'p. ')+f.page:'Paragraph '+byNumber(p.id);
  $('progress').style.width=(100*page.scrollTop/Math.max(1,page.scrollHeight-page.clientHeight))+'%';
}
// Match the saved reading to deliberate manuscript scrolling. A camera
// jump, in-page link or resize must never select a new paragraph for the user.
const follow=$('follow');
let scrollingByHand=false,followTimer;
function syncPassage(){
  scrollingByHand=false;
  if(panel||dialog.open||state.view!=='paragraph'||follow.getAttribute('aria-pressed')!=='true')return;
  if(paper.original){
    const sid=paper.original.at(),p=owner.get(sid);
    if(p&&p.id!==state.id)navigate({view:'paragraph',id:p.id,point:null,sid},{push:false,scroll:false});
    return;
  }
  const pageRect=page.getBoundingClientRect(),focus=pageRect.top+pageRect.height*.33;
  let p=currentPara;
  for(let i=p.pos+1;i<doc.paragraphs.length;i++){
    const after=doc.paragraphs[i];
    if(readingLayout[after.id]?.credit)continue;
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
  if(paper.original)return paper.original.reveal(sid,ifNeeded);
  const details=sentEls.get(sid)?.closest('.paper-details');
  if(details)details.open=true;
  const s=sentEls.get(sid),pr=page.getBoundingClientRect(),p=paraEls.get(owner.get(sid).id).getBoundingClientRect();
  if(state.equation?.after===sid){
    const box=eqElements.get(state.equation).getBoundingClientRect();
    page.scrollTop+=box.top-pr.top-Math.max(8,(pr.height-box.height)/2);
    return;
  }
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
  globalThis.CSS?.highlights?.delete('found');
  paper.querySelector('.found-math')?.classList.remove('found-math');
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
  sourceTable(pick);
  eqElements.get(state.equation)?.classList.add('found-math');
  if(scroll&&pick)reveal(pick,scroll==='if-needed');
}
const stacked=()=>gutter.clientWidth>gutter.clientHeight;
function updateSeparator(){
  if(!gutter.clientWidth||!gutter.clientHeight)return;
  const m=stacked(),minimum=parseInt(getComputedStyle(desk).getPropertyValue('--column-min'))||0;
  const min=Math.max(35,Math.round(100*minimum/desk.clientWidth));
  gutter.setAttribute('aria-valuemin',String(min));
  gutter.setAttribute('aria-valuemax',String(100-min));
  gutter.setAttribute('aria-orientation',m?'horizontal':'vertical');
  gutter.setAttribute('aria-label',m?'Adjust manuscript height':'Adjust manuscript width');
  gutter.setAttribute('aria-valuenow',String(Math.round((m?$('reader').clientHeight/desk.clientHeight:$('reader').clientWidth/desk.clientWidth)*100)));
}
function resizeTo(n){
  n=Math.min(+gutter.getAttribute('aria-valuemax'),Math.max(+gutter.getAttribute('aria-valuemin'),n));const m=stacked();
  if(m)desk.style.setProperty('--height',n+'%');else desk.style.setProperty('--split',n+'%');
  updateSeparator();schedule();
}
gutter.onpointerdown=e=>{gutter.setPointerCapture(e.pointerId);desk.classList.add('dragging')};
gutter.onpointermove=e=>{
  if(!gutter.hasPointerCapture(e.pointerId))return;
  resizeTo(100*(stacked()?e.clientY/desk.clientHeight:e.clientX/desk.clientWidth));
};
gutter.onlostpointercapture=()=>desk.classList.remove('dragging');
gutter.onkeydown=e=>{
  const v=Number(gutter.getAttribute('aria-valuenow'));
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();resizeTo(v+(['ArrowLeft','ArrowUp'].includes(e.key)?-3:3))}
};
gutter.ondblclick=()=>{
  desk.style.removeProperty(stacked()?'--height':'--split');updateSeparator();schedule();
};
function wide(on){
  if(on)leaveChat(false);
  reflowPlace=null;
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
  else if(state.view==='precise')state.wide=on;
  if(depth){state.split3D=!on;autoSpace=false}
  wide(on);
  if(!on)reveal(depth?spaceSelection?.sid:state.sid,true);
};


// Rebuilding a trace replaces every link, so keep an address instead of
// a detached DOM node. Two different cards can cite the same sentence.
function trailFocus(){
  const active=document.activeElement,root=rightPage();
  if(paper.contains(active)&&active.matches(':focus-visible'))return {article:active};
  if(!root.contains(active)||!active.matches(':focus-visible')||active===root)return;
  const attr=['id','href','data-node','data-edge','data-sentence','data-step','data-discuss'].find(k=>active.hasAttribute(k));
  const selector=active.localName+(attr?'['+attr+'="'+CSS.escape(active.getAttribute(attr))+'"]':'');
  return {selector,index:[...root.querySelectorAll(selector)].indexOf(active)};
}
// The article stays mounted. A single location controls its highlights and the map.
function navigate(next,{push=true,scroll=true,spatial=false}={}){
  book.marks.cancel();
  const left=panel?panelScroll:page.scrollTop,detached=(panel||state.view==='paragraph')&&state.sid!==next.sid;
  if(panel)showPanel('',false);
  dropSpot();
  if(push&&(detached||state.equation!==next.equation||state.view!==next.view||state.id!==next.id||spatial!==depth||state.link!==next.link||state.catalog&&state.catalog!=='trace')){
    const source=depth&&spaceSelection;
    const saved={...state};
    if(state.motion)saved.example=stage?.snapshot();
    trail.push({state:saved,left,right:rightPage().scrollTop,depth,focus:trailFocus(),
      expanded:depth&&!autoSpace&&desk.classList.contains('wide'),
      skyNode:source?.node||source?.item?.id,skySid:source?.sid});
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
  const keyboard=document.activeElement?.matches(':focus-visible');
  navigate(old.state,{push:false,scroll:false,spatial:old.depth});
  if(old.expanded&&!desk.classList.contains('wide'))wide(true);
  page.scrollTop=old.left;rightPage().scrollTop=old.right;updatePosition();updateTrailLabel();
  if(keyboard){
    const pane=rightPage(),ref=old.focus;
    const control=ref&&(ref.article||pane.querySelectorAll(ref.selector)[ref.index]);
    if(control?.getClientRects().length)control.focus();
    else (pane.matches('[tabindex]')?pane:$('atlas')).focus({preventScroll:true});
  }
}
function openClaim(id,point=null,push=true,sid=null,cell){
  const n=nodes.get(point||id);
  navigate({view:'claim',id,point,sid:n.at.includes(sid)?sid:n.at[0],cell},{push});
  if(point)showInAnalysis($('evidence-'+point),170);
}
function followClaim(claim,ids,preferred=state.sid,cell){
  // Keep the evidence the reader started from if it belongs to this path.
  const candidates=[claim.id,...claim.links.map(([from])=>from)];
  for(const sid of [preferred,...ids]){
    if(claim.terms&&!nodes.get(claim.id).at.includes(sid)){
      for(const [term,t] of claim.terms.entries()){
        const step=t.steps.findIndex(s=>s.sid===sid);
        if(step<0)continue;
        navigate({view:'claim',id:claim.id,point:null,term,step,sid,cell});
        showInAnalysis(analysis.querySelector('.proof-step[aria-pressed=true]'),45);
        return;
      }
    }
    const node=candidates.find(n=>nodes.get(n).at.includes(sid));
    if(node){openClaim(claim.id,node===claim.id?null:node,true,sid,cell);return}
  }
  openClaim(claim.id);
}
function openPara(pid,sid=null,scroll=true,push=true,node='',equation){
  const p=paras.get(pid);
  if(!node&&state.view==='precise'&&nodes.get(state.id).at.includes(sid))node=state.id;
  if(!node&&depth&&spaceSelection?.sid===sid)node=spaceSelection.node||spaceSelection.item?.id||'';
  if(!node&&state.view==='claim'&&sid===state.sid)node=selectedStep()?.node||state.point||state.id;
  navigate({view:'paragraph',id:pid,node,point:null,equation,sid:sid||flows.get(pid)?.main?.[0]||p.sentences[0].id},{scroll,push});
  revealStep(true);
  if(live)ensureReading(pid);
}
function showInAnalysis(target,reserve=15){
  if(!target)return;
  // Keep the selected reasoning step and its source links together after a jump.
  if(target.matches('.proof-step'))target=target.parentElement;
  const a=analysis.getBoundingClientRect(),b=target.getBoundingClientRect();
  if(b.top<a.top||b.bottom>a.bottom-reserve)
    analysis.scrollTop+=b.top-a.top-Math.max(0,Math.min(a.height*.19,a.height-b.height-6));
}
function revealStep(preferMain=false){
  const b=analysis.querySelector('.track-point[aria-pressed=true]');
  if(!b)return;
  const rect=e=>e.getBoundingClientRect(),a=rect(analysis),box=rect(b);
  const root=rect(analysis.querySelector('.paragraph-hub')),detail=rect(analysis.querySelector('.reading-detail'));
  const top=Math.min(root.top,box.top),end=Math.max(root.bottom,box.bottom);
  const lead=analysis.querySelector('.paragraph-lead');
  if(preferMain&&lead&&root.bottom-rect(lead).top<a.height-18){analysis.scrollTop=0;return}
  if(top>=a.top&&end<=a.bottom&&(detail.bottom<=a.bottom||detail.bottom-top>a.height))return;
  let start=top;
  if(end-top+12>a.height){
    if(preferMain||detail.bottom<=root.bottom)start=root.top;
    else if(box.top>root.top)start=end-a.height+6;
  }
  analysis.scrollTop+=start-a.top-Math.max(5,Math.min(34,a.height-(Math.max(end,detail.bottom)-start)-8));
}
function pickSentence(sid,scroll=true){
  dropSpot();state.node='';delete state.equation;state.sid=sid;highlight(scroll);updatePosition();writeLocation();followFocus();
  analysis.querySelector('.paragraph-sheet')?.update();
  revealStep();
}
const lastSentence=new Map();
function shift(delta){
  if(state.view==='claim'){
    const i=claims.findIndex(c=>c.id===state.id);
    openClaim(claims[(i+delta+claims.length)%claims.length].id,null,false);
  }else if(state.view==='paragraph'){
    const j=byNumber(state.id)-1+delta;
    if(doc.paragraphs[j]){
      lastSentence.set(state.id,state.sid);
      const id=doc.paragraphs[j].id;
      openPara(id,lastSentence.get(id),true,false);
    }
  }
}
$('prev').onclick=()=>shift(-1);$('next').onclick=()=>shift(1);$('back').onclick=retreat;
$('skip-text').onclick=()=>{
  if(desk.classList.contains('wide'))wide(false);
  if(chatOpen&&(mobile()||page.clientHeight<78))leaveChat(false);
  if(mobile()&&panel)closePanel();
  page.focus();
};
$('skip-notes').onclick=()=>{if(mobile())leaveChat(false);$('atlas').focus()};
$('skip-ask').onclick=()=>chat.ask();
$('home').onclick=()=>{
  if(panel)closePanel();
  wide(false);page.scrollTop=0;trail=[];
  navigate({view:'overview',id:null,point:null,sid:null},{push:false,scroll:false,spatial:bundle.initialView==='galaxy'});
};
const desktop=live&&location.search==='?desktop=1',libraryView=desktop||live&&location.search==='?library=1';
function launchCommand(body){
  const command=live?.reopen??'python3 reader.py';
  if(!command){body.append(el('p','','Use the preview command and profile you started with.'));return}
  const row=el('div','launch-command');
  const copy=action('Copy command','copy',async()=>{
    if(await copyText(command))copy.lastChild.textContent='Copied';
  },'quiet-action');
  row.append(el('code','',command),copy);body.append(row);
}
const storage=$('storage'),inLibrary=live?.notebook&&(libraryView||live.inLibrary);
function browserPosition(){
  if(dialog.open&&dialog.exhibitPosition)return dialog.exhibitPosition();
  const mark=!panel&&book.marks.activeMark();
  if(mark)return 'paragraph/'+owner.get(mark.sid).id+'/'+mark.sid+'/note/'+mark.id;
  return readingPath();
}
function positionLabel(path){
  const [mode,,sid,kind,key]=path.split('/');
  if(mode==='paragraph'&&sentences.has(sid)){
    const item=kind==='exhibit'&&exhibitAt(key,sid);
    if(item)return item.hit?measuredCell(item).label:figTag(item.f);
    return kind==='note'?'Marked passage '+passageRef(sid,'compact'):passageRef(sid);
  }
  return ({notes:'Notes',conversations:'Conversation',motion:'Motion example',review:'Review',galaxy:'3D map'})[mode]||'Argument map';
}
function receivePosition(path){
  // The other reader can offer a place, never take over a tab or its draft.
  if(typeof path!=='string'||!/^(paragraph|map|claims?|precise|network|galaxy|motion|review|notes|conversations)(\/[a-zA-Z0-9_:-]+){0,6}$/.test(path))return;
  document.querySelector('.from-mac')?.remove();
  const bar=el('div','from-mac'),label=positionLabel(path);
  bar.setAttribute('role','region');bar.setAttribute('aria-label','Reading position from Mac');
  const hint=el('span');hint.setAttribute('role','status');
  const use=btn('Open here','text-button',async()=>{
    const warning=await window.readingWarning?.()||book.exitWarning()||chat.exitWarning();
    if(warning){announce(warning);return}
    if(!bar.isConnected||dialog.open)return;
    bar.remove();
    if(location.hash==='#'+path)sceneFromLink();else location.hash=path;
  });
  const close=btn('','icon',()=>bar.remove(),'Keep my place');close.append(icon('x'));close.title='Keep my place';
  bar.append(hint,use,close);desk.before(bar);
  hint.textContent='From Mac   /   '+label;
}
async function offerBrowser(body,path=readingPath(),sheet=dialog){
  const row=el('div','line-tools'),hint=el('p','fineprint','Checking for an open tab…');
  hint.setAttribute('role','status');body.append(row,hint);
  const result=await bridge.checkBrowser();
  if(!hint.isConnected)return;
  if(typeof result?.browserOpen!=='boolean'){
    hint.textContent='Could not reach the local reader. Reopen the paper to try again.';return;
  }
  const link=el('a','book-save',result.browserOpen?'Open another tab':'Open in browser');
  // Only an internal reading position crosses the Mac navigation bridge.
  link.href='paper-logic://browser/'+path;
  link.onclick=()=>setTimeout(()=>{if(link.isConnected&&sheet.open)sheet.close()},0);
  if(result.canSend){
    const send=btn('Send to open tab','book-save',async()=>{
      send.disabled=true;
      const reply=await bridge.checkBrowser(path);
      if(!hint.isConnected)return;
      send.disabled=false;
      hint.textContent=reply?.sent?'Switch back to the paper in your browser within two minutes and choose Open here.':
        'The tab is no longer available. Open another tab to continue.';
    });
    link.className='text-button';
    row.append(send);
  }
  row.append(link);
  hint.textContent=result.canSend?'In the other tab, choose Open here to move to this position.':
    result.browserOpen?'A browser tab was recently open for this paper. Switch to it to keep your place.':
    'Your default browser will open this reading. Saved highlights and notes stay in sync.';
}
// A separate sheet leaves the table, comparison and its scroll position intact.
if(desktop&&bridge.checkBrowser)window.browserOptions=()=>{
  if(document.querySelector('.browser-sheet[open]'))return;
  const path=browserPosition(),sheet=el('dialog','browser-sheet'),body=el('section');
  const head=el('div','dialog-head'),close=btn('','icon',()=>sheet.close(),'Close');
  close.append(icon('x'));head.append(el('h2','','Open in browser'),close);
  sheet.setAttribute('aria-label','Open in browser');
  const mark=path.includes('/note/')&&book.marks.activeMark();
  const match=mark&&book.marks.matchLabel(mark);
  body.append(el('strong','',positionLabel(path)+(match?' / '+match:'')),
    el('p','','Send this position to your browser on this Mac. Unsent drafts stay here.'));
  sheet.append(head,body);document.body.append(sheet);
  sheet.onkeydown=e=>e.stopPropagation();
  sheet.onclose=()=>{sheet.remove();if(!dialog.open&&!panel)stage?.pause(false)};
  stage?.pause(true);sheet.showModal();offerBrowser(body,path,sheet);
};
storage.textContent=storage.dataset.label=live?.preview?'Practice notes':inLibrary?'Library notes':live?.notebook?'Paper folder':'Browser copy';
storage.title='Where notes are saved and how to move them';
storage.onclick=()=>{
  const path=desktop&&browserPosition();
  const body=popup('Where your notes are saved','storage');
  body.append(el('p','',live?.preview?
    'This practice library is separate from your papers. Use the same preview profile in the browser and the Mac app to share notes.':
    inLibrary?'The browser library and Mac app use the same notes, highlights and saved conversations when you open this paper in the same library folder.':
    live?.notebook?'Notes, highlights and saved conversations stay in this paper’s folder. For a text copy, choose Markdown below.':
    'This browser keeps your highlights, notes and saved conversations here. They stay separate from your library. Clearing site data can erase them.'));
  if(desktop&&bridge.checkBrowser)offerBrowser(body,path);
  const controls=el('div','line-tools');
  if(storage.classList.contains('trouble')){
    body.append(el('p','','Check your local reader or browser storage. Keep this window open or save a backup before closing it.'));
    controls.append(btn('Retry','book-save',()=>{dialog.close();book.retry()}));
  }
  controls.append(action('Open notes','book',()=>{dialog.close();book.open()},'quiet-action'));
  body.append(controls);
  book.exportOptions(body);
  if(!libraryView){
    body.append(el('h3','','Open the browser library'),el('p','','From the Paper Logic starter folder, run this command and keep Terminal open.'));
    launchCommand(body);
  }
};
if(libraryView||inLibrary){
  // A pasted reader link has no known route back. Keep the library's private
  // address out of the paper and record only how this history entry opened.
  const prefix='#from-library/';
  if(!desktop&&location.hash.startsWith(prefix)){
    const tail=location.hash.slice(prefix.length),shelf=tail.startsWith('shelf/');
    const path=shelf?tail.slice('shelf/'.length):tail;
    history.replaceState({fromLibrary:true,shelf},'',location.pathname+location.search+(path?'#'+path:''));
  }
  if(live?.libraryTools&&location.hash.startsWith('#during-analysis/')){
    const part=location.hash.slice('#during-analysis/'.length);
    history.replaceState({...history.state,activity:true},'',location.pathname+location.search+(part?'#'+part:''));
  }
  if(live?.original&&/^#(pdf|logic)\//.test(location.hash)){
    const part=location.hash.slice(location.hash.indexOf('/')+1);
    book.keep('original',location.hash.startsWith('#pdf/'));
    history.replaceState(history.state,'',location.pathname+location.search+(part?'#'+part:''));
  }
  // Following a sentence fragment can add a same-document history entry
  // with empty state. Count only entries made after a known library visit.
  const {fromLibrary,shelf,activity}=history.state||{};
  let distance=history.state?.distance||1,lastLength=history.length;
  if(fromLibrary)addEventListener('hashchange',()=>{
    if(history.state?.fromLibrary)distance=history.state.distance||1;
    else{
      if(history.length>lastLength)distance++;
      try{history.replaceState({fromLibrary:true,shelf,activity,distance},'')}catch{} // WebKit history rate limit.
    }
    lastLength=history.length;
  });
  let leaving=false;
  addEventListener('pageshow',()=>{leaving=false});
  // The Mac shell also checks this before Open, Reopen, Close and Quit.
  window.readingWarning=async()=>{
    rememberPlace();
    // A disconnected reader can still be retrying a write. Offer a choice
    // without cancelling that write or trapping the user until it times out.
    let timer;
    try{await Promise.race([book.flush(),new Promise(done=>{timer=setTimeout(done,2000)})])}
    finally{clearTimeout(timer)}
    const notebook=book.exitWarning(),question=chat.exitWarning();
    return [notebook,question].filter(Boolean).join(' ');
  };
  window.prepareLibrary=async()=>{
    if(leaving)return false;
    leaving=true;
    const issue=await window.readingWarning();
    if(!issue)return true;
    const body=popup('Return to the library?'),row=el('div','line-tools');
    const stay=btn('Stay here','book-save',()=>dialog.close());
    let go=false;
    row.append(stay,btn('Leave anyway','text-button danger',()=>{go=true;dialog.close()}));
    body.append(el('p','',issue),row);stay.focus();
    return new Promise(resolve=>{
      const finish=()=>{
        if(dialog.open)return;
        dialog.removeEventListener('close',finish);
        leaving=go;resolve(go);
      };
      dialog.addEventListener('close',finish);
    });
  };
  function libraryButton(home=live?.libraryTools){
    const link=el(desktop?'a':'button','library-back');
    if(home){link.textContent='Paper Logic';link.classList.add('reader-brand')}
    else if(live?.libraryTools){link.append(icon('back'));link.classList.add('to-shelf')}
    else link.append(icon('back'),'Library');
    link.title=(home?'Paper Logic home':'Return to library')+(desktop&&!home?' (⌘L)':'');
    link.setAttribute('aria-label',home?'Paper Logic home':'Return to library');
    if(desktop)link.href=home?'paper-logic://home':'paper-logic://library';
    else link.onclick=async()=>{
      if(!history.state?.fromLibrary||history.length<2){
        const body=popup('Open your library','storage');
        body.append(el('p','','This paper opened from a direct link. Return to your library tab, or reopen the same library from the Paper Logic folder.'));
        launchCommand(body);
      }else if(await window.prepareLibrary())history.go(-Math.min(distance+(home&&shelf?1:0),history.length-1));
    };
    return link;
  }
  const home=libraryButton();home.id='home';
  $('home').replaceWith(home);
  const hasShelf=live?.libraryTools&&(desktop||shelf);
  if(hasShelf){
    const back=libraryButton(false);back.id='back-to-library';home.after(back);
  }
  if(live?.libraryTools&&history.state?.activity){
    const progress=btn('View progress','reader-progress',()=>home.click());
    progress.title='Return home to check analysis progress';
    home.after(progress);
  }
  const bar=el('nav','back-strip');bar.setAttribute('aria-label','Paper navigation');
  bar.append(libraryButton());
  if(hasShelf)bar.append(libraryButton(false));
  bar.append(el('span','',doc.title));
  $('atlas').prepend(bar);
}
$('read-current').onclick=()=>{
  const sid=spot||(depth&&spaceSelection?.sid)||state.sid;
  const row=sid&&(paper.original?.nodeFor(sid)||sentEls.get(sid))?.getBoundingClientRect(),viewport=page.getBoundingClientRect();
  const hidden=desk.classList.contains('wide');
  const here=hidden?!!sid:row&&row.bottom>viewport.top&&row.top<viewport.bottom&&row.width;
  if(!panel&&here&&state.view==='paragraph'){
    if(hidden){wide(false);reveal(sid,true)}else analysis.scrollTop=0;
    return;
  }
  openPara(here?owner.get(sid).id:currentPara.id,here?sid:null,'if-needed');
};
$('overview').onclick=()=>{
  if(panel){closePanel();if(state.view!=='paragraph')return}
  if(state.view==='paragraph'){
    const last=trail.findLastIndex(o=>o.state.view!=='paragraph');
    if(last>=0){trail.length=last+1;retreat();return}
  }
  if(!mapDepth){root(true);return}
  trail=[];navigate({view:'overview',id:null,point:null,sid:null,split3D:state.split3D},{push:false,scroll:false,spatial:true});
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
function networkScreen(camera,trace=false){
  const compact=matchMedia('(max-width:760px)'+(trace?' and (max-height:680px)':''));
  let automatic=false;
  function restore(){
    if(automatic&&desk.classList.contains('wide'))wide(false);
    automatic=false;
  }
  function fit(){
    if(!(camera.wide??(compact.matches&&!(trace&&desk.style.getPropertyValue('--height'))))){restore();return}
    if(!panel&&!chatOpen&&!desk.classList.contains('wide')){
      automatic=true;wide(true);
    }
  }
  compact.addEventListener('change',fit);fit();
  return ()=>{compact.removeEventListener('change',fit);restore()};
}
function trace(id,sid=null,link=null,push=true,catalog='trace',camera){
  const node=nodes.get(id)||nodes.get(research?.id)||r.nodes[0];
  const e=Number.isInteger(link)?r.edges[link]:null;
  if(e&&!sid)sid=node.id===e.from?e.fromSid:e.toSid;
  navigate({view:'precise',catalog,camera,id:node.id,wide:state.view==='precise'?state.wide:undefined,sid:node.at.includes(sid)?sid:node.at[0],
    link:e&&[e.from,e.to].includes(node.id)?link:null},{push,scroll:'if-needed'});
}
$('flat').onclick=()=>root(true);
$('outline').onclick=showOutline;
$('precise').onclick=()=>{
  const target=(depth?spaceSelection?.node||spaceSelection?.item?.id||state.orbit:null)||
    (state.view==='overview'&&state.step!=null?guide?.path?.[state.step]?.node:null)||
    (state.view==='paragraph'?atlasMap.nodeAt(state.sid,state.node)?.id:null)||selectedStep()?.node||state.point||state.id||research?.id;
  trace(target,spaceSelection?.sid||state.sid,spaceSelection?.link);
};
function spatialView(){
  if(state.view==='claim'&&!state.point)return {...state};
  const id=state.view==='overview'?guide?.path?.[state.step]?.node:state.point||state.id,sid=state.sid;
  if(id&&sid){
    // Keep the exact question, including two steps that cite the same sentence.
    const prior=trail.findLast(o=>o.skyNode===id&&o.skySid===sid);
    if(prior)return {...prior.state};
    const paths=[];
    for(const c of claims)for(const [term,t] of (c.terms||[]).entries()){
      t.steps.forEach((s,step)=>{
        if(s.node===id&&s.sid===sid)paths.push({view:'claim',id:c.id,term,step,sid});
      });
    }
    if(paths.length===1)return paths[0];
    // Unmapped and shared evidence has no unique question. Show its direct links.
    if(nodes.get(id)?.at.includes(sid)&&(!claimIndex.has(id)||nodes.get(id).at[0]!==sid))
      return {view:'overview',orbit:id,sid};
  }
  return claimIndex.has(id)?{view:'claim',id,sid:nodes.get(id).at[0]}:{view:'overview',id:null,sid:null};
}
$('spatial').onclick=()=>{if(!depth)navigate(spatialView(),{scroll:false,spatial:true})};
function rightPage(){
  if(depth)return $('space-view');
  if(state.view==='overview')return $('map-guide');
  if(state.view==='precise')return $('precise-map').querySelector('.trace-pane:has(.trace-root)')||$('precise-map');
  if(state.view==='outline')return $('plot');
  return analysis;
}
function slug(s){return s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
function termName(item,i){
  const name=slug(item.terms[i].phrase);
  return name&&item.terms.findIndex(t=>slug(t.phrase)===name)===i?name:'_q'+(i+1);
}
let readingFragment=false,locationRetry=0;
function manuscriptView(){
  const scene=depth&&(state.motion?'motion':'galaxy');
  let path;
  if(state.view==='paragraph')path='paragraph/'+state.id+'/'+state.sid+
    (state.equation?'/equation/'+(eqs.get(state.sid).indexOf(state.equation)+1):
      state.node&&state.node!==atlasMap.nodeAt(state.sid)?.id?'/'+state.node:'');
  else if(state.view==='precise'){
    const graph=state.catalog==='graph',mode=graph&&state.camera?.mode;
    path=(graph?'network/':'precise/')+state.id+'/'+state.sid+
      (mode===true?'/all':mode?'/branch/'+mode:state.link!=null?'/'+state.link:'');
  }
  else if(state.view==='outline')path='claims';
  else if(state.view==='claim'){
    const item=claimIndex.get(state.id),t=item?.terms?.[state.term];
    path=(scene||'claim')+'/'+state.id+(t?'/'+termName(item,state.term)+(state.step!=null?'/'+state.sid:''):'');
    if(!scene&&!t&&(state.point||state.sid&&state.sid!==nodes.get(state.id).at[0]))
      path+='/_source/'+state.sid+(state.point?'/'+state.point:'');
    // Two reasoning steps can cite the same sentence. Keep existing links
    // valid and distinguish later uses by their one-based step number.
    if(t&&state.step>0&&t.steps.some((s,i)=>i<state.step&&s.sid===state.sid))path+='/'+(state.step+1);
    if(!scene&&state.cell&&state.cell.sid===state.sid)
      path+='/_value-'+exhibitKey(state.cell.f,true,state.cell.hit,state.cell.pair);
    if(scene&&t&&!state.sid)path+='/_clear';
  }else if(scene&&state.orbit)path='galaxy/_node/'+state.orbit+'/'+state.sid+
    (state.star?.startsWith('link')?'/'+state.star.slice(4):'');
  else if(scene)path=state.star?scene+'/'+state.star+'/_star':scene;
  else path=state.step!=null?'map/'+(state.step+1):'map';
  if(scene==='motion'){
    const frame=stage?.snapshot()||state.example;
    if(frame){
      const {camera,car,time}=frame,percent=Math.round(time*100);
      const moving=camera?(car?'both':'camera'):(car?'car':'neither');
      if(moving!=='both'||percent!==100||state.motionAnchor)
        path+='/_frame-'+moving+'-'+percent+(state.motionAnchor?'-'+state.motionAnchor:'');
    }
  }
  return path;
}
const readingPath=()=>panel?(panel==='author'?reviewPath():book.fragment()):manuscriptView();
function writeLocation(attempt=0){
  if(readingFragment||locationRetry)return;
  const path=readingPath();
  if(location.hash==='#'+path)return;
  try{history.replaceState(history.state,'','#'+path)}
  catch(error){
    // WebKit can temporarily throttle fragment changes. Publish only the
    // latest reading position when the limit clears, never a queued detour.
    if(error.name==='SecurityError'&&attempt<12)locationRetry=setTimeout(()=>{
      locationRetry=0;writeLocation(attempt+1);
    },1000);
  }
}
// Cache a position, never manuscript text or the private loopback address.
// The paragraph anchor survives reflow when the reader returns in another window size.
function rememberPlace(){
  const top=panel?panelScroll:detour?.top??page.scrollTop;
  const p=paper.original?currentPara:doc.paragraphs.findLast(p=>paraEls.get(p.id).offsetTop<=top+40)||doc.paragraphs[0];
  const hash=location.hash.slice(1),target=readingPath();
  const delayed=locationRetry&&target!==hash&&/^[a-zA-Z0-9_/-]{0,280}$/.test(hash)?{hash,target}:null;
  book.keep('place',{path:manuscriptView(),delayed,top,width:page.clientWidth,pid:p.id,original:paper.original?.location(),
    offset:top-paraEls.get(p.id).offsetTop,scroll:rightPage().scrollTop});
}
function resumePlace(place){
  if(!place||typeof place.path!=='string'||!/^(?:map|claim|claims|galaxy|motion|paragraph|precise|network)(?:\/[a-zA-Z0-9_-]*){0,5}$/.test(place.path)
      ||!paras.has(place.pid)||![place.top,place.offset,place.width,place.scroll].every(Number.isFinite))return false;
  const reload=performance.getEntriesByType('navigation')[0]?.type==='reload';
  const current=location.hash.slice(1),target=place.delayed?.target;
  const hash=reload&&current===place.delayed?.hash&&typeof target==='string'&&/^[a-zA-Z0-9_/-]{1,280}$/.test(target)?target:current;
  const overlay=/^(notes|conversations|review)(\/|$)/.test(hash);
  if(hash&&!overlay&&(!reload||hash!==place.path))return false;
  if(!hash&&!live?.notebook&&!reload)return false;
  readingFragment=true;
  try{if(!resolveScene(place.path))return false}
  finally{readingFragment=false}
  if(overlay){
    const [name,id,turn]=hash.split('/');
    if(name==='review')openAuthor(id,turn);
    else book.open(name==='notes'?'notes':'threads',id,turn);
  }
  writeLocation();
  return true;
}
addEventListener('pagehide',rememberPlace);
function updateTrailLabel(){
  const title=$('path-name');
  title.hidden=analysis.hidden||depth||analysis.scrollTop<85;
  if(!title.hidden)title.textContent=state.view==='claim'?stripLabel(labelFor(nodes.get(state.id)),'Claim',state.sid):
    stripLabel(flows.get(state.id)?.point||'','Paragraph',state.sid);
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
  book.marks.resize();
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
  fitSpace();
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
function citationKeys(s,marker){
  if(!s?.cites?.length||!/^\[[^\[\]\n]{1,400}\]$/.test(marker))return [];
  const known=new Map(s.cites.map(k=>[r.labels?.[k]||k,k]));
  const keys=marker.slice(1,-1).split(',').flatMap(value=>{
    const label=value.trim(),key=known.get(label);
    if(key)return [key];
    const span=label.match(/^([1-9]\d{0,4})\s*[-–—]\s*([1-9]\d{0,4})$/);
    const length=span&&Number(span[2])-Number(span[1])+1;
    if(!span||length<2||length>50)return [null];
    return Array.from({length},(_,i)=>known.get(String(Number(span[1])+i)));
  });
  return keys.every(Boolean)?[...new Set(keys)]:[];
}
function selectedWorks(sid,marker){
  const keys=citationKeys(sentences.get(sid),marker);
  if(keys.length)return {count:keys.length,entries:keys.slice(0,8).map(k=>{
    const ref=doc.references?.[k];
    return {label:paperPrefix(r.labels?.[k]||k,80),entry:paperPrefix(ref?.title||ref?.raw||'',360)};
  })};
}
function linkCitations(t,s){
  if(!s.cites?.length)return;
  for(const node of Array.from(t.childNodes)){
    if(node.nodeType!==Node.TEXT_NODE)continue;
    const str=node.textContent,out=document.createDocumentFragment();let pos=0;
    for(const m of str.matchAll(/\[([^\[\]\n]{1,400})\]/g)){
      const keys=citationKeys(s,m[0]);
      if(!keys.length)continue;
      const b=btn(m[0],'bibliography-link',ev=>{ev.stopPropagation();showWorks(keys,s.id,null,m[0])},'Cited work '+m[0]);
      b.title=paperPrefix(keys.map(k=>doc.references?.[k]?.title||doc.references?.[k]?.raw||k).join('\n'),520);
      b.dataset.cites=keys.join(' ');out.append(str.slice(pos,m.index));pos=m.index+m[0].length;
      // Keep a short reference and its punctuation on the same line. Preserve
      // the manuscript's text and range offsets for selection and annotation.
      if(m[0].length<=16&&/[.,:;!?]/.test(str[pos]||'')){
        const group=el('span','ref-group');group.append(b,str[pos++]);out.append(group);
      }else out.append(b);
    }
    if(pos){out.append(str.slice(pos));node.replaceWith(out)}
  }
}
function showWorks(keys,origin=null,n=null,marker=''){
  const body=popup(keys.length>1?'Cited works':'Cited work','works');
  let copied,reset;
  const ask=(label,quote)=>action(label,'chat',()=>{dialog.close();chat.askPassage(origin,quote)},'quiet-action');
  if(marker)body.append(ask(keys.length===1?'Ask about this citation':'Ask about these citations',marker));
  for(const key of keys){
    const record=doc.references?.[key],number=r.labels?.[key]||(/^\d+$/.test(key)?key:''),data=meta?.records?.[key];
    const named=record?.title||data?.title,printed=typeof record?.raw==='string'?record.raw.trim():'';
    const heading=(number?'['+number+']  ':'')+(named||(printed?'Printed reference':number?'Reference':key));
    if(keys.length>3){
      const label=!named&&printed?paperPrefix(printed,110)+(printed.length>110?'…':''):normalized(heading);
      const item=fold(label,d=>d.append(entry()));
      item.ontoggle=()=>{
        if(item.open&&item.getBoundingClientRect().bottom>body.getBoundingClientRect().bottom)
          item.scrollIntoView({block:'start'});
      };
      body.append(item);
    }else body.append(entry());
    function entry(){
      const work=el('section','work-entry');
      if(keys.length<=3)work.append(typeset(el('h3'),heading));
      const source=el('div','work-meta');
      const text=printed?printed.replace(/^\[\d+\]\s*/,''):named&&normalized(named);
      if(printed){
        if(named||keys.length<=3||printed.length>110)work.append(el('p','printed-reference',text));
        if(record.page)source.append(el('span','attribution',record.end?'PDF pp. '+record.page+'–'+record.end:'PDF p. '+record.page));
      }
      if(record?.year||data?.year)source.append(el('span','attribution',record?.year||data.year));
      if(marker&&keys.length>1&&number)source.append(ask('Ask about ['+number+']','['+number+']'));
      if(text){
        const label=printed?'Copy reference':'Copy title';
        const copy=action(label,'copy',async()=>{
          if(!await copyText(text))return;
          clearTimeout(reset);
          copied?.();
          copy.lastElementChild.textContent='Copied';
          copied=()=>{copy.lastElementChild.textContent=label};
          reset=setTimeout(copied,1800);
        },'quiet-action');
        source.append(copy);
      }
      const doi=record?.doi||data?.doi;
      if(doi)source.append(external('DOI record','https://doi.org/'+doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'')));
      if(source.childElementCount)work.append(source);
      if(n)work.append(el('p','',n.note));
      const checks=r.checks.filter(c=>c.cites?.includes(key));
      for(const c of checks){
        const note=el('section','citation-check'),heading=el('h4','',status[c.status]+'  /  '+c.claim);
        note.append(heading,el('p','',c.why),external(c.source,c.url));
        note.append(action('Discuss this check','chat',()=>{dialog.close();chat.askPassage('check:'+r.checks.indexOf(c))},'quiet-action'));
        work.append(note);
      }
      if(!checks.length)work.append(el('p','attribution',record||data?'The bibliography identifies this work. Its findings have not been independently checked here.':'No matching bibliography record was available.'));
      const used=[...sentences.values()].filter(s=>s.cites?.includes(key));
      used.sort((a,b)=>Number(b.id===origin)-Number(a.id===origin));
      if(used.length)work.append(el('h4','',used.length>1?'Where this paper cites it':'Citation in context'));
      for(const s of used){
        const line=btn('','choice',()=>{dialog.close();readSentence(s.id)});
        line.append(el('small','',tagOf(s.id)+'  /  '+passageRef(s.id)),el('span',''));
        typeset(line.lastElementChild,s.text);work.append(line);
      }
      return work;
    }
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
  if(edgeMarks[claim.verdict])label.append(el('small','',marks[claim.verdict]));
  b.append(mark(claim.verdict),label,icon('jump'));
  previewLink(b,nodes.get(claim.id).at[0]);
  return b;
}
function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw()})}
function draw(){
  if($('plot').hidden)return;
  const W=field.clientWidth;
  if(!W)return;
  const wires=$('wires'),verts=$('vertices');
  const focused=verts.contains(document.activeElement)?document.activeElement.dataset.node:null;
  wires.replaceChildren();verts.replaceChildren();
  if(guided)drawOutline(wires,verts);else drawClaims(W,wires,verts);
  if(focused)Array.from(verts.querySelectorAll('button[data-node]')).find(b=>b.dataset.node===focused)?.focus({preventScroll:true});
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
    if(edgeMarks[c.verdict]||cls==='headline'&&c.verdict==='supported'){
      const rating=el('small','outline-rating');
      rating.append(el('strong',edgeMarks[c.verdict]?'warning':'',marks[c.verdict]));
      if(cls==='headline'&&edgeMarks[c.verdict]&&c.why.length<=220)rating.append(' ',typeset(el('span'),c.why,true));
      title.append(rating);
    }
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
    const groups={'Experimental claims':[],Derivations:[],Claims:[]};
    for(const c of findings){
      const grounds=c.links.filter(([a,b])=>b===c.id&&['supports','implies'].includes(edge(a,b)?.kind))
        .map(([a])=>nodes.get(a).basis);
      const group=grounds.includes('experiment')?'Experimental claims':
        grounds.length&&grounds.every(k=>k==='derived')?'Derivations':'Claims';
      groups[group].push(c);
    }
    for(const [title,list] of Object.entries(groups))if(list.length){
      sheet.append(el('h3','',title));
      list.forEach(c=>entry(c,'result'));
    }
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
    more.append(icon('down'),el('span','',showAll?'Fewer claims':'More claims'));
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
// Give the star map room on short phones. Preserve a chosen split and
// restore the manuscript on exit or when the window has room for both.
const smallSpace=matchMedia('(max-width:760px) and (max-height:824px), (max-width:1100px) and (max-height:425px)');
let autoSpace=false;
function fitSpace(){
  if(depth&&(panel||chatOpen))return;
  const fit=depth&&smallSpace.matches&&!state.split3D&&!desk.style.getPropertyValue(stacked()?'--height':'--split');
  if(fit&&!desk.classList.contains('wide')){autoSpace=true;wide(true)}
  if(!fit&&autoSpace){
    autoSpace=false;
    if(desk.classList.contains('wide'))wide(false);
    if(depth)reveal(spaceSelection?.sid,true);
  }
}
smallSpace.addEventListener('change',fitSpace);
function openSpaceExample(){
  askForExample=true;depth=true;paint(false);
}
// Keep all paper-specific navigation in the reader. The renderer works with
// short labels, world-space coordinates, and a callback for each selection.
function mountSpace(){
  const area=$('space-view');
  area.replaceChildren();
  const current=state.view==='claim'?claimIndex.get(state.id):null;
  const center=nodes.get(state.orbit);
  const links=center?atlasMap.neighbors(center,state.sid).filter(v=>v.idx!=null):[];
  const available=!center&&guide?.illustration;
  let illustrating=Boolean(available&&(askForExample||state.motion)),termIndex=state.term??null;
  askForExample=false;
  const toolbar=el('div','orbit-bar'),modes=el('div','orbit-tabs'),tools=el('div','orbit-tools');
  const surface=el('div','world'),summary=el('div','world-summary');
  surface.tabIndex=0;surface.setAttribute('role','group');
  surface.setAttribute('aria-label','Select a star to find its passage. Drag or use the arrow keys to rotate. Use plus or minus to zoom.');
  const note=el('div','world-readout');
  const hint=el('div','world-foot');
  // In a shallow pane the explanation can scroll independently of the map.
  let paginate=null;
  const details=new ResizeObserver(()=>{
    if(note.scrollHeight>note.clientHeight+1)note.tabIndex=0;
    else note.removeAttribute('tabindex');
    paginate?.();
  });
  note.setAttribute('role','group');note.setAttribute('aria-label','Selection details');
  details.observe(note);
  summary.append(note,hint);
  const intro=el('div','sky-intro');
  area.append(toolbar,intro,surface,summary);
  const space=paperSpace(surface,choose);
  function keyControl(){
    const b=document.activeElement;
    return area.contains(b)&&b.matches(':focus-visible')?b:null;
  }
  // A source link or explanation replaces the map on keyboard activation.
  summary.addEventListener('click',e=>{
    if(e.detail||depth||document.activeElement!==document.body)return;
    const next=state.view==='paragraph'?page:state.point?$('evidence-'+state.point):
      analysis.querySelector('.proof-step[aria-pressed=true]')||analysis.querySelector('.ask');
    next?.focus();
  });

  function tool(name,text,go){
    const button=btn('','icon',go,text);button.title=text;
    button.append(icon(name));return button;
  }
  function clearPoint(){
    const key=keyControl();
    space.clear();surface.focus({preventScroll:!key});
  }
  const dismiss=tool('x','Clear selection',clearPoint);
  dismiss.classList.add('clear-star');dismiss.hidden=true;
  summary.append(dismiss);
  const mapTab=action('Star map','back',()=>switchMode(false),'sky-tab');
  const demoTab=action('Motion','example',()=>switchMode(true),'sky-tab');
  demoTab.querySelector('span').append(el('span','motion-detail',' example'));
  demoTab.setAttribute('aria-label','Motion example');
  const toOverview=action('Full map','back',()=>{
    const key=keyControl();
    $('overview').click();
    if(key)area.querySelector('.world')?.focus();
  },'sky-tab');
  const up=action('All questions','back',()=>{
    const key=keyControl();
    termIndex=null;state.term=state.step=state.point=null;
    state.sid=nodes.get(current.id).at[0];spaceSelection=null;
    drawMap();visualGuide();space.reset(false,true);highlight(true);updatePosition();writeLocation();followFocus();
    if(key)intro.querySelector('.begin-path')?.focus();
  },'sky-tab');
  modes.append(up,toOverview);
  if(available)modes.append(mapTab,demoTab);
  const capacity=()=>area.clientHeight<290?1:area.clientHeight<410||
    area.clientWidth<370&&area.clientHeight<555?2:area.clientWidth<555?3:4;
  const pageOf=(index,n)=>Math.floor(Math.max(0,index)/n)*n;
  const selectedLink=()=>links.findIndex(v=>'link'+v.idx===state.star);
  let size=capacity(),start=pageOf(selectedLink(),size);
  if(links.length>1){
    const step=direction=>{
      start+=direction*size;
      const target=drawMap('link'+links[start].idx);
      choose(target);space.reset();update();
      (direction<0&&!prev.disabled||next.disabled?prev:next).focus({preventScroll:true});
    };
    const prev=tool('prev','Previous connections',()=>step(-1));
    const next=tool('next','Next connections',()=>step(1)),where=el('span');
    const update=()=>{
      nav.hidden=links.length<=size;
      prev.disabled=!start;next.disabled=start+size>=links.length;
      const end=Math.min(start+size,links.length);
      where.textContent=(start+1)+(end>start+1?'–'+end:'')+' / '+links.length;
    };
    const nav=el('div','orbit-page');nav.append(prev,where,next);modes.append(nav);update();
    // Keep the same evidence and page when the split or orientation changes.
    paginate=()=>{
      const n=capacity();
      if(n===size||!area.clientHeight)return;
      const key=keyControl(),selected=selectedLink();
      size=n;start=pageOf(selected<0?start:selected,n);
      update();drawMap();space.reset(false);
      if(key&&(!key.isConnected||key.disabled||nav.hidden&&nav.contains(key)))surface.focus({preventScroll:true});
    };
    details.observe(area);
  }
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
  let expanded=remaining.some(c=>c.id===state.star),expandForFit=false;
  function makePoint(c,level,parent){
    const n=nodes.get(c.id);
    return {id:c.id,label:labelFor(n),title:c.statement,level,parent,
      kind:isContribution(c)?'work':'claim',warn:edgeMarks[c.verdict],sid:n.at[0],item:c,why:c.meaning||c.why};
  }
  function overviewPoints(){
    if(center){
      const root={id:'here',node:center.id,sid:state.sid,level:0,label:labelFor(center),
        title:center.label,why:center.note};
      return [root,...links.slice(start,start+size).map(v=>({
        id:'link'+v.idx,node:v.n.id,link:v.idx,sid:v.sid,level:1,parent:root.id,kind:'source',
        title:v.n.label,label:labelFor(v.n),why:v.why,relation:atlasMap.relation(v),warn:v.warning
      }))];
    }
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
    if(!current.terms?.length){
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
    const group=[topic],term=current.terms[termIndex];
    term.steps.forEach((s,j)=>{
      const pair=current.links.find(([a])=>a===s.node),label=stepLabel(term,s);
      const link=pair&&edge(...pair),limit=link?.kind==='limits';
      group.push({id:'@step'+j,level:1,kind:'source',node:s.node,parent:topic.id,
        term:termIndex,step:j,why:s.why,title:label,sid:s.sid,limit,warn:edgeMarks[link?.status],label});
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
    if(center)add('leaf','Direct connections');
    else if(current){
      if(current.terms?.length&&termIndex==null)add('piece','Questions');
      else add('leaf','Sources');
    }else{
      if(research)add('core','Main claim');
      if(contributions.length)add('piece','Contributions');
      if(rows.some(v=>v.level&&v.kind==='claim'))add('leaf','Claims');
    }
    if(rows.some(v=>v.level&&v.warn))add('limited','Limited support');
    hint.append(el('div','space'));
    if(!current&&!center&&remaining.length){
      const b=btn(expanded?'Show less':'Show all','link show-all',()=>{
        const key=keyControl();
        expanded=!expanded;
        // On a small split screen, showing every finding needs the full map.
        // Restore the reader when returning to the main findings.
        if(expanded&&!state.split3D&&!desk.classList.contains('wide')&&
           (surface.clientHeight<420||surface.clientWidth<450&&surface.clientHeight<540)){
          expandForFit=true;wide(true);
        }else if(!expanded&&expandForFit){
          expandForFit=false;wide(false);
        }
        drawMap();visualGuide();space.reset();
        if(key)hint.querySelector('.show-all')?.focus();
      });
      b.setAttribute('aria-expanded',String(expanded));
      if(!expanded)b.append(el('span','show-more-detail',' findings'));
      b.title=expanded?'Return to the main findings':'Include '+remaining.length+' more finding'+(remaining.length===1?'':'s');
      hint.append(b);
    }
  }
  function explore(item,point){
    const key=keyControl();
    arrivalView=space.depart(point.id);
    if(expandForFit)wide(false);
    navigate({view:'claim',id:item.id,point:null,sid:point.sid,split3D:state.split3D},{spatial:true});
    if(key)area.querySelector('.begin-path')?.focus();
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
    if(point.limit)role.append(el('span','kind-detail','Limits the claim'));
    if(point.relation)role.prepend(el('span','link-role',point.relation));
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
      const label=evidenceRef(point.node,point.sid),src=sourceButton(point.sid,label);
      src.firstChild.replaceWith(el('span','full-reference',label),
        el('span','short-reference',label.replace(passageRef(point.sid),passageRef(point.sid,'compact'))));
      src.setAttribute('aria-label',label);
      src.title=passageRef(point.sid,'full')+'  /  '+tagOf(point.sid);hint.append(src);
    }
    if(point.node&&point.sid){
      const n=nodes.get(point.node),figs=figures.filter(f=>f.at.includes(point.sid));
      const direct=figs.filter(f=>isDirectFigure(n.locator,f));
      for(const f of (direct.length?direct:figs.slice(0,1)).slice(0,2)){
        hint.append(exhibitButton(f,point.node,point.sid,'link exhibit-link'));
      }
      const prior=citeSource(n,'link exhibit-link');if(prior)hint.append(prior);
    }
    hint.append(el('div','space'));
    if(center){
      hint.append(btn(point.link==null?'Trace this node':'Inspect connection','link',
        ()=>trace(point.node,point.sid,point.link)));
    }else if(point.item){
      hint.append(btn('Read explanation','link',()=>openClaim(point.item.id)));
      if(point.item.terms?.length&&current!==point.item){
        const b=btn('Explore','link explore',()=>explore(point.item,point));
        b.title='Trace in 3D';b.append(icon('arrow'));hint.append(b);
      }
    }else if(current&&point.node&&!current.terms?.length){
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
  // A topic previews its first source. Preserve the exact node even when
  // a claim, method and experiment all cite the same sentence.
  function sourceOf(point){
    if(!point?.sid)return null;
    return point.kind==='term'?{...point,node:current.terms[point.term].steps[0].node}:point;
  }
  function choose(point,repeat){
    if(repeat&&point?.item?.terms?.length&&current!==point.item){explore(point.item,point);return}
    const key=keyControl();
    spaceSelection=sourceOf(point);
    if(!current?.terms?.length)state.star=spaceSelection?.id;
    if(!point&&termIndex!=null)state.step=state.sid=null;
    if(current&&point?.term!=null){
      state.term=point.term;state.step=point.step??null;state.point=null;state.extra=false;
      state.sid=point.sid;
    }
    if(point?.kind==='term'&&point.term!==termIndex){
      const departure=space.depart(point.id);
      termIndex=point.term;drawMap(point.id);space.reset(false,true,departure);
    }
    dropSpot();inspect(point);highlight(Boolean(point?.sid));updatePosition();writeLocation();followFocus();
    if(key&&!key.isConnected){
      const prev=key.matches('.sky-count button:first-child');
      const next=intro.querySelector(prev?'button:first-child:enabled':'button:last-child:enabled');
      (next||intro.querySelector('button:enabled')||surface).focus();
    }
  }
  function readout(point){
    intro.replaceChildren();
    intro.hidden=illustrating||!current?.terms?.length;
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
    toOverview.hidden=termIndex!=null||!current&&!center;
    if(available)mapTab.hidden=true;
    const rows=current?branchPoints():overviewPoints();
    for(const p of rows){
      const n=nodes.get(p.node||p.id);
      const type=p.kind==='term'?'term':n?.basis;
      const role=type==='term'?(p.level===0?'Topic':'Question '+(p.term+1)):!n?'Paper':p.item===research?'Main claim':nodeKind(n);
      p.role=p.step!=null?(p.step+1)+'. '+(p.limit?'Limit':role):p.relation||role;
      p.target=p.link!=null?'edge:'+p.link:p.kind==='term'?'term:'+current.id+':'+p.term:
        p.step!=null?'step:'+current.id+':'+p.term+':'+p.step:p.node?'node:'+p.node:'claim:'+p.id;
    }
    const selected=initial||(center?state.star||'here':current?.terms?.length&&termIndex!=null?state.sid&&(state.step!=null?'@step'+state.step:'@part'+termIndex):state.star);
    readout();space.graph(rows,selected);
    return rows.find(o=>o.id===selected);
  }
  function switchMode(enabled){
    const key=keyControl();
    state.motion=illustrating=enabled;dismiss.hidden=true;auto.hidden=enabled;up.hidden=true;mapTab.hidden=!enabled;
    toOverview.hidden=enabled;demoTab.hidden=enabled;
    summary.classList.remove('idle');
    mapTab.setAttribute('aria-pressed',String(!enabled));
    demoTab.setAttribute('aria-pressed',String(enabled));
    area.classList.toggle('example-mode',enabled);intro.hidden=enabled;
    spaceSelection=null;
    note.replaceChildren();hint.replaceChildren();
    if(illustrating){
      spaceSelection={sid:available.at};
      const labels=Object.fromEntries(['camera','object','result'].map(k=>[k,{node:available[k],sid:nodes.get(available[k]).at[0]}]));
      const read=btn('','link example-source',()=>openPara(owner.get(spaceSelection.sid).id,spaceSelection.sid));
      read.hidden=true;
      space.example(note,hint,(k)=>{
        state.motionAnchor=k;spaceSelection=labels[k]||{sid:available.at};
        read.hidden=!labels[k];
        read.textContent='Read '+passageRef(spaceSelection.sid,'compact');
        read.title='Read '+passageRef(spaceSelection.sid,'full');
        read.setAttribute('aria-label',read.title);
        highlight(true);updatePosition();writeLocation();
      },state.example,writeLocation);
      if(state.motionAnchor)space.select(state.motionAnchor);
      const figure=figures.find(f=>f.at.includes(available.at));
      if(figure)hint.append(btn(figTag(figure),'link',()=>displayFigure(figure,available.at)));
      hint.append(read);
    }else{
      state.motionAnchor=null;state.example=undefined;
      const selected=drawMap();
      if(selected){
        spaceSelection=sourceOf(selected);inspect(selected);
      }else visualGuide();
    }
    space.reset(false,!enabled,arrivalView);arrivalView=null;
    highlight(enabled||Boolean(spaceSelection));updatePosition();writeLocation();
    if(key)(enabled?mapTab:demoTab).focus();
  }
  switchMode(illustrating);
  return {
    pause:space.pause,
    snapshot:space.snapshot,
    back(){
      if(illustrating){switchMode(false);return true}
      if(!dismiss.hidden){clearPoint();return true}
      if(termIndex!=null){up.click();return true}
      return false;
    },
    destroy(){details.disconnect();if(expandForFit&&desk.classList.contains('wide'))wide(false);space.destroy();area.replaceChildren()}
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
  box.dataset.basis=n.basis||'';
  const step=btn('','proof-step',()=>selectProof(i,j));
  step.dataset.step=j;step.setAttribute('aria-pressed',String(j===state.step));
  const label=el('span','step-label');
  const location=el('span','step-where',evidenceRef(s.node,s.sid));
  location.append(icon('jump'));
  label.append(el('span','',stepLabel(t,s)),location);
  const target='step:'+c.id+':'+i+':'+j;
  const passage=marked('span','step-why',s.why,target);
  step.append(provenance(n,e,figures.some(f=>f.at.includes(s.sid))),label,passage);
  step.title=passageRef(s.sid,'full')+'  /  '+tagOf(s.sid)+'  /  '+locate(s.sid);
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
    actions.append(exhibitButton(f,s.node,s.sid,'exhibit-link',()=>selectProof(i,j)));
  }
  if(n.expression&&t.steps.find(x=>x.node===n.id)===s){
    const eq=el('div','display-math proof');
    eq.append(formula(n.expression,true));box.append(eq);
  }
  const prior=citeSource(n);if(prior)actions.append(prior);
  const ask=askItem(target,'Ask','exhibit-link');
  ask.classList.add('context-ask');actions.append(ask);
  if(actions.childElementCount)box.append(actions);
  return box;
}
function claimTrail(parent,c){
  // Each card is a direct neighbor of the claim. Do not imply a dependency
  // between separate experiments or hide a weak edge behind a positive one.
  const links=c.links.filter(([,to])=>to===c.id).map(pair=>edge(...pair)).filter(Boolean);
  if(!links.length)return;
  const subject=e=>nodes.get(e.from);
  const caution=e=>subject(e).citationWarning||['open','conflict'].includes(e.status);
  const boundary=e=>caution(e)||['limits','challenges','contrasts'].includes(e.kind)||subject(e).basis==='limit';
  const primary=links.filter(e=>!boundary(e));
  const design=primary.find(e=>['contribution','method','assumption','definition'].includes(subject(e).basis));
  const test=primary.find(e=>subject(e).basis==='experiment')||primary.find(e=>e!==design);
  const limit=links.find(caution)||links.find(boundary)||links.find(e=>e.status==='partial');
  const chosen=new Set([design,test,limit].filter(Boolean));
  if(!chosen.size)return;
  const trail=el('div','claim-trail');trail.setAttribute('role','group');
  trail.setAttribute('aria-label',isContribution(c)?'Connections to the contribution':'Connections to the claim');
  for(const e of chosen){
    const node=subject(e),sid=e.fromSid||node.at[0];
    const warn=node.citationWarning?'Citation needs review':edgeMarks[e.status];
    const item=el('article',boundary(e)||warn?'boundary':e===test&&node.basis==='experiment'?'result':'');
    const kind=el('div','claim-kicker'),role=nodeKind(node);
    const ref=sourceButton(sid,passageRef(sid,'compact'));
    ref.title=passageRef(sid,'full')+' / '+tagOf(sid);ref.append(icon('jump'));
    kind.append(el('span','',role),el('span','relation',kinds[e.kind]||'Related'),el('span','space'),ref);
    const read=btn('','claim-neighbor',()=>trace(node.id,sid,r.edges.indexOf(e)));
    read.title='Show this connection in Precise map';
    read.setAttribute('aria-description',read.title+'. '+e.why);
    read.dataset.edge=r.edges.indexOf(e);previewLink(read,sid);
    typeset(read,node.label||node.note,true);item.append(kind,read);
    if(warn)item.append(el('span','edge-alert',warn));
    trail.append(item);
  }
  const open=action('Show in Precise map','map',()=>trace(c.id),'quiet-action');
  parent.append(trail,open);
}
function guidedReading(parent,c,n){
  const work=isContribution(c);
  const top=el('div','eyeline guide-top');
  if(work)top.append(c.origin==='stated'?'Author contribution':'Inferred contribution');
  else top.append(mark(c.verdict),marks[c.verdict]);
  top.append(el('span','space'));
  const anchor=n.at.includes(state.sid)?state.sid:n.at[0];
  const back=btn('View in text','jump',()=>{
    if(desk.classList.contains('wide'))wide(false);
    state.point=null;state.term=null;state.step=null;state.sid=anchor;state.extra=false;paint(true);
    page.focus({preventScroll:true});
  });
  back.append(icon('jump'));previewLink(back,anchor);top.append(back);
  parent.append(top,tagTarget(titleWithTerms(c),'claim:'+c.id),marked('p','lede meaning',c.meaning,'meaning:'+c.id));
  if(state.term==null&&!state.point)claimTrail(parent,c);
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
  if(questions.childElementCount)parent.append(questions);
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
const pairAt=(f,node,sid)=>f.cellPairs?.find(p=>p.node===node&&p.sid===sid);
function comparison(f,pair){
  const {rows,columns,rowHead=1}=f.table;
  const [a,b]=pair.rows.map(i=>rows[i-1].slice(0,rowHead));
  const field=a.findIndex((value,i)=>b[i]!==value);
  const condition=a.filter((_,i)=>i!==field).reverse().join(' / ')||columns[field];
  return {field,condition,col:columns.indexOf(pair.column)};
}
function openComparison(f,pair){
  const hit={row:pair.rows[1]-1,col:f.table.columns.indexOf(pair.column)};
  displayFigure(f,pair.sid,true,hit,pair);
}
function tableComparisons(f,ids){
  // Several nodes can cite the same pair of measurements. Offer it once.
  const pairs=new Map();
  for(const p of f.cellPairs||[])if(ids.includes(p.sid))pairs.set(p.rows.join(',')+'/'+p.column,p);
  if(!pairs.size)return;
  const table=el('div','table-comparisons');
  const columns=new Set([...pairs.values()].map(p=>p.column));
  const heading='Compare in '+figTag(f)+(columns.size===1?' / '+[...columns][0]:'');
  table.setAttribute('role','group');table.setAttribute('aria-label',heading);
  table.append(el('span','',heading));
  for(const pair of pairs.values()){
    const label=comparison(f,pair).condition+(columns.size===1?'':' / '+pair.column);
    const b=btn('','',()=>openComparison(f,pair));
    b.append(el('span','',label),el('strong','',pair.values.join(' → ')),icon('jump'));
    table.append(b);
  }
  return table;
}
function evidenceRef(node,sid){
  return (figures.some(f=>pairAt(f,node,sid))?'Context ':'')+passageRef(sid);
}
function exhibitButton(f,node,sid,cls,before){
  const pair=pairAt(f,node,sid),cell=state.cell?.f===f&&state.cell.sid===sid?state.cell:null;
  const label=cell?cell.label:pair?'Compare in '+figTag(f):figTag(f);
  const b=action(label,isTable(f)?'table':'photo',()=>{
    before?.();
    if(cell)return displayFigure(f,sid,true,cell.hit,cell.pair);
    if(pair)openComparison(f,pair);else displayFigure(f,sid);
  },cls);
  b.title=cell?cell.title:pair?label+' / '+pair.column+' / '+pair.values.join(' vs '):caption(f);
  b.setAttribute('aria-label',b.title);
  return b;
}
function exhibits(parent,ids,locator='',node=''){
  const options=figures.filter(f=>match(ids,f.at));
  if(!options.length)return;
  const compact=!!node,direct=options.filter(f=>isDirectFigure(locator,f));
  const row=el('div',compact?'panel-actions direct-exhibits':'panel-actions');
  for(const f of (direct.length?direct:options)){
    if(compact&&!direct.length&&!f.at.includes(ids[0]))continue;
    if(state.cell?.f===f&&ids.includes(state.cell.sid)){
      row.append(exhibitButton(f,node,state.cell.sid,'quiet-action'));continue;
    }
    const sid=ids.find(sid=>f.at.includes(sid));
    row.append(compact?exhibitButton(f,node,sid,'quiet-action'):tableComparisons(f,ids)||
      action(caption(f),isTable(f)?'table':'photo',()=>displayFigure(f,sid)));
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
  parent.append(fold((check.citationWarning?'Citation needs review':ratingLabel[check.status])+' / '+check.claim,d=>{
    d.append(marked('p','',check.why,'check:'+r.checks.indexOf(check)));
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
      const cls=e.status||'neutral',warning=p.citationWarning?'Citation needs review':edgeMarks[cls];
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
    full.open=!claim.terms?.length||!!(state.extra||state.point);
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
  for(const item of citationAlerts.filter(x=>owner.get(x.at[0])===p)){
    const inspect=btn('','citation-notice',()=>openAuthor(item.key,item.at[0]));
    inspect.append(el('strong','','Citation needs review'),el('span','',item.check.citationWarning),
      el('span','compare-link','Check against the text'));
    parent.append(inspect);
  }
  const liveRow=el('div','panel-actions');liveRow.id='review-control';
  if(!f){
    const mapOnly=r.coverage==='map';
    parent.append(el('h2','','Paragraph '+byNumber(p.id)),el('p','lede',mapOnly?
      'The argument map is ready. This paragraph has no detailed reading yet.':'This paragraph falls outside the saved review.'),liveRow);
    if(live?.libraryTools&&mapOnly)parent.append(btn('View analysis options at home','quiet-action',()=>$('home').click()));
    const map=el('div','passage-map');parent.append(map);
    parent.update=()=>atlasMap.neighborhood(map,state);parent.update();liveControl(p,liveRow);return;
  }
  const main=f.main||[],flags=f.flags||[],taken=readingKey(f,'summary:'+p.id);
  const hub=el('article','paragraph-hub'),intro=el('div','point-kicker');
  const askSummary=askItem(taken,'Ask about summary');
  askSummary.classList.add('ask-summary');askSummary.title='Ask about the summary';askSummary.lastChild.className='sr-only';
  intro.append(el('h3','','Main point'),el('span','space'));
  const anchor=ids.length===1?ids[0]:main.length===1?main[0]:null;
  if(main.length){
    const keys=el('span','keylist');
    keys.append(el('span','',main.length===1?'Key sentence ':'Key sentences '));
    for(const id of main){
      const num=ids.indexOf(id)+1;
      const jump=btn(String(num),'keyjump',()=>pickSentence(id),'Go to key sentence '+num);
      if(main.length>1&&id!==main[0])keys.append(id===main.at(-1)?' and ':', ');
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
  const summary=f.tldr||f.purpose||f.point;
  const subject=anchor?f.sentenceMap?.[ids.indexOf(anchor)]?.label||f.point:f.point;
  const lead=ids.length>1&&subject&&summary!==subject;
  if(lead){
    typeset(gist,summary,true);
    const header=el('div','paragraph-lead');header.append(intro,gist);parent.append(header);
    const label=el('div','hub-label',anchor?'Key sentence '+(ids.indexOf(anchor)+1):main.length?'Paragraph focus':'Role in the paper');
    const center=anchor?sentence(anchor,ids.indexOf(anchor)):el('div');
    tagTarget(center,anchor?readingKey(f,'move:'+anchor):taken);
    center.classList.add('hub-text');typeset(center,subject,true);
    hub.append(label,center);
  }else{
    const center=anchor?sentence(anchor,ids.indexOf(anchor)):gist;
    typeset(center,summary,true);
    if(anchor)gist.append(center);
    hub.append(intro,gist);
  }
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
  // Keep the explanation beside the summary when both cannot fit above the fold.
  parent.fit=()=>{
    const h=analysis.clientHeight;
    const compact=h>=325&&(h<590||ids.length>6||analysis.clientWidth<410);
    if(compact===(selected.parentElement===hub))return;
    if(compact)hub.append(selected);
    else flow.append(selected);
  };
  parent.fit();
  const order=el('details','reading-order'),pairs=el('span');
  const options=live?.analysisOptions||r.analysisOptions||{};
  const showOrder=options.readingOrder!==false;
  const transitions=options.transitions!==false&&f.bridges?.length;
  if(ids.length>1&&(showOrder||transitions)){
    const summary=el('summary','',showOrder?'In reading order':'Sentence transitions');summary.append(pairs);
    order.append(summary);parent.append(order);
    if(showOrder)for(const g of groups){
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
    for(const b of parent.querySelectorAll('.track-point,.keyjump')){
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
    if(f.continues&&index===ids.length-1)selected.append(btn('Show continuation','quiet-action',()=>readSentence(f.continues)));
    pairs.replaceChildren();
    for(const prior of order.querySelectorAll('.logical-link'))prior.remove();
    for(const j of [index-1,index]){
      if(!transitions||!f.bridges[j])continue;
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
  if(f.continues&&!flags.length)verdict.textContent='Source text restored';
  else if(flags.length)verdict.textContent=coherence[f.coherence]||'Check this step';
  else verdict.textContent='Coherence';
  reading.append(verdict,marked('p','',f.note,readingKey(f,'note:'+p.id)));
  if(f.continues){
    const previous=r.flow.find(row=>row.id===p.id),old=el('details','reading-order');
    old.append(el('summary','','Earlier analysis of the split text'));
    for(const text of [previous.rest,previous.note])if(text)old.append(el('p','',text));
    reading.append(old);
  }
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
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  // WebKit can keep keyboard focus on the closed search field for another frame.
  if(dialog.contains(document.activeElement))document.activeElement.blur();
  if(!panel)stage?.pause(false);
});
addEventListener('codex-unavailable',()=>{
  const msg='Could not open Codex. Copy the conversation into your AI chat.';
  const status=dialog.open&&dialog.querySelector('.transfer-status');
  if(status)status.textContent=msg;else announce(msg);
});
function popup(title,mode=''){
  book.marks.cancel();
  delete dialog.exhibitPosition;
  if(dialog.open)dialog.close();
  stage?.pause(true);
  dialog.className=mode;
  $('drawer-title').textContent=title;
  const body=$('inside');body.onkeydown=null;body.replaceChildren();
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
// Only local identifiers and coordinates travel between readers. Resolve them
// against the saved paper and reject a cell outside the cited table.
function exhibitKey(f,data,hit,pair){
  return (f.index??figures.indexOf(f))+(data?'-data':'-image')+
    (hit?'-'+hit.row+'-'+hit.col:'')+(pair?'-p'+f.cellPairs.indexOf(pair):'');
}
function exhibitAt(key,sid){
  const m=/^((?:tex)?\d{1,7})-(data|image)(?:-(\d{1,7})-(\d{1,7}))?(?:-p(\d{1,7}))?$/.exec(key);
  if(!m)return;
  const f=figures.find(f=>figTarget(f)==='figure:'+m[1]),data=m[2]==='data';
  if(!f)return;
  const source=(data||m[3])&&f.tex||f,table=f.table||source;
  if(!source.at.includes(sid))return;
  const hit=m[3]&&{row:+m[3],col:+m[4]},pair=m[5]&&f.cellPairs?.[+m[5]];
  if(hit&&(!table.rows?.[hit.row]?.[hit.col]||!valueText(table,hit.row,hit.col)))return;
  if(hit&&f.table&&(f.cellSources?.[hit.row]?.[hit.col-(table.rowHead||1)]||source.at[0])!==sid)return;
  if(m[5]&&!pair)return;
  return {f,sid,data,hit,pair};
}
function measuredCell({f,sid,hit,pair}){
  const text=valueText(f.table||f.tex||f,hit.row,hit.col);
  const [where,number='']=text.split('\n'),value=renderedText(number.split(' [')[0]);
  const metric=f.table?.columns?.[hit.col],name=metric&&metric.length<=24?metric+' ':'';
  const label=figTag(f)+' / '+(value&&value.length<=18?name+value:'Selected value');
  return {f,sid,hit,pair,label,title:label+' / '+(name?where.split(' / ').slice(0,-1).join(' / '):where)};
}
function valueText(table,row,col){
  const {rows,columns,rowHead=columns?1:0}=table,cells=rows[row];
  if(col<rowHead||!cells[col]?.trim())return '';
  if(!columns)return 'Row '+(row+1)+' / Column '+(col+1)+'\n'+cells[col];
  const where=[...cells.slice(0,rowHead),columns[col]].join(' / ').replace(/[\n\r]+/g,' ');
  const text=where+'\n'+cells[col].replace(/[\n\r]+/g,' ')+(table.guide?'\n'+table.guide:'');
  return text.length<=600?text:'';
}
function valueHit(table,excerpt){
  if(!excerpt||!table?.rows)return;
  let hit;
  for(const [row,cells] of table.rows.entries()){
    for(let col=table.columns?table.rowHead||1:0;col<cells.length;col++){
      if(valueText(table,row,col)!==excerpt)continue;
      if(hit)return; // An ambiguous or edited transcription opens at the image.
      hit={row,col};
    }
  }
  return hit;
}
function exhibit(key,excerpt){
  if(!key?.startsWith('figure:')||!Object.hasOwn(bundle.targets,key))return;
  const target=key.split(':').slice(0,2).join(':'),sid=bundle.targets[key].ids[0];
  const f=sourceFigures.get(target)||figures.find(row=>figTarget(row)===target);
  if(f){
    const item=target.startsWith('figure:tex')?doc.texExhibits[Number(target.slice(10))]:f;
    const table=item?.rows?{rows:item.rows}:item?.table;
    return {name:figTag(f),title:caption(f),source:f.sourceOnly,table,open:()=>{
      const hit=valueHit(table,excerpt);
      displayFigure(f,sid,!!hit||!!f.tex&&target===figTarget(f.tex),hit);
    }};
  }
}
const figName=f=>f.title.split(/\s*[·—]\s*/,2).slice(1).join(' ');
const figureGroups=[figures.filter(f=>!isTable(f)),figures.filter(isTable)];
const figKeys=new Map(),placed=new Map();
for(const f of figures){
  if(f.sourceOnly)continue;
  const number=r.labels?.[f.ref]||figTag(f).match(/\b([a-z]?\d+[a-z]?|[IVXLCDM]{1,7})\b/i)?.[1];
  if(number)figKeys.set((isTable(f)?'t':'f')+String(number).toLowerCase(),f);
  if(f.pageImage!=null||isTable(f)&&!f.after)continue;
  const pid=f.after==='title'?'title':owner.get(f.after||f.at[0])?.id;
  if(!pid)continue;
  if(!placed.has(pid))placed.set(pid,[]);
  placed.get(pid).push(f);
}
function sourceTable(sid){
  // Use the reviewed source links. A nearby table on the same page may be unrelated.
  const table=sid&&figures.find(f=>isTable(f)&&f.at.includes(sid)&&!f.after);
  const old=$('passage-table');
  if(old&&table&&old.dataset.sid===sid)return;
  old?.remove();
  const holder=sentEls.get(sid)?.closest('.par');
  if(!holder||!table||holder.closest('.paper-details,.continued'))return;
  const row=btn('','passage-table',()=>displayFigure(table,sid));
  row.id='passage-table';row.dataset.sid=sid;
  row.append(icon('table'),el('strong','',figTag(table)),el('span','',figName(table)),
    el('strong','','Open table'),icon('jump'));
  holder.after(row);
}
function linkReferences(t){
  if(!figKeys.size)return;
  for(const node of Array.from(t.childNodes)){
    if(node.nodeType!==Node.TEXT_NODE)continue;
    const str=node.textContent,out=document.createDocumentFragment();let pos=0;
    for(const m of str.matchAll(/\b(Fig(?:ure|\.)?|Tab(?:le|\.)?)\s+([a-z]?\d+[a-z]?|[IVXLCDM]{1,7})\b/gi)){
      const f=figKeys.get((m[1][0]+m[2]).toLowerCase());if(!f)continue;
      const b=btn(m[0],'reference',ev=>{ev.stopPropagation();displayFigure(f,t.dataset.sid)},'Open '+m[0]);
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
const captions=new ResizeObserver(entries=>{
  for(const {target:t} of entries){
    const b=t.parentElement?.querySelector('.caption-toggle');
    if(b&&b.getAttribute('aria-expanded')==='false')b.hidden=t.scrollHeight<=t.clientHeight+1;
  }
});
function insertFigures(parent,key){
  for(const f of placed.get(key)||[]){
    const fig=el('figure','in-paper');
    const items=[f,...figures.filter(q=>q.pageImage===f.index)],shared=items.length>1;
    const enlarge=()=>shared?showGallery(null,items):displayFigure(f);
    const image=btn('','image-hit',enlarge,shared?'Choose a figure or table on PDF page '+f.page:'Enlarge '+figTag(f));
    const note=el('figcaption');
    if(f.captionAt){
      // A page anchor is not a reliable boundary for a figure.
      fig.classList.add('page-source');
      image.classList.add('page-open');image.setAttribute('aria-label','Open PDF page '+f.page);
      image.append(icon('page'),'PDF page '+f.page,icon('max'));
      for(const item of items){
        const jump=btn('','page-link',()=>displayFigure(item));
        jump.append(el('strong','',figTag(item)),' ',item.caption);note.append(jump);
      }
    }else{
      const photo=figureImage(f,key!=='title');
      if(key==='title')photo.fetchPriority='high';
      if(f.width&&f.height){
        image.style.setProperty('--ratio',f.width/f.height);
        image.style.setProperty('--pixels',f.width+'px');
      }
      image.append(photo);
      const words=el('div','caption-words');words.id='caption-'+f.index;
      typeset(words,f.caption||figName(f));tagTarget(words,figTarget(f));
      const expand=btn('Full caption','caption-toggle',()=>{
        const open=words.classList.toggle('expanded');
        expand.setAttribute('aria-expanded',String(open));
        expand.textContent=open?'Short caption':'Full caption';
      });
      expand.hidden=true;expand.setAttribute('aria-controls',words.id);expand.setAttribute('aria-expanded','false');
      const zoom=btn('','caption-zoom',enlarge,'Zoom '+figTag(f));zoom.append(icon('max'));
      note.classList.add('caption-grid');
      note.append(el('strong','',figTag(f)),words,zoom,expand);captions.observe(words);
    }
    if(key==='title')fig.classList.add('front-figure');
    fig.append(image,note);parent.append(fig);
  }
}
function showGallery(group=figureGroups[0].length?0:1,pageItems){
  const items=pageItems||figureGroups[group];
  const title=pageItems?'PDF page '+items[0].page:'Figures and tables';
  const body=popup(title,items.length?'gallery':''),head=el('div','fig-actions');
  if(pageItems)head.append(el('p','','Choose the figure or table you want to inspect.'));
  else if(r.exhibitNote)body.append(el('p','source-credit',r.exhibitNote));
  if(!items.length)return;
  if(!pageItems)for(const [i,label] of ['Figures','Tables'].entries()){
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
  if(pageItems&&items.length===2)grid.classList.add('pair');
  for(const f of items){
    const b=btn('','thumb',()=>displayFigure(f));
    if(f.sourceOnly){
      b.classList.add('tex-thumb');
      b.append(el('small','',f.rows?'TeX table':'Caption only'),el('strong','',figTag(f)),typeset(el('span'),f.caption));
      grid.append(b);continue;
    }
    const pic=el('span','thumbnail');pic.append(figureImage(f,true));
    const title=el('strong','',figTag(f));if(f.page)title.append(el('small','','p. '+f.page));
    b.append(pic,title,el('span','',figName(f)||f.caption||''));grid.append(b);
  }
  body.append(head,grid);
}
$('gallery').hidden=!figures.length&&!r.exhibitNote;
$('gallery').onclick=()=>showGallery();
function sourcePreview(area,f,hit,select){
  area.className='tex-preview';
  const data=f.table||f,{rows,columns,rowHead=1}=data;
  if(!rows){
    area.tabIndex=-1;
    area.append(typeset(el('p','source-caption'),f.caption),
      el('p','source-credit','Only the caption is available. Open the compiled PDF to see the '+(isTable(f)?'full table.':'image.')));
    return;
  }
  const table=el('table');
  table.setAttribute('aria-label',figTag(f));
  if(columns){
    table.setAttribute('role','table');
    const head=table.createTHead().insertRow();
    for(const title of [columns.slice(0,rowHead).join(' / '),...columns.slice(rowHead)]){
      const th=el('th','',title);th.scope='col';head.append(th);
    }
  }
  const body=table.createTBody();
  body.setAttribute('role','rowgroup');
  function choose(value){
    const active=area.querySelector('.cell-hit'),td=value.parentElement;
    active?.classList.remove('cell-hit');
    active?.querySelector('button')?.setAttribute('aria-pressed','false');
    if(td===active){select('');return}
    td.classList.add('cell-hit');
    value.setAttribute('aria-pressed','true');
    const row=td.parentElement.sectionRowIndex,col=td.cellIndex+rowHead-1;
    select(valueText(data,row,col),{row,col});
    requestAnimationFrame(()=>reveal(td));
  }
  function rove(value){
    const last=body.querySelector('button[tabindex="0"]');
    if(last)last.tabIndex=-1;
    value.tabIndex=0;
  }
  // One tab stop for the values. Arrow keys move without changing the choice.
  table.onkeydown=ev=>{
    if(ev.altKey||ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.target.tagName!=='BUTTON')return;
    const move={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}[ev.key];
    if(!move)return;
    ev.preventDefault();ev.stopPropagation();
    const td=ev.target.parentElement;
    let next;
    for(let step=1;!next;step++){
      const cell=body.rows[td.parentElement.sectionRowIndex+move[0]*step]?.cells[td.cellIndex+move[1]*step];
      if(!cell)break;
      next=cell.querySelector('button');
    }
    if(next){next.focus({preventScroll:true});reveal(next.parentElement)}
  };
  for(const [i,cells] of rows.entries()){
    const tr=body.insertRow();
    if(columns){
      tr.setAttribute('role','row');
      const th=el('th');th.scope='row';th.setAttribute('role','rowheader');
      if(rowHead>1)th.append(el('small','',cells.slice(0,rowHead-1).join(' / ')));
      th.append(cells[rowHead-1]);tr.append(th);
    }
    for(let j=columns?rowHead:0;j<cells.length;j++){
      const td=tr.insertCell(),cell=cells[j];
      td.setAttribute('role','cell');
      if(columns){
        const name=el('span','metric-name',columns[j].replace(/ ([↑↓])$/,'\u00a0$1'));name.setAttribute('aria-hidden','true');
        td.append(name);
      }
      const text=valueText(data,i,j),interval=columns&&/^([^\s]+)\s+(\[.*\])$/.exec(cell);
      const value=text?btn('','metric-value',()=>{rove(value);choose(value)}):el('span','metric-value');
      if(text){
        value.tabIndex=-1;
        value.title='Select for a question or note';
        value.setAttribute('aria-pressed','false');
        value.setAttribute('aria-description',text.split('\n')[0]+'. Arrow keys move between values.');
        value.onfocus=()=>{rove(value);requestAnimationFrame(()=>reveal(td))};
      }
      if(!columns)typeset(value,cell);
      else if(interval)value.append(interval[1]+' ',el('small','',interval[2]));
      else value.textContent=cell;
      td.append(value);
    }
    if(hit?.row===i){
      const td=tr.cells[Math.max(0,hit.col-(columns?rowHead-1:0))],value=td.querySelector('button');
      if(value)choose(value);else td.classList.add('cell-hit');
    }
  }
  area.append(table);
  const first=table.querySelector('.cell-hit button')||table.querySelector('button');
  if(first)rove(first);
  function reveal(cell){
    if(!cell?.isConnected)return;
    const box=area.getBoundingClientRect(),r=cell.getBoundingClientRect();
    const header=cell.parentNode.cells[0],stacked=columns&&table.tHead.offsetWidth===1;
    const sticky=columns&&!stacked&&cell!==header?header.offsetWidth:0;
    const top=stacked?(cell===header?0:header.offsetHeight):table.tHead?.offsetHeight||(cell.parentNode.sectionRowIndex?body.rows[0].offsetHeight:0);
    if(r.top<box.top+top||r.bottom>box.bottom)
      area.scrollTop+=r.top-box.top-top-Math.max(0,(box.height-top-r.height)/2);
    if(r.left<box.left+sticky||r.right>box.right)
      area.scrollLeft+=r.left-box.left-sticky-Math.max(0,(box.width-sticky-r.width)/2);
  }
  if(hit&&!area.querySelector('.cell-hit button'))requestAnimationFrame(()=>reveal(area.querySelector('.cell-hit')));
}
// Size the viewport to the printed page's contents. Inspect only a tiny
// thumbnail. Even wide plots with short captions must stay entirely visible.
function pageWidth(im,point){
  if(!im.naturalWidth)return;
  try{
    const canvas=el('canvas');
    canvas.width=256;canvas.height=Math.min(512,Math.round(256*im.naturalHeight/im.naturalWidth));
    const ctx=canvas.getContext('2d');
    ctx.drawImage(im,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    let edge=Math.min(56,point[0]*256,(1-point[0])*256);
    for(let i=0;edge>8&&i<pixels.length;i+=4){
      if(pixels[i+3]<12||Math.min(pixels[i],pixels[i+1],pixels[i+2])>247)continue;
      const x=i/4%256;
      edge=Math.min(edge,x,255-x);
    }
    if(edge>8)im.parentElement.style.setProperty('--print-width',100/(1-(edge-8)/128)+'%');
  }catch{} // Embedded browsers may restrict canvas reads. Fit the full width.
}
function displayFigure(f,origin,data=false,hit,pair){
  const group=isTable(f)?1:0,list=figureGroups[group],idx=list.indexOf(f);
  const source=(data||hit)&&f.tex||f;
  const showingData=f.sourceOnly||data&&(f.table||f.tex);
  const body=popup(caption(f),showingData?'figure source-exhibit':'figure');
  const actions=el('div','fig-actions');
  const im=showingData?null:figureImage(f),area=el('div');area.id='snapshot';area.tabIndex=0;
  area.setAttribute('role','group');area.setAttribute('aria-label',figTag(f));
  const point=im&&f.captionAt;
  let magnify,detail;
  function showCaption(){
    if(!point||!im.classList.contains('full')||!area.isConnected)return;
    if(detail){
      area.scrollLeft=detail.center?(im.offsetWidth-area.clientWidth)/2:detail.x*im.offsetWidth-detail.left;
      area.scrollTop=detail.y*im.offsetHeight-detail.top;
      return;
    }
    area.scrollLeft=(im.offsetWidth-area.clientWidth)/2;
    area.scrollTop=point[1]*im.offsetHeight-area.clientHeight*(group?.2:.73);
  }
  const zoom=()=>{
    if(point){
      detail=null;area.classList.remove('detail');
      magnify.textContent='Zoom in';
    }
    const full=im.classList.toggle('full');
    if(point)magnify.hidden=!full;
    zoomImage.textContent=full?(point?'Fit page':'Fit to window'):point?'Go to caption':'Actual size';
    if(full){area.focus();requestAnimationFrame(()=>{showCaption();area.scrollIntoView({block:'nearest'})})}
  };
  const zoomImage=btn(point?'Fit page':'Actual size','link',zoom);
  if(im)im.onclick=zoom;
  if(point){
    const page=el('div','pdf-page');im.classList.add('full');
    actions.classList.add('page-tools');
    const enlarge=ev=>{
      if(!im.classList.contains('full'))return zoom();
      if(detail){detail=null;area.classList.remove('detail')}
      else{
        if(ev.target===im){
          const a=area.getBoundingClientRect(),r=im.getBoundingClientRect();
          detail={x:(ev.clientX-r.x)/r.width,y:(ev.clientY-r.y)/r.height,left:ev.clientX-a.x,top:ev.clientY-a.y};
        }else detail={center:!group,x:point[0],y:point[1],left:24,top:area.clientHeight*(group?.2:.73)};
        area.classList.toggle('centered',!!detail.center);
        area.classList.add('detail');
      }
      magnify.textContent=detail?'Fit width':'Zoom in';
      area.focus({preventScroll:true});showCaption();
    };
    magnify=btn('Zoom in','link',enlarge);
    im.onclick=enlarge;
    page.style.setProperty('--caption-x',100*point[0]+'%');page.style.setProperty('--caption-y',100*point[1]+'%');
    page.append(im);area.append(page);
    if(im.complete)pageWidth(im,point);
    else im.addEventListener('load',()=>pageWidth(im,point),{once:true});
    const fit=new ResizeObserver(()=>{
      if(!area.isConnected||!dialog.open)return fit.disconnect();
      showCaption();
    });
    fit.observe(area);fit.observe(im);
  }else if(im)area.append(im);
  const step=dir=>{if(list[idx+dir])displayFigure(list[idx+dir],origin,data)};
  const prev=btn('','icon',()=>step(-1),'Previous exhibit'),next=btn('','icon',()=>step(1),'Next exhibit');
  prev.append(icon('prev'));next.append(icon('next'));prev.disabled=idx===0;next.disabled=idx===list.length-1;
  const arrows=el('div','exhibit-nav');arrows.append(prev,next);
  const location=showingData&&source.file?source.file+', line '+source.line:data&&f.table?'Select a value':f.page?'PDF p. '+f.page:'';
  const credit=el('span','attribution',location);credit.title=location;
  const chosen=btn('','selected-value',()=>{
    if(im)displayFigure(f,origin,true,hit,pair);
    else area.querySelector('.cell-hit button')?.focus({preventScroll:true});
  });
  chosen.hidden=true;
  actions.append(action(group?'Tables':'Figures','gallery',()=>showGallery(group)),credit,chosen,el('span','space'));
  if(f.table||f.tex)actions.append(btn(data?'Show image':f.tex?'Read TeX table':'Read data','link',()=>displayFigure(f,origin,!data,hit,pair)));
  if(im)actions.append(zoomImage);
  if(magnify)actions.append(magnify);
  if(list.length>1)actions.append(arrows);
  body.append(actions);
  let compare;
  if(pair&&!im){
    const {rows,rowHead=1}=f.table,{field,condition,col}=comparison(f,pair);
    credit.hidden=true;
    compare=el('div','value-pair');
    compare.setAttribute('role','group');compare.setAttribute('aria-label','Compare '+pair.column);
    compare.append(el('span','',condition+' / '+pair.column));
    for(const index of pair.rows){
      const row=index-1;
      const button=btn('','',()=>{
        const value=area.querySelector('tbody').rows[row].cells[col-rowHead+1].querySelector('button');
        if(value.getAttribute('aria-pressed')==='true')value.focus({preventScroll:true});
        else value.click();
      });
      button.append(el('span','',rows[row][field]),el('strong','',rows[row][col]));
      button.title=valueText(f.table,row,col).split('\n')[0];
      compare.append(button);
    }
    body.append(compare);
  }
  if(!im&&f.table){
    const guide=fold(!compare&&f.table.guide||'How to read this table',d=>{
      if(compare&&f.table.guide)d.append(el('p','',f.table.guide));
      d.append(el('p','',f.table.caption));
    });
    guide.className='table-guide';body.append(guide);
  }
  body.append(area);
  const description=im?f:source;
  if(description.caption&&(im||source.rows)){const note=el('p','fig-description');typeset(note,description.caption);body.append(note)}
  const citation=source.at.includes(origin)?origin:source.at[0];
  let sid,key,related,excerpt='';
  if(desktop)dialog.exhibitPosition=()=> 'paragraph/'+owner.get(sid).id+'/'+sid+'/exhibit/'+exhibitKey(f,showingData,hit,pair);
  const foot=el('div','fig-actions');
  const read=action('Read in context','book',()=>{dialog.close();readSentence(sid)});
  const trace=action('Trace argument','path',()=>{
    dialog.close();if(chatOpen&&mobile())leaveChat(false);
    // Scope this return to the claim reached from this exact cell. Opening
    // an unrelated citation or the gallery still starts at the image.
    const cell=hit&&excerpt&&measuredCell({f,sid,hit,pair});
    followClaim(related,source.at,sid,cell);
  });
  const targetAt=item=>figTarget(item)+(sid===item.at[0]?'':':'+sid);
  const ask=action('Ask about '+figTag(f),'chat',()=>{
    // Match the same citation and verified rows whichever side of the
    // TeX/PDF switch is visible. A page image never leaves the reader.
    const table=f.tex?.at.includes(sid)&&targetAt(f.tex);
    dialog.close();chat.askPassage(table&&Object.hasOwn(bundle.targets,table)?table:key,excerpt);
  });
  const note=action('Add note','pen',()=>{dialog.close();book.newNote(key,excerpt)});
  function link(result,selected=false){
    // A different row may describe a different control than the opening citation.
    sid=result||(selected&&f.table?source.at[0]:citation);
    key=targetAt(source);
    read.lastChild.textContent=result&&!isPaired()?'Read result':'Read in context';
    read.title=passageRef(sid,'full')+'   '+renderedText(sentences.get(sid).text);
    read.setAttribute('aria-description',passageRef(sid,'full'));
    // Require the active sentence. Favor the argument covering most of this
    // exhibit, then a proof step that quotes this exact passage.
    related=null;
    let score=0;
    for(const c of claims){
      const sources=new Set([c.id,...c.links.map(([id])=>id)].flatMap(id=>nodes.get(id).at));
      if(!sources.has(sid))continue;
      const exact=c.terms?.some(t=>t.steps.some(s=>s.sid===sid));
      const rank=source.at.filter(id=>sources.has(id)).length*2+(exact?1:0);
      if(rank>score){score=rank;related=c}
    }
    trace.hidden=!related;
  }
  link();
  function isPaired(){
    return hit&&f.cellPairs?.some(p=>p.column===f.table.columns[hit.col]&&p.rows.includes(hit.row+1));
  }
  function selectValue(text,position){
    excerpt=text;hit=position;
    link(hit&&f.cellSources?.[hit.row][hit.col-(f.table.rowHead||1)],!!hit);
    const paired=compare&&pair.column===f.table.columns[hit?.col]&&pair.rows.includes(hit.row+1);
    if(compare)pair.rows.forEach((i,j)=>compare.children[j+1].setAttribute('aria-pressed',String(!!paired&&hit.row===i-1)));
    chosen.hidden=!text||paired;credit.hidden=!!compare||!chosen.hidden;
    if(text){
      const [label,number]=text.split('\n');
      const selected=el('strong');
      if(source.rows)typeset(selected,number);else selected.textContent=number?.split(' [')[0]||'';
      chosen.replaceChildren(selected,'  ',el('span','',label));
      chosen.title='Show selected value in the table'+(im&&location?' / '+location:'');
      chosen.setAttribute('aria-description',chosen.title);
    }
    ask.lastChild.textContent=text?'Ask about value':'Ask about '+figTag(f);
    note.lastChild.textContent=text?'Note on value':'Add note';
  }
  if(!im){
    sourcePreview(area,source,hit,selectValue);
    if(compare)for(const i of pair.rows){
      const col=f.table.columns.indexOf(pair.column)-(f.table.rowHead||1)+1;
      area.querySelector('tbody').rows[i-1].cells[col].classList.add('compared');
    }
  }
  else if(hit&&(f.table||f.tex)){
    const text=valueText(f.table||f.tex,hit.row,hit.col);
    if(text)selectValue(text,hit);
  }
  foot.append(read,trace,ask,note);
  body.append(foot);
  body.onkeydown=ev=>{
    if(ev.altKey||ev.ctrlKey||ev.metaKey||ev.shiftKey)return;
    if(im?.classList.contains('full')||showingData&&ev.target===area){
      const move={ArrowLeft:[-40,0],ArrowRight:[40,0],ArrowDown:[0,40],ArrowUp:[0,-40]};
      if(ev.target===area&&Object.hasOwn(move,ev.key)){ev.preventDefault();area.scrollBy(...move[ev.key])}
      return;
    }
    if(['ArrowLeft','ArrowRight'].includes(ev.key)){ev.preventDefault();step(ev.key==='ArrowLeft'?-1:1)}
  };
  const first=area.querySelector('button.metric-value[tabindex="0"]');
  if(first)area.tabIndex=-1;
  (first||area).focus({preventScroll:true,focusVisible:false});
}
$('toc').onclick=()=>{
  const body=popup('Contents');
  body.append(btn('Beginning of paper','choice',()=>{dialog.close();page.scrollTop=0;root()}));
  for(const s of sections){
    if(s.level>1)continue;
    const b=btn([s.tag,s.label].filter(Boolean).join('   '),'choice'+(s.level?' nested':''),()=>{
      dialog.close();
      if(paper.original)reveal(s.p.sentences[0].id);
      else page.scrollTop+=s.el.getBoundingClientRect().top-page.getBoundingClientRect().top-20;
      if(state.view==='paragraph')openPara(s.p.id,null,false,false);
      updatePosition();
    });body.append(b);
  }
};
// Search the text the reader sees as well as the TeX. Never add search terms to links.
let lastSearch='',passages;
const citedWorks=new Map(),cellText=new Map();
function glyphs(text){
  return text.normalize('NFKC').replace(/[\u2061-\u2064]/g,'').replace(/−/g,'-').replace(/∘/g,'°')
    .replace(/\s/g,' ');
}
function plain(text){return glyphs(text).replace(/ +/g,' ').replace(/ ?([=≤≥±]) ?/g,'$1').trim()}
// Keep case folding length-preserving in the result preview (notably İ).
function foldSearchText(text){
  return text.replace(/İ/g,'I').replace(/[‐‑–—−]/g,'-').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').toLowerCase();
}
function searchKey(text){return foldSearchText(plain(text))}
// A search hit has a known location. Map its normalized characters back to
// the original grapheme boundaries without weakening saved quote checks.
function foundRanges({id,visible,text},q){
  let offsets;
  if(text!==visible){
    offsets=[];
    for(const {index,segment} of new Intl.Segmenter().segment(text)){
      for(const ch of glyphs(segment)){
        if(ch===' '&&visible[offsets.length]!==' ')continue;
        if(!visible.startsWith(ch,offsets.length))return [];
        for(let i=0;i<ch.length;i++)offsets.push([index,index+segment.length]);
      }
    }
    if(offsets.length!==visible.length)return [];
  }
  const key=foldSearchText(visible),ranges=[];
  for(let i=key.indexOf(q);i>=0;i=key.indexOf(q,i+q.length)){
    const from=offsets?offsets[i][0]:i,to=offsets?offsets[i+q.length-1][1]:i+q.length;
    const part=book.marks.segment(id,from,to);
    if(part)ranges.push(part.range);
  }
  return ranges;
}
function searchRows(){
  const rows=[];
  for(const [id,s] of sentences){
    const {text,formulas}=book.marks.runs(id);
    const visible=plain(text),tex=plain(s.text);
    const citations=new Map();
    if(s.cites?.length)for(const [marker] of visible.matchAll(/\[[^\[\]\n]{1,400}\]/g)){
      for(const key of citationKeys(s,marker)){
        const label=r.labels?.[key]||key;
        citations.set(label,foldSearchText(marker));
        if(!citedWorks.has(key)){
          const ref=doc.references?.[key],name=ref?.title||ref?.raw?.replace(/^\[\d+\]\s*/,'');
          if(name)citedWorks.set(key,{label,text:plain('['+label+'] '+normalized(name))});
        }
      }
    }
    rows.push({id,visible,tex:tex===visible?'':tex,formulas,text,citations});
    for(const eq of eqs.get(id)||[]){
      const display=eqElements.get(eq);
      if(!display)continue;
      const math=display.firstElementChild;
      rows.push({id,display,number:display.querySelector('.eq-number')?.textContent,
        visible:plain(math.querySelector('semantics')?.firstElementChild.textContent||math.textContent),tex:plain(math.paperSource||display.paperSource)});
    }
  }
  return rows;
}
// Keep sub/superscripts intact in result snippets. TeX-only hits show their original notation.
function searchExcerpt({text,at,row},length){
  const line=el('span'),end=at<0?-1:at+length;
  const fragment=at<0?0:Math.max(0,at-73);
  let left=fragment,right=Math.min(text.length,end<0?205:end+125);
  if(left&&text[left-1]!==' '){
    const space=text.indexOf(' ',left);if(space>0&&space<left+22)left=space+1;
  }
  if(right<text.length){
    const space=text.lastIndexOf(' ',right);if(space>right-24)right=space;
  }
  if(left&&/[\uDC00-\uDFFF]/.test(text[left]))left--;
  if(/[\uD800-\uDBFF]/.test(text[right-1]))right++;
  if(row?.display&&text===row.visible){
    line.className='find-equation';line.append(row.display.firstElementChild.cloneNode(true));return line;
  }
  if(left)line.append('…');
  const part=(a,b)=>{
    if(a>=b)return;
    if(b<=at||a>=end){line.append(text.slice(a,b));return}
    const i=Math.max(a,at),j=Math.min(b,end);
    line.append(text.slice(a,i),el('mark','',text.slice(i,j)),text.slice(j,b));
  };
  if(text===row?.visible)for(const f of row.formulas||[]){
    const a=plain(row.text.slice(0,f.start)+'x').length-1,b=plain(row.text.slice(0,f.end)).length;
    if(a>=right||b<=left)continue;
    part(left,a);
    const math=f.node.cloneNode(true);
    if(a<end&&b>at){const mark=el('mark');mark.append(math);line.append(mark)}else line.append(math);
    left=b;
  }
  part(left,right);
  if(right<text.length)line.append('…');
  return line;
}
$('lookup').onclick=()=>{
  const pairing=chatOpen&&chat.pairing();
  const body=popup(pairing?'Find a sentence to compare':'Search manuscript','find');
  const input=el('input'),status=el('div','find-status'),results=el('div','find-list');
  input.type='search';input.value=lastSearch;input.autocomplete='off';input.spellcheck=false;
  input.placeholder='Words, [1], equations or ¶1/1';input.setAttribute('aria-label','Search');
  status.setAttribute('role','status');body.append(input,status,results);
  passages??=searchRows();
  input.oninput=()=>{
    lastSearch=input.value;
    const q=searchKey(lastSearch),hits=[];
    results.replaceChildren();results.scrollTop=0;
    if(!q){status.textContent='Try ¶1/1 for the first sentence, P1 for a paragraph or S1 for a sentence ID.';return}
    const where=q.match(/^(?:p(?:aragraph)?|¶)\s*(\d+)(?:\s*(?:\/|,\s*(?:sentence\s*)?)(\d+)(?:\s*\((s\d+)\))?)?$/);
    const eq=q.match(/^(?:(?:eq(?:uation)?\.?\s*)?\(\s*([^()\s]+)\s*\)|eq(?:uation)?\.?\s*([a-z0-9.-]+))$/);
    const number=eq&&'('+(eq[1]||eq[2])+')';
    const citation=q.match(/^\[(\d+)\]$/)?.[1];
    const p=where&&doc.paragraphs[+where[1]-1],exact=where||/^s\d+$/.test(q);
    const sid=!where?q:where[2]?p?.sentences[+where[2]-1]?.id:flows.get(p?.id)?.main?.[0]||p?.sentences[0].id;
    const match=text=>foldSearchText(text).indexOf(q);
    function add(label,text,jump,at=match(text),row,length=q.length){if(at>=0||exact)hits.push({label,text,jump,at,row,length})}
    if(!exact&&!pairing){
      if(citation)for(const [key,{label,text}] of citedWorks)if(label===citation)
        add('Cited work ['+label+']',text,()=>showWorks([key]));
      for(const f of figures)if(figTag(f).toLowerCase()===q)
        add('Open '+figTag(f),plain(caption(f)+'  '+(f.caption||'')),()=>displayFigure(f),0);
    }
    for(const row of passages){
      const {id,visible,tex,display}=row;
      if(exact&&(id!==sid||display||where?.[3]&&where[3]!==sid))continue;
      const numbered=number&&row.number?.toLowerCase()===number;
      const term=citation&&row.citations?.get(citation)||q;
      const text=exact||numbered||term!==q||match(visible)>=0?visible:tex;
      const at=exact?-1:numbered?0:foldSearchText(text).indexOf(term);if(!exact&&at<0)continue;
      const label=(display?'Equation '+(row.number?row.number+' ':'')+'/ ':'')+passageRef(id)+'  /  '+
        (display?display.title:locate(id))+(text!==visible?'  /  TeX':'');
      add(label,text,()=>{
        if(pairing){chat.fromPaper(id);chat.typing();return}
        readSentence(id,display?.equation);
        if(display)return;
        if(at<0||text!==visible||!globalThis.Highlight)return;
        const ranges=foundRanges(row,term);if(!ranges.length)return;
        CSS.highlights.set('found',new Highlight(...ranges));
        const box=ranges[0].getBoundingClientRect(),v=page.getBoundingClientRect();
        if(box.top<v.top||box.bottom>v.bottom)page.scrollTop+=box.top-v.top-v.height*.35;
      },at,row,term.length);
    }
    if(!exact&&!pairing){
      if(!citation)for(const [key,{label,text}] of citedWorks)
        add('Cited work ['+label+']',text,()=>showWorks([key]));
      for(const f of figures)if(figTag(f).toLowerCase()!==q){
        add('Open '+figTag(f),plain(caption(f)+'  '+(f.caption||'')),()=>displayFigure(f));
        const rows=f.table?.rows||f.rows||f.tex?.rows;
        if(rows&&q.length>1)for(const [row,cells] of rows.entries()){
          const heads=f.table?.rowHead||1;
          for(const [col,cell] of cells.entries()){
            // Literal TeX rows have no verified column names. Keep identical
            // numbers in different cells distinct, including escaped units.
            let text=plain(cell);
            if(!f.table&&/[$\\]/.test(cell)){
              if(!cellText.has(cell))cellText.set(cell,plain(renderedText(cell)));
              if(match(cellText.get(cell))>=0)text=cellText.get(cell);
            }
            if(match(text)<0)continue;
            const heading=f.table&&col<heads;
            const what=!f.table?'Row '+(row+1)+' / Column '+(col+1):
              heading?'Row '+(row+1):[...cells.slice(0,heads),f.table.columns[col]].join(' / ');
            add(figTag(f)+'  /  '+what,heading?plain(cells.join('   ')):text,()=>displayFigure(f,null,true,{row,col}));
            if(heading)break;
          }
        }
      }
      for(const {label,tag,p,el} of sections)add('Section  /  ¶'+byNumber(p.id),plain(tag+' '+label),()=>{
        readSentence(p.sentences[0].id);el.scrollIntoView({block:'start'});
      });
      for(const f of flows.values())if(f.point)
        add('Paper Logic main point  /  ¶'+byNumber(f.id),plain(f.point),()=>readSentence(f.main?.[0]||paras.get(f.id).sentences[0].id));
    }
    if(number)hits.sort((a,b)=>Number(b.row?.number?.toLowerCase()===number)-Number(a.row?.number?.toLowerCase()===number));
    status.textContent=hits.length?hits.length+(hits.length===1?' result':' results'):'No matches. Try fewer words or check the sentence number.';
    function more(first){
      for(const hit of hits.slice(first,first+30)){
        const b=btn('','choice',()=>{dialog.close();hit.jump()});
        b.append(el('small','',hit.label),searchExcerpt(hit,hit.length));results.append(b);
      }
      if(first+30<hits.length){
        const next=btn('More results','choice',()=>{next.remove();more(first+30);results.children[first+30].focus()});
        results.append(next);
      }
    }
    more(0);
  };
  body.onkeydown=e=>{
    if(paperComposing(e)||e.altKey||e.metaKey||e.ctrlKey)return;
    if(e.key==='Escape'){e.preventDefault();dialog.close();return}
    if(e.key==='Enter'&&e.target===input){e.preventDefault();results.firstElementChild?.click()}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    const next=e.key==='ArrowDown'?(e.target===input?results.firstElementChild:e.target.nextElementSibling):e.target===input?null:e.target.previousElementSibling||input;
    if(next){e.preventDefault();next.focus()}
  };
  input.oninput();input.select();input.focus();
};
$('info').onclick=()=>{
  const body=popup('About this review');
  body.append(el('p','',r.summary),el('h3','','Scope'),el('p','',r.scope),
    el('p','attribution',r.flow.length+' of '+paras.size+' passages reviewed   Source '+doc.source_id),
    el('h3','','Reading the map'),
    el('p','','Start with Overview for the paper’s argument. Claims separates contributions from findings. In Precise map or Paragraph, select a title to follow a node, a line to see the reasoning or a sentence number to read the source. Amber dashes mark qualifications or review issues. Dotted lines show context. Use Browse to find any node, link or paragraph.'),
    el('p','','Full graph starts with the main claim and its branches. Read the arrows toward the point they address. The verb opens the reasoning, a title opens its connections and a sentence number opens the paper. Choose All nodes to reveal the full network. Drag the miniature or select a node by name, then follow the relationship below it. Other links lists cross-links. Select a linked sentence in the paper to find its roles on the map. The margin number opens Paragraph.'),
    el('p','','Start at the main point in the center of Paragraph flow. Select any sentence or its line to see how it relates to that point. Peach marks the current sentence. Open In reading order to check the transitions around it. The paragraph and sentence numbers above return you to the map. Use Follow text to keep the saved review in sync as you scroll, or J and K to step through paragraphs.'),
    el('p','','In 3D, the thesis, contributions and findings appear as connected points in a field of stars. Dashed amber lines mark a qualification or an unresolved step. Select a point and choose Explore to follow its sources. When space is tight, select a star to reveal its label or expand the map. Drag or use the arrow keys to rotate the view. Press / to search or Esc to go back.'),
    el('h3','','Reading and revision'),
    el('p','','Open a numbered figure or table in the text, or use the gallery by Search. Review collects revisions, limits on claims, transitions and source checks. Notes holds your saved excerpts and conversations. Select Continue conversation to restore a discussion.'),
    el('p','',live?.notebook?'Your local reader saves notes, conversations and review marks in the .paper-logic folder beside this paper. The skill can read them again in another chat. Drafts stay in this browser.':'Notes, conversations and review marks stay in this browser. Export a backup to bring them into the local reader or another browser.'),
    el('p','','Select a passage to ask about it or write a note. To mark several passages, choose Highlight beside Figures. Drag across each passage, or select text and tap a color. Undo reverses your last mark. Choose Done to read normally.'),
    el('p','','On wide screens, drag the Ask title bar to move the window. Double-click the bar to reset its position. Dock moves the conversation below the paper. Mini brings it back to the corner.'),
    el('p','','In the question bar, choose Compare and select another sentence in the paper. Sources opens the original passages. Select one to find it in the paper. Back to text returns to your place. If the wording cannot be matched, the reader shows the whole sentence.'),
    el('p','',live&&live.agent!=='host'?'Send shares the question, selected text, up to ten linked sentences, relevant equations, reference titles, argument links and up to four prior turns with your chosen CLI. Selecting a citation or group adds up to eight abbreviated bibliography entries. '+(live.automatic?'When automatic review is on, selecting a paragraph also requests a new reading. ':'Use Reassess to request a new paragraph reading. ')+'A reassessment shares that paragraph, its equations, one neighboring sentence on each side, the title, section, claims and contributions with '+live.name+'. Account usage may apply.':'The analysis is stored in this file. Selecting a passage makes no network request. Copy question prepares a prompt and its sources for your current AI chat.'));
  if(doc.warnings?.length||doc.omissions?.length||r.exhibitNote){
    body.append(fold('Source extraction',d=>{
      d.append(el('p','',(doc.omissions||[]).length+' blocks were excluded from the prose index. The reader restores '+(doc.displays||[]).length+' display equations.'));
      if(r.exhibitNote)d.append(el('p','',r.exhibitNote));
      for(const w of doc.warnings||[])d.append(el('p','attribution',w.replace(' · ',', ')));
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
  const lines=p.sentences.map((s,i)=>String(i+1)+'. '+s.text+equations.filter(e=>e.after===s.id&&!e.inline).map(e=>'\n'+e.tex).join(''));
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
    if(live&&live.agent!=='host')box.append(action((flows.has(p.id)?'Reassess with ':'Analyze this paragraph with ')+(model||live.name),'pen',()=>{if(!inFlight)fetchReading(p.id);else announce('Another review is running.')}));
    box.append(action('Copy paragraph prompt','copy',()=>copyRequest(p)));return;
  }
  if(progress==='error'){
    const code=requestFailures.get(p.id);
    const reason=code===401?'Sign in to '+live.name+' to reassess.':
      code===402?'Could not verify your '+live.name+' plan. No passage sent. Check Settings.':
      code===424?'Update the CLI or Node.js for Apple silicon. The paragraph stayed local.':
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
  if(dialog.open||e.metaKey||e.ctrlKey||e.altKey||e.defaultPrevented||paperComposing(e)||selectionButton.contains(e.target))return;
  if(e.key==='Escape'){
    if(panel==='notes'&&detour&&!chatOpen){e.preventDefault();returnFromSource();return}
    if(chatOpen&&(!panel||discussion.contains(e.target))){e.preventDefault();leaveChat();return}
    if(panel){e.preventDefault();if(panel!=='notes'||!book.closeEditor())closePanel();return}
  }
  if(e.target.closest?.('input,textarea,select,[contenteditable]'))return;
  if(!panel&&state.view==='paragraph'&&(e.key==='j'||e.key==='k')){
    e.preventDefault();shift(e.key==='j'?1:-1);return;
  }
  if(e.key==='/'){e.preventDefault();$('lookup').click()}
  if(e.key==='a'){e.preventDefault();chat.ask()}
  if(e.key==='Escape'){
    const close=document.querySelector('.edge-info:not([hidden]) .close-relation, #precise-map:not([hidden]) .network-info .close-relation');
    if(close){close.click();return}
    if(depth&&stage?.back())return;
    if(depth&&trail.at(-1)?.depth)retreat();
    else if(depth){depth=false;paint(Boolean(state.sid))}
    else if(desk.classList.contains('wide'))$('wide').click();
    else if(state.term!=null)chooseTerm(state.term,'title');
    else retreat();
  }
});
// Resizing Ask can cover the very passage under discussion. Move only the
// visible part that would be lost, and undo that offset until the reader
// scrolls or switches passages.
let paneHeight=0,raised=null;
new ResizeObserver(()=>{
  const resize=readingWidth!==page.clientWidth;
  if(!page.clientWidth||!readingWidth)reflowPlace=null;
  readingWidth=page.clientWidth;
  const pivot=spot||(depth&&spaceSelection?spaceSelection.sid:state.sid);
  const h=page.clientHeight,prior=paneHeight;
  // At high zoom Ask can fill the entire pane. Do not tab through hidden paragraphs.
  page.inert=chatOpen&&h<36;
  paneHeight=h;
  // Comparison mode deliberately leaves the first sentence to find another.
  const browsing=resize||scrollingByHand||chat.pairing();
  if(browsing||raised&&(raised.sid!==pivot||Math.abs(page.scrollTop-raised.top)>1))raised=null;
  if(!browsing&&readingWidth&&h&&pivot&&(raised||chatOpen&&h<prior)){
    const ink=(paper.original?.nodeFor(pivot)||sentEls.get(pivot)).getBoundingClientRect(),frame=page.getBoundingClientRect();
    const y=ink.top-frame.top;
    if(raised||y>=0&&y<prior){
      const start=raised?.start??page.scrollTop;
      const shift=Math.min(y-6,ink.bottom-frame.bottom+6);
      page.scrollTop=Math.max(start,page.scrollTop+shift);
      raised=page.scrollTop>start?{sid:pivot,start,top:page.scrollTop}:null;
    }
  }
  if(resize&&readingWidth&&!paper.original){
    if(reflowPlace?.node.isConnected){
      const box=reflowPlace.node.getBoundingClientRect();
      if(box.height)page.scrollTop+=box.top-page.getBoundingClientRect().top-reflowPlace.y;
    }
    if(trackingSelection&&pivot)reveal(pivot,true);
  }
  schedule();updatePosition();updateSeparator();
}).observe(page);
new ResizeObserver(schedule).observe($('plot'));
new ResizeObserver(()=>analysis.querySelector('.paragraph-sheet')?.fit?.()).observe(analysis);
// Fragments address a saved view locally. They only select IDs and
// phrases already present in the review and never request live inference.
function sceneFromLink(){
  // Only publish the final view. A reload during navigation must not pick
  // up the temporary overview behind a notebook or an author review.
  clearTimeout(locationRetry);locationRetry=0;
  readingFragment=true;
  try{return resolveScene()}
  finally{readingFragment=false}
}
function resolveScene(path=location.hash.slice(1)){
  if(dialog.open)dialog.close();
  const first=bundle.initialView==='galaxy'?'galaxy':'map';
  const frame=path.startsWith('motion/')&&path.match(/\/_frame-(both|camera|car|neither)-(100|[0-9]{1,2})(?:-(camera|object|result))?$/);
  if(frame)path=path.slice(0,frame.index);
  const value=path.startsWith('claim/')&&path.match(/\/_value-([\w-]+)$/);
  if(value)path=path.slice(0,value.index);
  const [mode,id,part,sid,branch]=(path||first).split('/');
  if(mode==='galaxy'&&id==='_node'&&nodes.get(part)?.at.includes(sid)){
    const e=r.edges[branch],star=e&&[e.from,e.to].includes(part)?'link'+branch:null;
    trail=[];navigate({view:'overview',orbit:part,sid,star},{push:false,spatial:true});return true;
  }
  if(mode==='network'){
    const level=sid==='all'?true:sid==='branch'&&nodes.has(branch)?branch:null;
    trail=[];trace(id,part,null,false,'graph',{mode:level});return true;
  }
  if(mode==='precise'){trail=[];trace(id,part,sid!=null?Number(sid):null,false);return true}
  if(mode==='claims'){trail=[];navigate({view:'outline',id:null,sid:null},{push:false,scroll:false});return true}
  if(mode==='paragraph'&&paras.has(id)){
    trail=[];const p=paras.get(id);
    // Shared links always use saved analysis, even in a review-on-click session.
    const equation=sid==='equation'&&owner.get(part)===p?eqs.get(part)?.[Number(branch)-1]:undefined;
    navigate({view:'paragraph',id,point:null,equation,node:nodes.get(sid)?.at.includes(part)?sid:'',sid:owner.get(part)===p?part:flows.get(id)?.main?.[0]||p.sentences[0].id},{push:false});
    document.fonts.ready.then(()=>revealStep(true));
    if(sid==='exhibit'&&owner.get(part)===p){
      const item=exhibitAt(branch,part);
      if(item)displayFigure(item.f,part,item.data,item.hit,item.pair);
    }
    if(sid==='note'&&branch)Promise.all([notebookReady,document.fonts.ready]).then(()=>{
      if(!panel&&!dialog.open&&state.view==='paragraph'&&state.sid===part)book.showSource(branch,part,true);
    });
    return true;
  }
  if(['review','figure','table','ask','citation','gallery','notes','conversations'].includes(mode)){
    trail=[];navigate({view:'overview',id:null,point:null,sid:null},{push:false,scroll:false,spatial:first==='galaxy'});
    if(mode==='review')openAuthor(id,part);
    else if(mode==='notes'||mode==='conversations')book.open(mode==='notes'?'notes':'threads',id,part);
    else if(mode==='ask'){
      restoreQuestionSource(id||'');chat.askPassage(id);
      // A direct question has no earlier reading position to return to.
      const sid=bundle.targets[chat.current()]?.ids[0];
      if(sid&&detour)Object.assign(detour,{sid,focus:page});
    }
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
  const spatial=mode==='galaxy'||mode==='motion';
  const item=spatial||mode==='claim'?claimIndex.get(id):null;
  const next={view:'overview',id:null,point:null,sid:null};
  if(mode==='map'&&id&&guide?.path?.[Number(id)-1]){
    next.step=Number(id)-1;next.sid=guide.path[next.step].sid;
  }
  if(item&&spatial&&part==='_star')next.star=item.id;
  else if(item){
    Object.assign(next,{view:'claim',id:item.id,sid:nodes.get(item.id).at[0]});
    if(!spatial&&part==='_source'){
      const point=branch&&item.links.some(([key])=>key===branch)?branch:null;
      if(nodes.get(point||id).at.includes(sid))Object.assign(next,{point,sid});
    }
    const i=part?item.terms?.findIndex((_,j)=>termName(item,j)===part):-1;
    if(i>=0){
      const t=item.terms[i],at=Number(branch)-1;
      const j=sid&&t.steps[at]?.sid===sid?at:t.steps.findIndex(s=>s.sid===sid);
      next.term=i;next.step=j<0?(mode==='claim'?0:null):j;next.sid=t.steps[Math.max(j,0)].sid;
      if(spatial&&sid==='_clear')next.sid=null;
    }
  }
  if(value&&next.sid){
    const cell=exhibitAt(value[1],next.sid);
    if(cell?.hit)next.cell=measuredCell(cell);
  }
  askForExample=mode==='motion'&&Boolean(guide?.illustration);
  if(askForExample&&frame){
    next.example={camera:['both','camera'].includes(frame[1]),car:['both','car'].includes(frame[1]),time:Number(frame[2])/100};
    next.motionAnchor=frame[3];
  }
  navigate(next,{push:false,scroll:Boolean(next.sid),spatial});
  if(mode==='claim'&&next.term!=null)showInAnalysis(analysis.querySelector('.proof-step[aria-pressed=true]'),45);
  if(next.point)showInAnalysis($('evidence-'+next.point),170);
  return true;
}
window.addEventListener('hashchange',sceneFromLink);
buildPaper();liveButton();updateSeparator();$('overview').setAttribute('aria-pressed','true');
chat.select(activeTarget());const notebookReady=book.start();
const place=book.stored('place',null),resuming=resumePlace(place);
if(!resuming&&!sceneFromLink())paint(false);
// WebKit finishes anchoring text one frame after the local fonts load.
document.fonts.ready.then(()=>{
  const afterFonts=()=>{
    const sid=spot||(depth&&spaceSelection?.sid)||state.sid;
    if(resuming&&!scrollingByHand&&manuscriptView()===place.path){
      const top=place.width===page.clientWidth||place.top===0?place.top:paraEls.get(place.pid).offsetTop+place.offset;
      if(panel)panelScroll=Math.max(0,top);
      if(panel&&spot)reveal(spot,true);
      else page.scrollTop=Math.max(0,top);
      rightPage().scrollTop=place.scroll;
    }else if(sid&&!scrollingByHand)reveal(sid);
    schedule();updatePosition();
    if(live?.original)originalPaper({doc,page,paper,el,btn,icon,request:bridge.request,book,sentences,sentEls,bodyRows,
      ordinal:id=>state.view==='paragraph'?String(owner.get(id).sentences.indexOf(sentences.get(id))+1):
        state.view==='overview'&&state.step!=null?String(state.step+1):'',
      focus:layoutAnchor,
      figures,showFigure:f=>displayFigure(f),position:updatePosition,announce,restore:resuming&&place.original});
  };
  // A background WebView can suspend animation frames indefinitely.
  if(document.hidden)setTimeout(afterFonts,0);
  else requestAnimationFrame(afterFonts);
});
})();
