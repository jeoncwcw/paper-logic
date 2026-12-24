/* Offline, perspective 3D view. World coordinates are right handed, with Y up.
   Opaque primitives are painted back to front. Labels remain separate HTML
   buttons so that text stays readable and the graph stays keyboard accessible. */
function paperSpace(surface,onSelect){
  'use strict';
  const TAU=Math.PI*2;
  const sans=getComputedStyle(document.documentElement).getPropertyValue('--sans').trim()||'sans-serif';
  const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const mul=(a,f)=>a.map(v=>v*f),lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  const unit=a=>mul(a,1/Math.max(1e-8,Math.hypot(...a)));
  const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const rotate=([x,y,z],a)=>[x*Math.cos(a)+z*Math.sin(a),y,z*Math.cos(a)-x*Math.sin(a)];
  const rgb=(arr,alpha=1)=>'rgba('+arr.map(v=>clamp(Math.round(v),0,255)).join(',')+','+alpha+')';
  const milk=[245,248,252],white=[255,255,255],ink=[32,48,74];
  const blue=[106,161,246],navy=[41,70,146],teal=[47,212,184],gray=[162,184,204];
  const tint=(a,t)=>lerp(a,t>0?white:ink,Math.abs(t));
  function element(tag,cls,content){
    const out=document.createElement(tag);out.className=cls;
    if(content!=null)out.textContent=content;
    return out;
  }
  const canvas=element('canvas','perspective');
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d',{alpha:true});
  const names=element('div','spatial-labels');
  surface.append(canvas,names);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let W=0,H=0,scale=1,px=1,mid=0,focusY=0,eye,az=-.27,elev=.35,zoom=1;
  let cosA,sinA,cosE,sinE;
  let model=[],graphPoints=new Map(),picks=[],active=null,hover=null,revealed=null,mode='graph',exampleState=null;
  let frame=0,disposed=false,pausedAt=null,drag=null,movement=null,spin=null,queue=[];
  let pointerList=new Map(),suppressClick=false;
  let aim=[0,0,0],cruise=false,lastTime=0,coast=0;
  let stopCruise=()=>{},arrival=1;
  const cameraDistance=12;
  function camera(){
    cosA=Math.cos(az);sinA=Math.sin(az);cosE=Math.cos(elev);sinE=Math.sin(elev);
    eye=mul([sinA*cosE,sinE,cosA*cosE],cameraDistance);
    eye[1]+=focusY;
  }
  function project(p){
    const [x,row,z]=mode==='graph'?sub(p,aim):p,y=row-focusY;
    const xx=x*cosA-z*sinA,zz=x*sinA+z*cosA;
    const yy=cosE*y-sinE*zz,d=sinE*y+cosE*zz;
    const k=scale*zoom*cameraDistance/Math.max(1.4,cameraDistance-d);
    return {x:W*.5+xx*k,y:mid-yy*k,z:d,k};
  }
  function resize(){
    const w=surface.clientWidth,h=surface.clientHeight;
    if(!w||!h)return;
    W=w;H=h;px=clamp(window.devicePixelRatio||1,1.5,2.5);
    canvas.width=Math.round(W*px);canvas.height=Math.round(H*px);
    ctx.setTransform(px,0,0,px,0,0);
    invalidate();
  }
  const monitor=new ResizeObserver(resize);monitor.observe(surface);
  document.fonts.ready.then(()=>{
    if(disposed)return;
    for(const v of model)v.measureKey=null;
    invalidate();
  });
  function invalidate(){
    if(!disposed&&pausedAt===null&&!frame)frame=requestAnimationFrame(render);
  }
  function pause(hidden){
    if(hidden&&pausedAt===null){
      pausedAt=performance.now();if(frame)cancelAnimationFrame(frame);frame=0;
    }else if(!hidden&&pausedAt!==null){
      const elapsed=performance.now()-pausedAt;
      if(spin?.at!=null)spin.at+=elapsed;
      if(movement)movement.at+=elapsed;
      lastTime=performance.now();pausedAt=null;invalidate();
    }
  }
  function render(now){
    frame=0;
    if(disposed||W<2||H<2)return;
    const dt=Math.min(38,Math.max(now-lastTime,0));lastTime=now;
    if(mode==='graph'&&!spin&&!drag){
      if(cruise){az+=dt*.000125;invalidate()}
      if(Math.abs(coast)>.000007){az+=dt*coast;coast*=Math.exp(-dt/220);invalidate()}
    }
    arrival=1;
    if(spin){
      if(spin.at==null)spin.at=now;
      const t=clamp((now-spin.at)/spin.duration,0,1);
      const e=spin.fromBody?t*t*(3-2*t):1-(1-t)**3;
      if(spin.fromBody)arrival=clamp((t-.06)*1.54,0,1);
      const v=lerp(spin.start,spin.end,e);[az,elev,zoom]=v;aim=v.slice(3);
      if(t<1)invalidate();else spin=null;
    }
    if(movement){
      const t=clamp((now-movement.at)/movement.duration,0,1);
      exampleState.time=t;exampleState.slider.value=String(Math.round(t*100));
      if(t<1)invalidate();else{movement=null;exampleState.play.textContent='Replay';exampleState.commit()}
    }
    ctx.clearRect(0,0,W,H);ctx.lineJoin='round';ctx.lineCap='round';
    queue=[];picks=[];
    if(mode==='example')drawExample();
    else{starSky();drawGraph()}
    names.style.visibility=spin?.enter?'hidden':'visible';
  }
  function glide(angle,lat,factor,point,duration=660){
    const to=[angle,lat,factor,...point];coast=0;
    if(reduced.matches||!duration){
      az=angle;elev=lat;zoom=factor;aim=point.slice();spin=null;
    }else{
      spin={start:[az,elev,zoom,...aim],end:to,at:performance.now(),duration};
    }
    invalidate();
  }
  function auto(enable,off){
    if(off)stopCruise=off;
    cruise=enable;coast=0;if(!cruise)stopCruise();
    invalidate();
  }
  function depart(id){
    const p=graphPoints.get(id);
    if(reduced.matches||!p?.xy||!W||!H)return null;
    return {x:p.xy.x/W,y:p.xy.y/H,az,elev,r:p.r};
  }
  function reset(animate=true,enter=false,from=null){
    const scene=mode==='example';
    const target=scene?[-.64,.54,1]:[-.24,.687,1];
    auto(false);
    if(from&&enter&&!scene&&!reduced.matches&&W>0&&H>0){
      az=from.az;elev=from.elev;
      const m=clamp(Math.min(W/7.4,H/6.55),25,162);
      zoom=clamp(from.r/clamp(.108*m,6.9,9.7),.53,1.22);
      const dx=(.5-from.x)*W/(m*zoom),dy=(from.y-.48)*H/(m*zoom);
      aim=rotate([dx,dy*Math.cos(elev),-dy*Math.sin(elev)],az);
    }else if(enter&&!scene&&!reduced.matches){
      az=target[0]-.68;elev=.275;zoom=.66;aim=[.25,.11,-.47];
    }
    az=target[0]+Math.atan2(Math.sin(az-target[0]),Math.cos(az-target[0]));
    glide(...target,[0,0,0],enter?(from?510:730):animate?465:0);
    if(spin&&enter){spin.enter=true;spin.fromBody=!!from}
  }
  function centerAt(v,animate=true){
    if(!v||!v.p)return;
    auto(false);
    // Focus by emphasis first. A small bounded dolly keeps the surrounding
    // branches in view and does not compound on repeated clicks.
    const home=Math.abs(az+.24)<.011&&Math.abs(elev-.687)<.011;
    if(!home||zoom>1.1||zoom<.99){invalidate();return}
    const factor=v.level===0?1.028:1.047;
    glide(az,elev,factor,mul(v.p,.092),animate?340:0);
  }
  function zoomBy(f){
    spin=null;coast=0;zoom=clamp(zoom*f,.56,mode==='example'?1.92:3.85);invalidate();
  }
  function line(points,color,w=1,dash=[],fill=null){
    if(points.length<2)return;
    ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
    for(const pt of points.slice(1))ctx.lineTo(pt.x,pt.y);
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
    if(color){ctx.lineWidth=w;ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([])}
  }
  function enqueue(z,paint){queue.push({z,paint})}
  function flush(){
    queue.sort((a,b)=>a.z-b.z);
    for(const item of queue)item.paint();
    queue=[];
  }
  function path3(points,color,width=1,dash=[],layer=false){
    const q=points.map(project);
    const stroke=()=>line(q,color,width,dash);
    if(layer)enqueue(q.reduce((s,p)=>s+p.z,0)/q.length,stroke);
    else stroke();
  }
  function grid(y,extent,step){
    const n=Math.round(extent/step);
    for(let i=-n;i<=n;i++){
      const fade=Math.max(0,1-Math.abs(i)/(n+.25)),mid=i%3===0;
      for(let j=0;j<2;j++){
        const list=[-extent,0,extent].map(k=>project(j?[i*step,y,k]:[k,y,i*step]));
        const a=list[0],b=list[2],fadeLine=ctx.createLinearGradient(a.x,a.y,b.x,b.y);
        const col=[116,143,178],a1=(mid?.29:.2)*Math.sqrt(fade);
        fadeLine.addColorStop(0,rgb(col,0));fadeLine.addColorStop(.2,rgb(col,a1*.84));fadeLine.addColorStop(.5,rgb(col,a1));
        fadeLine.addColorStop(.78,rgb(col,a1*.84));fadeLine.addColorStop(1,rgb(col,0));
        line(list,fadeLine,mid?1:.8);
      }
    }
  }
  function shadow(p,r,opacity=.2,stretch=1){
    const q=project(p),f=r*q.k;
    ctx.save();ctx.translate(q.x,q.y);
    ctx.scale(1,Math.max(.1,Math.sin(elev))*stretch);
    const fill=ctx.createRadialGradient(0,0,0,0,0,f);
    fill.addColorStop(0,rgb([27,48,81],opacity));fill.addColorStop(1,rgb([27,48,81],0));
    ctx.fillStyle=fill;ctx.fillRect(-f,-f,f*2,f*2);ctx.restore();
  }

  const light=unit([-.42,.94,.58]);
  function face(worldPoints,color,alpha=1,stroke=.5,double=false,tone=true){
    const ab=sub(worldPoints[1],worldPoints[0]),ac=sub(worldPoints[2],worldPoints[0]);
    let normal=unit(cross(ab,ac));
    if(dot(normal,sub(eye,worldPoints[0]))<0){
      if(!double)return;
      normal=mul(normal,-1);
    }
    const lit=dot(normal,light),shade=tone?tint(color,clamp(lit*.48-.16,-.54,.34)):color;
    const dots=worldPoints.map(project),layer=dots.reduce((s,p)=>s+p.z,0)/dots.length;
    enqueue(layer,()=>line(dots,stroke?rgb(tint(shade,.12),alpha):null,stroke,[],rgb(shade,alpha)));
  }
  function cuboid(center,dims,turn,color,alpha=1,outline=false){
    const [hx,hy,hz]=mul(dims,.5);
    const points=[[-hx,-hy,-hz],[hx,-hy,-hz],[hx,hy,-hz],[-hx,hy,-hz],
                  [-hx,-hy,hz],[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz]].map(v=>add(center,rotate(v,turn)));
    const polygons=[[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[0,1,5,4],[3,7,6,2]];
    for(const order of polygons)face(order.map(i=>points[i]),color,alpha,outline?0:.65,outline);
    if(outline)for(const [i,j] of [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]]){
      path3([points[i],points[j]],rgb(color,.92),1.55,[],true);
    }
    return points;
  }
  // The connectors are sampled in world space and depth-sorted in short
  // sections so nearer branches can pass in front of more distant ones.
  function strand(points,color,thick,dotted=false,alpha=1){
    const p=points.map(project);
    for(let i=1;i<p.length;i++){
      if(dotted&&i%4===0)continue;
      const a=p[i-1],b=p[i],z=(a.z+b.z)/2,w=thick*clamp(a.k/scale,.66,1.55);
      const c=tint(color,clamp(.06-z*.034,-.1,.25));
      enqueue(z,()=>{
        line([a,b],rgb(lerp(milk,c,alpha)),w);
        if(w>2.4)line([a,b].map(t=>({x:t.x-.4,y:t.y-w*.19})),rgb(lerp(milk,tint(c,.23),alpha)),w*.32);
      });
    }
  }

  function bezierPoint(a,b,t){
    return add(lerp(a,b,t),[0,.01,Math.sin(t*Math.PI)*.29]);
  }
  function arrow3(a,b,color){
    const curve=Array.from({length:27},(_,i)=>bezierPoint(a,b,i/26));
    strand(curve,color,2.6,false,.96);
    const d=unit(sub(b,curve[25])),right=unit(cross(d,[0,1,0])),base=sub(b,mul(d,.26));
    face([add(base,mul(right,.13)),b,sub(base,mul(right,.13))],color,1,.8,true,false);
  }


  // Only the paper's nodes cast light. The sparse, distant points have
  // different depths, so rotating the camera gives a hint of parallax.
  function random(seed){
    return ()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    };
  }
  const next=random(60817);
  const stars=Array.from({length:460},()=>({
    u:next(),v:next(),z:next(),m:next()**3
  }));
  let sky;
  function starSky(){
    // The same opaque field also masks line segments under text as the view rotates.
    sky=ctx.createRadialGradient(.48*W,.45*H,0,.48*W,.45*H,Math.max(W,H)*.55);
    sky.addColorStop(0,'#152d32');sky.addColorStop(1,'#0c191e');
    ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
    const count=clamp(Math.floor(W*H/2450),35,stars.length);
    const fractional=n=>n-Math.floor(n);
    const driftX=Math.sin(az+.24)+aim[0]*.14,driftY=Math.sin(elev-.687)-aim[1]*.16;
    for(let i=0;i<count;i++){
      const {u,v,z,m}=stars[i],d=.039+.18*z;
      const x=fractional(u-driftX*d+(u-.5)*d*(zoom-1)*.42)*W;
      const y=fractional(v+driftY*d+(v-.5)*d*(zoom-1)*.42)*H;
      const fade=clamp(Math.min(x,W-x,y,H-y)/42,0,1);
      ctx.fillStyle='rgba(206,224,214,'+((.16+.35*m)*fade)+')';
      ctx.beginPath();ctx.arc(x,y,.47+.43*m,0,TAU);ctx.fill();
    }
  }
  function starNode(v,emphatic,connected){
    const {x,y}=v.xy;
    const root=v.level===0,source=v.kind==='source'||v.level>1;
    const color=root?[255,225,177]:v.warn?[255,167,118]:source?[219,228,226]:[130,214,191];
    const radius=v.r*(emphatic?1.08:1),glow=radius*(root?5.5:source?3.45:4.45);
    ctx.save();ctx.translate(x,y);
    ctx.globalAlpha=(connected?1:.72)*(root?1:arrival);
    const g=ctx.createRadialGradient(0,0,0,0,0,glow);
    g.addColorStop(0,rgb(color,.62));g.addColorStop(.18,rgb(color,root?.36:.23));
    g.addColorStop(.53,rgb(color,root?.065:.027));g.addColorStop(1,rgb(color,0));
    ctx.fillStyle=g;ctx.fillRect(-glow,-glow,2*glow,2*glow);
    const disk=r=>{ctx.beginPath();ctx.arc(0,0,r,0,TAU)};
    if(emphatic||root){
      ctx.lineWidth=emphatic?1.35:.94;ctx.strokeStyle=rgb(color,emphatic?.93:root?.62:.48);
      disk(radius+(emphatic?5:root?4:2.6));ctx.stroke();
    }
    const light=ctx.createRadialGradient(0,0,0,0,0,radius);
    light.addColorStop(0,rgb(lerp(color,white,root?.95:.47)));
    light.addColorStop(1,rgb(color,.97));ctx.fillStyle=light;
    disk(radius);ctx.fill();
    ctx.restore();
  }

  // Reflow late text-spacing changes, even if the canvas has not resized.
  const captions=new ResizeObserver(entries=>{
    for(const {target} of entries){
      const v=model.find(row=>row.b===target);
      if(v?.h&&target.offsetHeight&&Math.abs(target.offsetHeight-v.h)>1){
        v.measureKey=null;invalidate();
      }
    }
  });
  function buildNames(rows){
    captions.disconnect();
    // Do not make unpositioned buttons at (0,0) available to the pointer
    // or assistive technology during a change of scene.
    names.style.visibility='hidden';
    names.replaceChildren();
    picks=[];revealed=null;
    for(const q of rows){
      const b=element('button','space-label '+(q.level===0?'apex':q.kind==='term'||q.kind==='work'?'piece':q.warn?'qualified':'proof-name'),q.label);
      b.type='button';b.dataset.anchor=q.id;
      b.setAttribute('aria-pressed',String(q.id===active));
      b.title=q.title||q.label;
      if(mode==='graph'&&q.role){
        b.title=q.role+' — '+b.title;
        b.setAttribute('aria-label',q.role+' — '+q.label);
        if(q.why)b.setAttribute('aria-description',q.why);
        q.text=element('span','star-name',q.label);
        q.type=element('span','star-type');
        q.type.append(q.role);b.replaceChildren(q.type,q.text);
      }
      b.addEventListener('click',e=>{if(!suppressClick||!e.detail)select(q.id)});
      b.addEventListener('pointerleave',()=>{if(!drag){hover=null;invalidate()}});
      b.onfocus=()=>{hover=q.id;invalidate()};
      b.onblur=()=>{hover=null;invalidate()};
      if(mode==='example')b.classList.add(q.kind);
      if(mode==='graph'&&q.kind==='source')b.classList.add('source');
      q.b=b;names.append(b);captions.observe(b);
    }
  }
  function graph(rows,focus){
    movement=null;mode='graph';active=focus;hover=null;exampleState=null;
    model=rows;graphPoints=new Map(rows.map(p=>[p.id,p]));
    buildNames(model);invalidate();
  }
  function select(id){
    // A hidden WebKit view can defer painting. Publish the selection now
    // and keep accessibility updates out of the animation loop.
    const repeated=active===id;
    active=id;
    if(!repeated)for(const q of model)q.b.setAttribute('aria-pressed',String(q.id===active));
    if(mode==='example'){
      exampleState.anchor(id);invalidate();return;
    }
    const v=id?graphPoints.get(id):null;
    hover=null;
    if(v)centerAt(v);else reset();
    onSelect(v,Boolean(v&&repeated));invalidate();
  }
  // Position anchors in three dimensions. The first view has an editorial
  // layout, then the same points project freely when the reader moves.
  function initialPosition(u,v,z){
    const angle=-.24,el=.687,s=Math.sin(el),c=Math.cos(el),q=(1-z/cameraDistance)/scale;
    const x=(u-.5)*W*q,y=(.48-v)*H*q;
    return rotate([x,y*c+z*s,z*c-y*s],angle);
  }
  // Keep every star clickable when there is only room for one caption.
  const stacked=()=>W<510&&H<185&&model.length>3;
  function arrange(){
    const root=model[0],ids=new Set(model.map(v=>v.id));
    const main=model.slice(1).filter(v=>v.parent===root.id||!ids.has(v.parent));
    const children=model.filter(v=>v.level===2&&!main.includes(v));
    const ref=clamp(Math.min(W/7.4,H/6.55),25,162);
    scale=ref;mid=H*.48;focusY=0;camera();
    const count=main.length,wide=W/H>1.15,clusters=count===3&&children.length>0;
    const crowded=children.length>3,quarters=count===4&&children.length>0;
    // At the opening angle give the thesis an uninterrupted reading line.
    // Keep a band of free space above it, between the two outer branches.
    const fan=!children.length&&main.every(v=>v.kind==='term'||v.kind==='source');
    const compact=W<425||H<450;
    const short=H<325,slim=H<460||W<435;
    const shallow=clusters&&crowded&&wide&&W>520&&slim;
    let core=.48;
    if(clusters)core=shallow?.49:short?.376:crowded?.458:compact?.429:.396;
    // A shallow reading pane can fit four source labels in pairs, with
    // the phrase between them. Keep the upper pair clear of the title.
    const paired=fan&&count===4&&(H<245||W<450&&H<310||W<380&&H<380),column=paired&&W<510;
    if(short&&!fan&&count===4)core=.37;
    if(fan)core=column?.63:paired?clamp(87/H,.478,.59):short?.366:count>=4?.32:.35;
    const lowPair=fan&&count===2&&H<200&&W>=510;
    if(lowPair)core=.652;
    // A fourth branch needs separate space for the two high findings.
    // Keep the centre of the paper out of their caption columns.
    const positions=quarters&&(short&&W>=570?
      [[.495,.34],[.255,.32],[.685,.30],[.52,.715],[.28,.735],[.115,.365],[.875,.36],[.88,.85]]:
      H<310?[[.51,.505],[.275,.275],[.795,.145],[.585,.71],[.345,.80],[.16,.51],[.925,.255],[.74,.72]]:
      H<416||W<385?[[.55,.48],[.12,.18],[.685,.19],[.605,.66],[.26,.815],[.07,.485],[.93,.31],[.825,.755]]:
      [[.43,.475],[.185,.245],[.75,.145],[.53,.715],[.165,.845],[.19,.42],[.93,.31],[.79,.805]]);
    root.p=positions?initialPosition(...positions[0],0):initialPosition(crowded&&clusters&&!short?.526:.5,core,0);
    root.anchor=clusters||fan?-1:0;
    const map={
      1:[[.73,.205,-1.3]],
      2:[[.215,.26,-1.15],[.773,.719,1.73]],
      3:children.length?[[.152,compact?.508:.484,-1.15],[.848,crowded?.495:compact?.468:.433,-1.75],[.63,crowded?.691:compact?.779:.775,1.50]]:
        [[.19,.334,-1.07],[.735,.224,-1.64],[.627,.783,1.76]],
      4:[[.21,.293,-1.23],[.731,.195,-1.81],[.822,.645,1.75],[.292,short?.815:.75,1.008]],
      5:[[.151,.374,-.9],[.431,.159,-1.89],[.79,.276,-1.48],[.774,.707,1.71],[.293,.774,1.37]],
      6:[[.142,.328,-.91],[.42,.139,-1.44],[.782,.248,-1.6],[.846,.624,1.02],[.54,.819,1.69],[.207,.715,.97]]
    };
    if(fan){
      map[1]=[[.695,.69,1.45]];
      map[2]=lowPair?[[.128,.278,-1.1],[.867,.33,1.75]]:[[.212,.574,-1.1],[.752,.688,1.75]];
      map[3]=[[.166,.508,-1.1],[.825,.455,-1.58],[.61,.769,1.81]];
      const top=clamp(55/H,.363,.49),inset=H<152?.293:.232;
      map[4]=paired?[[.089,top,-1.05],[.911,top,-1.37],[1-inset,.662,1.45],[inset,.662,1.76]]:
        [[.153,.393,-1.05],[.85,.354,-1.37],[.705,short?.7:.727,1.45],[.29,short?.724:slim?.743:.793,1.76]];
      if(column)map[4]=[[.09,.323,-1.05],[.91,.323,-1.37],[.852,.67,1.45],[.148,.67,1.76]];
      map[5]=[[.154,.393,-1.05],[.86,.361,-1.55],[.835,.707,1.41],[.494,.806,1.8],[.16,.725,1.15]];
    }
    if(clusters&&crowded&&slim){
      map[3]=[[.131,.508,-1.15],[.87,.477,-1.6],[.64,.668,1.43]];
    }
    if(clusters&&short){
      map[3]=[[.148,.477,-1.15],[.838,.426,-1.6],[.583,.714,1.43]];
    }
    if(positions)map[4]=map[4].map((p,i)=>[...positions[i+1],p[2]]);
    const close=[
      [[short?.079:crowded?.11:compact?.164:.248,crowded?Math.max(.132,Math.min(.19,57/H)):.184,-1.36],[.102,.759,-.55],[short?.132:W<355?.187:slim?.219:.339,short?.061:slim?.22:.248,-1.58]],
      [[short?.925:crowded?.861:compact?.815:.747,crowded?.171:.147,-1.97],[.907,.598,-.86],[.888,.09,-1.97]],
      [[crowded?.476:short?.177:.225,crowded?.864:short?.819:.741,1.16],[.899,slim?.824:.875,1.22],[.419,.706,1.51]]
    ];
    // Use the width of a shallow, expanded map for the two high findings.
    // Stacking them cuts both routes off immediately under their names.
    if(shallow){
      close[0][0]=[.077,.222,-1.36];
      close[0][2]=[Math.max(.347,202/W),.201,-1.58];
      close[2][0]=[.351,.795,1.16];
      map[3][2]=[.59,H<200?.607:.709,1.43];
    }
    if(clusters&&crowded&&slim&&!short&&W>=350&&W<480){
      close[0][0]=[.074,55/H,-1.36];
      close[0][2]=[.2,Math.max(.243,101/H),-1.58];
      close[2][0]=[.546,.822,1.16];
      close[2][1]=[.909,.714,1.22];
    }
    const used=new Set();
    function pin(v,d){
      const [x,y,z]=d;
      v.p=initialPosition(wide?.5+(x-.5)*.939:x,y,z);used.add(v.id);
    }
    for(const [index,v] of main.entries()){
      const t=index*2.4+.28,dist=.259+.115*(index%3)*.5;
      const pos=map[count]?.[index]||[.5+dist*Math.sin(t),.49+dist*Math.cos(t),Math.sin(t)*1.76];
      pin(v,pos);v.anchor=paired&&index<2?-1:clusters||fan?1:0;
      const group=children.filter(m=>m.parent===v.id);
      for(const [j,m] of group.entries()){
        const sep=j*2.4+.8;
        let fallback=[clamp(pos[0]+Math.sin(sep)*.175,.108,.881),clamp(pos[1]+Math.cos(sep)*.194,.12,.86),pos[2]-.44];
        if(count===3&&close[index]?.[j])fallback=close[index][j];
        if(positions?.[index+5]&&!j)fallback=[...positions[index+5],pos[2]-.44];
        if(count===1&&j===0)fallback=[.294,.151,-1.34];
        pin(m,fallback);m.anchor=clusters?(fallback[1]<.42?-1:1):0;
      }
    }
    // Fit the rotated constellation inside the viewport at the default
    // zoom. Keep the same centre of rotation and let manual zoom go closer.
    let fit=1;
    const pad=Math.min(21,W*.06,H*.075);
    for(const [i,v] of model.entries()){
      if(i&&!used.has(v.id))pin(v,[.5+.33*Math.sin(2.4*i),.5+.32*Math.cos(2.4*i),.55]);
      v.xy=project(v.p);
      const dx=v.xy.x-W*.5,dy=v.xy.y-mid;
      fit=Math.min(fit,(W*.5-pad)*zoom/Math.max(.001,Math.abs(dx)),
        ((dy<0?mid:H-mid)-pad)*zoom/Math.max(.001,Math.abs(dy)));
    }
    for(const v of model){
      v.xy.x=W*.5+(v.xy.x-W*.5)*fit;
      v.xy.y=mid+(v.xy.y-mid)*fit;
      if(stacked())v.xy.y*=1-Math.min(.49,56/H);
      v.xy.k*=fit;
      const radius=v===root?clamp(ref*.108,6.9,9.7):
         v.level===2||v.kind==='source'?clamp(ref*.061,4.5,6.1):clamp(ref*.085,5.7,7.6);
      v.r=radius*clamp(Math.sqrt(v.xy.k/ref),.92,1.38)*(H<220?.83:H<325?.93:1);
      v.visible=v.xy.x>-v.r&&v.xy.x<W+v.r&&v.xy.y>-v.r&&v.xy.y<H+v.r;
    }
    return root;
  }
  function signal(a,b,color,strong,weak=false){
    const p=a.xy,q=b.xy;
    const dx=q.x-p.x,dy=q.y-p.y,dist=Math.hypot(dx,dy);
    if(dist<1)return;
    const stops=ctx.createLinearGradient(p.x,p.y,q.x,q.y);
    const strength=strong?.98:weak?.9:.77;
    stops.addColorStop(0,rgb(color,strength));stops.addColorStop(.45,rgb(color,strength*.90));
    stops.addColorStop(1,rgb(color,strength));
    line([p,q],stops,strong?1.85:1.28,weak?[5,4]:[]);
  }
  function drawGraph(){
    const root=arrange();
    const id=hover||active,selected=graphPoints.get(id);
    const related=new Set([root.id]);
    if(selected){
      let c=selected;
      while(c&&!related.has(c.id)){related.add(c.id);c=graphPoints.get(c.parent)}
      for(const p of model)if(p.parent===id||p.related?.includes(id))related.add(p.id);
      for(const k of selected.related||[])related.add(k);
    }
    if(active)related.add(active);
    const routes=[];
    ctx.save();
    for(const v of model.slice(1)){
      const from=graphPoints.get(v.parent);
      if(!from)continue;
      const hot=selected&&(v.id===id||from.id===id||related.has(v.id)&&related.has(from.id));
      routes.push([from.xy,v.xy]);
      // Preserve the comparison conditions when one result is selected.
      const subdued=v.kind==='source'?.87:.73;
      ctx.globalAlpha=arrival*(selected&&!hot?subdued:1);
      signal(from,v,v.warn?[245,158,111]:hot?[176,227,209]:[144,176,172],hot,!!v.warn);
      for(const k of v.related||[]){
        const p=graphPoints.get(k);
        if(p&&(active===k||active===v.id)){
          ctx.globalAlpha=arrival;
          signal(p,v,[137,216,208],true,false);
        }
      }
    }
    ctx.restore();
    const projected=model.filter(v=>v.visible).sort((a,b)=>a.xy.z-b.xy.z);
    for(const v of model){
      v.b.classList.toggle('distant',!v.visible);
      v.b.tabIndex=v.visible?0:-1;
      v.b.classList.toggle('dimmed',!!selected&&!related.has(v.id));
    }
    if(!spin?.enter)placeNames(projected,id,[],routes);
    for(const v of projected){
      starNode(v,v.id===(active||id),!selected||related.has(v.id));
      picks.push({x:v.xy.x,y:v.xy.y,z:v.xy.z,r:Math.max(23,v.r+8),id:v.id});
    }
  }
  // Return the length of line hidden under a proposed label. Prefer a
  // clear route from star to star over merely finding empty rectangles.
  function crossing(a,b,box,pad){
    const dx=b.x-a.x,dy=b.y-a.y;
    const left=box.x-pad,right=box.x+box.w+pad,top=box.y-pad,bottom=box.y+box.h+pad;
    let start=0,end=1;
    if(Math.abs(dx)<.001){
      if(a.x<left||a.x>right)return 0;
    }else{
      const x=(left-a.x)/dx,y=(right-a.x)/dx;
      start=Math.max(start,Math.min(x,y));end=Math.min(end,Math.max(x,y));
    }
    if(Math.abs(dy)<.001){
      if(a.y<top||a.y>bottom)return 0;
    }else{
      const x=(top-a.y)/dy,y=(bottom-a.y)/dy;
      start=Math.max(start,Math.min(x,y));end=Math.min(end,Math.max(x,y));
    }
    return start>=end?0:(end-start)*Math.hypot(dx,dy);
  }
  // The graph uses real HTML buttons, with stable type sizes at any depth.
  // Measure together, then position in priority order to avoid reflow.
  function placeNames(rows,id,reserved=[],routes=[]){
    const placed=reserved.slice(),space=mode==='graph';
    const dense=H<395||W<345,caption=space&&stacked();
    const labelFraction=H<185&&W>=510?.29:rows.length===5&&H<310&&W<450?.43:
      W<420 ? .38 : W>520&&H<420 ? .23 : .337;
    const maxW=space?clamp(W*labelFraction,137,205):clamp(W*.291,115,207);
    const edge=space?clamp(W*.025,8,19):6;
    const inside=(a,b,pad)=>Math.max(0,Math.min(a.x+a.w+pad,b.x+b.w)-Math.max(a.x-pad,b.x))*
          Math.max(0,Math.min(a.y+a.h+pad,b.y+b.h)-Math.max(a.y-pad,b.y));
    const scarce=H<185||W*H<98500;
    // A visible label must not jump away from the pointer. Hover only
    // changes layout when it reveals a previously unlabelled star.
    if(hover!==revealed){
      const hot=space&&hover?graphPoints.get(hover):null;
      revealed=hot?.b.classList.contains('marker-only')?hover:null;
    }
    const priority=revealed||active;
    // At phone and shallow split sizes, all roles are still announced and
    // the selected role is always repeated beside its exact source.
    const showRoles=space&&(rows.some(v=>v.relation)||
      rows.some(v=>v.kind==='source'||v.kind==='term')&&H>=284&&W>=350&&(rows.length<9||W>=790&&H>=575)
      &&W*H>=rows.length*(rows.length<=5?19800:25500));
    names.classList.toggle('role-labels',showRoles);
    function rank(v){
      if(v.id===priority&&(scarce||v.id===revealed))return -1;
      if(v.level===0)return 0;
      if(v.id===priority)return .25;
      return v.id===active ? .5 : v.level;
    }
    const home=Math.abs(az+.24)<.015&&Math.abs(elev-.687)<.015;
    const order=rows.slice().sort((a,b)=>rank(a)-rank(b)||(home?a.xy.z-b.xy.z:b.xy.z-a.xy.z));
    for(const v of order){
      const b=v.b,top=v.level===0,selected=v.id===id;
      const max=caption?W:top ? clamp(W*(W<345?.767:W<430?.64:.57),182,307) :
        v.kind==='work'&&W>=350 ? Math.max(maxW,144) : maxW;
      const bound=Math.min(W-2*edge,max);
      b.style.maxWidth=bound+'px';
      const ordinary=dense?13.5:W<450?15:W>720?17.5:16;
      const secondary=v.level>1||v.kind==='source';
      const size=caption?14:top?(dense?18:W<440?20:W<630?22:25):
                 secondary?Math.max(13,ordinary-.5):ordinary;
      b.style.fontSize=size+'px';
      const key=[v.label,bound,size,showRoles].join('|');
      v.remeasure=v.measureKey!==key;
      if(v.remeasure){b.style.width='';v.measureKey=key}
      b.classList.toggle('over',selected);
      b.style.zIndex=String(selected?99:Math.round(40+v.xy.z*2));
    }
    // Balanced lines often use only part of the available width. Tighten
    // both the click target and the collision box to the longest line.
    // Read/write in batches. Camera movement does not require remeasurement.
    const changed=order.filter(v=>v.remeasure);
    for(const v of changed){
      const range=document.createRange();range.selectNodeContents(v.text||v.b);
      v.range=range;
      // With custom word spacing WebKit can return one rectangle per word.
      // Fit the full line, including the gaps between its fragments.
      const widths=[];let top,left,right;
      for(const r of range.getClientRects()){
        if(top!==r.top){top=r.top;left=r.left;right=r.right}
        else{left=Math.min(left,r.left);right=Math.max(right,r.right)}
        widths.push(right-left);
      }
      if(showRoles&&v.type)widths.push(v.type.getBoundingClientRect().width);
      v.fit=widths.length?Math.ceil(Math.max(...widths)+9):v.b.offsetWidth;
    }
    for(const v of changed)v.b.style.width=v.fit+'px';
    for(const v of changed){
      const rect=v.b.getBoundingClientRect();
      v.w=rect.width;v.h=rect.height;
      v.lines=Array.from(v.range.getClientRects(),q=>({x:q.left-rect.left-2,y:q.top-rect.top-1,w:q.width+4,h:q.height+2}));
      if(showRoles&&v.type){
        const q=v.type.getBoundingClientRect();
        v.lines.push({x:q.left-rect.left-1,y:q.top-rect.top-1,w:q.width+2,h:q.height+2});
      }
      v.range=null;
    }
    const avoid=order.map(v=>({x:v.xy.x-v.r,y:v.xy.y-v.r,w:v.r*2,h:v.r*2}));
    for(const v of order){
      const b=v.b,{x,y}=v.xy,top=v.level===0;
      const rootGap=dense?8:rows.length>7&&H<560?7:11;
      const r=v.r+(space?top?rootGap:dense?5:7:5),{w,h}=v;
      if(caption){
        const hidden=v!==order[0];
        b.classList.toggle('marker-only',hidden);
        b.style.transform='translate3d('+Math.round((W-w)/2)+'px,'+Math.round(H-h-4)+'px,0)';
        v.caption=null;
        continue;
      }
      const natural=space?(home&&v.anchor?v.anchor:v.level===2&&y<H*.42||y>H*.88?-1:1):1;
      let best=null;
      function trySpot(u,t,extra,bias=0){
        const xx=Math.round(clamp(x+u*(r+extra+w*.5)-w*.5,edge,W-w-edge));
        const yy=Math.round(clamp(y+t*(r+extra+h*.5)-h*.5,5,H-h-5));
        const box={x:xx,y:yy,w,h};
        const ax=clamp(x,xx,xx+w),ay=clamp(y,yy,yy+h),dist=Math.hypot(ax-x,ay-y);
        let cost=Math.abs(dist-r)*3.8+Math.abs(u)*(top?23:15)+bias+extra*1.25;
        cost+=Math.abs(x-xx-w*.5)*(v.anchor&&home?.73:.36);
        for(const item of avoid)cost+=inside(box,item,space?5:3)*7;
        for(const item of placed)cost+=inside(box,item,dense?3:6)*10;
        if(best&&cost>best.cost)return;
        for(const [a,b] of routes){
          if(!crossing(a,b,box,3))continue;
          for(const line of v.lines){
            const part={x:xx+line.x,y:yy+line.y,w:line.w,h:line.h};
            cost+=crossing(a,b,part,1.5)*(H>345?4.8:2.65);
          }
        }
        if(dist>r+2){
          for(const other of order)if(other!==v){
            const dx=other.xy.x,dy=other.xy.y;
            const gap=Math.hypot(clamp(dx,xx,xx+w)-dx,clamp(dy,yy,yy+h)-dy)-other.r;
            if(gap<dist-v.r)cost+=Math.min(250,7*(dist-v.r-gap));
          }
        }
        if(!best||cost<best.cost)best={...box,ax,ay,cost,dist};
      }
      for(const gap of [0,10,21,38,58,79,108,140,181,222]){
        for(const direction of [natural,-natural]){
          const penalty=direction===natural?0:home&&v.anchor?(top&&v.kind==='term'?118:28):9;
          trySpot(0,direction,gap,penalty);
          for(const s of [-1,1]){
            for(const u of [.24,.44,.67,.83,.94,1])trySpot(s*u,direction,gap,penalty);
            trySpot(s,direction*.51,gap,penalty+5);
          }
        }
        trySpot(-1,0,gap,6);trySpot(1,0,gap,6);
        if(best.cost<gap*4+40)break;
      }
      // At compact sizes and edge-on angles, keep every star interactive.
      // If two captions cannot fit, the selected one takes precedence.
      const focus=v.id===priority||v.id===active;
      const tooClose=placed.some(t=>inside(best,t,2)>0)||avoid.some(t=>inside(best,t,1)>0);
      const expensive=best.dist>r+30||order.some(o=>o!==v&&
        Math.hypot(o.xy.x-clamp(o.xy.x,best.x,best.x+w),o.xy.y-clamp(o.xy.y,best.y,best.y+h))<best.dist-3);
      const omit=space&&(tooClose&&(!top&&!focus||placed.length>0)||!top&&!focus&&
        (expensive||scarce&&v.level>1||H<185&&W<550&&rows.length>5));
      b.classList.toggle('marker-only',omit);
      if(omit){
        b.style.transform='translate3d('+Math.round(x-w/2)+'px,'+Math.round(y-h/2)+'px,0)';
        v.caption=null;
        continue;
      }
      v.caption=best;
      b.style.transform='translate3d('+best.x+'px,'+best.y+'px,0)';
      if(best.dist>r+18){
        const f=v.r/Math.max(1,best.dist);
        line([{x:x+(best.ax-x)*f,y:y+(best.ay-y)*f},{x:best.ax,y:best.ay}],space?'#839f99':'#85999e',.8);
      }
      placed.push(best);
    }
    // At arbitrary rotations a link can be directly behind a word.
    // Knock out the background beneath text, never above a foreground star.
    if(space){
      ctx.fillStyle=sky;
      for(const v of order){
        const box=v.caption;
        if(!box)continue;
        for(const l of v.lines)ctx.fillRect(box.x+l.x-1,box.y+l.y,l.w+2,l.h);
      }
    }
  }

  // A synthetic scene for papers about camera-relative motion. The same
  // corners are projected into a pinhole-camera inset and the orbit view.
  // All dimensions and paths are illustrative; no reported score is used.
  function snapshot(){
    if(!exampleState)return;
    const {camera,car,time}=exampleState;
    return {camera,car,time};
  }
  function example(note,hint,anchor,saved,commit){
    mode='example';movement=null;active=null;hover=null;
    model=[
      {id:'camera',level:1,label:'Camera',kind:'camera'},
      {id:'object',level:1,label:'Passing car',kind:'vehicle'},
      {id:'result',level:1,label:'Parked car',kind:'parked'}
    ];
    buildNames(model);
    const bar=element('div','timeline'),play=element('button','play','Replay');
    const slider=element('input','scrub');
    slider.type='range';slider.min='0';slider.max='100';slider.value='100';
    slider.setAttribute('aria-label','Progress through the example');
    const insight=element('p','example-insight');
    const still=element('span','movement-end','Now');
    const cameraToggle=element('button','switch motion-camera','Camera moves');
    const carToggle=element('button','switch motion-car','Car moves');
    for(const b of [cameraToggle,carToggle])b.setAttribute('aria-label',b.textContent);
    const ex=exampleState={camera:true,car:true,time:1,...saved,slider,play,anchor,insight,still,commit};
    slider.value=String(Math.round(ex.time*100));stop();
    function describe(){
      cameraToggle.setAttribute('aria-pressed',String(ex.camera));
      carToggle.setAttribute('aria-pressed',String(ex.car));
      const v=model[1];v.label=ex.car?'Passing car':'Teal car';
      v.b.textContent=v.b.title=v.label;v.b.setAttribute('aria-label',v.label);
      insight.textContent=ex.camera?(ex.car?
        'Both cars shift in the image. Only the teal car moves along the road.':
        'Both cars are parked. Turning and moving the camera still shifts both boxes in the image.'):
        ex.car?'With the camera fixed, only the teal car changes position in the image.':
        'The camera and both cars are still. The two frames coincide.';
    }
    function stop(){
      movement=null;play.textContent=ex.time>=1?'Replay':'Play';
    }
    function start(){
      if(ex.time>=1)ex.time=0;
      movement={at:performance.now()-ex.time*3650,duration:3650};
      play.textContent='Pause';invalidate();
    }
    // Save the chosen frame on deliberate changes, never on every animation tick.
    play.onclick=()=>{if(movement)stop();else start();commit()};
    slider.oninput=()=>{ex.time=Number(slider.value)/100;stop();invalidate()};
    slider.onchange=()=>commit();
    function toggle(k,id){
      ex[k]=!ex[k];describe();
      if(!reduced.matches){ex.time=0;start()}
      else{ex.time=1;slider.value='100';stop();invalidate()}
      select(id);
    }
    cameraToggle.onclick=()=>toggle('camera','camera');carToggle.onclick=()=>toggle('car','object');
    describe();
    bar.append(play,element('span','movement-start','Before'),slider,still);
    note.append(bar,insight);hint.append(cameraToggle,carToggle);
    invalidate();
  }
  function car(origin,turn,body){
    const local=(x,y,z)=>add(origin,rotate([x,y,z],turn));
    // Subdivide the wide side panels for correct depth near each wheel.
    function chassis(y,l,h,w,color){
      const x=l/2,z=w/2,u=y+h/2,d=y-h/2;
      face([local(-x,u,-z),local(-x,u,z),local(x,u,z),local(x,u,-z)],color);
      for(const sign of [-1,1]){
        const edge=sign*x;
        face([local(edge,d,-sign*z),local(edge,u,-sign*z),
              local(edge,u,sign*z),local(edge,d,sign*z)],color);
        for(let i=0;i<14;i++){
          const a=sign*(i*l/14-x),b=sign*((i+1)*l/14-x);
          face([local(a,d,sign*z),local(b,d,sign*z),local(b,u,sign*z),local(a,u,sign*z)],color,1,.8);
        }
      }
    }
    chassis(.305,1.81,.31,.78,body);
    chassis(.19,1.85,.085,.79,tint(body,-.35));
    const shell=[[-.7,.455],[-.43,.761],[.23,.761],[.559,.455]];
    const p=(i,d)=>local(...shell[i],d*(i===0||i===3?.37:.314));
    for(let i=0;i<3;i++){
      const row=[p(i,1),p(i+1,1),p(i+1,-1),p(i,-1)];
      face(row,i===1?tint(body,.16):[59,82,104],1,.6,true);
    }
    for(const sign of [-1,1]){
      face([p(0,sign),p(1,sign),p(2,sign),p(3,sign)],[48,70,91],1,.45,true);
      path3([local(-.14,.46,.374*sign),local(-.14,.76,.32*sign)],rgb(body),2.1,[],true);
      for(const i of [0,1,2])path3([p(i,sign),p(i+1,sign)],rgb(tint(body,.15)),2.2,[],true);
      for(const a of [-.594,.594]){
        const z=sign*.414;
        const tire=(rr,offset)=>Array.from({length:18},(_,i)=>local(a+rr*Math.cos(i*TAU/18),.184+rr*Math.sin(i*TAU/18),z+sign*offset));
        const wheel=tire(.183,.01),side=tire(.183,-.089);
        for(let i=0;i<18;i++){
          const k=(i+1)%18;
          face([wheel[i],wheel[k],side[k],side[i]],[39,51,71],1,.46,true);
        }
        const towardEye=sign*rotate(sub(eye,origin),-turn)[2]>.42;
        if(towardEye){
          const rim=tire(.096,.017).map(project),hub=tire(.045,.023).map(project);
          const dots=wheel.map(project);
          // Keep the hub and rim on the outside face of the wheel.
          enqueue(Math.max(...dots.map(q=>q.z))+.025,()=>{
            line(dots,null,0,[],rgb([28,42,57]));
            line(rim,null,0,[],rgb([184,201,218]));
            line(hub,null,0,[],rgb([81,101,124]));
          });
        }
      }
      cuboid(local(.906,.34,sign*.25),[.03,.074,.154],turn,[251,235,181]);
      cuboid(local(-.906,.34,sign*.25),[.023,.071,.154],turn,[161,67,53]);
    }
  }
  function cameraBody(pos,angle){
    const at=(v)=>add(pos,rotate(v,angle));
    cuboid(at([0,0,.225]),[.67,.43,.35],angle,navy);
    cuboid(at([0,.226,.21]),[.25,.107,.19],angle,blue);
    cuboid(at([0,0,0]),[.31,.31,.24],angle,[33,50,84]);
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>at([1.03*x,.53*y-.12,-1.24]));
    for(let i=0;i<4;i++){
      const a=corners[i],b=corners[(i+1)%4],o=at([0,0,-.13]);
      face([a,b,o],blue,.067,0,true,false);
      path3([o,a],rgb(blue,.72),1.1,[],true);
      path3([a,b],rgb(blue,.84),1.45,[],true);
    }
  }
  function wire(origin,dim,turn,color){
    const [x,y,z]=mul(dim,.5);
    const corners=[[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]]
      .map(v=>add(origin,rotate(v,turn)));
    for(const [i,j] of linkBox)path3([corners[i],corners[j]],color,1.15,[4,4],true);
    return corners;
  }
  const linkBox=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  function poseAt(t){
    const a=exampleState.camera?t:0,o=exampleState.car?t:0;
    return {cam:[-1.05+2.1*a,.17,2.88],rot:.043-.086*a,car:[-1.46+2.92*o,-1.04,-.51],
            park:[-.78,-1.04,-2.39],angle:.085-.17*o};
  }
  function snapBox(loc,dim,turn){
    const [x,y,z]=mul(dim,.5);
    return [[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]]
      .map(v=>add(loc,rotate(v,turn)));
  }
  function inset(start,pose,solid0,solid1,box0,box1){
    const w=Math.min(218,Math.max(105,W*.36),H*(H<350?.42:.5)),h=w*.56,x=W-w-14,y=30;
    ctx.save();ctx.textAlign='right';ctx.fillStyle='#c4d1cc';
    ctx.font='550 12px '+sans;ctx.fillText('Camera view',x+w,y-7);
    ctx.fillStyle='#0a1221';ctx.fillRect(x,y,w,h);
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
    const pov=(q,cam)=>{
      const [u,v,d]=rotate(sub(q,cam.cam),-cam.rot),f=w*.59/Math.max(.1,-d);
      return {x:x+w/2+u*f,y:y+h*.32-v*f};
    };
    const base=ctx.createLinearGradient(0,y+h*.32,0,y+h);
    base.addColorStop(0,'#141f31');base.addColorStop(1,'#263950');
    ctx.fillStyle=base;ctx.fillRect(x,y+h*.32,w,h*.68);
    for(let k=-4;k<=4;k++)line([[k*1.36,-1.04,-50],[k*1.36,-1.04,1.9]].map(p=>pov(p,pose)),rgb(gray,.35),.65);
    for(const [corners,color,old] of [[solid0,gray,true],[solid1,teal,true],[box0,gray,false],[box1,teal,false]]){
      const pp=corners.map(q=>pov(q,old?start:pose));
      if(!old)line([pp[4],pp[5],pp[6],pp[7]],null,0,[],rgb(color,.55));
      for(const [i,j] of linkBox)line([pp[i],pp[j]],rgb(color,old?.48:.95),old?.84:1.1,old?[2,3]:[]);
    }
    ctx.restore();
    ctx.lineWidth=1;ctx.strokeStyle='#35465a';ctx.strokeRect(x,y,w,h);ctx.restore();
    return {x:x-4,y:y-22,w:w+10,h:h+28};
  }
  function drawExample(){
    const ex=exampleState,pose=poseAt(ex.time),first=poseAt(0);
    scale=Math.min(W/8.5,H/7.82,137);mid=H*(H<350?.523:.498);focusY=-.44;camera();
    starSky();
    grid(-1.05,6.25,.56);
    const road=[[-4.3,-1.047,-3.27],[4.3,-1.047,-3.27],[4.3,-1.047,.64],[-4.3,-1.047,.64]].map(project);
    line(road,null,0,[],rgb([72,96,128],.39));
    for(let x=-4;x<4;x+=1.08)path3([[x,-1.04,-1.48],[x+.63,-1.04,-1.48]],rgb(white,.76),3);
    path3([[-4.25,-1.04,.51],[4.25,-1.04,.51]],rgb(white,.92),2);
    const dims=[1.99,.89,.94],lift=[0,.443,0],old=add(first.car,lift),current=add(pose.car,lift);
    const before=snapBox(old,dims,first.angle);
    if(ex.car&&ex.time>.045)wire(old,dims,first.angle,rgb(teal,.41));
    if(ex.camera&&ex.time>.045)wire(add(first.cam,[0,0,.225]),[.67,.43,.35],first.rot,rgb(blue,.42));
    if(ex.car&&ex.time>.1)arrow3(add(first.car,[0,.035,.91]),add(pose.car,[0,.035,.91]),teal);
    if(ex.camera&&ex.time>.1)arrow3(add(first.cam,[0,-1.17,.38]),add(pose.cam,[0,-1.17,.38]),blue);
    shadow(pose.car,1.44,.48,.53);shadow(pose.park,1.44,.43,.53);
    shadow([pose.cam[0],-1.04,pose.cam[2]],.56,.27);
    path3([pose.cam,[pose.cam[0],-1.04,pose.cam[2]]],rgb(blue,.75),1.3,[3,4]);
    car(pose.park,0,[156,173,192]);car(pose.car,pose.angle,[29,187,166]);
    const fixed=cuboid(add(pose.park,lift),dims,0,gray,.034,true);
    const moving=cuboid(current,dims,pose.angle,teal,.039,true);
    cameraBody(pose.cam,pose.rot);
    flush();
    const taken=inset(first,pose,fixed,before,fixed,moving);
    ctx.fillStyle='#bcd0ca';ctx.textAlign='left';ctx.font='500 12px '+sans;
    ctx.fillText('Motion illustration',14,22);
    if(W>355){
      line([{x:14,y:38},{x:34,y:38}],'#7288a2',1.4,[4,3]);
      ctx.fillText('Earlier position',40,42);
    }
    const pt=[add(pose.cam,[0,0,.15]),current,add(pose.park,lift)];
    model.forEach((v,i)=>{
      v.xy=project(pt[i]);v.r=v.xy.k*(i===0?.55:.82);
      picks.push({x:v.xy.x,y:v.xy.y,z:v.xy.z,r:Math.max(18,v.r),id:v.id});
    });
    ex.still.textContent=ex.time>.99?'Now':Math.round(ex.time*100)+'%';
    placeNames(model,hover||active,[taken,{x:0,y:0,w:134,h:W>355?46:27}]);
  }


  function pick(e){
    const box=surface.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
    // In a dense cluster, take the nearest target. Depth only breaks ties.
    const gap=p=>Math.hypot(x-p.x,y-p.y);
    const subset=picks.filter(p=>gap(p)<=p.r);
    return subset.sort((a,b)=>gap(a)-gap(b)||b.z-a.z)[0]?.id||null;
  }
  const events=new AbortController();
  reduced.addEventListener('change',()=>{
    if(!reduced.matches)return;
    // Settle the current camera move. Leave manual controls available.
    if(spin){const [a,e,z,...target]=spin.end;glide(a,e,z,target,0)}
    if(movement){movement=null;exampleState.play.textContent='Play';exampleState.commit()}
    auto(false);
  },{signal:events.signal});
  const listen=(key,fn,passive=true)=>surface.addEventListener(key,fn,{passive,signal:events.signal});
  function pinchDistance(){
    const [a,b]=[...pointerList.values()];
    return Math.max(2,Math.hypot(a.x-b.x,a.y-b.y));
  }
  listen('pointerdown',e=>{
    if(e.button!==0)return;
    if(!spin?.enter)spin=null;
    coast=0;auto(false);suppressClick=false;
    pointerList.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointerList.size===2){
      spin=null;drag={pinch:pinchDistance(),zoom};return;
    }
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,az,elev,hit:pick(e),enter:!!spin?.enter,b:e.target.closest('button'),speed:0,lastX:e.clientX,time:e.timeStamp};
  });
  listen('pointermove',e=>{
    if(!drag){
      if(e.pointerType==='touch')return;
      const id=e.target.closest('button')?.dataset.anchor||pick(e);
      if(id!==hover){hover=id;surface.classList.toggle('aim',!!id);invalidate()}
      return;
    }
    if(!pointerList.has(e.pointerId))return;
    pointerList.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(drag.pinch&&pointerList.size>=2){
      suppressClick=true;zoom=clamp(drag.zoom*pinchDistance()/drag.pinch,.56,mode==='graph'?3.85:1.92);
      invalidate();return;
    }
    if(e.pointerId!==drag.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!suppressClick&&Math.hypot(dx,dy)<5)return;
    if(!suppressClick){spin=null;surface.setPointerCapture(e.pointerId)}
    hover=null;suppressClick=true;surface.classList.add('orbiting');
    const dt=Math.max(e.timeStamp-drag.time,8);
    drag.speed=clamp(.54*drag.speed-.46*(e.clientX-drag.lastX)*.0075/dt,-.002,.002);
    drag.lastX=e.clientX;drag.time=e.timeStamp;
    az=drag.az-dx*.0075;elev=clamp(drag.elev+dy*.006,mode==='example'?.07:-1.27,1.44);invalidate();
  });
  function release(e){
    pointerList.delete(e.pointerId);
    if(e.type==='pointerup'&&drag&&!drag.b&&!suppressClick&&e.pointerId===drag.id){
      // A star may move between press and release during the approach.
      if(drag.hit||mode==='graph'&&!drag.enter){
        // A touch can synthesize a click on the caption after it moves
        // under the same finger. One tap must select, not also explore.
        suppressClick=true;select(drag.hit);
      }
    }
    if(!pointerList.size){
      if(suppressClick&&!reduced.matches&&mode==='graph'&&drag?.speed&&e.timeStamp-drag.time<75)coast=drag.speed;
      drag=null;surface.classList.remove('orbiting');invalidate();
    }
  }
  listen('pointerup',release);listen('pointercancel',release);
  listen('lostpointercapture',e=>{if(e.target===surface&&drag?.id===e.pointerId)release(e)});
  listen('pointerleave',e=>{
    if(!drag){hover=null;surface.classList.remove('aim');invalidate()}
    else if(!surface.hasPointerCapture(e.pointerId)&&e.pointerType==='mouse')release(e);
  });
  listen('wheel',e=>{
    if(e.ctrlKey||e.metaKey)return;
    e.preventDefault();zoomBy(Math.exp(-e.deltaY*.00145));
  },false);
  listen('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','0','Home','Enter',' '].includes(e.key))return;
    suppressClick=false;
    if(['Enter',' '].includes(e.key))return;
    e.preventDefault();auto(false);spin=null;coast=0;
    if(e.key==='ArrowLeft')az-=.22;
    if(e.key==='ArrowRight')az+=.22;
    if(e.key==='ArrowUp')elev=clamp(elev+.13,-1.27,1.44);
    if(e.key==='ArrowDown')elev=clamp(elev-.13,mode==='example'?.07:-1.27,1.44);
    if(e.key==='0'||e.key==='Home')reset();
    if(e.key==='+'||e.key==='=')zoomBy(1.16);
    if(e.key==='-')zoomBy(1/1.16);
    invalidate();
  },false);
  resize();
  return {graph,select,example,snapshot,reset,auto,depart,pause,zoom:zoomBy,clear(){select(null)},destroy(){
    disposed=true;events.abort();monitor.disconnect();captions.disconnect();
    if(frame)cancelAnimationFrame(frame);
    queue=[];model=[];exampleState=null;
  }};
}
