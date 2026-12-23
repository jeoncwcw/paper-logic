// Same evidence boundary for a local CLI and a handoff to the host AI chat.
// Text copied back from the host is untrusted, just like a CLI response.
function paperDiscussion({bundle,el,btn,action,icon,typeset,normalized,owner,sentences,nodes,
                          byNumber,tagOf,container,spotlight,read,close,copyText,announce,book,bridge,getFocus,open,onPair,onModel,returnTo}){
  const {doc,review:r,kinds,targets,live,discussion:protocol}=bundle;
  const providers={...live?.providers,host:'Current AI chat'};
  const sessions=new Map();
  const remembered=book.stored('provider','');
  let provider=Object.hasOwn(providers,remembered)?remembered:live?.agent||'host',focus='',selection='',compare='',pairing=false;
  const channel=el('select','provider');
  let expanded=false;
  const log=el('div','chat-log'),compose=el('form','compose'),question=el('textarea');
  const source=el('div','chat-context'),options=el('div','composer-tools');
  const message=el('div','chat-status'),handoff=el('div','handoff');
  const send=btn('','send',()=>submit()),clear=action('New chat','plus',reset,'quiet-action');
  const done=btn('','icon',close,'Close discussion');done.append(icon('x'));
  const disclosure=el('small','chat-scope');
  channel.setAttribute('aria-label','Answer with');
  for(const [id,name] of Object.entries(providers)){
    const option=el('option','',name);option.value=id;channel.append(option);
  }
  channel.value=provider;
  let modelList=false;
  const channelID=()=>provider==='codex'&&live.model?'codex:'+live.model:provider;
  async function loadModels(){
    if(!live?.providers?.codex||modelList)return;
    modelList=true;
    try{
      const {models,model}=await bridge.request('/models',null,{timeout:12000});
      if(!Object.keys(models).length&&!model)return;
      const group=el('optgroup');group.label='Codex models';
      for(const [id,name] of Object.entries(models))group.append(new Option(name,'codex:'+id));
      if(model&&!Object.hasOwn(models,model)){
        const missing=new Option(model+' (unavailable)','codex:'+model);
        missing.disabled=true;group.append(missing);
      }
      const base=channel.querySelector('option[value=codex]');
      base.textContent='Codex default';base.after(group);
      if(live.model==null)live.model=model;
      channel.value=channelID();onModel();
    }catch{modelList=false}
  }
  channel.onfocus=loadModels;
  channel.onchange=()=>{
    const previous=provider,unsent=question.value;
    const [name,model='']=channel.value.split(':');
    provider=name;book.keep('provider',provider);
    if(provider==='codex'){live.model=model;onModel()}
    const next=session();
    if(!next.draft&&unsent&&!next.pending){
      sessions.get(previous).draft='';book.keep('draft:'+previous,null);
      saveDraft(unsent);
    }
    question.value=next.draft;
    message.textContent='';
    if(next.draft&&next.origin)openDraft();
    else refresh(true);
    question.focus();
  };
  function session(){
    if(!sessions.has(provider)){
      const record=book.stored('draft:'+provider,'');
      const text=typeof record==='string'?record:record?.question;
      let origin=null;
      if(record&&sentences.has(record.sid)){
        const current=Object.hasOwn(targets,record.target)&&targets[record.target].ids[0]===record.sid;
        const other=sentences.has(record.compare)&&record.compare!==record.sid?record.compare:'';
        origin={target:current?record.target:record.sid,selection:typeof record.selection==='string'?record.selection.slice(0,600):'',compare:other};
      }
      sessions.set(provider,{thread:book.uid(),turns:[],draft:typeof text==='string'?text.slice(0,2400):'',origin,busy:false,pending:null});
    }
    return sessions.get(provider);
  }
  function saveDraft(text){
    const s=session();s.draft=text;
    s.origin=text?{target:focus,selection,compare}:null;
    book.keep('draft:'+provider,text?{...s.origin,sid:targets[focus].ids[0],question:text}:null);
  }
  function openDraft(){
    const s=session(),origin=s.draft&&s.origin;
    if(origin)open(origin.target,origin.selection,origin.compare);
    else open(getFocus());
  }
  function reset(){
    if(session().busy)return;
    book.keep('draft:'+provider,null);sessions.delete(provider);question.value='';compare='';pairing=false;
    message.textContent='';refresh(true);question.focus();
  }
  clear.setAttribute('aria-label','New chat');clear.title='New chat';
  question.setAttribute('autocomplete','off');question.name='question';
  question.rows=1;question.maxLength=2400;question.placeholder='Ask about the reasoning…';
  question.setAttribute('aria-label','Question');
  question.onfocus=()=>{if(!isOpen())openDraft()};
  question.oninput=()=>{saveDraft(question.value);grow();send.disabled=session().busy||!question.value.trim()};
  question.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();close();return}
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();submit()}
  };
  compose.onsubmit=e=>{e.preventDefault();submit()};
  log.setAttribute('role','log');log.tabIndex=0;
  message.setAttribute('role','status');
  const editor=el('div','chat-editor');
  const isOpen=()=>container.classList.contains('engaged');
  const toggle=btn('','dock-open',()=>isOpen()?close():openDraft(),'Ask about this passage');
  toggle.id='discuss';toggle.append(icon('chat'),el('span','','Ask'));
  toggle.setAttribute('aria-expanded','false');
  const note=btn('','icon dock-note',()=>book.newNote(isOpen()?focus:getFocus(),isOpen()?selection:''),'Add a note');
  note.title='Add a note';note.append(icon('pen'));
  const saved=action('History','book',()=>book.open('threads'),'quiet-action history-open');
  saved.title='Open saved conversations';
  const more=btn('','icon chat-expand',()=>{
    const expanded=container.classList.toggle('roomy');
    more.replaceChildren(icon(expanded?'min':'max'));
    more.setAttribute('aria-label',expanded?'Shrink discussion':'Expand discussion');
    more.setAttribute('aria-pressed',String(expanded));
  },'Expand discussion');
  more.append(icon('max'));more.title='Adjust discussion height';
  question.value=session().draft;
  options.append(channel,send);
  editor.append(toggle,question,options,note);
  compose.append(message,editor,disclosure);
  container.append(source,log,handoff,compose);
  function grow(){
    const filled=Boolean(question.value.trim());
    const choices=Array.from(log.querySelectorAll('.starter'));
    const custom=filled&&!choices.some(b=>b.textContent.trim()===question.value);
    for(const button of choices)button.disabled=custom;
    question.style.height='auto';
    if(isOpen())question.style.height=Math.min(94,question.scrollHeight+2)+'px';
  }

  function caption(sid){
    const p=owner.get(sid);
    return 'Paragraph '+byNumber(p.id)+', Sentence '+(p.sentences.findIndex(s=>s.id===sid)+1);
  }
  const chosenText=key=>targets[key].text||sentences.get(targets[key].ids[0]).text;
  function ids(key,extra){
    const base=targets[key].ids;
    return [...new Set([base[0],...(extra?[extra]:[]),...base])].slice(0,10);
  }
  function sourceButton(sid){
    const b=btn('','context-sentence',()=>spotlight(sid));
    b.append(el('small','',sid.toUpperCase()+' / '+caption(sid)+' / '+tagOf(sid,true)));
    const line=el('span');typeset(line,sentences.get(sid).text.slice(0,1600));b.append(line);return b;
  }
  function renderContext(){
    for(const q of log.querySelectorAll('.question-text'))q.updateOrigin();
    const t=targets[focus],sid=t.ids[0],items=ids(focus,compare);
    onPair(isOpen()&&compare?sid:'',isOpen()?compare:'');
    const h=el('div','focus-line');
    const p=owner.get(sid),pos=p.sentences.findIndex(s=>s.id===sid)+1;
    const ref=tagOf(sid,true)+'  ¶'+byNumber(p.id)+', Sentence '+pos;
    const label=btn('','context-label',()=>spotlight(sid,selection));
    const full=t.kind==='Manuscript'&&!selection?ref:(selection?'Selection':t.kind)+'  ¶'+byNumber(p.id);
    label.append(el('span','full-reference',full),el('span','short-reference','¶'+byNumber(p.id)+', sent. '+pos));
    label.title=sid.toUpperCase()+'  /  '+ref;label.setAttribute('aria-description',label.title);label.append(icon('jump'));
    const pair=action(compare?'Remove comparison':pairing?'Cancel':'Compare','plus',()=>{
      if(compare){compare='';if(question.value)saveDraft(question.value)}else pairing=!pairing;
      expanded=pairing;
      renderContext();
      if(!session().turns.length&&!session().pending&&!session().busy)starters();
    },'quiet-action');
    pair.setAttribute('aria-pressed',String(pairing));if(pairing||compare)pair.firstChild.replaceWith(icon('x'));
    pair.disabled=session().busy;
    const toggle=btn('Context','context-toggle',()=>{
      expanded=!expanded;renderContext();source.querySelector('.context-toggle')?.focus({preventScroll:true});
    });
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.append(icon('down'));
    toggle.hidden=pairing;
    h.append(label,el('span','space'),pair,toggle,clear,saved,more,done);
    source.replaceChildren(h);
    source.classList.toggle('condensed',!expanded);
    if(!expanded){
      if(compare){
        label.replaceChildren(sid.toUpperCase()+' + '+compare.toUpperCase(),icon('jump'));
        label.title='Locate '+sid.toUpperCase()+'. Compared with '+compare.toUpperCase();
      }
      return;
    }
    const extract=el('div','focus-text');extract.dataset.discuss=focus;
    if(t.kind==='Manuscript')extract.classList.add('quotation');
    typeset(extract,selection||chosenText(focus));source.append(extract);
    if(pairing)source.append(el('div','pair-note','Choose a second sentence in the paper to compare.'));
    if(compare){
      const second=btn('','comparison',()=>spotlight(compare));
      second.append(el('strong','',compare.toUpperCase()+'   '));typeset(second,sentences.get(compare).text);source.append(second);
    }
    const details=el('details','sources'),desc=el('summary','',items.length+' source sentence'+(items.length===1?'':'s'));
    if(t.edges.length)desc.append('  /  '+t.edges.length+' argument link'+(t.edges.length===1?'':'s'));
    details.append(desc);
    details.ontoggle=()=>{
      if(!details.open||details.childElementCount!==1)return;
      const body=el('div','context-list');
      for(const id of items)body.append(sourceButton(id));
      for(const i of t.edges){
        const e=r.edges[i],relation=el('p','context-relation');
        relation.append(el('strong','',nodes.get(e.from).label+' '+kinds[e.kind].toLowerCase()+' '+nodes.get(e.to).label),'  ',e.why);
        body.append(relation);
      }
      details.append(body);source.scrollTop=details.offsetTop-source.offsetTop-8;
    };
    source.append(details);
    source.scrollTop=0;
  }
  function linkItem(link){
    const {sid,quote,why,relation}=link,b=btn('','answer-link',()=>{
      if(!getSelection().isCollapsed)return;
      for(const other of log.querySelectorAll('.answer-link'))other.setAttribute('aria-pressed',String(other===b));
      spotlight(sid,quote);
    });
    b.dataset.source=sid;b.setAttribute('aria-pressed','false');
    const line=el('span','link-id');
    line.append(el('strong','',relation),el('span','',sid.toUpperCase()+'  /  '+tagOf(sid,true)+'  ¶'+byNumber(owner.get(sid).id)),icon('jump'));
    const q=el('span','citation-text');typeset(q,quote||sentences.get(sid).text);
    q.dataset.discuss=sid;
    const reason=el('span','link-why',why);reason.dataset.discuss=sid;
    b.append(line,q,reason);
    b.title='Locate '+caption(sid);return b;
  }
  function renderTurn(turn){
    const item=el('article','exchange'),origin=targets[turn.target];
    const q=el('div','question-text');
    const label=el('button','context-label');label.type='button';
    q.updateOrigin=()=>{
      const matches=turn.target===focus&&turn.selection===selection&&turn.compare===compare;
      label.hidden=matches&&!turn.compare;
      if(label.hidden)return;
      if(matches){
        const sid=turn.compare;
        label.replaceChildren('Compared with '+sid.toUpperCase()+'  /  '+tagOf(sid,true)+'  ¶'+byNumber(owner.get(sid).id),icon('jump'));
        label.title='Locate '+caption(sid);
        label.onclick=()=>spotlight(sid);
      }else{
        label.textContent=(turn.selection?'Selected text':origin.kind)+'  /  '+origin.ids[0].toUpperCase()+
          (turn.compare?' and '+turn.compare.toUpperCase():'');
        label.title='Ask again about '+origin.kind.toLowerCase();
        label.onclick=()=>{
          select(turn.target,turn.selection,turn.compare);spotlight(origin.ids[0],turn.selection);
        };
      }
    };
    q.updateOrigin();q.append(label,el('p','',turn.question));
    const answer=el('p','answer',turn.answer);answer.dataset.discuss=turn.target;
    item.append(q,el('small','agent-name',turn.model||(provider==='host'?'Imported reply':providers[provider])),answer);
    for(const link of turn.links)item.append(linkItem(link));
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
    const t=targets[focus],sid=t.ids[0],within=ids(focus,compare);
    const questions=(r.readingLinks||[]).filter(v=>v.question&&v.from===sid&&within.includes(v.to)
      &&(!compare||v.to===compare)).map(v=>v.question);
    const wrap=el('div','starters');
    if(selection||!(/^(step|node|term|claim|overview):/.test(focus)||t.kind==='Manuscript'))questions.length=0;
    if(!questions.length)questions.push(
      compare?'Do the conditions and outcomes match?':
      /^(rewrite|issue):/.test(focus)?'What is the smallest edit that resolves this issue?':
      /^(summary|move|group|bridge|rest):/.test(focus)?'How do the sentences build the main point?':
      t.kind==='Experiment'?'What did the authors hold constant?':
      t.kind.startsWith('Prior work')?'What does the citation establish here?':
      'Which passage best supports this point?');
    for(const q of questions.slice(0,2))wrap.append(action(q,'return',()=>{
      question.value=q;question.oninput();question.focus();
    },'starter'));
    log.append(wrap);
  }
  function renderHandoff(){
    handoff.replaceChildren();const s=session(),turn=s.pending;handoff.hidden=!turn;
    if(!turn)return;
    const box=el('textarea');box.rows=2;box.placeholder='Paste the JSON reply from your AI chat';
    box.value=turn.pasted||'';box.oninput=()=>{turn.pasted=box.value};box.setAttribute('aria-label','Paste reply');
    const row=el('div','composer-tools');
    row.append(btn('Cancel','quiet-action',()=>{s.pending=null;message.textContent='';refresh(false)}),
      el('span','space'),btn('Add reply','send',()=>{
        try{
          const parsed=JSON.parse(box.value.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
          finish(s,turn,parsed);
        }catch{message.textContent='Check the reply format and source IDs. Paste the JSON object from the copied question.'}
      }));
    handoff.append(el('p','','Paste the copied question into Codex or Claude, then paste its reply below.'),box,row);
  }
  function refresh(scroll=false){
    const s=session(),local=provider!=='host';
    if(isOpen())loadModels();
    question.placeholder=s.pending?'Add your reply…':s.turns.length?'Ask a follow-up…':container.clientWidth<440?'Ask here…':'Ask about this passage…';
    if(pairing)expanded=true;
    if(!live||live.agent==='host'){channel.hidden=true;channel.disabled=true}
    renderContext();log.replaceChildren();
    for(const turn of s.turns)renderTurn(turn);
    if(!s.turns.length&&!s.busy&&!s.pending)starters();
    if(s.busy)log.append(el('p','thinking',providers[provider]+' is reading the selected passages…'));
    renderHandoff();
    question.disabled=!!s.pending||s.busy;channel.disabled=s.busy||!live;clear.disabled=s.busy;
    container.classList.toggle('pending',!!s.pending);container.classList.toggle('waiting',s.busy);
    clear.hidden=!s.turns.length&&!s.pending;
    send.replaceChildren(icon(local?'send':'copy'),local?'Send':'Copy question');
    send.disabled=s.busy||!question.value.trim();
    editor.hidden=false;send.setAttribute('aria-label',local?'Send':'Copy question');send.title=local?'Send':'Copy question and sources';
    disclosure.textContent=local?'Send shares this selection, linked text and up to four prior turns with '+providers[provider]+'. Account usage may apply.':
      'Copy your question and sources into Codex or Claude, then add the reply here.';
    if(!local)compose.insertBefore(disclosure,message);
    else compose.append(disclosure);
    disclosure.hidden=!!s.pending;
    if(focus.startsWith('figure:'))disclosure.textContent+=' The image stays local.';
    if(live?.signedOut?.includes(provider))disclosure.textContent='Sign in to '+providers[provider]+' before sending, or use Current AI chat. '+disclosure.textContent;
    if(scroll)log.scrollTop=s.turns.length?log.lastElementChild.offsetTop:0;
    grow();
  }
  function select(key,excerpt='',other=''){
    if(!Object.hasOwn(targets,key))return;
    if(key!==focus)message.textContent='';
    focus=key;selection=excerpt.slice(0,600);compare=other;pairing=false;expanded=!!selection||!!other;
    if(isOpen()&&question.value&&!session().busy&&!session().pending)saveDraft(question.value);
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
  // Construct a portable prompt without local paths, server credentials or PDF bytes.
  function portable(turn){
    const t=targets[turn.target],data={
      target:{kind:t.kind,text:chosenText(turn.target).slice(0,2000),primary:t.ids[0]},
      passages:ids(turn.target,turn.compare).map(sid=>{
        const s=sentences.get(sid),row={sid,section:owner.get(sid).section.slice(0,120),text:s.text.slice(0,1600)};
        if(s.cites?.length)row.cited_titles=s.cites.slice(0,3).map(k=>(doc.references?.[k]?.title||k).slice(0,150));
        const eq=doc.displays?.find(eq=>eq.after===sid);
        if(eq)row.equation=eq.tex.slice(0,420);
        const figs=(r.exhibits||[]).filter(f=>f.at.includes(sid)).map(f=>f.title.split(/\s*[·—]\s*/,2)[0]);
        if(figs.length)row.references=figs.slice(0,4);
        return row;
      }),
      review_connections:t.edges.map(i=>{
        const e=r.edges[i],n=nodes.get(e.from);
        return {from:n.label.slice(0,130),basis:n.basis||'unknown',to:nodes.get(e.to).label.slice(0,130),
          relation:kinds[e.kind],scope:e.status||'unspecified',reason:e.why.slice(0,275)};
      }),
      question:turn.question,previous_turns:turn.history.map(h=>({question:h.question.slice(0,500),
        answer:h.answer.slice(0,900),source:targets[h.target].ids[0]}))
    };
    if(t.claim)data.target.claim=chosenText('claim:'+t.claim).slice(0,600);
    if(turn.compare)data.target.compare=turn.compare;
    if(turn.selection)data.reader_excerpt=turn.selection;
    return protocol.guide+'\nINPUT\n'+JSON.stringify(data);
  }
  function finish(s,turn,result,active=turn){
    const allowed=ids(active.target,active.compare);
    const valid=(text,max)=>typeof text==='string'&&text.trim().length>0&&text.length<=max;
    if(!valid(result.answer,2400)||!Array.isArray(result.links)||!result.links.length||result.links.length>4)throw Error('Bad reply');
    const links=result.links.map(v=>{
      if(!allowed.includes(v.sid)||!protocol.relations.includes(v.relation)||!valid(v.why,800)
          ||typeof v.quote!=='string'||v.quote.length>1600)throw Error('Invalid source');
      const quote=sentences.get(v.sid).text.slice(0,1600).includes(v.quote)?v.quote:'';
      return {sid:v.sid,quote,why:v.why,relation:v.relation};
    });
    const reply={target:turn.target,question:turn.question,selection:turn.selection,compare:turn.compare,answer:result.answer,links};
    if(turn.agent==='codex'&&result.model)reply.model=result.model;
    s.turns.push(reply);reply.id=book.record(reply,turn.agent,s.thread);
    book.keep('draft:'+turn.agent,null);
    s.busy=false;s.draft='';s.origin=null;s.pending=null;
    if(s!==session())return;
    expanded=focus!==turn.target||selection!==turn.selection||compare!==turn.compare;
    question.value='';message.textContent='';refresh(true);
    if(!isOpen())announce('Reply ready. Open Ask to read it.');
  }
  async function submit(){
    const s=session(),text=question.value.trim();
    if(!text||s.busy||s.pending||!focus)return;
    if(!isOpen()){openDraft();return}
    const turn={target:focus,question:text,compare,selection,agent:provider,
      history:s.turns.slice(-4).map(({target,question,answer})=>({target,question,answer}))};
    message.textContent='';
    if(provider==='host'){
      s.pending=turn;refresh(false);
      await copyText(portable(turn),'Question and sources copied.');return;
    }
    s.busy=true;refresh(true);
    try{
      let sent;
      const result=await bridge.request('/discuss',turn,{sent:context=>{sent=context}});
      if(live.signedOut)live.signedOut=live.signedOut.filter(id=>id!==provider);
      finish(s,turn,result,sent);
    }catch(error){
      const code=error.status;
      s.busy=false;
      const name=providers[turn.agent];
      message.textContent=code===409?'A review is still running. Try again shortly.':
        code===401?'Sign in to '+name+' and retry, or choose Current AI chat.':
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
  function resume(agent,turns,thread){
    if(!turns.length)return;
    const dest=Object.hasOwn(providers,agent)?agent:'host';
    if(sessions.get(dest)?.busy||sessions.get(dest)?.pending){
      announce('Finish the current question first.');return;
    }
    provider=dest;channel.value=channelID();book.keep('provider',provider);
    const s=session();s.thread=thread;s.turns=turns;question.value=s.draft;
    const t=turns.at(-1);
    returnTo(t.target);
    open(t.target,t.selection,t.compare);
    // Restoring a conversation should expose the last answer immediately.
    // Keep both source highlights. Their full text remains under Context.
    expanded=false;refresh(true);
    if(dest!==agent)announce('Original provider unavailable. Continue in your current AI chat.');
  }
  function conceal(){
    onPair('','');pairing=false;
    more.replaceChildren(icon('max'));more.setAttribute('aria-label','Expand discussion');
    more.setAttribute('aria-pressed','false');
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
  return {select,fromPaper,resume,conceal,typing,follow,current:()=>focus,pairing:()=>pairing};
}
