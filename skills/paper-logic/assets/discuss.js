// Same evidence boundary for a local CLI and a handoff to the host AI chat.
// Text copied back from the host is untrusted, just like a CLI response.
function paperDiscussion({bundle,el,btn,action,icon,typeset,normalized,owner,sentences,nodes,exhibit,popup,selectedWorks,
                          byNumber,tagOf,passageRef,container,spotlight,read,close,copyText,announce,book,bridge,getFocus,open,onPair,onModel,returnTo}){
  const {doc,review:r,kinds,targets,live,discussion:protocol}=bundle;
  const providers={...live?.providers,host:'Current AI chat'};
  const sessions=new Map();
  const remembered=book.stored('provider','');
  let provider=Object.hasOwn(providers,remembered)?remembered:live?.agent||'host',focus='',selection='',compare='',pairing=false;
  const channel=el('select','provider');
  let expanded=false,pin='';
  const position=()=>book.marks.reference(focus,selection,pin);
  const stream=el('div','chat-log'),log=el('div','turns'),compose=el('form','compose'),question=el('textarea');
  const toolbar=el('div','focus-line'),identity=el('strong','mini-name');
  const source=el('div','chat-context'),options=el('div','composer-tools');
  const message=el('div','chat-status'),handoff=el('div','handoff');
  const send=btn('','send',()=>submit()),clear=action('New chat','plus',reset,'quiet-action');
  const done=btn('','icon',close,'Close discussion');done.append(icon('x'));
  const disclosure=el('small','chat-scope');
  let includeEarlier=book.stored('share-history',true)!==false;
  channel.setAttribute('aria-label','Answer with');
  for(const [id,name] of Object.entries(providers)){
    const option=el('option','',name);option.value=id;channel.append(option);
  }
  channel.value=provider;
  let catalog=null,loadingModels=false;
  const channelID=()=>provider==='codex'&&live.model?'codex:'+live.model:provider;
  function availableModel(id){
    if(!id||!catalog||Object.hasOwn(catalog.models,id))return id;
    // Only fall back to a model explicitly configured by the user.
    if(!catalog.model||!Object.hasOwn(catalog.models,catalog.model))return id;
    if(provider==='codex')announce('The saved model is unavailable. Check your current model before sending.');
    return catalog.model;
  }
  // Draft-specific choices stay in this reader. Do not change the CLI default.
  function restoreModel(s){
    const model=s.saved?.model;
    if(provider==='codex'&&s.draft&&typeof model==='string'&&(!model||/^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(model))){
      live.model=availableModel(model);
      if(model&&![...channel.options].some(o=>o.value===channelID())){
        const group=channel.querySelector('optgroup')||el('optgroup');
        const option=new Option(model+(catalog?' (unavailable)':''),channelID());
        option.disabled=!!catalog;group.append(option);
        if(!group.parentNode)channel.append(group);
      }
    }
    channel.value=channelID();
  }
  async function loadModels(){
    if(!live?.providers?.codex||catalog||loadingModels)return;
    loadingModels=true;
    try{
      catalog=await bridge.request('/models',null,{timeout:12000});
      const {models,model}=catalog;
      live.model=availableModel(live.model??model);
      channel.querySelector('optgroup')?.remove();
      if(!Object.keys(models).length&&!live.model)return;
      const group=el('optgroup');group.label='Codex models';
      for(const [id,name] of Object.entries(models))group.append(new Option(name,'codex:'+id));
      if(live.model&&!Object.hasOwn(models,live.model)){
        const missing=new Option(live.model+' (unavailable)','codex:'+live.model);
        missing.disabled=true;group.append(missing);
      }
      const base=channel.querySelector('option[value=codex]');
      base.textContent='Codex default';base.after(group);
      channel.value=channelID();onModel();describeSharing();
    }catch{catalog=null}finally{loadingModels=false}
  }
  channel.onfocus=loadModels;
  channel.onchange=()=>{
    const previous=provider,unsent=question.value;
    const [name,model='']=channel.value.split(':');
    provider=name;book.keep('provider',provider);
    if(provider==='codex'){live.model=model;onModel()}
    const next=session();
    if(!next.draft&&unsent&&!next.pending){
      forgetDraft(sessions.get(previous),previous);
      saveDraft(unsent);
    }
    question.value=next.draft;
    message.textContent='';
    if(next.draft&&next.origin){
      if(previous!==provider)openDraft();
      else refresh(true);
      if(provider==='codex'&&next.saved?.model!==model)saveDraft(next.draft);
    }
    else refresh(true);
    typing();
  };
  function session(initial,agent=provider){
    if(!sessions.has(agent)){
      const name='draft:'+agent;
      const record=initial===undefined?book.stored(name,null,true)??book.stored(name,null):initial;
      const text=typeof record==='string'?record:record?.question;
      let origin=null;
      if(record&&sentences.has(record.sid)){
        const current=Object.hasOwn(targets,record.target)&&targets[record.target].ids[0]===record.sid;
        const other=sentences.has(record.compare)&&record.compare!==record.sid?record.compare:'';
        origin={target:current?record.target:record.sid,selection:typeof record.selection==='string'?paperPrefix(record.selection,600):'',compare:other};
        origin.pin=book.marks.reference(origin.target,origin.selection,record.pin)?.target||'';
      }
      const thread=typeof record?.thread==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{3,95}$/.test(record.thread)?record.thread:book.uid();
      const draft=typeof text==='string'?paperPrefix(text,2400):'';
      const pending=agent==='host'&&origin&&draft&&record?.pending===true?
        {...origin,agent,question:draft,history:[],earlier:Array.isArray(record.earlier)?record.earlier.slice(-4):[],
          pasted:typeof record.pasted==='string'?paperPrefix(record.pasted,40000):''}:null;
      const s={thread,turns:[],draft,origin,busy:false,pending,saved:record};
      sessions.set(agent,s);
      if(origin&&draft&&record.thread===thread)restore(s);
    }
    return sessions.get(agent);
  }
  function activate(agent){
    provider=agent;restoreModel(session());book.keep('provider',provider);
    question.value=session().draft;
    message.replaceChildren();
  }
  function restore(s){
    const id=s.thread;
    s.restoring=book.restoreHistory(id).then(history=>{
      if(s.thread!==id)return;
      s.restoring=null;s.unavailable=!history;
      if(!history||!history.length)return;
      const saved=new Set(history.map(t=>t.id));
      s.turns=[...history,...s.turns.filter(t=>!saved.has(t.id))];
      if(s===session()&&isOpen()&&!s.pending)refresh(true);
    });
  }
  // An older reader must not clear the newer question in another window.
  function ownsDraft(name,s){
    const latest=book.stored(name,null);
    return !latest||JSON.stringify(latest)===JSON.stringify(s.saved);
  }
  function forgetDraft(s,agent){
    const name='draft:'+agent;
    if(ownsDraft(name,s))book.keep(name,null);
    book.keep(name,null,true);
    s.draft='';s.saved=s.origin=null;s.unsaved=false;
  }
  function saveDraft(text){
    const s=session(),name='draft:'+provider;
    if(!text){forgetDraft(s,provider);return}
    s.draft=text;s.origin={target:focus,selection,compare,pin};
    s.saved={...s.origin,sid:targets[focus].ids[0],question:text,
      thread:s.thread,pending:!!s.pending,earlier:s.pending?.earlier,pasted:s.pending?.pasted,model:provider==='codex'?live.model:undefined};
    book.keep(name,s.saved,true);
    s.unsaved=!book.keep(name,s.saved);
    if(s.unsaved)message.textContent='Draft storage is unavailable. Keep this window open or copy your text.';
  }
  function openDraft(){
    const s=session(),origin=s.draft&&s.origin;
    if(origin){
      // The overview already discusses the thesis. Focusing the same draft
      // must not silently move the reader from the overview into Claims.
      if(getFocus()!==origin.target)returnTo(origin.target);
      open(origin.target,origin.selection,origin.compare,true,origin.pin);
    }
    else open(getFocus(),'','',false);
  }
  // Keep unfinished handoffs separate from answers, notebook exports and provider history.
  function stashDraft(s,agent){
    const id=book.uid(),saved={...s.saved,id,provider:agent,updated:Date.now()};
    return saved.sid&&saved.question&&book.keep('held:'+id,saved)?'held:'+id:null;
  }
  function holdDrafts(agents){
    const slots=agents.map(agent=>stashDraft(sessions.get(agent),agent));
    if(slots.includes(null)){
      for(const slot of slots)if(slot)book.keep(slot,null);
      return false;
    }
    for(const agent of agents){
      const s=sessions.get(agent);
      forgetDraft(s,agent);s.pending=null;
      sessions.delete(agent);session(null,agent);
      if(provider===agent)question.value='';
    }
    return true;
  }
  function resumeDraft(draft){
    const slot='held:'+draft.id;
    if(!book.stored(slot,null)){announce('This draft was already reopened.');return}
    const dest=Object.hasOwn(providers,draft.provider)?draft.provider:'host';
    const active=session(undefined,dest);
    if(active.busy){announce('Wait for the current reply, then reopen this draft.');return}
    if(provider!==dest&&session().draft&&!session().busy)
      return beforeSwitch([provider],()=>resumeDraft(draft));
    // Stage the outgoing reply. Keep the editor intact until the incoming
    // one has somewhere to live, even if both storage areas are full.
    const backup=active.draft&&stashDraft(active,dest);
    if(active.draft&&!backup){
      announce('Could not save the open question. Both drafts are still here.');return;
    }
    const name='draft:'+dest;
    // Opening an older draft must never remove a different question saved in another window.
    const local=ownsDraft(name,active)&&book.keep(name,draft);
    const tab=book.keep(name,draft,true);
    if(!local&&!tab){
      if(backup)book.keep(backup,null);
      announce('Draft storage is full. Both drafts are still here.');return;
    }
    if(!tab)book.keep(name,null,true);
    if(local)book.keep(slot,null);
    sessions.delete(dest);
    const s=session(draft,dest);
    activate(dest);
    returnTo(s.origin.target);
    open(s.origin.target,s.origin.selection,s.origin.compare,true,s.origin.pin);
    if(!local)message.textContent='This window has a local copy. The saved draft stays in Conversations.';
  }
  function askPassage(key,quote='',anchor='',other){
    if(!Object.hasOwn(targets,key))return openDraft();
    const s=session(),origin=s.origin;
    const use=()=>{message.replaceChildren();open(key,quote,other||'',true,anchor)};
    if(s.busy){
      openDraft();announce('Finish the current question before changing passages.');return;
    }
    if(!s.draft.trim()||!origin)return use();
    if(origin.target===key&&origin.selection===quote&&origin.pin===anchor&&(other===undefined||other===origin.compare))
      return open(key,quote,origin.compare,true,anchor);
    const pending=!!s.pending;
    const name=id=>exhibit(id)?.name||passageRef(targets[id].ids[0]);
    const clip=(s,n)=>s.length>n?paperPrefix(s,n-1)+'…':s;
    const same=name(origin.target)===name(key);
    function subject(id,excerpt,mark){
      if(!same)return name(id);
      if(!excerpt)return targets[id].kind==='Manuscript'?'Full sentence':clip(chosenText(id),65);
      if(mark&&excerpt===quote&&quote===origin.selection&&sentences.has(id)){
        const hit=selectedMatch(id,excerpt,mark)?.occurrence;
        if(hit)return '“'+clip(excerpt,48)+'”   '+occurrenceLabel(hit);
        const a=book.marks.meta({kind:'note',sid:id,target:mark});
        if(a)return '“'+clip(excerpt,48)+'” at character '+(a.start+1);
      }
      return '“'+clip(excerpt,65)+'”';
    }
    const body=switchDraft(pending?[provider]:[],pending?'Waiting for a reply':'Move this draft?',use);
    const fields=el('dl');
    fields.append(el('dt','','From'),el('dd','',subject(origin.target,origin.selection,origin.pin)),
      el('dt','','To'),el('dd','',subject(key,quote,anchor)));
    body.append(fields);
    if(pending)body.append(el('p','','Keep this question and any pasted text in Notes → Conversations on this device. Start a separate question at the new passage.'));
    else if(other)body.append(el('p','','The new question will also compare '+name(other)+'.'));
    else if(origin.compare)body.append(el('p','','Moving the draft removes the comparison with '+name(origin.compare)+'.'));
  }
  function switchDraft(agents,title,use){
    const agent=agents[0]||provider,s=sessions.get(agent),save=!!agents.length;
    const body=popup(title,'switch-draft'),dialog=body.closest('dialog'),details=el('div');
    const row=el('div','line-tools');
    const stay=btn(s.pending?'Resume reply':save?'Keep editing':'Keep original','text-button',()=>{
      dialog.close();activate(agent);
      openDraft();
    });
    const change=btn(save?'Save and switch':'Use new passage','book-save',()=>{
      if(save&&!holdDrafts(agents)){
        change.disabled=true;
        details.append(el('p','','This browser could not save your draft. Keep editing or copy it before switching.'));
        stay.focus();return;
      }
      dialog.close();use();
      if(save)message.textContent='Previous question saved on this device in Notes → Conversations.';
    });
    row.append(stay,change);
    body.append(el('blockquote','',paperPrefix(s.draft,125)+(s.draft.length>125?'…':'')),details,row);
    stay.focus({preventScroll:true});
    return details;
  }
  function reset(confirmed=false){
    if(session().busy||session().pending)return;
    if(confirmed!==true&&question.value.trim()){
      const keep=btn('Keep editing','text-button',()=>{message.replaceChildren();typing()});
      message.replaceChildren('Discard the unsent question? ',keep,'  ',btn('Start new chat','text-button',()=>reset(true)));
      keep.focus({preventScroll:true});return;
    }
    forgetDraft(session(),provider);sessions.delete(provider);session(null);question.value='';compare='';pairing=false;
    message.textContent='';refresh(true);question.focus();
  }
  clear.setAttribute('aria-label','New chat');clear.title='New chat';
  question.setAttribute('autocomplete','off');question.name='question';
  question.rows=1;question.maxLength=2400;question.placeholder='Ask about the reasoning…';
  question.setAttribute('aria-label','Question');
  question.onfocus=()=>{if(!isOpen())openDraft()};
  question.oninput=()=>{saveDraft(question.value);grow();send.disabled=session().busy||!question.value.trim()};
  question.onkeydown=e=>{
    if(e.defaultPrevented||paperComposing(e))return;
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submit()}
  };
  compose.onsubmit=e=>{e.preventDefault();submit()};
  log.setAttribute('role','log');stream.tabIndex=0;
  stream.setAttribute('role','group');stream.setAttribute('aria-label','Conversation and sources');
  message.setAttribute('role','status');
  const editor=el('div','chat-editor');
  const isOpen=()=>container.classList.contains('engaged');
  const toggle=btn('','dock-open',()=>isOpen()?close():openDraft(),'Ask about this passage');
  toggle.id='discuss';toggle.append(icon('chat'),el('span','','Ask'));
  toggle.title='Ask about this passage (A)';
  toggle.setAttribute('aria-expanded','false');
  const note=btn('','icon dock-note',()=>isOpen()?book.newNote(focus,selection,pin):book.newNote(getFocus()),'Add a note');
  note.title='Add a note';note.append(icon('pen'));
  const saved=action('History','book',()=>book.open('threads'),'quiet-action history-open');
  saved.title='Open saved conversations';
  saved.setAttribute('aria-label','History of saved conversations');
  const more=btn('','icon chat-expand',()=>size.expand());
  function expand(on){
    more.replaceChildren(icon(on?'min':'max'));
    more.title=on?'Restore discussion size':'Expand discussion';
    more.setAttribute('aria-label',more.title);
    more.setAttribute('aria-pressed',String(on));
  }
  expand(false);
  question.value=session().draft;
  if(question.value)restoreModel(session());
  options.append(channel,send);
  editor.append(toggle,question,options,note);
  const resumeReply=action('Resume reply','return',openDraft,'resume-reply');
  compose.append(message,editor,disclosure,resumeReply);
  stream.append(source,log);container.append(toolbar,stream,handoff,compose);
  const size=dockSizing({container,book,el,btn,toggle:expand});
  function grow(){
    container.classList.toggle('drafting',!!question.value.trim());
    question.style.height='auto';
    if(isOpen()){
      question.style.height=Math.min(94,question.scrollHeight+2)+'px';
      size.fit();
    }
  }

  let editorWidth;
  new ResizeObserver(()=>{
    const width=question.clientWidth;
    if(width&&width!==editorWidth){editorWidth=width;requestAnimationFrame(grow)}
  }).observe(question);
  const caption=sid=>passageRef(sid,'full');
  const chosenText=key=>targets[key].text||sentences.get(targets[key].ids[0]).text;
  function selectedIds(key,anchor,limit){
    return anchor&&sentences.has(key)?book.marks.span({kind:'note',sid:key,target:anchor},limit):[targets[key].ids[0]];
  }
  function ids(key,extra,anchor){
    const selected=selectedIds(key,anchor,extra?9:10);
    return [...new Set([...selected,...(extra?[extra]:[]),...targets[key].ids])].slice(0,10);
  }
  function selectedMatch(sid,excerpt,anchor){
    if(!anchor||!excerpt||!sentences.has(sid))return;
    const mark=book.marks.meta({kind:'note',sid,target:anchor});
    const match=book.marks.inSource(sid,mark,excerpt);
    if(!match)return;
    const {at,index,total}=match,end=at+excerpt.length,raw=sentences.get(sid).text;
    const occurrence=total>1?{index,total,
      before:Array.from(raw.slice(0,at)).slice(-56).join(''),
      after:Array.from(raw.slice(end)).slice(0,56).join('')}:undefined;
    return {at,occurrence};
  }
  const occurrenceLabel=o=>'Match '+o.index+' of '+o.total+' in this sentence';
  function passage(sid,key,excerpt,anchor){
    const raw=sentences.get(sid).text;
    if(raw.length<=1600)return raw;
    const at=sid===key&&excerpt?(selectedMatch(sid,excerpt,anchor)?.at??raw.indexOf(excerpt)):-1;
    let start=Math.min(Math.max(0,at-Math.floor((1600-(excerpt?.length||0))/2)),raw.length-1600);
    if(/[\uDC00-\uDFFF]/.test(raw[start]))start++;
    return paperPrefix(raw.slice(start),1600);
  }
  function topicText(){
    const works=selectedWorks(focus,selection);
    if(works?.count===1)return (selection+'  '+works.entries[0].entry.replace(/^\[\d+\]\s*/,'')).trim();
    return selection||chosenText(focus);
  }
  function sourceButton(sid){
    const b=btn('','context-sentence',()=>spotlight(sid));
    const text=passage(sid,focus,selection,pin),short=text.length<sentences.get(sid).text.length;
    b.append(el('small','',passageRef(sid)+' / '+tagOf(sid,true)+(short?' / Excerpt':'')));b.title=caption(sid);
    const line=el('span');typeset(line,text);b.append(line);return b;
  }
  let beforeContext;
  function renderContext(){
    for(const q of log.querySelectorAll('.question-text'))q.updateOrigin();
    const t=targets[focus],sid=t.ids[0],items=ids(focus,compare,pin),last=selectedIds(focus,pin).at(-1);
    onPair(isOpen()&&compare?sid:'',isOpen()?compare:'');
    const p=owner.get(sid),ref=passageRef(sid);
    const figure=exhibit(focus,selection);
    const label=btn('','context-label',figure?.open||(()=>spotlight(sid,selection,position())));
    const full=t.kind==='Manuscript'&&!selection?ref:(selection?'Selection':t.kind)+'  ¶'+byNumber(p.id);
    label.append(el('span','full-reference',figure?.title||full),el('span','short-reference',figure?.name||passageRef(sid,'compact')));
    label.title=figure?.title||caption(sid);label.setAttribute('aria-description',label.title);label.append(icon('jump'));
    const pair=action(compare?'Unpair':pairing?'Cancel':'Compare','plus',()=>{
      if(compare){compare='';if(question.value)saveDraft(question.value)}else pairing=!pairing;
      expanded=pairing;
      renderContext();
      (source.querySelector('.compare-picker')||toolbar.querySelector('[aria-pressed]')).focus({preventScroll:true});
      if(!session().turns.length&&!session().pending&&!session().busy)starters();
    },'quiet-action');
    pair.setAttribute('aria-pressed',String(pairing));if(pairing||compare)pair.firstChild.replaceWith(icon('x'));
    pair.disabled=session().busy||!!session().pending;
    pair.title=compare?'Remove comparison':pairing?'Stop comparing':'Compare two sentences';
    const toggle=btn('Context','context-toggle',()=>{
      expanded=!expanded;renderContext();toolbar.querySelector('.context-toggle').focus({preventScroll:true});
    });
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.append(icon('down'));
    toggle.hidden=pairing;
    identity.textContent=provider==='host'||live?.preview?'Ask':providers[provider];
    toggle.title='Review the passages in this question';
    toolbar.replaceChildren(identity,label,toggle,el('span','space'),pair,clear,saved,size.place,more,done);
    if(isOpen()){
      container.classList.toggle('starting',!session().turns.length&&!session().busy&&!session().pending&&!expanded);
      size.fit();
    }
    if(compare||last!==sid){
      const end=last===sid?'':' – '+passageRef(last,'compact');
      label.replaceChildren(passageRef(sid,'compact')+end+(compare?' + '+passageRef(compare,'compact'):''),icon('jump'));
      label.title='Locate '+caption(sid)+(end?' through '+caption(last):'')+(compare?'. Compared with '+caption(compare):'');
      label.setAttribute('aria-description',label.title);
    }
    const wasExpanded=!source.hidden,offset=stream.scrollTop-log.offsetTop;
    if(expanded&&!wasExpanded&&log.lastElementChild?.matches('.exchange'))
      beforeContext={last:log.lastElementChild,offset};
    source.replaceChildren();source.hidden=!expanded;
    if(!expanded){
      if(wasExpanded&&offset<0){
        if(beforeContext?.last===log.lastElementChild)stream.scrollTop=log.offsetTop+beforeContext.offset;
        else showLatest();
      }else stream.scrollTop=log.offsetTop+offset;
      beforeContext=null;return;
    }
    if(pairing){
      const line=el('label','pair-note','Select a second sentence in the paper or ');
      const picker=el('select','compare-picker');
      picker.setAttribute('aria-label','Compare with a sentence');
      picker.add(new Option('choose one here',''));
      for(const [id,s] of sentences)if(id!==sid)
        picker.add(new Option(passageRef(id)+'   '+paperPrefix(normalized(s.text),90),id));
      picker.onchange=()=>{if(picker.value){fromPaper(picker.value);typing()}};
      line.append(picker);source.append(line);
    }
    const extract=el('div','focus-text');extract.dataset.discuss=focus;
    if(t.kind==='Manuscript')extract.classList.add('quotation');
    const match=selectedMatch(focus,selection,pin)?.occurrence;
    if(match)source.append(el('small','occurrence',occurrenceLabel(match)));
    typeset(extract,topicText(),t.kind!=='Manuscript');source.append(extract);
    if(compare){
      const second=btn('','comparison',()=>spotlight(compare));
      second.append(el('strong','',passageRef(compare)+'   '));typeset(second,sentences.get(compare).text);source.append(second);
    }
    const details=el('details','sources'),desc=el('summary','',items.length+' source sentence'+(items.length===1?'':'s'));
    if(t.edges.length)desc.append('  /  '+t.edges.length+' argument link'+(t.edges.length===1?'':'s'));
    const review=assessment(t,compare);
    details.append(desc);
    details.ontoggle=()=>{
      if(!details.open||details.childElementCount!==1)return;
      const body=el('div','context-list');
      if(review){
        const note=(label,value,topic)=>{
          const p=el('p','context-finding'),text=el('span');
          p.append(el('strong','',label));
          if(topic)p.append(typeset(el('b'),topic,true));
          typeset(text,value,true);p.append(text);body.append(p);
        };
        if(review.verdict)note('Claim / '+bundle.status[review.verdict],review.why);
        if(review.expression)note('Calculation','$'+review.expression+'$');
        for(const c of review.checks||[])note('Evidence check / '+bundle.status[c.status],c.why,c.claim);
      }
      for(const id of items)body.append(sourceButton(id));
      for(const i of t.edges){
        const e=r.edges[i],relation=el('p','context-relation');
        relation.append(typeset(el('strong'),nodes.get(e.from).label+' '+kinds[e.kind].toLowerCase()+' '+nodes.get(e.to).label,true),'  ');
        typeset(relation,e.why,true);
        body.append(relation);
      }
      details.append(body);stream.scrollTop=details.offsetTop-8;
    };
    source.append(details);
    stream.scrollTop=0;
  }
  function linkItem(link,turn){
    const {sid,quote,why,relation}=link,b=btn('','answer-link',()=>{
      if(!getSelection().isCollapsed)return;
      const mark=turn.target===sid&&quote===turn.selection?book.marks.reference(sid,quote,turn.pin):undefined;
      spotlight(sid,quote,mark);
      b.setAttribute('aria-pressed','true');
    });
    b.dataset.source=sid;b.setAttribute('aria-pressed','false');
    const line=el('span','link-id');
    line.append(el('strong','',relation),el('span','full-reference',passageRef(sid)),
      el('span','short-reference',passageRef(sid,'compact')),icon('jump'));
    const q=el('span','citation-text');typeset(q,quote||sentences.get(sid).text);
    q.dataset.discuss=sid;
    const reason=typeset(el('span','link-why'),why,true);reason.dataset.discuss=sid;
    const whyLine=el('span','source-meaning');
    whyLine.append(el('strong','','AI interpretation'),reason);
    b.append(line,q,whyLine);
    b.title='View in paper — '+caption(sid);
    b.setAttribute('aria-description',b.title);
    return b;
  }

  function replySources(turn){
    const sources=el('div','reply-sources'),head=el('div','source-top'),track=el('div','source-track');
    const cards=turn.links.map(link=>linkItem(link,turn));
    let before=0,index=0;
    const see=action('Sources','book',()=>{
      const shown=sources.classList.toggle('showing');
      see.setAttribute('aria-expanded',String(shown));
      size.fit();
      if(shown){
        before=stream.scrollTop;
        const active=cards.findIndex(c=>c.getAttribute('aria-pressed')==='true');
        move(active<0?index:active);
        const box=sources.getBoundingClientRect(),log=stream.getBoundingClientRect();
        if(box.bottom>log.bottom)stream.scrollTop+=Math.min(box.top-log.top-8,box.bottom-log.bottom+8);
      }else stream.scrollTop=before;
    },'show-quotes');
    see.append(icon('down'));
    see.setAttribute('aria-expanded','false');
    see.title='Read the passages behind this answer';
    head.append(see);
    track.append(...cards);
    sources.append(head,track);
    const count=el('span','source-count');
    const previous=btn('','source-prev',()=>stepTo(index-1),'Previous source');
    const next=btn('','source-next',()=>stepTo(index+1),'Next source');
    function mark(i){
      if(index===i&&count.textContent)return;
      index=i;
      cards.forEach((c,j)=>c.classList.toggle('current-source',i===j));
      count.textContent=(i+1)+' / '+cards.length;
      previous.disabled=!i;next.disabled=i===cards.length-1;
      if(cards.length>1)track.dataset.edge=next.disabled?'end':'start';
    }
    function move(i){
      mark(Math.min(cards.length-1,Math.max(0,i)));
      track.scrollLeft=cards[index].offsetLeft;
    }
    function stepTo(i){
      // Previewing sources keeps the paper still. After an explicit jump the arrows follow it.
      const linked=track.querySelector('[aria-pressed=true]');
      move(i);
      if(linked&&linked!==cards[index])cards[index].click();
    }
    if(cards.length>1){
      previous.append(icon('prev'));next.append(icon('next'));
      count.setAttribute('aria-live','polite');
      head.append(count,previous,next);
      // The native scroll track also works with touch, a trackpad and keyboard focus.
      track.onclick=e=>{
        const card=e.target.closest('.answer-link');
        if(card&&sources.classList.contains('showing')&&getSelection().isCollapsed)move(cards.indexOf(card));
      };
      track.onscroll=()=>{
        if(!sources.classList.contains('showing'))return;
        const step=cards[1].offsetLeft-cards[0].offsetLeft;
        if(step>0)mark(Math.min(cards.length-1,Math.max(0,Math.round(track.scrollLeft/step))));
      };
      track.onkeydown=e=>{
        if(!sources.classList.contains('showing')||!['ArrowLeft','ArrowRight'].includes(e.key)||
           e.metaKey||e.altKey||e.ctrlKey||e.shiftKey)return;
        e.preventDefault();e.stopPropagation();
        stepTo(cards.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1));
        cards[index].focus({preventScroll:true});
      };
    }
    return sources;
  }

  function renderTurn(turn){
    const item=el('article','exchange'),origin=targets[turn.target];
    item.turn=turn;
    const q=el('div','question-text');
    const label=el('button','context-label');label.type='button';
    let focused;
    q.updateOrigin=()=>{
      const matches=turn.target===focus&&turn.selection===selection&&turn.compare===compare&&turn.pin===pin;
      if(focused===matches)return;
      focused=matches;
      label.hidden=matches&&!turn.compare;
      if(label.hidden)return;
      if(matches){
        const sid=turn.compare;
        label.replaceChildren('Compared with '+passageRef(sid),icon('jump'));
        label.title='Locate '+caption(sid);
        label.onclick=()=>spotlight(sid);
      }else{
        label.textContent=(turn.selection?'Selected text':origin.kind)+'  /  '+passageRef(origin.ids[0],'compact')+
          (turn.compare?' and '+passageRef(turn.compare,'compact'):'');
        label.title='Ask again about '+origin.kind.toLowerCase();
        label.onclick=()=>askPassage(turn.target,turn.selection,turn.pin,turn.compare);
      }
    };
    q.updateOrigin();q.append(label,typeset(el('p'),turn.question,true));
    const answer=typeset(el('p','answer'),turn.answer,true);answer.dataset.discuss=turn.target;
    const agent=el('div','agent-name',live?.preview?'Offline example':turn.model||(provider==='host'?'Imported reply':providers[provider]));
    const thread=session().thread;
    const jump=action('Continue in Codex','jump',()=>book.openCodex(thread,turn.id),'quiet-action open-codex');
    const head=el('div','reply-origin');head.append(agent,el('span','space'),jump);
    item.append(q,head,answer);
    item.append(replySources(turn));
    const actions=el('div','exchange-actions');
    actions.append(action('Save as note','pen',()=>book.saveTurn(turn),'quiet-action save-turn'),
      action('Read paragraph','book',()=>read(item.querySelector('.answer-link[aria-pressed=true]')?.dataset.source||turn.links[0].sid),'quiet-action'),
      action('Copy answer','copy',()=>copyText(turn.answer+'\n\n'+turn.links.map(v=>
        '['+v.sid+'] '+v.relation+' — '+(v.quote||sentences.get(v.sid).text)+'\n'+v.why).join('\n\n'),'Answer copied.'),'quiet-action'));
    item.append(actions);log.append(item);
  }
  // Suggestions only fill the editor. Passage connections live on the map.
  function starters(){
    log.replaceChildren();
    if(pairing)return;
    const t=targets[focus],sid=t.ids[0],within=ids(focus,compare,pin);
    const questions=(r.readingLinks||[]).filter(v=>v.question&&v.from===sid&&within.includes(v.to)
      &&(!compare||v.to===compare)).map(v=>v.question);
    const wrap=el('div','starters');
    if(selection||!(/^(step|node|term|claim|overview):/.test(focus)||t.kind==='Manuscript'))questions.length=0;
    if(!questions.length)questions.push(
      compare?'Do the conditions and outcomes match?':
      selectedWorks(focus,selection)?'Which claim does this citation support, and what still needs checking?':
      selection&&focus.startsWith('figure:')?'What does this value measure, and which claim does it support?':
      selection?'How does this passage support the main claim?':
      /^(rewrite|issue):/.test(focus)?'What is the smallest edit that resolves this issue?':
      /^(summary|move|group|bridge|rest):/.test(focus)?'How do the sentences build the main point?':
      t.kind==='Experiment'?'What did the authors hold constant?':
      t.kind.startsWith('Prior work')?'What does the citation establish here?':
      'Which passage best supports this point?');
    for(const q of questions.slice(0,2))wrap.append(action(q,'return',()=>{
      question.value=q;question.oninput();question.focus();
    },'starter'));
    const origin=el('p','draft-source');
    typeset(origin,topicText(),t.kind!=='Manuscript');
    wrap.append(origin);
    log.append(wrap);
  }
  function renderHandoff(){
    const s=session(),turn=s.pending;
    if(turn&&turn===handoff.turn)return; // Preserve paste focus and selection on refresh.
    handoff.turn=turn;
    handoff.replaceChildren();handoff.hidden=!turn;
    if(!turn)return;
    const prompt=el('div','pending-prompt'),show=btn(turn.question,'',()=>{
      show.setAttribute('aria-expanded',String(show.getAttribute('aria-expanded')!=='true'));
    });
    show.setAttribute('aria-expanded','false');
    const again=btn('Copy again','text-button',async()=>{
      if(s.restoring)await s.restoring;
      if(s.pending!==turn||s!==session())return;
      if(s.unavailable){announce('Reconnect to load the earlier answers before copying.');return}
      // A reload must never add answers that arrived after the original copy.
      const history=turn.history.length?turn.history:turn.earlier.map(id=>s.turns.find(t=>t.id===id)).filter(Boolean);
      if(history.length!==turn.earlier.length){announce('An earlier answer is unavailable. Cancel and review the question before copying.');return}
      if(await copyText(portable({...turn,history}))&&s.pending===turn&&s===session()){
        promptCopied();show.setAttribute('aria-expanded','false');handoff.scrollTop=0;typing();
      }
    });
    prompt.append(show,again);
    const box=el('textarea');box.rows=2;box.placeholder='Paste the JSON reply here';
    box.maxLength=40000;
    box.value=turn.pasted||'';box.oninput=()=>{
      message.replaceChildren();box.removeAttribute('aria-invalid');turn.pasted=box.value;saveDraft(s.draft);
    };
    box.setAttribute('aria-label','Paste reply');
    function cancel(){
      s.pending=null;message.replaceChildren();saveDraft(s.draft);refresh(false);typing();
    }
    const row=el('div','composer-tools');
    row.append(btn('Cancel','quiet-action',()=>{
        if(!box.value.trim()){cancel();return}
        const keep=btn('Keep editing','text-button',()=>{message.replaceChildren();typing()});
        message.replaceChildren('Discard the pasted reply? ',keep,'  ',btn('Discard reply','text-button',cancel));
        keep.focus({preventScroll:true});
      }),
      el('span','space'),book.codexLink('Open Codex'),btn('Add reply','send',()=>{
        try{
          const parsed=JSON.parse(box.value.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
          finish(s,turn,parsed);typing();
        }catch(error){
          const reason=error instanceof SyntaxError?'Paste the full JSON reply, including its braces.':error.message;
          box.setAttribute('aria-invalid','true');
          message.replaceChildren(reason+' ',btn('Copy fix request','text-button',()=>{
            const allowed=ids(turn.target,turn.compare,turn.pin).join(', ');
            const prompt='Reformat your previous reply as one JSON object only. Keep the answer under 2,400 characters. '+
              'Use the keys "answer" and "links". Include 1 to 4 links, each with "sid", "relation", "quote" and "why". '+
              'Use only these source IDs from the question: '+allowed+'. Choose a relation from '+protocol.relations.join(', ')+
              '. Quote the passage exactly. If the sources do not support the claim, explain that limit. Never invent a citation.';
            copyText(prompt,'Copied. Paste this request in the same chat, then replace the reply here.');
          }));typing();
        }
      }));
    const tip=el('small','paste-step','Paste your question in your AI chat, then bring the JSON reply here.');
    tip.setAttribute('role','status');
    handoff.append(prompt,tip,box,row);
  }
  function promptCopied(){
    handoff.querySelector('.paste-step').textContent='Copied. Paste into your AI chat, then bring the JSON reply here.';
    if(handoff.querySelector('textarea').value)announce('Question copied. Your pasted reply is still here.');
  }
  function accessIssue(){
    if(provider==='host')return '';
    return session().blocked??(live?.signedOut?.includes(provider)?401:live?.intelOnly?.includes(provider)?424:
      live?.unverified?.includes(provider)&&live.planOnly?402:'');
  }
  function useChat(){
    if(provider==='host'||session().busy)return;
    const current=session();
    if(session(undefined,'host').draft)return beforeSwitch(['host'],useChat);
    // Carry this conversation, never an unrelated manual exchange. Copying
    // to the clipboard still needs a separate action in the new composer.
    sessions.delete('host');
    const next=session(null,'host');
    next.thread=current.thread;next.turns=current.turns.slice();
    channel.value='host';channel.onchange();
    if(current.restoring)restore(next);
  }
  function describeSharing(){
    const model=channel.value.startsWith('codex:')?channel.selectedOptions[0]?.text:live?.model;
    const name=provider==='codex'&&model?'Codex / '+model:providers[provider];
    channel.title=name;
    const countEarlier=includeEarlier?Math.min(4,session().turns.length):0;
    const shared=countEarlier?'your question, sources and '+(countEarlier===1?'one earlier exchange':countEarlier+' earlier exchanges'):'your question and sources';
    disclosure.textContent=live?.preview?'Offline preview. Try reply shows the saved explanation of this passage. No AI request is sent.':
      provider==='host'?'Copies '+shared+'.':
      name+' receives '+shared+'. Usage may apply.';
    if(focus.startsWith('figure:')){
      const f=exhibit(focus);
      disclosure.textContent+=f?.table?' Includes the caption and transcribed table cells.':f?.source?' Includes the caption only.':' The image stays local.';
    }
    const count=selectedWorks(focus,selection)?.count;
    if(count&&!live?.preview)disclosure.textContent+=count===1?' Includes the selected bibliography entry.':
      ' Includes '+(count>8?'8 of ':'')+count+' bibliography entries.';
    const issue=accessIssue();
    if(issue&&!session().busy){
      const hint=issue===401?'Sign in to '+providers[provider]+' to send.':issue===424?
        'Update the CLI or Node.js for Apple silicon.':issue===422?
        'Choose an available model.':'Check your plan in Settings.';
      disclosure.replaceChildren(message.textContent?'':hint+' ',btn('Use current chat','text-button use-chat',useChat));
    }else if(live?.unverified?.includes(provider)&&!live.planOnly)
      disclosure.textContent='Check your CLI billing method before sending. '+disclosure.textContent;
    if(!issue&&!live?.preview&&!session().busy)
      disclosure.append(' ',btn('Preview','preview-question',previewQuestion,'Preview question and sources'));
  }
  function refresh(scroll=false){
    const s=session(),local=provider!=='host';
    if(isOpen())loadModels();
    question.placeholder=s.pending?'Add your reply…':s.turns.length?'Ask a follow-up…':container.clientWidth<440?'Ask here…':'Ask about this passage…';
    if(pairing)expanded=true;
    if(!live||live.agent==='host'){channel.hidden=true;channel.disabled=true}
    renderContext();
    // Appending a reply should not typeset every earlier equation again.
    let i=0;
    while(i<s.turns.length&&log.children[i]?.turn===s.turns[i])i++;
    while(log.childElementCount>i)log.lastElementChild.remove();
    for(;i<s.turns.length;i++)renderTurn(s.turns[i]);
    if(!s.turns.length&&!s.busy&&!s.pending)starters();
    if(s.busy)log.append(el('p','thinking',providers[provider]+' is reading the selected passages…'));
    renderHandoff();
    question.disabled=!!s.pending||s.busy;channel.disabled=s.busy||!live||!!s.pending;clear.disabled=s.busy;
    container.classList.toggle('pending',!!s.pending);container.classList.toggle('waiting',s.busy);
    clear.hidden=!s.turns.length||!!s.pending;
    const label=live?.preview?'Try reply':!local?'Copy question':accessIssue()?'Retry send':'Send';
    send.replaceChildren(icon(local||live?.preview?'send':'copy'),label);
    send.disabled=s.busy||!question.value.trim();
    editor.hidden=false;send.setAttribute('aria-label',label);send.title=label;
    describeSharing();
    if(!local)compose.insertBefore(disclosure,message);
    else compose.append(disclosure);
    disclosure.hidden=!!s.pending;
    grow();
    if(scroll)showLatest();
  }
  function showLatest(){
    const item=log.lastElementChild,answer=item?.querySelector('.answer');
    if(expanded||!item){stream.scrollTop=0;return}
    let first=item;
    // Keep a short question in view. A long one must not push the reply
    // below the fold when it arrives or the reader resumes from History.
    if(answer&&answer.offsetTop-item.offsetTop+Math.min(container.classList.contains('mini-ask')?188:72,answer.offsetHeight)>stream.clientHeight){
      const origin=item.querySelector('.reply-origin');
      first=stream.clientHeight>=origin.offsetHeight+50?origin:answer;
    }
    stream.scrollTop=first.offsetTop-(first===item?0:6);
  }
  function select(key,excerpt='',other='',anchor=''){
    if(!Object.hasOwn(targets,key))return;
    const {pending,busy,origin}=session();
    if(pending){key=pending.target;excerpt=pending.selection;other=pending.compare;anchor=pending.pin}
    if(key!==focus)message.textContent='';
    focus=key;selection=paperPrefix(excerpt,600);compare=other;pin=anchor;pairing=false;expanded=!!selection||!!other;
    // Focusing a restored draft is a read. A newer question from another
    // window must survive until the user actually edits or moves this one.
    if(isOpen()&&question.value&&!busy&&!pending&&
      (!origin||focus!==origin.target||selection!==origin.selection||compare!==origin.compare||pin!==origin.pin))
      saveDraft(question.value);
    toggle.setAttribute('aria-expanded',String(isOpen()));
    refresh(true);
  }
  function fromPaper(sid){
    if(pairing&&sid===targets[focus].ids[0]){announce('Choose a different sentence.');return}
    if(pairing){
      compare=sid;pairing=false;expanded=true;
      if(question.value)saveDraft(question.value);
      renderContext();
      if(!session().turns.length&&!session().pending&&!session().busy)starters();
    }else select(sid);
    spotlight(sid);
  }
  // Mirror discussion.context. Saved analysis must stay separate from quotations.
  function assessment(t,compare){
    const info={},claim=r.claims?.find(c=>c.id===(t.claim||t.node)),expression=nodes.get(t.node)?.expression;
    if(claim)Object.assign(info,{verdict:claim.verdict,why:paperPrefix(claim.why,700)});
    if(expression)info.expression=paperPrefix(expression,700);
    const a=t.checks||[],b=targets[compare]?.checks||[];
    const indices=[...new Set([...a.slice(0,1),...b,...a])].slice(0,2);
    if(indices.length)info.checks=indices.map(i=>{
      const c=r.checks[i];return {claim:paperPrefix(c.claim,250),status:c.status,why:paperPrefix(c.why,600)};
    });
    return Object.keys(info).length?info:undefined;
  }
  // Construct a portable prompt without local paths, server credentials or PDF bytes.
  function portable(turn){
    const included=ids(turn.target,turn.compare,turn.pin);
    const t=targets[turn.target],bibliography=selectedWorks(turn.target,turn.selection),data={
      bibliography,
      target:{kind:t.kind,text:paperPrefix(chosenText(turn.target),2000),primary:t.ids[0]},
      passages:included.map(sid=>{
        const s=sentences.get(sid),row={sid,section:paperPrefix(owner.get(sid).section,120),text:passage(sid,turn.target,turn.selection,turn.pin)};
        if(row.text.length<s.text.length)row.partial=true;
        const titles=s.cites?.slice(0,3).map(k=>doc.references?.[k]?.title).filter(Boolean);
        if(!bibliography&&titles?.length)row.cited_titles=titles.map(v=>paperPrefix(v,150));
        let budget=sid===t.ids[0]?1400:420;
        for(const {after,tex,key,aliases} of doc.displays||[]){
          if(after!==sid)continue;
          const item={after,tex,key:key||undefined,aliases:aliases?.length?aliases:undefined};
          const size=Array.from(JSON.stringify(item)).length;
          if(size>budget){row.equations_omitted=(row.equations_omitted||0)+1;continue}
          (row.equations??=[]).push(item);budget-=size;
        }
        const figs=(r.exhibits||[]).filter(f=>f.at.includes(sid)).map(f=>f.title.split(/\s*[·—]\s*/,2)[0]);
        if(figs.length)row.references=figs.slice(0,4);
        return row;
      }),
      review_connections:t.edges.map(i=>{
        const e=r.edges[i],n=nodes.get(e.from);
        const ends=included.includes(e.fromSid)&&included.includes(e.toSid)?{from_sid:e.fromSid,to_sid:e.toSid}:{};
        return {...ends,from:paperPrefix(n.label,130),basis:n.basis||'unknown',to:paperPrefix(nodes.get(e.to).label,130),
          relation:kinds[e.kind],scope:e.status||'unspecified',reason:paperPrefix(e.why,275)};
      }),
      question:turn.question,previous_turns:turn.history.map(h=>({question:paperPrefix(h.question,500),
        answer:paperPrefix(h.answer,900),source:targets[h.target].ids[0]}))
    };
    if(!t.text)data.target.text=data.passages[0].text;
    if(turn.target.startsWith('figure:'))data.target.table=exhibit(turn.target)?.table;
    if(t.claim&&turn.target!=='claim:'+t.claim)data.target.claim=paperPrefix(chosenText('claim:'+t.claim),600);
    data.reviewer=assessment(t,turn.compare);
    if(turn.compare)data.target.compare=turn.compare;
    const selected=selectedIds(turn.target,turn.pin);
    if(selected.length>1)data.target.through=selected.at(-1);
    if(turn.selection){
      data.reader_excerpt=turn.selection;
      data.target.occurrence=selectedMatch(turn.target,turn.selection,turn.pin)?.occurrence;
    }
    if(bundle.sourceNote)data.coverage=bundle.sourceNote;
    return protocol.guide+'\nINPUT\n'+JSON.stringify(data);
  }
  function finish(s,turn,result,active=turn){
    const allowed=ids(active.target,active.compare,active.pin);
    const valid=(text,max)=>typeof text==='string'&&text.trim().length>0&&text.length<=max&&!/[\0\uD800-\uDFFF]/u.test(text);
    if(!valid(result?.answer,2400))throw Error('Include an answer of up to 2,400 characters.');
    if(!Array.isArray(result.links)||!result.links.length||result.links.length>4)throw Error('Include one to four source links.');
    const links=result.links.map((v,i)=>{
      const label='Link '+(i+1);
      if(!allowed.includes(v?.sid))throw Error(label+' must use one of the source IDs in the question.');
      if(!protocol.relations.includes(v.relation))throw Error(label+' needs a relation from the supplied list.');
      if(!valid(v.why,800))throw Error(label+' needs a reason of up to 800 characters.');
      if(typeof v.quote!=='string'||v.quote.length>1600)throw Error(label+' needs a quote of up to 1,600 characters.');
      const quote=passage(v.sid,turn.target,turn.selection,turn.pin).includes(v.quote)?v.quote:'';
      return {sid:v.sid,quote,why:v.why,relation:v.relation};
    });
    const reply={target:turn.target,question:turn.question,selection:turn.selection,compare:turn.compare,pin:turn.pin,answer:result.answer,links};
    if(turn.agent==='codex'&&result.model)reply.model=result.model;
    s.turns.push(reply);reply.id=book.record(reply,turn.agent,s.thread);
    forgetDraft(s,turn.agent);
    s.busy=false;s.pending=null;s.blocked='';
    if(s!==session()){announce('Reply ready in '+providers[turn.agent]+'.');return}
    expanded=focus!==turn.target||selection!==turn.selection||compare!==turn.compare||pin!==turn.pin;
    question.value='';message.textContent='';refresh(true);
    if(!isOpen())announce('Reply ready. Open Ask to read it.');
  }
  function composeTurn(text){
    return {target:focus,question:text,compare,selection,pin,agent:provider,
      history:includeEarlier?session().turns.slice(-4).map(({target,question,answer})=>({target,question,answer})):[]};
  }
  function requestBody(turn){
    const {pin:localPin,...payload}=turn;
    const match=selectedMatch(turn.target,turn.selection,localPin);
    if(match&&(match.occurrence||sentences.get(turn.target).text.length>1600))
      payload.at=Array.from(sentences.get(turn.target).text.slice(0,match.at)).length;
    const selected=selectedIds(turn.target,turn.pin);
    if(selected.length>1)payload.through=selected.at(-1);
    return payload;
  }
  async function previewQuestion(){
    const s=session(),agent=provider,copy=agent==='host';
    const body=popup(copy?'Before you copy':'Before sending to '+providers[agent],'storage sharing');
    const dialog=body.closest('dialog'),status=el('p'),details=el('div');
    const text=question.value.trim(),earlier=el('input');
    const current=()=>dialog.open&&details.isConnected&&session()===s&&provider===agent;
    status.setAttribute('role','status');
    body.append(el('blockquote','',text||'Your question will appear here.'),status,details);
    const back=btn('Back to question','book-save',()=>{dialog.close();typing()});
    const controls=el('div','line-tools');controls.append(back);body.append(controls);
    if(s.restoring)await s.restoring;
    if(!current())return;
    if(s.unavailable){status.textContent='Reconnect to load the conversation. Nothing was sent.';return}
    const count=Math.min(4,s.turns.length);
    if(count){
      const line=el('label','include-earlier');
      earlier.type='checkbox';earlier.checked=includeEarlier;
      line.append(earlier,'Include '+(count===1?'the last exchange':'the last '+count+' exchanges'));
      status.before(line,el('small','','Applies to new questions about this paper in this reader.'));
      earlier.onchange=()=>{
        includeEarlier=earlier.checked;
        if(!book.keep('share-history',includeEarlier))announce('This choice lasts until you close the reader.');
        describeSharing();draw();
      };
    }
    let revision=0;
    async function draw(){
      const turn=composeTurn(text||'[Your question]'),stamp=++revision;
      status.textContent='Preparing a local preview…';details.replaceChildren();
      try{
        const prompt=copy?portable(turn):(await bridge.request('/discuss/preview',requestBody(turn),{timeout:8000})).prompt;
        if(!current()||stamp!==revision)return;
        const data=JSON.parse(prompt.slice(prompt.indexOf('\nINPUT\n')+7));
        const passages=el('details'),n=data.passages.length;
        passages.append(el('summary','',n+(n===1?' source passage':' source passages')));
        for(const p of data.passages){
          passages.append(el('h3','',passageRef(p.sid)),typeset(el('p'),p.text));
        }
        const raw=el('details','transfer-preview'),area=el('textarea');
        area.readOnly=true;area.spellcheck=false;area.setAttribute('aria-label','Full prompt');area.value=prompt;
        raw.append(el('summary','',text?'Full prompt':'Sample prompt'),area);
        status.textContent=copy?'Your clipboard is unchanged. Copy question includes the passages and analysis below.':
          'Nothing was sent. The prompt includes the selected passages and related analysis.';
        if(data.target.occurrence)details.append(el('p','occurrence',occurrenceLabel(data.target.occurrence)));
        details.append(passages);
        if(data.previous_turns.length){
          const history=el('details');history.append(el('summary','','Earlier messages'));
          for(const t of data.previous_turns)history.append(el('h3','',t.question),el('p','',t.answer));
          details.append(history);
        }
        details.append(raw);
      }catch{
        if(current()&&stamp===revision)status.textContent='Could not prepare the preview. Nothing was sent.';
      }
    }
    draw();
  }
  async function submit(){
    const s=session(),text=question.value.trim();
    if(!text||s.busy||s.pending||!focus)return;
    if(!isOpen()){openDraft();return}
    if(provider==='codex'&&channel.selectedOptions[0]?.disabled){
      message.textContent='The saved model is unavailable. Select a model to continue.';
      channel.focus();return;
    }
    if(s.unavailable&&!s.restoring)restore(s);
    if(s.restoring){
      const draft=s.saved,at=focus,model=channel.value;
      message.textContent='Restoring this conversation…';
      await s.restoring;
      if(message.textContent==='Restoring this conversation…')message.textContent='';
      if(s!==session()||s.busy||s.pending||!isOpen()||draft!==s.saved||at!==focus||model!==channel.value)return;
      if(s.unavailable){message.textContent='Could not load the conversation. Your question is still here. Retry when connected.';return}
    }
    const turn=composeTurn(text);
    message.textContent='';
    const selected=selectedIds(focus,pin);
    if(live?.preview){
      const refs=[...new Set([selected[0],compare,selected.at(-1),...selected].filter(Boolean))].slice(0,4);
      const links=refs.map(sid=>{
        const p=owner.get(sid),i=p.sentences.findIndex(x=>x.id===sid);
        const move=r.flow.find(f=>f.id===p.id)?.moves?.[i];
        return {sid,relation:'states',quote:passage(sid,turn.target,turn.selection,turn.pin),
          why:paperPrefix(move||'',800)||'This is the selected sentence in the paper.'};
      });
      const flow=r.flow.find(f=>f.id===owner.get(refs[0]).id);
      const review=assessment(targets[focus],compare);
      const value=focus.startsWith('figure:')&&selection;
      const details=value?[selection,links[0].why]:[review?.why||flow?.tldr||flow?.point||links[0].why,...(review?.checks||[]).map(c=>c.why)];
      const answer='From the saved review\n'+paperPrefix([...new Set(details)].join('\n\n'),2200);
      finish(s,turn,{answer,links});return;
    }
    if(provider==='host'){
      turn.earlier=includeEarlier?s.turns.slice(-4).map(t=>t.id):[];
      s.pending=turn;saveDraft(s.draft);expanded=false;refresh(false);typing();
      if(await copyText(portable(turn))&&s.pending===turn&&s===session())promptCopied();
      return;
    }
    s.busy=true;refresh(true);
    try{
      let sent;
      const result=await bridge.request('/discuss',requestBody(turn),{sent:context=>{sent=context}});
      if(live.signedOut)live.signedOut=live.signedOut.filter(id=>id!==turn.agent);
      if(live.intelOnly)live.intelOnly=live.intelOnly.filter(id=>id!==turn.agent);
      if(live.planOnly&&live.unverified)live.unverified=live.unverified.filter(id=>id!==turn.agent);
      finish(s,turn,result,sent);
    }catch(error){
      const code=error.status;
      s.busy=false;
      if([401,402,422,424].includes(code))s.blocked=code;
      if(code===422&&turn.agent==='codex')catalog=null;
      const name=providers[turn.agent];
      if(s!==session()){announce('Your '+name+' question needs attention. Switch back to retry.');return}
      message.textContent=code===409?'A review is still running. Try again shortly.':
        code===401?'Sign in to '+name+' and retry, or choose Current AI chat.':
        code===402?'Could not verify your '+name+' plan. Nothing was sent to the provider. Check Settings or choose Current AI chat.':
        code===424?'Your question stayed here. Update the CLI or Node.js for Apple silicon, then retry or choose Current AI chat.':
        code===403||code===412?'Reconnect with the local link for this paper. Your question is saved.':
        code===422?'This provider or model is unavailable. Choose another or copy the question.':
        error.name==='TypeError'?'Local reader offline. Reopen this paper with the skill and retry. Your draft is saved.':
        code===504?name+' timed out. Try a narrower question.':
        code===400?'Check the length of your question and selection.':
        'No usable reply from '+name+'. Check CLI sign-in or choose Current AI chat to copy your question.';
      refresh(false);
      if(!isOpen())announce('Your question needs attention. Open Ask to retry.');
    }
  }
  function beforeSwitch(keep,use){
    const more=keep.length>1;
    const body=switchDraft(keep,more?'Save both drafts before switching?':'Save this draft before switching?',use);
    body.append(el('p','','Keep '+(more?'both questions':'this question')+' and any pasted text in Notes → Conversations on this device. Nothing will be sent.'));
  }
  function resume(agent,turns,thread){
    if(!turns.length)return;
    const dest=Object.hasOwn(providers,agent)?agent:'host';
    const s=session(undefined,dest);
    if(s.busy){announce('Wait for the current reply, then reopen this conversation.');return}
    const keep=[];
    if(provider!==dest&&session().draft&&!session().busy)keep.push(provider);
    if(s.draft&&s.thread!==thread)keep.push(dest);
    if(keep.length)return beforeSwitch(keep,()=>resume(agent,turns,thread));
    activate(dest);
    s.thread=thread;s.turns=turns;s.unavailable=false;s.restoring=null;
    const t=turns.at(-1);
    const origin=s.draft&&s.origin||t;
    returnTo(origin.target);
    open(origin.target,origin.selection,origin.compare,true,origin.pin);
    // Restoring a conversation should expose the last answer immediately.
    // Keep both source highlights. Their full text remains under Context.
    expanded=false;refresh(true);
    if(dest!==agent)announce('Original provider unavailable. Continue in your current AI chat.');
  }
  function conceal(){
    onPair('','');pairing=false;
    size.reset();
    question.blur();toggle.setAttribute('aria-expanded','false');
    grow();
  }
  function typing(){
    if(!question.disabled)question.focus({preventScroll:true});
    else if(session().pending)handoff.querySelector('textarea')?.focus({preventScroll:true});
  }
  function follow(target){
    if(pairing||session().busy||session().pending||question.value.trim()||target===focus||!targets[target])return;
    select(target);
  }
  function exitWarning(){
    for(const s of sessions.values()){
      if(s.busy)return 'Your request is still running. Leaving now can lose the reply and may still use your AI plan.';
      if(s.unsaved)return 'This browser could not save a question draft. Copy your text before leaving.';
    }
  }
  return {select,askPassage,fromPaper,resume,resumeDraft,conceal,typing,follow,fit:size.fit,exitWarning,ask:()=>isOpen()?typing():openDraft(),current:()=>focus,pairing:()=>pairing};
}

// Keep the chosen size independent of temporary keyboard and window changes.
// The handle works with one pointer, arrow keys, or a tap for size controls.
function dockSizing({container,book,el,btn,toggle}){
  const reader=container.parentElement,desk=reader.parentElement;
  const handle=el('div','ask-resize'),tools=el('div','size-tools');
  handle.tabIndex=0;handle.setAttribute('role','separator');
  handle.setAttribute('aria-orientation','horizontal');
  handle.setAttribute('aria-controls','discussion page');
  handle.setAttribute('aria-label','Resize discussion');
  handle.title='Drag or use arrow keys to resize. Click for sizes.';
  handle.setAttribute('aria-description',handle.title);
  tools.hidden=true;
  container.prepend(handle,tools);
  const open=()=>container.classList.contains('engaged');
  const atlas=desk.querySelector('#atlas');
  let preferMini=book.stored('ask-layout','mini')==='mini';
  const mini=()=>container.classList.contains('mini-ask');
  const place=btn('Mini','ask-place',()=>{
    preferMini=!preferMini;
    book.keep('ask-layout',preferMini?'mini':'below');
    large(false);hide();fit();
    place.focus({preventScroll:true});
  });
  function position(){
    // The same log and textarea stay mounted when docking or narrowing the window.
    const room=atlas.clientWidth-32;
    const allowed=innerWidth>760&&room>=380&&reader.clientHeight>=520&&!desk.classList.contains('with-panel');
    const small=allowed&&preferMini&&open();
    if(!small&&mini())corner();
    container.classList.toggle('mini-ask',small);
    place.hidden=!allowed;
    const title=small?'Move below paper':'Open mini panel';
    if(place.title!==title){
      place.textContent=small?'Dock':'Mini';
      place.title=title;
      place.setAttribute('aria-description',title);
      bar.title=small?'Drag to move. Double-click the title bar to return to the corner.':'';
      handle.setAttribute('aria-description',handle.title+(small?' Use Left or Right to move to a corner.':''));
    }
    if(small)container.style.setProperty('--mini-width',Math.min(room,container.classList.contains('roomy')?640:432)+'px');
    else container.style.removeProperty('--mini-width');
  }
  // A reader can move the panel clear of a diagram without putting a new window on the desktop.
  const bar=container.querySelector('.focus-line');
  const move=(x,y)=>{
    container.style.setProperty('--ask-x',x+'px');
    container.style.setProperty('--ask-bottom',y+'px');
  };
  function corner(){
    container.style.removeProperty('--ask-x');
    container.style.removeProperty('--ask-bottom');
  }
  let moving;
  bar.onpointerdown=e=>{
    if(!mini()||!e.isPrimary||e.button!==0||e.target.closest('button'))return;
    const box=container.getBoundingClientRect();
    moving={id:e.pointerId,x:box.left-e.clientX,y:reader.clientHeight-box.bottom+e.clientY};
    bar.setPointerCapture(e.pointerId);e.preventDefault();
  };
  bar.onpointermove=e=>{if(moving&&moving.id===e.pointerId)move(moving.x+e.clientX,moving.y-e.clientY)};
  bar.onlostpointercapture=()=>{moving=null};
  bar.ondblclick=e=>{if(mini()&&!e.target.closest('button'))corner()};
  const slot=()=>mini()?'ask-height-mini':matchMedia('(max-width:760px)').matches?'ask-height-compact':'ask-height';
  let drag,minimum,maximum,current,frame,base;
  function apply(n){
    current=Math.round(Math.max(minimum,Math.min(n,maximum)));
    container.style.setProperty('--ask-height',current+'px');
    handle.setAttribute('aria-valuenow',current);
    handle.setAttribute('aria-valuetext',current+' pixels');
    tools.querySelector('.smaller').disabled=current<=minimum;
    tools.querySelector('.larger').disabled=current>=maximum;
  }
  function layout(){
    position();
    if(!open())return;
    const h=reader.clientHeight;
    const room=h-reader.querySelector('.bar').offsetHeight-reader.querySelector('#position').offsetHeight;
    const reserve=Math.min(155,Math.max(78,room*.23));
    maximum=mini()?h-88:Math.floor(Math.max(Math.min(room,238),room-reserve));
    // Typing several lines must not squeeze out the comparison picker. The
    // current layout can temporarily raise the floor without changing the saved size.
    const head=container.querySelector('.focus-line');
    const context=head.querySelector('[aria-pressed=true], [aria-expanded=true]');
    const fixed=handle.offsetHeight+head.offsetHeight+container.querySelector('.compose').offsetHeight;
    const minContent=fixed+(context?98:64)+1;
    minimum=Math.min(maximum,mini()?Math.max(container.classList.contains('starting')?192:295,minContent+12):
      container.classList.contains('pending')?252:Math.max(224,minContent));
    handle.setAttribute('aria-valuemin',minimum);
    handle.setAttribute('aria-valuemax',maximum);
    const start=container.classList.contains('starting');
    base=Math.round(Math.min(maximum-36,start?270:570,Math.max(start?220:330,h*(start ? .28 : .48))));
    if(mini()){
      const extra=container.querySelector('.exchange:last-child .reply-sources.showing')?164:0;
      base=start?minimum+27:Math.min(474,Math.max(396,h*.56))+extra;
    }
    const saved=book.stored(slot(),null);
    const preferred=Number.isFinite(saved)?saved:base;
    apply(container.classList.contains('roomy')?maximum:preferred);
  }
  function large(on){
    if(on===container.classList.contains('roomy'))return;
    container.classList.toggle('roomy',on);
    toggle(on);
  }
  function set(n){
    large(false);apply(n??base);book.keep(slot(),n==null?null:current);
  }
  const hide=()=>{tools.hidden=true};
  tools.append(btn('Smaller','smaller',()=>set(current-40)),
    btn('Reset','',()=>{corner();set(null);hide();handle.focus({preventScroll:true})}),
    btn('Larger','larger',()=>set(current+40)));
  handle.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    handle.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,start:e.clientY,height:current};
  };
  handle.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    const delta=drag.start-e.clientY;
    if(!drag.moved&&Math.abs(delta)<3)return;
    drag.moved=true;drag.value=drag.height+delta;hide();
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(drag?.moved)apply(drag.value)});
  };
  handle.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    if(drag.moved)set(drag.height+drag.start-e.clientY);
    else tools.hidden=!tools.hidden;
    drag=null;
  };
  handle.onlostpointercapture=()=>{if(drag){apply(drag.height);drag=null}};
  function expand(){hide();large(!container.classList.contains('roomy'));layout()}
  handle.onkeydown=e=>{
    const step=e.shiftKey?64:16;
    const keys={ArrowUp:current+step,ArrowDown:current-step,Home:minimum,End:maximum};
    if(Object.hasOwn(keys,e.key))set(keys[e.key]);
    else if(mini()&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))move(e.key==='ArrowLeft'?16:innerWidth,16);
    else if(e.key==='Enter')expand();
    else if(e.key===' ')tools.hidden=!tools.hidden;
    else return;
    e.preventDefault();
  };
  container.addEventListener('keydown',e=>{
    if(!tools.hidden&&e.key==='Escape'&&!paperComposing(e)){e.preventDefault();hide();handle.focus({preventScroll:true})}
  },true);
  function dismiss(e){if(e.target!==handle&&!tools.contains(e.target))hide()}
  document.addEventListener('pointerdown',dismiss,true);
  document.addEventListener('focusin',dismiss);
  function fit(){
    const v=window.visualViewport;
    if(open()&&v&&v.scale===1&&v.height<innerHeight-65)desk.style.height=Math.floor(v.height)+'px';
    else desk.style.removeProperty('height');
    layout();
  }
  window.visualViewport?.addEventListener('resize',fit);
  new ResizeObserver(layout).observe(reader);
  return {place,fit,expand,reset:()=>{hide();large(false);fit()}};
}
