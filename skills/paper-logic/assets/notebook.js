// One notebook per immutable manuscript. Browser storage is the offline
// implementation, and a small outbox while a loopback reader reconnects.
function paperNotebook({bundle,bridge,container,el,btn,icon,action,typeset,owner,sentences,
                        byNumber,tagOf,activeTarget,locate,read,show,close,resume,announce,onMarks,onView}){
  const {doc,live,targets}=bundle,source=doc.source_id;
  const disk=Boolean(live?.notebook),key='paper-logic:'+source+':';
  const uid=()=>crypto.getRandomValues(new Uint32Array(4)).join('-');
  const blank=()=>({format:1,source,revision:0,items:[]});
  let data=blank(),entries=new Map(),view='notes',query='',filter='',selected='',editor=null;
  let locked=false,ready=false,failure='',outbox=[],flushTask=null;
  let list,sync,search,showHere,all,history,jump='';
  const kindName={host:'Current AI chat',codex:'Codex',claude:'Claude Code'};
  const date=v=>new Date(v).toLocaleString('en',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const paragraph=sid=>byNumber(owner.get(sid).id);
  const anchor=sid=>tagOf(sid,true)+'  ¶'+paragraph(sid)+'   /   '+sid.toUpperCase();
  const noteId=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{3,95}$/.test(v);
  const safe=(v,n)=>typeof v==='string'&&v.length<=n&&!v.includes('\0');
  function stored(name,fallback){
    try{const s=localStorage.getItem(key+name);return s?JSON.parse(s):fallback}catch{return fallback}
  }
  function keep(name,value){
    try{if(value!==null)localStorage.setItem(key+name,JSON.stringify(value));else localStorage.removeItem(key+name);return true}
    catch{return false}
  }
  function allStored(prefix){
    const rows=[];
    try{
      for(let i=0;i<localStorage.length;i++){
        const name=localStorage.key(i);
        if(name?.startsWith(key+prefix)){
          const entry=stored(name.slice(key.length),null);
          if(entry)rows.push(entry);
        }
      }
    }catch{}
    return rows;
  }
  function clean(v){
    if(!v||!noteId(v.id)||!['note','answer','review'].includes(v.kind)||!sentences.has(v.sid)||
       !safe(v.text,v.kind==='answer'?2400:24000)||!v.text.trim()||!safe(v.title||'',240)||
       !safe(v.excerpt||'',1200)||!safe(v.target||'',240)||(v.compare&&!sentences.has(v.compare)))
      throw Error('Unknown notebook entry');
    const row={id:v.id,kind:v.kind,text:v.text,sid:v.sid,target:v.target||v.sid,title:v.title||'',
      excerpt:v.excerpt||'',compare:v.compare||'',pinned:v.pinned===true};
    if(v.kind==='note'&&v.answerId) {
      if(!noteId(v.answerId))throw Error('Invalid note source');
      row.answerId=v.answerId;
    }
    if(v.kind==='answer'){
      if(!noteId(v.thread)||!Object.hasOwn(kindName,v.provider)||!safe(v.question,2400)||!v.question.trim()||!v.links?.length)
        throw Error('Invalid discussion');
      Object.assign(row,{thread:v.thread,provider:v.provider,question:v.question});
      if(v.provider==='codex'&&typeof v.model==='string'&&/^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(v.model))row.model=v.model;
    }
    if(!Array.isArray(v.links||[])||(v.links||[]).length>4)throw Error('Invalid references');
    row.links=(v.links||[]).map(l=>{
      if(!sentences.has(l.sid)||!bundle.discussion.relations.includes(l.relation)||!safe(l.quote,1600)||!safe(l.why,800))
        throw Error('Invalid source');
      return {sid:l.sid,relation:l.relation,why:l.why,quote:sentences.get(l.sid).text.includes(l.quote)?l.quote:''};
    });
    return {...row,created:Number(v.created)||Date.now(),updated:Number(v.updated)||Date.now(),version:Number(v.version)||0};
  }
  function checked(d){
    if(!d||d.source!==source||d.format!==1||!Array.isArray(d.items)||!Number.isSafeInteger(d.revision)||d.revision<0)
      throw Error('This notebook belongs to a different paper.');
    const items=d.items.map(clean);
    if(new Set(items.map(x=>x.id)).size!==items.length)throw Error('Duplicate notebook entries');
    return {...blank(),revision:d.revision,items};
  }
  function adopt(snapshot){
    data=snapshot;entries=new Map(data.items.map(item=>[item.id,item]));
    onMarks(data.items.filter(i=>i.kind==='review').map(i=>i.target));
    document.getElementById('notes').title=entries.size?'Open this paper’s notes and conversations':'Take notes on this paper';
    for(const n of document.querySelectorAll('.par.annotated'))n.classList.remove('annotated');
    for(const item of entries.values())if(item.kind==='note')document.getElementById('para-'+owner.get(item.sid).id)?.classList.add('annotated');
  }
  const status=()=>{
    if(!sync)return;
    sync.textContent=failure||(flushTask||outbox.length?'Saving…':!ready?'Opening notebook…':disk?'Saved locally':'Saved in this browser');
    sync.classList.toggle('trouble',!!failure);
    sync.title=disk?'Stored beside the paper in .paper-logic/'+source+'/notes.md':'Export a backup before clearing browser data.';
  };
  function localSnapshot(){
    const raw=localStorage.getItem(key+'notebook');
    return raw?checked(JSON.parse(raw)):blank();
  }
  async function fetchBook(){
    if(disk)return checked(await bridge.request('/notebook',null,{timeout:7000}));
    return localSnapshot();
  }
  async function reload(){
    if(locked||outbox.length)return;
    locked=true;
    try{
      const fresh=await fetchBook();
      if(!outbox.length&&(!ready||fresh.revision>=data.revision)){
        adopt(fresh);if(!container.hidden&&!editor)render();
      }
      ready=true;failure='';
    }catch{
      failure=disk?'Notebook unavailable. Reconnect or export a backup.':'Browser storage unavailable. Export before closing.';
    }finally{locked=false;status()}
  }
  function optimistic(op){
    const items=data.items.filter(x=>x.id!==op.id);
    if(op.item)items.push(op.item);
    adopt({...data,items});
  }
  function putLocal(op){
    const book=localSnapshot(),old=book.items.find(x=>x.id===op.id);
    if((old?.version||0)!==op.version){
      if(op.item&&old&&op.item.text===old.text&&op.item.title===old.title&&op.item.pinned===old.pinned)return book;
      if(!op.item&&!old)return book;
      throw Object.assign(Error('Changed elsewhere'),{status:409});
    }
    book.items=book.items.filter(x=>x.id!==op.id);book.revision++;
    if(op.item)book.items.push({...op.item,version:book.revision});
    localStorage.setItem(key+'notebook',JSON.stringify(book));
    return book;
  }
  // Independent outboxes prevent a successful save in one tab from erasing
  // the pending offline edits of another. Retried writes are idempotent.
  const queueName=disk?'sync:':'offline-sync:',slots=new Set();
  let counter=0;
  function remember(){
    const keepSlots=new Set();let ok=true;
    for(const op of outbox){
      if(!op.slot)op.slot=uid();
      if(!op.order)op.order=Date.now()*1000+counter++%1000;
      const name=queueName+op.slot;
      keepSlots.add(name);slots.add(name);
      if(!keep(name,op))ok=false;
    }
    for(const name of slots)if(!keepSlots.has(name)){keep(name,null);slots.delete(name)}
    return ok;
  }
  async function flush(){
    if(flushTask)return flushTask;
    if(!outbox.length)return;
    flushTask=(async()=>{
      failure='';
      while(outbox.length){
        const op=outbox[0];
        try{
          let snapshot;
          if(disk){
            const result=await bridge.request('/notebook',op,{timeout:12000,keepalive:JSON.stringify(op).length<14500});
            const rows=data.items.filter(x=>x.id!==op.id);
            if(result.item)rows.push(clean(result.item));
            snapshot={...data,revision:result.revision,items:rows};
            if(!ready||result.revision>data.revision+1){
              try{snapshot=await fetchBook()}catch{} // The server already acknowledged the write.
            }
          }else{
            snapshot=navigator.locks?await navigator.locks.request(key+'save',()=>putLocal(op)):putLocal(op);
          }
          outbox.shift();
          const dependent=outbox.find(o=>o.id===op.id);
          if(dependent)dependent.version=snapshot.items.find(x=>x.id===op.id)?.version||0;
          remember();adopt(snapshot);for(const rest of outbox)optimistic(rest);
        }catch(e){
          if(e.status===409){
            const snapshot=await fetchBook(),changed=snapshot.items.find(x=>x.id===op.id);
            if(op.item&&changed&&changed.kind===op.item.kind&&changed.text===op.item.text&&changed.title===op.item.title&&changed.pinned===op.item.pinned){
              outbox.shift();
            }else if(op.item&&op.item.kind==='note'){
              const old=op.id;op.id=uid();op.version=0;
              op.item={...op.item,id:op.id,title:('Local copy of '+(op.item.title||'Note')).slice(0,240)};
              for(const row of outbox.slice(1))if(row.id===old){row.id=op.id;if(row.item)row.item.id=op.id}
              announce('This note changed elsewhere. Keeping a separate local copy.');
            }else{
              outbox.shift();announce('This entry changed elsewhere. The saved version was kept.');
            }
            remember();adopt(snapshot);for(const rest of outbox)optimistic(rest);
            continue;
          }
          throw e;
        }
      }
      ready=true;
    })().catch(()=>{
      failure=remember()?'Changes pending. Retry when connected.':'Export now to keep your changes.';
      announce(failure);
    }).finally(()=>{
      flushTask=null;status();
      if(!container.hidden&&!editor)render();
      if(!failure&&outbox.length)flush();
    });
    status();return flushTask;
  }
  function write(item,remove=false){
    const version=item.version||0,stamp=Date.now();
    const op={source,id:item.id,version,action:remove?'delete':'put'};
    if(!remove)op.item=clean({...item,created:item.created||stamp,updated:stamp});
    outbox.push(op);remember();optimistic(op);status();
    if(!container.hidden&&!editor)render();
    return flush();
  }
  function base(target,excerpt=''){
    const choice=Object.hasOwn(targets,target)?target:doc.paragraphs[0].sentences[0].id;
    const t=targets[choice];
    return {kind:'note',id:uid(),target:choice,sid:t.ids[0],title:'',text:'',
      excerpt:(excerpt||t.text||sentences.get(t.ids[0]).text).slice(0,1200),links:[]};
  }
  function record(turn,provider,thread){
    const entry={...base(turn.target),kind:'answer',id:uid(),thread,provider,
      question:turn.question,text:turn.answer,links:turn.links,excerpt:turn.selection||'',compare:turn.compare||''};
    if(turn.model)entry.model=turn.model;
    write(entry);return entry.id;
  }
  function mark(key,sid,title,on){
    const prior=data.items.find(x=>x.kind==='review'&&x.target===key);
    if(prior&&!on)write(prior,true);
    else if(!prior&&on)write({id:uid(),kind:'review',sid,target:key,title:'Reviewed',text:title});
  }
  function restoreTurn(item){
    const target=Object.hasOwn(targets,item.target)&&targets[item.target].ids[0]===item.sid?item.target:item.sid;
    return {target,selection:item.excerpt.slice(0,600),compare:item.compare,answer:item.text,
      question:item.question,links:item.links,id:item.id,model:item.model};
  }
  function historyFor(id){
    return data.items.filter(x=>x.kind==='answer'&&x.thread===id).sort((a,b)=>a.created-b.created);
  }
  function saveTurn(t){
    const note=base(t.target,t.selection);
    edit({...note,title:t.question.slice(0,240),text:t.answer,compare:t.compare||'',links:t.links||[],answerId:t.id});
  }
  function sourceButton(sid,quote=''){
    const b=btn(anchor(sid),'notebook-source',()=>locate(sid,quote));
    b.append(icon('jump'));b.title='Find this sentence in the manuscript';return b;
  }
  function download(kind){
    const json=kind==='json',path='paper-logic-'+source+(json?'.json':'.md');
    const escape=t=>t.replace(/([\\\x60*_{}\[\]()<>#|!~$&])/g,'\\$1').replace(/\r/g,'');
    const lines=['# '+escape(doc.title),'Source '+source];
    for(const x of data.items.slice().sort((a,b)=>b.updated-a.updated)){
      const where=anchor(x.sid)+(x.compare?'    Compared with '+anchor(x.compare):'');
      lines.push('## '+escape(x.question||x.title||'Note'),where+'   /   '+date(x.updated));
      if(x.excerpt)lines.push('> '+escape(x.excerpt).replace(/\n/g,'\n> '));
      lines.push(escape(x.text));
      for(const l of x.links)lines.push('**'+l.relation+'** '+anchor(l.sid)+'  '+escape(l.quote)+'  '+escape(l.why));
    }
    const blob=new Blob([json?JSON.stringify(data,null,2):lines.join('\n\n')+'\n'],{type:json?'application/json':'text/markdown'});
    const a=el('a');a.download=path;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  async function restoreFile(file){
    if(!file)return;
    try{
      if(file.size>32*1024*1024)throw Error('Large notebook');
      const incoming=checked(JSON.parse(await file.text()));
      let n=0;
      for(const x of incoming.items){
        const prev=entries.get(x.id);
        if(prev){
          if(prev.text===x.text&&prev.title===x.title)continue;
          x.id=uid();
        }
        write({...x,version:0});n++;
      }
      announce(n+' '+(n===1?'entry':'entries')+' added.');
    }catch{announce('Choose a Paper Logic JSON backup for this manuscript.')}
  }
  function showNote(x,where){
    const article=el('article','note-row'),meta=el('div','note-meta');
    article.dataset.record=x.id;
    meta.append(sourceButton(x.sid,x.excerpt),el('span','space'),el('time','',date(x.updated)));
    const pin=btn(x.pinned?'Unpin':'Pin','text-button',()=>write({...x,pinned:!x.pinned}));
    pin.setAttribute('aria-pressed',String(x.pinned));meta.append(pin);
    article.append(meta);
    if(x.title)article.append(el('h3','',x.title));
    if(x.excerpt){
      const excerpt=btn('','note-excerpt',()=>locate(x.sid,x.excerpt));typeset(excerpt,x.excerpt);article.append(excerpt);
    }
    article.append(el('p','note-text',x.text));
    if(x.compare){
      const other=el('div','note-compare','Compared with ');other.append(sourceButton(x.compare));article.append(other);
    }
    if(x.links.length){
      const citations=el('div','note-citations');
      for(const l of x.links){
        const b=btn('','note-source-link',()=>locate(l.sid,l.quote));
        b.append(el('strong','',l.relation+'   /   '+anchor(l.sid)),el('span','',l.why));citations.append(b);
      }
      article.append(citations);
    }
    const controls=el('div','note-commands');
    controls.append(action('Read paragraph','book',()=>read(x.sid),'quiet-action'),
      action('Edit','pen',()=>edit({...x}),'quiet-action'));
    const answer=entries.get(x.answerId);
    if(answer?.kind==='answer'){
      controls.append(action('View conversation','chat',()=>open('threads',answer.thread,answer.id),'quiet-action note-origin'));
    }
    controls.append(el('span','space'));
    const remove=btn('Delete','text-button',()=>{
      const cancel=btn('Keep','text-button',()=>render());
      controls.replaceChildren(el('span','','Delete this note?'),el('span','space'),cancel,
        btn('Delete note','text-button danger',()=>write(x,true)));
      cancel.focus({preventScroll:true});
    });
    controls.append(remove);article.append(controls);where.append(article);
  }
  function showThread(x,where){
    const turns=historyFor(x.thread),article=el('article','note-row'),heading=el('div','note-meta');
    heading.append(el('span','',kindName[x.provider]),el('span','',turns.length+(turns.length===1?' answer':' answers')),
      el('span','space'),el('time','',date(x.updated)));
    article.append(heading);
    article.dataset.record=x.thread;
    const title=btn('','thread-name',()=>{
      selected=selected===x.thread?'':x.thread;jump=selected;
      render();onView();
      const self=Array.from(list.children).find(row=>row.dataset.record===x.thread);
      self?.querySelector('.thread-name')?.focus({preventScroll:true});
    });
    title.setAttribute('aria-expanded',String(selected===x.thread));
    title.append(el('span','',turns[0].question),icon('down'));article.append(title);
    if(selected!==x.thread)article.append(el('p','thread-preview',x.text));
    else{
      for(const t of turns){
        const row=el('section','saved-exchange');row.dataset.record=t.id;
        row.append(sourceButton(t.sid,t.excerpt));
        if(t!==turns[0])row.append(el('h4','',t.question));
        if(t.model)row.append(el('small','agent-name',t.model));
        row.append(el('p','note-text',t.text));
        if(t.compare){
          const paired=el('div','note-compare','Compared with ');paired.append(sourceButton(t.compare));row.append(paired);
        }
        for(const l of t.links){
          const cite=btn('','note-source-link',()=>locate(l.sid,l.quote));
          cite.append(el('strong','',l.relation+'   /   '+anchor(l.sid)),el('span','',l.why));row.append(cite);
        }
        row.append(action('Save to notes','pen',()=>saveTurn(restoreTurn(t)),'quiet-action'));
        article.append(row);
      }
    }
    const actions=el('div','note-commands');
    actions.append(action('Continue conversation','chat',()=>{
      close();resume(x.provider,turns.map(restoreTurn),x.thread);
    },'rowlink'),el('span','space'));
    actions.append(btn('Delete','text-button',()=>{
      actions.replaceChildren(el('span','','Delete this conversation?'),el('span','space'),
        btn('Keep','text-button',render),btn('Delete','text-button danger',()=>{for(const t of turns)write(t,true)}));
    }));
    article.append(actions);where.append(article);
  }
  function render(){
    if(editor||container.hidden||!list)return;
    const offset=list.scrollTop;
    const notes=data.items.filter(x=>x.kind==='note');
    const replies=data.items.filter(x=>x.kind==='answer');
    all.textContent='Notes'+(notes.length?'  '+notes.length:'');
    history.textContent='Conversations'+(replies.length?'  '+new Set(replies.map(x=>x.thread)).size:'');
    all.setAttribute('aria-pressed',String(view==='notes'));
    history.setAttribute('aria-pressed',String(view==='threads'));
    showHere.textContent=filter?'¶'+byNumber(filter)+' only':'This paragraph';
    showHere.setAttribute('aria-pressed',String(!!filter));
    const matches=x=>{
      const ids=[x.sid,x.compare,...x.links.map(l=>l.sid)].filter(Boolean);
      if(filter&&!ids.some(sid=>owner.get(sid).id===filter))return false;
      const words=[x.title,x.excerpt,x.question,x.text,...ids,...ids.map(anchor),...x.links.flatMap(l=>[l.why,l.quote])];
      return !query||words.join(' ').toLowerCase().includes(query.toLowerCase());
    };
    const rows=(view==='notes'?notes:replies).filter(matches).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updated-a.updated);
    list.replaceChildren();
    const drafts=allStored('note-draft:').filter(v=>noteId(v.id)&&sentences.has(v.sid)&&safe(v.title,240)&&
      safe(v.text,24000)&&(!filter||owner.get(v.sid).id===filter)&&matches({...v,links:[]}));
    if(view==='notes')for(const draft of drafts){
      const resume=btn('','note-draft',()=>{try{edit({...clean({...draft,text:draft.text||'Draft'}),text:draft.text})}catch{keep('note-draft:'+draft.id,null);render()}});
      resume.append(icon('pen'),el('span','','Resume draft   '+(draft.title||draft.text||draft.sid).slice(0,55)));
      list.append(resume);
    }
    if(!rows.length&&(view!=='notes'||!drafts.length)){
      const empty=el('div','book-empty');
      if(query||filter){
        empty.append(el('h3','','No matches'),action('Show everything','back',()=>{filter='';search.value=query='';render()}));
      }else if(view==='threads'){
        empty.append(el('h3','','No conversations yet'),
          el('p','','Ask below the manuscript. Return here to reopen an answer or continue a conversation.'),
          action('Ask about this passage','chat',()=>{close();if(document.getElementById('discuss').getAttribute('aria-expanded')!=='true')document.getElementById('discuss').click()}));
      }else{
        empty.append(el('h3','','Notes on this paper'),
          el('p','','Select text in the manuscript and choose Note, or write about the current passage. Each note links back to its source.'),
          action('Write a note here','pen',()=>newNote()));
      }
      list.append(empty);
    }else if(view==='notes')for(const x of rows)showNote(x,list);
    else{
      const seen=new Set();
      for(const x of rows)if(!seen.has(x.thread)){seen.add(x.thread);showThread(x,list)}
    }
    list.scrollTop=offset;
    if(jump){
      const row=Array.from(list.querySelectorAll('[data-record]')).find(el=>el.dataset.record===jump);
      if(row){
        list.scrollTop+=row.getBoundingClientRect().top-list.getBoundingClientRect().top;
        const item=entries.get(jump)||historyFor(jump).at(-1);
        if(item)locate(item.sid,item.excerpt);
        jump='';
      }
    }
  }
  function open(which='notes',record='',turn=''){
    if(editor&&editor.read)editor.read();
    editor=null;
    view=which;selected=noteId(record)?record:'';jump=noteId(turn)?turn:selected;
    show();onView();filter='';query='';
    const bar=el('div','book-head');
    const switchTo=v=>{view=v;selected=jump='';list.scrollTop=0;render();onView()};
    all=btn('Notes','book-tab',()=>switchTo('notes'));
    history=btn('Conversations','book-tab',()=>switchTo('threads'));
    const cancel=btn('','icon',close,'Close notes');cancel.append(icon('x'));
    const add=action('New note','plus',()=>newNote(),'quiet-action add-note');
    add.setAttribute('aria-label','New note');
    bar.append(all,history,el('span','space'),add,cancel);
    const tools=el('div','book-tools');
    search=el('input');search.type='search';search.placeholder='Search your notes and answers';
    search.setAttribute('aria-label',search.placeholder);search.oninput=()=>{query=search.value.trim();list.scrollTop=0;render()};
    showHere=btn('This paragraph','text-button',()=>{
      const sid=targets[activeTarget()]?.ids?.[0];
      filter=filter?'':owner.get(sid)?.id||'';list.scrollTop=0;render();
    });
    tools.append(icon('search'),search,showHere);
    list=el('div','book-list');list.tabIndex=0;list.setAttribute('aria-label','Saved reading');
    const foot=el('div','book-foot');
    sync=btn('','book-sync',()=>{if(outbox.length)flush();else reload()});
    sync.setAttribute('aria-live','polite');
    const file=el('input');file.type='file';file.accept='application/json,.json';file.hidden=true;
    file.onchange=()=>{restoreFile(file.files[0]);file.value=''};
    const json=btn('Backup','text-button',()=>download('json'));json.title='Download a local JSON backup';
    const md=btn('Markdown','text-button',()=>download('md'));md.title='Export notes and conversations as Markdown';
    const restore=btn('Import','text-button',()=>file.click());restore.title='Import a JSON backup of this manuscript';
    foot.append(sync,el('span','space'),md,json,restore,file);
    container.replaceChildren(bar,tools,list,foot);
    render();status();reload();
  }
  function edit(item){
    view='notes';selected=jump='';show();onView();
    const form=el('form','book-editor');
    const bar=el('div','book-head');
    const cancel=btn('','icon',()=>{saveDraft();open()},'Back to notes');cancel.append(icon('back'));
    const save=btn('Save note','book-save',()=>form.requestSubmit());
    bar.append(cancel,el('h2','',item.version?'Edit note':'New note'),el('span','space'),save);
    const body=el('div','book-page'),source=el('div','book-anchor');
    source.append(sourceButton(item.sid,item.excerpt));
    if(item.compare)source.append(el('span','','and'),sourceButton(item.compare));
    const name=el('input');name.type='text';name.maxLength=240;name.placeholder='Title (optional)';
    name.setAttribute('aria-label','Note title');name.value=item.title;
    const text=el('textarea');text.maxLength=24000;text.rows=9;text.placeholder='What do you want to remember?';
    text.setAttribute('aria-label','Note text');text.value=item.text;
    const draft=el('span','book-draft-state'),foot=el('div','book-foot');
    const slot='note-draft:'+item.id;
    const discard=btn('Discard draft','text-button',()=>{keep(slot,null);editor=null;open()});
    foot.append(draft,el('span','space'),discard);
    const capture=()=>({...item,title:name.value.trim(),text:text.value});
    let changed=false;
    function saveDraft(){
      if(!changed)return;
      draft.textContent=keep(slot,capture())?'Draft saved on this device':'Save to keep this draft';
    }
    function input(){save.disabled=!text.value.trim();changed=true;saveDraft()}
    editor={read:saveDraft};save.disabled=!text.value.trim();
    name.oninput=text.oninput=input;
    form.onsubmit=e=>{
      e.preventDefault();
      const record=capture();record.text=record.text.trim();if(!record.text)return;
      keep(slot,null);
      editor=null;const saved=write(record);open();
      saved.then(()=>{if(!failure)announce('Note saved')});
    };
    form.onkeydown=e=>{
      if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();form.requestSubmit()}
    };
    body.append(source);
    if(item.excerpt){
      const quote=el('blockquote','note-excerpt');typeset(quote,item.excerpt);body.append(quote);
    }
    if(item.links?.length)body.append(el('small','',item.links.length+' source links will stay with this note.'));
    body.append(name,text);form.append(bar,body,foot);
    container.replaceChildren(form);
    text.focus({preventScroll:true});text.selectionStart=text.selectionEnd=text.value.length;
  }
  function newNote(target=activeTarget(),excerpt=''){
    edit(base(target,excerpt));
  }
  async function start(){
    const pending=allStored(queueName).filter(op=>noteId(op.slot)).sort((a,b)=>a.order-b.order);
    await reload();
    if(Array.isArray(pending)&&!outbox.length){
      for(const op of pending){
        if(!op||op.source!==source||!['put','delete'].includes(op.action)||!noteId(op.id)||!Number.isSafeInteger(op.version))continue;
        try{
          if(op.action==='put')op.item=clean(op.item);
          else delete op.item;
          slots.add(queueName+op.slot);outbox.push(op);optimistic(op);
        }catch{}
      }
      if(outbox.length)flush();
    }
    window.addEventListener('focus',()=>{if(outbox.length)flush();else reload()});
    window.addEventListener('storage',e=>{if(!disk&&e.key===key+'notebook')reload()});
    window.addEventListener('online',()=>flush());
  }
  const fragment=()=>(view==='threads'?'conversations':'notes')+(selected?'/'+selected:'');
  return {start,newNote,open,fragment,record,saveTurn,mark,uid,keep,stored,closeEditor:()=>{
    if(!editor)return false;
    editor.read();editor=null;open();return true;
  }};
}
