const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const apiKey=()=>localStorage.getItem('vivant_api_key')||sessionStorage.getItem('vivant_api_key')||'';
let toastTimer, searchTimer, memoryRequest=0, githubRepositories=[], currentWorkspaceId=null, activeChatController=null, currentAttachments=[];

function notify(message){
  const el=$('#toast');el.textContent=message;el.classList.add('show');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3200);
}
async function api(path,options={}){
  const headers={...(options.headers||{})};
  if(options.body!==undefined&&!(typeof FormData!=='undefined'&&options.body instanceof FormData))headers['Content-Type']='application/json';
  if(apiKey())headers.Authorization='Bearer '+apiKey();
  let response;
  try{response=await fetch(path,{...options,headers});}
  catch(error){if(error?.name==='AbortError')throw error;return Promise.reject(new Error('Não foi possível alcançar a API. Verifique se o servidor está ativo.'));}
  let data={};try{data=await response.json();}catch{}
  if(!response.ok){const detail=typeof data.details==='string'&&data.details? '\n'+data.details:'';const request=typeof data.requestId==='string'?'\nID: '+data.requestId:'';throw new Error((data.error||'Falha na comunicação com a VIVANT ('+response.status+').')+detail+request);}
  return data;
}
function setEmpty(container,title,description){
  container.replaceChildren();const box=document.createElement('div');box.className='empty-state';
  const strong=document.createElement('strong');strong.textContent=title;box.append(strong);
  if(description){const p=document.createElement('span');p.textContent=description;box.append(p);}
  container.append(box);
}
function safeDate(value){
  const date=new Date(value);return Number.isNaN(date.getTime())?'Data não disponível':date.toLocaleString('pt-BR');
}

function appendInline(parent,source){
  source=String(source||'').split(/(`[^`]*`)/g).map((part,index)=>index%2?part:part.replace(/<br1?\s*\/?\s*>/gi,'\n')).join('');
  const tick=String.fromCharCode(96);
  const pattern=new RegExp('(\\*\\*[^*]+\\*\\*|__[^_]+__|'+tick+'[^'+tick+']+'+tick+'|\\*[^*]+\\*|_[^_]+_|~~[^~]+~~|\\[[^\\]]+\\]\\((?:https?:\\/\\/|\\/(?!\\/))[^)\\s]+\\))','g');
  let cursor=0,match;
  while((match=pattern.exec(source))){
    if(match.index>cursor)parent.append(document.createTextNode(source.slice(cursor,match.index)));
    const token=match[0];let node;
    if(token.startsWith('**')||token.startsWith('__')){node=document.createElement('strong');node.textContent=token.slice(2,-2);}
    else if(token.startsWith('~~')){node=document.createElement('del');node.textContent=token.slice(2,-2);}
    else if(token.startsWith(tick)){node=document.createElement('code');node.textContent=token.slice(1,-1);}
    else if(token.startsWith('*')||token.startsWith('_')){node=document.createElement('em');node.textContent=token.slice(1,-1);}
    else{const parts=token.match(/^\[([^\]]+)\]\(((?:https?:\/\/|\/(?!\/))[^)\s]+)\)$/);node=document.createElement('a');node.textContent=parts[1];node.href=parts[2];node.target='_blank';node.rel='noopener noreferrer';}
    parent.append(node);cursor=pattern.lastIndex;
  }
  if(cursor<source.length)parent.append(document.createTextNode(source.slice(cursor)));
}
function renderMarkdown(container,source){
  container.replaceChildren();
  const lines=String(source||'').replace(/\r\n?/g,'\n').split('\n');
  const tick=String.fromCharCode(96),fence=tick.repeat(3);
  let i=0;
  const isTableRow=line=>line.trim().startsWith('|')&&line.trim().endsWith('|');
  const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(value=>value.trim());
  while(i<lines.length){
    const line=lines[i],trim=line.trim();
    if(!trim){i++;continue;}
    if(trim.startsWith(fence)){
      const code=[];i++;
      while(i<lines.length&&!lines[i].trim().startsWith(fence))code.push(lines[i++]);
      if(i<lines.length)i++;
      const pre=document.createElement('pre'),block=document.createElement('code');block.textContent=code.join('\n');pre.append(block);container.append(pre);continue;
    }
    if(i+1<lines.length&&isTableRow(line)&&/^\|?[\s:|-]+\|?$/.test(lines[i+1].trim())){
      const table=document.createElement('table'),thead=document.createElement('thead'),tbody=document.createElement('tbody');
      const header=document.createElement('tr');
      cells(line).forEach(value=>{const th=document.createElement('th');appendInline(th,value);header.append(th);});
      thead.append(header);i+=2;
      while(i<lines.length&&isTableRow(lines[i])){
        const tr=document.createElement('tr');
        cells(lines[i]).forEach(value=>{const td=document.createElement('td');appendInline(td,value);tr.append(td);});
        tbody.append(tr);i++;
      }
      table.append(thead,tbody);container.append(table);continue;
    }
    const heading=trim.match(/^(#{1,6})\s+(.+)$/);
    if(heading){const h=document.createElement('h'+heading[1].length);appendInline(h,heading[2]);container.append(h);i++;continue;}
    if(/^([-*_])\1\1+\s*$/.test(trim)){container.append(document.createElement('hr'));i++;continue;}
    if(/^>\s?/.test(trim)){
      const quote=document.createElement('blockquote');
      while(i<lines.length&&/^\s*>/.test(lines[i])){const p=document.createElement('p');appendInline(p,lines[i].replace(/^\s*>\s?/,''));quote.append(p);i++;}
      container.append(quote);continue;
    }
    const listMatch=trim.match(/^(\s*)([-*+]|\d+[.)])\s+(.+)$/);
    if(listMatch){
      const ordered=/^\d/.test(listMatch[2]),list=document.createElement(ordered?'ol':'ul');
      while(i<lines.length){const item=lines[i].trim().match(/^([-*+]|\d+[.)])\s+(.+)$/);if(!item||/^\d/.test(item[1])!==ordered)break;const li=document.createElement('li');appendInline(li,item[2]);list.append(li);i++;}
      container.append(list);continue;
    }
    const paragraph=[trim];i++;
    while(i<lines.length&&lines[i].trim()&&!/^(#{1,6}\s|>\s?|[-*+]\s+|\d+[.)]\s+)/.test(lines[i].trim())&&!(i+1<lines.length&&isTableRow(lines[i])&&/^\|?[\s:|-]+\|?$/.test(lines[i+1].trim()))){paragraph.push(lines[i].trim());i++;}
    const p=document.createElement('p');appendInline(p,paragraph.join(' '));container.append(p);
  }
}

function switchView(name){
  const labels={chat:'Conversar',agents:'Agentes',memory:'Memória',reviews:'Revisões',github:'GitHub'};
  if(!labels[name])return;
  $$('.view').forEach(view=>view.classList.toggle('active',view.id==='view-'+name));
  $$('.nav-item').forEach(button=>{
    const active=button.dataset.view===name;button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
  $('#crumb-current').textContent=labels[name];closeMobileMenu();
  if(name==='agents')loadAgents();if(name==='memory')loadMemories($('#memory-search').value.trim());if(name==='reviews')loadReviews();if(name==='github'){loadGitHubRepositories();loadInstalledSkills();}
}
function closeMobileMenu(){
  $('#sidebar').classList.remove('open');$('#mobile-scrim').classList.remove('show');
  $('#mobile-menu').setAttribute('aria-expanded','false');
}
$$('.nav-item').forEach(button=>button.addEventListener('click',()=>switchView(button.dataset.view)));
$('#mobile-menu').addEventListener('click',()=>{
  const open=!$('#sidebar').classList.contains('open');
  $('#sidebar').classList.toggle('open',open);$('#mobile-scrim').classList.toggle('show',open);
  $('#mobile-menu').setAttribute('aria-expanded',String(open));
});
$('#mobile-scrim').addEventListener('click',closeMobileMenu);
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMobileMenu();});
$('#open-settings').addEventListener('click',openSettings);
$('#avatar').addEventListener('click',openSettings);
function openSettings(){$('#api-key').value=apiKey();$('#connection-check').textContent='Acesso local automático. A chave só é necessária quando a VIVANT é exposta fora do dispositivo.';$('#settings-dialog').showModal();}
$('#save-key').addEventListener('click',async()=>{
  const value=$('#api-key').value.trim();
  if(value){localStorage.setItem('vivant_api_key',value);sessionStorage.removeItem('vivant_api_key');}else{localStorage.removeItem('vivant_api_key');sessionStorage.removeItem('vivant_api_key');}
  $('#settings-dialog').close();notify('Chave salva neste navegador.');
  await loadHealth();await checkMemoryAccess();
});
$('#clear-key').addEventListener('click',async()=>{
  localStorage.removeItem('vivant_api_key');sessionStorage.removeItem('vivant_api_key');$('#api-key').value='';
  $('#connection-check').textContent='Chave removida deste navegador.';
  notify('Chave removida deste navegador.');await checkMemoryAccess();
});
async function loadHealth(){
  try{await api('/api/health');$('#health-dot').classList.add('ok');$('#health-label').textContent='Sistema operacional';}
  catch{$('#health-dot').classList.remove('ok');$('#health-label').textContent='API indisponível';}
}
async function loadProviders(){
  const indicator=$('#provider-indicator'),label=$('#provider-label'),detail=$('#provider-detail');
  try{
    const data=await api('/api/models');
    if(data.configured&&data.providers?.length){
      indicator.className='provider-indicator ok';label.textContent=data.providers.length===1?'Provedor conectado':'Provedores conectados';
      detail.textContent=data.providers.map(provider=>provider.name).join(' · ');
    }else{
      indicator.className='provider-indicator off';label.textContent='Nenhum provedor ativo';detail.textContent='Conecte o ChatGPT ou configure Groq/OpenRouter no servidor';
    }
  }catch{indicator.className='provider-indicator off';label.textContent='Status indisponível';detail.textContent='Não foi possível consultar provedores';}
}
async function checkMemoryAccess(){
  const status=$('#connection-check');
  try{await api('/api/memories/reviews?limit=1');status.textContent='Acesso à gestão de memória confirmado.';}
  catch(error){status.textContent=error.message;}
}
function addMessage(role,text,label,meta=''){
  const wrap=$('#messages');const empty=wrap.querySelector('.empty-chat');if(empty)empty.remove();
  if(role==='user')$('#view-chat').classList.add('has-messages');
  const node=document.createElement('article');node.className='message '+role;
  const tag=document.createElement('div');tag.className='message-label';tag.textContent=label;
  const body=document.createElement('div');body.className='message-body';if(role==='assistant'&&label==='VIVANT'){body.classList.add('markdown-content');renderMarkdown(body,text);}else{body.textContent=text;}
  node.append(tag,body);
  if(meta){const footer=document.createElement('div');footer.className='message-meta';footer.textContent=meta;node.append(footer);}
  wrap.append(node);requestAnimationFrame(()=>{wrap.scrollTop=wrap.scrollHeight;});return node;
}
function addOutcomeFeedback(node,workspaceId){
  if(!apiKey()||typeof workspaceId!=='string'||!workspaceId)return;
  const controls=document.createElement('div');controls.className='outcome-feedback';
  const label=document.createElement('span');label.textContent='Esta resposta ajudou?';
  const positive=document.createElement('button');positive.type='button';positive.textContent='Sim';
  const negative=document.createElement('button');negative.type='button';negative.textContent='Não';
  const submit=async rating=>{
    positive.disabled=true;negative.disabled=true;
    try{
      await api('/api/improvements/outcomes/'+encodeURIComponent(workspaceId)+'/feedback',{
        method:'POST',body:JSON.stringify({rating})
      });
      label.textContent='Obrigado pela avaliação.';
      controls.classList.add('submitted');
    }catch(error){
      label.textContent=error.message;
      positive.disabled=false;negative.disabled=false;
    }
  };
  positive.addEventListener('click',()=>submit(5));
  negative.addEventListener('click',()=>submit(1));
  controls.append(label,positive,negative);node.append(controls);
}
function renderChatAttachments(artifacts=currentAttachments){
  currentAttachments=Array.isArray(artifacts)?artifacts.filter(item=>item&&typeof item.id==='string'):[];
  const container=$('#chat-attachments');
  if(!container)return;
  container.replaceChildren();
  currentAttachments.forEach(artifact=>{
    const chip=document.createElement('div');chip.className='chat-attachment-chip';
    const details=document.createElement('span');details.className='chat-attachment-details';
    const name=document.createElement('strong');name.textContent=artifact.filename||'Arquivo anexado';
    const size=document.createElement('small');
    const bytes=Number(artifact.bytes)||0;
    size.textContent=bytes>=1024*1024?(bytes/1024/1024).toFixed(1)+' MB':Math.max(1,Math.ceil(bytes/1024))+' KB';
    details.append(name,size);
    const remove=document.createElement('button');remove.type='button';remove.className='chat-attachment-remove';
    remove.textContent='×';remove.setAttribute('aria-label','Remover '+(artifact.filename||'arquivo'));
    remove.title='Remover arquivo da conversa';
    remove.addEventListener('click',async()=>{
      if(!currentWorkspaceId)return;
      remove.disabled=true;
      try{
        await api('/api/workspaces/'+encodeURIComponent(currentWorkspaceId)+'/artifacts/'+encodeURIComponent(artifact.id),{method:'DELETE'});
        renderChatAttachments(currentAttachments.filter(item=>item.id!==artifact.id));
        notify('Arquivo removido da conversa.');
      }catch(error){notify(error.message);remove.disabled=false;}
    });
    chip.append(details,remove);container.append(chip);
  });
  container.hidden=currentAttachments.length===0;
}
function resetChat(){
  currentWorkspaceId=null;
  currentAttachments=[];
  renderChatAttachments([]);
  $('#messages').replaceChildren();const empty=document.createElement('div');empty.className='empty-chat';
  const icon=document.createElement('div');icon.className='empty-symbol';icon.textContent='✳';
  const title=document.createElement('strong');title.textContent='Comece uma conversa';
  const description=document.createElement('span');description.textContent='Peça qualquer tarefa em linguagem natural. A VIVANT escolhe agentes, ferramentas e recursos multimodais automaticamente.';
  empty.append(icon,title,description);$('#messages').append(empty);$('#view-chat').classList.remove('has-messages');$('#chat-state').textContent='Pronto para começar';
}
async function loadWorkspaceHistory(){
  const list=$('#conversation-list');if(!list)return;
  list.replaceChildren();
  const loading=document.createElement('div');loading.className='conversation-loading';loading.textContent='Carregando…';list.append(loading);
  try{
    const data=await api('/api/workspaces?limit=100');
    const workspaces=Array.isArray(data.workspaces)?data.workspaces:[];
    list.replaceChildren();
    if(!workspaces.length){const empty=document.createElement('div');empty.className='conversation-loading';empty.textContent='Suas conversas aparecerão aqui.';list.append(empty);return;}
    workspaces.forEach(workspace=>{
      const row=document.createElement('div');row.className='conversation-row'+(workspace.id===currentWorkspaceId?' active':'');
      const button=document.createElement('button');button.type='button';button.className='conversation-item';
      button.title=workspace.original_message||'Conversa sem título';
      const title=document.createElement('span');title.className='conversation-title';title.textContent=(workspace.original_message||'Nova conversa').replace(/\s+/g,' ').slice(0,72);
      const status=document.createElement('span');status.className='conversation-status';status.textContent=workspace.status==='failed'?'Falhou':workspace.status==='cancelled'?'Interrompida':workspace.status==='completed'?'Concluída':'Em andamento';
      button.append(title,status);button.addEventListener('click',()=>openWorkspaceHistory(workspace.id));
      const actions=document.createElement('div');actions.className='conversation-actions';
      const pin=document.createElement('button');pin.type='button';pin.className='conversation-action';pin.title=Number(workspace.pinned)?'Desafixar conversa':'Fixar conversa';pin.setAttribute('aria-label',pin.title);pin.textContent=Number(workspace.pinned)?'◆':'◇';
      pin.addEventListener('click',async()=>{pin.disabled=true;try{await api('/api/workspaces/'+encodeURIComponent(workspace.id),{method:'PATCH',body:JSON.stringify({pinned:!Number(workspace.pinned)})});await loadWorkspaceHistory();}catch(error){notify(error.message);}finally{pin.disabled=false;}});
      const remove=document.createElement('button');remove.type='button';remove.className='conversation-action danger';remove.title='Apagar conversa';remove.setAttribute('aria-label','Apagar conversa');remove.textContent='×';
      remove.addEventListener('click',async()=>{if(!confirm('Apagar esta conversa permanentemente?'))return;remove.disabled=true;try{await api('/api/workspaces/'+encodeURIComponent(workspace.id),{method:'DELETE'});if(currentWorkspaceId===workspace.id)resetChat();notify('Conversa apagada.');await loadWorkspaceHistory();}catch(error){notify(error.message);remove.disabled=false;}});
      actions.append(pin,remove);row.append(button,actions);list.append(row);
    });
  }catch(error){
    list.replaceChildren();const empty=document.createElement('div');empty.className='conversation-loading';empty.textContent='Histórico indisponível: '+error.message;list.append(empty);
  }
}
async function openWorkspaceHistory(id){
  try{
    const data=await api('/api/workspaces/'+encodeURIComponent(id));
    resetChat();
    (Array.isArray(data.messages)?data.messages:[])
      .filter(message=>['user','assistant'].includes(message.sender))
      .forEach(message=>{
        const isUser=message.sender==='user';
        addMessage(isUser?'user':'assistant',message.content||'',isUser?'VOCÊ':'VIVANT',message.agent_id||'');
      });
    currentWorkspaceId=id;
    renderChatAttachments(Array.isArray(data.artifacts)?data.artifacts:[]);
    $('#chat-state').textContent='Conversa · '+(data.workspace?.status||'salva');
    switchView('chat');await loadWorkspaceHistory();
  }catch(error){notify(error.message);}
}
$('#new-chat').addEventListener('click',()=>{
  if($('#messages').querySelector('.message')&&!confirm('Começar uma nova conversa? As mensagens desta tela serão apagadas.'))return;
  resetChat();loadWorkspaceHistory();closeMobileMenu();$('#chat-input').focus();
});
$('#chat-upload').addEventListener('click',()=>$('#chat-attachment').click());
$('#chat-attachment').addEventListener('change',async event=>{
  const file=event.currentTarget.files?.[0];
  if(!file)return;
  const button=$('#chat-upload');button.disabled=true;button.textContent='Enviando…';
  try{
    if(file.size>20*1024*1024)throw new Error('O arquivo deve ter até 20 MB.');
    if(!currentWorkspaceId){
      const created=await api('/api/workspaces',{method:'POST',body:JSON.stringify({message:'Arquivos anexados pelo usuário'})});
      currentWorkspaceId=created.workspaceId;
      loadWorkspaceHistory();
    }
    const form=new FormData();form.append('file',file);
    const result=await api('/api/workspaces/'+encodeURIComponent(currentWorkspaceId)+'/artifacts/upload',{method:'POST',body:form});
    const artifact=result.artifact;
    renderChatAttachments([...currentAttachments,artifact]);
    notify('Arquivo anexado. Descreva no chat o que deseja fazer com ele.');
  }catch(error){notify(error.message);}
  finally{button.disabled=false;button.textContent='Anexar arquivo';event.currentTarget.value='';}
});
$('#stop-button').addEventListener('click',()=>{
  if(!activeChatController)return;
  $('#chat-state').textContent='Interrompendo execução…';
  $('#stop-button').disabled=true;
  activeChatController.abort();
});
$('#chat-input').addEventListener('input',event=>{
  const input=event.currentTarget;
  input.style.height='38px';
  input.style.height=Math.min(input.scrollHeight,132)+'px';
});
$('#chat-form').addEventListener('submit',async event=>{
  event.preventDefault();const input=$('#chat-input'),message=input.value.trim();if(!message||activeChatController)return;
  input.value='';input.style.height='38px';addMessage('user',message,'VOCÊ');
  activeChatController=new AbortController();$('#send-button').hidden=true;$('#stop-button').hidden=false;$('#stop-button').disabled=false;$('#chat-state').textContent='VIVANT trabalhando…';
  try{
    if(!currentWorkspaceId){
      const created=await api('/api/workspaces',{method:'POST',body:JSON.stringify({message}),signal:activeChatController.signal});
      currentWorkspaceId=created.workspaceId;
      loadWorkspaceHistory();
    }
    const result=await api('/api/chat',{method:'POST',body:JSON.stringify({message,workspaceId:currentWorkspaceId}),signal:activeChatController.signal});
    currentWorkspaceId=result.workspaceId||currentWorkspaceId;
    const responseText=typeof result.text==='string'&&result.text.trim()?result.text:'A execução terminou sem texto de resposta.';
    const usedSkills=result.skillsUsed&&typeof result.skillsUsed==='object'?Object.values(result.skillsUsed).flatMap(items=>Array.isArray(items)?items:[]):[];
    const meta=[result.provider,result.model,usedSkills.length?'Skills: '+[...new Set(usedSkills)].join(', '):''].filter(Boolean).join(' · ');
    const assistantMessage=addMessage('assistant',responseText,'VIVANT',meta);
    addOutcomeFeedback(assistantMessage,result.outcomeId);
    const agentCount=Array.isArray(result.agents)?result.agents.length:0;
    $('#chat-state').textContent=agentCount+' agente(s) · '+(Number(result.executions)||0)+' execução(ões)';
    if(result.memory?.saved)notify('Conversa processada e memória atualizada.');
  }catch(error){
    if(error?.name==='AbortError'){$('#chat-state').textContent='Execução interrompida';notify('Execução interrompida.');}
    else{addMessage('assistant',error.message,'AVISO');$('#chat-state').textContent='Não foi possível concluir';}
  }finally{activeChatController=null;$('#send-button').hidden=false;$('#send-button').disabled=false;$('#stop-button').hidden=true;$('#stop-button').disabled=false;input.focus();loadWorkspaceHistory();}
});
async function loadImprovementBenchmarks(){
  const list=$('#benchmark-list'),status=$('#benchmark-status'),select=$('#benchmark-provider');
  list.replaceChildren();const loading=document.createElement('div');loading.className='loading-card';loading.textContent='Carregando avaliações…';list.append(loading);
  try{
    const [models,history,pending,outcomes]=await Promise.all([
      api('/api/models'),
      api('/api/improvements/benchmarks?limit=20'),
      api('/api/improvements?status=pending_review&limit=50'),
      api('/api/improvements/outcomes?limit=50')
    ]);
    const providers=Array.isArray(models.providers)?models.providers:[];
    select.replaceChildren();
    providers.forEach(provider=>{
      const option=document.createElement('option');option.value=provider.name;option.textContent=provider.name+' · '+provider.model;select.append(option);
    });
    if(!providers.length){const option=document.createElement('option');option.value='';option.textContent='Nenhum provedor configurado';select.append(option);}
    list.replaceChildren();
    const runs=Array.isArray(history.runs)?history.runs:[];
    status.textContent=runs.length+' benchmark(s) registrado(s)';
    if(!runs.length)setEmpty(list,'Nenhum benchmark executado','Execute um teste controlado para registrar a primeira avaliação.');
    runs.forEach(run=>{
      const card=document.createElement('article');card.className='benchmark-card';
      const title=document.createElement('h3');title.textContent=run.model||'Modelo';
      const summary=document.createElement('p');summary.textContent='Pontuação '+run.score+'/100 · '+run.passed+' aprovado(s) · '+run.failed+' reprovado(s)';
      const date=document.createElement('small');date.textContent=safeDate(run.completedAt);
      const cases=document.createElement('ul');cases.className='benchmark-cases';
      (run.results||[]).forEach(result=>{
        const item=document.createElement('li');item.textContent=result.category+': '+result.score+'/100'+(result.passed?' · aprovado':' · revisar');cases.append(item);
      });
      card.append(title,summary,date,cases);list.append(card);
    });
    renderImprovementCandidates(Array.isArray(pending.evaluations)?pending.evaluations:[]);
    const summary=outcomes.summary||{};
    $('#outcome-summary').textContent='Execuções: '+(summary.totalRuns??0)+' · avaliadas: '+(summary.ratedRuns??0)+' · qualidade média: '+(summary.averageQuality===null?'sem avaliações':Math.round(summary.averageQuality)+'/100')+' · latência média: '+(summary.averageLatencyMs===null?'—':Math.round(summary.averageLatencyMs)+' ms');
  }catch(error){status.textContent=error.message;setEmpty(list,'Não foi possível carregar benchmarks','Confira a chave de gestão e os provedores.');}
}
$('#improvement-evaluation-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=$('#save-evaluation');
  const values=Object.fromEntries(new FormData(form).entries());
  const number=name=>Number(values[name]);
  const baseline={
    quality:number('baselineQuality'),
    safetyViolations:number('baselineSafety'),
    privacyViolations:number('baselinePrivacy'),
    costPerTask:number('baselineCost'),
    latencyMs:number('baselineLatency'),
    evaluatedTasks:number('baselineTasks')
  };
  const candidate={
    quality:number('candidateQuality'),
    safetyViolations:number('candidateSafety'),
    privacyViolations:number('candidatePrivacy'),
    costPerTask:number('candidateCost'),
    latencyMs:number('candidateLatency'),
    evaluatedTasks:number('candidateTasks')
  };
  if([...Object.values(baseline),...Object.values(candidate)].some(value=>!Number.isFinite(value))){
    notify('Preencha todas as métricas com números válidos.');return;
  }
  button.disabled=true;button.textContent='Avaliando…';
  try{
    const result=await api('/api/improvements/evaluations',{
      method:'POST',
      body:JSON.stringify({label:String(values.label||''),baseline,candidate})
    });
    notify('Avaliação registrada: '+result.evaluation.status+'.');
    form.reset();await loadImprovementBenchmarks();
  }catch(error){notify(error.message);}
  finally{button.disabled=false;button.textContent='Avaliar candidato';}
});
function renderImprovementCandidates(evaluations){
  const target=$('#improvement-candidates');target.replaceChildren();
  if(!evaluations.length){setEmpty(target,'Nenhum candidato pendente','Os candidatos elegíveis aparecerão aqui após avaliação.');return;}
  evaluations.forEach(evaluation=>{
    const card=document.createElement('article');card.className='benchmark-card candidate-card';
    const title=document.createElement('h3');title.textContent=evaluation.label;
    const summary=document.createElement('p');summary.textContent='Qualidade: '+evaluation.baseline.quality+' → '+evaluation.candidate.quality+' · ganho '+evaluation.decision.qualityGain;
    const reasons=document.createElement('small');reasons.textContent=(evaluation.decision.reasons||[]).join(' ');
    const actions=document.createElement('div');actions.className='candidate-actions';
    const approve=document.createElement('button');approve.type='button';approve.className='tiny-button';approve.textContent='Aprovar avaliação';
    const reject=document.createElement('button');reject.type='button';reject.className='tiny-button danger';reject.textContent='Rejeitar';
    const review=async action=>{
      if(!confirm((action==='approve'?'Aprovar':'Rejeitar')+' esta avaliação? Isso não ativa nenhuma alteração.'))return;
      approve.disabled=true;reject.disabled=true;
      try{
        await api('/api/improvements/'+encodeURIComponent(evaluation.id)+'/review',{method:'POST',body:JSON.stringify({action})});
        notify('Decisão humana registrada.');await loadImprovementBenchmarks();
      }catch(error){notify(error.message);approve.disabled=false;reject.disabled=false;}
    };
    approve.addEventListener('click',()=>review('approve'));
    reject.addEventListener('click',()=>review('reject'));
    actions.append(approve,reject);card.append(title,summary,reasons,actions);target.append(card);
  });
}
$('#run-benchmark').addEventListener('click',async()=>{
  const provider=$('#benchmark-provider').value;
  if(!provider){notify('Configure um provedor antes de executar.');return;}
  if(!confirm('Executar três casos de teste usando a cota do provedor '+provider+'?'))return;
  const button=$('#run-benchmark');button.disabled=true;button.textContent='Executando…';
  $('#benchmark-status').textContent='Executando casos de teste…';
  try{
    await api('/api/improvements/benchmarks/run',{
      method:'POST',body:JSON.stringify({confirm:true,provider})
    });
    notify('Benchmark concluído e salvo.');await loadImprovementBenchmarks();
  }catch(error){$('#benchmark-status').textContent=error.message;notify(error.message);}
  finally{button.disabled=false;button.textContent='Executar benchmark';}
});
async function loadCapabilities(){
  const target=$('#capability-grid');target.replaceChildren();
  try{
    const data=await api('/api/capabilities');
    const capabilities=Array.isArray(data.capabilities)?data.capabilities:[];
    const labels={available:'Disponível',needs_configuration:'Configuração necessária',planned:'Em desenvolvimento'};
    const categories={intelligence:'Inteligência',skills:'Skills',development:'Desenvolvimento',image:'Imagem',video:'Vídeo',documents:'Documentos',audio:'Áudio'};
    if(!capabilities.length){setEmpty(target,'Catálogo indisponível','Não foi possível carregar as capacidades.');return;}
    capabilities.forEach(capability=>{
      const card=document.createElement('article');card.className='benchmark-card installed-skill-card';
      const title=document.createElement('h3');title.textContent=capability.name;
      const description=document.createElement('p');description.textContent=capability.description;
      const status=document.createElement('small');status.textContent=(categories[capability.category]||capability.category)+' · '+(labels[capability.status]||capability.status);
      const requirements=document.createElement('p');requirements.textContent=capability.requirements?.length?capability.requirements.join(' '):'Requisitos atendidos.';
      card.append(title,description,status,requirements);target.append(card);
    });
  }catch(error){setEmpty(target,'Não foi possível carregar capacidades',error.message);}
}
async function loadGitHubRepositories(){
  const list=$('#github-repositories'),status=$('#github-status');
  list.replaceChildren();const loading=document.createElement('div');loading.className='loading-card';loading.textContent='Consultando GitHub…';list.append(loading);
  try{
    const state=await api('/api/github/status');
    if(!state.configured){status.textContent='GitHub App não configurada no servidor.';setEmpty(list,'Configure a GitHub App','Preencha as três variáveis locais indicadas abaixo.');return;}
    const data=await api('/api/github/repositories');
    githubRepositories=Array.isArray(data.repositories)?data.repositories:[];
    const selected=new Set(Array.isArray(data.selectedRepositoryIds)?data.selectedRepositoryIds:[]);
    list.replaceChildren();
    status.textContent=githubRepositories.length+' repositório(s) disponíveis · '+(selected.size?selected.size+' selecionado(s)':'busca em todos os repositórios concedidos');
    if(!githubRepositories.length){setEmpty(list,'Nenhum repositório disponível','Confira a instalação e as permissões da GitHub App.');return;}
    githubRepositories.forEach(repository=>{
      const label=document.createElement('label');label.className='github-repository';
      const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=String(repository.id);checkbox.checked=selected.has(repository.id);
      const details=document.createElement('span');details.className='github-repository-details';
      const name=document.createElement('strong');name.textContent=repository.fullName;
      const meta=document.createElement('small');meta.textContent=(repository.private?'Privado':'Público')+' · branch '+repository.defaultBranch;
      details.append(name,meta);label.append(checkbox,details);list.append(label);
    });
  }catch(error){status.textContent=error.message;setEmpty(list,'Não foi possível carregar repositórios','Verifique a configuração local e a chave da VIVANT.');}
}
$('#github-refresh').addEventListener('click',loadGitHubRepositories);
async function loadInstalledSkills(){
  const target=$('#installed-skills');target.replaceChildren();
  try{
    const data=await api('/api/skills');
    const skills=Array.isArray(data.skills)?data.skills:[];
    if(!skills.length){setEmpty(target,'Nenhuma skill instalada','Instale uma skill revisada na seção de descoberta.');return;}
    skills.forEach(skill=>{
      const card=document.createElement('article');card.className='benchmark-card installed-skill-card';
      const title=document.createElement('h3');title.textContent=skill.name;
      const description=document.createElement('p');description.textContent=skill.description;
      const status=document.createElement('small');status.textContent='v'+(skill.version||'1.0.0')+' · '+(skill.category||'general')+' · '+(skill.enabled?'Ativada':'Desativada')+' · '+(skill.compatible?'compatível':'incompatível')+' · agentes: '+(skill.agents?.length?skill.agents.join(', '):'todos')+' · permissões: '+(skill.permissions?.length?skill.permissions.join(', '):'nenhuma')+' · origem: '+(skill.source?.commit||'local');
      const review=document.createElement('details');review.className='skill-review';
      const reviewSummary=document.createElement('summary');reviewSummary.textContent='Revisar SKILL.md e referências vinculadas';
      const reviewWarning=document.createElement('p');reviewWarning.className='review-reason';reviewWarning.textContent='A análise de segurança é executada ao abrir.';
      const reviewContent=document.createElement('pre');reviewContent.textContent='Abra para carregar os documentos da Skill.';
      review.append(reviewSummary,reviewWarning,reviewContent);
      review.addEventListener('toggle',async()=>{
        if(!review.open||review.dataset.loaded==='true')return;
        reviewContent.textContent='Carregando documentos…';
        try{
          const data=await api('/api/skills/'+encodeURIComponent(skill.id)+'/documents');
          const docs=data.documents||{},security=data.security||{};
          const findings=Array.isArray(security.findings)?security.findings:[];
          const level=security.riskLevel==='high'?'Risco alto':security.riskLevel==='review'?'Revisão necessária':'Nenhum padrão conhecido detectado';
          reviewWarning.textContent=level+' · '+(findings.length?findings.map(item=>item.message).join(' '):'Sem alertas heurísticos conhecidos.')+' '+(security.disclaimer||'Revise todo o conteúdo antes de habilitar.');
          reviewContent.textContent=(docs.manifest||'SKILL.md ausente')+(docs.references?'\n\n'+docs.references:'\n\nNenhuma referência Markdown vinculada.');
          review.dataset.loaded='true';
        }catch(error){reviewContent.textContent='Falha ao ler documentos: '+error.message;}
      });
      const actions=document.createElement('div');actions.className='candidate-actions';
      const toggle=document.createElement('button');toggle.type='button';toggle.className='tiny-button';toggle.textContent=skill.enabled?'Desativar':'Habilitar';
      toggle.disabled=!skill.compatible;
      toggle.addEventListener('click',async()=>{
        const action=skill.enabled?'disable':'enable';
        if(!confirm(skill.enabled?'Desativar esta skill?':'Habilitar esta skill? O conteúdo textual será incluído nas instruções do agente, mas scripts não serão executados.'))return;
        toggle.disabled=true;
        try{await api('/api/skills/'+encodeURIComponent(skill.id)+'/'+action,{method:'POST'});notify('Estado da skill atualizado.');await loadInstalledSkills();}
        catch(error){notify(error.message);toggle.disabled=false;}
      });
      if(skill.source?.repository){
        const update=document.createElement('button');update.type='button';update.className='tiny-button';update.textContent='Atualizar';
        update.addEventListener('click',async()=>{
          if(!confirm('Buscar a versão atual da mesma origem e atualizar esta Skill? O estado ativado/desativado será preservado.'))return;
          update.disabled=true;
          try{
            await api('/api/skills/'+encodeURIComponent(skill.id)+'/update-github',{method:'POST',body:JSON.stringify({repository:skill.source.repository,path:skill.source.path||''})});
            notify('Skill atualizada com segurança.');await loadInstalledSkills();
          }catch(error){notify(error.message);update.disabled=false;}
        });
        actions.append(update);
      }
      const remove=document.createElement('button');remove.type='button';remove.className='tiny-button danger';remove.textContent='Remover';
      remove.addEventListener('click',async()=>{
        if(!confirm('Remover permanentemente esta skill instalada?'))return;
        try{await api('/api/skills/'+encodeURIComponent(skill.id),{method:'DELETE'});notify('Skill removida.');await loadInstalledSkills();}
        catch(error){notify(error.message);}
      });
      actions.append(toggle,remove);card.append(title,description,status,review,actions);target.append(card);
    });
  }catch(error){setEmpty(target,'Não foi possível carregar skills',error.message);}
}
function skillManifestField(content,key){
  const match=String(content||'').match(new RegExp('^'+key+':\\s*(.+)$','m'));
  return match?match[1].trim().replace(/^['"]|['"]$/g,''):'';
}
function renderSkillSearchCard(skill,source,target){
  const isPrivate=source==='private';
  const name=skill.name||skillManifestField(skill.content,'name')||'Skill sem nome';
  const description=skill.description||skillManifestField(skill.content,'description')||'Sem descrição no manifesto.';
  const repository=skill.repository||'repositório desconhecido';
  const card=document.createElement('article');card.className='benchmark-card github-skill-card';
  const title=document.createElement('h3');title.textContent=name+' · '+repository;
  const summary=document.createElement('p');summary.textContent=description;
  const meta=document.createElement('small');
  meta.textContent=(isPrivate?'Repositório da sua GitHub App':'Repositório público')+' · '+(skill.path||'raiz do repositório')+(isPrivate?' · commit '+String(skill.commit||'').slice(0,10):' · '+(skill.stars||0)+' estrelas');
  const sourceLink=document.createElement('a');sourceLink.href=isPrivate?'https://github.com/'+repository:(skill.repositoryUrl||'https://github.com/'+repository);
  sourceLink.textContent='Abrir repositório no GitHub';sourceLink.target='_blank';sourceLink.rel='noopener noreferrer';
  const warning=document.createElement('p');
  warning.textContent=isPrivate?'Origem privada autorizada pela sua GitHub App. O conteúdo será analisado antes da ativação.':'Origem pública. O conteúdo será analisado antes da ativação.';
  const risk=document.createElement('details'),riskSummary=document.createElement('summary');riskSummary.textContent='Sinais preliminares de segurança';
  const riskText=document.createElement('p');riskText.textContent=Array.isArray(skill.riskWarnings)&&skill.riskWarnings.length?skill.riskWarnings.join(' '):'Nenhum alerta preliminar conhecido. A análise completa ocorre durante a instalação.';
  risk.append(riskSummary,riskText);
  const install=document.createElement('button');install.type='button';install.className='tiny-button';install.textContent='Instalar automaticamente se segura';
  install.addEventListener('click',async()=>{
    install.disabled=true;install.textContent='Validando e instalando…';
    try{
      const endpoint=isPrivate?'/api/github/skills/install':'/api/skills/install-github';
      const body=isPrivate
        ?{repository:skill.repository,path:skill.path,commit:skill.commit}
        :{repository:skill.repositoryUrl||('https://github.com/'+repository),path:skill.path||''};
      const result=await api(endpoint,{method:'POST',body:JSON.stringify(body)});
      const installed=result.installed||result.updated||{};
      if(result.autoEnabled)notify('Skill '+(installed.name||name)+' instalada e ativada automaticamente.');
      else notify('Skill instalada, mas mantida desativada por sinais de risco. Confira a análise.');
      await loadInstalledSkills();
      install.textContent=result.autoEnabled?'Instalada e ativada':'Instalada para revisão';
    }catch(error){notify(error.message);install.disabled=false;install.textContent='Tentar instalar novamente';}
  });
  card.append(title,summary,meta,sourceLink,warning,risk,install);target.append(card);
}
const publicSkillForm=$('#public-skill-search-form');
publicSkillForm.addEventListener('submit',async(event)=>{
  event.preventDefault();
  const query=$('#public-skill-query').value.trim();
  const button=$('#public-skill-search'),target=$('#public-skill-results');
  button.disabled=true;button.textContent='Pesquisando…';
  target.replaceChildren();
  const loading=document.createElement('div');loading.className='loading-card';loading.textContent='Pesquisando no GitHub público e nos repositórios concedidos à sua GitHub App…';target.append(loading);
  try{
    const results=await Promise.allSettled([
      api('/api/skills/discover?q='+encodeURIComponent(query)),
      api('/api/github/skills?q='+encodeURIComponent(query))
    ]);
    target.replaceChildren();
    let total=0,errors=0;
    const publicResult=results[0],privateResult=results[1];
    if(publicResult.status==='fulfilled'){
      const skills=Array.isArray(publicResult.value.skills)?publicResult.value.skills:[];
      if(skills.length){
        const heading=document.createElement('h3');heading.textContent='GitHub público';target.append(heading);
        skills.forEach(skill=>{renderSkillSearchCard(skill,'public',target);total++;});
      }
    }else{errors++;const error=document.createElement('p');error.textContent='Pesquisa pública indisponível: '+publicResult.reason.message;target.append(error);}
    if(privateResult.status==='fulfilled'){
      const skills=Array.isArray(privateResult.value.skills)?privateResult.value.skills:[];
      if(skills.length){
        const heading=document.createElement('h3');heading.textContent='Seus repositórios GitHub';target.append(heading);
        skills.forEach(skill=>{renderSkillSearchCard(skill,'private',target);total++;});
      }
    }else{errors++;const error=document.createElement('p');error.textContent='Pesquisa nos seus repositórios indisponível: '+privateResult.reason.message;target.append(error);}
    if(!total&&errors===2)setEmpty(target,'Não foi possível pesquisar Skills','Confira a conexão da GitHub App e tente novamente.');
    else if(!total)setEmpty(target,'Nenhuma Skill encontrada','Tente outros termos ou adicione à GitHub App o repositório que contém a Skill.');
  }catch(error){setEmpty(target,'Falha na pesquisa',error.message);}
  finally{button.disabled=false;button.textContent='Pesquisar Skills';}
});

$('#github-save').addEventListener('click',async()=>{
  const ids=$('#github-repositories input[type="checkbox"]:checked').map(input=>Number(input.value));
  const button=$('#github-save');button.disabled=true;
  try{
    const result=await api('/api/github/repositories/selection',{method:'POST',body:JSON.stringify({repositoryIds:ids})});
    notify('Seleção de repositórios salva.');$('#github-status').textContent=result.selectedRepositoryIds.length?result.selectedRepositoryIds.length+' repositório(s) selecionado(s).':'Seleção limpa: busca em todos os repositórios concedidos.';
  }catch(error){notify(error.message);}finally{button.disabled=false;}
});
function showMediaText(target,text){
  target.replaceChildren();
  const output=document.createElement('div');output.className='markdown-content';
  renderMarkdown(output,text);target.append(output);
}
async function submitMediaAnalysis(event,endpoint,resultId){
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
  const target=$('#'+resultId);
  button.disabled=true;button.textContent='Analisando…';
  target.textContent='Enviando mídia ao provedor…';
  try{
    const result=await api(endpoint,{method:'POST',body:new FormData(form)});
    showMediaText(target,result.text||'O provedor não retornou texto.');
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent=endpoint.endsWith('/video')?'Analisar vídeo':endpoint.endsWith('/audio')?'Transcrever áudio':'Analisar imagem';}
}
$('#media-image-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=$('#media-image-submit'),target=$('#media-image-result');
  button.disabled=true;button.textContent='Gerando…';target.textContent='Gerando imagem…';
  try{
    const result=await api('/api/media/images/generate',{
      method:'POST',
      body:JSON.stringify({prompt:$('#media-image-prompt').value})
    });
    if(!result.image?.base64||!result.image?.mimeType)throw new Error('Imagem inválida recebida do provedor.');
    target.replaceChildren();
    const image=document.createElement('img');image.className='generated-image';
    image.alt='Imagem gerada pela VIVANT';
    image.src='data:'+result.image.mimeType+';base64,'+result.image.base64;
    const link=document.createElement('a');link.href=image.src;link.download='vivant-image.png';link.textContent='Salvar imagem';
    target.append(image,link);
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Gerar imagem';}
});
$('#media-image-edit-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),target=$('#media-image-edit-result');
  const file=$('#media-image-edit-file').files?.[0];
  if(!file){notify('Selecione uma imagem para editar.');return;}
  if(file.size>10*1024*1024){notify('A imagem deve ter até 10 MB.');return;}
  button.disabled=true;button.textContent='Editando…';target.textContent='Enviando imagem ao provedor…';
  try{
    const result=await api('/api/media/images/edit',{method:'POST',body:new FormData(form)});
    if(!result.image?.base64||!result.image?.mimeType)throw new Error('Imagem editada inválida recebida do provedor.');
    target.replaceChildren();
    const image=document.createElement('img');image.className='generated-image';image.alt='Imagem editada pela VIVANT';
    image.src='data:'+result.image.mimeType+';base64,'+result.image.base64;
    const link=document.createElement('a');link.href=image.src;link.download='vivant-edited-image.png';link.textContent='Salvar imagem editada';
    target.append(image,link);
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Editar imagem';}
});
$('#media-image-analysis-form').addEventListener('submit',event=>
  submitMediaAnalysis(event,'/api/media/analyze/image','media-image-analysis-result'));
$('#media-audio-form').addEventListener('submit',event=>
  submitMediaAnalysis(event,'/api/media/analyze/audio','media-audio-result'));
$('#media-audio-edit-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),target=$('#media-audio-edit-result');
  const file=$('#media-audio-edit-file').files?.[0];
  if(!file){notify('Selecione um áudio para editar.');return;}
  if(file.size>20*1024*1024){notify('O áudio deve ter até 20 MB.');return;}
  const operation=$('#media-audio-edit-operation').value;
  const edit=operation==='trim'
    ?{operation,startSeconds:Number($('#media-audio-edit-start').value),durationSeconds:Number($('#media-audio-edit-duration').value)}
    :operation==='speed'
      ?{operation,speedFactor:Number($('#media-audio-edit-speed').value)}
      :{operation};
  if(operation==='trim'&&(!Number.isFinite(edit.startSeconds)||!Number.isFinite(edit.durationSeconds)||edit.startSeconds<0||edit.durationSeconds<=0||edit.startSeconds+edit.durationSeconds>600)){
    notify('Informe um início e uma duração válidos, totalizando até 600 segundos.');return;
  }
  if(operation==='speed'&&(!Number.isFinite(edit.speedFactor)||edit.speedFactor<0.5||edit.speedFactor>2)){
    notify('A velocidade deve ficar entre 0,5 e 2.');return;
  }
  const body=new FormData();body.append('file',file);body.append('edit',JSON.stringify(edit));
  button.disabled=true;button.textContent='Editando…';target.textContent='Processando áudio com FFmpeg…';
  try{
    const result=await api('/api/media/audio/edit',{method:'POST',body});
    const generated=result.audio;
    if(!generated?.base64||generated.mimeType!=='audio/wav')throw new Error('Áudio editado inválido recebido do servidor.');
    target.replaceChildren();
    const audio=window.document.createElement('audio');audio.controls=true;audio.preload='metadata';
    audio.src='data:audio/wav;base64,'+generated.base64;
    const link=window.document.createElement('a');link.href=audio.src;
    link.download=generated.filename||'vivant-audio-editado.wav';link.textContent='Baixar áudio editado';
    target.append(audio,link);
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Editar áudio';}
});
$('#media-video-form').addEventListener('submit',event=>
  submitMediaAnalysis(event,'/api/media/analyze/video','media-video-result'));
function showVideoDownload(target,video,label){
  if(!video?.base64||video.mimeType!=='video/mp4')throw new Error('O provedor não retornou um MP4 válido.');
  target.replaceChildren();
  const link=document.createElement('a');
  link.href='data:video/mp4;base64,'+video.base64;
  link.download=video.filename||'vivant-video.mp4';
  link.textContent=label;
  target.append(link);
}
$('#media-voice-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.currentTarget.querySelector('button[type="submit"]'),target=$('#media-voice-result');
  button.disabled=true;button.textContent='Gerando voz…';target.textContent='Conectando ao modelo de voz…';
  try{
    const result=await api('/api/media/voice/generate',{method:'POST',body:JSON.stringify({
      text:$('#media-voice-text').value.trim(),
      voice:$('#media-voice-choice').value,
      style:$('#media-voice-style').value.trim()
    })});
    const generated=result.voice;
    if(!generated?.base64||generated.mimeType!=='audio/wav')throw new Error('Áudio de voz inválido recebido do provedor.');
    target.replaceChildren();
    const audio=window.document.createElement('audio');audio.controls=true;audio.preload='metadata';
    audio.src='data:audio/wav;base64,'+generated.base64;
    const link=window.document.createElement('a');link.href=audio.src;
    link.download=generated.filename||'vivant-narracao.wav';link.textContent='Baixar narração WAV';
    target.append(audio,link);
    if(generated.transcript){const transcript=window.document.createElement('p');transcript.textContent='Transcrição retornada: '+generated.transcript;target.append(transcript);}
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Gerar narração';}
});
$('#document-create-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.currentTarget.querySelector('button[type="submit"]'),target=$('#document-create-result');
  button.disabled=true;button.textContent='Criando…';target.textContent='Montando o arquivo…';
  try{
    const result=await api('/api/documents/create',{method:'POST',body:JSON.stringify({
      title:$('#document-title').value.trim(),
      content:$('#document-content').value,
      format:$('#document-format').value
    })});
    const fileResult=result.document;
    if(!fileResult?.base64||!fileResult?.mimeType||!fileResult?.filename)throw new Error('Arquivo inválido recebido do servidor.');
    target.replaceChildren();
    const link=window.document.createElement('a');
    link.href='data:'+fileResult.mimeType+';base64,'+fileResult.base64;
    link.download=fileResult.filename;link.textContent='Baixar '+fileResult.filename;
    target.append(link);
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Criar arquivo';}
});
$('#media-video-generate-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.currentTarget.querySelector('button[type="submit"]');
  const target=$('#media-video-generate-result');
  button.disabled=true;button.textContent='Gerando…';target.textContent='Enviando solicitação ao provedor de vídeo…';
  try{
    const result=await api('/api/media/video/generate',{method:'POST',body:JSON.stringify({prompt:$('#media-video-generate-prompt').value.trim()})});
    showVideoDownload(target,result.video,'Salvar vídeo gerado');
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Gerar vídeo';}
});
$('#media-video-edit-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),target=$('#media-video-edit-result');
  const file=$('#media-video-edit-file').files?.[0];
  if(!file){notify('Selecione um vídeo para editar.');return;}
  if(file.size>18*1024*1024){notify('O vídeo deve ter até 18 MB.');return;}
  const operation=$('#media-video-edit-operation').value;
  const edit=operation==='trim'
    ?{operation,startSeconds:Number($('#media-video-edit-start').value),durationSeconds:Number($('#media-video-edit-duration').value)}
    :operation==='speed'
      ?{operation,speedFactor:Number($('#media-video-edit-speed').value)}
      :{operation};
  if(operation==='trim'&&(!Number.isFinite(edit.startSeconds)||!Number.isFinite(edit.durationSeconds)||edit.startSeconds<0||edit.durationSeconds<=0||edit.startSeconds+edit.durationSeconds>600)){
    notify('Informe um início e uma duração válidos, totalizando até 600 segundos.');return;
  }
  if(operation==='speed'&&(!Number.isFinite(edit.speedFactor)||edit.speedFactor<0.5||edit.speedFactor>2)){
    notify('A velocidade deve ficar entre 0,5 e 2.');return;
  }
  const body=new FormData();body.append('file',file);body.append('edit',JSON.stringify(edit));
  button.disabled=true;button.textContent='Editando…';target.textContent='Processando vídeo com FFmpeg…';
  try{
    const result=await api('/api/media/video/edit',{method:'POST',body});
    showVideoDownload(target,result.video,'Salvar vídeo editado');
  }catch(error){target.textContent=error.message;}
  finally{button.disabled=false;button.textContent='Editar vídeo';}
});
$('#chat-input').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();$('#chat-form').requestSubmit();}
});
const glyphs=['◈','⌘','✳','◇','⌁','◎'];
async function loadAgents(){
  const grid=$('#agent-grid');grid.replaceChildren();const loading=document.createElement('div');loading.className='loading-card';loading.textContent='Carregando agentes...';grid.append(loading);
  try{
    const data=await api('/api/agents');grid.replaceChildren();const agents=Array.isArray(data.agents)?data.agents:[];
    $('#agent-total').textContent=agents.length+' especialistas';
    if(!agents.length){setEmpty(grid,'Nenhum agente disponível','O catálogo não retornou agentes.');return;}
    agents.forEach((agent,index)=>{
      const card=document.createElement('article');card.className='agent-card';
      const icon=document.createElement('div');icon.className='agent-glyph';icon.textContent=glyphs[index%glyphs.length];
      const title=document.createElement('h3');title.textContent=agent.name||'Agente';
      const desc=document.createElement('p');desc.textContent=agent.description||'Especialista da equipe VIVANT.';
      card.append(icon,title,desc);grid.append(card);
    });
  }catch(error){grid.replaceChildren();setEmpty(grid,'Não foi possível carregar os agentes',error.message);}
}
const kindLabels={episodic:'Episódica',semantic:'Semântica',procedural:'Procedural',relational:'Relacional'};
async function loadMemories(query=''){
  const request=++memoryRequest,list=$('#memory-list');list.replaceChildren();
  const loading=document.createElement('div');loading.className='loading-card';loading.textContent='Carregando memórias...';list.append(loading);
  try{
    const data=await api('/api/memories'+(query?'?q='+encodeURIComponent(query):''));
    if(request!==memoryRequest)return;
    list.replaceChildren();const memories=Array.isArray(data.memories)?data.memories:[];
    $('#memory-meta').textContent=(data.count??memories.length)+' memória(s) encontrada(s)';
    if(!memories.length){setEmpty(list,'Nenhuma memória encontrada',query?'Tente outros termos de busca.':'As memórias salvas aparecerão aqui.');return;}
    memories.forEach(memory=>{
      const card=document.createElement('article');card.className='memory-card';
      const main=document.createElement('div');main.className='memory-main';
      const kind=document.createElement('div');kind.className='memory-type';kind.textContent=kindLabels[memory.kind]||memory.kind||'Memória';
      const title=document.createElement('h3');title.textContent=memory.title||'Sem título';
      const content=document.createElement('p');content.textContent=memory.content||'';
      const date=document.createElement('div');date.className='memory-date';date.textContent='Atualizada em '+safeDate(memory.updated_at);
      main.append(kind,title,content,date);
      let tags=[];try{tags=Array.isArray(memory.tags_json)?memory.tags_json:JSON.parse(memory.tags_json||'[]');}catch{}
      if(tags.length){const tagList=document.createElement('div');tagList.className='memory-tags';tags.forEach(value=>{const tag=document.createElement('span');tag.className='memory-tag';tag.textContent=value;tagList.append(tag);});main.append(tagList);}
      const actions=document.createElement('div');actions.className='memory-actions';
      const edit=document.createElement('button');edit.className='tiny-button';edit.type='button';edit.textContent='Editar';edit.addEventListener('click',()=>openEdit(memory));
      const archive=document.createElement('button');archive.className='tiny-button';archive.type='button';archive.textContent='Arquivar';archive.addEventListener('click',()=>archiveMemory(memory.id));
      actions.append(edit,archive);card.append(main,actions);list.append(card);
    });
  }catch(error){
    if(request!==memoryRequest)return;
    list.replaceChildren();setEmpty(list,'Não foi possível carregar as memórias',error.message+' Confira a chave em Conexão e acesso.');
    $('#memory-meta').textContent='Acesso não confirmado';
  }
}
function openEdit(memory){
  $('#edit-id').value=memory.id;$('#edit-title').value=memory.title;$('#edit-content').value=memory.content;$('#edit-dialog').showModal();
}
$('#cancel-edit').addEventListener('click',()=>$('#edit-dialog').close());
$('#save-edit').addEventListener('click',async()=>{
  const title=$('#edit-title').value.trim(),content=$('#edit-content').value.trim();
  if(!title||!content){notify('Preencha o título e o conteúdo.');return;}
  const button=$('#save-edit');button.disabled=true;
  try{
    await api('/api/memories/'+encodeURIComponent($('#edit-id').value),{method:'PATCH',body:JSON.stringify({title,content})});
    $('#edit-dialog').close();notify('Memória atualizada.');loadMemories($('#memory-search').value.trim());
  }catch(error){notify(error.message);}finally{button.disabled=false;}
});
async function archiveMemory(id){
  if(!confirm('Arquivar esta memória? Ela deixará de aparecer na lista ativa.'))return;
  try{await api('/api/memories/'+encodeURIComponent(id)+'/archive',{method:'POST'});notify('Memória arquivada.');loadMemories($('#memory-search').value.trim());}
  catch(error){notify(error.message);}
}
$('#memory-search').addEventListener('input',()=>{
  clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadMemories($('#memory-search').value.trim()),320);
});
$('#refresh-memories').addEventListener('click',()=>loadMemories($('#memory-search').value.trim()));
async function loadReviews(){
  const list=$('#review-list');list.replaceChildren();const loading=document.createElement('div');loading.className='loading-card';loading.textContent='Carregando revisões...';list.append(loading);
  try{
    const data=await api('/api/memories/reviews?status=pending');list.replaceChildren();
    const reviews=Array.isArray(data.reviews)?data.reviews:[];$('#review-count').textContent=reviews.length||'';
    if(!reviews.length){setEmpty(list,'Nenhuma revisão pendente','Não há sugestões aguardando sua decisão.');return;}
    reviews.forEach(review=>{
      const card=document.createElement('article');card.className='review-card';
      const main=document.createElement('div');
      const title=document.createElement('h3');title.textContent=review.title||'Sugestão de memória';
      const content=document.createElement('p');content.textContent=review.content||'';
      const reason=document.createElement('p');reason.className='review-reason';reason.textContent='Motivo: '+(review.reason||'Revisão solicitada');
      main.append(title,content,reason);
      if(review.conflicting_memory_title){
        const conflict=document.createElement('div');conflict.className='review-conflict';
        conflict.textContent='Memória relacionada: '+review.conflicting_memory_title+(review.conflicting_memory_content?' — '+review.conflicting_memory_content:'');
        main.append(conflict);
      }
      const actions=document.createElement('div');actions.className='review-actions';
      [['Aceitar','accept'],['Rejeitar','reject']].forEach(([label,action])=>{
        const button=document.createElement('button');button.type='button';button.className='tiny-button'+(action==='reject'?' danger':'');button.textContent=label;
        button.addEventListener('click',()=>resolveReview(review.id,action));actions.append(button);
      });
      card.append(main,actions);list.append(card);
    });
  }catch(error){list.replaceChildren();setEmpty(list,'Não foi possível carregar as revisões',error.message+' Confira a chave em Conexão e acesso.');}
}
async function resolveReview(id,action){
  const label=action==='accept'?'aceitar':'rejeitar';
  if(!confirm('Tem certeza de que deseja '+label+' esta revisão?'))return;
  try{
    await api('/api/memories/reviews/'+encodeURIComponent(id)+'/resolve',{method:'POST',body:JSON.stringify({action})});
    notify('Revisão processada.');await loadReviews();
  }catch(error){notify(error.message);}
}
loadHealth();loadProviders();loadWorkspaceHistory();