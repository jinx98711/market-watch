import {view,momentum,trend,marketTone,opportunityTone,recommendation,statusLabel,planSummary,filterRows,snapshotURLs,combineDirect} from './model.js?v=terminal-1';
import {SCAN_FRAMES} from './gate-engine.js?v=market-scan-1';
import {GateClient} from './gate-client.js?v=market-scan-1';
import {FIELDS,defaults,loadSettings,validateSettings,applyColors,get,set} from './settings.js?v=risk-levels-3';
const $=id=>document.getElementById(id),esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let mode='standard',page=0;
const pageSize=12;
let gate=null,ic=null,snapshot=null,source='all',dataURL='',loadingIC=false,lastMask='',error='',progress='',exceptions=new Set(),settings=null,base=null,client=null,generation=0,loadingGate=false;
const time=t=>t?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Kuala_Lumpur',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(t*1000)):'—';
const ago=t=>t?`${Math.max(0,Math.floor(Date.now()/1000-t))}秒前`:'无数据';
function rowHTML(r,frames){
  const key=r.source+':'+r.symbol,plan=recommendation(r),tone=opportunityTone(r,plan);
  const m=momentum(r.momentum,settings?.display.grades),bias=trend(r);
  const periods=r.periods.map((p,i)=>`<span>${frames[i]} <b class="${marketTone(p)}">${esc(p)}</b></span>`).join('');
  const ratio=Number.isFinite(r.ratio)?r.ratio.toFixed(2)+'×':'—';
  const crosses=frames.map(frame=>{
    const side=r.crosses[frame];
    return side===1||side===-1?`<span class="${marketTone(side)}">${frame} ${side===1?'金叉':'死叉'}</span>`:'';
  }).filter(Boolean).join(' · ');
  const quality=[
    Number.isFinite(r.entry_distance_atr)?(r.entry_distance_atr===0?'在观察区间':`距区间 ${r.entry_distance_atr.toFixed(2)} ATR`):'',
    Number.isFinite(r.net_rr)?`估算净盈亏比 ${r.net_rr.toFixed(2)}:1`:'',
    Number.isFinite(r.reference_rr)?`参考盈亏比 ${r.reference_rr.toFixed(2)}:1（费用待核）`:''
  ].filter(Boolean).join(' · ');
  const level=(label,value,separator)=>`<span>${label} <b>${esc(value).replace(separator,` ${separator} `)}</b></span>`;
  return `<details class="market-row" data-key="${esc(key)}" ${$('details').checked!==exceptions.has(key)?'open':''}>
    <summary>
      <span class="quote"><span class="venue">${r.source}</span><strong>${esc(r.symbol)}</strong>
        <b class="${tone}">${statusLabel(r,plan)}</b><span class="price">${esc(r.price)}</span></span>
      ${r.live?`<span class="metrics">${periods}<span>动能 <b class="${m.tone||'neutral'}">${esc(m.label.replaceAll(' ',''))}</b></span>
        <span>${r.source==='Gate'?'量比':'Tick比'} <b>${ratio}</b></span></span>`:''}
      ${plan?`<span class="levels">${level('入场',plan.entry,'~')}${level('止损',plan.stop,'/')}${level('止盈',plan.take,'/')}${r.source==='IC'?'<span class="pending">费用待核</span>':''}</span>`:''}
    </summary>
    <div class="row-detail">
      ${r.live?`<p><b class="${bias.tone}">${bias.label}</b> · ${r.source==='Gate'?`Last ${esc(r.price)} · Bid ${esc(r.bid)} / Ask ${esc(r.ask)}`:`Bid / Ask ${esc(r.price)}`}</p>`:''}
      ${crosses?`<p>${crosses}</p>`:''}${plan&&quality?`<p>${quality}</p>`:''}
      <p>${esc(r.reason)}</p>
      <p>更新 ${esc(time(r.updated))} · ${r.live?'有效至 '+esc(time(r.valid_until)):'等待新行情'}</p>
    </div></details>`;
}
function showProgress(){
  $('progress').hidden=source==='IC'||!progress;
  $('progress').textContent=progress;
}
function render(){
  const frames=Object.keys(SCAN_FRAMES[mode]);
  snapshot=combineDirect(gate,mode==='intraday'?ic?.intraday:ic);
  const result=view(snapshot),only=$('plans-only').checked;
  const rows=filterRows(result.rows,source,$('search').value,only);
  const {top,ready,confirmed,pending}=planSummary(rows);
  const live=Object.entries(result.sources).some(([name,state])=>(source==='all'||name===source)&&state.live);
  const syncing=(source!=='IC'&&progress)||(source!=='Gate'&&loadingIC);
  const note=top?.source==='IC'?' · 费用待核':ready?' · 请核对':'';
  const focus=top?`优先看  ${top.source} ${top.symbol}  ${statusLabel(top)}${note}`:
    live?'暂无有效预案':syncing?'正在同步行情':'筛选暂停';
  if($('focus').textContent!==focus)$('focus').textContent=focus;
  $('focus').className=top?opportunityTone(top):'';
  $('counts').innerHTML=[
    source!=='IC'?`Gate 达标 <b>${ready}</b>`:'',
    source!=='Gate'?`IC 结构确认 <b>${confirmed}</b>`:'',
    `待确认 <b>${pending}</b>`
  ].filter(Boolean).map(v=>`<span>${v}</span>`).join('');
  showProgress();
  $('notice').hidden=source==='IC'||!error;
  $('notice').textContent=error;
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  page=Math.min(page,pages-1);
  $('prev').disabled=page===0;
  $('next').disabled=page===pages-1;
  $('row-count').textContent=`共 ${rows.length} 个 · ${page+1} / ${pages} 页`;
  const groups={'有效预案':[],'IC 报价':[],'Gate 报价':[]};
  for(const r of rows.slice(page*pageSize,(page+1)*pageSize)){
    groups[recommendation(r)?'有效预案':r.source+' 报价'].push(r);
  }
  const markets=$('markets'),focused=document.activeElement.closest('details')?.dataset.key;
  markets.innerHTML=Object.entries(groups).map(([title,list])=>list.length?
    `<h3>${title}<span>${title==='有效预案'?'入场 · 止损 · 止盈':title==='IC 报价'?'买一 / 卖一':'最新价'}</span></h3>${list.map(r=>rowHTML(r,frames)).join('')}`:''
  ).join('')||`<p class="empty">${!live?focus:only?'当前筛选范围没有有效预案。':'没有匹配的品种，请更改搜索或来源。'}</p>`;
  if(focused)Array.from(markets.children).find(el=>el.dataset.key===focused)?.querySelector('summary').focus({preventScroll:true});
  lastMask=mask(result);
  clock(result);
}
function mask(result){
  return [result.sources.Gate.live,result.sources.IC.live,...result.rows.map(r=>r.live)].join();
}
function clock(result=view(snapshot)){
  if(mask(result)!==lastMask){render();return;}
  for(const [name,id,label] of [['Gate','gate-health','Gate 直连'],['IC','ic-health','IC 实盘']]){
    const state=result.sources[name];
    $(id).hidden=source!=='all'&&source!==name;
    const evaluated=snapshot.screening[name].evaluated;
    const scope=state.live&&evaluated?` · 筛选${evaluated}`:'';
    $(id).textContent=`${label}${scope} · ${state.live?ago(state.updated):'暂停'}`;
    $(id).classList.toggle('off',!state.live);
  }
}
async function refreshGate(){
  if(!client||loadingGate||document.hidden)return;
  const current=client,token=generation;loadingGate=true;
  try{const result=await current.scan();if(token!==generation||document.hidden)return;gate=result;error='';}
  catch(e){if(token!==generation)return;if(e.name!=='AbortError'){error=`Gate 直连暂停：${e.message}。请稍后刷新。`;if(gate)gate={...gate,source:{...gate.source,state:'暂停'}};}}
  finally{if(token===generation){loadingGate=false;progress='';render();}}
}
async function refreshIC(){
  if(loadingIC||document.hidden)return;loadingIC=true;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
  try{
    if(!dataURL){const r=await fetch('./config.json',{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error();dataURL=(await r.json()).data_base;}
    for(const url of snapshotURLs(dataURL)){
      const response=await fetch(url,{signal:controller.signal});if(!response.ok)continue;
      const data=await response.json();if(data?.schema!==1||!Array.isArray(data.rows))throw Error();ic=data;break;
    }
  }catch{/* IC relay is optional and cannot pause Gate. Its original timestamps expire normally. */}
  finally{clearTimeout(timeout);loadingIC=false;render();}
}
function configureGate(){
  client?.cancel();generation++;loadingGate=false;progress='正在按当前设置重新分析';
  if(!gate)gate={generated_at:0,source:{state:'暂停',updated:0},rows:settings.gate.pinned.map(symbol=>({source:'Gate',symbol,price:'—',periods:['等待','等待','等待'],state:'wait',direction:0,entry:'—',stop:'—',take:'—',updated:0,valid_until:0,reason:'等待 Gate 直连分析'}))};
  if(gate)gate={...gate,source:{...gate.source,state:'暂停'},rows:gate.rows.map(row=>({...row,state:'wait',direction:0,entry:'—',stop:'—',take:'—',valid_until:0}))};
  const token=generation;
  client=new GateClient(settings.gate,{mode,onProgress:value=>{if(token===generation){progress=value;showProgress();}}});
  render();refreshGate();
}
function fillSettings(value){
  $('settings-form').elements.rise.value=value.display.rise;$('settings-form').elements.fall.value=value.display.fall;
  let group='';$('settings-fields').innerHTML=FIELDS.map(([title,path,label,min,max,scale=1])=>{
    const heading=title!==group?(group?'</div></fieldset>':'')+`<fieldset><legend>${title}</legend><div class="setting-grid">`:'';group=title;
    return heading+`<label>${esc(label)}<input type="number" name="${path}" min="${min}" max="${max}" step="${path.includes('grades')||path.endsWith('min_listing_days')?'1':'any'}" required value="${get(value,path)*scale}"></label>`;
  }).join('')+'</div></fieldset>';$('settings-error').textContent='';
}
$('settings-open').addEventListener('click',()=>{if(!settings)return;fillSettings(settings);$('settings-dialog').showModal();});
$('settings-close').addEventListener('click',()=>$('settings-dialog').close());
$('settings-reset').addEventListener('click',()=>fillSettings(base));
$('swap-colors').addEventListener('click',()=>{const f=$('settings-form').elements;[f.rise.value,f.fall.value]=[f.fall.value,f.rise.value];});
$('settings-form').addEventListener('submit',event=>{
  event.preventDefault();const next=structuredClone(settings),f=event.target.elements;
  next.display.rise=f.rise.value;next.display.fall=f.fall.value;for(const [,path,,, ,scale=1] of FIELDS)set(next,path,Number(f.namedItem(path).value)/scale);
  try{
    const valid=validateSettings(next,base),rulesChanged=JSON.stringify(valid.gate)!==JSON.stringify(settings.gate);
    localStorage.setItem('market-watch-settings-v1',JSON.stringify(valid));settings=valid;applyColors(settings.display);$('settings-dialog').close();
    if(rulesChanged)configureGate();else render();
  }catch(e){$('settings-error').textContent=e.message;}
});
$('scan-mode').addEventListener('change',event=>{
  mode=event.target.value;page=0;exceptions.clear();
  if(settings){error='';configureGate();}else render();
  refreshIC();
});
function firstPage(){page=0;render();}
document.querySelectorAll('[data-source]').forEach(button=>button.addEventListener('click',()=>{
  source=button.dataset.source;
  document.querySelectorAll('[data-source]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  firstPage();
}));
$('refresh').addEventListener('click',()=>{if(source!=='IC')refreshGate();if(source!=='Gate')refreshIC();});
$('search').addEventListener('input',firstPage);
$('plans-only').addEventListener('change',firstPage);
$('details').addEventListener('change',()=>{exceptions.clear();render();});
$('markets').addEventListener('toggle',event=>{
  const key=event.target.dataset.key;
  if(!key||!event.target.isConnected)return;
  if(event.target.open!==$('details').checked)exceptions.add(key);else exceptions.delete(key);
},true);
function turn(delta){
  page+=delta;render();$('markets').scrollIntoView({block:'start'});
}
$('prev').addEventListener('click',()=>turn(-1));
$('next').addEventListener('click',()=>turn(1));
document.addEventListener('keydown',event=>{
  if(event.repeat||event.altKey||event.ctrlKey||event.metaKey||$('settings-dialog').open||
    event.target.matches('input[type=search],select'))return;
  const key=event.key.toLowerCase(),name={a:'all',g:'Gate',i:'IC'}[key];
  if(name)document.querySelector(`[data-source="${name}"]`).click();
  if(key==='m'){
    $('scan-mode').value=mode==='standard'?'intraday':'standard';
    $('scan-mode').dispatchEvent(new Event('change'));
  }
  const id={f:'plans-only',v:'details',p:'prev',n:'next',s:'settings-open'}[key];
  if(id)$(id).click();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden){client?.cancel();generation++;loadingGate=false;progress='';}else{if(settings)configureGate();refreshIC();}});
setInterval(refreshGate,60000);setInterval(refreshIC,10000);setInterval(clock,1000);
async function start(){
  render();refreshIC();
  try{const r=await fetch('./gate-config.json?v=risk-levels-3');if(!r.ok)throw Error('规则文件不可用');const config=await r.json();base=defaults(config);settings=loadSettings(config);applyColors(settings.display);configureGate();}
  catch(e){error=`无法加载 Gate 筛选规则：${e.message}`;render();}
}
start();
