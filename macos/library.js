'use strict';
const $=id=>document.getElementById(id);
const bridge=window.localLibrary||window.webkit.messageHandlers.library;
const send=(op,fields={})=>bridge.postMessage({...fields,op});
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n};
const labels={codex:'Codex',claude:'Claude Code'};
const auth={connected:'Signed in with your plan',signedOut:'Sign in through the CLI',missing:'CLI not found',other:'Check the billing method',intelOnly:'Update the CLI or Node.js for Apple silicon',unknown:'Could not verify sign-in'};
let cfg,accounts={},agent='codex',preferred=false,busy=false,selection=null,sorted=false;
let opening=null,analysisPlan=null,runs={},adding=false;
let work=null,landing=false,workTimer,visiting=false;
let models={},model='',saving=false;
try{
  const saved=localStorage.getItem('provider');
  if(Object.hasOwn(labels,saved)){agent=saved;preferred=true}
  $('public').checked=localStorage.getItem('arxiv')!=='off';
}catch{}
// A restarted browser library gets a new port. Persist explicit choices with
// the library settings, serializing rapid keyboard changes in their UI order.
let savingChoices=false,choices={};
function saveChoices(changes={}){
  if(cfg?.preview)return;
  Object.assign(choices,changes);
  if(savingChoices||!Object.keys(choices).length)return;
  const pending=choices;choices={};savingChoices=true;
  send('preference',pending);
}
const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const count=(n,name)=>n+' '+name+(n===1?'':'s');
function error(text=''){
  if(!text){
    document.querySelector('.save-error')?.remove();
    for(const id of ['accountNote','error','group-error','detail-error','setup-error']){$(id).hidden=true;$(id).textContent=''}
    return;
  }
  const node=$(dialog.open?'group-error':$('preferences').open?'accountNote':sheet.open?'detail-error':$('library').hidden?'setup-error':'error');
  node.hidden=false;node.textContent=text;
  node.scrollIntoView({block:'nearest'});
}
function settings(){
  hidePanel();
  $('accountNote').hidden=true;
  syncSettings();
  if(!$('preferences').open){
    $('preferences').showModal();
    $('settings-body').scrollTop=0;
  }
  refresh();
}
function refresh(){
  if(saving||cfg?.preview)return;
  $('checking').textContent='Checking local CLIs…';
  $('refresh').disabled=true;
  send('accounts');
}
function drawControls(){
  const status=accounts[agent],name=labels[agent],ready=status==='connected';
  const active=agent==='codex'&&ready;
  const missing=!!model&&!Object.hasOwn(models,model);
  const empty=!Object.keys(models).length;
  for(const id of ['model','runModel']){
    const pick=$(id);
    pick.parentElement.hidden=!active||(id==='runModel'&&!selection?.analyze);
    pick.replaceChildren(new Option('Codex default',''));
    for(const [value,name] of Object.entries(models))pick.add(new Option(name,value));
    if(missing){
      const unavailable=new Option(model+' (unavailable)',model);
      unavailable.disabled=true;pick.add(unavailable);
    }
    pick.value=model;
    pick.disabled=saving||(empty&&!missing);
  }
  $('modelHelp').hidden=!active;
  $('modelHelp').textContent=missing?'Choose an available model or switch to Codex default.':
    empty?'This CLI did not return a model list. Update Codex to choose a specific model.':
    'Used for new analyses and reader questions. Saved readings stay as they are.';
  const analyze=!!selection?.analyze;
  $('analyse').disabled=analyze&&(saving||(active&&missing));
  $('switch').hidden=!analyze||!ready;
  $('switch').textContent=name+' settings';
  $('notice').textContent=selection?'Saved papers open without signing in. New analyses send paper text to '+name+' and use your plan.':
    'You can review the file and choose Codex or Claude Code before analysis.';
  if(cfg?.preview){
    $('notice').textContent='Offline preview. Select a sample or import a saved reading.';
    return;
  }
  const stageNote=$('stageNote');stageNote.hidden=true;
  if(!analyze)return;
  const plan=analysisPlan,{steps=1,sample,check}=plan;
  const run=agent==='codex'&&model?runs[model]:agent;
  const saved=plan.savedStages?.[run];
  const names={codex:'Codex default',claude:'Claude Code'};
  for(const [slug,key] of Object.entries(runs))names[key]=models[slug];
  const keys=Object.keys(plan.savedStages||{}).sort((a,b)=>plan.savedStages[b]-plan.savedStages[a]);
  const choice=$('saved-choice');
  $('saved-reading').hidden=!(plan.extend||plan.key&&keys.length);
  $('read-existing').classList.toggle('primary',!plan.extend);
  $('analyse').classList.toggle('primary',$('saved-reading').hidden||!!plan.extend);
  choice.parentElement.hidden=!!plan.extend||keys.length<2;
  if(!$('saved-reading').hidden){
    const selected=choice.value;
    choice.replaceChildren(...keys.map((key,i)=>new Option((names[key]||'Earlier Codex analysis '+(i+1))+' / '+
      count(plan.savedStages[key],'saved stage'),key)));
    choice.value=selected||(saved?run:keys[0])||'';
    $('saved-heading').textContent=plan.extend?'Your map is ready':
      keys.length===1?count(plan.savedStages[keys[0]],'stage')+' saved on this device':'Saved analyses on this device';
  }
  const label=check?.missing||check?.fragment?'Analyze available text':saved?'Resume analysis':'Analyze paper';
  $('filehint').textContent=(plan.arxiv?'arXiv '+plan.arxiv+'. ':'')+count(plan.paragraphs,'paragraph')+
    (steps>1?' in '+steps+' stages. Each new stage takes one request':'. One request')+
    ', plus one retry if validation fails.'+
    (sample?' The overview uses '+count(sample,'complete paragraph')+'. Detailed readings cover every indexed paragraph.':'')+
    (plan.pdf?' PDF extraction can miss formulas or split paragraphs.':'');
  if(ready&&plan.resume){
    const other=Object.entries(plan.savedStages||{}).filter(([k])=>names[k]).sort((a,b)=>b[1]-a[1])[0];
    stageNote.hidden=false;stageNote.classList.toggle('separate',!saved);
    stageNote.textContent=saved?(steps===1?'One stage':saved+' of '+steps+' stages')+' saved. Valid stages will be reused.':
      'This choice starts a new analysis. '+(other?'Choose '+names[other[0]]+' to reuse '+count(other[1],'saved stage')+'.':
        'Saved stages belong to a different model.');
  }
  $('analyse').textContent=ready?label:status==='missing'?'Set up '+name:
    status==='intelOnly'?'Open Settings':
    status==='signedOut'?'Sign in to '+name:'Check '+name+' account';
  $('notice').textContent=!status?'Checking your '+name+' account…':
    status==='intelOnly'?name+' uses Intel software. Update the CLI or Node.js for Apple silicon, or choose another provider.':
    status==='other'?'Choose a subscription account in '+name+' or select another provider in Settings.':
    !ready?'Connect '+name+' or select another provider in Settings. Your paper stays here.':
    active&&missing?'The selected Codex model is unavailable. Choose another model to continue.':
    'Analysis sends the paper text'+(check?.captions?', including '+count(check.captions,'caption')+
      (check.tables?' and data from '+count(check.tables,'table'):'')+',':'')+' to '+name+' and uses your plan.';
  if(cfg?.libraryTools){
    const full=$('run-full').checked;
    const previous=plan.extend&&cfg.items.find(x=>x.key===plan.key&&x.id===plan.id);
    const reuse=previous&&saved;
    $('run-review').parentElement.hidden=!!reuse;
    $('filehint').textContent=(plan.arxiv?'arXiv '+plan.arxiv+' / ':'')+count(plan.paragraphs,'paragraph')+
      (steps>1&&full?' / '+steps+' stages':' / Argument map')+(sample?' / Overview samples '+sample+' paragraphs':'')+
      (plan.pdf?' / Check PDF extraction below':'');
    $('run-hint').textContent=reuse?
      count(Math.max(0,plan.paragraphs-previous.reviewed),'paragraph')+' remaining. Expect about '+count(steps-saved,'new request')+
      ' if the saved stages pass validation. '+(previous.authorReview?'The saved author review stays available. ':'')+
      'Opening the saved map uses no plan credits.':
      (full?'Open the map first. Paragraph analysis continues in the background.':
      'One map request. Add detailed paragraph analysis later.')+($('run-review').checked?
      ' Review explains weaknesses and suggests how to revise.':'')+' A failed check can require one retry per stage.';
    if(ready)$('analyse').textContent=plan.extend?(saved>1?'Resume paragraph analysis':'Analyze all paragraphs'):
      cfg.fullAnalysis==null?'Choose how to analyze…':full?(saved?'Resume analysis':'Analyze paper'):'Create map';
  }
}
for(const id of ['model','runModel'])$(id).onchange=e=>{
  error();saving=true;
  for(const el of [$('model'),$('runModel'),$('refresh'),$('analyse')])el.disabled=true;
  $('checking').textContent='Saving model…';
  send('model',{model:e.target.value});
};
function drawAccounts(){
  if(cfg?.preview){
    $('service').textContent='Offline preview';
    $('light').hidden=true;
    return;
  }
  const available=accounts[agent]==='connected';
  drawControls();
  $('signin-hint').hidden=available;
  $('service').textContent=available&&agent==='codex'&&model?models[model]||'Check model':
    accounts[agent]?labels[agent]+(available?'':' setup'):'Checking accounts';
  $('light').classList.toggle('ok',available);
  const keepFocus=document.activeElement.name==='provider';
  $('accounts').replaceChildren();
  for(const [key,name] of Object.entries(labels)){
    const status=accounts[key],line=el('label'),radio=el('input'),meta=el('div');
    radio.type='radio';radio.name='provider';radio.value=key;radio.checked=agent===key;
    radio.onchange=()=>{
      agent=key;preferred=true;error();
      try{localStorage.setItem('provider',key)}catch{}
      saveChoices({provider:key});
      drawAccounts();
    };
    meta.append(el('strong','',name),el('span','',auth[status]||'Checking…'));
    line.append(radio,meta);
    if(status&&status!=='connected'){
      const button=el('button',agent===key?'':'plain',status==='signedOut'?'Sign in via CLI':'Setup guide');
      button.onclick=e=>{
        e.preventDefault();
        if(status==='signedOut'){
          $('checking').textContent='Complete sign-in in your browser.';
          button.disabled=true;send('login',{agent:key});
        }else send('guide',{agent:key});
      };
      line.append(button);
    }
    $('accounts').append(line);
  }
  if(keepFocus)$('accounts').querySelector(':checked')?.focus();
}
function row(parent,title,detail,action,label){
  const button=el('button','row'),body=el('div','fill');
  body.append(el('strong','',title),el('span','meta',detail));
  if(label)button.append(body,el('span',label==='Download PDF'?'result-action download':'result-action',label));
  else button.append(el('i','ph ph-page'),body,el('i','ph ph-next'));
  button.onclick=action;
  parent.append(button);
}
// A paper has one notebook, regardless of how many collections it belongs to.
let scope='all',detail='',managing=false,manageAll=false,editing=false,changing=null,returnState=null;
const narrow=matchMedia('(max-width:734px)'),small=matchMedia('(max-width:1059px)');
// WebKit can deliver a library response before an existing media query gets its resize event.
const needsSheet=()=>matchMedia(small.media).matches;
const sheet=$('side-sheet'),dialog=$('collection-form');
const groupBy=id=>cfg.collections.find(g=>g.id===id);
const groupsFor=id=>cfg.collections.filter(g=>g.papers.includes(id));
const dateLabel=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',year:'numeric'});
const byName=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'});
const hasNotes=x=>x.notes>0||x.highlights>0;
const recent=x=>x.ready&&x.key===cfg.resume?.key&&x.id===cfg.resume?.source_id;
const keyName=x=>x.key==='.'?'Library root':x.folderLabel||x.key.split('/').pop();
const processing=x=>work?.active&&x.id===work.id&&(!work.key||work.key===x.key);
function metadata(x){
  if(processing(x))return 'Analyzing / View progress';
  if(!x.ready)return x.started?'Resume analysis':'Review import';
  if(x.notes===null)return 'Check notebook';
  return [x.warnings&&count(x.warnings,'citation')+' to check',x.notes&&count(x.notes,'note'),x.highlights&&count(x.highlights,'highlight')].filter(Boolean).join(', ');
}
function paperButton(parent,x,groups){
  const line=el('div','entry'),button=el('button','row'),body=el('span','fill');
  const meta=el('span','meta'),fields=[x.edition||!x.ready&&(x.origin||keyName(x)),x.modified&&dateLabel.format(x.modified)];
  if(recent(x)&&!managing)meta.append(el('span','resume','Continue reading'));
  if(cfg.collections.length&&!cfg.collectionError){
    const names=groups.filter(g=>g.id!==scope).map(g=>g.name);
    fields.push(names.length?names.slice(0,2).join(', ')+(names.length>2?' +'+(names.length-2):''):!groups.length&&'Unfiled');
  }
  fields.push(metadata(x));
  for(const value of fields.filter(Boolean))meta.append(el('span','',value));
  const label=x.edition?x.title+' / '+x.edition:x.title;
  if(managing){
    if(x.copies>1)meta.append(el('span','','All '+x.copies+' copies'));
    const check=membership(groupBy(scope),x),hit=el('label');
    check.setAttribute('aria-label','Include '+label+(x.copies>1?', all '+x.copies+' copies':''));
    hit.append(check);line.append(hit);
  }
  button.onclick=()=>openItem(x);
  body.append(el('strong','',x.title),meta);button.append(body);
  const more=el('button','plain details');
  more.append(el('span','','Details'),el('i','ph ph-next'));
  more.setAttribute('aria-label','Details and collections for '+label);
  more.title='Details and collections';
  more.setAttribute('aria-controls','details');
  more.setAttribute('aria-expanded',String(x.key===detail));
  more.onclick=()=>showDetails(x);
  line.dataset.paper=x.id;line.dataset.key=x.key;
  line.append(button,more);
  if(manageAll){
    const remove=el('button','plain remove-paper','Delete…');
    remove.setAttribute('aria-label','Delete '+label);remove.setAttribute('aria-haspopup','dialog');
    remove.disabled=processing(x);remove.onclick=()=>confirmTrash(x);line.append(remove);
  }
  parent.append(line);
}
function savedMatches(query){
  if(!query)return [];
  const saved=cfg.items.filter(x=>x.ready);
  const exact=saved.filter(x=>normalize(x.title)===query);
  // A folder is a useful search hint, never an identity for a full paper.
  return exact.length?exact:saved.filter(x=>normalize(x.arxiv||'')===query||
    (query.length>=3&&normalize(x.title.split(/\s*[:：—–]\s*|\s+-\s+/,1)[0])===query));
}
function openItem(x,view,note=view?.split('/').at(-1),secondary=false){
  remember(x.key,detail?x.key:'',note,secondary);
  if(sheet.open)hidePanel();
  if(work?.active){
    if(!x.ready)return showWork();
    return visitSaved(x,view);
  }
  read({key:x.key,id:x.id,...(view?{view}:{})});
}
addEventListener('pagehide',()=>{
  const data=document.activeElement?.closest('[data-paper]')?.dataset;
  if(!busy&&!selection&&cfg?.state==='configured')remember(data?.key,detail,data?.note,document.activeElement?.matches('.result .plain'));
});
function remember(key,selectedDetail=detail,note,secondary=false){
  if(!cfg?.folder)return;
  const line=key&&entry(key,lookup?note:null),rail=$('shelves').scrollTop;
  returnState={landing,scope,query:$('title').value,detail:selectedDetail,sorted,scroll:scrollY,rail,key,managing,note,offset:lookup?.offset};
  if(line){
    returnState.top=line.getBoundingClientRect().top;
    if(!lookup&&!sorted&&!returnState.query)
      returnState.rank=Array.prototype.indexOf.call($('papers').children,line);
  }
  if(scope==='notes'){
    returnState.ink=$('note-type').value;
    returnState.noteGroup=$('note-group').value;
    returnState.conversations=$('chats').checked;
  }
  if(secondary)returnState.secondary=true;
  try{sessionStorage.setItem('library:'+cfg.folder,JSON.stringify(returnState))}catch{}
}
function restore(){
  const state=returnState||{};
  scope=state.scope||'all';sorted=!!state.sorted;managing=!!state.managing;
  detail=needsSheet()?'':state.detail??cfg.items.find(recent)?.key??cfg.items[0]?.key??'';editing=false;
  $('title').value=state.query||'';
  $('note-type').value=state.ink||'';
  $('missing-group').hidden=true;
  $('chats').checked=scope==='notes'&&state.conversations===true;
  render(state);
  if(!lookup)focusPaper(state);
  $('shelves').scrollTop=state.rail||0;
  revealScope();
}
function revealScope(){
  const nav=sheet.contains($('shelves'))?sheet:$('shelves'),current=nav.querySelector('[aria-current]');
  if(!current||!nav.offsetHeight)return;
  const item=current.getBoundingClientRect(),box=nav.getBoundingClientRect();
  if(item.top<box.top||item.bottom>box.bottom)
    nav.scrollTop+=item.top-box.top-(box.height-item.height)/2;
}
function focusPaper(state){
  // The list is mounted. Deferring this can steal focus from a new search.
  if(!state?.key||busy)return;
  const line=entry(state.key,state.scope==='notes'&&state.query?.trim()?state.note:null);
  if(!line){
    if(state.scope==='notes'&&state.note&&lookup)$('title').focus();
    return;
  }
  scrollTo(0,state.scroll||0);
  const button=state.secondary&&line.querySelector('.result .plain')||line.querySelector('.row');
  button.focus({preventScroll:true});
  function place(){
    if(Number.isFinite(state.top)&&state.top>=0&&state.top+button.offsetHeight<=innerHeight)
      scrollBy(0,line.getBoundingClientRect().top-state.top);
    button.scrollIntoView({block:'nearest'});
  }
  place();
  if(document.fonts.status==='loading'||$('papers').classList.contains('large')){
    // Long titles can gain a line when the local fonts arrive. Never
    // undo a scroll, tap or key press made while the page was settling.
    const stop=new AbortController(),{signal}=stop;
    for(const type of ['wheel','pointerdown','touchstart','keydown'])
      addEventListener(type,()=>stop.abort(),{signal,passive:true,capture:true});
    document.fonts.ready.then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(!signal.aborted&&document.activeElement===button){place();revealScope()}
      stop.abort();
    })));
  }
}
function entry(key,note){
  if(key)return [...$('papers').children].find(n=>n.dataset.key===key&&(!note||n.dataset.note===note));
}
function hidePanel(){
  const child=sheet.firstElementChild;
  if(!child)return;
  const nav=child===$('shelves');
  (nav?$('shelf-slot'):$('details-slot')).append(child);
  if(sheet.open)sheet.close();
  if(!nav&&needsSheet())hideDetails();
}
function panel(node){
  if(sheet.firstElementChild!==node){
    hidePanel();sheet.append(node);
  }
  sheet.setAttribute('aria-label',node===$('shelves')?'Library collections':'Paper details');
  if(!sheet.open)sheet.showModal();
}
function hideDetails(restore=true){
  const line=entry(detail);
  detail='';editing=false;$('details').hidden=true;
  line?.querySelector('.details')?.setAttribute('aria-expanded','false');
  document.body.classList.remove('inspecting');
  if(sheet.firstElementChild===$('details'))hidePanel();
  if(restore){
    const next=line?.querySelector('.details')||(!$('membership').hidden?$('manage'):$('title'));
    next.focus({preventScroll:true});
    next.scrollIntoView({block:'nearest'});
  }
}
function showDetails(x,focus=true){
  if(detail!==x.key)editing=false;
  entry(detail)?.querySelector('.details').setAttribute('aria-expanded','false');
  detail=x.key;entry(detail)?.querySelector('.details').setAttribute('aria-expanded','true');
  document.body.classList.add('inspecting');
  $('details').hidden=false;
  $('detail-title').textContent=x.title;
  $('detail-meta').textContent=[x.arxiv&&'arXiv '+x.arxiv,metadata(x),
    x.modified&&'Updated '+dateLabel.format(x.modified),x.edition||x.origin||keyName(x)!==x.title&&keyName(x)].filter(Boolean).join(' / ');
  $('open-paper').textContent=recent(x)?'Continue reading':x.ready?'Open paper':metadata(x);
  $('open-paper').onclick=()=>openItem(x);
  $('delete-paper').hidden=!cfg.libraryTools;
  $('delete-paper').disabled=processing(x);
  $('delete-paper').title=processing(x)?'Wait for analysis to finish or cancel it first.':'Move this copy to Trash';
  $('delete-paper').onclick=()=>confirmTrash(x);
  $('review').hidden=!x.ready||cfg.libraryTools&&x.authorReview===false;
  $('review').onclick=()=>openItem(x,'review');
  $('finish-paper').hidden=!x.mapOnly||!cfg.libraryTools;
  $('finish-paper').onclick=()=>extendPaper(x);
  $('organize').hidden=!cfg.collections.length||!!cfg.collectionError;
  $('copy-hint').hidden=!(x.copies>1);
  $('organize').textContent=editing?'Done':'Edit';
  $('organize').onclick=()=>{
    editing=!editing;
    if(!editing&&!entry(detail))hideDetails();
    else showDetails(x,false);
  };
  $('create-for-paper').onclick=()=>editGroup(null,x.id);
  $('create-for-paper').hidden=!!cfg.collectionError||(!editing&&!!cfg.collections.length);
  const box=$('memberships');
  box.replaceChildren();
  if(editing){
    for(const g of cfg.collections){
      const label=el('label');
      label.append(membership(g,x),el('span','',g.name));box.append(label);
    }
  }else{
    for(const g of groupsFor(x.id)){
      const jump=el('button','member',g.name);jump.onclick=()=>chooseScope(g.id);box.append(jump);
    }
    if(!box.childElementCount)box.append(el('p','',cfg.collectionError?'Collections unavailable.':'Unfiled'));
  }
  const note=x.latest;
  $('latest').hidden=!x.ready||!note;
  if(x.ready&&note){
    const title=note.title?.trim()||'';
    const snippet=(note.text||'').trim().replace(/^From the saved review\r?\n\s*/,'');
    $('latest-heading').textContent=note.text?'Latest note':'Latest highlight';
    $('all-notes').onclick=()=>openItem(x,'notes');
    formatExcerpt($('note-title'),title);
    $('note-title').hidden=!title;
    $('quote').dataset.color=note.color||'';
    formatExcerpt($('quote'),note.quote||'');
    $('quote').parentElement.hidden=!note.quote;
    formatExcerpt($('comment'),snippet);
    $('comment').hidden=!snippet;
    $('source').hidden=!note.sid;
    $('source').firstChild.textContent=note.exhibit?'Open source ':'Read passage ';
    $('source').onclick=()=>openItem(x,note.sid+'/note/'+note.id);
    $('show-note').textContent=note.text?'View note':'View highlight';
    $('show-note').onclick=()=>openItem(x,'notes/'+note.id);
  }
  if(needsSheet())panel($('details'));
  if(focus){
    $('details').scrollTop=sheet.scrollTop=0;
    $('detail-title').focus({preventScroll:true});
  }
}
// Most library entries are plain text. Load the reader's local math renderer
// only for a quoted equation, and keep the source visible on any failure.
let mathReady;
async function formatExcerpt(quote,text,term=''){
  quote.textContent=text;
  const tokens=[...text.matchAll(/(?<!\\)\$\$((?:\\.|[^$\\])+?)\$\$|(?<!\\)\$((?:\\.|[^$\\])+?)\$(?!\d)|\\\(([\s\S]*?)\\\)|\\\[([\s\S]+?)\\\]/g)];
  const start=term?text.indexOf(term):-1,end=start<0?-1:start+term.length;
  if(!tokens.length&&start<0)return;
  if(tokens.length){
    mathReady??=new Promise(done=>{
      const script=el('script');script.src='katex.min.js';
      script.onload=script.onerror=done;document.head.append(script);
    });
    await mathReady;
    if(quote.textContent!==text||!window.katex)return;
  }
  const content=document.createDocumentFragment();
  let offset=0;
  function words(stop){
    const a=Math.max(offset,start),b=Math.min(stop,end);
    if(a<b)content.append(text.slice(offset,a),el('mark','',text.slice(a,b)),text.slice(b,stop));
    else content.append(text.slice(offset,stop));
  }
  for(const m of tokens){
    if(m[2]&&/^\d[\s\S]*\s$/.test(m[2]))continue;
    const span=el('span');
    try{
      window.katex.render(m[1]??m[2]??m[3]??m[4],span,{output:'mathml',trust:false,strict:'ignore',maxSize:10,maxExpand:300});
      for(const op of span.querySelectorAll('mover[accent="true"] > mo:not([stretchy])'))
        if(op.textContent==='^')op.setAttribute('stretchy','false');
    }
    catch{span.textContent=m[0]}
    words(m.index);offset=m.index+m[0].length;
    if(m.index<end&&start<offset){
      const mark=el('mark');mark.append(span);content.append(mark);
    }else content.append(span);
  }
  words(text.length);quote.replaceChildren(content);
}
function membership(group,x){
  const check=el('input');
  check.type='checkbox';check.checked=group.papers.includes(x.id);
  check.dataset.group=group.id;check.dataset.source=x.id;
  check.onchange=()=>{
    const add=check.checked;
    if(busy||changing&&!changing.check){check.checked=!add;return}
    for(const input of document.querySelectorAll('input[data-group]'))
      if(input.dataset.source===x.id&&input.dataset.group===group.id)input.checked=add;
    changeGroup({action:add?'add':'remove',collection:group.id,source:x.id},check);
  };
  return check;
}
function chooseScope(id,query=''){
  scope=id;managing=manageAll=false;$('paper-status').hidden=true;
  const nav=narrow.matches;
  hidePanel();error();$('title').value=query;
  render(query?{focus:true}:undefined);scrollTo(0,0);
  if(query){$('title').focus();return}
  (nav?$('open-shelves'):[...$('shelves').querySelectorAll('[aria-current]')][0]||$('shelf')).focus();
}
function shelf(parent,id,label,n,icon){
  const b=el('button','scope');
  b.dataset.scope=id;
  if(icon)b.append(el('i','ph ph-'+icon));
  b.append(el('span','fill',label),el('span','',String(n)));
  if(scope===id)b.setAttribute('aria-current','true');
  b.onclick=e=>{
    const term=$('title').value.trim();
    // Keep a title query for local notebook search. Never carry private note text back to public lookup.
    chooseScope(id,id==='notes'&&term.length<=256?term:'');
    if(e.detail===0&&!narrow.matches&&document.activeElement!==$('title'))focusResults();
  };
  parent.append(b);
}
function focusResults(){
  const row=$('papers').querySelector('button.row,.restore-paper');
  (scope==='notes'?$('note-type'):groupBy(scope)?$('manage'):row||$('title')).focus();
}
$('skip-shelves').onclick=focusResults;
// This shelf uses only the local notebook command, even when arXiv is enabled.
let lookup,timer,sequence=0;
for(const key of ['chats','note-type','note-group'])$(key).onchange=()=>{$('missing-group').hidden=true;render()};
function noteScope(local,state){
  const panel=$('note-scope'),group=$('note-group'),type=$('note-type'),chats=$('chats');
  panel.hidden=!local;
  if(!local){
    chats.checked=false;type.value=group.value='';$('missing-group').hidden=true;
    return;
  }
  if(type.selectedIndex<0)type.value='';
  if(type.value)chats.checked=false;
  chats.parentElement.hidden=Boolean(type.value);
  const wanted=state?.noteGroup??group.value;
  const options=cfg.collections;
  group.parentElement.hidden=!options.length;
  if(group.length!==options.length+1||options.some((g,i)=>group[i+1].value!==g.id||group[i+1].text!==g.name)){
    group.replaceChildren(new Option('All collections',''),...options.map(g=>new Option(g.name,g.id)));
  }
  const selected=groupBy(wanted);
  group.value=selected?.id||'';group.title=selected?.name||'All collections';
  if(wanted&&!selected)$('missing-group').hidden=false;
  return selected;
}
function startNotes(query,offset=0,state){
  clearTimeout(timer);
  const token=++sequence;
  const conversations=$('chats').checked;
  const ink=$('note-type').value,collection=$('note-group').value;
  lookup={query,offset,token,state,conversations,ink,collection};
  $('papers').classList.remove('large');
  $('papers').replaceChildren();
  $('empty').hidden=$('sort').hidden=$('note-pages').hidden=$('note-first').hidden=true;
  $('total').textContent='';
  $('note-status').hidden=false;
  $('note-status').textContent=conversations?'Searching notes, highlights and conversations…':'Searching saved notes and highlights…';
  if(detail)hideDetails(false);
  const request=()=>{timer=null;send('findNotes',{query,offset,token,conversations,ink,collection})};
  if(state)request();
  else timer=setTimeout(request,350);
}
function showMatches(data){
  if(!lookup||data.token!==lookup.token||scope!=='notes')return;
  const {state,query,ink}=lookup;
  const {total,offset,limit,matches,skipped}=data;
  const status=$('note-status');
  if(data.message){status.textContent=data.message;lookup.failed=true;return}
  if(offset&&(offset>=total||state?.note&&!matches.some(x=>x.key===state.key&&x.id===state.note)))
    return startNotes(query,0,state);
  const results=total?total+(total===1?' match':' matches'):'No matches';
  status.textContent=(total>limit?(offset+1)+'–'+(offset+matches.length)+' of ':'')+
    (ink&&!query?(total?count(total,'highlight'):'No highlights')+'.':
      results+(ink?' in highlights.':lookup.conversations?' in notes, highlights and conversations.':' in saved notes and highlights.'))+
    (skipped?' Could not read '+count(skipped,'notebook')+'.':'');
  const rows=document.createDocumentFragment();
  for(const hit of matches){
    const x=cfg.items.find(x=>x.key===hit.key&&x.id===hit.source);
    if(!x?.ready)continue;
    const chat=hit.kind==='conversation',mark=hit.kind==='highlight';
    const color={gold:'Yellow',sage:'Green',sky:'Blue',lilac:'Purple',orange:'Orange',rose:'Rose',teal:'Teal',slate:'Slate'}[hit.color];
    const name=color?color+(mark?' highlight':' highlight with note'):
      chat?(hit.field==='question'?'Question':hit.field==='selection'?'Discussed passage':'Answer'):mark?'Highlight':
      hit.field==='quote'?'Quoted in a note':hit.field==='review'?'Review saved with note':'Note';
    const line=el('div','entry result'),button=el('button','row'),text=el('span','passage');
    const meta=el('span','meta'),source=el('span','origin');
    const title=x.title+(x.edition?' / '+x.edition:'');
    const primary=chat?'Open conversation':hit.exhibit?'Open source':'Read passage';
    source.append(el('span','resume',primary),el('span','',title));
    line.dataset.key=x.key;line.dataset.paper=x.id;line.dataset.note=hit.id;
    const match=hit.occurrence;
    const where=(hit.paragraph?'¶'+hit.paragraph+', sentence '+hit.sentence:hit.sid.toUpperCase())+
      (match?' / Match '+match.index+' of '+match.total:'');
    for(const label of [name,hit.label,where,dateLabel.format(hit.updated)])if(label)meta.append(el('span','',label));
    text.dataset.color=hit.color||'';formatExcerpt(text,hit.snippet,hit.match||query);
    button.append(meta,text,source);
    button.onclick=()=>openItem(x,chat?'conversations/'+hit.thread+'/'+hit.id:hit.sid+'/note/'+hit.id);
    const more=el('button','plain',chat?(hit.exhibit?'Open source':'Read passage'):mark?'View highlight':'View note');
    more.setAttribute('aria-label',more.textContent+' in '+[title,hit.label,where,hit.snippet.slice(0,72)].filter(Boolean).join(', '));
    more.onclick=()=>openItem(x,chat?hit.sid+'/note/'+hit.id:'notes/'+hit.id,hit.id,true);
    line.append(button,more);rows.append(line);
  }
  $('papers').replaceChildren(rows);
  for(const nav of [$('note-first'),$('note-pages')]){
    nav.replaceChildren();nav.hidden=total<=limit;
    if(nav.hidden)continue;
    for(const [label,next] of [['Previous',offset-limit],['Next',offset+limit]]){
      const b=el('button','',label);b.disabled=next<0||next>=total;
      b.onclick=()=>{scrollTo(0,0);startNotes(query,next,{focus:true})};
      nav.append(b);
    }
  }
  if(state?.focus)$('papers').querySelector('.row')?.focus();
  else focusPaper(state);
}
function render(state){
  if(cfg?.state!=='configured')return;
  clearTimeout(timer);timer=null;lookup=null;
  const trashed=scope==='trash'&&cfg.libraryTools;
  if(scope!=='all'||!cfg.items.length)manageAll=false;
  const local=scope==='notes',term=$('title').value.trim();
  const within=noteScope(local,state),ink=local&&$('note-type').value;
  const query=local?'':normalize(term),saved=savedMatches(query),publicSearch=!local&&$('public').checked;
  const group=groupBy(scope),items=cfg.items,trash=cfg.trash||[];
  const full=!landing&&!!(items.length||cfg.collections.length||cfg.collectionError||trash.length||trashed);
  const hasScope=group||trashed||['all','notes','unfiled'].includes(scope);
  if(!hasScope||cfg.collectionError&&scope==='unfiled')scope='all';
  if(!group)managing=false;
  const membership=new Map(),titles=new Map(),copies=new Map(),keys=new Set(items.map(x=>x.key));
  for(const x of items){
    membership.set(x.id,[]);
    copies.set(x.id,(copies.get(x.id)||0)+1);
    const title=normalize(x.title);
    if(!titles.has(title))titles.set(title,[]);
    titles.get(title).push(x);
    const leaf=x.key.split('/').pop();
    x.folderLabel=keys.has(leaf)?x.key:leaf;
    x.edition='';
  }
  for(const editions of titles.values())if(editions.length>1){
    const origins=new Map();
    for(const x of editions)origins.set(x.origin,(origins.get(x.origin)||0)+1);
    for(const x of editions){
      const folder=keyName(x);
      if(x.origin&&origins.get(x.origin)===1)x.edition=x.origin;
      else if(folder===x.title)x.edition=x.origin||'';
      else if(folder.startsWith(x.title+' ')&&/^[a-f0-9]{8,16}$/.test(folder.slice(x.title.length+1)))
        x.edition='Folder …'+folder.slice(x.title.length+1);
      else x.edition=folder;
    }
  }
  // Collections are shared by edition. The library lists each copy because
  // two folders can contain the same text with different notebooks.
  for(const x of items)x.copies=copies.get(x.id);
  const totals=new Map();
  for(const g of cfg.collections){
    let n=0;
    for(const id of g.papers){if(membership.has(id)){membership.get(id).push(g);n+=copies.get(id)}}
    totals.set(g.id,n);
  }
  const unfiled=x=>!membership.get(x.id).length;
  const inNotes=x=>hasNotes(x)&&(!within||membership.get(x.id).includes(within));
  const filter=managing?()=>true:group?x=>membership.get(x.id).includes(group):local?inNotes:scope==='unfiled'?unfiled:()=>true;
  const found=(trashed?trash:items).filter(x=>!query||[x.title,keyName(x),x.origin,x.arxiv].some(s=>s&&normalize(s).includes(query)));
  if(sorted)found.sort((a,b)=>a.title.localeCompare(b.title));
  else if(trashed)found.sort((a,b)=>b.trashed-a.trashed);
  else if(!query&&!managing&&scope==='all'&&cfg.resume&&!state?.key){
    const index=found.findIndex(recent);
    if(index>0)found.unshift(found.splice(index,1)[0]);
  }
  const matches=found.filter(filter),outside=query?found.filter(x=>!filter(x)):[];
  // The user is returning from one reading. Even a newly edited note can
  // change its modification time. Restore its place before moving focus.
  if(!sorted&&!query&&state?.key&&Number.isInteger(state.rank)&&state.rank>=0){
    const i=matches.findIndex(x=>x.key===state.key);
    if(i>=0&&i!==state.rank)matches.splice(state.rank,0,...matches.splice(i,1));
  }
  document.body.classList.toggle('catalogue',full);
  const home=$(full?'search-slot':'search-home');
  if($('compose').parentElement!==home)home.append($('compose'));
  const include=$('chats').checked;
  $('title').placeholder=trashed?'Search Trash':ink?'Find in highlights':include?'Notes and chats':local?'Find in notes':full?'Search saved papers':'Paper title or arXiv ID';
  $('title').setAttribute('aria-label',trashed?'Search Trash':include?'Search notes, highlights and conversations':local?'Search saved notes and highlights':'Paper title or arXiv ID');
  if(local)$('title').maxLength=256;
  else $('title').removeAttribute('maxlength');
  $('first').hidden=full||busy||!!selection;
  $('sample').hidden=full||!!query;
  $('submit').hidden=trashed||!!(full&&cfg.libraryTools&&!term);
  $('submit').disabled=trashed||!term&&!publicSearch;
  $('submit').firstChild.data=local?'Search notes ':saved.length===1?'Open saved paper ':saved.length?'Choose edition ':publicSearch?'Find on arXiv ':'Find locally ';
  $('submit').title=local?'Search notes and highlights on this computer':!saved.length&&publicSearch?
    (term?'Send this search to arXiv':'Search arXiv by title, keywords, ID or link'):'Search your local library';
  $('submit').lastElementChild.hidden=local||!!cfg.libraryTools;
  const heading=group?.name||({all:cfg.libraryTools?'All Papers':'All papers',notes:'With notes',unfiled:'Unfiled',trash:'Trash'})[scope];
  $('open-shelves').firstElementChild.textContent=heading;
  $('open-shelves').title=heading;
  $('open-shelves').setAttribute('aria-label',heading+'. Show collections');
  $('shelf').textContent=heading;
  $('total').textContent=group?'':String(matches.length);
  $('edit-group').hidden=$('membership').hidden=$('manage').hidden=!group;
  $('manage-all').hidden=!cfg.libraryTools||scope!=='all'||!items.length;
  $('manage-all').textContent=manageAll?'Done':'Manage papers';
  $('manage-all').setAttribute('aria-pressed',String(manageAll));
  $('list-heading').classList.toggle('organizing',managing);
  const sortPlace=group?$('membership'):$('list-heading');
  if($('sort').parentNode!==sortPlace)sortPlace.append($('sort'));
  if(group){
    $('membership-hint').textContent=managing?'Check to add. Changes save automatically.':
      query?'Showing '+matches.length+' of '+count(totals.get(group.id),'paper'):count(totals.get(group.id),'paper')+' in this collection';
    $('manage').textContent=managing?'Done':'Manage papers';
  }
  $('sort').hidden=matches.length+outside.length<2;
  $('sort').firstChild.data=sorted?'A to Z ':'Recently updated ';
  $('sort').title=sorted?'Sort by recent changes':'Sort by title';
  const nav=$('scopes'),groups=$('groups');
  nav.replaceChildren();groups.replaceChildren();
  shelf(nav,'all','All papers',items.length,'book');
  shelf(nav,'notes','With notes',items.filter(hasNotes).length,'pen');
  if(!cfg.collectionError)shelf(nav,'unfiled','Unfiled',items.filter(unfiled).length,'page');
  if(cfg.libraryTools)shelf(nav,'trash','Trash',trash.length,'trash');
  for(const g of cfg.collections)shelf(groups,g.id,g.name,totals.get(g.id));
  $('collection-notice').hidden=$('group-warning').hidden=!cfg.collectionError;
  $('group-warning').textContent=cfg.collectionError||'';
  $('create').disabled=!!cfg.collectionError;
  if(!cfg.collections.length&&!cfg.collectionError){
    const add=el('button','plain','New collection');add.onclick=()=>editGroup();groups.append(add);
  }
  $('note-pages').hidden=$('note-first').hidden=true;
  $('note-status').hidden=!local||!matches.length;
  $('note-status').textContent=include?'Search saved notes and conversations on this computer.':'Search notes and highlights on this computer.';
  if(local&&(term||ink)){
    startNotes(term,state?.offset,state);stage();return;
  }
  $('empty').hidden=!!(matches.length+outside.length)||!full&&!query;
  $('empty').textContent=query?'No matching titles here.':managing?'Add a paper to your library first.':group?'Choose Manage papers to add a paper from your library.':
    include?'Enter words from a saved question or answer.':scope==='notes'?'Select text in a paper to highlight it or add a note.':scope==='unfiled'?'All your papers are in collections.':'Add a paper to begin.';
  if(trashed){
    hideDetails(false);
    $('empty').textContent=query?'No matches in Trash.':'Trash is empty.';
    $('papers').replaceChildren(...matches.map(trashRow));
    $('papers').classList.toggle('large',matches.length>=40);
    stage();return;
  }
  if(query&&term.length<=256&&items.some(x=>x.ready)){
    const chats=!items.some(hasNotes);
    const button=el('button','plain',chats?'Search saved conversations':'Search saved notes');
    button.type='button';button.onclick=()=>{$('chats').checked=chats;chooseScope('notes',term)};
    if($('empty').hidden){$('note-status').hidden=false;$('note-status').replaceChildren(button)}
    else $('empty').append(' ',button);
  }
  const rows=document.createDocumentFragment();
  for(const x of matches)paperButton(rows,x,membership.get(x.id));
  if(outside.length)rows.append(el('h3','elsewhere','Elsewhere in your library'));
  for(const x of outside)paperButton(rows,x,membership.get(x.id));
  $('papers').classList.toggle('large',!managing&&found.length>=40);
  $('papers').replaceChildren(rows);
  const active=matches.find(x=>x.key===detail)||outside.find(x=>x.key===detail)||
    (state?.keepEditor&&items.find(x=>x.key===detail));
  if(landing)drawRecent(found,term);
  if(active&&!landing)showDetails(active,false);
  else if(detail||!$('details').hidden)hideDetails(false);
  stage();
}
function stage(){
  const task=adding||!!selection||!$('choices').hidden;
  $('add-paper').hidden=!adding||busy;
  $('online').hidden=!$('public').checked;
  $('search-off').hidden=!$('online').hidden;
  $('first').hidden=task||busy||document.body.classList.contains('catalogue');
  $('library-title').hidden=!$('first').hidden;
  $('list').hidden=task||busy||landing;
  $('recent').hidden=!landing||task||busy;
  $('shelf-link').hidden=!cfg?.libraryTools||!landing&&!task&&!busy;
  $('task-switch').hidden=!work||work.visible;
  $('home-button').disabled=busy&&!work?.visible;
  $('shelf-link').disabled=busy&&!work?.visible;
  document.body.classList.toggle('landing',landing&&!task&&!busy);
  document.body.classList.toggle('reading-work',!!work?.visible);
  $('selection').hidden=!selection||busy;
  $('back-library').hidden=!task||busy;
  const archive=!$('choices').hidden&&!$('archive-hint').hidden;
  $('compose').hidden=adding||!!selection||busy||archive;
  $('notice').hidden=adding||busy||archive||!selection&&document.body.classList.contains('catalogue');
  document.body.classList.toggle('task',busy||task);
}
function editGroup(group=null,source=''){
  if(changing||cfg.collectionError)return;
  const name=$('group-name');
  name.value=group?.name||'';
  name.hidden=name.labels[0].hidden=false;name.required=true;
  $('group-heading').textContent=group?'Edit collection':'New collection';
  $('group-error').hidden=true;
  $('group-info').textContent=source?'This paper will be included. Its notes stay with it.':'A paper can belong to more than one collection.';
  $('save-group').textContent=group?'Save':'Create';
  const cleanName=()=>name.value.trim().replace(/\s+/g,' ').normalize('NFC');
  name.oninput=()=>{
    const length=Array.from(cleanName()).length;
    $('group-length').textContent=length+' of 80 characters';
    $('group-length').hidden=length<64;
    $('save-group').disabled=length<1||length>80;
    $('group-error').hidden=true;
  };
  name.oninput();
  $('delete-group').hidden=!group;
  $('delete-group').onclick=()=>{
    $('group-heading').textContent='Delete this collection?';
    name.hidden=name.labels[0].hidden=true;name.required=false;
    $('group-length').hidden=true;$('save-group').disabled=false;
    $('group-info').textContent='“'+group.name+'” will disappear from the list. All papers and notes will stay in your library.';
    $('save-group').textContent='Delete collection';
    $('delete-group').hidden=$('group-error').hidden=true;
    $('cancel-group').focus();
  };
  $('group-form').onsubmit=e=>{
    e.preventDefault();
    const fields=group?{action:name.hidden?'delete':'rename',collection:group.id,originalName:group.name}:
      {action:'create',...(source?{source}:{})};
    if(!name.hidden)fields.name=cleanName();
    changeGroup(fields);
  };
  dialog.showModal();name.select();
}
$('manage-all').onclick=()=>{
  hideDetails(false);manageAll=!manageAll;render();
};
function confirmTrash(x){
  if(changing||busy||processing(x))return;
  const prompt=$('trash-confirm');
  $('trash-title').textContent=x.title+(x.copies>1?' / '+x.key:'');
  $('trash-cancel').onclick=()=>prompt.close();
  $('trash-accept').onclick=()=>{prompt.close();changePaper(x,'move')};
  prompt.showModal();
}
function trashRow(x){
  const line=el('div','entry'),body=el('div','row trashed'),restore=el('button','restore-paper','Restore');
  const deleted=el('span','meta','Moved to Trash '+dateLabel.format(x.trashed)+' / '+x.key);
  line.dataset.paper=x.id;line.dataset.key=x.key;
  restore.setAttribute('aria-label','Restore '+x.title+' from '+x.key);
  restore.onclick=()=>changePaper(x,'restore');
  body.append(el('strong','',x.title),deleted);
  line.append(body,restore);return line;
}
function changePaper(x,action){
  if(changing||busy)return;
  error();$('paper-status').hidden=true;
  changing={trash:x,action};
  for(const id of ['library','side-sheet','home-button','settings'])$(id).inert=true;
  send('trash',{key:x.key,id:x.id,folder:cfg.folder,action});
}
function finishTrash(data){
  const {trash:x,action}=changing;
  changing=null;
  for(const id of ['library','side-sheet','home-button','settings'])$(id).inert=false;
  if(data.state!=='configured'||data.folder!==cfg.folder){
    error(data.message||'Could not update this paper. Refresh the library to try again.');return;
  }
  hideDetails(false);cfg=data;cfg.collections.sort(byName);render();remember();
  const status=$('paper-status'),removed=action==='move';
  const button=el('button','plain',removed?'Undo':'Show in library');
  button.onclick=()=>{
    if(removed)return changePaper(x,'restore');
    chooseScope('all');entry(x.key)?.querySelector('.row')?.focus();
  };
  status.replaceChildren(el('span','fill',removed?'Moved to Trash.':'Paper restored.'),button);
  status.hidden=false;button.focus();
}
function changeGroup(fields,check){
  if(busy)return;
  const step={fields,check,membership:!!check?.closest('#memberships')};
  if(changing){
    if(check&&changing.check)changing.queue.push(step);
    return;
  }
  error();
  const blocked=check?['compose','settings','file','folder']:['group-form','list','side-sheet','compose','settings'];
  changing={...step,queue:[],blocked};
  for(const id of blocked)$(id).inert=true;
  $('saved').textContent='Saving collection…';
  send('collection',fields);
}
// Keep membership controls live while the local writer is busy. Wait for
// acknowledgment before opening another view or closing its editor.
document.addEventListener('pointerdown',e=>{
  if(changing?.check&&e.isPrimary&&e.button===0&&e.target.closest('label,button'))changing.press=e;
},true);
function endPress(e){
  const press=changing?.press;
  if(!press||e.pointerId!=null&&e.pointerId!==press.pointerId)return;
  // A click is synthesized after pointerup. Rebuilding its label earlier
  // silently drops the second selection on a delayed disk write.
  setTimeout(()=>{
    if(changing?.press!==press)return;
    const reply=changing.reply;
    delete changing.press;delete changing.reply;
    if(reply)finishChange(reply);
  },0);
}
for(const type of ['pointerup','pointercancel','blur'])addEventListener(type,endPress);
document.addEventListener('click',e=>{
  if(!changing?.check)return;
  const button=e.target.closest('button');
  if(!button)return;
  e.preventDefault();e.stopPropagation();
  if(['organize','manage','close-details'].includes(button.id))changing.after=button.id;
},true);
function finishChange(data){
  if(changing.press){changing.reply=data;return}
  const {fields,check,membership,queue,blocked,after}=changing;
  if(data.state==='configured'&&queue.length){
    cfg=data;
    Object.assign(changing,queue.shift());
    send('collection',changing.fields);
    return;
  }
  const keep=check&&document.activeElement.matches('input[data-group]')?document.activeElement:check;
  const top=keep?.getBoundingClientRect().top;
  const target=original=>{
    const key=original.closest('.entry')?.dataset.key;
    const box=key?entry(key):$('memberships');
    return box&&[...box.querySelectorAll('input')].find(n=>n.dataset.group===original.dataset.group&&
      n.dataset.source===original.dataset.source);
  };
  changing=null;
  for(const id of blocked)$(id).inert=false;
  $('saved').textContent='';
  if(data.state!=='configured'){
    const message=data.message||'Could not save the change. Reopen the library and try again.';
    if(check){
      cfg.collections.sort(byName);
      render({keepEditor:membership});
      const current=target(check);
      const reason=message+(queue.length?' Later changes were not saved. Check your selections.':'');
      if(!current?.offsetWidth){error(reason);return}
      const feedback=el('p','save-error',reason);
      feedback.setAttribute('role','alert');
      (current.closest('.entry')||current.closest('label')).after(feedback);
      current.focus({preventScroll:true});
      feedback.scrollIntoView({block:'center'});
    }else{
      error(message);
      $(fields.action==='delete'?'cancel-group':'group-name').focus({preventScroll:true});
    }
    return;
  }
  const created=fields.action==='create';
  if(created&&!fields.source){
    const added=data.collections.find(g=>!groupBy(g.id)&&g.name===fields.name);
    if(added){scope=added.id;managing=true;$('title').value=''}
    hidePanel();
  }
  if(fields.action==='delete'){scope='all';managing=false}
  if(dialog.open)dialog.close();
  cfg=data;cfg.collections.sort(byName);
  render({keepEditor:membership||created&&fields.source});
  remember();
  $('saved').textContent=check?(fields.action==='add'?'Added to ':'Removed from ')+(groupBy(fields.collection)?.name||'collection')+'.':'Collection saved.';
  if(check){
    if(after&&$(after).offsetWidth){$(after).click();return}
    const current=target(keep);
    if(current?.offsetWidth){
      current.focus({preventScroll:true});
      const box=current.closest('#memberships')?(sheet.open?sheet:$('details')):window;
      box.scrollBy(0,current.getBoundingClientRect().top-top);
    }
    else (!$('membership').hidden?$('manage'):narrow.matches?$('open-shelves'):$('shelf')).focus();
  }else if(fields.source)$('organize').focus();
  else (managing?$('manage'):narrow.matches?$('open-shelves'):$('shelf')).focus();
}
$('create').onclick=()=>editGroup();
// Keep keyboard focus clear of a sticky collection name, including a long,
// wrapped title on a phone.
new ResizeObserver(()=>{
  document.documentElement.style.setProperty('--topic-height',$('list-heading').offsetHeight+'px');
}).observe($('list-heading'));
$('edit-group').onclick=()=>editGroup(groupBy(scope));
$('manage').onclick=()=>{
  managing=!managing;render();
  if(!managing){
    $('manage').focus({preventScroll:true});
    $('manage').scrollIntoView({block:'nearest'});
  }
};
$('cancel-group').onclick=()=>dialog.close();
dialog.oncancel=e=>{if(changing)e.preventDefault()};
$('close-details').onclick=hideDetails;
$('open-shelves').onclick=()=>{
  panel($('shelves'));
  $('shelves').querySelector('[aria-current]')?.focus({preventScroll:true});
  revealScope();
};
$('close-shelves').onclick=hidePanel;
sheet.oncancel=e=>{
  e.preventDefault();
  if(changing?.check)changing.after='close-details';
  else if(!changing)hidePanel();
};
sheet.onclick=e=>{if(e.target===sheet&&!changing&&e.clientX<sheet.getBoundingClientRect().left)hidePanel()};
narrow.onchange=()=>{
  const shelves=$('shelves'),origin=document.activeElement;
  if(sheet.firstElementChild===shelves){
    hidePanel();
    if(!narrow.matches)(shelves.contains(origin)&&origin.offsetWidth?origin:shelves.querySelector('[aria-current]'))?.focus();
  }else if(narrow.matches&&shelves.contains(origin))$('open-shelves').focus();
};
$('shelves').addEventListener('focusout',e=>{
  if(!e.relatedTarget&&!sheet.open&&!e.target.offsetWidth&&$('open-shelves').offsetWidth)$('open-shelves').focus();
});
small.onchange=()=>{if(!small.matches)hidePanel();else if(detail)hideDetails($('details').contains(document.activeElement))};
function checkText(check){
  const warning=$('missing-files'),box=$('coverage'),samples=$('samples');
  const analyze=$('analyse'),replace=$('replace'),incomplete=!!(check?.missing||check?.fragment);
  replace.classList.toggle('primary',incomplete);analyze.classList.toggle('primary',!incomplete);
  replace.setAttribute('aria-describedby',incomplete?'missing-files':'filehint');
  if(incomplete)analyze.before(replace);else $('inspect').after(replace);
  warning.hidden=!incomplete;box.hidden=!check;box.open=false;
  warning.replaceChildren();samples.replaceChildren();samples.scrollTop=0;
  $('origin').textContent=check?.origin||'';
  if(!check)return;
  if(check.missing){
    const more=check.missing-check.names.length;
    warning.append(el('strong','',count(check.missing,'missing file')),
      '   '+check.names.join(', ')+(more?' and '+more+' more':''),el('br'),
      'Choose the full project ZIP or PDF to include the missing text.');
  }else if(check.fragment){
    warning.textContent=check.excerpt&&!check.excerpt.startsWith('No document environment')?check.excerpt:
      'This may be a section of a paper. For a full reading, choose the main TeX file or project ZIP.';
  }
  box.querySelector('summary').textContent='Check extracted text ('+count(check.sections.length,'section')+')';
  if(check.unresolved)samples.append(el('p','',count(check.unresolved,'citation')+' without a matching bibliography entry.'));
  for(const [name,paragraphs] of check.sections){
    const heading=el('p','');
    heading.append(el('strong','',name),' / '+count(paragraphs.length,'paragraph'));
    samples.append(heading,el('blockquote','',paragraphs.join('\n\n')));
  }
}
function select(file,title='',draft=null,arxiv=''){
  adding=false;
  $('arxiv-query').value='';$('candidates').replaceChildren();
  analysisPlan=draft;
  selection=draft?{...(opening?.file?opening:{key:draft.key,id:draft.id}),analyze:draft.id}:file?{file,title,arxiv}:null;
  $('run-options').hidden=!draft||!cfg?.libraryTools;
  $('run-full').parentElement.hidden=cfg?.fullAnalysis==null||!!draft?.extend;
  $('run-full').checked=!!draft?.extend||!!cfg?.fullAnalysis;
  $('run-full').disabled=!!draft?.extend;
  $('run-review').checked=false;
  $('saved-reading').hidden=true;$('saved-choice').replaceChildren();
  $('analyse').classList.add('primary');
  if(draft?.extend)selection.extend=true;
  $('inspect').hidden=!arxiv;
  $('choices').hidden=true;$('change-root').hidden=!selection?.main;
  if(selection)$('selection').querySelector('.buttons').before($('notice'));
  else $('selection').after($('notice'));
  checkText(draft?.check);
  if(draft){
    $('filename').textContent=draft.title;
  }else if(file){
    const name=file.split('/').pop();
    $('filename').textContent=title||name;
    $('filehint').textContent=title?'Check the title and authors on the first page of arXiv '+arxiv+' before using this PDF.':'A matching reading will reopen with its notes. You can review a new paper before analysis.';
    $('analyse').textContent=/\.(html|paperlogic)$/i.test(name)?'Open reading':title?'Use this PDF':'Check file';
  }
  drawControls();stage();
  if(selection)$('filename').focus();
}
function syncSettings(){
  const running=!!work?.active;
  $('change').disabled=busy||running;
  $('in-progress').hidden=!running;
  if(running)$('in-progress').textContent='This analysis continues with '+[labels[work.agent],work.model].filter(Boolean).join(' / ')+'. New settings apply to your next analysis. You can switch folders when this one finishes.';
  if(!cfg?.libraryTools)return;
  $('fullAnalysis').checked=!!cfg.fullAnalysis;
  for(const [name,value] of Object.entries(cfg.analysisOptions||{}))$(name).checked=value;
}
for(const input of $('analysis-settings').querySelectorAll('input'))input.onchange=()=>{
  const key=input.id,value=input.checked;
  if(key==='fullAnalysis'){
    cfg.fullAnalysis=value;
    if(!analysisPlan?.extend)$('run-full').checked=value;
  }else cfg.analysisOptions[key]=value;
  saveChoices({[key]:value});drawControls();
};
$('run-full').onchange=$('run-review').onchange=drawControls;
function startAnalysis(){
  if(!cfg.libraryTools||!selection?.analyze||accounts[agent]!=='connected'||cfg.fullAnalysis!=null||selection.extend)return read(selection);
  const full=$('run-full').checked;
  $('map-first').checked=!full;$('full-first').checked=full;
  const n=analysisPlan.steps-1;
  $('full-estimate').textContent=(n===1?'One additional stage runs':n+' additional stages run')+' in the background. Each stage uses your plan.';
  $('full-first').onchange();
  $('first-analysis').showModal();
}
$('map-first').onchange=$('full-first').onchange=()=>{
  $('scope-start').textContent=$('full-first').checked?'Start full analysis':'Create map';
};
$('settings-done').onclick=()=>$('close').click();
$('depth-close').onclick=$('scope-cancel').onclick=()=>$('first-analysis').close();
$('scope-start').onclick=()=>{
  $('first-analysis').close();
  cfg.fullAnalysis=$('run-full').checked=$('full-first').checked;
  saveChoices({fullAnalysis:cfg.fullAnalysis});read(selection);
};
function extendPaper(x){
  if(work?.active)return showWork();
  if(sheet.open)hidePanel();
  read({key:x.key,id:x.id,extend:true});
}
$('read-existing').onclick=()=>{
  const run=$('saved-choice').value;
  if(analysisPlan?.extend)openItem(analysisPlan);
  else if(run&&analysisPlan?.key)read({key:analysisPlan.key,id:analysisPlan.id,restoreRun:run});
};
function drawRecent(items,term){
  const list=$('recent-items');
  list.replaceChildren();
  $('recent').querySelector('h2').textContent=term?'In your library':'Recent papers';
  for(const x of items.slice(0,term?12:5)){
    const row=el('div','home-row'),open=el('button','home-paper');
    const meta=processing(x)?'Analyzing / View progress':x.mapOnly?'Argument map ready'+(x.reviewed?' / '+x.reviewed+' of '+x.paragraphs+' paragraphs':''):
      x.ready?metadata(x):x.started?'Analysis paused':'Ready to analyze';
    const resume=x.mapOnly&&!work?.active;
    const next=processing(x)?'View progress':x.started?'Resume analysis':!x.ready?'Analyze':recent(x)?'Continue reading':'Open';
    const action=el(resume?'button':'span',resume?'plain':'recent-action',
        resume?(x.reviewed?'Resume analysis':'Analyze all paragraphs'):next);
    action.append(el('i','ph ph-next'));
    open.title=[meta,x.modified&&dateLabel.format(x.modified)].filter(Boolean).join(' / ');
    const name=el('strong','',x.title);
    if(x.started&&!x.ready&&!processing(x))name.append(el('small','paused','Analysis paused'));
    open.append(name);
    open.onclick=()=>processing(x)?showWork():openItem(x);row.append(open);
    if(resume){
      action.onclick=()=>extendPaper(x);row.append(action);
    }else open.append(action);
    list.append(row);
  }
  if(!items.length){
    list.append(el('p','',term?'No matching papers on this device.':'New papers and notes will appear here.'));
    if(!term&&cfg.sampleImage){
      const demo=el('button','plain','Open sample paper');
      demo.onclick=()=>$('demo').click();list.append(demo);
    }
  }
}
function goHome(home=true){
  if(cfg?.state!=='configured')return;
  hidePanel();$('paper-status').hidden=true;
  if(work)work.visible=false;
  visiting=false;landing=home&&!!cfg.libraryTools;
  loading(false);error();select(null);opening=null;
  managing=manageAll=editing=false;scope='all';detail='';returnState=null;
  try{sessionStorage.removeItem('library:'+cfg.folder)}catch{}
  $('title').value='';$('chats').checked=false;$('note-type').value='';
  clearTimeout(timer);timer=null;lookup=null;
  render();scrollTo(0,0);$('title').focus({preventScroll:true});
  if(work?.active)markBackground(true);
}
$('home-button').onclick=$('work-home').onclick=()=>goHome();
$('browse').onclick=$('shelf-link').onclick=()=>goHome(false);
function visitSaved(x,view){
  if(visiting)return;
  visiting=true;
  if(work)markBackground(true);
  send('visit',{key:x.key,id:x.id,agent,...(view?{view}:{})});
}
function markBackground(on){
  try{
    if(on)sessionStorage.setItem('background',work.id);
    else sessionStorage.removeItem('background');
  }catch{}
}
function showWork(){
  if(!work)return;
  if(sheet.open)hidePanel();
  work.visible=true;markBackground(false);
  $('choices').hidden=true;loading(true);
  $('work-source').hidden=false;$('cancel').hidden=!work.active;
  $('work-actions').hidden=false;
  $('work-paper').scrollTop=work.scroll||0;
  restoreWorkText();
  $('work-paper').focus({preventScroll:true});
}
$('task-switch').onclick=showWork;
function startWork(command,check,title='',reconnect=false){
  work?.closePrint?.();
  let background=false;
  try{background=reconnect&&sessionStorage.getItem('background')===command.analyze}catch{}
  work={id:command.analyze,agent:command.agent,model:command.model,title,active:true,visible:!background,
    key:command.key,started:Date.now(),depth:command.depth,command,completed:0,reviewed:0};
  $('working-title').hidden=false;$('working-title').textContent=title;
  $('open-draft').disabled=false;$('bar').hidden=false;
  $('work-actions').hidden=$('cancel').hidden=false;
  $('background-note').hidden=false;$('warning-note').hidden=true;
  for(const id of ['work-error','open-draft','retry-work'])$(id).hidden=true;
  $('work-results').replaceChildren();
  $('work-info').scrollTop=0;$('work-paper').scrollTop=0;
  $('work-copy').replaceChildren();$('work-section').replaceChildren();
  $('progress').classList.remove('show-panel');
  $('panel-switch').textContent='Progress';
  $('task-switch').textContent='View analysis';
  $('phase').textContent='Preparing the argument map';
  $('bar').removeAttribute('value');
  $('progressNote').textContent='Checking saved work on this device';
  $('work-count').textContent='';
  if(check?.sections)manuscript(check);
  if(background)goHome();else showWork();
  clearInterval(workTimer);workTimer=setInterval(tick,1000);tick();syncSettings();
}
function tick(){
  if(!work?.active)return;
  const seconds=Math.max(0,Math.floor((Date.now()-work.started)/1000));
  $('elapsed').textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' elapsed';
}
function manuscript(check){
  if(work.starts)return;
  work.starts=check.starts||[];
  work.pages=check.pages||[];
  work.readable=[];
  const copy=document.createDocumentFragment(),toc=$('work-section');
  toc.replaceChildren();let n=0;
  for(const [name,rows] of check.sections){
    const h=el('h2','',name||'Main text');
    for(const text of rows){
      const readable=check.pages?.length?text:text
        .replace(/\\(?:cite[tp]?|autocite|parencite)\*?(?:\[[^\]]*\]){0,2}\{([^{}]+)\}/g,'[$1]')
        .replace(/\\(?:textbf|textit|emph|ref|eqref|label)\{([^{}]+)\}/g,'$1')
        .replace(/\$([^$\n\\{}]+)\$/g,'$1');
      const p=el('p','',readable);p.id='work-p'+(++n);p.dataset.number=n;
      if(check.credits?.includes(n))continue;
      if(!h.id){
        h.id='section-'+n;toc.add(new Option(h.textContent,String(n)));
        if(name!=='Main text')copy.append(h);
      }
      work.readable.push(n);
      p.tabIndex=-1;copy.append(p);
    }
  }
  $('work-copy').replaceChildren(copy);work.paragraphs=n;
  $('work-count').textContent=count(n,'paragraph');
}
// The processing view has no analysis yet. Project the same printed pages
// onto paragraph anchors, then hand the current passage to the saved map.
const printRequests=new Map();
function printDuringWork(task){
  if(!cfg.libraryTools||!task.key||!task.pages?.length||task.closePrint)return;
  const page=$('work-paper'),paper=$('work-copy'),sentences=new Map(),sentEls=new Map();
  const bodyRows=task.readable.map(n=>{
    const row=$('work-p'+n),id=task.starts[n-1],line=task.pages[n-1];
    const sentence={id,line,text:row.textContent,n};
    row.dataset.sid=id;row.classList.add('s');
    row.onclick=()=>{if(paper.original)showPassage(n)};
    sentences.set(id,sentence);sentEls.set(id,row);
    return {sentences:[sentence]};
  });
  const request=(path,_,options)=>new Promise((resolve,reject)=>{
    const [, ,number,width,...clip]=path.split('/'),token=crypto.randomUUID();
    const timeout=setTimeout(()=>printRequests.get(token)?.({}),45000);
    printRequests.set(token,data=>{
      clearTimeout(timeout);printRequests.delete(token);
      if(task!==work||options.signal?.aborted||(!data.layout&&!data.png))return reject();
      if(data.layout)return resolve(data.layout);
      const decoded=atob(data.png),bytes=new Uint8Array(decoded.length);
      for(let i=0;i<bytes.length;i++)bytes[i]=decoded.charCodeAt(i);
      resolve(new Blob([bytes],{type:'image/png'}));
    });
    send('printed',{token,key:task.key,id:task.id,...(number?{page:+number,width:+width,clip:clip.map(Number)}:{})});
  });
  const btn=(label,cls,fn,title)=>{
    const b=el('button',cls,label);b.onclick=fn;
    if(title)b.setAttribute('aria-label',title);
    return b;
  };
  const noop=()=>{};
  const marks={runs:id=>sentences.get(id),refresh:noop,resize:noop};
  const layoutKey='layout:'+task.id;
  try{task.layout=sessionStorage.getItem(layoutKey)}catch{}
  const book={marks,
    stored:(key,fallback)=>key==='original'?task.layout!=='logic':fallback,
    keep(key,value){
      if(key!=='original')return;
      task.layout=value?'pdf':'logic';
      try{sessionStorage.setItem(layoutKey,task.layout)}catch{}
    }
  };
  task.closePrint=originalPaper({doc:{main:'source.pdf'},page,paper,el,btn,icon:k=>el('i','ph ph-'+k),request,
    book,sentences,sentEls,bodyRows,ordinal:id=>String(sentences.get(id).n),
    focus:()=>task.starts[task.position-1],position:()=>page.onscroll(),announce:msg=>{$('work-count').textContent=msg}});
}
function showPassage(n,section=false){
  const p=$('work-p'+n);
  if(!p)return;
  $('progress').classList.remove('show-panel');$('panel-switch').textContent='Progress';
  $('work-copy').querySelector('.target')?.classList.remove('target');
  p.classList.add('target');
  const original=$('work-copy').original;
  if(original){
    $('work-copy').querySelector('p.picked')?.classList.remove('picked');
    p.classList.add('picked');original.reveal(p.dataset.sid,true);
  }else (section&&$('section-'+n)||p).scrollIntoView({block:'start'});
  (original?$('work-paper'):p).focus({preventScroll:true});work.position=n;
}
$('work-section').onchange=e=>showPassage(Number(e.target.value),true);
function restoreWorkText(){
  const page=$('work-paper'),paper=$('work-copy'),place=work?.textPlace,width=paper.clientWidth;
  if(!work?.visible||paper.original||!place||!width||width===place.width)return;
  const box=$('work-p'+place.n).getBoundingClientRect();
  // Keep the same part of the paragraph near the top when its lines wrap again.
  page.scrollTop+=box.top+place.offset*box.height-page.getBoundingClientRect().top-32;
  place.width=width;
  page.onscroll();
}
new ResizeObserver(restoreWorkText).observe($('work-copy'));
$('work-paper').onscroll=()=>{
  if(!work?.visible)return;
  const page=$('work-paper'),paper=$('work-copy'),width=paper.clientWidth,original=paper.original;
  if(!width)return;
  if(!original&&work.textPlace&&width!==work.textPlace.width)return restoreWorkText();
  work.scroll=page.scrollTop;
  const cut=page.getBoundingClientRect().top+32;
  const rows=work.readable;
  if(!rows?.length)return;
  let a=0,b=rows.length-1;
  while(a<b){
    const m=Math.ceil((a+b)/2),p=$('work-p'+rows[m]);
    if(p&&p.getBoundingClientRect().top<cut)a=m;else b=m-1;
  }
  const n=original?work.starts.indexOf(original.at())+1:rows[a];
  if(original||work.scroll<=40)work.textPlace=null;
  else{
    const box=$('work-p'+n).getBoundingClientRect();
    work.textPlace={n,width,offset:(cut-box.top)/box.height};
  }
  if(n<1)return;
  work.position=work.scroll>40?n:null;
  const toc=$('work-section');
  for(let j=toc.options.length-1;j>=0;j--)if(+toc.options[j].value<=n){toc.selectedIndex=j;break}
  const pg=work.pages?.[n-1];
  $('work-count').textContent=(pg?'p. '+pg+' / ':'')+'¶'+n+' of '+work.paragraphs;
};
$('panel-switch').onclick=()=>{
  const active=$('progress').classList.toggle('show-panel');
  $('panel-switch').textContent=active?'Read paper':'Progress';
};
function jumpButton(n,text){
  const button=el('button','passage-button');
  button.append(el('span','','¶'+n),el('span','',text));
  button.onclick=()=>showPassage(n);return button;
}
function workProgress(data){
  if(!work?.active)return;
  if(data.manuscript)manuscript(data.manuscript);
  Object.assign(work,data);
  printDuringWork(work);
  $('working-title').textContent=work.title;
  $('phase').textContent=data.label;
  $('working-source').hidden=false;
  $('working-source').textContent=[work.origin,labels[work.agent],work.model].filter(Boolean).join(' / ');
  $('task-switch').textContent='View progress';
  const saved=data.completed||0;
  if(saved)$('bar').value=saved/data.count;
  else $('bar').removeAttribute('value');
  $('progressNote').textContent=saved? saved+' of '+data.count+' stages saved'+(work.resumed?' / '+work.resumed+' reused':''):
    'Stage 1 of '+data.count+' / Waiting for '+labels[work.agent];
  $('open-draft').hidden=!work.available;
  $('open-draft').textContent='Open saved map';
  recordWork();
  const box=$('work-results');
  if(!data.overview){
    box.replaceChildren(el('h2','','What happens next'),
      el('p','','Claims and evidence appear here once their links to the manuscript have been checked.'),
      el('p','small','The map opens first. '+(work.depth==='full'?'Each completed group of paragraphs is saved separately.':'Paragraph analysis is optional.')));
    return;
  }
  if(!$('saved-ideas')){
    const detail=el('details');detail.open=true;detail.id='saved-ideas';
    detail.append(el('summary','','Claims and contributions ('+data.overview.ideas.length+')'));
    for(const x of data.overview.ideas)detail.append(jumpButton(x.p,x.text));
    const evidence=el('details');
    evidence.append(el('summary','','Evidence ('+data.overview.evidence.length+')'));
    for(const x of data.overview.evidence)evidence.append(jumpButton(x.p,x.text));
    const readings=el('details');readings.id='saved-paragraphs';readings.append(el('summary'));
    box.replaceChildren(el('h2','','What the paper argues'),el('p','work-takeaway',data.overview.takeaway),detail,evidence,readings);
  }
  const readings=$('saved-paragraphs'),rows=data.readings||[];
  readings.hidden=!rows.length;
  readings.firstElementChild.textContent=count(rows.length,'paragraph')+' analyzed';
  for(const x of rows.slice(readings.childElementCount-1))readings.append(jumpButton(x.p,x.text));
}
function recordWork(){
  $('warning-note').hidden=!work.warnings;
  if(work.warnings)$('warning-note').textContent=(work.warnings===1?'1 citation needs':work.warnings+' citations need')+' review. See Evidence in the saved reading.';
  if(!work.key||!work.id)return;
  let x=cfg.items.find(x=>x.key===work.key&&x.id===work.id);
  if(!x){x={key:work.key,id:work.id,title:work.title};cfg.items.unshift(x)}
  Object.assign(x,{started:true,reviewed:work.reviewed,paragraphs:work.paragraphs,ready:work.available,
    mapOnly:work.available&&work.mapOnly!==false,modified:Date.now(),warnings:work.warnings,
    authorReview:work.authorReview??work.command.options?.issues});
  if(!work.visible&&landing)drawRecent(cfg.items.filter(x=>normalize(x.title).includes(normalize($('title').value))),$('title').value);
}
function openDraft(){
  if(!work.available)return;
  const view=work.position&&work.starts?.[work.position-1];
  $('open-draft').disabled=true;
  visitSaved(work,work.layout?work.layout+'/'+(view||''):view);
}
$('open-draft').onclick=openDraft;
$('retry-work').onclick=()=>{
  const x={key:work.key,id:work.id,extend:work.available};
  work.closePrint?.();work=null;goHome();read(x);
};
function finishWork(data){
  const done=data.state==='analysisReady';
  clearInterval(workTimer);work.active=false;
  if(done)Object.assign(work,data);
  work.active=false;recordWork();markBackground(false);syncSettings();
  $('cancel').hidden=true;$('change').disabled=false;
  $('background-note').hidden=true;
  $('open-draft').hidden=!work.available;$('retry-work').hidden=done;
  $('retry-work').textContent=work.available?'Resume analysis':'Review and retry';
  $('phase').textContent=done?(work.mapOnly?'Argument map ready':'Analysis complete'):
    data.state==='cancelled'?'Analysis stopped':'Analysis paused';
  $('task-switch').textContent=done?'Reading ready':'Paused analysis';
  $('progressNote').textContent=work.available?(work.reviewed+' of '+work.paragraphs+' paragraphs saved'):'Your extracted paper is still here.';
  $('work-error').hidden=done||data.state==='cancelled';
  $('work-error').textContent=data.message||(data.state==='account'?'Check your sign-in in Settings.':'Open the paper to retry.');
  $('bar').hidden=true;$('open-draft').disabled=false;
  $('open-draft').textContent=done?'Open reading':'Read saved results';
  if(done&&work.visible&&!visiting&&!document.querySelector('dialog[open]')&&!document.hidden)openDraft();
}
function loading(on){
  busy=on;
  $('progress').hidden=!on;
  for(const id of ['compose','selection','list','choices']){
    $(id).inert=on;
  }
  $('change').disabled=on||!!work?.active;
  $('cancel').disabled=false;
  stage();
}
function begin(phase,detail){
  $('bar').hidden=$('cancel').hidden=false;
  $('work-source').hidden=$('work-actions').hidden=$('work-error').hidden=true;
  $('elapsed').textContent='';$('work-results').replaceChildren();
  error();
  hidePanel();
  $('choices').hidden=true;$('list').hidden=true;
  $('phase').textContent=phase;
  $('working-title').hidden=$('working-source').hidden=true;
  $('bar').removeAttribute('value');
  $('progressNote').textContent=detail;
  loading(true);
  $('cancel').focus();
}
function read(fields){
  if(busy||!fields)return;
  if(work?.active){
    if(fields.key&&cfg.items.some(x=>x.ready&&x.key===fields.key))return visitSaved(fields,fields.view);
    return showWork();
  }
  if(fields.analyze&&accounts[agent]!=='connected')return settings();
  if(!fields.recover&&!fields.id)remember();
  opening=fields;
  if(fields.restoreRun)begin('Opening saved map…','Checking completed work on this device.');
  else if(fields.discover)begin('Searching arXiv…',fields.title);
  else if(fields.public)begin('Checking the selected arXiv paper…',fields.title);
  else begin('Opening paper…','Looking for this edition in your library.');
  const command={...fields,agent,...(fields.analyze&&agent==='codex'?{model}:{})};
  if(fields.analyze&&cfg.libraryTools){
    Object.assign(command,{depth:$('run-full').checked?'full':'map',options:{...cfg.analysisOptions,issues:$('run-review').checked}});
    startWork(command,analysisPlan?.check,analysisPlan?.title);
  }
  send('read',command);
}
function configure(data){
  clearTimeout(timer);lookup=null;
  if(cfg?.folder!==data.folder){
    returnState=null;
    try{if(data.folder)returnState=JSON.parse(sessionStorage.getItem('library:'+data.folder))}catch{}
    landing=!!data.libraryTools&&(history.state?.paperHome||returnState?.landing!==false);
  }
  cfg=data;
  $('channel').hidden=!cfg.connectedPreview;
  $('analysis-settings').hidden=!cfg.libraryTools;
  if(cfg.libraryTools){
    document.title=cfg.connectedPreview?'Paper Logic Preview':'Paper Logic';
    $('first').querySelector('h1').textContent='Find a paper';
    $('first').querySelector('p').hidden=true;
    syncSettings();
  }
  const ok=cfg.state==='configured',lost=cfg.state==='unavailable';
  $('setup').hidden=ok;$('library').hidden=!ok;$('settings').hidden=!ok;
  if(!ok){
    $('path').textContent=cfg.suggested||cfg.folder;
    if(lost){
      $('welcome').textContent='Your library is offline';
      $('intro').textContent='Reconnect the folder below to restore your papers and notes, or choose another library.';
      $('default').textContent='Try again';
    }
    return;
  }
  $('folderpath').textContent=cfg.folder;
  if(cfg.preview){
    $('services').hidden=$('change').hidden=$('change-hint').hidden=true;
    $('preview-info').hidden=$('public').checked=false;
    $('file').title='Import a saved HTML report or .paperlogic reading copy';
    $('settings').textContent='Preview';
    $('settings').title='About this offline preview';
    $('formats').textContent='HTML report or .paperlogic reading copy';
    $('preferences').setAttribute('aria-label','Offline preview');
    $('preferences').querySelector('h2').textContent='Offline preview';
  }else if(!savingChoices){
    if(typeof cfg.publicLookup==='boolean')$('public').checked=cfg.publicLookup;
    if(Object.hasOwn(labels,cfg.provider)){agent=cfg.provider;preferred=true}
  }
  cfg.collections=(cfg.collections||[]).sort(byName);
  $('sample-art').hidden=!cfg.sampleImage;
  if(cfg.sampleImage)$('sample-art').src=cfg.sampleImage;
  select(null);
  if(cfg.libraryTools&&landing)goHome();else restore();
  drawAccounts();
  if(!Object.keys(accounts).length)refresh();
}
function receive(data){
  if(data.state==='printed')return printRequests.get(data.token)?.(data);
  if(data.analysis&&work){
    if(data.event==='progress')return workProgress(data);
    return finishWork(data);
  }
  if(data.state==='observed')return updateLibrary(data);
  if(data.state==='preference'){
    savingChoices=false;
    if(data.message)error(data.message);
    saveChoices();return;
  }
  if(data.state==='noteMatches')return showMatches(data);
  if(data.event==='progress'){
    if(work?.active)return;
    $('phase').textContent=data.label;
    if(data.title){
      $('working-title').textContent=data.title;$('working-title').hidden=false;
      $('working-source').textContent=[data.origin,labels[agent],data.model].filter(Boolean).join(' / ');
      $('working-source').hidden=false;
    }
    if(data.count>1){
      $('bar').value=(data.step-1)/data.count;
      $('progressNote').textContent='Stage '+data.step+' of '+data.count+'. Completed sections are saved on this device.';
    }else if(data.step){
      $('progressNote').textContent=data.label.startsWith('Verifying')?'This reading will open when it is ready.':'This may take several minutes for a long paper.';
    }
    return;
  }
  if(data.event==='file'){
    if($('reading-copy').open)$('reading-copy').close('cancel');
    if(!busy&&!changing&&!dialog.open){
      if($('preferences').open)$('preferences').close();
      $('title').value='';select(null);
      read({file:data.file});
    }
    return;
  }
  if(data.state==='model'){
    saving=false;$('checking').textContent='';$('refresh').disabled=false;
    if(data.message)error(data.message);
    else{models=data.models;model=data.model;runs=data.runs||{}}
    drawAccounts();return;
  }
  if(data.state==='accounts'||data.state==='account'){
    $('refresh').disabled=false;$('checking').textContent='';
    if(data.providers){
      accounts=data.providers;
      if(!saving){models=data.models||{};model=data.model||'';runs=data.runs||{}}
      if(!preferred&&!selection&&!busy&&accounts[agent]!=='connected'&&!$('preferences').open)
        agent=Object.keys(accounts).find(k=>accounts[k]==='connected')||agent;
      preferred=true;
    }else{
      accounts[data.agent]=data.connection;
      if(data.connection==='connected')refresh();
      if(data.connection!=='connected'&&(data.agent===agent||$('preferences').open)){
        loading(false);$('list').hidden=!!selection;
        if(!$('preferences').open)$('preferences').showModal();
        error(data.connection==='signedOut'?'Complete sign-in through the provider CLI. If the browser does not open, run '+(data.agent==='claude'?'claude auth login':'codex login')+' in Terminal, then check again.':
          data.connection==='intelOnly'?auth.intelOnly+', then choose Check again.':
          data.connection==='other'?'This CLI uses a different billing method. Choose a subscription account in the CLI before continuing.':'Connect an installed CLI to analyze this paper.');
      }
    }
    drawAccounts();
    return;
  }
  if(changing?.trash)return finishTrash(data);
  if(changing)return finishChange(data);
  if(visiting&&data.state==='error'){
    visiting=false;$('open-draft').disabled=false;
    if(!work?.visible)return error(data.message);
    $('work-error').hidden=false;$('work-error').textContent=data.message;return;
  }
  loading(false);
  if(data.state==='configured'||data.state==='unavailable'||data.state==='setup'){
    error();configure(data);
    if(data.activity){
      opening=data.activity.command;
      if(opening.depth){
        if(!work||work.id!==opening.analyze||!work.active){
          begin('Reconnecting to this paper…','The local job is still running.');
          startWork(opening,data.activity.manuscript,'',true);
        }
        if(data.activity.progress?.analysis)workProgress(data.activity.progress);
        return;
      }
      if(opening.discover){adding=true;$('arxiv-query').value=opening.title}
      if(opening.agent)agent=opening.agent;
      begin('Reconnecting to this paper…','The local job is still running.');
      return;
    }
    if(data.reopen){
      const copies=data.items?.filter(x=>x.ready&&x.id===(data.reopen.id||data.reopen)&&
        (!data.reopen.key||x.key===data.reopen.key));
      if(copies?.length===1)read({key:copies[0].key,id:copies[0].id,recover:true});
      else error('Choose the saved copy to reopen.');
    }
  }else if(data.state==='readingCopy'){
    const prompt=$('reading-copy'),dest=$('copy-to'),file=opening.file;
    $('copy-title').textContent=data.title;
    const n=data.entries;
    const counts=[[data.notes,'note'],[data.highlights,'highlight'],[data.answers,'answer'],
      [data.reviews,'review mark']].filter(([count])=>count)
      .map(([count,item])=>count+' '+item+(count===1?'':'s'));
    $('copy-summary').textContent=n?'Includes '+new Intl.ListFormat('en').format(counts)+'.':'This copy has no saved notes or answers.';
    if(data.annotated)$('copy-summary').textContent+=' '+(data.annotated===1?'One highlight has a note.':data.annotated+' highlights have notes.');
    dest.replaceChildren();
    if(data.choices.length>1)dest.add(new Option('Choose the matching paper',''));
    for(const c of data.choices)dest.add(new Option(c.folder?(c.folder==='.'?'Library root':c.folder):'New paper in this library',c.token));
    dest.parentNode.hidden=data.choices.length===1;
    $('copy-destination').hidden=!dest.parentNode.hidden;
    $('copy-destination').textContent=data.choices[0].folder?'Add to '+dest.selectedOptions[0].text+'.':'Add this paper to your library.';
    prompt.returnValue='cancel';
    prompt.onclose=()=>{
      if(prompt.returnValue==='add'&&dest.value)read({file,importCopy:dest.value,view:n?'notes':''});
      else $(adding?'choose-file':'file').focus();
    };
    prompt.showModal();
  }else if(data.state==='choose'){
    const archive=data.reason==='zip',online=data.reason==='arxiv';
    if(archive)select(null);
    $('archive-hint').hidden=!archive;
    if(archive)$('archive-hint').textContent=(data.archive?data.archive+' / ':'')+'Choose the file you compile for the paper.';
    $('choices').querySelector('h2').textContent=archive?'Choose the main TeX file':
      online?count(data.candidates.length,'arXiv result'):'Choose a paper';
    $('candidates').replaceChildren();$('choices').hidden=!data.candidates.length;
    if(!data.candidates.length){
      error(online?'No results on arXiv. Try fewer words or the paper’s arXiv ID.':'No matching public full text found. Check the title or choose a local PDF.');
      if(adding)$('arxiv-query').focus();
      return;
    }
    stage();
    let failed;
    for(const x of data.candidates){
      if(archive){
        row($('candidates'),x,x===data.failed?data.message:'',()=>read({file:data.file,main:x}));
        if(x===data.failed)failed=$('candidates').lastElementChild;
        continue;
      }
      if(x.arxiv){
        const copies=cfg.items.filter(item=>item.arxiv===x.arxiv);
        const action=copies.length===1?(copies[0].ready?'Open saved paper':'Check text'):copies.length?'Choose copy':'Download PDF';
        const authors=(x.authors||[]).join(', ')+(x.moreAuthors?' et al.':'');
        row($('candidates'),x.title,[authors,x.year,'arXiv '+x.arxiv].filter(Boolean).join(' / '),
            ()=>copies.length===1?openItem(copies[0]):read({title:x.title,arxiv:x.arxiv,public:true}),action);
      }else{
        const local=x.key&&cfg.items.find(item=>item.key===x.key);
        row($('candidates'),x.title,local?.edition||local?.origin||x.detail,()=>x.id&&x.key?openItem(x):read(x));
      }
    }
    const first=failed||$('candidates').firstElementChild;
    if(online&&first.nextElementSibling?.getBoundingClientRect().bottom>innerHeight)
      $('online').scrollIntoView({block:'start'});
    first.focus();
  }else if(data.state==='confirm'){
    select('',data.title,data);
    if(data.key&&!cfg.items.some(x=>x.id===data.id))cfg.items.unshift({title:data.title,key:data.key,id:data.id,
      arxiv:data.arxiv,origin:data.check?.origin,started:data.resume,ready:false,modified:Date.now()});
    render();
  }else if(data.state==='verify'){
    select(data.file,data.title,null,data.arxiv);
  }else if(data.state==='cancelled'){
    if(data.upload)$(selection?'replace':adding?'choose-file':'file').focus();
    else{
      error(opening?.analyze?'Analysis stopped. Choose the same paper to retry. Completed stages are kept.':
        opening?.public?'Lookup canceled.':'File check canceled. No paper text was sent for analysis.');
      $('error').focus();
    }
  }else if(data.state==='error')error(data.message);
}
window.receive=receive;
// Check the shelf once when returning from a second reader. Keep the user's
// search, selection and place. Never refresh accounts or run a public search.
let visit=0,observation;
function idleShelf(){
  return cfg?.state==='configured'&&!busy&&!adding&&!selection&&!changing&&!managing&&!editing&&!timer&&
    $('choices').hidden&&!document.querySelector('dialog[open]:not(#side-sheet)');
}
window.checkLibrary=()=>{
  if(!idleShelf()||observation&&Date.now()-observation.time<5000)return;
  observation={id:++visit,time:Date.now(),cfg};
  send('library',{observe:visit});
};
function updateLibrary({observe,library}){
  if(observation?.id!==observe)return;
  const previous=observation.cfg;observation=null;
  if(!idleShelf()||previous!==cfg||library?.state!=='configured'||library.folder!==cfg.folder)return;
  const {items,collections,collectionError,trash}=library;
  collections.sort(byName);
  if(collectionError===cfg.collectionError&&JSON.stringify(trash)===JSON.stringify(cfg.trash)&&JSON.stringify(collections)===JSON.stringify(cfg.collections)&&
     items.length===cfg.items.length&&items.every((x,i)=>Object.entries(x).every(([k,v])=>
       v===cfg.items[i][k]||k==='latest'&&JSON.stringify(v)===JSON.stringify(cfg.items[i][k]))))return;
  const active=document.activeElement,line=active.closest('[data-paper]'),rail=$('shelves').scrollTop;
  const state={offset:lookup?.offset,key:line?.dataset.key,note:line?.dataset.note,scope,
    top:line?.getBoundingClientRect().top,scroll:scrollY,secondary:active.matches('.result .plain')};
  const group=active.dataset.scope;
  Object.assign(cfg,{items,collections,collectionError,trash});
  render(state);$('shelves').scrollTop=rail;
  if(!active.isConnected){
    if(group)[...$('shelves').querySelectorAll('.scope')].find(x=>x.dataset.scope===group)?.focus({preventScroll:true});
    else if(active.matches('.details'))entry(state.key)?.querySelector('.details')?.focus({preventScroll:true});
    else if(!lookup)focusPaper(state);
  }
}
addEventListener('focus',()=>{if(!document.hidden)window.checkLibrary()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)window.checkLibrary()});
window.returnToLibrary=route=>{
  if(cfg?.libraryTools){
    visiting=false;landing=route?route==='home':returnState?.landing!==false;$('open-draft').disabled=false;
    if(work?.active)work.visible=false;else{work?.closePrint?.();work=null}
  }
  $('preferences').close();loading(false);error();send('library');refresh();
};
$('default').onclick=()=>cfg.state==='unavailable'?send('library'):send('useDefault');
$('change').onclick=$('elsewhere').onclick=()=>{$('preferences').close();send('chooseFolder')};
function addPaper(run=false){
  if(work?.active)return error('Analysis is running. You can read saved papers now or view the analysis to stop it before adding another paper.');
  if(cfg.preview)return send('chooseFile');
  hidePanel();error();adding=true;$('choices').hidden=true;
  clearTimeout(timer);timer=null;lookup=null;
  // The notes shelf can contain a private query. Never seed a public search from it.
  const field=$('arxiv-query');
  field.value=['notes','trash'].includes(scope)?'':$('title').value.trim();
  stage();scrollTo(0,0);
  if(!run||$('online').hidden)$('add-heading').focus();
  else if(field.value)$('online').requestSubmit();
  else field.focus();
}
$('file').onclick=()=>addPaper();
$('choose-file').onclick=$('replace').onclick=()=>send('chooseFile');
$('search-settings').onclick=()=>{settings();$('public').focus()};
$('arxiv-query').oninput=()=>{error();$('choices').hidden=true};
$('online').onsubmit=e=>{
  e.preventDefault();
  if(busy||!adding||cfg.preview||!$('public').checked)return;
  const title=$('arxiv-query').value.trim();
  if(!title||title.length>500){error('Enter a title, keywords or an arXiv ID (up to 500 characters).');$('arxiv-query').focus();return}
  read({title,public:true,discover:true});
};
$('back-library').onclick=()=>{
  select(null);error();render();$('title').focus();
  if(opening?.analyze)send('library');
  opening=null;
};
$('change-root').onclick=()=>read({file:selection.file});
$('analyse').onclick=startAnalysis;
$('inspect').onclick=()=>send('inspect');
$('folder').onclick=()=>send('showFolder');
$('switch').onclick=$('provider').onclick=$('settings').onclick=settings;
$('close').onclick=()=>$('preferences').close();
$('refresh').onclick=refresh;
$('sort').onclick=()=>{sorted=!sorted;render()};
$('cancel').onclick=()=>{$('cancel').disabled=true;send('cancel')};
$('demo').onclick=()=>read({demo:true});
$('title').oninput=$('public').onchange=()=>{if(busy)return;error();$('choices').hidden=true;scrollTo(0,0);render()};
$('public').addEventListener('change',()=>{
  try{localStorage.setItem('arxiv',$('public').checked?'on':'off')}catch{}
  saveChoices({publicLookup:$('public').checked});
});
// A held Return must not confirm an external lookup or press a newly focused Cancel button.
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.repeat&&!e.isComposing&&e.keyCode!==229)e.preventDefault()},true);
// A keyboard or mobile form submission can select a local result. Only a
// deliberate activation of Find on arXiv may send a query off this device.
$('compose').onsubmit=e=>{e.preventDefault();search(false)};
$('submit').onclick=()=>search(true);
function search(explicit){
  if(scope==='trash')return focusResults();
  if($('submit').disabled)return;
  if(scope==='notes'){
    const q=$('title').value.trim();
    if(lookup?.query!==q||timer||lookup.failed)startNotes(q,0,{focus:true});
    else if($('papers').firstChild)$('papers').querySelector('.row')?.focus();
    else lookup.state={focus:true};
    return;
  }
  const title=$('title').value.trim(),saved=savedMatches(normalize(title));
  const local=$('empty').querySelector('button');
  const hint=local||$('papers').querySelector('.row');
  if(!explicit&&!saved.length&&(hint||$('public').checked)){
    (hint||$('submit')).focus();
    return;
  }
  if(saved.length>1){
    error();
    receive({state:'choose',candidates:saved.map(x=>({key:x.key,id:x.id,title:x.title,detail:keyName(x)}))});
  }else if(saved.length)openItem(saved[0]);
  else if(explicit&&$('public').checked)addPaper(true);
  else if(title)read({title,public:false});
}
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||e.keyCode===229||busy||
    $('library').hidden||document.querySelector('dialog[open]'))return;
  if(changing){
    if(changing.check&&e.key==='Escape')changing.after=changing.membership?'close-details':'manage';
    return;
  }
  if(e.key==='Escape'){
    if(!$('back-library').hidden)$('back-library').click();
    else if(document.activeElement===$('title')&&$('title').value){
      e.preventDefault();$('title').value='';$('title').dispatchEvent(new Event('input'));
    }
    else if(managing)$('manage').click();
    else if(detail)hideDetails();
  }else if(e.key==='/'&&!selection&&e.target!==$('title')&&e.target!==$('arxiv-query')){
    const field=$(adding?'arxiv-query':'title');
    if(field.getClientRects().length){e.preventDefault();field.focus();field.select()}
  }
});
send('library');
