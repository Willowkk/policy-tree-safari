let TODAY=window.PreviewRuntime.day();
const names={ability:'能力',vitality:'体力',presence:'魅力'};
const prompts={ability:'最近有什么事情，你能独立完成了？',vitality:'相似活动中，你观察到体能或精力有什么变化？',presence:'最近哪次表达、交谈或举止，让你感觉更自然？'};
const nodes=[];
const archived=[];
const observations=[];
let treeDirection='all',growthDirection='ability',growthOpen=false,selectedNode=null,expandedObservation=null;
let composeDirection='ability',composeLinks=[],composeThread=null,composePrevious=null;
let pickerDraft=[];
const policyTreeWorkspace=document.getElementById('policy-tree-workspace')??document.body;
const $=id=>policyTreeWorkspace.querySelector('#'+CSS.escape(id));
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>typeof crypto.randomUUID==='function'?crypto.randomUUID():'record-'+Date.now()+'-'+Math.random().toString(36).slice(2);
function dateLabel(value,year=false){const [y,m,d]=value.slice(0,10).split('-').map(Number);return `${year?y+' 年 ':''}${m} 月 ${d} 日`;}
function snapshot(node){return JSON.parse(JSON.stringify(node));}
function tabs(target,values,current,action){$(target).innerHTML=values.map(value=>`<button type="button" role="tab" aria-selected="${value===current}" data-action="${action}" data-value="${value}">${value==='all'?'全部':names[value]}</button>`).join('');}
function renderTree(center=false){
 tabs('tree-tabs',['all',...Object.keys(names)],treeDirection,'tree-filter');
 if(!nodes.length){$('tree-canvas').innerHTML='<p class="empty-observations">当前没有生效节点</p>';renderNodeDetail();return;}
 const included=new Set();
 for(const node of nodes){if(treeDirection==='all'||(!node.directionUnassigned&&(node.direction===treeDirection||node.related.includes(treeDirection)))){let current=node;while(current){included.add(current.id);current=nodes.find(n=>n.id===current.parent);}}}
 function item(node){const direct=treeDirection==='all'||(!node.directionUnassigned&&(node.direction===treeDirection||node.related.includes(treeDirection)));const children=nodes.filter(n=>n.parent===node.id&&included.has(n.id));return `<li><button class="node ${direct?'':'context'}" data-action="select-node" data-id="${esc(node.id)}" aria-label="${esc(node.name)}，已坚持 ${node.days} 天${direct?'':'，关联父节点'}" aria-expanded="${selectedNode===node.id}"><span>${esc(node.name)}</span><span class="days" aria-hidden="true">${node.days}</span></button>${children.length?`<ul>${children.map(item).join('')}</ul>`:''}</li>`;}
 $('tree-canvas').innerHTML=`<ul class="tree"><li><span class="root">起点</span><ul>${nodes.filter(n=>!n.parent&&included.has(n.id)).map(item).join('')}</ul></li></ul>`;
 if(center)requestAnimationFrame(()=>{$('tree-stage').scrollLeft=($('tree-stage').scrollWidth-$('tree-stage').clientWidth)/2;});
 renderNodeDetail();
}
function renderNodeDetail(){const node=nodes.find(n=>n.id===selectedNode);$('node-detail').hidden=!node;if(!node)return;
 $('node-detail').innerHTML=`<dl class="meta"><div class="wide"><dt class="content-heading"><span>内容 · ${names[node.direction]}</span><button class="text" data-action="edit-node" data-id="${esc(node.id)}">修改</button></dt><dd><p class="detail-rule">${esc(node.rule)}</p></dd></div><div><dt>点亮时间</dt><dd>${esc(node.activatedAt)}</dd></div><div><dt>已坚持</dt><dd>${node.legacyMaintenanceUnknown?(node.days?'已确认 '+node.days+' 天；早期未记录':'旧版未记录'):node.days+' 天'}</dd></div><div class="wide"><dt>修改记录</dt><dd>${node.changes.length?node.changes.map(c=>`<div class="change-entry"><time>${esc(c.at)}</time>修改前：${esc(c.before)}<br>修改后：${esc(c.after)}</div>`).join(''):'<span class="muted">暂无修改</span>'}</dd></div></dl><div class="detail-actions"><button class="text" data-action="observe-node" data-id="${esc(node.id)}">记个变化</button></div>`;
}
function renderGrowth(){
 $('growth-toggle').setAttribute('aria-expanded',String(growthOpen));$('growth-body').hidden=!growthOpen;
 tabs('growth-tabs',Object.keys(names),growthDirection,'growth-filter');
 const list=observations.filter(o=>o.direction===growthDirection).sort((a,b)=>b.date.localeCompare(a.date)||observations.indexOf(a)-observations.indexOf(b));
 $('observation-list').innerHTML=list.length?list.map(observation=>{const open=expandedObservation===observation.id;const others=observations.filter(o=>o.thread===observation.thread&&o.id!==observation.id).sort((a,b)=>b.date.localeCompare(a.date));return `<article class="observation" id="observation-${esc(observation.id)}"><button class="observation-toggle" data-action="toggle-observation" data-id="${esc(observation.id)}" aria-expanded="${open}" aria-controls="extra-${esc(observation.id)}"><time datetime="${observation.date}">${open?names[observation.direction]+' · ':''}${dateLabel(observation.date)}</time><p class="observation-text">${esc(open?observation.content:observation.content.replace(/\s+/g,' '))}</p></button><div class="observation-extra" id="extra-${esc(observation.id)}" ${open?'':'hidden'}>${observation.comparison?`<h3>跟之前相比</h3><p class="comparison">${esc(observation.comparison)}</p>`:''}${observation.links.length?`<h3>可能相关的国策</h3>${observation.links.map((link,index)=>`<button class="link-node" data-action="observation-snapshot" data-id="${esc(observation.id)}" data-index="${index}"><span>${esc(link.name)}${link.archived?'<small>过往轮次</small>':''}</span><span aria-hidden="true">›</span></button>`).join('')}`:''}${others.length?`<h3>同一段变化</h3>${others.map(o=>`<button class="thread-row" data-action="open-related" data-id="${esc(o.id)}"><time>${dateLabel(o.date)}</time><span>${esc(o.content)}</span></button>`).join('')}`:''}<button class="text follow-up" data-action="follow-up" data-id="${esc(observation.id)}">补充后续观察</button></div></article>`;}).join(''):'<p class="empty-observations">还没有这个方向的观察。<br>也可以记录仍然困难、暂时没有变化的事情。</p>';
}
function renderArchives(){$('archive-list').innerHTML=[...archived].sort((a,b)=>Date.parse(b.recordedAt||b.endedAt)-Date.parse(a.recordedAt||a.endedAt)).map(node=>`<button class="archive-row" data-action="archive-snapshot" data-id="${esc(node.id)}"><span>${esc(node.name)}</span><small>${dateLabel(node.activatedAt)} — ${dateLabel(node.endedAt)}　›</small></button>`).join('');}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,3500);}
function updateComposer(){tabs('compose-tabs',Object.keys(names),composeDirection,'compose-filter');$('observation-content').placeholder=prompts[composeDirection];$('chosen-link-names').textContent=composeLinks.length?composeLinks.map(n=>n.name).join('、')+' ›':'选择 ›';}
function openComposer({node=null,previous=null}={}){
 if(window.PreviewCore&&!window.PreviewCore.beforeInteraction())return;
 $('observation-date').max=TODAY;$('observation-save-error').textContent='';
 $('compose-form').reset();$('compose-form').querySelector('.optional-fields').open=false;composeDirection=node?.direction??previous?.direction??growthDirection;composeLinks=node?[snapshot(node)]:previous?previous.links.map(snapshot):[];composeThread=previous?.thread??null;composePrevious=previous?.id??null;
 $('observation-date').value=TODAY;$('save-observation').disabled=true;$('continuing').hidden=!previous;$('continuing').textContent=previous?`接着 ${dateLabel(previous.date)} 的观察，记下后来发生的事。`:'';
 updateComposer();$('compose-dialog').showModal();requestAnimationFrame(()=>$('observation-content').focus());
}
function openPicker(){pickerDraft=composeLinks.map(snapshot);const extra=composeLinks.filter(n=>![...nodes,...archived].some(s=>s.id===n.id));
 const option=node=>`<label class="picker-option"><input type="checkbox" value="${esc(node.id)}" ${pickerDraft.some(n=>n.id===node.id)?'checked':''}><span>${esc(node.name)}<small>${names[node.direction]}${node.archived?' · 过往轮次':''}</small></span></label>`;
 $('link-options').innerHTML=`<h3 class="picker-section">当前节点</h3>${nodes.map(option).join('')}<h3 class="picker-section">过往轮次</h3>${[...archived,...extra].map(option).join('')}`;$('link-dialog').showModal();
}
function showSnapshot(node){$('snapshot-body').innerHTML=`<div class="snapshot-label">${node.archived?'过往轮次 · ':'记录时的内容 · '}${names[node.direction]}</div><header class="sheet-header"><h2 id="snapshot-title">${esc(node.name)}</h2><button class="close-sheet" data-close="snapshot-dialog" aria-label="关闭节点内容">×</button></header><p class="snapshot-content">${esc(node.rule)}</p><dl class="snapshot-meta"><div><dt>点亮时间</dt><dd>${esc(node.activatedAt)}</dd></div><div><dt>已确认维护</dt><dd>${node.legacyMaintenanceUnknown?(node.days?'已确认 '+node.days+' 天；早期未记录':'旧版未记录'):node.days+' 天'}</dd></div>${node.endedAt?`<div><dt>本轮结束</dt><dd>${dateLabel(node.endedAt,true)}</dd></div><div><dt>结束原因</dt><dd>${esc(node.reason)}</dd></div>`:''}</dl>`;$('snapshot-dialog').showModal();}
$('growth-toggle').addEventListener('click',()=>{growthOpen=!growthOpen;renderGrowth();});
$('add-observation').addEventListener('click',()=>openComposer());
$('observation-content').addEventListener('input',()=>{$('save-observation').disabled=!$('observation-content').value.trim();});
$('choose-links').addEventListener('click',openPicker);
$('link-options').addEventListener('change',event=>{if(event.target.type!=='checkbox')return;const id=event.target.value;const node=[...nodes,...archived].find(n=>n.id===id)??composeLinks.find(n=>n.id===id);if(event.target.checked){if(node&&!pickerDraft.some(n=>n.id===id))pickerDraft.push(snapshot(node));}else pickerDraft=pickerDraft.filter(n=>n.id!==id);});
$('finish-links').addEventListener('click',()=>{composeLinks=pickerDraft.map(snapshot);updateComposer();$('link-dialog').close();});
$('compose-form').addEventListener('submit',event=>{event.preventDefault();const content=$('observation-content').value.trim();if(!content)return;const id=uid();const item={id,direction:composeDirection,date:$('observation-date').value,content,comparison:$('observation-comparison').value.trim(),links:composeLinks.map(snapshot),thread:composeThread??id,...(composePrevious?{previousId:composePrevious}:{})};if(!window.PreviewCore.addObservation(item)){$('observation-save-error').textContent=window.PreviewCore.error()?.message||'观察尚未保存，请保留输入后重试。';return;}growthDirection=composeDirection;growthOpen=true;expandedObservation=id;$('compose-dialog').close();renderGrowth();toast('观察已保存到本机');requestAnimationFrame(()=>$(`observation-${id}`)?.scrollIntoView({behavior:'smooth',block:'nearest'}));});
policyTreeWorkspace.addEventListener('click',event=>{const close=event.target.closest('[data-close]');if(close){$(close.dataset.close).close();return;}const control=event.target.closest('[data-action]');if(!control)return;const {action,id,value}=control.dataset;
 if(action==='tree-filter'){treeDirection=value;selectedNode=null;renderTree(true);}
 if(action==='growth-filter'){growthDirection=value;expandedObservation=null;renderGrowth();}
 if(action==='compose-filter'){composeDirection=value;updateComposer();}
 if(action==='select-node'){selectedNode=selectedNode===id?null:id;renderTree();}
 if(action==='toggle-observation'){expandedObservation=expandedObservation===id?null:id;renderGrowth();}
 if(action==='observe-node')openComposer({node:nodes.find(n=>n.id===id)});
 if(action==='follow-up')openComposer({previous:observations.find(o=>o.id===id)});
 if(action==='open-related'){const related=observations.find(o=>o.id===id);growthDirection=related.direction;expandedObservation=id;renderGrowth();requestAnimationFrame(()=>$(`observation-${id}`)?.scrollIntoView({behavior:'smooth',block:'nearest'}));}
 if(action==='observation-snapshot'){const observation=observations.find(o=>o.id===id);showSnapshot(observation.links[Number(control.dataset.index)]);}
 if(action==='archive-snapshot')showSnapshot(archived.find(n=>n.id===id));

});
const policyTreeTabs=policyTreeWorkspace.querySelectorAll('[data-view]');
policyTreeTabs.forEach(button=>button.addEventListener('click',()=>{policyTreeTabs.forEach(b=>b.removeAttribute('aria-current'));button.setAttribute('aria-current','page');for(const view of ['tree','today','settings','seat'])$(`${view}-view`).hidden=view!==button.dataset.view;window.scrollTo(0,0);if(button.dataset.view==='tree')renderTree(true);}));




renderGrowth();
