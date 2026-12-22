'use strict';
/* iPad 版存储：IndexedDB 本地库（不联网、不依赖服务器）。
   DB: l1cam-lab-ipad  · kv: state / revision · files: 附件(meta+Blob) · meta: 导出锚点、提醒、恢复留底 */
window.LABCAM_IPAD=true;
function idbStore(){
  const DB_NAME='l1cam-lab-ipad',DB_VER=1;
  let db=null;
  let recs=new Map();            /* id → {meta, blob} */
  const urls=new Map();          /* id → objectURL */

  const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error||Error('IndexedDB 操作失败'))});
  const done=t=>new Promise((res,rej)=>{t.oncomplete=()=>res();t.onerror=()=>rej(t.error||Error('IndexedDB 事务失败'));t.onabort=()=>rej(t.error||Error('IndexedDB 事务中止'))});

  function openDB(){
    if(db) return Promise.resolve(db);
    return new Promise((res,rej)=>{
      if(!self.indexedDB) return rej(Error('当前浏览器不支持 IndexedDB'));
      let settled=false;
      const r=indexedDB.open(DB_NAME,DB_VER);
      /* 防御：个别情况下 open 的回调可能长时间不返回（旧页面未释放连接 / 浏览器忙）；超时给出明确提示，避免一直停在「正在打开本机数据库…」 */
      const timer=setTimeout(()=>{
        if(settled) return; settled=true;
        try{r.onupgradeneeded=r.onsuccess=r.onerror=r.onblocked=null}catch{}
        rej(Error('打开本机数据库超时（可能被其他标签页占用或浏览器正忙）。请关闭其他标签页后刷新重试；数据仍保存在本机，不会丢失。'));
      }, 8000);
      const finish=()=>{ if(settled) return; settled=true; clearTimeout(timer) };
      r.onupgradeneeded=()=>{
        const d=r.result;
        if(!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if(!d.objectStoreNames.contains('files')) d.createObjectStore('files');
        if(!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      };
      r.onsuccess=()=>{ finish(); db=r.result; res(db) };
      r.onerror=()=>{ finish(); rej(r.error||Error('IndexedDB 打开失败（Safari 无痕/隐私模式可能不可用）')) };
      r.onblocked=()=>{ finish(); rej(Error('IndexedDB 被另一个页面占用，请关闭其他标签页后重试')) };
    });
  }
  async function kvGet(k){const d=await openDB();const t=d.transaction('kv','readonly');return await req(t.objectStore('kv').get(k))}
  async function metaGet(k){const d=await openDB();const t=d.transaction('meta','readonly');return await req(t.objectStore('meta').get(k))}
  async function metaPut(k,v){const d=await openDB();const t=d.transaction('meta','readwrite');t.objectStore('meta').put(v,k);await done(t)}
  async function loadRecs(){
    const d=await openDB();
    const t=d.transaction('files','readonly');
    recs=new Map();
    await new Promise((res,rej)=>{
      const cur=t.objectStore('files').openCursor();
      cur.onsuccess=()=>{const c=cur.result;if(c){recs.set(c.key,c.value);c.continue()}else res()};
      cur.onerror=()=>rej(cur.error||Error('读取附件失败'));
    });
  }
  const revokeUrls=()=>{for(const u of urls.values()){try{URL.revokeObjectURL(u)}catch{}}urls.clear()};

  return {
    mode:'idb',
    label:'本机已保存 · 云端进度见账号与同步',

    async load(){
      await openDB();await loadRecs();
      const st=await kvGet('state'),rv=await kvGet('revision');
      return {revision:rv||0,state:st||null};
    },
    async save(next,base){
      const d=await openDB();
      const t=d.transaction(['kv','meta'],'readwrite');
      /* 完成回调必须在创建事务时立即挂好：若在 await 之后才挂 oncomplete，事务可能已先提交，导致 await finished 永不返回（保存卡死） */
      const finished=done(t); finished.catch(()=>{});
      const kv=t.objectStore('kv'),m=t.objectStore('meta');
      const cur=(await req(kv.get('revision')))||0;
      if(base!=null&&base!==cur){ try{t.abort()}catch{}; throw Error('另一个标签页/窗口已修改数据，请刷新后重试（未写入）') }
      const prev=await req(kv.get('state'));
      let oldSnaps=[];
      try{ oldSnaps=(await req(m.get('autoSnaps')))||[]; }catch{ oldSnaps=[] }
      if(!Array.isArray(oldSnaps)) oldSnaps=[];
      const rv=cur+1;
      kv.put(next,'state');kv.put(rv,'revision');
      /* 自动安全留底：覆盖前把上一版状态存入 meta.autoSnaps（最多保留最近 4 个不同 revision；单份超过 3MB 不留底以免占用配额）。
         用于「误删 / 误覆盖 / 误恢复」时在数据管理页一键找回；与科研数据同一 IndexedDB，不联网。 */
      try{
        if(prev){
          let size=0; try{size=JSON.stringify(prev).length}catch{size=0}
          if(size>0&&size<=3*1024*1024&&!oldSnaps.some(x=>x&&x.revision===cur)){
            oldSnaps.push({time:new Date().toISOString(),revision:cur,state:prev});
            m.put(oldSnaps.slice(-4),'autoSnaps');
          }
        }
      }catch{}
      await finished;window.dispatchEvent(new Event('labSaved'));
      return rv;
    },
    async putFile(file){
      await openDB();
      const buf=await file.arrayBuffer();
      const sha=await ZipB.sha256Hex(buf);
      const ext=(String(file.name||'').match(/\.[\w]{1,10}$/)||[''])[0].toLowerCase();
      const id='att-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
      const meta={id,name:file.name||'file',type:file.type||'application/octet-stream',size:file.size,uploadedAt:new Date().toISOString(),sha256:sha,file:id+ext};
      const rec={meta,blob:file};
      const d=await openDB();
      const t=d.transaction('files','readwrite');t.objectStore('files').put(rec,id);
      await done(t);
      recs.set(id,rec);
      return meta;
    },
    fileUrl(f){
      const rec=recs.get(f.id);
      if(!rec) return f.data||'';
      if(urls.has(f.id)) return urls.get(f.id);
      const u=URL.createObjectURL(rec.blob);urls.set(f.id,u);return u;
    },
    async fileData(f){
      const rec=recs.get(f.id);
      if(rec) return await blobToDataURL(rec.blob);
      if(f.data) return f.data;
      throw Error('附件不在本机库中: '+(f.name||f.id));
    },
    async health(){
      await openDB();await loadRecs();
      let bytes=0;for(const r of recs.values()) bytes+=(r.meta&&r.meta.size)||0;
      const rv=(await kvGet('revision'))||0;
      let est=null;try{if(navigator.storage&&navigator.storage.estimate){const e=await navigator.storage.estimate();est={usage:e.usage||0,quota:e.quota||0}}}catch{}
      return {idb:true,dataDir:'iPad 本机浏览器 IndexedDB（本机缓存）',isDefault:true,dbFile:'IndexedDB · '+DB_NAME,
        revision:rv,attachments:recs.size,attachmentBytes:bytes,backups:0,fullBackups:0,storage:est};
    },

    /* iPad 版专用接口（由 ipad-app.js 调用） */
    async metaGet(k){return await metaGet(k)},
    async metaPut(k,v){return await metaPut(k,v)},
    async listFileRecs(){await openDB();await loadRecs();return [...recs.values()].map(r=>({meta:r.meta,blob:r.blob}))},
    /* 整库替换（恢复完整备份用）：一次事务清空并写入 state/revision/files */
    async replaceAll(nextState,nextRev,fileEntries,sync){
      const d=await openDB();
      const t=d.transaction(['kv','files','meta'],'readwrite');
      const finished=done(t);finished.catch(()=>{});
      const cur=await req(t.objectStore('kv').get('revision'));
      if((cur||0)!==nextRev-1){t.abort();throw Error('本机版本已变化，请刷新');}
      if(sync)t.objectStore('meta').put(sync,'cloudBase');
      const kv=t.objectStore('kv'),fs=t.objectStore('files');
      kv.put(nextState,'state');kv.put(nextRev,'revision');
      fs.clear();
      for(const fe of fileEntries) fs.put({meta:fe.meta,blob:fe.blob},fe.meta.id);
      await finished;
      revokeUrls();
      recs.clear();
      for(const fe of fileEntries) recs.set(fe.meta.id,{meta:fe.meta,blob:fe.blob});
    },
    async revise(nextState){ /* 用当前 revision+1 写回整个 state（恢复/合并导入后调用） */
      const cur=((await kvGet('revision'))||0)+1;
      const d=await openDB();
      const t=d.transaction('kv','readwrite');t.objectStore('kv').put(nextState,'state');t.objectStore('kv').put(cur,'revision');
      await done(t);
      return cur;
    },

    /* 电脑端磁盘快照 / ZIP 目录 接口在 iPad 版不使用 */
    async backups(){return []},
    async fullBackups(){return []},
    snapshot(){throw Error('iPad 版不提供服务器快照；请使用「导出完整备份」')},
    backupText(){throw Error('iPad 版不提供服务器快照；请使用「导出完整备份」')},
    fullBackup(){throw Error('iPad 版请使用「导出完整备份（ZIP）」')},
    fullBackupBlob(){throw Error('iPad 版请使用「导出完整备份（ZIP）」')},
    restoreFull(){throw Error('iPad 版请使用数据管理页的「从完整备份 ZIP 恢复」')}
  };
}
