// The short reading and the graph share anchors, never a second copy of the paper.
function paperArgument({bundle,el,btn,action,icon,typeset,owner,sentences,nodes,flows,claims,
    claimIndex,research,tagOf,passageRef,previewLink,tagTarget,askItem,openClaim,openPara,showWorks,
    nodeKind,openSpaceExample,exhibits,edgeMarks,marks,book,read,review,
    retreat,hasTrail,outline,vec,trace,step,source,updateURL,networkScreen,selectOnMap}){
  const {review:r,doc,kinds,basis}=bundle;
  const overviewData=r.overview||{},thesis=research||claims[0];
  const headline=(overviewData.takeaway||thesis?.statement||r.summary).trim();
  // Older analyses can put the claim, results and limitations in one field.
  // Keep the author's wording and numbers. Never cut a clause or inline math.
  function takeaways(text){
    const limit=146;
    if(text.length<=limit)return [text,''];
    const first=typeof Intl.Segmenter==='function'?
      new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(text)[Symbol.iterator]().next().value?.segment:
      text.match(/^.{25,145}?[.!?](?=\s+\p{Lu})/u)?.[0];
    if(!first||first.length>limit||first.length<20||/(?:\b(?:Dr|Prof|Fig|Eq|al|vs|e\.g|i\.e)|\b[A-Z])\.\s*$/i.test(first)
       ||(first.match(/(?<!\\)\$/g)||[]).length%2)return [text,''];
    return [first.trim(),text.slice(first.length).trim()];
  }
  const route=overviewData.path||[];
  const short=n=>n.mapLabel||n.label;
  // Native menus accept plain text. Preserve TeX for stacked expressions
  // where flattening the MathML would turn a fraction such as 1/n into 1n.
  function menuText(text,label){
    if(!/[$\\]/.test(text))return text;
    label??=typeset(el('span'),text,true);
    return Array.from(label.childNodes,c=>{
      const math=c.querySelector?.('semantics');
      if(!math)return c.textContent;
      const value=math.querySelector('mfrac,msub,msup,msubsup,msqrt,mroot,mtable,munder,mover,munderover')?
        math.lastElementChild.textContent:math.firstElementChild.textContent;
      return value+(c.lastChild.nodeType===3?c.lastChild.textContent:'');
    }).join('');
  }
  // Keyboard navigation replaces the originating control. Continue at the
  // selected explanation or the manuscript, without shifting either pane.
  function follow(event,go,paper=false){
    const keyboard=!event.detail&&event.currentTarget.matches(':focus-visible');
    go();
    if(!keyboard||document.activeElement!==document.body)return;
    const target=paper?document.getElementById('page'):
      document.querySelector('#precise-map .edge-info:not([hidden]) .close-relation')||
      document.querySelector('#precise-map .read-anchor');
    target?.focus({preventScroll:true});
  }
  const enterNode=(event,id,sid,edge)=>follow(event,()=>trace(id,sid,edge));
  // Each solid branch corresponds to one reviewed edge. Dotted branches
  // connect passages without assigning them an evidential direction.
  const atSentence=new Map(),linksAt=new Map(),explicit=new Map();
  function collect(map,id,value){
    if(!map.has(id))map.set(id,[]);
    map.get(id).push(value);
  }
  for(const n of nodes.values())for(const sid of n.at)collect(atSentence,sid,n);
  r.edges.forEach((e,i)=>{
    collect(linksAt,e.from,i);collect(linksAt,e.to,i);
  });
  for(const row of r.readingLinks||[])collect(explicit,row.from,row);
  function nodeAt(sid,preferred){
    const list=atSentence.get(sid)||[],key=preferred||route.find(s=>s.sid===sid)?.node;
    return list.find(n=>n.id===key)||list.find(n=>n.at[0]===sid)||list[0];
  }
  function passage(sid){
    const p=owner.get(sid),f=flows.get(p.id);
    const i=p.sentences.indexOf(sentences.get(sid));
    return {at:[sid],basis:'passage',label:f?.sentenceMap?.[i]?.label||f?.moves[i]||f?.point||p.section};
  }
  const contextLabels={method:'Method',definition:'Defined in',experiment:'Related test',citation:'Prior work',
    limit:'Boundary case',derived:'Derivation',assumption:'Assumes',example:'Example'};
  const edgeAt=(e,id)=>e?.from===id?e.fromSid:e?.to===id?e.toSid:null;
  function neighbors(node,sid){
    const rows=(linksAt.get(node.id)||[]).map(idx=>{
      const e=r.edges[idx],incoming=e.to===node.id;
      const n=nodes.get(incoming?e.from:e.to);
      return {idx,n,incoming,why:e.why,sid:edgeAt(e,n.id)||n.at[0],warning:warnings(e),label:kinds[e.kind]};
    });
    // Show direct evidence and unresolved conditions early.
    const priority={supports:0,implies:0,challenges:1,limits:1,contrasts:2,requires:2};
    const rank=v=>priority[r.edges[v.idx].kind]??3;
    rows.sort((a,b)=>rank(a)-rank(b));
    for(const [priority,ref] of (explicit.get(sid)||[]).entries()){
      const n=nodeAt(ref.to,ref.toNode);
      // A paragraph may point to a second experiment on the same node.
      // Preserve the authored link instead of changing its evidence mid-view.
      const match=rows.find(v=>v.sid===ref.to&&(!ref.toNode||v.n===n))||
        rows.find(v=>v.idx!=null&&v.n===n&&!v.ref&&!r.edges[v.idx].fromSid);
      const focus={sid:ref.to,priority,purpose:ref.purpose};
      if(match)Object.assign(match,focus,{ref:ref.why});
      else rows.push({n:n&&n!==node?n:passage(ref.to),...focus,label:contextLabels[ref.purpose]||basis[ref.purpose],why:ref.why});
    }
    if(!node.id){
      const f=flows.get(owner.get(sid).id);
      for(const id of f?.topics||[]){
        const n=nodes.get(id);
        if(n&&!rows.some(v=>v.n===n))rows.push({n,sid:n.at[0],label:nodeKind(n),why:f.purpose||phrase(n)});
      }
    }
    return rows;
  }
  function overview(page,initial){
    const article=el('div','digest');
    let activate;
    const [lead,detail]=takeaways(headline);
    const key=research?'claim:'+research.id:'';
    const h=tagTarget(el('h2',lead.length>146?'long-takeaway':''),key);
    typeset(h,lead,true);
    if(overviewData.question)article.append(typeset(el('p','research-question'),overviewData.question,true));
    article.append(h);
    if(detail){
      const p=tagTarget(typeset(el('p','takeaway-detail'),detail,true),key);
      p.id='takeaway-detail';
      const more=btn('Results and limits','takeaway-toggle',()=>{
        const open=more.getAttribute('aria-expanded')!=='true';
        more.setAttribute('aria-expanded',String(open));
        more.textContent=open?'Hide details':'Results and limits';
      });
      more.setAttribute('aria-expanded','false');more.setAttribute('aria-controls',p.id);
      article.append(more,p);
    }
    if(route.length){
      const path=el('ol','digest-path'),buttons=[],details=[];
      function choose(at,notify=true){
        const current=route[at];
        for(const [j,b] of buttons.entries()){
          b.setAttribute('aria-expanded',String(j===at));details[j].hidden=j!==at;
        }
        if(notify)step(current?at:null,current?.sid||null);
        if(current){
          const block=buttons[at].parentElement;
          const bounds=page.getBoundingClientRect(),box=block.getBoundingClientRect();
          if(box.bottom>bounds.bottom-12||box.top<bounds.top+8)page.scrollTop+=box.top-bounds.top-16;
        }
      }
      for(const [i,v] of route.entries()){
        const item=el('li'),key='overview:'+i;
        const b=btn('','digest-step',()=>{
          const on=b.getAttribute('aria-expanded')==='true';
          choose(on?null:i);
        });
        b.dataset.node=v.node;b.dataset.step=i;b.setAttribute('aria-controls','step-info-'+i);
        const number=el('span','step-no',i+1),words=el('span','digest-words');
        const label=el('span','digest-role',v.role);
        const source=sentences.get(v.sid);
        if(bundle.live?.original&&source&&doc.main.toLowerCase().endsWith('.pdf')){
          label.append(el('span','digest-source','p. '+source.line));
        }
        const text=tagTarget(el('span','digest-text'),key);typeset(text,v.text,true);
        words.append(label,text);b.append(number,words,icon('down'));previewLink(b,v.sid);
        const explanation=el('div','step-info');explanation.id='step-info-'+i;
        const extra=typeset(el('p'),v.why||nodes.get(v.node).note,true);
        const actions=el('div','line-tools');
        const goTo=action('Read '+passageRef(v.sid),'page',e=>follow(e,()=>read(v.sid),true),'quiet-action');
        goTo.title=passageRef(v.sid,'full');
        actions.append(goTo,
          action('Trace evidence','path',e=>enterNode(e,v.node,v.sid),'quiet-action'),
          askItem(key));
        if(i+1<route.length){
          const go=btn('Next','go-step',()=>{choose(i+1);buttons[i+1].focus({preventScroll:true})});
          go.append(icon('next'));actions.append(go);
        }
        explanation.append(extra,actions);
        item.append(b,explanation);path.append(item);
        buttons.push(b);details.push(explanation);
      }
      article.append(path);activate=choose;
    }else{
      const lead=thesis?.meaning||r.summary;
      if(lead!==headline)article.append(typeset(el('p','fallback-lead'),lead,true));
      const picks=claims.filter(c=>c!==thesis).slice(0,5);
      for(const c of picks)article.append(typeset(btn('','rowlink',()=>openClaim(c.id)),c.statement,true));
    }
    const foot=el('div','digest-foot');
    foot.append(action('Claims and contributions','map',outline,'quiet-action'),
      action('Open precise map','path',e=>enterNode(e,thesis?.id),'quiet-action'));
    if(overviewData.illustration)foot.append(action('Motion example','example',openSpaceExample,'quiet-action'));
    article.append(foot);
    page.replaceChildren(article);page.scrollTop=0;
    activate?.(initial??null,false);
  }
  // The precise view is a locally expanded directed graph. The index includes
  // every node, every edge (including cross-links), and the entire manuscript.
  let release;
  function cleanup(){if(release){release();release=null}}
  const phrase=(n)=>claimIndex.get(n.id)?.statement||n.label;
  const sectionOf=sid=>tagOf(sid,true).replace(/^Paragraph \d+$/,'');
  const sourceLabel=sid=>[sectionOf(sid),passageRef(sid,'full')].filter(Boolean).join('  ');
  function kind(n){
    return el('span','node-origin',n.basis==='passage'?'Passage':nodeKind(n));
  }
  function warnings(e){
    if(nodes.get(e.from)?.citationWarning)return 'Citation needs review';
    return e.kind==='limits'&&e.status==='partial'?'':edgeMarks[e.status]||(e.issue?'Review':'');
  }
  function manuscript(sid,id,root=false){
    const pid=owner.get(sid).id,other=id&&id!==nodeAt(sid)?.id?id:'';
    const link=el('a','source-jump'+(root?' read-anchor':''));
    const section=sectionOf(sid);
    if(root&&section)link.append(el('span','source-section',section));
    link.append(el('span','',passageRef(sid,root?'':'compact')));
    link.href='#paragraph/'+pid+'/'+sid+(other?'/'+other:'');
    // Keep copied fragment links valid even when their graph node is off screen.
    const destination=link.getAttribute('href').slice(1);
    if(!document.getElementById(destination)){
      const start=el('span');start.id=destination;
      document.getElementById('sentence-'+sid)?.prepend(start);
    }
    link.dataset.destination=sid;link.title='Read '+sourceLabel(sid)+' in the paper';
    link.setAttribute('aria-description',link.title);link.append(icon('jump'));
    link.onclick=e=>{
      if(e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
      e.preventDefault();follow(e,()=>openPara(pid,sid,true,true,id||nodeAt(sid)?.id),true);
    };
    previewLink(link,sid);return link;
  }
  // In the margin, read every relation from the selected passage outwards.
  const fromRoot={supports:'Supported by',limits:'Limited by',requires:'Requires',yields:'Follows from',
    implies:'Implied by',motivates:'Motivated by',tests:'Tested by',evaluates:'Evaluated by',
    explains:'Explained by',illustrates:'Illustrated by',describes:'Described by',implements:'Implemented by',
    usedIn:'Uses',answers:'Answered by',challenges:'Challenged by',contrasts:'Contrast'};
  function relation(v){
    return v.incoming?fromRoot[r.edges[v.idx].kind]||v.label:v.label;
  }
  // Project the branches from the measured text boxes. Outer rows use
  // separate lanes in the gutter. The two nearest branches enter directly.
  function focusGraph(hub,leaves,prioritize=false){
    const map=el('div','focus-graph'),lines=vec('svg',{class:'focus-lines','aria-hidden':true});
    const n=leaves.length;
    const cut=n===2?1:n===1?+leaves[0].classList.contains('inward'):2*Math.round(n/4);
    hub.classList.add('focus-hub');
    map.append(lines);
    const records=[];
    function wing(items,dir){
      if(!items.length)return;
      const band=el('div','wing');band.append(...items);map.append(band);
      for(const [i,leaf] of items.entries()){
        const row=dir>0?Math.floor((items.length-i-1)/2):Math.floor(i/2);
        const side=items.length%2&&i===items.length-1?0:i%2?1:-1;
        leaf.classList.toggle('solo',!side);
        const line=vec('g',{class:'branch-wire'}),path=vec('path'),hit=vec('path',{class:'wire-hit'});
        const wire=leaf.querySelector('.edge-line')||leaf;
        const arrow=leaf.matches('.inward,.outward')?vec('path',{class:'wire-arrow'}):null;
        line.append(path,hit);if(arrow)line.append(arrow);lines.append(line);
        leaf.classList.add('satellite');
        for(const name of ['warned','crosslink'])if(leaf.classList.contains(name))line.classList.add(name);
        hit.onclick=()=>wire.click();
        const sid=leaf.dataset.sentence||leaf.querySelector('.source-jump')?.dataset.destination;
        if(sid)previewLink(hit,sid);
        const cue=on=>{line.classList.toggle('lit',on);leaf.classList.toggle('nearby',on)};
        leaf.paperLogicCue=cue;
        for(const t of [leaf,hit]){
          t.onpointerenter=e=>{if(e.pointerType!=='touch')cue(true)};
          t.onpointerleave=()=>cue(false);
        }
        wire.onfocus=()=>cue(true);
        wire.onblur=()=>cue(false);
        const spread=side?side*(1-row/Math.floor(items.length/2)):0;
        records.push({leaf,row,side,dir,spread,path,hit,arrow,line});
      }
    }
    const above=leaves.slice(0,cut);
    // Keep the best evidence next to the focus, even in a short pane.
    if(prioritize&&cut>2)above.push(...above.splice(0,2));
    wing(above,1);map.append(hub);wing(leaves.slice(cut),-1);
    map.style.setProperty('--lanes',Math.floor(Math.max(cut,n-cut)/2));
    map.highlight=()=>{for(const a of records)a.line.classList.toggle('active',a.leaf.classList.contains('active'))};
    function draw(){
      const box=map.getBoundingClientRect(),root=hub.getBoundingClientRect(),mid=box.width/2;
      if(!mid)return;
      for(const {leaf,row,side,dir,spread,path,hit,arrow} of records){
        const b=leaf.getBoundingClientRect(),y=(dir>0?root.top:root.bottom)-box.top;
        const x=mid+spread*root.width*.26;
        const bend=row&&side;
        const a=(bend?(side<0?b.right:b.left):b.left+b.width/2)-box.left;
        const t=(bend?b.top+b.height/2:dir>0?b.bottom:b.top)-box.top;
        const lane=mid+spread*Math.abs(mid-a);
        const d='M'+a+' '+t+(bend?
          ' Q'+lane+' '+t+' '+lane+' '+(t+dir*14)+' V'+(y-dir*22)+' C'+lane+' '+(y-dir*7)+' '+x+' '+(y-dir*17)+' '+x+' '+y:
          ' C'+a+' '+(t+dir*16)+' '+x+' '+(y-dir*16)+' '+x+' '+y);
        hit.setAttribute('d',d);path.setAttribute('d',d);
        if(!arrow)continue;
        const [px,py,dx,dy]=leaf.classList.contains('inward')?[x,y,0,-dir]:[a,t,bend?-side:0,bend?0:dir];
        arrow.setAttribute('d','M'+(px+dx*5+dy*3)+' '+(py+dy*5-dx*3)+' L'+px+' '+py+' l'+(dx*5-dy*3)+' '+(dy*5+dx*3));
      }
    }
    if(n){
      const sizing=new ResizeObserver(draw);
      for(const item of [map,hub,...leaves])sizing.observe(item);
      map.dispose=()=>sizing.disconnect();
      map.highlight();
    }
    return map;
  }
  // Keep the focus and its neighbors legible when many paragraphs point to
  // the same claim. A named jump reveals any connection without paging to it.
  const maxBranches=12;
  function connectionPager(main,rows,state,inline,draw){
    const size=4;
    const id=main.dataset.node,sid=state.sid,prior=state.fan;
    const saved=prior?.id===id&&prior.sid===sid?prior:{};
    const chosen=state.link!=null?rows.find(v=>v.idx===state.link):rows[saved.open];
    const groups=[...new Set(rows.map(relation))];
    if(!inline){
      // Include a qualification alongside the evidence, even when the first
      // twenty links all support the result. Keep order inside each role.
      const first=new Set(groups.slice(0,size).map(name=>rows.find(v=>relation(v)===name)));
      rows.sort((a,b)=>first.has(b)-first.has(a));
    }
    const tools=el('div','connection-tools'),filter=el('select'),jump=el('select');
    const count=el('span','connection-count');count.setAttribute('role','status');
    const row=(select,label,text)=>{
      select.title=label;select.setAttribute('aria-label',label);
      const pick=el('label','node-picker');pick.append(text,icon('down'),select);
      return pick;
    };
    const all=el('option','','All links  ('+rows.length+')');all.value='';filter.append(all);
    for(const name of groups){
      const opt=el('option','',name+'  ('+rows.filter(v=>relation(v)===name).length+')');
      opt.value=name;filter.append(opt);
    }
    const selected=el('span','filter-name');
    filter.value=groups.includes(saved.group)&&(!chosen||relation(chosen)===saved.group)?saved.group:'';
    const prev=btn('','icon',()=>show(start-size,prev),'Previous connections');
    const next=btn('','icon',()=>show(start+size,next),'Next connections');
    prev.append(icon('prev'));next.append(icon('next'));
    tools.append(groups.length>1?row(filter,'Filter connections',selected):selected,prev,row(jump,'Jump to a connection',count),next);
    main.insertBefore(tools,main.querySelector('.edge-info'));
    let items,start;
    function show(at,trigger,open){
      const focused=trigger===document.activeElement;
      start=Math.max(0,Math.floor(at/size)*size);
      state.fan={id,sid,group:filter.value,start};
      const batch=items.slice(start,start+size);
      draw(batch);
      count.textContent=(start+1)+'–'+(start+batch.length)+' of '+items.length;
      prev.disabled=!start;next.disabled=start+size>=items.length;
      jump.selectedIndex=open?items.indexOf(open)+1:0;
      if(open)open.select(true);
      if(focused)(!trigger.disabled?trigger:trigger===prev?next:prev).focus({preventScroll:true});
      if(trigger)tools.scrollIntoView({block:'nearest'});
    }
    function reset(trigger){
      const group=filter.value;
      selected.textContent=group||(groups.length===1?groups[0]:'All links');
      items=group?rows.filter(v=>relation(v)===group):rows;
      const help=el('option','','Jump to a connection');help.disabled=true;
      jump.replaceChildren(help);
      for(const v of items){
        v.caption??=menuText(short(v.n));
        jump.append(el('option','',v.caption+'  /  '+relation(v)+'  /  '+passageRef(v.sid,'compact')));
      }
      const open=trigger?null:chosen;
      show(open?items.indexOf(open):trigger?0:saved.start||0,trigger,open);
    }
    filter.onchange=()=>reset(filter);
    jump.onchange=()=>show(jump.selectedIndex-1,jump,items[jump.selectedIndex-1]);
    reset();
    return v=>{jump.selectedIndex=items.indexOf(v)+1};
  }
  // The manuscript and precise map render the same one-hop graph.
  function neighborhood(parent,state){
    const inline=state.view==='paragraph',sid=state.sid;
    const node=nodeAt(sid,inline?state.node:state.id)||passage(sid),entry=claimIndex.get(node.id);
    const graph=el('section','connections'),main=el('article','trace-root');
    const after=el('div','node-detail');
    graph.setAttribute('aria-label','Connections for '+short(node));
    main.dataset.node=node.id||sid;
    const header=el('div','anchor-controls');
    header.append(kind(node),manuscript(sid,node.id,!inline),el('span','space'));
    const choices=inline?atSentence.get(sid)||[]:node.at;
    if(choices.length>1){
      const menu=el('select','source-select');
      menu.setAttribute('aria-label',inline?'Node for this sentence':'Source sentence');
      for(const v of choices){
        const opt=el('option','',inline?menuText(short(v)):sourceLabel(v));
        opt.value=inline?v.id:v;menu.append(opt);
      }
      menu.value=inline?node.id:sid;
      menu.onchange=()=>{
        if(inline){state.node=menu.value;source(sid)}
        else{state.link=null;source(menu.value)}
        neighborhood(parent,state);updateURL();
        parent.querySelector('select').focus({preventScroll:true});
      };
      const pick=el('label','node-picker',inline?'Switch node':choices.length+' sources');
      if(inline)pick.title=choices.length+' nodes refer to this sentence';
      pick.append(icon('down'),menu);header.append(pick);
    }
    const title=tagTarget(el(inline?'h3':'h2','node-title'),'node:'+node.id);
    typeset(title,phrase(node),true);main.append(header,title);
    const tools=el('div','line-tools');
    if(inline){
      if(node.id)header.append(action('Map','path',e=>enterNode(e,node.id,sid),'quiet-action open-node'));
    }else{
      const note=tagTarget(el('p','node-explanation'),'node:'+node.id);
      typeset(note,entry?.meaning||node.note,true);after.append(note);
      tools.append(askItem('node:'+node.id),action('Note','pen',()=>book.newNote(sid),'quiet-action'));
      if(node.cites?.length)tools.append(action('References','book',()=>showWorks(node.cites,null,node),'quiet-action'));
      if(entry)tools.append(action(node.basis==='contribution'?'Contribution':'Full claim','book',()=>openClaim(node.id,null,true,sid),'quiet-action'));
      exhibits(main,[sid,...node.at],node.locator,node.id);after.append(tools);
    }
    if(inline)graph.append(el('h3','section-heading','Connections in the paper'));
    const rows=neighbors(node,sid);
    if(inline)rows.sort((a,b)=>(a.priority??rows.length)-(b.priority??rows.length));
    const paged=rows.length>maxBranches;
    let expanded,map,syncPick;
    function cardFor(v,i){
      const {n,idx,warning}=v,edge=r.edges[idx];
      const branch=el('div','arm'+(edge?v.incoming?' inward':' outward':' crosslink')+(warning||edgeMarks[edge?.status]||['limits','challenges'].includes(edge?.kind)?' warned':''));
      const info=el('div','edge-info');info.hidden=true;
      info.id='relation-'+(inline?'p':'n')+'-'+i;
      const wire=btn('','edge-line',()=>select(info.hidden));
      wire.setAttribute('aria-controls',info.id);wire.setAttribute('aria-expanded','false');
      const [a,b]=v.incoming?[short(n),phrase(node)]:[phrase(node),short(n)];
      wire.title='Explain how '+a+' relates to '+b;
      wire.setAttribute('aria-description',wire.title);
      wire.append(el('span','edge-role',relation(v)));
      if(warning)wire.append(el('small','warning',warning));
      if(edge)wire.dataset.edge=idx;
      const card=el('div','related-node');
      const jump=btn('','follow-edge',e=>n.id?
        enterNode(e,n.id,v.sid,linksAt.get(n.id)?.length>maxBranches?idx:null):follow(e,()=>read(v.sid),true));
      jump.dataset.node=n.id||v.sid;jump.title=phrase(n);
      typeset(jump,short(n),true);previewLink(jump,v.sid);
      const anchor=manuscript(v.sid,n.id);
      card.append(wire,anchor,jump,kind(n));
      branch.append(card);main.append(info);
      v.select=select;
      jump.setAttribute('aria-description',nodeKind(n)+'. '+phrase(n));
      function select(open){
        if(expanded&&open)expanded(false);
        if(open&&!info.hasChildNodes()){
          const key=edge?'edge:'+idx:v.sid;
          const reason=tagTarget(el('p','edge-reason'),edge?key:'');typeset(reason,v.why,true);
          const direction=el('div','edge-direction');
          const close=btn('Close','close-relation',()=>{
            select(false);wire.focus({preventScroll:true});wire.scrollIntoView({block:'nearest'});
          },'Close connection details');
          direction.append(el('strong','',relation(v)));
          if(relation(v)!==nodeKind(n))direction.append(kind(n));
          direction.append(el('span','space'),close);
          info.append(direction,typeset(el('div','edge-subject'),short(n),true),reason);
          if(v.ref&&v.ref!==v.why)info.append(typeset(el('p','edge-reason'),v.ref,true));
          const actions=el('div','line-tools');
          const first=manuscript(v.sid,n.id),other=edgeAt(edge,node.id);
          actions.append(first);
          if(other&&other!==v.sid){
            first.prepend(nodeKind(n)+' ');
            const second=manuscript(other,node.id);
            second.prepend(nodeKind(node)+' ');actions.append(second);
          }
          actions.append(askItem(key,edge?'Ask about link':'Ask about passage'));
          if(edge?.issue)actions.append(action('Review issue','flag',()=>review(edge.issue),'quiet-action'));
          info.append(actions);
        }
        info.hidden=!open;wire.setAttribute('aria-expanded',String(open));
        branch.classList.toggle('active',open);map?.highlight();
        expanded=open?select:null;
        if(paged){
          state.fan={...state.fan,open:open?i:null};
          syncPick?.(open?v:null);
        }
        if(!inline){state.link=open?idx??null:null;source(sid)}
        if(!inline&&main.isConnected)centerNode(main);
        if(!open&&wire.matches(':focus-visible'))wire.scrollIntoView({block:'nearest'});
        if(open&&info.isConnected){
          if(inline)info.scrollIntoView({block:'nearest'});
          if(wire.matches(':focus-visible')){
            const close=info.querySelector('.close-relation');
            close.focus({preventScroll:true});close.scrollIntoView({block:'nearest'});
          }
        }
      }
      if(!paged&&edge&&!inline&&state.link===idx)select(true);
      return branch;
    }
    const cards=paged?null:rows.map(cardFor);
    const hidden=el('div');hidden.hidden=true;
    function arrange(shown,rest=[]){
      map?.dispose?.();
      hidden.replaceChildren(...rest);
      const next=focusGraph(main,shown,!inline);
      if(shown.length>8)next.classList.add('dense');
      if(map)map.replaceWith(next);else graph.append(next,hidden);
      map=next;
    }
    // Build only the visible cards. Detached formulas won't receive sizing
    // updates, so a new page gets fresh elements and a stable source index.
    if(paged)syncPick=connectionPager(main,rows.slice(),state,inline,batch=>{
      expanded?.(false);
      for(const info of main.querySelectorAll('.edge-info'))info.remove();
      arrange(batch.map(v=>cardFor(v,rows.indexOf(v))));
    });
    else if(inline&&rows.length>3){
      const few=()=>arrange(cards.slice(0,3),cards.slice(3));
      few();
      const label='Show '+(rows.length-3)+' more '+(rows.length===4?'connection':'connections');
      const more=btn(label,'more-links',()=>{
        const all=more.getAttribute('aria-expanded')!=='true';
        expanded?.(false);if(all)arrange(cards);else few();
        more.setAttribute('aria-expanded',String(all));more.textContent=all?'Show fewer connections':label;
        main.scrollIntoView({block:'center'});
      });
      more.setAttribute('aria-expanded','false');graph.append(more);
    }else arrange(cards);
    if(!inline)graph.append(after);
    if(!rows.length)graph.append(el('p','fineprint','No connections are recorded for this passage.'));
    parent.querySelector('.focus-graph')?.dispose?.();
    parent.replaceChildren(graph);
    if(!inline)requestAnimationFrame(()=>centerNode(main));
  }
  function centerNode(main){
    const page=main?.closest('.trace-pane');
    if(!page?.clientHeight||!main.clientHeight)return;
    const bounds=page.getBoundingClientRect(),node=main.getBoundingClientRect();
    const room=bounds.height-node.height;
    const detail=room<0&&main.querySelector('.edge-info:not([hidden])');
    if(detail){
      const box=detail.getBoundingClientRect();
      // Keep the selected node's heading with its evidence whenever both fit.
      if(node.top<bounds.top||box.bottom>bounds.bottom){
        // When the reason is long, start with the two endpoints in view.
        const title=detail.querySelector('.edge-subject').getBoundingClientRect();
        const end=box.bottom-node.top+9<=bounds.height?box.bottom:title.bottom;
        page.scrollTop+=Math.min(box.top-bounds.top-5,Math.max(node.top-bounds.top-5,end-bounds.bottom+4));
      }
      return;
    }
    const first=main.previousElementSibling.querySelector('.arm:last-child');
    const offset=first?node.top-first.getBoundingClientRect().top+7:8;
    const inset=room>=offset+4?Math.max(offset,room/2):Math.max(0,Math.min(16,room/2));
    if(node.bottom>bounds.bottom-8||node.top<bounds.top+Math.min(offset,inset))
      page.scrollTop+=node.top-bounds.top-inset;
  }
  function precise(page,state){
    cleanup();
    const node=nodes.get(state.id);
    let catalog=state.catalog||'trace',filter=state.filter||'',subset=state.subset||'';
    const frame=el('div','precise-body');
    const toolbar=el('div','precise-toolbar');
    const back=action('Back','back',retreat,'quiet-action trace-back');
    back.setAttribute('aria-label','Back to previous view');
    const summary=el('span','root-metadata');
    const browse=action('Browse','search',()=>setCatalog(isIndex()?'trace':'nodes'),'quiet-action browse-map');
    browse.setAttribute('aria-label','Browse');
    browse.title='Find a node, connection or passage';
    const graph=action('Full graph','map',()=>setCatalog(catalog==='graph'?'trace':'graph'),'quiet-action graph-toggle');
    graph.title='See all '+nodes.size+' nodes and '+r.edges.length+' relationships';
    const navigation=el('div','trace-tabs');
    const body=el('div','trace-pane');
    const controls=[
      ['nodes','Nodes',r.nodes.length],['links','Links',r.edges.length],['text','Paragraphs',doc.paragraphs.length]
    ];
    if(r.threads?.length)controls.push(['paths','Paths',r.threads.length]);
    const isIndex=()=>controls.some(([id])=>id===catalog);
    for(const [key,name,count] of controls){
      const b=btn(name,'trace-tab',()=>setCatalog(key));
      if(count)b.append(el('span','',count));
      b.dataset.catalog=key;navigation.append(b);
    }
    function setCatalog(key){
      if(catalog!==key){filter='';subset='';state.expanded=[]}
      cleanup();catalog=key;
      Object.assign(state,{catalog,filter,subset});
      if(key!=='trace')state.link=null;
      const network=key==='graph';
      frame.classList.toggle('show-network',network);
      toolbar.replaceChildren();
      summary.replaceChildren();
      if(key==='trace'){
        if(hasTrail())toolbar.append(back);
        const flag=claimIndex.get(node.id)?.verdict;
        if(flag&&flag!=='neutral')summary.append(el('small',edgeMarks[flag]?'warning':'',marks[flag]));
        if(summary.childElementCount)toolbar.append(summary);
        if(linksAt.has(node.id))toolbar.append(el('span','trace-tip','Select a line to see why it connects.'));
      }else toolbar.append(action('Trace','back',()=>setCatalog('trace'),'quiet-action close-catalog'));
      navigation.hidden=!isIndex();
      graph.setAttribute('aria-pressed',String(network));browse.setAttribute('aria-pressed',String(isIndex()));
      toolbar.append(el('div','space'),graph,browse);
      for(const b of navigation.children)b.setAttribute('aria-pressed',String(b.dataset.catalog===key));
      body.querySelector('.focus-graph')?.dispose?.();
      body.replaceChildren();page.scrollTop=body.scrollTop=0;
      if(!network)release=networkScreen(state,true);
      if(key==='trace')neighborhood(body,state);
      else if(network){
        release=paperNetwork(body,toolbar,state,()=>setCatalog('links'));
      }else drawIndex(key);
      updateURL();
    }
    function browseButton(text,callback,sid,prose=true){
      const b=btn('','browse-item',callback);
      const label=typeset(el('span','browse-label'),text,prose);
      b.append(label,icon('next'));
      if(sid)previewLink(b,sid);return b;
    }
    function drawIndex(key){
      const tools=el('div','atlas-search');
      const search=el('input');search.type='search';search.placeholder=({
        nodes:'Search claims, evidence or source text',links:'Search relationships and explanations',
        text:'Search all '+sentences.size+' sentences',paths:'Search reasoning paths'
      })[key];
      search.setAttribute('aria-label',search.placeholder);search.value=filter;
      const select=el('select');select.setAttribute('aria-label','Filter '+key);
      const choices=key==='nodes'?[...new Set(r.nodes.map(n=>n.basis).filter(Boolean))].map(k=>[k,basis[k]]):
        key==='links'?[['flags','Needs attention'],...[...new Set(r.edges.map(e=>e.kind))].map(k=>[k,kinds[k]])]:
        key==='text'?[...new Set(doc.paragraphs.map(p=>p.section.split(' › ')[0]))].map(s=>[s,s]):[];
      for(const [value,label] of [['','All '+key],...choices]){
        const opt=el('option','',label);opt.value=value;select.append(opt);
      }
      select.value=subset;select.hidden=!choices.length;
      const list=el('div','atlas-index');
      const size=el('span','indexed-count');size.setAttribute('role','status');
      tools.append(icon('search'),search,select);body.append(tools,size,list);
      function render(){
        const q=filter.trim().toLowerCase();
        const ok=(...terms)=>!q||terms.filter(Boolean).some(v=>String(v).toLowerCase().includes(q));
        const frag=document.createDocumentFragment();
        if(key==='nodes')for(const n of r.nodes){
          if(subset&&subset!==n.basis||!ok(n.id,n.label,n.note,phrase(n),short(n),nodeKind(n),...n.at,...n.at.map(s=>sentences.get(s).text)))continue;
          const b=browseButton(phrase(n),e=>enterNode(e,n.id),n.at[0]);
          b.dataset.node=n.id;
          const info=el('span','catalog-origin');
          info.append(kind(n),el('small','',sourceLabel(n.at[0])));
          b.prepend(info);
          const flag=claimIndex.get(n.id)?.verdict;
          if(flag&&edgeMarks[flag])info.append(el('small','warning',marks[flag]));
          frag.append(b);
        }
        if(key==='links')for(const [idx,e] of r.edges.entries()){
          const a=nodes.get(e.from),b=nodes.get(e.to);
          if(subset==='flags'?!(edgeMarks[e.status]||e.issue):subset&&e.kind!==subset)continue;
          if(!ok(e.why,e.status,kinds[e.kind],short(a),short(b),a.label,b.label,...a.at,...b.at))continue;
          const row=browseButton(short(a)+' → '+short(b),ev=>enterNode(ev,b.id,e.toSid,idx),e.fromSid||a.at[0]);
          row.dataset.edge=idx;
          const line=el('span','catalog-origin',kinds[e.kind]);
          if(warnings(e))line.append(el('small','warning',warnings(e)));
          row.prepend(line);row.append(typeset(el('span','catalog-why'),e.why,true));frag.append(row);
        }
        if(key==='text')for(const p of doc.paragraphs){
          const f=flows.get(p.id),section=p.section.split(' › ')[0];
          if(subset&&section!==subset)continue;
          const hits=q?p.sentences.filter(s=>ok(s.id,s.text)):[];
          if(!hits.length&&!ok(p.id,section,p.section,f?.point,f?.tldr,...f?.moves||[]))continue;
          const dest=hits[0]?.id||f?.main?.[0]||p.sentences[0].id;
          const group=el('div','catalog-paragraph');
          const row=browseButton(f?.point||p.sentences[0].text,e=>follow(e,()=>openPara(p.id,dest),true),dest,!!f?.point);
          row.dataset.paragraph=p.id;
          row.prepend(el('span','catalog-origin','¶'+(p.pos+1)+'  '+tagOf(dest)+'  '+p.sentences.length+' sentence'+(p.sentences.length===1?'':'s')));
          const details=el('details','sentence-index');
          details.append(el('summary','',hits.length?'Matching sentences ('+hits.length+')':'Show sentences'));
          function fill(){
            if(!details.open||details.childElementCount>1)return;
            for(const s of hits.length?hits:p.sentences){
              const b=browseButton(s.text,e=>follow(e,()=>read(s.id),true),s.id,false);b.dataset.sid=s.id;
              b.prepend(typeset(el('span','catalog-origin'),passageRef(s.id)+'   '+(f?.moves[p.sentences.indexOf(s)]||''),true));
              details.append(b);
            }
          }
          details.ontoggle=()=>{fill();state.expanded=Array.from(list.querySelectorAll('details[open]')).map(d=>d.previousElementSibling.dataset.paragraph)};
          if(hits.length||state.expanded?.includes(p.id)){details.open=true;fill()}
          group.append(row,details);frag.append(group);
        }
        if(key==='paths')for(const path of r.threads||[]){
          if(!ok(path.title,path.summary,...path.steps.flatMap(s=>[s.label,s.sid,s.why])))continue;
          const box=el('details','catalog-path');
          box.dataset.path=path.id;
          box.open=!!state.expanded?.includes(path.id);
          box.ontoggle=()=>{state.expanded=Array.from(list.querySelectorAll('details[open]')).map(d=>d.dataset.path)};
          box.append(typeset(el('summary'),path.title,true),typeset(el('p'),path.summary,true));
          for(const [i,s] of path.steps.entries()){
            const b=browseButton(s.why,e=>enterNode(e,s.node,s.sid),s.sid);
            b.prepend(typeset(el('span','catalog-origin'),(i+1)+'  '+s.label+'  '+passageRef(s.sid),true));box.append(b);
          }
          frag.append(box);
        }
        const count=frag.childElementCount;
        size.textContent=count?count+' '+(count===1?{nodes:'node',links:'link',text:'paragraph',paths:'path'}[key]:key==='text'?'paragraphs':key):'No matches. Try a different search or clear the filter.';
        list.replaceChildren(frag);
      }
      search.oninput=()=>{state.filter=filter=search.value;state.expanded=[];render()};
      select.onchange=()=>{state.subset=subset=select.value;state.expanded=[];render()};
      render();
    }
    frame.append(toolbar,navigation,body);
    page.replaceChildren(frame);
    setCatalog(catalog);
  }

  // Fold along recorded edges only. Each node has one home and can still
  // appear at either end of any number of cross-links.
  function paperNetwork(container,toolbar,state,browse){
    const {edges,issues}=r,focus=state.id,camera=(state.camera??={});
    const sidOf=n=>n.id===focus?state.sid:n.at.includes(camera.match)?camera.match:n.at[0];
    const anchor=n=>manuscript(sidOf(n),n.id);
    const visit=(event,id,i)=>enterNode(event,id,edgeAt(edges[i],id)||sidOf(nodes.get(id)),i);
    const exitScreen=networkScreen(camera),records=new Map();
    for(const [id,n] of nodes)records.set(id,{id,n,kids:[],links:linksAt.get(id)||[]});
    const root=records.get(thesis?.id)||records.get(focus);
    const other=(p,e)=>records.get(e.to===p.id?e.from:e.to);
    const weak=e=>['partial','open','conflict'].includes(e.status)||['limits','challenges'].includes(e.kind);
    function verbFor(e){
      if(e.kind==='supports'){
        if(e.status==='partial')return 'Partly supports';
        if(e.status==='open')return 'Support missing';
        if(e.status==='conflict')return 'Disputed support';
      }
      return kinds[e.kind];
    }
    function describe(n){
      const verdict=claimIndex.get(n.id)?.verdict;
      return ['open','conflict'].includes(verdict)?phrase(n):short(n);
    }
    function relationAt(e,p){
      if(e.from===p.id)return verbFor(e);
      if(e.kind==='supports'&&e.status&&e.status!=='supported')return e.status==='partial'?'Partly supported by':verbFor(e);
      return fromRoot[e.kind]||kinds[e.kind];
    }
    const upper=[],lower=[],heads=[root],order=[root],chosen=new Set();
    const seen=new Set([root]);
    const attach=(p,q,i,side,head=false)=>{
      q.parent=p;q.via=i;q.side=side;
      if(p===root)(side<0?upper:lower).push(q);else p.kids.push(q);
      if(head)heads.push(q);
      chosen.add(i);seen.add(q);order.push(q);
    };
    const between=(p,q)=>p.links.find(i=>other(p,edges[i])===q);
    for(const c of claims){
      const p=records.get(c.id),side=p?.n.basis==='contribution'?-1:1;
      if(!p||seen.has(p)||(side<0?upper:lower).length>=3)continue;
      const i=between(root,p);
      if(i!==undefined)attach(root,p,i,side,true);
    }
    // Direct tests, and a counterexample if available, lead the first reading.
    const evidence=['experiment','observation','derived','citation','fact','definition'];
    const ranked=p=>p.links.slice().sort((a,b)=>rank(p,a)-rank(p,b));
    function rank(p,i){
      const e=edges[i],n=other(p,e).n;
      return (e.to!==p.id?40:0)+(['partial','open','conflict'].includes(e.status)?20:0)+(e.kind==='supports'?0:5)
        +((evidence.indexOf(n.basis)+1)||10);
    }
    for(const i of ranked(root)){
      const p=other(root,edges[i]);
      if(seen.has(p))continue;
      if(lower.length<3)attach(root,p,i,1,true);
      else if(upper.length<2&&!upper.some(x=>x.n.basis==='contribution'))attach(root,p,i,-1,true);
    }
    for(const side of [lower,upper]){
      if(side===upper&&side.some(p=>p.n.basis==='contribution'))continue;
      for(const p of side){
        const candidates=ranked(p).filter(i=>edges[i].to===p.id&&!seen.has(other(p,edges[i])));
        const first=candidates[0];
        if(first===undefined)continue;
        attach(p,other(p,edges[first]),first,p.side,true);
        if(p===side[0]&&edges[first].kind!=='limits'){
          const counter=candidates.find(i=>['limits','challenges'].includes(edges[i].kind));
          if(counter!==undefined)attach(p,other(p,edges[counter]),counter,p.side,true);
        }
      }
    }
    // Assign the remaining nodes once. Preserve the other edges as cross-links,
    // including reverse edges in a cycle. Separate components get no fake parent.
    let cursor=0;
    function grow(){
      while(cursor<order.length){
        const p=order[cursor++];
        for(const i of ranked(p)){
          const q=other(p,edges[i]);
          if(!seen.has(q))attach(p,q,i,p.side||(upper.length<=lower.length?-1:1));
        }
      }
    }
    grow();
    for(const p of records.values())if(!seen.has(p)){
      p.side=1;lower.push(p);order.push(p);seen.add(p);grow();
    }
    // Leave the same landmarks in the middle at both scales.
    for(const wing of [upper,lower]){
      const side=wing.filter(p=>!heads.includes(p));
      wing.splice(0,wing.length,...side.splice(0,Math.floor(side.length/2)),...wing.filter(p=>heads.includes(p)),...side);
    }
    const view=el('div','network-viewport'),layer=el('div','network-targets');
    const wires=vec('svg',{'aria-hidden':true,class:'network-lines'});
    const info=el('div','network-info'),controls=el('div','network-controls');
    view.tabIndex=0;view.setAttribute('role','group');
    view.setAttribute('aria-label','Full graph. Select a title to trace it, a relationship to inspect it or a fold to reveal more nodes.');
    layer.append(wires);view.append(layer);container.append(view,info);
    toolbar.insertBefore(controls,toolbar.querySelector('.space'));
    let drag,dwell,pan=false,active=records.get(camera.active)||records.get(focus),opened,scene,resume,lastWidth,lastHeight;
    const summary=btn('Branches','net-summary',()=>change(''));
    const fit=btn('All nodes','net-fit',()=>change(camera.mode===true?'':true));
    fit.append(el('span','',nodes.size));
    controls.append(summary,fit);
    const edgesView=edges.map((e,i)=>{
      const a=records.get(e.from),b=records.get(e.to),extra=!chosen.has(i);
      const tone=weak(e)?' qualified':'';
      const g=vec('g',{class:'net-line'+tone+(extra?' extra':'')});
      const path=vec('path'),hit=vec('path',{class:'net-hit'}),arrow=vec('path',{class:'net-head'});
      const title=describe(a.n)+' — '+verbFor(e)+' — '+describe(b.n);
      const verb=btn(verbFor(e),'net-verb'+tone,()=>explain(i),title);
      verb.dataset.edge=g.dataset.edge=i;verb.title=e.why;
      for(const t of [hit,verb]){
        const over=on=>{
          g.classList.toggle('over',on);
          for(const p of [a,b])p.card.classList.toggle('pointed',on);
        };
        t.onpointerenter=ev=>{if(ev.pointerType!=='touch')over(true)};
        t.onpointerleave=()=>over(false);
      }
      hit.onclick=()=>{if(!pan)explain(i)};
      g.append(path,arrow,hit);if(extra)wires.prepend(g);else wires.append(g);
      if(!extra)layer.append(verb);
      return {e,i,a,b,g,path,arrow,hit,verb,extra};
    });
    for(const p of order){
      const {n,id}=p;
      const card=el('div','net-card'+(p===root?' net-root':''));
      card.dataset.key=id;card.dataset.basis=n.basis;
      if(camera.match&&n.at.includes(camera.match))card.classList.add('matches');
      if(p.parent&&['limits','challenges'].includes(edges[p.via].kind))card.classList.add('boundary');
      const verdict=claimIndex.get(id)?.verdict;
      const role=p===root&&n.basis==='claim'?el('span','node-origin','Main claim'):kind(n);
      if(n.basis==='claim'&&p===root){
        const note={partial:'Limited scope',conflict:'Conflicting evidence',open:'Insufficient evidence'}[verdict];
        if(note)role.append(el('span','net-verdict',note));
      }else if(n.basis==='claim'&&['open','conflict'].includes(verdict)){
        role.textContent=verdict==='open'?'Open claim':'Disputed claim';card.classList.add('boundary');
      }
      const title=p===root?phrase(n):describe(n);
      const b=btn('','net-node',ev=>{if(!pan||!ev.detail)visit(ev,id)});
      b.dataset.node=id;b.setAttribute('aria-pressed',String(id===focus));
      const text=typeset(el('span','net-label'),title,true);b.append(role,text);b.title=phrase(n);
      p.caption=menuText(short(n),short(n)===title?text:null);
      if(p.parent)b.setAttribute('aria-description',relationAt(edges[p.via],p)+' '+describe(p.parent.n));
      previewLink(b,sidOf(n));
      const fold=btn('','net-fold',()=>change(camera.mode===id?'':id,p));
      const cross=btn('','net-cross',()=>across(p));
      const src=anchor(n);
      card.append(b,src,fold,cross);layer.append(card);
      Object.assign(p,{card,b,fold,cross});
      for(const type of ['pointerenter','focusin'])card.addEventListener(type,ev=>{
        if(!drag&&ev.pointerType!=='touch')highlight(p,ev.type==='focusin');
      });
      card.onpointerleave=()=>{if(!drag)highlight(null)};
      card.onfocusout=()=>highlight(null);
    }
    function highlight(p,instant=false){
      if(p===opened)return;
      opened=p;
      const route=new Set();
      for(let q=p;q;q=q.parent)route.add(q);
      for(const {a,b,g,verb,extra} of edgesView){
        const step=!extra&&route.has(a)&&route.has(b),lit=step||p===a||p===b;
        verb.classList.toggle('on-route',step);
        g.classList.toggle('lit',lit);
        if(lit)wires.append(g);
      }
      for(const q of order){
        q.card.classList.toggle('near',route.has(q)||!!p&&between(q,p)!=null);
        q.dot?.classList.toggle('path',route.has(q));
      }
      // Crossing a card on the way to the navigator should not change its target.
      clearTimeout(dwell);
      if(camera.mode&&p){if(instant)readout(p);else dwell=setTimeout(()=>readout(p),180)}
    }
    const tools=el('div','net-zoom');
    const zoom=by=>{camera.scale=Math.max(.8,Math.min(1.6,(camera.scale||1)*by));draw(active)};
    function reset(){camera.scale=1;draw(active)}
    for(const [key,name,fn] of [['minus','Zoom out',()=>zoom(.84)],['plus','Zoom in',()=>zoom(1.19)],['focus','Center selected node',reset]]){
      const b=btn('','icon',fn,name);b.title=name;b.append(icon(key));tools.append(b);
    }
    const idle=el('div','net-idle'),count=el('span','net-count'),stats=el('div','net-stats');
    const key=el('span','net-key','Limit or caveat'),hint=el('span','net-hint','Select a line to see why it connects.');
    stats.append(count,btn(edges.length+' links','net-links',browse),el('span','space'),hint,key,tools);

    // One small index of the same geometry. Panning moves just the rectangle.
    const nav=vec('svg',{'aria-hidden':true,class:'net-nav',preserveAspectRatio:'none'});
    const frame=vec('rect',{class:'net-window'});
    const picker=el('select','net-match');
    const matched=order.filter(p=>p.card.classList.contains('matches'));
    const menu=el('div','net-menu'),context=btn('','net-context',()=>jump(destination));
    let destination;
    function readout(p){
      destination=p?.parent;
      context.hidden=!destination||matched.length>0;
      if(!matched.length&&p)picker.value=p.id;
      nav.querySelector('.destination')?.classList.remove('destination');
      if(context.hidden)return;
      destination.dot?.classList.add('destination');
      const e=edges[p.via];
      const words=typeset(el('span','net-destination'),describe(destination.n),true);
      context.title='Show on map — '+menuText(describe(destination.n),words);
      context.replaceChildren(el('span',weak(e)?'qualified':'',relationAt(e,p)),words,icon('next'));
    }
    if(matched.length)menu.append(anchor(active.n));
    menu.append(picker);idle.append(nav,menu,context,stats);
    picker.title=matched.length?'Switch node for this sentence':'Show a node on the map and in the paper';
    picker.setAttribute('aria-label',matched.length?'Nodes linked to '+passageRef(camera.match):'Jump to a node');
    picker.onchange=()=>jump(records.get(picker.value),!!matched.length);
    function prepare(){
      const expanded=!!camera.mode;
      nav.style.display=expanded?'':'none';context.hidden=true;
      idle.classList.toggle('navigable',expanded);
      menu.hidden=!expanded&&!matched.length;
      key.hidden=expanded||!edges.some(weak);
      hint.hidden=expanded||matched.length>0||!edges.length;
    }
    function index(visible,width,height){
      if(camera.mode)view.onscroll();
      if(!menu.hidden){
        picker.replaceChildren();
        for(const p of matched.length?matched:visible){
          const option=el('option','',p.caption+' — '+kind(p.n).textContent);
          option.value=p.id;picker.append(option);
        }
        picker.value=active.id;
      }
      if(!camera.mode)return;
      nav.setAttribute('viewBox','0 0 '+width+' '+height);
      const group=vec('g');
      for(const {a,b,path,extra} of edgesView){
        if(!extra&&a.visible&&b.visible)group.append(path.cloneNode(false));
      }
      for(const p of visible)group.append(p.dot=vec('rect',{x:p.x-p.w/2,y:p.y-p.h/2,width:p.w,height:p.h,rx:12,
        class:p===active?'here':p===root?'main':p.card.classList.contains('boundary')?'boundary':p.n.basis}));
      nav.replaceChildren(group,frame);readout(opened||active);
      frame.setAttribute('width',lastWidth);
    }
    view.onscroll=()=>{
      if(!camera.mode)return;
      const {scrollLeft,scrollTop}=view;
      frame.setAttribute('x',scrollLeft);frame.setAttribute('y',scrollTop);
    };
    function panTo(e){
      const b=nav.getBoundingClientRect();
      view.scrollTo((e.clientX-b.x)*layer.offsetWidth/b.width-view.clientWidth/2,
        (e.clientY-b.y)*layer.offsetHeight/b.height-view.clientHeight/2);
      view.onscroll();
    }
    nav.onpointerdown=e=>{nav.setPointerCapture(e.pointerId);panTo(e)};
    nav.onpointermove=e=>{if(nav.hasPointerCapture(e.pointerId))panTo(e)};
    const close=action('Close','x',restore,'quiet-action close-relation');
    close.setAttribute('aria-label','Close connections');
    function clear(){
      for(const {g,verb} of edgesView){g.classList.remove('active');verb.setAttribute('aria-expanded','false')}
      for(const p of order)p.card.classList.remove('endpoint');
    }
    function restore(){
      clear();scene=null;
      info.className='network-info';info.replaceChildren(idle);
      if(resume){
        view.scrollTo(...resume.pan);
        resume.trigger?.focus({preventScroll:true});
        resume=null;
      }
    }
    function inspect(trigger){
      resume??={pan:[view.scrollLeft,view.scrollTop],trigger};
      clear();info.classList.add('inspecting');info.replaceChildren(close);
    }
    function reveal(p,q=p){
      const y1=Math.min(p.y-p.h/2,q.y-q.h/2)-9,y2=Math.max(p.y+p.h/2,q.y+q.h/2)+9;
      if(y2-y1<=view.clientHeight)view.scrollTop=Math.max(y2-view.clientHeight,Math.min(y1,view.scrollTop));
      close.focus({preventScroll:true});
      info.scrollTop=0;
    }
    function endpoint(p,e){
      const box=el('div','net-end');
      box.dataset.key=p.id;
      const sid=edgeAt(e,p.id)||sidOf(p.n);
      box.append(typeset(btn('','net-go',()=>jump(p,false,sid)),p===root?phrase(p.n):describe(p.n),true),manuscript(sid,p.id));
      return box;
    }
    function explain(i){
      if(scene===i){restore();return}
      const {e,a,b,g,verb}=edgesView[i];
      inspect(verb);scene=i;
      g.classList.add('active');verb.setAttribute('aria-expanded','true');
      for(const p of [a,b])p.card.classList.add('endpoint');
      const link=el('div','net-pair'),rel=el('span',weak(e)?'qualified':'',verbFor(e));
      rel.append(icon('arrow'));link.append(endpoint(a,e),rel,endpoint(b,e));
      const text=el('p','net-why');
      const why=tagTarget(el('span',''),'edge:'+i);typeset(why,e.why,true);text.append(why);
      const issue=issues.find(v=>v.id===e.issue);
      const status={open:'Unverified',partial:'Limited scope',conflict:'Conflicting evidence'}[e.status]||'';
      if(status)text.prepend(el('strong','net-status',status),' ');
      const more=el('div','net-actions');
      more.append(btn('Trace link','net-links',ev=>visit(ev,b.id,i)),askItem('edge:'+i,'Ask about link'));
      info.append(link,text);
      if(issue)info.append(typeset(el('p','net-issue'),issue.title,true));
      info.append(more);reveal(a,b);
    }
    function across(p){
      inspect(p.cross);scene=p;
      info.append(typeset(el('strong'),describe(p.n),true));
      for(const i of p.extra){
        const e=edges[i],q=other(p,e);
        const b=btn('','net-out',()=>explain(i));
        b.dataset.edge=i;
        const excerpt=typeset(el('span','net-excerpt'),describe(q.n),true);
        excerpt.append(typeset(el('span'),e.why,true));
        b.append(el('span',weak(e)?'qualified':'',relationAt(e,p)),excerpt,icon('next'));
        info.append(b);
      }
      reveal(p);
    }
    function jump(p,match=false,at=null){
      if(!p)return;
      if(!match&&!p.visible)camera.mode=true;
      // The map is rebuilt on a source change. Keep the picker usable with
      // arrow keys, or continue from the destination of a keyboard jump.
      const key=document.activeElement;
      const focus=key===picker?'.net-match':key?.matches(':focus-visible')?'.net-node[aria-pressed=true]':'';
      if(selectOnMap(match?camera.match:at||sidOf(p.n),p.id,!match)&&focus)
        document.querySelector(focus)?.focus({preventScroll:true});
    }
    function locate(p){
      restore();active=p;center(p);
      p.b.focus({preventScroll:true});
    }
    function change(mode,p=records.get(focus)){
      camera.mode=mode;camera.scale=1;
      active=mode?p:p.owner;highlight(null);restore();draw(active);updateURL();
    }
    function center(p){
      if(!p.visible)p=p.owner;
      const q=p.parent||p;
      // Keep both ends of the nearest step in sight when they fit together.
      function offset(a,b,u,v,length){
        const start=Math.min(a-u/2,b-v/2)-4,end=Math.max(a+u/2,b+v/2)+4,mid=a-length/2;
        return end-start>length?mid:Math.min(start,Math.max(mid,end-length));
      }
      view.scrollTo(offset(p.x,q.x,p.w,q.w,view.clientWidth),offset(p.y,q.y,p.h,q.h,view.clientHeight));
    }
    // A partially visible button doesn't trigger native Tab scrolling. Fit
    // the card as a whole when possible, including the keyboard outline.
    function showFocus(){
      const key=document.activeElement;
      if(!layer.contains(key)||!key.matches(':focus-visible'))return;
      const item=key.getBoundingClientRect(),card=(key.closest('.net-card')||key).getBoundingClientRect();
      const rect=view.getBoundingClientRect();
      const shift=(axis,size,limit)=>{
        const box=card[size]+12<=limit?card:item;
        const a=box[axis]-rect[axis]-6,b=a+box[size]+12-limit;
        return a<0||box[size]+12>limit?a:Math.max(0,b);
      };
      view.scrollBy(shift('left','width',view.clientWidth),shift('top','height',view.clientHeight));
    }
    layer.addEventListener('focusin',()=>requestAnimationFrame(showFocus));
    function draw(target){
      const W=view.clientWidth;
      if(!W)return;
      const compact=W<575,thin=W<365;
      // Keep adjoining labels readable even on a narrow split. A folded
      // statement is still attached to its original branch.
      const keep=new Set([root]);
      for(const wing of [upper,lower]){
        const major=wing.filter(p=>heads.includes(p)).slice(0,thin?2:3);
        for(const p of major)keep.add(p);
        let left=(thin?2:compact?3:4);
        for(const p of major)for(const q of p.kids)if(heads.includes(q)&&left-->0)keep.add(q);
      }
      for(const p of order){
        p.count=0;
        p.owner=keep.has(p)?p:(p.parent?.owner||root);
        if(p!==p.owner)p.owner.count++;
      }
      // An empty mode shows principal branches, a node ID unfolds one group,
      // and true reveals the entire network, including a node named "all".
      if(camera.mode==null||camera.match&&active.visible==null&&camera.mode!==true){
        camera.mode=keep.has(active)?'':active.owner.id;
      }
      if(camera.mode&&camera.mode!==true)camera.mode=records.get(camera.mode)?.owner.id||'';
      const all=camera.mode===true,spread=!!camera.mode,z=camera.scale||1;
      summary.textContent=spread&&!all?'Fold all':'Branches';
      summary.setAttribute('aria-pressed',String(!spread));fit.setAttribute('aria-pressed',String(all));
      tools.hidden=!spread;prepare();
      const H=view.clientHeight;lastWidth=W;
      layer.classList.toggle('spread',spread);
      layer.style.setProperty('--z',z);
      const gap=spread?(compact?10:17)*z:Math.min(20,Math.max(7,W*.023)),pad=Math.min(36,Math.max(9,W*.03));
      const fitColumns=Math.max(3,Math.round(W/414-.5)*2+1);
      const slot=Math.max(126,Math.min(276,Math.max(125,W/fitColumns))*z);
      for(const p of order)p.visible=all||keep.has(p)||p.owner.id===camera.mode;
      const rows=[[root]];
      for(const side of [upper,lower]){
        let row=side.filter(p=>p.visible);
        while(row.length){
          if(side===upper)rows.unshift(row);else rows.push(row);
          for(const p of row)p.children=p.kids.filter(q=>q.visible);
          row=row.flatMap(p=>p.children);
        }
      }
      const visible=rows.flat();
      const columns=Math.max(...rows.map(ps=>ps.length));
      const width=spread?Math.max(W,columns*slot-gap+2*pad):W;
      const space=Math.min(W-2*pad,1060)+gap;
      // WebKit recalculates focus for each hidden control in a live layer.
      // Batch visibility changes off screen. Zoom alone keeps the layer intact.
      const regroup=order.some(p=>p.visible===p.card.hidden);
      const focused=regroup&&layer.contains(document.activeElement)?document.activeElement:null;
      if(regroup)layer.remove();
      for(const p of order)p.card.hidden=!p.visible;
      for(const ps of rows){
        const dx=spread?slot:space/ps.length;
        for(const [j,p] of ps.entries()){
          p.rowNodes=ps;
          p.x=width/2+dx*(j-(ps.length-1)/2);
          p.w=p===root?Math.min(spread?410*z:625,W-2*pad):Math.min(dx-gap,340);
          p.card.style.cssText='width:'+p.w+'px';
          p.extra=p.links.filter(i=>!chosen.has(i));
          p.cross.hidden=!spread||!p.extra.length;
          if(!p.cross.hidden){
            p.cross.textContent=p.extra.length+' other '+(p.extra.length===1?'link':'links');
            p.cross.setAttribute('aria-label',p.cross.textContent+' for '+short(p.n));
          }
          p.fold.hidden=!p.count||all;
          if(!p.fold.hidden){
            const open=camera.mode===p.id;
            p.fold.replaceChildren(el('span','',open?'Fold':p.count+(p.count===1?' node':' nodes')),icon('down'));
            p.fold.setAttribute('aria-expanded',String(open));
            p.fold.setAttribute('aria-label',(open?'Fold':('Show '+p.count+(p.count===1?' node':' nodes')))+' near '+short(p.n));
          }
        }
      }
      for(const {a,b,extra,g,verb} of edgesView){
        const show=a.visible&&b.visible&&(!extra||spread);
        g.style.display=show?'':'none';verb.hidden=!show;
      }
      if(regroup)view.append(layer);
      // Move each subtree toward its parent without changing the order of
      // siblings. Adjacent rows can now share space between large branches.
      if(spread)for(let pass=0;pass<6;pass++){
        for(const row of (pass%2?rows.slice().reverse():rows)){
          if(row[0]===root)continue;
          const min=width/2-(columns-1)*slot/2;
          let prev=min-slot;
          for(const p of row){
            const near=p.children.concat(p.parent||root);
            const landmarks=keep.has(p)&&p.parent===root?row.filter(k=>keep.has(k)):[];
            const ideal=landmarks.length?width/2+(landmarks.indexOf(p)-(landmarks.length-1)/2)*slot:
              near.reduce((sum,q)=>sum+q.x,0)/near.length;
            p.x=prev=Math.max(prev+slot,ideal);
          }
          prev=width-min+slot;
          for(let i=row.length-1;i>=0;--i)row[i].x=prev=Math.min(row[i].x,prev-slot);
        }
      }
      count.textContent=(all?'':visible.length+' of ')+nodes.size+(nodes.size===1?' node':' nodes');
      const heights=rows.map(ps=>Math.max(...ps.map(p=>p.card.offsetHeight)));
      lastProbe=probe.offsetHeight;
      const sum=heights.reduce((x,y)=>x+y,0);
      // In a short pane the links above and below the claim need to fit with it.
      const spacing=H<270?Math.max(48,48*z):Math.max(63,73*z);
      const band=spread?spacing:Math.min(85,Math.max(48,(H-sum-2*pad)/Math.max(1,rows.length-1)));
      const height=Math.max(H,sum+band*(rows.length-1)+pad*2);
      layer.style.width=width+'px';layer.style.height=height+'px';
      let y=(height-sum-band*(rows.length-1))/2;
      rows.forEach((ps,i)=>{
        for(const p of ps){
          p.y=y+heights[i]/2;p.row=heights[i];p.h=p.row;p.card.style.height=p.h+'px';
          p.card.style.left=p.x+'px';p.card.style.top=p.y+'px';
        }
        y+=heights[i]+band;
      });
      for(const row of edgesView)if(!row.verb.hidden)wire(row,band);
      if(camera.pan&&camera.pan[2]===W){view.scrollTo(...camera.pan.slice(0,2));camera.pan=null}
      else if(target){camera.pan=null;center(target)}
      index(visible,width,height);
      // The destination row can take a second line on a short display.
      lastHeight=view.clientHeight;frame.setAttribute('height',lastHeight);
      if(focused)(focused.closest('[hidden]')?view:focused).focus({preventScroll:true});
      showFocus();
    }
    function wire({i,a,b,verb,extra,path,arrow,hit},band){
      let d,x,y,pick,s=1;
      if(extra){
        s=a.y<=b.y?1:-1;
        const ax=a.x,ay=a.y+s*a.h/2;
        x=b.x;y=b.y-(a.y===b.y?-1:s)*b.h/2;
        if(a.y===b.y)s=-1;
        const bend=a.y===b.y?36:Math.max(28,Math.abs(y-ay)/2);
        d='M'+ax+' '+ay+'C'+ax+' '+(ay+bend*(a.y===b.y?1:s))+' '+x+' '+(y-bend*s)+' '+x+' '+y;
      }else{
        const q=a.via===i?a:b,p=q===a?b:a,t=q.side;
        const siblings=(p===root?(t<0?upper:lower):p.kids).filter(v=>v.visible&&v.parent===p);
        const index=siblings.indexOf(q);
        let px=p.x+(p.w*(index+.5)/siblings.length-p.w/2)*.83;
        const py=p.y+t*p.h/2,qy=q.y-t*q.h/2;
        const cy=p.y+t*(p.row/2+band*.52);
        if(siblings.length>maxBranches&&Math.abs(q.x-p.x)>.5){
          // Share a line across distant branches, keeping qualifications
          // separate. Each segment selects the next branch along the line.
          const side=Math.sign(q.x-p.x),limited=weak(edges[i]);
          const bar=p.y+t*(p.row/2+band*(limited ? .18 : .34));
          px=p.x+side*p.w*(limited ? .34 : .23);
          const dx=Math.sign(q.x-px)*Math.min(10,Math.abs(q.x-px)/2);
          const end='H'+(q.x-dx)+'Q'+q.x+' '+bar+' '+q.x+' '+cy+'V'+qy;
          d='M'+px+' '+py+'Q'+px+' '+bar+' '+(px+dx)+' '+bar+end;
          for(let j=index-side;siblings[j]&&Math.sign(siblings[j].x-p.x)===side;j-=side){
            if(weak(edges[siblings[j].via])!==limited)continue;
            pick='M'+(siblings[j].x+side*10)+' '+bar+end;break;
          }
        }else d='M'+px+' '+py+'C'+px+' '+(cy-t*band*.095)+' '+q.x+' '+(cy-t*band*.39)+' '+q.x+' '+cy+'V'+qy;
        verb.style.left=q.x+'px';verb.style.top=(q.y-t*(q.row/2+band*.30))+'px';
        x=q===a?px:q.x;y=q===a?py:qy;s=q===a?-t:t;
      }
      path.setAttribute('d',d);hit.setAttribute('d',pick||d);
      arrow.setAttribute('d','M'+(x-3.8)+' '+(y-s*6)+'L'+x+' '+y+'L'+(x+3.8)+' '+(y-s*6));
    }
    view.onpointerdown=e=>{
      pan=false;
      if(e.button===0&&e.pointerType==='mouse')drag={x:e.clientX+view.scrollLeft,y:e.clientY+view.scrollTop};
    };
    view.onpointermove=e=>{
      if(!drag)return;
      if(!pan&&Math.hypot(drag.x-e.clientX-view.scrollLeft,drag.y-e.clientY-view.scrollTop)<5)return;
      pan=true;view.setPointerCapture(e.pointerId);view.scrollTo(drag.x-e.clientX,drag.y-e.clientY);
    };
    view.onpointerup=view.onpointercancel=view.onlostpointercapture=()=>{drag=null};
    view.onwheel=e=>{if(camera.mode&&(e.ctrlKey||e.metaKey)){e.preventDefault();zoom(Math.exp(-e.deltaY*.01))}};
    view.onkeydown=e=>{
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      const p=records.get(e.target.closest('.net-node')?.dataset.node);
      if(p&&e.key.startsWith('Arrow')){
        const row=p.rowNodes,dir=e.key==='ArrowUp'?-1:1;
        const next=e.key==='ArrowLeft'||e.key==='ArrowRight'?
          row[row.indexOf(p)+(e.key==='ArrowLeft'?-1:1)]:
          p.links.map(i=>other(p,edges[i])).filter(q=>q.visible&&(q.y-p.y)*dir>0)
            .sort((a,b)=>Math.hypot(p.x-a.x,p.y-a.y)-Math.hypot(p.x-b.x,p.y-b.y))[0];
        if(next){e.preventDefault();locate(next)}
        return;
      }
      if(!camera.mode)return;
      if(e.key==='+'||e.key==='=')zoom(1.19);
      else if(e.key==='-')zoom(.84);
      else if(e.key==='Home')reset();
      else return;
      e.preventDefault();
    };
    restore();
    const refresh=()=>draw(scene==null?active:null);
    // The root title tracks font and text spacing changes inside a fixed pane.
    const probe=root.card.querySelector('.net-label');
    let sizingFrame,lastProbe;
    // Rebuild the open relationship before the reader restores keyboard
    // focus. Keep the original pan separately for Close and Escape.
    const prior=camera.inspection;
    delete camera.inspection;
    if(prior){
      draw(active);
      if(prior.node)across(records.get(prior.node));
      if(prior.edge!=null)explain(prior.edge);
      if(prior.width===view.clientWidth)view.scrollTo(prior.x,prior.y);
      info.scrollTop=prior.scroll;
    }
    const observer=new ResizeObserver(()=>{
      cancelAnimationFrame(sizingFrame);
      sizingFrame=requestAnimationFrame(()=>{
        if(view.clientWidth!==lastWidth||probe.offsetHeight!==lastProbe||scene==null&&view.clientHeight!==lastHeight)refresh();
      });
    });
    observer.observe(view);observer.observe(probe);document.fonts.addEventListener('loadingdone',refresh);
    return ()=>{
      camera.pan=[...(resume?.pan||[view.scrollLeft,view.scrollTop]),view.clientWidth];camera.active=active.id;
      if(scene!=null)camera.inspection={
        node:resume?.trigger?.closest('.net-card')?.dataset.key,edge:Number.isInteger(scene)?scene:null,
        x:view.scrollLeft,y:view.scrollTop,width:view.clientWidth,scroll:info.scrollTop
      };
      clearTimeout(dwell);cancelAnimationFrame(sizingFrame);observer.disconnect();document.fonts.removeEventListener('loadingdone',refresh);exitScreen();
    };
  }

  return {overview,precise,nodeAt,neighbors,relation,neighborhood,focusGraph,centerNode,cleanup};
}
