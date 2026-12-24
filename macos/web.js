// The browser uses the same library as the Mac app. Only this local page has the request URL.
'use strict';
window.localLibrary=(()=>{
  // Use the trusted library as a single history entry on the way from
  // the Mac app. Drop the fragment before rendering or using the back button.
  let saved=location.hash.match(/^#saved\/([a-f0-9]{32})\/([a-zA-Z0-9][a-zA-Z0-9_\/:-]{0,511})$/);
  if(saved)history.replaceState(null,'',location.pathname);
  const get=id=>document.getElementById(id);
  const folder=get('folder');
  folder.firstChild.data='Copy folder path ';
  const picker=get('choose-library'),path=get('folder-input'),apply=get('folder-confirm');
  function chooseLibrary(){
    const changing=cfg?.state==='configured';
    get('folder-intro').textContent=changing?'Papers and notes in the current folder will stay there.':
      'Use the same folder in the Mac app and browser to share your papers, highlights and notes.';
    get('folder-help').textContent=(navigator.userAgent.includes('Macintosh')?
      'In Finder, right-click a folder, hold Option and choose Copy as Pathname. ':'')+
      'Paper Logic creates the folder if it is missing.';
    path.value=changing?cfg.folder:get('path').textContent;
    picker.onclose=()=>{
      if(picker.returnValue==='chosen')return;
      if(changing)get('preferences').showModal();
      get(changing?'change':'elsewhere').focus();
    };
    picker.returnValue='';folderState();picker.showModal();path.select();
  }
  function folderState(message='',pending=false){
    path.readOnly=apply.disabled=get('folder-cancel').disabled=pending;
    apply.textContent=pending?'Opening…':'Use folder';
    get('folder-issue').hidden=!message;
    get('folder-issue').textContent=message;
    path.setAttribute('aria-invalid',String(!!message));
    if(message)path.focus();
  }
  path.oninput=()=>folderState();
  picker.oncancel=e=>{if(apply.disabled)e.preventDefault()};
  get('folder-cancel').onclick=()=>picker.close();
  path.form.onsubmit=e=>{
    e.preventDefault();
    const name=path.value.trim().replace(/^"(.+)"$/,'$1');
    if(!/^(?:\/|~\/|[a-z]:[\\/]|\\\\)/i.test(name))return folderState('Enter the full path to a folder.');
    folderState('',true);
    request('request',JSON.stringify({op:'choose',folder:name}),{'Content-Type':'application/json'},null,null,'choose');
  };
  get('choose-file').title='PDF, single .tex file, Overleaf ZIP or report. Select a matching PDF as a second file to include its pages on Mac.';
  const files=document.createElement('input');
  files.type='file';files.multiple=true;files.accept='.pdf,.tex,.zip,.html,.paperlogic';
  let upload,job='';
  const canImport=()=>!upload&&!busy&&!changing&&!get('library').hidden&&!document.querySelector('dialog[open]');
  function importFiles(input){
    if(!input.length||!canImport())return;
    const reject=message=>{
      error(message+(selection?' The previous selection is still open.':''));
      get('error').focus();
    };
    if(cfg?.preview&&(input.length!==1||!input[0].size||!/\.(html|paperlogic)$/i.test(input[0].name)))
      return reject('The preview opens one saved HTML report or .paperlogic reading copy at a time.');
    const source=input.find(f=>/\.(tex|zip)$/i.test(f.name))||input[0];
    const pdf=input.find(f=>f!==source);
    if(input.length>1&&(input.length!==2||!/\.(tex|zip)$/i.test(source.name)||!pdf||!/\.pdf$/i.test(pdf.name)||
       pdf.name.slice(0,-4)!==source.name.slice(0,-4))){
      return reject('Select one manuscript, optionally with a PDF of the same name.');
    }
    if(!/\.(pdf|tex|zip|html|paperlogic)$/i.test(source.name)||input.some(f=>!f.size))
      return reject('Choose a nonempty PDF, TeX file, ZIP, HTML report or Paper Logic shortcut.');
    const body=pdf?new Blob([source,pdf]):source;
    if(body.size>100*1024*1024)return reject('Choose files totaling up to 100 MiB.');
    upload=new AbortController();
    begin('Importing paper…',pdf?'Checking the manuscript and matching PDF.':'Checking this file on your computer.');
    request('import',body,{'X-Filename':encodeURIComponent(source.name),'X-Size':String(source.size)},upload.signal);
  }
  files.onchange=()=>importFiles([...files.files]);
  for(const type of ['dragover','drop'])addEventListener(type,e=>{
    if(!e.dataTransfer?.types.includes('Files'))return;
    e.preventDefault();
    if(type==='drop')importFiles([...e.dataTransfer.files]);
    else e.dataTransfer.dropEffect=canImport()?'copy':'none';
  });
  async function request(route,body,extra={},signal,token,op,position){
    try{
      const result=await fetch(route,{method:'POST',body,headers:{'X-Paper-Logic':'1',...extra},redirect:'error',cache:'no-store',signal});
      if(!result.ok)throw Error();
      if(signal){
        const event=await result.json();
        if(signal.aborted)return;
        upload=null;loading(false);
        return window.receive(event);
      }
      const stream=result.body.getReader(),decoder=new TextDecoder();
      let pending='';
      while(true){
        const {done,value}=await stream.read();
        if(done)break;
        const lines=(pending+decoder.decode(value,{stream:true})).split('\n');
        pending=lines.pop();
        for(const line of lines){
          const event=JSON.parse(line);
          if(op==='choose'&&event.state){
            if(event.state!=='configured')return folderState(event.message||'Choose a writable folder.');
            picker.close('chosen');
          }
          if(event.state==='reader'){
            if(!/^http:\/\/127\.0\.0\.1:\d+\/read\/[\w-]+$/.test(event.url))throw Error();
            if(position&&document.readyState!=='complete')await new Promise(resolve=>addEventListener('load',resolve,{once:true}));
            const jobLink=op==='visit'&&work?.active?'during-analysis/':'';
            // Both destinations stay on the trusted library origin. No
            // library URL, collection, or search text is sent to a paper.
            const shelf=cfg?.libraryTools&&!landing&&!position;
            if(shelf&&!history.state?.shelf){
              history.replaceState({paperHome:true},'');
              history.pushState({shelf:true},'');
            }
            location.assign(event.url+'?library=1#from-library/'+(shelf?'shelf/':'')+jobLink+(position||event.fragment||''));return;
          }
          if(position&&event.state==='error')await window.localLibrary.postMessage({op:'library'});
          if(event.state==='verify')get('inspect').dataset.file=event.file;
          if(event.activity)job=event.activity.id;
          window.receive(event);
        }
      }
    }catch{
      if(signal?.aborted)return;
      if(op==='printed')return window.receive({state:'printed',token});
      if(op==='observe')return window.receive({state:'observed',observe:token});
      if(signal)upload=null;
      if(op==='cancel'){
        if(busy&&job===extra['X-Paper-Job']){
          get('cancel').disabled=false;
          get('progressNote').textContent='Could not confirm cancellation. Try again.';
          get('cancel').focus();
        }
        return;
      }
      const command=document.documentElement.dataset.reopen;
      const help=command?'Run '+command+' to reopen it.':'Use your original launch command to reopen it.';
      if(op==='choose')return folderState('The local library is offline. '+help);
      window.receive({state:token?'noteMatches':op==='preference'?'preference':'error',token,message:'The local library is offline. '+help});
    }
  }
  // A second launch should reuse a live reading tab, but open one after
  // the last tab closes. Only a tab ID and its open state leave this page.
  const tab=crypto.randomUUID();
  let pulse;
  const visit=(open=true)=>fetch('presence',{method:'POST',keepalive:!open,redirect:'error',
    headers:{'X-Paper-Logic':'1','Content-Type':'application/json'},
    body:JSON.stringify({tab,open})}).catch(()=>{});
  addEventListener('pageshow',e=>{
    visit();clearInterval(pulse);pulse=setInterval(visit,60000);
    if(e.persisted)window.returnToLibrary(history.state?.paperHome?'home':null);
  });
  addEventListener('popstate',e=>{
    if(e.state?.paperHome&&!landing)goHome();
    else if(e.state?.shelf&&landing)goHome(false);
  });
  addEventListener('pagehide',()=>{clearInterval(pulse);visit(false)});
  return {async postMessage(command){
    let position;
    if(command.op==='library'&&saved){
      command={op:'read',saved:saved[1]};position=saved[2];saved=null;
    }
    switch(command.op){
      case 'showFolder':
        try{await navigator.clipboard.writeText(get('folderpath').textContent);
          folder.firstChild.data='Copied ';setTimeout(()=>folder.firstChild.data='Copy folder path ',1600);
        }catch{settings()}
        return;
      case 'chooseFolder':if(!cfg?.preview)chooseLibrary();return;
      case 'chooseFile':if(canImport()){if(cfg.preview){files.accept='.html,.paperlogic';files.multiple=false}files.value='';files.click()}return;
      case 'cancel':
        if(!upload)break;
        upload.abort();upload=null;
        return window.receive({state:'cancelled',upload:true});
      case 'inspect':if(!cfg?.preview)window.open(get('inspect').dataset.file,'_blank','noopener,noreferrer');return;
      case 'guide':
        if(cfg?.preview)return;
        window.open(command.agent==='claude'?'https://code.claude.com/docs/en/setup':'https://developers.openai.com/codex/cli/','_blank','noopener,noreferrer');
        return;
    }
    const headers={'Content-Type':'application/json'};
    if(command.op==='read')job=crypto.randomUUID();
    if(command.op==='read'||command.op==='cancel')headers['X-Paper-Job']=job;
    await request('request',JSON.stringify(command),headers,null,command.observe??command.token,command.observe?'observe':command.op,position);
  }};
})();
