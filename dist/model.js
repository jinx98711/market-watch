import {trackedIC} from './ic-symbols.js';
import {DEFAULT_DISPLAY} from './settings.js?v=risk-levels-3';
import {compareOpportunities} from './ranking.js?v=opportunity-quality-1';
export function fresh(now, timestamp, ttl) {return Number.isFinite(timestamp) && timestamp>0 && now-timestamp>=-5 && now-timestamp<=ttl;}
export function momentum(signed,grades=DEFAULT_DISPLAY.grades) {
  if(!Number.isFinite(signed)||Math.abs(signed)>100)return {label:'—',strength:'',score:null};
  const score=Math.abs(signed),strength=score>=grades.strong?'强':score>=grades.medium?'中':score>=grades.weak?'弱':'中性';
  return {score,strength,tone:strength==='中性'?'neutral':signed>0?'rise':'fall',directionText:strength==='中性'?'中性':signed>0?'↑ 多头':'↓ 空头',levelLabel:{强:'强势',中:'中等',弱:'偏弱',中性:'盘整'}[strength],label:strength==='中性'?`中性 ${score}`:`${signed>0?'多':'空'} ${score} ${strength}`};
}
// Only explicit market directions get a market color; labels such as “不做多” are not signals.
export function marketTone(direction){
  if(direction===1||direction==='↑多')return 'rise';
  if(direction===-1||direction==='↓空')return 'fall';
  return 'neutral';
}
export function opportunityTone(row,plan=recommendation(row)){
  return !plan?'neutral':plan.confirmed?marketTone(row.direction):'pending';
}
export function trend(row){
  if(!row.live)return {label:'暂停',tone:'paused'};
  const [,h1,h4]=row.periods||[];
  if(h1==='↑多'&&h4===h1)return {label:'偏多',tone:'rise'};
  if(h1==='↓空'&&h4===h1)return {label:'偏空',tone:'fall'};
  return {label:'观望',tone:'neutral'};
}
const price=value=>typeof value==='string'&&value.trim()!==''&&Number.isFinite(Number(value))&&Number(value)>0;
const levels=(value,separator)=>typeof value==='string'&&value.split(separator).length<=2&&value.split(separator).every(price);
function synchronized(row){
  return row.live && levels(row.price,'/') && Array.isArray(row.periods) &&
    row.periods.length===3 && row.periods.every(p=>['↑多','↓空','盘整'].includes(p));
}
export function statusLabel(row,plan=recommendation(row)){
  if(!row.live||!levels(row.price,'/'))return row.source==='IC'?'无新报价':'暂停';
  if(!synchronized(row)||row.incomplete)return '同步中';
  if(!plan)return row.source==='IC'?'无预案':'等待';
  const side=row.direction>0?'多':'空';
  return (!plan.confirmed?'待确认·':row.source==='IC'?'结构确认·':'达标·做')+side;
}
export function recommendation(row){
  const validState=row.source==='IC'?row.state==='structure':row.source==='Gate'&&['ready','watch'].includes(row.state);
  if(!synchronized(row)||![-1,1].includes(row.direction)||!validState||
    !levels(row.entry,'~')||!price(row.stop)||!levels(row.take,'/'))return null;
  const confirmed=row.source==='IC'?row.structure_confirmed===true:row.state==='ready';
  return {entry:row.entry,stop:row.stop,take:row.take,confirmed};
}
export function view(snapshot, now=Date.now()/1000) {
  if(!snapshot||snapshot.schema!==1||!Array.isArray(snapshot.rows))return {sources:{},rows:[],ready:0,stale:true};
  const independent=snapshot.mode==='gate-direct',running=independent||fresh(now,snapshot.generated_at,95),sources={};
  for(const name of ['Gate','IC']){
    const state=snapshot.sources?.[name]||{};
    sources[name]={live:running&&state.state==='正常'&&fresh(now,state.updated,name==='Gate'?150:45),updated:state.updated||0};
  }
  const rows=snapshot.rows.filter(row=>row.source!=='IC'||trackedIC(row.symbol)).map(row=>{
    const live=!!sources[row.source]?.live&&row.valid_until>0&&now<=row.valid_until;
    const plan=recommendation({...row,live});
    const state=plan?row.state:'wait';
    const incomplete=live&&!!row.direction&&!plan;
    return {...row,live,state,incomplete,direction:plan?row.direction:0,
      price:live&&levels(row.price,'/')?row.price:'—',bid:live?row.bid||'—':'—',ask:live?row.ask||'—':'—',periods:live&&Array.isArray(row.periods)&&row.periods.length===3?row.periods:['等待','等待','等待'],
      net_rr:plan?row.net_rr??null:null,entry_distance_atr:plan?row.entry_distance_atr??null:null,
      reference_rr:live&&row.source==='IC'&&state==='structure'&&row.direction&&Number.isFinite(row.reference_rr)&&row.reference_rr>0
        ? row.reference_rr : null,
      structure_confirmed:state==='structure'&&row.structure_confirmed===true,
      crosses:live?row.crosses||{}:{},momentum:live?row.momentum:null,ratio:live?row.ratio:null,entry:plan?row.entry:'—',stop:plan?row.stop:'—',take:plan?row.take:'—',
      reason:incomplete?'预案数据不完整，等待同步':live||sources[row.source]?.live&&row.valid_until===0?row.reason:independent&&row.source==='Gate'?'Gate 行情或计划已过期，等待直连更新':'行情或同步已过期，暂停观察；等待电脑恢复更新'};
  });
  return {sources,rows,ready:rows.filter(r=>r.state==='ready').length,stale:independent?!sources.Gate.live&&!sources.IC.live:!running};
}
const favorites=['XAUUSD','USTEC','US30','US500','USDJPY','EURUSD'];
function favorite(row){
  if(!synchronized(row))return Infinity;
  const symbol=row.symbol.toUpperCase().split(/[.#+_-]/,1)[0];
  const index=favorites.indexOf(({GOLD:'XAUUSD',NAS100:'USTEC',US100:'USTEC'})[symbol]||symbol);
  return index<0?favorites.length:index;
}
export function filterRows(rows,source,search,plansOnly){
  const q=search.trim().toUpperCase(),plans=[],ic=[],gate=[];
  for(const row of rows){
    if((source!=='all'&&row.source!==source)||!row.symbol.toUpperCase().includes(q))continue;
    if(recommendation(row))plans.push(row);
    else if(!plansOnly)(row.source==='IC'?ic:gate).push(row);
  }
  plans.sort(compareOpportunities);
  ic.sort((a,b)=>favorite(a)-favorite(b));
  // Match the terminal's mixed view before grouping quotes on each page.
  const result=[...plans];
  for(let i=0;i<Math.max(ic.length,gate.length);i++){
    if(ic[i])result.push(ic[i]);
    if(gate[i])result.push(gate[i]);
  }
  return result;
}
export function planSummary(rows){
  const plans=rows.filter(row=>recommendation(row));
  const ready=plans.filter(r=>r.state==='ready').length;
  const confirmed=plans.filter(r=>r.source==='IC'&&r.structure_confirmed===true).length;
  return {top:plans[0],ready,confirmed,pending:plans.length-ready-confirmed};
}
export function snapshotURLs(base,now=Date.now()/1000){
  const bucket=Math.floor((now-6)/20);
  return [bucket,bucket-1].map(value=>new URL(`${value}.json`,base).href);
}
export function combineDirect(gate,ic){
  const placeholders=favorites.map(symbol=>({source:'IC',symbol,price:'—',periods:['等待','等待','等待'],state:'wait',direction:0,momentum:null,ratio:null,entry:'—',stop:'—',take:'—',reason:'IC 需要电脑运行 MT5；当前同步不可用',updated:0,valid_until:0}));
  const icRows=ic?.rows?.filter(row=>row.source==='IC'&&trackedIC(row.symbol))||placeholders;
  const rows=[...(gate?.rows||[]),...icRows];
  return {schema:1,mode:'gate-direct',generated_at:gate?.generated_at||0,sources:{Gate:gate?.source||{state:'暂停',updated:0},IC:ic?.sources?.IC||{state:'暂停',updated:0}},
    screening:{Gate:gate?.screening||{evaluated:0,ready:0,watch:0,structure:0},IC:ic?.screening?.IC||{evaluated:0,ready:0,watch:0,structure:0}},rows};
}
