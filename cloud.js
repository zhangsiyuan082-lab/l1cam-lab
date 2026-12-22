'use strict';
(()=>{
const origin='https://lmhlvnzcvruwqcsaibwi.supabase.co',apikey='sb_publishable__qQQrSc-rdFANUFyBMSGgg_fftPuiWh';
const msg=t=>$('cloudMsg').textContent=t;
const sessionKey='l1cam-auth-v1';
let auth=JSON.parse(sessionStorage.getItem(sessionKey)||'null'),busy=false,timer,showingBlank=false;
const empty=s=>!['samples','experiments','operations','tasks'].some(k=>s[k]?.length);
const pullHint='本机暂无样本和实验记录。点「仅取回云端」下载记录和附件，不会上传空库';
// 仅跳过原始空白库的 ZIP。历史流水、设置改动、额外字段和独立附件也要保护。
async function pristine(s,local){
  if(local!==1||typeof SEED==='undefined'||s.audit?.length!==2||
     s.audit[0]?.kind!=='初始化'||s.audit[1]?.kind!=='首次初始化')return false;
  const data=({audit,createdAt,updatedAt,...rest})=>JSON.stringify(rest);
  return data(s)===data(Lab.validate(Lab.clone(SEED)))&&!(await Store.listFileRecs()).length;
}
function display(){
  $('cloudLogin').hidden=!!auth;
  $('cloudLogin').style.display=auth?'none':'flex';
  $('cloudTools').hidden=!auth;
  $('cloudWho').textContent=auth?.user.email||'';
  $('cloudPull').hidden=true;
  showingBlank=!!state&&empty(state);
  $('cloudSync').textContent=showingBlank?'仅取回云端':'立即同步';
  if(showingBlank){
    $('cloudPanel').open=true;
    msg(auth?pullHint:'本机暂无样本和实验记录，尚未查询云端。请先登录，再点「仅取回云端」');
  }else msg(auth?'已登录，请点击立即同步':'仅本机，未登录');
}
function session(a){
  auth=a?{user:{id:a.user.id,email:a.user.email},access_token:a.access_token,refresh_token:a.refresh_token,expires_at:a.expires_at}:null;
  if(auth)sessionStorage.setItem(sessionKey,JSON.stringify(auth));else sessionStorage.removeItem(sessionKey);
  display();
}
async function api(path,body,raw=false){
  const headers={apikey};
  if(!path.startsWith('/auth/v1/token'))headers.Authorization='Bearer '+auth.access_token;
  if(body)headers['Content-Type']=raw?'application/octet-stream':'application/json';
  const r=await fetch(origin+path,{headers,method:body?'POST':'GET',body:body?(raw?body:JSON.stringify(body)):undefined,cache:'no-store',signal:AbortSignal.timeout(90000)});
  if(!r.ok){
    const err=await r.json().catch(()=>({}));
    throw Error(r.status===409||err.code==='PT409'?'云端版本变化，请再次核对':path.includes('/token')?'登录失败，请检查实验账号或重新登录':'云端请求失败 '+r.status+' '+(err.code||''));
  }
  return raw?r.blob():r.status===204?null:r.json();
}
async function run(fn){
  if(busy)return;
  busy=true;
  $('cloudPanel').querySelectorAll('button').forEach(b=>b.disabled=true);
  try{await fn()}catch(e){msg(e instanceof TypeError?'网络未连接，保留本机数据，稍后重试':e.message)}
  finally{busy=false;$('cloudPanel').querySelectorAll('button').forEach(b=>b.disabled=false)}
}
function schedule(){if(auth){clearTimeout(timer);timer=setTimeout(()=>sync(),1200)}}
const filesOf=s=>s.experiments.flatMap(e=>e.files||[]).filter(f=>!f.data);
const hash=async b=>ZipB.sha256Hex(await b.arrayBuffer());
function objectPath(f){
  if(!/^[a-f0-9]{64}$/i.test(f.sha256))throw Error('附件缺少有效校验值，请重新导入原文件');
  return '/storage/v1/object/l1cam-files/'+auth.user.id+'/'+f.sha256;
}
async function push(s,base){
  const local=new Map((await Store.listFileRecs()).map(r=>[r.meta.id,r.blob]));
  const sent=new Set(base.files||[]);
  for(const f of filesOf(s)){
    if(sent.has(f.sha256))continue;
    const b=local.get(f.id),path=objectPath(f);
    if(!b||await hash(b)!==f.sha256)throw Error('本机附件缺失或已变更，已暂停上传');
    try{await api(path,b,true)}catch(e){
      if(await hash(await api(path,undefined,true))!==f.sha256)throw e;
    }
    sent.add(f.sha256);
  }
  const remote=await api('/rest/v1/rpc/l1cam_save',{expected_revision:base.remote,new_snapshot:s});
  if(remote!==base.remote+1)throw Error('写入结果待核实，请重新同步');
  return remote;
}
function unsafeToRefresh(){return window.labDraftDirty?.()||!$('modal').hidden||!!document.querySelector('#view :focus')||location.hash.startsWith('#/exp/')}
async function sync(manual=false,take=false,pullOnly=false){
  if(!auth||!state||Store?.mode!=='idb')return;
  return run(async()=>{
    if(!navigator.onLine)return msg('离线，本机修改保留至联网');
    if(manual)msg('正在核对本机和云端版本…');
    const base=await Store.metaGet('cloudBase'),owner=auth.user.id,local=revision,s=Lab.clone(state);
    const blank=empty(s);
    if(pullOnly&&!blank){display();return msg('本机已有记录，请重新核对同步方向')}
    if(base&&base.owner!==owner)throw Error('本机已绑定其他账号，已阻止同步。请换用独立浏览器配置');
    if((await Store.load()).revision!==local)throw Error('其他窗口已修改，请刷新后同步');
    if(!base&&!manual)return msg(blank?pullHint:'点击立即同步，确认首次同步方向');
    if(auth.expires_at<Date.now()/1000+90){
      const fresh=await api('/auth/v1/token?grant_type=refresh_token',{refresh_token:auth.refresh_token});
      if(fresh.user.id!==owner)throw Error('登录身份变化，请退出');
      session(fresh);
      msg('正在核对云端版本…');
    }
    const endpoint='/rest/v1/l1cam_workspace?owner_id=eq.'+owner+'&select=revision';
    const remote=(await api(endpoint))[0]?.revision||0;
    $('cloudPull').hidden=true;
    if(base&&local<base.local)throw Error('本机窗口过期，请刷新');
    if(base&&remote<base.remote)throw Error('云端版本回退，已暂停');
    if(!base&&!remote){
      if(blank)return msg('本机暂无记录，此账号也未查到云端版本。请核对账号或在主设备恢复完整 ZIP');
      if(!confirm('云端为空。将本机 '+s.samples.length+' 条样本、'+s.experiments.length+' 个实验及附件同步至 '+auth.user.email+'，并开启自动同步？'))return msg('尚未开启同步');
    }else if(!base||remote>base.remote||blank){
      if(base&&base.local!==local&&!take){
        $('cloudPull').hidden=false;
        if(blank&&remote===base.remote)return msg('本机已变为空库，已阻止上传。请先备份本机并取回云端版本');
        return msg('两端均有修改，已暂停。先导出本机 ZIP，核对后再取回云端');
      }
      if(blank&&!manual)return msg(pullHint);
      if(unsafeToRefresh())return msg('云端有更新，请先保存草稿并返回总览');
      msg('正在读取云端记录…');
      const row=(await api(endpoint+',snapshot'))[0];
      if(!row||row.revision!==remote)throw Error('版本变化，请重试');
      const next=Lab.validate(row.snapshot);
      const files=filesOf(next),firstPull=!base&&blank&&await pristine(s,local);
      if(firstPull){
        if(!confirm('云端有 '+next.samples.length+' 条样本、'+next.experiments.length+' 个实验、'+files.length+' 个附件。仅下载到本机并开启后续自动同步？本次不会上传。'))return msg('已取消取回，本机和云端均未更改');
      }else if(!base||take||blank){
        if(!manual||!confirm('云端有 '+next.samples.length+' 条样本、'+next.experiments.length+' 个实验。下载本机完整备份并用云端替换本机？'))return msg('等待确认，未替换本机');
        const zip=await IpadApp.buildFullZip('before-cloud');
        download(zip.name,zip.blob,'application/zip');
        if(!confirm('请确认备份 ZIP 已保存。继续会替换本机记录和附件。'))return msg('已取消替换');
      }
      const entries=[];
      for(const f of files){
        msg('正在下载并校验附件 '+(entries.length+1)+' / '+files.length+'，请保持页面打开');
        const b=await api(objectPath(f),undefined,true);
        if(await hash(b)!==f.sha256)throw Error('附件校验失败，未替换本机');
        entries.push({meta:f,blob:new Blob([b],{type:f.type||'application/octet-stream'})});
      }
      if(firstPull&&(await Store.listFileRecs()).length)return msg('本机新增附件，已暂停取回，请先备份');
      if(local!==revision||unsafeToRefresh())return msg('本机正在编辑，已暂停下载');
      msg('校验完成，正在保存到本机…');
      await Store.replaceAll(next,local+1,entries,{owner,remote,local:local+1,files:files.map(f=>f.sha256)});
      location.reload();return;
    }else if(local===base.local)return msg('已同步 · 云端版本 '+remote);
    if(blank||pullOnly||take)return msg('已阻止上传，云端未更改');
    if((await Store.load()).revision!==local)throw Error('其他窗口已修改，请刷新后同步');
    msg('上传中…');
    const current=await Store.metaGet('cloudBase');
    if(current?.owner!==base?.owner||current?.remote!==base?.remote)throw Error('其他窗口正在同步，请刷新核对');
    const saved=await push(s,base||{remote:0});
    await Store.metaPut('cloudBase',{owner,remote:saved,local,files:filesOf(s).map(f=>f.sha256)});
    msg(local===revision?'已同步 · 云端版本 '+saved:'本机有新修改，等待同步');
    if(local!==revision)schedule();
  });
}
$('cloudLogin').onsubmit=e=>{
  e.preventDefault();
  run(async()=>{
    const email=$('cloudEmail').value.trim(),password=$('cloudPass').value;
    $('cloudPass').value='';
    session(await api('/auth/v1/token?grant_type=password',{email,password}));
  });
};
$('cloudExit').onclick=()=>run(async()=>{
  try{await api('/auth/v1/logout?scope=local',{})}finally{session(null)}
});
$('cloudPull').onclick=()=>sync(true,true);
$('cloudSync').onclick=()=>sync(true,false,showingBlank);
display();
// 本机数据库可能在 cloud.js 执行后才打开。首次读取已有库时不会触发 labSaved。
if(!state||!revision){
  const ready=new MutationObserver(()=>{
    if(!state||!revision)return;
    ready.disconnect();
    if(!busy)display();
    schedule();
  });
  ready.observe($('status'),{childList:true});
}
addEventListener('labSaved',()=>{
  // save() 发出事件后调用方才更新 state。
  setTimeout(()=>{if(!busy&&state&&empty(state)!==showingBlank)display()},0);
  schedule();
});
addEventListener('online',schedule);
addEventListener('focus',schedule);
setInterval(()=>!document.hidden&&sync(),45000);
schedule();
})();
