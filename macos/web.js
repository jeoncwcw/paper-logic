// The browser uses the same library as the Mac app. Only this local page has the request URL.
'use strict';
window.localLibrary=(()=>{
  const get=id=>document.getElementById(id);
  const folder=get('folder');
  folder.firstChild.data='Copy folder path ';
  get('file').title='PDF, single .tex file, Overleaf ZIP or report. Select a matching PDF as a second file to include its pages on Mac.';
  const files=document.createElement('input');
  files.type='file';files.multiple=true;files.accept='.pdf,.tex,.zip,.html,.paperlogic';
  files.onchange=()=>{
    const input=[...files.files];
    if(!input.length)return;
    const source=input.find(f=>/\.(tex|zip)$/i.test(f.name))||input[0];
    const pdf=input.find(f=>f!==source);
    if(pdf&&(input.length!==2||!/\.(tex|zip)$/i.test(source.name)||!/\.(pdf)$/i.test(pdf.name)||
       pdf.name.slice(0,-4)!==source.name.slice(0,-4))){
      return error('Select one manuscript, optionally with a PDF of the same name.');
    }
    const body=pdf?new Blob([source,pdf]):source;
    if(body.size>100*1024*1024)return error('Choose files totaling up to 100 MiB.');
    request('import',body,{'X-Filename':encodeURIComponent(source.name),'X-Size':String(source.size)});
  };
  async function request(route,body,extra={}){
    try{
      const result=await fetch(route,{method:'POST',body,headers:{'X-Paper-Logic':'1',...extra},redirect:'error',cache:'no-store'});
      if(!result.ok)throw Error();
      const stream=result.body.getReader(),decoder=new TextDecoder();
      let pending='';
      while(true){
        const {done,value}=await stream.read();
        if(done)break;
        const lines=(pending+decoder.decode(value,{stream:true})).split('\n');
        pending=lines.pop();
        for(const line of lines){
          const event=JSON.parse(line);
          if(event.state==='reader'){
            if(!/^http:\/\/127\.0\.0\.1:\d+\/read\/[\w-]+$/.test(event.url))throw Error();
            location.assign(event.url+'?library=1');return;
          }
          if(event.state==='verify')get('inspect').dataset.file=event.file;
          window.receive(event);
        }
      }
    }catch{
      window.receive({state:'error',message:'The local library is offline. Run python3 reader.py to reopen it.'});
    }
  }
  addEventListener('pageshow',e=>{if(e.persisted)window.returnToLibrary()});
  return {async postMessage(command){
    switch(command.op){
      case 'showFolder':
        try{await navigator.clipboard.writeText(get('folderpath').textContent);
          folder.firstChild.data='Copied ';setTimeout(()=>folder.firstChild.data='Copy folder path ',1600);
        }catch{settings()}
        return;
      case 'chooseFolder':{
        const place=prompt('Enter the full path for your papers and notes.',get('folderpath').textContent||get('path').textContent);
        if(!place?.trim())return;
        command={op:'choose',folder:place.trim()};break;
      }
      case 'chooseFile':files.value='';files.click();return;
      case 'inspect':window.open(get('inspect').dataset.file,'_blank','noopener,noreferrer');return;
      case 'guide':
        window.open(command.agent==='claude'?'https://code.claude.com/docs/en/setup':'https://developers.openai.com/codex/cli/','_blank','noopener,noreferrer');
        return;
    }
    await request('request',JSON.stringify(command),{'Content-Type':'application/json'});
  }};
})();
