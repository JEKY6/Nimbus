/* Shared, deterministic list operations for browser and Worker. */
(function(root){
  'use strict';
  function normalizeCode(value){
    const text=String(value||'').trim().replace(/^NIMBUS[-\s]*/i,'').replace(/[-\s]/g,'').toLowerCase();
    return /^[a-f0-9]{32}$/.test(text)?text:'';
  }
  function entryId(value){
    const id=Number(typeof value==='number'?value:value?.id);
    return Number.isSafeInteger(id)&&id>0?id:0;
  }
  function normalizeEntry(value,list){
    const id=entryId(value);if(!id)return null;
    const entry={id};
    if(value&&typeof value==='object'){
      if(typeof value.title==='string')entry.title=value.title.slice(0,350);
      if(typeof value.cover==='string'&&value.cover.length<=500){
        try{
          const url=new URL(value.cover);
          if(url.protocol==='https:'&&(url.hostname==='myanimelist.net'||url.hostname.endsWith('.myanimelist.net')||url.hostname==='myanimelist.cdn-dena.com'))entry.cover=value.cover;
        }catch{}
      }
      if(typeof value.format==='string')entry.format=value.format.slice(0,32);
      if(Number.isFinite(Number(value.savedAt))&&Number(value.savedAt)>0)entry.savedAt=Number(value.savedAt);
      if(list==='hidden'&&Array.isArray(value.familyIds)){
        const familyIds=[...new Set(value.familyIds.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))].slice(0,100);
        if(familyIds.length){entry.familyIds=familyIds;if(familyIds.length>1)entry.hiddenScope='franchise';}
      }
    }
    return entry;
  }
  function normalizeLists(value){
    const output={plan:[],hidden:[]};
    for(const list of Object.keys(output)){
      const seen=new Set();
      for(const row of Array.isArray(value?.[list])?value[list]:[]){
        const entry=normalizeEntry(row,list);
        if(entry&&!seen.has(entry.id)){seen.add(entry.id);output[list].push(entry);}
      }
    }
    return output;
  }
  function diffLists(before,after){
    const oldLists=normalizeLists(before),newLists=normalizeLists(after),changes=[];
    for(const list of ['plan','hidden']){
      const old=new Map(oldLists[list].map(entry=>[entry.id,entry]));
      const next=new Map(newLists[list].map(entry=>[entry.id,entry]));
      for(const id of old.keys())if(!next.has(id))changes.push({list,id,entry:null});
      for(const entry of next.values())if(JSON.stringify(old.get(entry.id))!==JSON.stringify(entry))changes.push({list,id:entry.id,entry});
    }
    return changes;
  }
  function normalizeChanges(value){
    if(!Array.isArray(value)||value.length>40000)return null;
    const changes=[];
    for(const row of value){
      if(!['plan','hidden'].includes(row?.list)||!Number.isSafeInteger(row?.id)||row.id<=0)return null;
      const entry=row.entry===null?null:normalizeEntry(row.entry,row.list);
      if(row.entry!==null&&(!entry||entry.id!==row.id))return null;
      changes.push({list:row.list,id:row.id,entry});
    }
    return changes;
  }
  function applyChanges(lists,changes){
    const current=normalizeLists(lists);
    for(const change of changes){
      const list=current[change.list];
      if(!change.entry){
        current[change.list]=list.filter(entry=>entry.id!==change.id);
        continue;
      }
      let entry=normalizeEntry(change.entry,change.list);
      if(change.list==='hidden'){
        const ids=new Set([entry.id,...(entry.familyIds||[])]);
        const overlap=list.filter(other=>other.id!==entry.id&&[other.id,...(other.familyIds||[])].some(id=>ids.has(id)));
        for(const other of overlap)for(const id of [other.id,...(other.familyIds||[])])ids.add(id);
        if(ids.size>1)entry={...entry,familyIds:[...ids].slice(0,100),hiddenScope:'franchise'};
        current.hidden=list.filter(other=>other.id!==entry.id&&!overlap.includes(other));
      }else current.plan=list.filter(other=>other.id!==entry.id);
      current[change.list].unshift(entry);
    }
    for(const list of ['plan','hidden'])current[list].sort((a,b)=>(b.savedAt||0)-(a.savedAt||0));
    return current;
  }
  root.NimbusListSync={normalizeCode,normalizeLists,diffLists,normalizeChanges,applyChanges};
})(globalThis);
