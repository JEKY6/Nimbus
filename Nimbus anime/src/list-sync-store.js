import '../site/list-sync.js';

const {normalizeCode,normalizeChanges,applyChanges,normalizeLists}=globalThis.NimbusListSync;
const MAX_PAYLOAD=5_000_000;
const MAX_STORED=7_000_000;
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{
  'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
}});

async function readPayload(request){
  if(Number(request.headers.get('Content-Length'))>MAX_PAYLOAD)return null;
  try{
    const text=await request.text();
    if(text.length>MAX_PAYLOAD)return null;
    return JSON.parse(text);
  }catch{return null;}
}

export class NimbusListSyncStore {
  constructor(ctx){this.storage=ctx.storage;}
  async fetch(request){
    if(request.method!=='POST')return response({message:'Method not allowed.'},405);
    const payload=await readPayload(request), changes=normalizeChanges(payload?.changes);
    const device=payload?.device, sequence=payload?.sequence;
    if(!changes||!/^[a-f0-9]{32}$/.test(device||'')||!Number.isSafeInteger(sequence)||sequence<0
      ||(sequence===0&&changes.length))return response({message:'Invalid sync request.'},400);
    try{
      // The single state document is committed atomically, including the per-device acknowledgement.
      return await this.storage.transaction(async txn=>{
        const stored=await txn.get('profile');
        if(!stored&&!payload.create)return response({message:'Pairing code not found for this MAL username.'},404);
        const state=stored||{lists:{plan:[],hidden:[]},devices:{},revision:0};
        const ack=Number(state.devices[device])||0;
        if(sequence>ack){
          state.lists=applyChanges(state.lists,changes);
          state.devices[device]=sequence;
          state.revision++;
        }
        if(!stored||sequence>ack){
          if(state.lists.plan.length>10000||state.lists.hidden.length>10000||new TextEncoder().encode(JSON.stringify(state)).byteLength>MAX_STORED){
            return response({message:'This synced list is too large.'},413);
          }
          await txn.put('profile',state);
        }
        return response({lists:normalizeLists(state.lists),revision:state.revision,ack:state.devices[device]||0});
      });
    }catch{
      return response({message:'Cloud storage is temporarily unavailable. Local lists are kept and will retry.'},503);
    }
  }
}

export async function handleListSync(request,env){
  if(request.method!=='POST')return response({message:'Method not allowed.'},405);
  const username=new URL(request.url).searchParams.get('username')?.trim().toLowerCase();
  const token=normalizeCode((request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,''));
  if(!username||!/^[a-z0-9_-]{1,32}$/.test(username)||!token)return response({message:'A valid MAL username and pairing code are required.'},401);
  if(!env?.NIMBUS_LIST_SYNC)return response({message:'List sync is temporarily unavailable.'},503);
  const payload=await readPayload(request);
  if(!payload)return response({message:'Invalid sync request.'},400);
  // A public MAL username alone cannot address a vault. The private code never enters storage or diagnostics.
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`nimbus-lists-v1:${username}:${token}`));
  const name=[...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  try{
    const stub=env.NIMBUS_LIST_SYNC.get(env.NIMBUS_LIST_SYNC.idFromName(name));
    return await stub.fetch('https://list-sync.internal/v1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  }catch{
    return response({message:'Cloud storage is temporarily unavailable. Local lists are kept and will retry.'},503);
  }
}
