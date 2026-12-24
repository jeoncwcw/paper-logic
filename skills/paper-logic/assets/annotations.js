// Keep ranges out of the document tree. Selection, citations, math and screen
// readers see the original sentences even with overlapping annotations.
function paperAnnotations({el,btn,typeset,icon,owner,sentences,passageRef,write,base,edit,open,close,read,ask,announce,pairing,sameNote,clearSelection}){
  const $=id=>document.getElementById(id),page=$('page'),paper=$('paper');
  const palette={gold:'Yellow',sage:'Green',sky:'Blue',lilac:'Purple',orange:'Orange',rose:'Rose',teal:'Teal',slate:'Slate'};
  const rail=el('div','annotation-rail'),memo=new Map(),ids=[...sentences.keys()];
  const order=new Map(ids.map((id,i)=>[id,i]));
  const notice=el('div','place-note'),card=el('section','annotation-card');
  let pins=[],frame=0,placing=null,restore=null,cardScroll=0,current;
  rail.setAttribute('role','group');rail.setAttribute('aria-label','Margin notes and highlights');
  notice.hidden=card.hidden=true;card.tabIndex=-1;card.setAttribute('aria-label','Annotation');card.setAttribute('role','dialog');
  page.append(rail);page.before(notice);document.body.append(card);
  // A version-one notebook already preserves the target string, so even an
  // older reader can read, export and resave a highlight as an ordinary note.
  const key=new RegExp('^(mark|pin):('+Object.keys(palette).join('|')+String.raw`|plain):(\d{1,8}):(s\d{1,60}):(\d{1,8})(:src)?$`);
  function meta(x,project=true){
    const m=key.exec(x.target);
    if(!m||!(x.kind==='note'||x.kind==='answer'&&m[1]==='pin'&&m[2]==='plain')||
       !order.has(x.sid)||!order.has(m[4])||order.get(m[4])<order.get(x.sid)||
       +m[5]<=(m[4]===x.sid?+m[3]:0))return null;
    const a={only:m[1]==='mark',color:m[2],start:+m[3],last:m[4],end:+m[5]};
    if(m[6]&&(a.last!==x.sid||a.end>sentences.get(x.sid).text.length))return null;
    // Restoring a draft validates its reference before the paper is typeset.
    if(!project)return a;
    if(m[6]){
      const projected=onPage(x.sid,a.start,a.end);
      return {...a,raw:[a.start,a.end],...projected,unresolved:!projected};
    }
    // A skill can select the entire source sentence without a layout engine.
    // Only an exact, complete source quote can stand for its typeset range.
    if(!a.start&&a.last===x.sid){
      const text=sentences.get(x.sid).text;
      if(a.end===text.length&&(a.only?text===x.text:paperPrefix(text,1200)===x.excerpt)&&runs(x.sid).text!==text){
        a.originalEnd=a.end;a.end=runs(x.sid).text.length;
      }
    }
    return a;
  }
  function span(item,limit=Infinity){
    const end=meta(item,false)?.last;
    if(!end)return [item.sid];
    const first=order.get(item.sid),last=order.get(end);
    return [...ids.slice(first,Math.min(last,first+limit-1)),end];
  }
  function encode(a,only,color){
    const [start,end]=a.raw||[a.start,a.originalEnd||a.end];
    return [only?'mark':'pin',color,start,a.last,end].join(':')+(a.raw?':src':'');
  }
  const pin=a=>a?encode(a,false,'plain'):'';
  function reference(sid,excerpt,target){
    if(typeof target!=='string'||!target.startsWith('pin:plain:')||!excerpt)return;
    const row={kind:'note',sid,excerpt,target};
    if(meta(row,false))return row;
  }
  function runs(sid){
    if(memo.has(sid))return memo.get(sid);
    const node=$('sentence-'+sid),walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    const parts=[],formulas=[];let text='',n;
    while((n=walker.nextNode())){
      if(!n.length||n.parentElement.closest('.ordinal,.eq-number,annotation,annotation-xml'))continue;
      const node=n.parentElement.closest('.math'),part={n,start:text.length,end:text.length+n.length};
      if(node?.paperSource){
        if(formulas.at(-1)?.node!==node)formulas.push({node,start:part.start});
        part.math=formulas.at(-1);part.math.end=part.end;
      }
      parts.push(part);text+=n.data;
    }
    // Displays follow the sentence. Each occupies one new offset after its
    // text, independent of how MathML lays out indices, matrices or labels.
    const displays=[];
    for(let n=node.nextElementSibling;n?.dataset.sid===sid&&n.paperSource;n=n.nextElementSibling){
      const start=text.length+displays.length,end=start+1,range=new Range();
      range.selectNodeContents(n.firstElementChild);
      const part={sid,n,start,end,text:n.paperSource,range,math:{start,end},display:true};
      displays.push(part);parts.push(part);
    }
    const row={parts,text,formulas,displays};memo.set(sid,row);return row;
  }
  function segment(sid,from,to){
    const {parts,text,formulas}=runs(sid),start=from??0,end=to??text.length;
    const a=parts.find(p=>start>=p.start&&start<p.end),b=parts.find(p=>end>p.start&&end<=p.end);
    if(!a||!b||end<=start)return;
    let range=paper.original?.range(sid,start,end);
    if(!range){
      range=new Range();range.setStart(a.n,start-a.start);range.setEnd(b.n,end-b.start);
    }
    // Keep offsets in displayed characters for old notebooks. Save the
    // original TeX so a subscript or exponent cannot turn into a number.
    let quote='',cursor=start;
    for(const f of formulas)if(f.start>=start&&f.end<=end){
      quote+=text.slice(cursor,f.start)+f.node.paperSource;cursor=f.end;
    }
    return {sid,start,end,text:quote+text.slice(cursor,end),range};
  }
  // An exact source quote may occur several times. Only translate an
  // occurrence when the same number of matches exists on both sides.
  function matchAt(from,to,quote,offset){
    if(!quote||offset==null||!from?.startsWith(quote,offset))return;
    const positions=text=>{
      const hits=[];
      for(let i=text.indexOf(quote);i>=0;i=text.indexOf(quote,i+1))hits.push(i);
      return hits;
    };
    const hits=positions(from),other=from===to?hits:positions(to),index=hits.indexOf(offset);
    if(index>=0&&hits.length===other.length)return {at:other[index],index:index+1,total:hits.length};
  }
  const shown=sid=>runs(sid).shown??=segment(sid)?.text||'';
  function inSource(sid,a,quote){
    if(a?.last!==sid||a.unresolved||segment(sid,a.start,a.end)?.text!==quote)return;
    const offset=a.start?segment(sid,0,a.start)?.text.length:0;
    return matchAt(shown(sid),sentences.get(sid).text,quote,offset);
  }
  function matchLabel(x,a=meta(x)){
    if(a?.last!==x.sid)return '';
    const hit=inSource(x.sid,a,a.only?x.text:x.excerpt);
    return hit?.total>1?'Match '+hit.index+' of '+hit.total:'';
  }
  function addMatch(root,x,a){
    const label=matchLabel(x,a);
    if(label)root.append(el('div','occurrence',label));
  }
  function quoteInto(target,x,a=meta(x)){
    const words=a?.only?x.text:x.excerpt;
    const hit=a&&inSource(x.sid,a,words);
    if(!hit||hit.total===1||words.length>90)return typeset(target,words);
    // Show context in a separate style. Only the selected words are saved,
    // used for an exact jump or passed to Ask as the excerpt.
    const raw=sentences.get(x.sid).text,before=raw.slice(0,hit.at),after=raw.slice(hit.at+words.length);
    const left=before.slice(-56).split(words).at(-1).match(/(?:[\p{L}\p{M}\p{N}-]+[ (,]+){0,3}$/u)[0];
    const right=after.slice(0,56).replaceAll('\\,','\u202f').split(words)[0]
      .match(/^[),.!?]*(?: +(?:\$[^$]+\$[.,]?|[\p{L}\p{N}-][^ \t\n{}$\\~]*)(?= |$)){0,5}/u)[0];
    target.append((left!==before?'…':'')+left);
    const mark=el('mark',a.color);
    typeset(mark,words);target.append(mark);
    typeset(target,right+(right.length<after.replaceAll('\\,',' ').length?'…':''));
    return target;
  }
  function onPage(sid,start,end){
    const source=sentences.get(sid).text,quote=source.slice(start,end);
    const match=matchAt(source,shown(sid),quote,start);
    if(!match)return;
    const offset=i=>{
      for(const f of runs(sid).formulas){
        if(i<=f.start)break;
        i-=f.node.paperSource.length-(f.end-f.start);
        if(i<f.end)return; // Never select a fraction of a formula.
      }
      return i;
    };
    const a=offset(match.at),b=offset(match.at+quote.length);
    if(a!=null&&b!=null&&segment(sid,a,b)?.text===quote)return {start:a,end:b};
  }
  function parts(a){
    return ids.slice(order.get(a.sid),order.get(a.last)+1).flatMap(id=>{
      const {text,displays}=runs(id),limit=text.length+displays.length;
      const start=id===a.sid?a.start:0,end=id===a.last?a.end:limit;
      if(end>limit||end<=start)return [];
      const words=segment(id,start,Math.min(end,text.length));
      const math=displays.filter(d=>d.start>=start&&d.end<=end);
      return words?[words,...math]:math;
    });
  }
  const textOf=list=>list.map(v=>v.text).join(' ');
  // Honor both offsets for repeated words. Never jump to a different match
  // when an imported note's offsets disagree with the displayed quotation.
  function anchored(x,a=meta(x)){
    if(!a||a.unresolved||!order.has(x.sid))return [];
    const result=parts({...a,sid:x.sid}),quote=a.only?x.text:x.excerpt;
    if(!quote||result[0]?.sid!==x.sid||result.at(-1)?.sid!==a.last)return [];
    const same=t=>t===quote||!a.only&&quote.length===1200&&t.startsWith(quote);
    // Earlier readers skipped displays between sentences. Reopen their
    // original ranges without silently extending an old highlight.
    const words=result.filter(p=>!p.display);
    if(words[0]?.sid===x.sid&&words[0].start===a.start&&words.at(-1).sid===a.last&&words.at(-1).end===a.end&&
      (same(textOf(words))||same(words.map(p=>runs(p.sid).text.slice(p.start,p.end)).join(' '))))return words;
    return a.originalEnd||same(textOf(result))?result:[];
  }
  function ranges(sid,phrase,row){
    if(row&&meta(row))return anchored(row).map(part=>part.range);
    if(!phrase)return [];
    const {text}=runs(sid),start=text.indexOf(phrase);
    if(start<0||start!==text.lastIndexOf(phrase))return [];
    const part=segment(sid,start,start+phrase.length);
    return part?[part.range]:[];
  }
  const passage='.s,.display-math[data-sid],.pdf-word[data-sid]';
  function textAnchor(range){
    const ends=(n,first)=>{
      const el=n.nodeType===3?n.parentElement:n;
      return el.closest(passage)||Array.from((el.closest('.par')||el).querySelectorAll(passage))
        .filter(s=>range.intersectsNode(s)).at(first?0:-1);
    };
    const sid=ends(range.startContainer,true)?.dataset.sid,last=ends(range.endContainer,false)?.dataset.sid;
    if(!owner.has(sid)||!owner.has(last))return;
    const a=runs(sid).parts.find(p=>range.intersectsNode(p.n));
    const b=runs(last).parts.findLast(p=>range.intersectsNode(p.n));
    if(!a||!b)return;
    return {sid,last,start:a.math?.start??a.start+(range.startContainer===a.n?range.startOffset:0),
      end:b.math?.end??(range.endContainer===b.n?b.start+range.endOffset:b.end)};
  }
  function capture(range){
    if(!paper.contains(range.commonAncestorContainer))return;
    const anchor=paper.original?paper.original.capture(range):textAnchor(range);
    if(!anchor||order.get(anchor.sid)>order.get(anchor.last))return;
    const list=parts(anchor);
    const head=list.find(v=>v.text.trim()),tail=list.findLast(v=>v.text.trim());
    if(!head)return;
    const selection={sid:head.sid,last:tail.sid,start:head.start+head.text.length-head.text.trimStart().length,
      end:tail.end-tail.text.length+tail.text.trimEnd().length,text:textOf(list).trim()};
    if(head.sid===tail.sid&&!head.display&&!tail.display){
      const raw=sentences.get(head.sid).text;
      if(raw!==selection.text&&/[\\$~]|--/.test(raw)){
        const hit=inSource(head.sid,selection,selection.text);
        if(hit&&/[\\$~]|--/.test(raw.slice(0,hit.at+selection.text.length)))
          selection.raw=[hit.at,hit.at+selection.text.length];
      }
    }
    return selection;
  }
  function mark(a,color){
    if(!a||!Object.hasOwn(palette,color))return;
    dismiss();if(placing)stop(false,false);
    // A legacy quote that skipped a display can have the same endpoints.
    const existing=pins.filter(p=>p.x.sid===a.sid&&p.a?.start===a.start&&p.a.last===a.last&&
      p.a.end===a.end&&p.selected.length===parts(a).length);
    const prior=existing.find(p=>p.a.only)||(existing.length===1?existing[0]:null);
    const target=encode(prior?.a||a,!prior||prior.a.only,color);
    const entry=prior?.x||{...base(a.sid),text:a.text,excerpt:''};
    if(entry.target===target)return;
    write({...entry,target});
    if(highlighting()){
      changes.push({before:prior?.x,after:pins.find(p=>p.x.id===entry.id).x});
      if(changes.length>20)changes.shift();
      undo.disabled=false;
    }
    announce(prior?'Highlight updated':'Highlight added',!!globalThis.CSS?.highlights);
  }
  function note(a){
    if(placing)return choose(a.sid,a);
    edit({...base(a.sid,a.text),target:pin(a)});
  }
  function addText(x){
    const a=meta(x);
    edit(a?.only?{...x,target:encode(a,false,a.color),text:'',excerpt:paperPrefix(x.text,1200)}:{...x});
  }
  function askButton(x){
    // Offer only words matched to the paper, never the reader's own note.
    const a=meta(x),quote=a?.only?x.text:x.excerpt;
    const exact=quote&&quote.length<=600&&anchored(x,a).length;
    const label=exact?'Ask':a&&a.last!==x.sid?'Ask about first sentence':'Ask about sentence';
    const button=btn(label,'text-button ask-passage',()=>{
      dismiss(true);
      ask(x.sid,exact?quote:'',exact?pin(a):'');
    });
    button.title=(exact?'Ask about the selected words.':quote?.length>600?
      'Select up to 600 characters to ask about the exact wording.':'The original words could not be matched.')+' Your note stays private.';
    button.setAttribute('aria-description',button.title);
    return button;
  }
  function colors(handler,current){
    const group=el('div','ink-options');
    group.setAttribute('role','group');group.setAttribute('aria-label','Highlight color');
    for(const [color,name] of Object.entries(palette)){
      const b=btn('','ink-choice '+color,()=>handler(color),'Highlight in '+name.toLowerCase());
      b.title=name+' highlight';b.dataset.ink=color;b.dataset.key=name[0];
      if(current)b.setAttribute('aria-pressed',String(current===color));
      group.append(b);
    }
    return group;
  }
  // Only an explicit drag in the manuscript can apply ink automatically.
  // Touch and keyboard selections stay adjustable until the reader picks a color.
  const toggle=$('highlighter'),bar=$('ink-bar'),highlighting=()=>!bar.hidden,changes=[];
  let tint='gold',drag;
  const undo=btn('Undo','text-button',()=>{
    const {before,after}=changes.pop(),now=pins.find(p=>p.x.id===after.id)?.x;
    undo.disabled=!changes.length;
    if(!now||!sameNote(now,after)){announce('Highlight changed elsewhere. Kept the newer version.');return}
    if(before)write({...now,target:before.target});else write(now,true);
    announce('Highlight undone',true);
  },'Undo last highlight');
  const done=btn('Done','text-button',()=>finishInk(true));
  const swatches=colors(color=>{
    tint=color;
    for(const b of swatches.children)b.setAttribute('aria-pressed',String(b.dataset.ink===color));
    applyInk();
  },tint);
  swatches.onpointerdown=e=>e.preventDefault();
  const touch=matchMedia('(pointer:coarse)').matches,hint=touch?'Select text, then tap a color':'Drag to highlight';
  bar.append(icon('highlighter'),el('span','ink-hint',hint),el('span','ink-brief',touch?'Select, then tap':'Drag text'),swatches,undo,done);
  toggle.onclick=()=>{
    if(pairing()){announce('Finish choosing a comparison first.');return}
    cancel();clearSelection();getSelection().removeAllRanges();
    undo.disabled=true;bar.hidden=false;paper.classList.add('highlighting');
    swatches.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    announce(hint+'. Enter marks a text selection. Escape finishes highlighting.',true);
  };
  function finishInk(focus){
    if(!highlighting())return;
    drag=null;changes.length=0;bar.hidden=true;paper.classList.remove('highlighting');
    const s=getSelection();
    if(paper.contains(s.anchorNode))s.removeAllRanges();
    if(focus)toggle.focus({preventScroll:true});
  }
  function applyInk(){
    const s=getSelection();
    if(s.isCollapsed||!s.rangeCount)return;
    const a=capture(s.getRangeAt(0));
    if(!a)return;
    if(a.text.length>24000){announce('Select a shorter passage.');return}
    s.removeAllRanges();mark(a,tint);
  }
  paper.addEventListener('pointerdown',e=>{
    if(highlighting()&&e.isPrimary&&e.button===0&&e.pointerType!=='touch'&&e.target.closest(passage)&&
        !e.target.closest('a,button,input,textarea'))drag=e;
  });
  document.addEventListener('pointerup',e=>{
    if(!drag||drag.pointerId!==e.pointerId)return;
    const start=drag;drag=null;
    if(Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>3)applyInk();
  },true);
  document.addEventListener('pointercancel',()=>drag=null,true);
  function pointTo(id){
    current=id;
    for(const b of rail.children){
      if(id&&b.records.includes(id))b.setAttribute('aria-current','location');
      else b.removeAttribute('aria-current');
    }
  }
  function activeMark(){
    if(!card.hidden&&card.notes.length===1)return card.notes[0];
    if(current&&(card.hidden||card.notes.some(x=>x.id===current)))
      return pins.find(p=>p.x.id===current)?.x;
  }
  function position(){
    frame=0;
    const viewport=page.getBoundingClientRect(),top=viewport.top-page.scrollTop;
    const groups=[];
    const points=pins.map(p=>{
      const row=paper.original?paper.original.nodeFor(p.x.sid):$('sentence-'+p.x.sid);
      const rects=p.selected.at(0)?.range.getClientRects();
      let box=rects?.[0]||row?.getBoundingClientRect();
      if(paper.original){
        // In a magnified two-column paper the other column may share this
        // baseline. Do not put a note against unrelated words.
        const visible=b=>b&&b.width>0&&b.left<viewport.left+page.clientWidth&&b.right>viewport.left;
        if(!visible(box))box=rects&&Array.from(rects).find(visible);
      }
      return box&&{p,y:box.top-top};
    }).filter(Boolean).sort((a,b)=>a.y-b.y);
    rail.style.translate=paper.original?page.scrollLeft+'px':'';
    for(const {p,y} of points){
      if(groups.length&&y-groups.at(-1).y<24)groups.at(-1).items.push(p);
      else groups.push({y,items:[p]});
    }
    // Keep the same buttons through font loading, reflows and notebook
    // sync. Replacing a focused button can swallow a keyboard activation.
    const previous=new Map([...rail.children].map(b=>[b.records[0],b]));
    const focus=document.activeElement?.records?.[0];
    const children=groups.map(({y,items})=>{
      // A plain note can share a line with a highlight after reflow.
      // Keep the count and all entries, with the visible ink in the margin.
      const lead=items.find(p=>p.a?.color&&p.a.color!=='plain')||items[0];
      const {x,a}=lead,multiple=items.length>1;
      const name=multiple?items.length+' annotations':a?.only?'Highlight':'Note';
      const b=previous.get(items[0].x.id)||btn('','',()=>show(b.group,b));
      b.group=items;b.className='annotation-pin '+(a?.color||'plain');
      const color=palette[a?.color],kind=a?.only?'highlight':color?'highlight with note':'note';
      const label=multiple?name+', including ':'';
      const text=paperPrefix((x.title||x.excerpt||x.text).replace(/\s+/g,' '),72);
      const match=lead.match;
      b.title=label+(color?color+' ':'')+kind+', '+passageRef(x.sid,'full')+'. '+(match?match+'. ':'')+text;
      b.setAttribute('aria-label',b.title);b.dataset.at=x.sid;
      b.records=items.map(p=>p.x.id);
      b.style.top=Math.round(y)+'px';
      if(b.caption!==name)b.replaceChildren(multiple?String(items.length):icon(a?.only?'book':'pen'));
      b.caption=name;
      return b;
    });
    if(previous.size!==children.length||children.some((b,i)=>b!==rail.children[i]))rail.replaceChildren(...children);
    if(current)pointTo(current);
    if(focus)(children.find(b=>b.records.includes(focus))||page).focus({preventScroll:true});
  }
  function resize(){if(!frame&&pins.length)frame=requestAnimationFrame(position)}
  new ResizeObserver(resize).observe(paper);
  function render(rows){
    if(!card.hidden&&card.notes.some(x=>!rows.some(y=>y.id===x.id&&sameNote(x,y)))){
      dismiss(card.contains(document.activeElement));
      announce('This annotation changed in another window. Select it again to see the latest version.');
    }
    if(placing?.id){
      const current=rows.find(x=>x.id===placing.id);
      if(current&&sameNote(placing,current))Object.assign(placing,current);
      else{cancel();announce('This note changed. Select it again to move it.')}
    }
    const css=globalThis.CSS?.highlights,colors={};
    // A moved or deleted note must not leave a second, stale color behind.
    const active=css?.get('excerpt')?.note;
    if(active&&!rows.some(x=>x.id===active.id&&x.target===active.target&&x.sid===active.sid)){
      pointTo();
      css.delete('excerpt');delete paper.dataset.quoteInk;
      paper.querySelectorAll('.quoted-math').forEach(n=>n.classList.remove('quoted-math'));
    }
    for(const pin of pins)for(const p of pin.selected)if(p.display)p.n.classList.remove(pin.a.color);
    pins=rows.map(x=>{
      const a=meta(x);
      let selected=[];
      if(a){
        selected=anchored(x,a);
        if(a.color!=='plain')for(const p of selected){
          (colors[a.color]??=[]).push(p.range);
          if(p.display)p.n.classList.add(a.color);
        }
      }
      return {x,a,selected,match:selected.length?matchLabel(x,a):''};
    });
    if(css&&globalThis.Highlight)for(const ink of Object.keys(palette)){
      if(colors[ink])css.set('ink-'+ink,new Highlight(...colors[ink]));
      else css.delete('ink-'+ink);
    }
    if(!pins.length){rail.style.translate='';rail.replaceChildren()}else resize();
  }
  function dismiss(focus=false){
    if(card.hidden)return;
    card.hidden=true;card.notes=null;card.replaceChildren();
    if(focus)(restore?.isConnected?restore:page).focus({preventScroll:true});
    restore=null;
  }
  function show(items,trigger,rect=trigger.getBoundingClientRect()){
    if(placing)cancel();
    restore=trigger;cardScroll=page.scrollTop;
    card.replaceChildren();card.notes=items.map(p=>p.x);card.hidden=false;
    const header=el('div','annotation-head');
    const back=btn('','icon',()=>dismiss(true),'Close annotation');back.append(icon('x'));
    const {x:first,a:anchor}=items[0],through=anchor?.last;
    const address=through&&through!==first.sid?passageRef(first.sid,'compact')+' – '+passageRef(through,'compact'):passageRef(first.sid);
    header.append(el('strong','',items.length===1?address:items.length+' annotations'),
      el('span','space'),back);
    card.append(header);
    for(const {x,a} of items){
      const section=el('div','annotation-entry'),actions=el('div','note-commands');
      if(items.length>1)section.append(btn(passageRef(x.sid),'text-button',()=>{dismiss();read(x.sid)}));
      addMatch(section,x,a);
      if(x.title)section.append(typeset(el('strong'),x.title,true));
      section.append(a?.only?quoteInto(el('p','ink-quote'),x,a):typeset(el('p'),x.text,true));
      if(a){
        const ink=colors(color=>{dismiss(true);write({...x,target:encode(a,a.only,color)})},a.color);
        if(a.color!=='plain'){
          const off=btn('Remove highlight','text-button',()=>{
            if(!a.only){dismiss(true);write({...x,target:encode(a,false,'plain')});return}
            const keep=btn('Keep','text-button',()=>show(items,trigger,rect));
            ink.replaceChildren(keep,btn('Confirm removal','text-button danger',()=>{dismiss();page.focus({preventScroll:true});write(x,true)}));
            keep.focus();
          });
          ink.append(off);
        }
        section.append(ink);
      }
      actions.append(btn(a?.only?'Add note':'Edit note','text-button',()=>{dismiss();addText(x)}));
      if(!a?.only)actions.append(btn('Move','text-button',()=>{dismiss();place(x)}));
      actions.append(askButton(x),btn('Show in Notes','text-button',()=>{dismiss();open('notes',x.id)}));
      section.append(actions);card.append(section);
    }
    const gap=10,area=page.getBoundingClientRect();
    card.style.width=Math.min(440,Math.max(308,area.width-gap*2),innerWidth-gap*2)+'px';
    for(const p of card.querySelectorAll('.annotation-entry>p')){
      if(p.scrollHeight>p.offsetHeight+1||p.scrollWidth>p.clientWidth+1)
        p.parentElement.querySelector('.note-commands button:last-child').textContent=
          p.classList.contains('ink-quote')?'Read full highlight':'Read full note';
    }
    card.scrollTop=0;
    const w=card.offsetWidth,h=card.offsetHeight;
    const block=$('para-'+owner.get(first.sid).id);
    let paragraph=block.getBoundingClientRect();
    const extra=Math.ceil(paragraph.bottom+gap*2+h-area.bottom);
    if(!paper.original&&extra>0&&paragraph.top-extra>=area.top+gap&&w+gap*2<=area.width){
      // Make room below a short paragraph without covering its last sentence.
      page.scrollTop+=extra;
      cardScroll=page.scrollTop;
      const moved=paragraph.top;
      paragraph=block.getBoundingClientRect();
      const dy=paragraph.top-moved;
      rect={left:rect.left,right:rect.right,top:rect.top+dy,bottom:rect.bottom+dy};
    }
    const ink=items.flatMap(p=>p.selected.map(v=>v.range.getBoundingClientRect()));
    const below=Math.max(paragraph.bottom+gap+h<=area.bottom?paragraph.bottom:rect.bottom,...ink.map(b=>b.bottom))+gap;
    const above=Math.min(paragraph.top-gap-h>=area.top?paragraph.top:rect.top,...ink.map(b=>b.top))-gap-h;
    // Keep the selected words and their argument visible together whenever possible.
    const within=w+2*gap<=area.width&&(below+h<area.bottom||above>area.top);
    const right=within?Math.min(area.right-gap-w,Math.max(area.left+gap,rect.left-w/2)):rect.right+gap;
    card.style.left=Math.max(gap,Math.min(right,innerWidth-w-gap))+'px';
    const top=within?(below+h<area.bottom?below:above):right+w<innerWidth?rect.top-16:rect.bottom+gap+h<innerHeight?rect.bottom+gap:rect.top-h-gap;
    card.style.top=Math.max(gap,Math.min(innerHeight-h-gap,top))+'px';
    back.focus({preventScroll:true});
  }
  function cancel(){
    dismiss();finishInk(false);
    if(placing)stop(false,false);
  }
  function stop(cancel=false,focus=true){
    const item=placing;
    clearSelection();
    paper.querySelector('.place-choice')?.classList.remove('place-choice');
    placing=null;notice.hidden=true;paper.classList.remove('placing');
    if(cancel&&item)page.scrollTop=item.top;
    if(cancel&&item?.fromNotes)open('notes',item.id);
    else if(focus)page.focus({preventScroll:true});
  }
  function choose(sid,selection){
    const row=placing;stop();
    if(!owner.has(sid))return;
    const part=segment(sid);
    if(!part){announce('Choose a sentence with readable text.');return}
    read(sid);
    const a=selection||{sid,last:sid,start:0,end:part.end,text:part.text};
    if(!row.id){note(a);return}
    const target=encode(a,false,meta(row)?.color||'plain');
    write({...row,sid,target,excerpt:paperPrefix(a.text,1200),compare:row.compare===sid?'':row.compare});
    announce('Note moved to '+passageRef(sid),true);
  }
  function place(row={}){
    const fromNotes=!$('notebook').hidden;
    close();cancel();
    placing={...row,fromNotes,top:page.scrollTop};paper.classList.add('placing');
    const picker=el('select','compare-picker');
    picker.setAttribute('aria-label','Place note at sentence');picker.add(new Option('Choose a sentence',''));
    for(const s of sentences.values())picker.add(new Option(passageRef(s.id)+'   '+s.text.slice(0,90),s.id));
    const confirm=btn(row.id?'Move':'Place','text-button confirm-place',()=>choose(picker.value));
    confirm.disabled=true;
    picker.onchange=()=>{
      confirm.disabled=!picker.value;
      paper.querySelector('.place-choice')?.classList.remove('place-choice');
      const choice=$('sentence-'+picker.value);
      if(choice){
        choice.classList.add('place-choice');
        if(paper.original)paper.original.reveal(picker.value);
        else choice.scrollIntoView({block:'center'});
      }
    };
    picker.onkeydown=e=>{
      if(e.key==='Tab'&&!e.shiftKey&&!confirm.disabled){e.preventDefault();confirm.focus()}
    };
    const prompt=matchMedia('(pointer:coarse)').matches?'Tap a sentence or select a phrase.':'Click a sentence or select a phrase.';
    notice.replaceChildren(el('span','',prompt),picker,confirm,btn('Cancel','text-button',()=>stop(true)));
    notice.hidden=false;picker.focus({preventScroll:true});
  }
  paper.addEventListener('click',e=>{
    const node=e.target.closest(passage),sid=node?.dataset.sid;
    if(highlighting()&&sid&&!e.target.closest('a,button')){e.stopPropagation();return}
    if(!sid||!getSelection().isCollapsed)return;
    if(placing){
      e.preventDefault();e.stopPropagation();
      const range=new Range();
      if(node.paperSource)range.selectNodeContents(node.firstElementChild);
      choose(sid,node.paperSource&&capture(range));return;
    }
    if(pairing()||!globalThis.CSS?.highlights||e.target.closest('a,button'))return;
    const hits=pins.filter(p=>p.a?.color!=='plain'&&p.selected.some(s=>s.sid===sid&&[...s.range.getClientRects()].some(r=>
      e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)));
    if(!hits.length)return;
    e.stopPropagation();
    show(hits,page,{left:e.clientX,right:e.clientX,top:e.clientY,bottom:e.clientY});
  },true);
  document.addEventListener('pointerdown',e=>{if(!card.contains(e.target))dismiss()},true);
  card.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.key!=='Tab'||e.metaKey||e.altKey||e.ctrlKey)return;
    const controls=[...card.querySelectorAll('button:not(:disabled)')],i=controls.indexOf(document.activeElement);
    e.preventDefault();controls[(i+(e.shiftKey?-1:1)+controls.length)%controls.length].focus();
  });
  document.addEventListener('focusin',e=>{if(!card.hidden&&!card.contains(e.target))dismiss()});
  page.addEventListener('scroll',()=>{if(page.scrollTop!==cardScroll)dismiss()},{passive:true});
  addEventListener('resize',()=>dismiss());
  document.addEventListener('keydown',e=>{
    if(paperComposing(e))return;
    if(e.key==='Escape'&&(!card.hidden||placing)){
      e.preventDefault();e.stopPropagation();if(placing)stop(true);else dismiss(true);
    }else if(highlighting()&&!document.querySelector('dialog[open]')){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finishInk(true)}
      else if(e.key==='Enter'&&!e.metaKey&&!e.altKey&&!e.ctrlKey&&!e.shiftKey&&
          (e.target===page||e.target===document.body)&&paper.contains(getSelection().anchorNode)&&!getSelection().isCollapsed){
        e.preventDefault();e.stopPropagation();applyInk();
      }
    }
  },true);
  function inPaper(a,b){
    return order.get(a.sid)-order.get(b.sid)||(meta(a)?.start||0)-(meta(b)?.start||0)||a.created-b.created;
  }
  return {runs,segment,capture,inSource,addMatch,matchLabel,quoteInto,pointTo,activeMark,colors,mark,note,place,addText,askButton,render,resize,meta,ranges,span,pin,reference,cancel,palette,inPaper,highlighting,moving:()=>!!placing?.id,refresh:()=>render(pins.map(p=>p.x))};
}
