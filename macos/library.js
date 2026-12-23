'use strict';
const $=id=>document.getElementById(id);
const bridge=window.localLibrary||window.webkit.messageHandlers.library;
const send=(op,fields={})=>bridge.postMessage({...fields,op});
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n};
const labels={codex:'Codex',claude:'Claude Code'};
const auth={connected:'Signed in with your plan',signedOut:'Sign in through the CLI',missing:'CLI not found',other:'Check the billing method',unknown:'Could not verify sign-in'};
let cfg,accounts={},agent='codex',busy=false,selection=null,sorted=false;
let models={},model='',saving=false;
try{
  if(localStorage.getItem('provider')==='claude')agent='claude';
  $('public').checked=localStorage.getItem('arxiv')!=='off';
}catch{}
const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const count=(n,name)=>n+' '+name+(n===1?'':'s');
function error(text=''){
  const node=$('preferences').open?$('accountNote'):$('error');
  node.hidden=!text;node.textContent=text;
  if(text)node.scrollIntoView({block:'nearest'});
}
function settings(){
  $('accountNote').hidden=true;
  if(!$('preferences').open)$('preferences').showModal();
  refresh();
}
function refresh(){
  if(saving)return;
  $('checking').textContent='Checking local CLIs…';
  $('refresh').disabled=true;
  send('accounts');
}
function drawModels(){
  const active=agent==='codex'&&accounts.codex==='connected';
  const missing=!!model&&!Object.hasOwn(models,model);
  const empty=!Object.keys(models).length;
  for(const id of ['model','runModel']){
    const pick=$(id);
    pick.parentElement.hidden=!active||(id==='runModel'&&!selection?.analyze);
    pick.replaceChildren(new Option('Codex default',''));
    for(const [value,name] of Object.entries(models))pick.add(new Option(name,value));
    if(missing){
      const unavailable=new Option(model+' (unavailable)',model);
      unavailable.disabled=true;pick.add(unavailable);
    }
    pick.value=model;
    pick.disabled=saving||(empty&&!missing);
  }
  $('modelHelp').hidden=!active;
  $('modelHelp').textContent=missing?'Choose an available model or switch to Codex default.':
    empty?'This CLI did not return a model list. Update Codex to choose a specific model.':
    'Used for new analyses and reader questions. Saved readings stay as they are.';
  $('analyse').disabled=!!selection?.analyze&&(saving||!accounts[agent]||(active&&missing));
  $('switch').textContent=labels[agent]+' settings';
}
for(const id of ['model','runModel'])$(id).onchange=e=>{
  error();saving=true;
  for(const el of [$('model'),$('runModel'),$('refresh'),$('analyse')])el.disabled=true;
  $('checking').textContent='Saving model…';
  send('model',{model:e.target.value});
};
function drawAccounts(){
  const available=accounts[agent]==='connected';
  drawModels();
  $('notice').textContent='Saved papers open without signing in. New analyses send paper text to '+labels[agent]+' and use your plan.';
  $('service').textContent=available&&agent==='codex'&&model?models[model]||'Check model':
    accounts[agent]?labels[agent]+(available?'':' setup'):'Checking accounts';
  $('light').classList.toggle('ok',available);
  $('accounts').replaceChildren();
  for(const [key,name] of Object.entries(labels)){
    const status=accounts[key],line=el('label'),radio=el('input'),meta=el('div');
    radio.type='radio';radio.name='provider';radio.checked=agent===key;
    radio.onchange=()=>{agent=key;try{localStorage.setItem('provider',key)}catch{}drawAccounts()};
    meta.append(el('strong','',name),el('span','',auth[status]||'Checking…'));
    line.append(radio,meta);
    if(status&&status!=='connected'){
      const button=el('button',agent===key?'':'plain',status==='signedOut'?'Sign in via CLI':'Setup guide');
      button.onclick=e=>{
        e.preventDefault();agent=key;
        if(status==='signedOut'){
          $('checking').textContent='Complete sign-in in your browser.';
          button.disabled=true;send('login',{agent:key});
        }else send('guide',{agent:key});
      };
      line.append(button);
    }
    $('accounts').append(line);
  }
}
function row(parent,title,detail,action,date,icon='page'){
  const button=el('button','row'),body=el('div','fill');
  body.append(el('strong','',title),el('span','meta',detail));
  button.append(el('i','ph ph-'+icon),body);
  if(date)button.append(el('span','date',new Date(date).toLocaleDateString('en',{month:'short',day:'numeric',year:'numeric'})));
  button.append(el('i','ph ph-next'));button.onclick=action;
  parent.append(button);
}
function render(){
  if(!cfg||cfg.state!=='configured')return;
  const query=normalize($('title').value);
  const matches=cfg.items.filter(x=>normalize(x.title+' '+x.key.split('/').pop()).includes(query));
  if(sorted)matches.sort((a,b)=>a.title.localeCompare(b.title));
  $('papers').replaceChildren();
  $('shelf').textContent=query?'In this library':'Saved papers';
  $('total').textContent=matches.length||'';
  $('sort').hidden=matches.length<2;
  $('empty').hidden=cfg.items.length>0||!!query;
  $('demo').hidden=!!query||cfg.items.some(x=>x.title==='Inside MoCA4D'&&x.ready);
  $('submit').disabled=busy||!$('title').value.trim();
  const saved=matches.filter(x=>x.ready&&[x.title,x.key.split('/').pop()].some(t=>normalize(t)===query));
  $('submit').firstChild.data=saved.length===1?'Open saved paper ':'Find paper ';
  if(!matches.length&&query)$('papers').append(el('p','', $('public').checked?'No match here. Choose Find paper to search arXiv.':'No matching title in this folder.'));
  for(const x of matches){
    row($('papers'),x.title,x.ready?(x.notes===null?'Check notebook':x.notes?count(x.notes,'note'):'Saved reading'):'Resume analysis',
        ()=>read({key:x.key,id:x.id}),x.modified,x.ready?'page':'play');
  }
}
function select(file,title='',draft=null,arxiv=''){
  selection=draft?{key:draft.key,id:draft.id,analyze:draft.id}:file?{file,title,arxiv}:null;
  drawModels();
  $('selection').hidden=!selection;
  $('compose').hidden=!!selection;
  $('switch').hidden=!draft;
  $('inspect').hidden=!arxiv;
  $('choices').hidden=true;
  $('list').hidden=!!selection;
  if(draft){
    $('filename').textContent=draft.title;
    $('filehint').textContent=(draft.arxiv?'arXiv '+draft.arxiv+'. ':'')+count(draft.paragraphs,'paragraph')+
      (draft.steps>1?' in '+draft.steps+' stages. One request per stage':'. One request')+
      ', plus one retry if validation fails.'+
      (draft.resume?' Completed stages from the same provider and model will be reused.':'')+
      (draft.pdf?' PDF extraction can miss formulas or split paragraphs.':'');
    $('analyse').textContent=draft.resume?'Resume analysis':'Analyze paper';
  }else if(file){
    const name=file.split('/').pop();
    $('filename').textContent=title||name;
    $('filehint').textContent=title?'Check the title and authors on the first page of arXiv '+arxiv+' before using this PDF.':'A matching reading will reopen with its notes. You can review a new paper before analysis.';
    $('analyse').textContent=/\.(html|paperlogic)$/i.test(name)?'Open reading':title?'Use this PDF':'Check file';
  }
}
function loading(on){
  busy=on;
  $('progress').hidden=!on;
  for(const id of ['compose','selection','list','settings','folder','choices']){
    $(id).inert=on;
  }
  $('cancel').disabled=false;
  render();
}
function read(fields){
  if(busy)return;
  error();
  $('choices').hidden=true;$('list').hidden=true;
  $('phase').textContent='Opening paper…';
  $('bar').removeAttribute('value');
  $('progressNote').textContent='Looking for this edition in your library.';
  loading(true);
  send('read',{...fields,agent,...(fields.analyze&&agent==='codex'?{model}:{})});
}
function configure(data){
  cfg=data;
  const ok=cfg.state==='configured',lost=cfg.state==='unavailable';
  $('setup').hidden=ok;$('library').hidden=!ok;$('settings').hidden=!ok;
  if(!ok){
    $('path').textContent=cfg.suggested||cfg.folder;
    if(lost){
      $('welcome').textContent='Your library is offline';
      $('intro').textContent='Reconnect the folder below to restore your papers and notes, or choose another library.';
      $('default').textContent='Try again';
    }
    return;
  }
  $('folderpath').textContent=cfg.folder;
  $('title').value='';
  select(null);render();
  drawAccounts();
  if(!Object.keys(accounts).length)refresh();
}
function receive(data){
  if(data.event==='progress'){
    $('phase').textContent=data.label;
    if(data.count>1){
      $('bar').value=(data.step-1)/data.count;
      $('progressNote').textContent='Stage '+data.step+' of '+data.count+'. Completed sections are saved on this Mac.';
    }else if(data.step){
      $('progressNote').textContent='Using '+labels[agent]+'. This may take several minutes for a long paper.';
    }
    return;
  }
  if(data.event==='file'){
    if(!busy){
      if($('preferences').open)$('preferences').close();
      $('title').value='';select(null);
      read({file:data.file});
    }
    return;
  }
  if(data.state==='model'){
    saving=false;$('checking').textContent='';$('refresh').disabled=false;
    if(data.message)error(data.message);
    else{models=data.models;model=data.model}
    drawAccounts();return;
  }
  if(data.state==='accounts'||data.state==='account'){
    $('refresh').disabled=false;$('checking').textContent='';
    if(data.providers){
      accounts=data.providers;
      if(!saving){models=data.models||{};model=data.model||''}
      if(!selection&&!busy&&accounts[agent]!=='connected'&&!$('preferences').open)
        agent=Object.keys(accounts).find(k=>accounts[k]==='connected')||agent;
    }else{
      accounts[data.agent]=data.connection;
      if(data.connection==='connected')refresh();
      if(data.connection!=='connected'){
        loading(false);$('list').hidden=!!selection;
        if(!$('preferences').open)$('preferences').showModal();
        error(data.connection==='signedOut'?'Complete sign-in through the provider CLI. If the browser does not open, run '+(data.agent==='claude'?'claude auth login':'codex login')+' in Terminal, then check again.':
          data.connection==='other'?'This CLI uses a different billing method. Choose a subscription account in the CLI before continuing.':'Connect an installed CLI to analyze this paper.');
      }
    }
    drawAccounts();
    return;
  }
  loading(false);$('list').hidden=!!selection;
  if(data.state==='configured'||data.state==='unavailable'||data.state==='setup'){
    error();configure(data);
    const saved=data.reopen&&data.items?.find(x=>x.ready&&x.id===data.reopen);
    if(saved)read({key:saved.key,id:saved.id,recover:true});
  }else if(data.state==='choose'){
    $('candidates').replaceChildren();$('choices').hidden=!data.candidates.length;
    if(!data.candidates.length){error('No matching public full text found. Check the title or choose a local PDF.');return}
    $('list').hidden=true;
    for(const x of data.candidates){
      row($('candidates'),x.title,x.detail||[...(x.authors||[]),x.year,x.arxiv].filter(Boolean).join(' / '),
          ()=>read(x.arxiv?{title:x.title,arxiv:x.arxiv,public:true}:x));
    }
  }else if(data.state==='confirm'){
    select('',data.title,data);
    if(!cfg.items.some(x=>x.id===data.id))cfg.items.unshift({...data,ready:false,modified:Date.now()});
    render();
  }else if(data.state==='verify'){
    select(data.file,data.title,null,data.arxiv);
  }else if(data.state==='cancelled'){
    error('Analysis stopped. You can resume using the same paper.');
  }else if(data.state==='error')error(data.message);
}
window.receive=receive;
window.returnToLibrary=()=>{loading(false);error();send('library');refresh()};
$('default').onclick=()=>cfg.state==='unavailable'?send('library'):send('useDefault');
$('change').onclick=$('elsewhere').onclick=()=>{$('preferences').close();send('chooseFolder')};
$('file').onclick=$('replace').onclick=()=>send('chooseFile');
$('unselect').onclick=()=>{select(null);error();render()};
$('analyse').onclick=()=>read(selection);
$('inspect').onclick=()=>send('inspect');
$('folder').onclick=()=>send('showFolder');
$('switch').onclick=$('provider').onclick=$('settings').onclick=settings;
$('close').onclick=()=>$('preferences').close();
$('refresh').onclick=refresh;
$('sort').onclick=()=>{sorted=!sorted;$('sort').firstChild.data=sorted?'A to Z ':'Recent first ';render()};
$('cancel').onclick=()=>{$('cancel').disabled=true;send('cancel')};
$('demo').onclick=()=>read({demo:true});
$('title').oninput=$('public').onchange=()=>{error();$('choices').hidden=true;$('list').hidden=false;render()};
$('public').addEventListener('change',()=>{try{localStorage.setItem('arxiv',$('public').checked?'on':'off')}catch{}});
$('compose').onsubmit=e=>{
  e.preventDefault();
  if(!$('submit').disabled)read({title:$('title').value.trim(),public:$('public').checked});
};
send('library');
