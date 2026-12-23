/* Private, per-MAL-name cross-device sync with offline-safe, idempotent changes. */
(function(root){
  'use strict';
  const {normalizeCode,normalizeLists,diffLists,applyChanges}=root.NimbusListSync;
  const vaultKey=user=>'nimbus-private-list-sync-v1:'+user;
  function randomHex(){
    return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  class ProfileListSync {
    constructor({storage,readLists,writeLists,onUpdate,onStatus,fetcher,locks}){
      this.storage=storage; this.readLists=readLists; this.writeLists=writeLists;
      this.onUpdate=onUpdate; this.onStatus=onStatus;
      this.fetcher=fetcher||((...args)=>fetch(...args)); this.locks=locks;
      this.active=new Map(); this.timers=new Map();
    }
    get(user){
      try{
        const data=JSON.parse(this.storage.getItem(vaultKey(user))||'null');
        if(!data||!normalizeCode(data.code)||!/^[a-f0-9]{32}$/.test(data.device||'')||!Number.isSafeInteger(data.nextSequence)||data.nextSequence<1)return null;
        return data;
      }catch{return null;}
    }
    set(user,data){this.storage.setItem(vaultKey(user),JSON.stringify(data));}
    setup(user,code,create){
      if(this.get(user))throw new Error('This MAL profile is already connected on this device.');
      if(!/^[a-z0-9_-]{1,32}$/.test(user))throw new Error('Enter a valid MAL username first.');
      const secret=create?randomHex():normalizeCode(code);
      if(!secret)throw new Error('Enter the pairing code from your other device.');
      this.set(user,{code:secret,device:randomHex(),create:Boolean(create),nextSequence:1,base:{plan:[],hidden:[]},pending:null,lastSyncedAt:0});
      this.onStatus(user,'Connecting…');
      return this.sync(user);
    }
    disconnect(user){
      clearTimeout(this.timers.get(user));this.timers.delete(user);
      this.storage.removeItem(vaultKey(user));
      this.onStatus(user,'This device is disconnected. Your local lists are preserved.');
    }
    pairingCode(user){
      const secret=this.get(user)?.code;
      return secret?'NIMBUS-'+secret.match(/.{1,8}/g).join('-'):'';
    }
    schedule(user,delay=300){
      if(!this.get(user))return;
      clearTimeout(this.timers.get(user));
      this.timers.set(user,setTimeout(()=>{this.timers.delete(user);void this.sync(user);},delay));
    }
    sync(user){
      if(!this.get(user))return Promise.resolve(false);
      if(this.active.has(user))return this.active.get(user);
      const execute=()=>this.exchange(user);
      const active=Promise.resolve().then(()=>this.locks?.request
        ? this.locks.request('nimbus-list-sync:'+user,{mode:'exclusive'},execute)
        : execute()
      ).catch(error=>{
        this.onStatus(user,error?.message||'Sync failed. Local lists are kept.');
        return false;
      }).finally(()=>this.active.delete(user));
      this.active.set(user,active);
      return active;
    }
    async exchange(user){
      const config=this.get(user);
      if(!config)return false;
      const local=normalizeLists(this.readLists(user));
      if(!config.pending){
        const changes=diffLists(config.base,local);
        if(changes.length){
          config.pending={sequence:config.nextSequence,changes,local};
          config.nextSequence++;
          this.set(user,config);
        }
      }
      const pending=config.pending;
      const sentLocal=pending?.local||local;
      const sequence=pending?.sequence||0;
      this.onStatus(user,'Syncing lists…');
      let result;
      try{
        const response=await this.fetcher('/api/list-sync?username='+encodeURIComponent(user),{
          method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+config.code},
          body:JSON.stringify({device:config.device,sequence,changes:pending?.changes||[],create:config.create}),
          cache:'no-store',signal:AbortSignal.timeout(10000)
        });
        result=await response.json().catch(()=>({}));
        if(!response.ok){
          if(response.status===404&&!config.create&&!config.lastSyncedAt){
            const latest=this.get(user);
            if(latest?.code===config.code&&latest?.device===config.device)this.storage.removeItem(vaultKey(user));
          }
          throw Error(result.message||'Sync is temporarily unavailable. Local lists are kept.');
        }
        if(!result.lists||!Array.isArray(result.lists.plan)||!Array.isArray(result.lists.hidden)||!Number.isSafeInteger(result.ack)||result.ack<sequence){
          throw Error('Sync response was incomplete. Local lists are kept and will retry.');
        }
      }catch(error){
        this.onStatus(user,error?.name==='TimeoutError'?'Sync timed out. Local lists are kept and will retry.':error.message||'Sync temporarily unavailable.');
        return false;
      }
      const latest=this.get(user);
      if(latest?.code!==config.code||latest?.device!==config.device)return false;
      const current=normalizeLists(this.readLists(user));
      const remote=normalizeLists(result.lists);
      // Preserve changes made locally while the network request was in flight.
      const duringRequest=diffLists(sentLocal,current);
      const merged=applyChanges(remote,duringRequest);
      const changed=diffLists(current,merged);
      if(changed.length)this.writeLists(user,merged);
      latest.base=remote;latest.pending=null;latest.create=false;
      latest.nextSequence=Math.max(latest.nextSequence,Number(result.ack||0)+1);
      latest.lastSyncedAt=Date.now();
      this.set(user,latest);
      this.onStatus(user,'Synced · '+new Date(latest.lastSyncedAt).toLocaleTimeString());
      if(changed.length)this.onUpdate(user,changed);
      if(diffLists(remote,merged).length)this.schedule(user);
      return true;
    }
  }
  root.NimbusProfileListSync=ProfileListSync;
})(globalThis);
