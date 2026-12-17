// Measurements refer to one specific post or search property, never to an inferred cross-network audience.
export function anKey(r){
  const account=r.source==='gsc'&&r.property?.startsWith('sc-creator-profile:')?'':r.account;
  return JSON.stringify([r.source,r.channel,account,r.type,r.property||r.url,r.periodKind??null,r.origin??null,r.coverage??null]);
}
export function anLatest(rows){
  const out=new Map();
  for(const r of rows){
    const k=anKey(r),old=out.get(k);
    if(!old||r.end>old.end||r.end===old.end&&r.start<old.start)out.set(k,r);
  }
  return [...out.values()];
}
export function anValue(data,key){
  if(key==='ctr')return data?.impressions>0&&data.clicks!=null?Math.round(data.clicks*10000/data.impressions)/100:null;
  return data?.[key]??null;
}
export function anRank(rows,key){
  return anLatest(rows).filter(r=>anValue(r.metrics,key)!=null)
    .sort((a,b)=>(anValue(b.metrics,key)-anValue(a.metrics,key))*(key==='position'?-1:1)||b.end.localeCompare(a.end));
}
export function anHistory(rows,target,key){
  const latest=target,scope=anKey(latest);
  if(latest.source==='gsc'&&latest.daily?.length){
    const byDay=new Map(latest.daily.map(d=>[d.date,anValue(d,key)]));
    const dates=[];
    // Cap the rendered window, retaining the complete data for export.
    const end=Date.parse(latest.end),start=Math.max(Date.parse(latest.start),end-89*86400000);
    for(let t=start;t<=end;t+=86400000){
      const date=new Date(t).toISOString().slice(0,10);
      dates.push({label:date,value:byDay.get(date)??null});
    }
    return {daily:true,points:dates,capped:start>Date.parse(latest.start)};
  }
  const ordered=rows.filter(r=>anKey(r)===scope).sort((a,b)=>a.end.localeCompare(b.end)||b.start.localeCompare(a.start));
  return {daily:false,points:ordered.slice(-60).map(r=>({label:r.end,from:r.start,value:anValue(r.metrics,key)})),capped:ordered.length>60};
}
export function anPostSeries(dates,today,days){
  const day=86400000,end=Date.parse(today);
  const first=dates.reduce((min,x)=>x<min?x:min,today);
  const start=days?end-(days-1)*day:Math.min(Date.parse(first),end-6*day);
  const length=Math.round((end-start)/day)+1;
  const step=length<=45?1:length<=210?7:Math.ceil(length/32);
  const points=[];
  for(let t=start;t<=end;t+=step*day){
    const date=stamp=>new Date(stamp).toISOString().slice(0,10);
    points.push({from:date(t),label:date(Math.min(end,t+(step-1)*day)),value:0});
  }
  for(const d of dates){
    const t=Date.parse(d);
    if(t>=start&&t<=end)points[Math.floor((t-start)/day/step)].value++;
  }
  return {step,points};
}
export function anMax(values){
  const max=values.reduce((m,x)=>Math.max(m,x??0),0);
  if(max===0)return 1;
  const scale=10**Math.floor(Math.log10(max));
  return [1,1.5,2,2.5,3,4,5,6,8,10].map(i=>i*scale).find(x=>x>=max)??max;
}

// Compare rates for individual posts. Exposure and saves must come from one snapshot.
function anBasis(m){return m?.impressions!=null?"impressions":m?.views!=null?"views":null;}
function anSnapshotKey(r){return JSON.stringify([anKey(r),r.start,r.end]);}
function anComparable(row,focus){
  if(!row||!focus||row.source!=="native"||row.type!=="post"||focus.source!==row.source||focus.type!==row.type||row.channel!==focus.channel||row.account!==focus.account||
     row.start!==focus.start||row.end!==focus.end||anBasis(row.metrics)!==anBasis(focus.metrics)||row.periodKind!==focus.periodKind||row.origin!==focus.origin||row.coverage!==focus.coverage)return false;
  const identified=focus.account?.trim() && ["period","lifetime"].includes(focus.periodKind) && ["csv","api","manual"].includes(focus.origin) && ["reported","complete"].includes(focus.coverage);
  return Boolean(identified)||anKey(row)===anKey(focus);
}
export function anSaveComparison(rows,current){
  const result={basis:null,currentRate:null,group:[],medianExposure:null,medianRate:null,
    validLikes:0,moreSaved:0,windowDays:null};
  const native=r=>r?.source==='native'&&r.type==='post';
  if(!native(current))return result;
  const focus=current;
  const validDate=v=>typeof v==="string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
  if(!validDate(focus.start)||!validDate(focus.end)||focus.end<focus.start)return result;
  const count=v=>Number.isSafeInteger(v)&&v>=0;
  const basis=result.basis=anBasis(focus.metrics);
  result.windowDays=1+(Date.parse(focus.end)-Date.parse(focus.start))/86400000;
  if(!basis)return result;
  // Never substitute a newer snapshot for the one the user selected.
  const scoped=new Map(rows.filter(r=>anComparable(r,focus)).map(r=>[anKey(r),r]));
  scoped.set(anKey(focus),focus);
  for(const row of scoped.values()){
    const exposure=row.metrics[basis],saves=row.metrics.saves;
    if(!count(exposure)||exposure===0||!count(saves))continue;
    const rate=saves*100/exposure;
    const likes=count(row.metrics.likes)?row.metrics.likes:null;
    if(row===focus)result.currentRate=rate;
    if(likes!==null){
      result.validLikes++;
      if(saves>likes)result.moreSaved++;
    }
    result.group.push({row,exposure,saves,rate,likes});
  }
  if(result.group.length>=2){
    const median=field=>{
      const values=result.group.map(entry=>entry[field]).sort((a,b)=>a-b);
      const mid=Math.floor(values.length/2);
      return values.length%2?values[mid]:(values[mid-1]+values[mid])/2;
    };
    result.medianExposure=median('exposure');
    result.medianRate=median('rate');
  }
  return result;
}
