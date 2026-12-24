// Match only literal, unique runs from this edition. The page image is never
// altered. Notes use the same sentence and character offsets in either view.
const printedText=t=>t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const printedNumbers=t=>(t.normalize('NFKC').replace(/−/g,'-').match(/[+-]?\d+(?:\.\d+)*%?/g)||[]).join('|');
function mapPrintedWords(pages,sentences,getText,byPage){
  const fold=printedText,numbers=printedNumbers;
  const places=[],words=[],tape=[],matches=new Map();
  let length=0;
  for(const page of pages){
    places.push(length);
    for(const line of page.lines)for(const w of line){
      const part=fold(w[4]);
      w.offset=length;w.size=part.length;
      if(part)words.push(w);
      tape.push(part);length+=part.length;
    }
  }
  places.push(length);
  const body=tape.join('');
  function group(at,end){
    let lo=0,hi=words.length;
    while(lo<hi){
      const m=(lo+hi)>>1,w=words[m];
      if(w.offset+w.size<=at)lo=m+1;else hi=m;
    }
    const found=[];
    for(let i=lo;i<words.length&&words[i].offset<end;i++)found.push(words[i]);
    return found;
  }
  function attach(s,text,query,at,a,z){
    const end=at+z-a,cells=group(at,end);
    // A partial match must not silently include extra letters from an
    // adjacent word or claim the whole of a different number.
    while(cells.length&&cells[0].offset<at)cells.shift();
    if(cells.length&&cells.at(-1).offset+cells.at(-1).size>end)cells.pop();
    if(!cells.length||cells.some(w=>w.sid))return;
    const first=cells[0].offset,last=cells.at(-1).offset+cells.at(-1).size;
    if(last-first<query.length*(query.length<36?1:.6))return;
    const map=[];
    for(let i=0;i<text.length;){
      const c=String.fromCodePoint(text.codePointAt(i));
      for(let k=0;k<fold(c).length;k++)map.push(i);
      i+=c.length;
    }
    if(map.length!==query.length)return;
    for(const w of cells){
      const index=w.offset-at+a;
      w.start=map[index];w.end=map[index+w.size]??text.length;
      while(w.start>0&&!/\s|[\p{L}\p{N}]/u.test(text[w.start-1]))w.start--;
      // Stop before the following citation's opening bracket. The previous
      // token can otherwise inherit the citation action and its punctuation.
      const last=map[index+w.size-1],gap=text.slice(last,w.end).search(/\s/u);
      if(gap>0)w.end=last+gap;
    }
    if(numbers(text.slice(cells[0].start,cells.at(-1).end))!==numbers(cells.map(w=>w[4]).join(' ')))return;
    for(const w of cells)w.sid=s.id;
    if(last-first!==query.length)cells.partial=true;
    matches.set(s.id,cells);
  }
  const delayed=[],anchors=new Map();
  for(const s of sentences.values()){
    const text=getText(s.id),query=fold(text);
    if(query.length<4||!/\p{L}/u.test(query))continue;
    const start=byPage?places[s.line-1]:0,end=byPage?places[s.end||s.line]:length;
    if(start==null||end==null||start>=end)continue;
    const key=start+':'+end+':'+query;
    // Two transcript fragments cannot both claim the same printed occurrence.
    if(anchors.has(key)){anchors.set(key,null);continue}
    anchors.set(key,{s,text,query,start,end});
  }
  for(const entry of anchors.values()){
    if(!entry)continue;
    const {s,text,query,start,end}=entry,page=body.slice(start,end);
    let i=page.indexOf(query);
    if(i<0){
      if(query.length>=36)delayed.push({s,text,query,start,end});
      continue;
    }
    if(page.indexOf(query,i+1)>=0){
      // A heading such as "Rotation noise." can recur inside prose. Require
      // unique whole words AND exact punctuation. Never just take the first.
      let hit=-1,count=0;
      while(i>=0&&count++<48){
        const seq=group(start+i,start+i+query.length);
        if(seq.map(w=>w[4]).join(' ')===text){
          if(hit>=0){hit=-1;break}
          hit=i;
        }
        i=page.indexOf(query,i+1);
      }
      if(hit<0||count>48)continue;
      i=hit;
    }
    attach(s,text,query,start+i,0,query.length);
  }
  // Display formulae and footnotes can interrupt an otherwise exact match.
  // A partial run must be unique, substantial and leave all exact matches intact.
  for(const {s,text,query,start,end} of delayed){
    const page=body.slice(start,end),spans=[];
    for(let i=0;i<=Math.min(query.length-24,4096);i+=12){
      const part=query.slice(i,i+24),k=page.indexOf(part);
      if(k<0||page.indexOf(part,k+1)>=0)continue;
      const delta=k-i;
      let lo=i,hi=i+24;
      while(lo>0&&lo+delta>0&&query[lo-1]===page[lo-1+delta])lo--;
      while(hi<query.length&&hi+delta<page.length&&query[hi]===page[hi+delta])hi++;
      if(hi-lo>=query.length*.6)spans.push([start+lo+delta,lo,hi]);
      i=hi-12;
    }
    if(spans.length===1)attach(s,text,query,...spans[0]);
  }
  return matches;
}


// The printed layer lives inside the same scroll area as the reflowed paper.
// It projects onto existing text offsets. Switching views never rewrites a note.
function originalPaper({doc,page,paper,el,btn,icon,request,book,sentences,sentEls,bodyRows,focus,ordinal,position,announce,restore,figures=[],showFigure}){
  const cycle=new AbortController();
  const printed=doc.main.toLowerCase().endsWith('.pdf');
  const ids=[...sentences.keys()];
  const ranks=new Map(ids.map((id,i)=>[id,i]));
  const content=new Set(bodyRows.flatMap(p=>p.sentences.map(s=>s.id)));
  const root=el('div','pdf-pages'),toolbar=el('div','pdf-toolbar'),bar=el('div','pdf-nav');
  const tabs=el('div','pdf-tabs'),loading=el('span','pdf-loading','Opening original PDF…');
  toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Manuscript view');
  // A quick comparison should round-trip to the same line and column.
  // Once the reader moves, use the newly visible passage instead.
  let previous,opening=false;
  const line=id=>page.getBoundingClientRect().top-sentEls.get(id).getBoundingClientRect().top;
  function place(){
    const id=focus(),y=!mode&&id?line(id):page.scrollTop;
    return {x:page.scrollLeft,y,w:page.clientWidth,h:page.clientHeight,zoom,id};
  }
  function change(on){
    if(ready&&mode===on)return;
    position();
    const from=place(),last=previous?.to;
    const back=last&&Object.keys(from).every(k=>k==='y'?Math.abs(from.y-last.y)<2:from[k]===last[k])?previous.from:null;
    toggle(on,from.id,true,back);
    previous=mode===on?{from,to:place()}:null;
  }
  const text=btn('Paper Logic','pdf-reflow',()=>change(false)),pdf=btn('PDF','pdf-original',()=>change(true));
  text.title='Read in the Paper Logic layout';pdf.title='Read the original PDF';
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Reading layout');
  tabs.append(text,pdf);toolbar.append(tabs,loading,bar);
  page.before(toolbar);paper.append(root);
  const control=(glyph,label,fn)=>{
    const b=btn('','pdf-icon',fn,label);b.title=label;b.append(icon(glyph));return b;
  };
  const num=el('input','pdf-number'),total=el('span','pdf-count');
  num.type='text';num.inputMode='numeric';num.autocomplete='off';num.value='1';
  num.setAttribute('aria-label','PDF page number');
  const prev=control('prev','Previous PDF page',()=>go(current-1));
  const next=control('next','Next PDF page',()=>go(current+1));
  const less=control('minus','Zoom out',()=>resize(zoom-1));
  const more=control('plus','Zoom in',()=>resize(zoom+1));
  const fit=btn('Fit','pdf-fit',()=>resize(0),'Fit PDF to width');
  fit.title='Fit to width';
  const column=btn('Column','pdf-column',()=>resize(columnMode?0:5),'Fit one PDF column');
  column.title='Fit one column to this pane';
  column.setAttribute('aria-pressed','false');
  bar.append(prev,num,total,next,el('span','pdf-rule'),less,fit,more,column);
  const sheets=[],levels=[1,1.2,1.45,1.7,1.9,2.12,2.5,3,4];
  let matches,mode=false,zoom=0,current=0,rendering=0,observer,settle=0,closed=false;
  let preference=book.stored('original',true)!==false;
  let ready=false,columnMode=false,tracker;
  let hint=!book.stored('pdf-discovered',false);
  function discovered(){
    if(!hint)return;
    hint=false;book.keep('pdf-discovered',true);
  }
  const marks=book.marks;
  let observedWidth=0,observedHeight=0,held,scrollX;
  const view=()=>sheets[current];
  function go(index,offset=0){
    const sheet=sheets[index];if(!sheet)return;
    page.scrollTop=sheet.top+offset;page.scrollLeft=0;
    if(columnMode)alignColumn(sheet,0);
    update();page.focus({preventScroll:true});
  }
  num.addEventListener('focus',()=>num.select());
  num.addEventListener('keydown',e=>{
    if(e.key==='Escape'){num.value=current+1;page.focus({preventScroll:true})}
    if(e.key==='Enter'){
      const n=Number(num.value);
      if(Number.isInteger(n)&&n>=1&&n<=sheets.length)go(n-1);
      else{num.value=current+1;announce('Enter a page from 1 to '+sheets.length+'.')}
    }
    e.stopPropagation();
  });
  num.onblur=()=>num.value=current+1;

  // Match the display's pixel grid. At high zoom keep the page underneath
  // and draw just the current viewport from the PDF, with room for scrolling.
  let cropTimer;
  function dropDetail(s){
    if(!s.detail)return;
    URL.revokeObjectURL(s.detail.src);s.detail.remove();s.detail=null;
  }
  function forget(s){
    if(s.abort)s.abort.abort('out-of-view');
    if(s.url){URL.revokeObjectURL(s.url);s.url=null}
    dropDetail(s);s.img.removeAttribute('src');s.resolution=0;s.retryAt=0;
    if(!s.failed)s.hint.hidden=false;
  }
  function region(s,width,height){
    const r=s.box.getBoundingClientRect(),v=page.getBoundingClientRect(),k=width/r.width;
    const x=Math.max(0,Math.floor((v.left-r.left)*k)),y=Math.max(0,Math.floor((v.top-r.top)*k));
    const right=Math.min(width,Math.ceil((v.left+page.clientWidth-r.left)*k));
    const bottom=Math.min(height,Math.ceil((v.top+page.clientHeight-r.top)*k));
    if(right<=x||bottom<=y)return;
    const old=s.detail?.region;
    if(old&&old.width===width&&old.x<=x&&old.y<=y&&old.right>=right&&old.bottom>=bottom)return;
    const w=Math.min(4096,width,right-x+512),h=Math.min(4096,height,bottom-y+640);
    const a=Math.max(0,Math.min(width-w,Math.floor((x+right-w)/2)));
    const b=Math.max(0,Math.min(height-h,Math.floor((y+bottom-h)/2)));
    if(old&&old.width===width&&old.x===a&&old.y===b)return;
    return {x:a,y:b,w,h,width,height,right:a+w,bottom:b+h};
  }
  function load(){
    if(!mode||opening||closed||!page.clientWidth)return;
    const scale=devicePixelRatio*(window.visualViewport?.scale||1);
    root.style.setProperty('--pdf-density',scale);
    const span=view()?.box.getBoundingClientRect().width;
    if(!span)return;
    const need=Math.min(16384,Math.max(256,Math.round(span*scale)));
    const nearby=sheets.filter(s=>s.near||s.i===current).sort((a,b)=>Math.abs(a.i-current)-Math.abs(b.i-current));
    for(const s of nearby){
      s.mount();
      if(rendering>=2||s.abort||s.failed)continue;
      const height=Math.round(need*s.naturalHeight/s.width);
      const zoomed=need>3072||height>4096;
      if(!zoomed)dropDetail(s);
      const detail=zoomed&&s.url;
      const width=zoomed&&!detail?Math.min(need,1500):need;
      if(!detail&&s.resolution===width||s.retryAt>Date.now())continue;
      const clip=detail?region(s,need,height):null;
      if(detail&&!clip)continue;
      const suffix=clip?'/'+[clip.x,clip.y,clip.w,clip.h].join('/'):'';
      const abort=s.abort=new AbortController();
      const timer=setTimeout(()=>abort.abort(),35000);
      rendering++;
      request('/original/'+(s.i+1)+'/'+width+suffix,null,{binary:true,signal:abort.signal}).then(async blob=>{
        if(blob.type!=='image/png')throw Error('PDF image unavailable');
        const url=URL.createObjectURL(blob);
        try{
          const preload=new Image();preload.src=url;
          await preload.decode();
          if(abort.signal.aborted||!mode||closed)return;
          if(clip){
            dropDetail(s);
            const t=s.detail=preload;t.region=clip;t.alt='';t.draggable=false;t.className='pdf-patch';
            t.style.cssText='left:'+clip.x/width*100+'%;top:'+clip.y/height*100+'%;--part:'+clip.w/width*100+'%';
            s.img.after(t);
          }else{
            s.img.src=url;
            if(s.url)URL.revokeObjectURL(s.url);
            s.url=url;s.resolution=width;s.hint.hidden=true;
          }
        }finally{if(url!==s.url&&url!==s.detail?.src)URL.revokeObjectURL(url)}
      }).catch(()=>{
        if(abort.signal.reason==='out-of-view'||closed||!mode)return;
        if(s.url){s.retryAt=Date.now()+2000;return}
        s.failed=true;s.hint.hidden=false;
        s.hint.replaceChildren(el('span','','This page could not be opened.'),
          btn('Retry','text-button',()=>{s.failed=false;s.hint.textContent='Opening page…';load()}),
          btn('Read in Paper Logic','text-button',()=>change(false)));
      }).finally(()=>{clearTimeout(timer);rendering--;s.abort=null;load()});
    }
  }
  function refine(){
    clearTimeout(cropTimer);
    if(mode)cropTimer=setTimeout(load,115);
  }
  page.addEventListener('scroll',refine,{passive:true,signal:cycle.signal});
  window.visualViewport?.addEventListener('resize',refine,{signal:cycle.signal});
  function update(){
    if(!mode)return;
    if(scrollX!==page.scrollLeft){scrollX=page.scrollLeft;marks.resize()}
    const y=page.scrollTop+page.clientHeight*.32;
    let n=0,b=sheets.length;
    while(n+1<b){
      const i=(n+b)>>1;
      if(sheets[i].top<=y)n=i;else b=i;
    }
    if(current!==n){
      current=n;
      column.hidden=!view().columns&&!columnMode;
      for(const s of sheets)if(!s.near&&Math.abs(current-s.i)>1&&(s.url||s.abort))forget(s);
      if(document.activeElement!==num)num.value=current+1;
      prev.disabled=current===0;next.disabled=current===sheets.length-1;
      load();
    }
    return view();
  }
  function measure(){
    if(!mode||!page.clientWidth)return;
    const frame=page.getBoundingClientRect();
    observedWidth=page.clientWidth;observedHeight=page.clientHeight;
    for(const s of sheets){
      const box=s.box.getBoundingClientRect();
      s.top=box.top-frame.top+page.scrollTop;s.height=box.height;
    }
    // Zoom the selectable layer once per page, keeping native word coordinates.
    for(const s of sheets)s.textLayer.style.transform='scale('+s.height/s.naturalHeight+')';
  }
  function alignColumn(sheet,side){
    const center=sheet.columns?.[side]??.5;
    const box=sheet.box.getBoundingClientRect();
    page.scrollLeft+=box.left-page.getBoundingClientRect().left+center*box.width-page.clientWidth/2;
  }
  function resize(value,x=page.clientWidth/2,y=page.clientHeight*.33){
    if(!mode)return;
    const s=view(),id=focus(),hit=matches.get(id)?.find(w=>w.sheet===s);
    const pin=!!hit&&visible(id)&&sentEls.get(id).matches('.picked,.spotlight');
    const dy=(page.scrollTop+y-s.top)/s.height;
    const dx=(page.scrollLeft+x)/page.scrollWidth;
    zoom=Math.max(0,Math.min(value,levels.length-1));
    columnMode=zoom===5&&!!s.columns;
    if(columnMode)levels[5]=Math.min(2.45,Math.max(2,1/(.523-Math.min(...s.margin))+24/page.clientWidth));
    column.hidden=!s.columns&&!columnMode;
    column.setAttribute('aria-pressed',String(columnMode));
    column.title=columnMode?'Fit to width. Use left and right arrows on the page to change column.':'Fit one column to this pane';
    fit.textContent=zoom?Math.round(levels[zoom]*100)+'%':'Fit';
    less.disabled=!zoom;more.disabled=zoom===levels.length-1;
    paper.style.setProperty('--pdf-scale',levels[zoom]);
    measure();
    page.scrollTop=s.top+s.height*dy-y;page.scrollLeft=dx*page.scrollWidth-x;
    if(zoom&&(columnMode||pin))alignColumn(s,(hit?.x??dx)>.5?1:0);
    if(pin)reveal(id);
    clearTimeout(settle);settle=setTimeout(load,125);
    marks.resize();position();
  }
  page.addEventListener('keydown',e=>{
    if(!mode||e.target!==page||e.altKey||e.ctrlKey||e.metaKey)return;
    if(columnMode&&view()?.columns&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();e.stopPropagation();alignColumn(view(),e.key==='ArrowLeft'?0:1);return;
    }
    if(['+','=','-','0'].includes(e.key)){
      e.preventDefault();e.stopPropagation();
      resize(e.key==='0'?0:zoom+(e.key==='-'?-1:1));
    }
  },{signal:cycle.signal});
  root.addEventListener('dblclick',e=>{
    if(!mode||e.target.closest('[data-sid],button'))return;
    const box=page.getBoundingClientRect();
    resize(zoom?0:3,e.clientX-box.left,e.clientY-box.top);
  });
  const size=new ResizeObserver(()=>{
    if(!page.clientWidth)return;
    if(ready&&preference&&!mode)return toggle(true,focus());
    if(!mode||!view()?.height)return;
    const s=view(),dy=(page.scrollTop-s.top)/s.height;
    // Keep a visible selection when a split changes from columns to rows.
    // Don't pull a reader back to a sentence they have scrolled away from.
    const pin=held&&sentEls.get(held).matches('.picked,.spotlight')?held:null;
    measure();page.scrollTop=s.top+dy*s.height;
    if(pin)reveal(pin,true);
    position();
    marks.resize();clearTimeout(settle);settle=setTimeout(load,140);
  });
  size.observe(page);

  function nodeFor(sid){
    const hit=matches?.get(sid);
    if(hit){hit[0].sheet.mount();return hit[0].node}
    const s=sentences.get(sid);
    return printed&&s?sheets[s.line-1]?.box:null;
  }
  function visible(sid){
    const group=matches.get(sid),r=page.getBoundingClientRect();
    const a=group?.[0].node?.getBoundingClientRect(),b=group?.at(-1).node?.getBoundingClientRect();
    const hit=!!(a&&b&&Math.min(a.top,b.top)<r.bottom&&Math.max(a.bottom,b.bottom)>r.top&&
      (a.right>r.left&&a.left<r.right||b.right>r.left&&b.left<r.right));
    if(observedWidth===page.clientWidth&&observedHeight===page.clientHeight)held=hit?sid:null;
    return hit;
  }
  function reveal(sid,ifNeeded=false){
    const target=nodeFor(sid),group=matches.get(sid);
    if(focus())discovered();
    if(!target){
      toggle(false,sid);announce('This passage is available in the Paper Logic layout.');
      return;
    }
    const box=target.getBoundingClientRect(),frame=page.getBoundingClientRect();
    if(!group){
      page.scrollTop+=box.top-frame.top-8;page.scrollLeft=0;
      announce('Opened the source page. The exact passage could not be matched.');return;
    }
    if(group.partial&&!ifNeeded)announce('Only part of this sentence matched the PDF. Switch to Paper Logic for the full passage.');
    group.at(-1).sheet.mount();
    const last=group.at(-1).node.getBoundingClientRect();
    if(!ifNeeded||box.top<frame.top+3||box.top>frame.bottom-16||last.bottom>frame.bottom&&last.top-box.top<frame.height*.7){
      page.scrollTop+=box.top-frame.top-Math.min(frame.height*.32,160);
    }
    if(columnMode&&group[0].sheet.columns)alignColumn(group[0].sheet,group[0].x>.5?1:0);
    else if(box.left<frame.left+6||box.right>frame.right-6)page.scrollLeft+=box.left-frame.left-36;
    update();position();
  }
  function at(){
    const sheet=update();
    if(!sheet)return;
    const line=(page.scrollTop+Math.min(115,page.clientHeight*.26)-sheet.top)/sheet.height;
    const x=(page.scrollLeft+page.clientWidth*.27)/page.scrollWidth;
    let first,score=Infinity;
    for(const w of sheet.hits){
      if(!content.has(w.sid))continue;
      const d=Math.abs(w.y-line)+(columnMode ? .8 : .15)*Math.abs(w.x-x);
      if(d<score){first=w;score=d}
    }
    return first?.sid;
  }
  function offset(word,n,idx,tail){
    const {node,start,end}=word;
    if(n!==node.firstChild)return tail?end:start;
    if(!idx)return start;
    if(idx>=node.textContent.length)return end;
    return start+Math.round(idx*(end-start)/node.textContent.length);
  }
  function capture(range){
    const find=(n,tail)=>{
      const cell=n.nodeType===3?n.parentElement:n;
      if(cell.word)return cell.word;
      if(!root.contains(cell))return;
      const list=cell.querySelectorAll('.pdf-word[data-sid]');
      for(let i=0;i<list.length;i++){
        const part=list[tail?list.length-1-i:i];
        if(range.intersectsNode(part))return part.word;
      }
    };
    const a=find(range.startContainer,false),b=find(range.endContainer,true);
    if(!a||!b||a.order>b.order)return;
    const start=offset(a,range.startContainer,range.startOffset,false),end=offset(b,range.endContainer,range.endOffset,true);
    if(a.sid===b.sid&&start>=end)return;
    // Two-column drags can cross a heading or a figure. Only attach the
    // quote when the selected words and their order agree with the source.
    const i=ranks.get(a.sid),j=ranks.get(b.sid);
    if(i>j||j-i>400)return;
    const text=ids.slice(i,j+1).map(id=>marks.runs(id).text.slice(id===a.sid?start:0,id===b.sid?end:undefined)).join(' ');
    const printed=range.toString();
    if(printedText(printed)!==printedText(text)||printedNumbers(printed)!==printedNumbers(text))return;
    return {sid:a.sid,last:b.sid,start,end};
  }
  function range(sid,start,end){
    const words=matches.get(sid);
    if(!words)return;
    const a=words.find(w=>w.end>start),b=words.findLast(w=>w.start<end);
    if(!a||!b||a.order>b.order)return;
    a.sheet.mount();b.sheet.mount();
    const index=(w,i)=>Math.min(w.node.textContent.length,Math.max(0,Math.round(
      (i-w.start)*w.node.textContent.length/Math.max(1,w.end-w.start))));
    const r=new Range();
    r.setStart(a.node.firstChild,index(a,start));r.setEnd(b.node.firstChild,index(b,end));
    return r;
  }
  function reflect(sid){
    const group=matches?.get(sid);if(!group)return;
    const classes=sentEls.get(sid).classList;
    const value=['place-choice','spotlight','pair-primary','pair-compared','picked','peek','weak'].find(v=>classes.contains(v))||'';
    const label=value==='picked'?ordinal(sid):'';
    if(group.flag===value&&group.number===label)return;
    group.flag=value;group.number=label;
    for(const node of group.bands||[])node.remove();
    group.bands=[];
    for(const w of group)if(w.node)w.node.className='pdf-word'+(w.node.link?' pdf-reference':'')+(value?' '+value:'');
    if(!value)return;
    // Use continuous lines of color. Never cover the neighboring column.
    const runs=[];
    for(const w of group){
      const row=runs.at(-1),x=w[0],y=w[1];
      if(row&&row.sheet===w.sheet&&Math.abs(y-row.y)<w[3]*.45&&x>=row.x&&x-row.right<2*w[3]){
        row.right=x+w[2];row.bottom=Math.max(row.bottom,y+w[3]);
      }else runs.push({x,y,right:x+w[2],bottom:y+w[3],sheet:w.sheet});
    }
    for(const {x,y,right,bottom,sheet} of runs){
      const band=el('i','pdf-band '+value);
      const {width,naturalHeight:height}=sheet;
      band.style.cssText='left:'+100*x/width+'%;top:'+100*y/height+'%;width:'+100*(right-x)/width+'%;height:'+100*(bottom-y)/height+'%';
      sheet.paper.append(band);group.bands.push(band);
    }
    if(label){
      const {sheet,y,x}=runs[0],edge=x/sheet.width>.49;
      const marker=el('span','pdf-marker',label);
      marker.style.top=100*y/sheet.naturalHeight+'%';
      const margin=sheet.margin?.[edge?1:0]??.065;
      marker.style[edge?'right':'left']='max(2px,calc('+margin*100+'% - 20px))';
      marker.setAttribute('aria-hidden','true');sheet.box.append(marker);group.bands.push(marker);
    }
  }


  function build(layout){
    if(!Array.isArray(layout)||!layout.length)throw Error('No printed pages');
    matches=mapPrintedWords(layout,sentences,id=>marks.runs(id).text,printed);
    if(!printed&&matches.size<Math.min(sentences.size,Math.max(3,Math.ceil(sentences.size*.3))))throw Error('No matching companion PDF');
    const ctx=document.createElement('canvas').getContext('2d');ctx.font='100px "Times New Roman",serif';
    const widths=new Map(),fragment=document.createDocumentFragment();
    let order=0;
    observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        const sheet=sheets[target.index];sheet.near=isIntersecting;
        if(!isIntersecting&&Math.abs(current-sheet.i)>1)forget(sheet);
      }
      load();
    },{root:page,rootMargin:'65% 0% 65%'});
    for(const [i,{width,height,lines}] of layout.entries()){
      const box=el('div','pdf-sheet'),img=el('img','pdf-image'),hint=el('div','pdf-hint','Page '+(i+1));
      const textLayer=el('div','pdf-text'),hits=[];
      box.index=i;box.setAttribute('role','group');box.setAttribute('aria-label','Page '+(i+1));
      box.style.aspectRatio=width+' / '+height;
      img.alt='';img.draggable=false;img.decoding='async';
      hint.setAttribute('role','status');
      const bands=el('div','pdf-bands');
      bands.setAttribute('aria-hidden','true');
      textLayer.style.cssText='width:'+width+'px;height:'+height+'px';
      box.append(img,bands,hint,textLayer);fragment.append(box);
      const columns=[[],[]];
      const sheet={box,i,hits,img,hint,textLayer,width,naturalHeight:height,paper:bands,resolution:0};
      sheets.push(sheet);
      const pct=v=>(v*100).toFixed(4)+'%';
      for(const line of lines){
        const first=line[0]?.[0]/width,last=line.at(-1);
        const end=(last[0]+last[2])/width;
        if(end-first>.29&&end-first<.5){
          if(first<.26&&end<.52)columns[0].push(first);
          if(first>=.48&&first<.65)columns[1].push(1-end);
        }
        for(const w of line)if(w.sid){
          w.sheet=sheet;w.order=order++;w.y=w[1]/height;w.x=w[0]/width;hits.push(w);
        }
      }
      if(columns.every(c=>c.length>=3)){
        // The ordinary paragraph margin, excluding short or indented rows.
        sheet.margin=columns.map(c=>c.sort((a,b)=>a-b)[Math.floor(c.length*.2)]);
        sheet.columns=[.244+sheet.margin[0]*.5,.756-sheet.margin[1]*.5];
      }
      // Build selectable words only as their page approaches the viewport
      // or is requested by a citation. Keep note ranges alive on revisits.
      for(const f of figures){
        if(f.page!==i+1||!f.image||!Array.isArray(f.box))continue;
        const [x,y,w,h]=f.box;
        if(!(w>15&&h>12&&x>=0&&y>=0&&x+w<=width+1&&y+h<=height+1))continue;
        // A crop sometimes includes text and table cells. Let those words
        // stay selectable and offer a small zoom target in the corner.
        const overlaps=hits.some(t=>t[0]>=x&&t[0]<x+w&&t[1]+t[3]*.5>=y&&t[1]+t[3]*.5<y+h);
        const area=btn('','pdf-figure',()=>showFigure(f),'Enlarge '+f.title);
        area.style.cssText='right:'+pct(1-(x+w)/width)+';top:'+pct(y/height)+
          (overlaps?'':';width:'+pct(w/width)+';height:'+pct(h/height));
        area.append(icon('max'));box.append(area);
      }
      sheet.mount=()=>{
        if(textLayer.firstChild)return;
        const layer=document.createDocumentFragment();
        for(const line of lines){
          for(const w of line){
            const [x,y,a,h,t]=w;
            if(!widths.has(t))widths.set(t,ctx.measureText(t).width/100);
            const scale=a/Math.max(.01,h*widths.get(t));
            const n=el('span','pdf-word',t);
            n.style.cssText='left:'+x+'px;top:'+y+'px;font-size:'+h+'px;transform:scaleX('+scale.toFixed(4)+')';
            if(w.sid){
              n.dataset.sid=w.sid;n.word=w;w.node=n;
              const value=matches.get(w.sid).flag;
              if(value)n.classList.add(value);
              const ref=marks.runs(w.sid).parts?.find(p=>p.start<w.end&&p.end>w.start&&
                p.n.parentElement?.matches('button.bibliography-link,button.reference')&&
                printedText(p.n.textContent).includes(printedText(w[4])));
              if(ref){
                n.link=ref.n.parentElement;n.classList.add('pdf-reference');
                n.setAttribute('role','button');
                n.setAttribute('aria-label',n.link.getAttribute('aria-label')||n.link.textContent);
                if(w.start<=ref.start)n.tabIndex=0;
              }
            }
            layer.append(n,' ');
          }
          layer.append(document.createElement('br'));
        }
        textLayer.append(layer);
      };
      observer.observe(box);
    }
    root.append(fragment);
    total.textContent='/ '+layout.length;num.style.width=Math.max(27,9*String(layout.length).length+11)+'px';
    for(const sid of matches.keys())reflect(sid);
    tracker=new MutationObserver(records=>{
      for(const r of records)if(r.target.classList.contains('s'))reflect(r.target.dataset.sid);
    });
    tracker.observe(paper,{attributes:true,subtree:true,attributeFilter:['class']});
    root.addEventListener('click',e=>{
      const word=e.target.closest('.pdf-word'),sid=word?.dataset.sid;
      if(!word||!getSelection().isCollapsed||e.defaultPrevented)return;
      if(!sid){announce('No source link for these words. Switch to Paper Logic or select a different sentence.');return}
      discovered();(word.link||sentEls.get(sid)).click();
    });
    root.addEventListener('keydown',e=>{
      if(e.target.link&&['Enter',' '].includes(e.key)){
        e.preventDefault();e.stopPropagation();e.target.link.click();
      }
    });
    ready=true;loading.hidden=true;pdf.disabled=false;
  }
  function buttons(on){
    pdf.setAttribute('aria-pressed',String(on));text.setAttribute('aria-pressed',String(!on));
    root.hidden=bar.hidden=!on;
  }
  function toggle(on,sid,user=false,back=null){
    preference=on;
    if(user)book.keep('original',on);
    if(!ready||on===mode||on&&!page.clientWidth)return;
    getSelection().removeAllRanges();
    if(!user)previous=null;
    mode=on;buttons(on);
    page.classList.toggle('is-pdf',on);
    page.classList.add('pdf-viewport');paper.classList.add('pdf-manuscript');
    paper.original=on?{capture,range,nodeFor,visible,reveal,at,update,first:()=>hint,location:()=>{
      const s=view();
      return s?{index:current,offset:(page.scrollTop-s.top)/s.height,zoom,left:page.scrollLeft/page.scrollWidth}:null;
    }}:null;
    if(on){
      // Resolve the destination before requesting images, including on resume.
      opening=true;
      const saved=!user&&restore&&Number.isInteger(restore.index)&&sheets[restore.index]&&Number.isFinite(restore.offset);
      measure();current=-1;
      page.scrollTop=back?.y??(saved?sheets[restore.index].top:matches.get(sid)?.[0]?.sheet.top||0);
      update();resize(saved&&Number.isInteger(restore.zoom)?restore.zoom:zoom);
      if(back){
        page.scrollTop=back.y;page.scrollLeft=back.x;
      }else if(saved){
        const s=sheets[restore.index];page.scrollTop=s.top+s.height*restore.offset;
        page.scrollLeft=(restore.left||0)*page.scrollWidth;
      }else if(sid)reveal(sid);
      update();opening=false;load();
    }else{
      page.scrollLeft=0;
      if(back)page.scrollTop=back.id?page.scrollTop+back.y-line(back.id):back.y;
      else if(sid)sentEls.get(sid)?.scrollIntoView({block:'center'});
      else page.scrollTop=0;
      for(const s of sheets)forget(s);
    }
    marks.refresh();position();
  }
  buttons(false);pdf.disabled=true;
  const start=async()=>{
    try{
      const layout=await request('/original',null,{timeout:45000});
      if(closed)return;
      build(layout);
      if(preference)toggle(true,focus());
    }catch{
      if(closed)return;
      dispose();
      announce('The original PDF is unavailable. You can keep reading in Paper Logic.');
    }
  };
  function dispose(){
    if(closed)return;
    closed=true;clearTimeout(settle);clearTimeout(cropTimer);
    cycle.abort();tracker?.disconnect();observer?.disconnect();size.disconnect();
    for(const s of sheets)forget(s);
    if(mode){mode=false;paper.original=null;marks.refresh()}
    toolbar.remove();root.remove();
    page.classList.remove('is-pdf','pdf-viewport');paper.classList.remove('pdf-manuscript');
  }
  addEventListener('pagehide',e=>{if(!e.persisted)dispose()},{signal:cycle.signal});
  start();return dispose;
}
