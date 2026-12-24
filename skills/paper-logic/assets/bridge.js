// Browser limits count UTF-16 units. Never split a math symbol in a saved
// heading, source excerpt or portable prompt.
function paperPrefix(value,size){
  return value.slice(0,size).replace(/[\uD800-\uDBFF]$/u,'');
}

// WebKit can end composition just before the key that accepts a candidate.
function paperComposing(event){return event.isComposing||event.keyCode===229}

// All local requests go back to the same reader. A 403 is issued before
// inference, so only that failure can safely retry the original POST.
function paperBridge(bundle,receivePosition){
  const {live,doc}=bundle;
  if(live)live.planOnly=['?desktop=1','?library=1'].includes(location.search);
  let connecting=null;
  const stale=new Map();
  const failure=status=>Object.assign(Error('Local reader request failed'),{status});
  async function reconnect(){
    const res=await fetch(location.pathname+'/connect',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-Paper-Reconnect':'1'},
      body:JSON.stringify({source:doc.source_id}),signal:AbortSignal.timeout(6500)});
    if(!res.ok)throw failure(res.status);
    const data=await res.json();
    if(data.source!==doc.source_id||typeof data.token!=='string'||!data.token)throw failure(412);
    for(const [k,t] of Object.entries(bundle.targets))if(k.startsWith('live:'))stale.set(k,t);
    live.token=data.token;
    live.connectedProviders=data.providers;live.connectedAgent=data.agent;
  }
  function anchorOldTurn(turn){
    // A restarted process has no memory of reassessments. Anchor an old
    // explanation to its actual sentence, retaining the explanation as data.
    const anchor=k=>stale.has(k)&&stale.get(k)===bundle.targets[k]?stale.get(k).ids[0]:k;
    const target=anchor(turn.target);
    const selection=target===turn.target?turn.selection:
      paperPrefix(turn.selection||bundle.targets[turn.target].text||'',600);
    return {...turn,target,selection,history:turn.history.map(t=>({...t,target:anchor(t.target)}))};
  }
  async function request(path,payload,options={}){
    const {timeout=130000,keepalive=false}=options;
    const chat=path==='/discuss'||path==='/discuss/preview';
    const agent=chat?payload.agent:path==='/paragraph'?live.agent:null;
    const model=agent==='codex'&&live.model!=null?{'X-Paper-Model':live.model}:{};
    if(agent&&live.planOnly)model['X-Paper-Account']='plan';
    const signal=options.signal||AbortSignal.timeout(timeout);
    if(options.since!=null)model['X-Paper-Revision']=String(options.since);
    let retry=false;
    while(true){
      if(chat&&live.connectedProviders&&!live.connectedProviders.includes(payload.agent))throw failure(422);
      if(path==='/paragraph'&&live.connectedAgent&&live.connectedAgent!==live.agent)throw failure(422);
      const token=live.token;
      const body=chat&&stale.size?anchorOldTurn(payload):payload;
      if(options.sent)options.sent(body);
      const res=await fetch(path,{method:payload?'POST':'GET',signal,keepalive,cache:'no-store',redirect:'error',
        headers:{'X-Paper-Token':token,...model,...(payload?{'Content-Type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined});
      if(res.status===403&&!retry){
        retry=true;
        if(token===live.token){
          if(!connecting)connecting=reconnect().finally(()=>{connecting=null});
          await connecting;
        }
        continue;
      }
      if(!res.ok)throw failure(res.status);
      return options.binary?res.blob():res.json();
    }
  }
  // Let the local launcher reuse a reading tab without sending its contents.
  let checkBrowser;
  if(live?.presence){
    const mac=location.search==='?desktop=1',tab=(mac?'mac:':'web:')+crypto.randomUUID();
    const ping=async(open=true,position)=>{
      const focused=!mac&&open&&!document.hidden&&document.hasFocus();
      const result=await request('/presence',{tab,open,focused,position},{timeout:4500,keepalive:!open}).catch(()=>{});
      if(focused&&result?.position)receivePosition(result.position);
      return result;
    };
    if(mac)checkBrowser=position=>ping(true,position);
    else addEventListener('focus',()=>ping());
    let interval;
    addEventListener('pageshow',()=>{ping();clearInterval(interval);interval=setInterval(ping,60000)});
    addEventListener('pagehide',()=>{clearInterval(interval);ping(false)});
  }
  return {request,checkBrowser};
}
