const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const apiKey=()=>sessionStorage.getItem('vivant_api_key')||'';
let toastTimer, searchTimer, memoryRequest=0;

function notify(message){
  const el=$('#toast');el.textContent=message;el.classList.add('show');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3200);
}
async function api(path,options={}){
  const headers={...(options.headers||{})};
  if(options.body!==undefined)headers['Content-Type']='application/json';
  if(apiKey())headers.Authorization='Bearer '+apiKey();
  let response;
  try{response=await fetch(path,{...options,headers});}
  catch{return Promise.reject(new Error('Não foi possível alcançar a API. Verifique se o servidor está ativo.'));}
  let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw new Error(data.error||'Falha na comunicação com a VIVANT ('+response.status+').');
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
function switchView(name){
  const labels={chat:'Conversar',agents:'Agentes',memory:'Memória',reviews:'Revisões'};
  if(!labels[name])return;
  $$('.view').forEach(view=>view.classList.toggle('active',view.id==='view-'+name));
  $$('.nav-item').forEach(button=>{
    const active=button.dataset.view===name;button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
  $('#crumb-current').textContent=labels[name];closeMobileMenu();
  if(name==='agents')loadAgents();if(name==='memory')loadMemories($('#memory-search').value.trim());if(name==='reviews')loadReviews();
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
function openSettings(){$('#api-key').value=apiKey();$('#connection-check').textContent='A chave é necessária para consultar e administrar memórias.';$('#settings-dialog').showModal();}
$('#save-key').addEventListener('click',async()=>{
  const value=$('#api-key').value.trim();
  if(value)sessionStorage.setItem('vivant_api_key',value);else sessionStorage.removeItem('vivant_api_key');
  $('#settings-dialog').close();notify('Chave salva somente nesta sessão.');
  await loadHealth();await checkMemoryAccess();
});
$('#clear-key').addEventListener('click',async()=>{
  sessionStorage.removeItem('vivant_api_key');$('#api-key').value='';
  $('#connection-check').textContent='Chave removida desta sessão.';
  notify('Chave removida desta sessão.');await checkMemoryAccess();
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
      indicator.className='provider-indicator off';label.textContent='Nenhum provedor ativo';detail.textContent='Configure Groq ou OpenRouter no servidor';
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
  const node=document.createElement('article');node.className='message '+role;
  const tag=document.createElement('div');tag.className='message-label';tag.textContent=label;
  const body=document.createElement('div');body.className='message-body';body.textContent=text;
  node.append(tag,body);
  if(meta){const footer=document.createElement('div');footer.className='message-meta';footer.textContent=meta;node.append(footer);}
  wrap.append(node);wrap.scrollTop=wrap.scrollHeight;return node;
}
function resetChat(){
  $('#messages').replaceChildren();const empty=document.createElement('div');empty.className='empty-chat';
  const icon=document.createElement('div');icon.className='empty-symbol';icon.textContent='✳';
  const title=document.createElement('strong');title.textContent='Comece uma conversa';
  const description=document.createElement('span');description.textContent='Descreva uma tarefa, problema ou ideia. A VIVANT organiza o trabalho entre os agentes.';
  empty.append(icon,title,description);$('#messages').append(empty);$('#chat-state').textContent='Pronto para começar';
}
$('#new-chat').addEventListener('click',()=>{
  if($('#messages').querySelector('.message')&&!confirm('Começar uma nova conversa? As mensagens desta tela serão apagadas.'))return;
  resetChat();$('#chat-input').focus();
});
$('#chat-form').addEventListener('submit',async event=>{
  event.preventDefault();const input=$('#chat-input'),message=input.value.trim();if(!message||$('#send-button').disabled)return;
  input.value='';addMessage('user',message,'VOCÊ');
  $('#send-button').disabled=true;$('#chat-state').textContent='Agentes trabalhando…';
  try{
    const result=await api('/api/chat',{method:'POST',body:JSON.stringify({message})});
    const responseText=typeof result.text==='string'&&result.text.trim()?result.text:'A execução terminou sem texto de resposta.';
    const meta=[result.provider,result.model].filter(Boolean).join(' · ');
    addMessage('assistant',responseText,'VIVANT',meta);
    const agentCount=Array.isArray(result.agents)?result.agents.length:0;
    $('#chat-state').textContent=agentCount+' agente(s) · '+(Number(result.executions)||0)+' execução(ões)';
    if(result.memory?.saved)notify('Conversa processada e memória atualizada.');
  }catch(error){
    addMessage('assistant',error.message,'AVISO');
    $('#chat-state').textContent='Não foi possível concluir';
  }finally{$('#send-button').disabled=false;input.focus();}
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
loadHealth();loadProviders();