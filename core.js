'use strict';
/* L1CAM Lab Manager V0.2 · 核心业务逻辑（浏览器与 Node 共用，无外部依赖） */
const Lab = (()=>{
const clone=x=>JSON.parse(JSON.stringify(x));
const r3=n=>Math.round(n*1000)/1000;
const EPS=1e-9;
const TYPES=['活细胞','冻存','蛋白','待上样蛋白','RNA','cDNA','细胞沉淀','外购'];
const LIQUID=['蛋白','待上样蛋白','RNA','cDNA','外购'];
const DEFAULT_SETTINGS={techSdLimit:0.5,ntcCtLimit:38,lowVolume:10,lowQty:1};
const CELL_LINES=[{code:'A',name:'A2780'},{code:'A-D',name:'A2780/DDP'},{code:'S',name:'SKOV3'},{code:'S-D',name:'SKOV3/DDP'},{code:'OV3',name:'OVCAR3'}];
/* V0.3：WB 公共条件（所有胶默认继承；单胶可覆盖差异项）与个人常规模板（V0.4 增冷却字段） */
const WB_CONDS_LEGACY=[['gelConc','凝胶浓度'],['voltage','电泳电压/时间'],['runBuffer','电泳液/冷却'],['transferMethod','转膜方式'],['transferCond','转膜条件'],['transferBuffer','转膜液/冷却']];
const DEFAULT_WB_TEMPLATE={gelPct:'6%',castMin:'25',stackV:'80',stackMin:'30',runCool:'冰盒',sepV:'120',sepMin:'60',transferMode:'湿转',transferCur:'250 mA',transferTime:'2.5 h',transferCool:'冰盒＋泡沫箱加冰',membrane:'0.45 μm PVDF',block:'1 h',primary:'L1CAM 室温 1 h',wash:'10 min × 3',secondary:'30 min',develop:'ECL 1:1'};
/* 按样本类型的常用操作（下拉）；transform 非空表示该用途会产生新样本，走转化登记 */
const OP_PURPOSES={
  '蛋白':[['WB上样',''],['BCA定量',''],['分装','分装'],['其他','']],
  '待上样蛋白':[['WB上样',''],['分装','分装'],['其他','']],
  'RNA':[['逆转录','逆转录'],['RNA定量',''],['分装','分装'],['其他','']],
  'cDNA':[['qPCR',''],['稀释','稀释'],['分装','分装'],['其他','']],
  '冻存':[['复苏','复苏'],['转移',''],['其他','']],
  '活细胞':[['传代','传代'],['提蛋白','蛋白提取'],['提RNA','RNA提取'],['冻存','冻存'],['其他','']],
  '细胞沉淀':[['提蛋白','蛋白提取'],['提RNA','RNA提取'],['其他','']],
  '外购':[['WB上样',''],['其他','']],
};
const DENAT_TEMPS=['室温','37℃','50℃','55℃','70℃','75℃','95℃','100℃','未知'];
const LOADING_STATES=['1×','2×','5×','未加','未知'];
const PROTEIN_ATTRS=['denatTemp','denatTime','bcaConc','loading','loadingFold','loadingStock','rawVolume','loadingVol'];
const DATA_VERSION=4;
const PROTEIN_TYPES=['蛋白','待上样蛋白'];
const optNum0=v=>v===''||v==null?null:(Number.isFinite(Number(v))?Number(v):null);

/* ---------- V0.4：WB 七个执行阶段（阶段级确认，取代单一 actualConfirmed 布尔） ---------- */
/* 每个阶段：key 唯一、label 中文名、conds 该阶段涉及的 WB 条件键（用于按阶段确认参数） */
const WB_STAGES=[
  {key:'cast',label:'制胶',conds:['gelPct','castMin']},
  {key:'electrophoresis',label:'电泳（浓缩胶＋分离胶）',conds:['stackV','stackMin','sepV','sepMin','runCool']},
  {key:'transfer',label:'转膜',conds:['transferMode','transferCur','transferTime','transferCool','membrane']},
  {key:'block',label:'封闭',conds:['block']},
  {key:'primary',label:'一抗孵育及洗膜',conds:['primary','wash']},
  {key:'secondary',label:'二抗孵育',conds:['secondary']},
  {key:'develop',label:'显影',conds:['develop']}
];
const WB_STAGE_KEYS=WB_STAGES.map(s=>s.key);
/* V0.4：WB 条件新增电泳/转膜冷却字段；旧版映射来源 runBuffer/transferBuffer */
const WB_CONDS=[
  ['gelPct','分离胶浓度'],['castMin','做胶时间（配胶+凝固）'],
  ['stackV','浓缩胶电压(V)'],['stackMin','浓缩胶时间(min)'],['runCool','电泳冷却条件'],
  ['sepV','分离胶电压(V)'],['sepMin','分离胶时间(min)'],
  ['transferMode','转膜方式'],['transferCur','转膜电流/电压'],['transferTime','转膜时间'],['transferCool','转膜冷却条件'],
  ['membrane','膜类型/孔径'],['block','封闭'],['primary','一抗'],['wash','洗膜'],['secondary','二抗'],['develop','显影/ECL']
];
const WB_KEYS=WB_CONDS.map(x=>x[0]);
/* 冷却字段从旧版映射：电泳冷却 ← runBuffer；转膜冷却 ← transferBuffer */
function legacyCoolFromParams(p){
  const o={}; if(!p||typeof p!=='object') return o;
  if(p.runBuffer&&!/^[\s-]*$/.test(String(p.runBuffer))) o.runCool=String(p.runBuffer);
  if(p.transferBuffer&&!/^[\s-]*$/.test(String(p.transferBuffer))) o.transferCool=String(p.transferBuffer);
  return o;
}
/* V0.4：实验状态增加「终止」——区分于阴性结果（失败），表示主动终止/丢弃，不计为阴性结论 */
const EXP_STATUSES_EXTRA=['终止'];
const PLAN_STATUSES=['计划中','样本准备中'];
const EXEC_STATUSES=['执行中'];
const LATE_STATUSES=['待分析','已完成','待复核','已归档','终止'];
const DATA_KINDS=['','实测','模拟'];

/* ---------- V0.3 小工具：Loading 倍数、时间、配比计算 ---------- */
function parseFold(v){
  if(v==null||v==='') return null;
  if(typeof v==='number') return Number.isFinite(v)?v:null;
  const m=String(v).match(/(\d+(?:\.\d+)?)/); return m?Number(m[1]):null;
}
function foldLabel(n){
  if(n==null||!Number.isFinite(n)) return '';
  const v=r3(n);
  return (Math.abs(v-Math.round(v))<1e-9?String(Math.round(v)):String(v))+'×';
}
/* 把「2.5 h」「150 min」「1 h 30 min」「30」解析为分钟；无法解析返回 null（不推断） */
function parseMinutes(v){
  if(v==null||v==='') return null;
  if(typeof v==='number') return Number.isFinite(v)&&v>0?v:null;
  const s=String(v); let total=0,ok=false;
  const re=/(\d+(?:\.\d+)?)\s*(h|hr|小时|min|分钟)/gi; let m;
  while((m=re.exec(s))){ ok=true; const n=Number(m[1]); total+=/^h/i.test(m[2])||m[2]==='小时'?n*60:n; }
  if(!ok){ const n=Number(s.trim()); return Number.isFinite(n)&&n>0?n:null; }
  return total>0?r3(total):null;
}
/* 蛋白快速录入配比计算（质量守恒）：
   例：100 μL 蛋白上清 + 25 μL 5× Loading → 最终体积 125 μL，原蛋白浓度 ×0.8，最终 Loading 倍数 = 5×25/125 = 1× */
function proteinCalc(a){
  a=a||{};
  const raw=optNum0(a.rawVolume), lv=optNum0(a.loadingVol), stock=parseFold(a.loadingStock), bca=optNum0(a.bcaConc);
  const hasMix=raw!=null&&raw>0&&lv!=null&&lv>=0;
  let totalVolume=null,finalConc=null,finalFold=null,dilutionFactor=null;
  if(hasMix){
    totalVolume=r3(raw+lv); dilutionFactor=r3(raw/totalVolume);
    if(bca!=null) finalConc=r3(bca*dilutionFactor);
    if(stock!=null) finalFold=r3(stock*lv/totalVolume);
  }
  const loading=String(a.loading||'').trim();
  if(finalConc==null&&bca!=null&&!hasMix&&loading==='未加') finalConc=bca;
  if(finalConc==null&&bca!=null&&!hasMix&&a.loadingAbsent) finalConc=bca;
  return {totalVolume,finalConc,finalFold,finalFoldLabel:finalFold==null?'':(finalFold<=0?'未加':foldLabel(finalFold)),dilutionFactor};
}
/* 蛋白样本可读名称：细胞株－变性条件－浓度－Loading－体积（缺数据显「未知」，不从旧编号推断） */
function proteinName(s,x){
  if(!x) return '';
  const cl=((s&&s.cellLines)||[]).find(c=>c.code===x.cell);
  const cell=cl?(cl.name||cl.code):(x.cell||'细胞株未知');
  const a=x.attrs||{};
  let denat=a.denatTemp?String(a.denatTemp):''; if(!denat||denat==='未知'||denat==='温度未知') denat='温度未知';
  const conc=x.concentration!=null?(''+r3(x.concentration)+(x.concentrationUnit||'μg/μL')):'浓度未知';
  let ld=a.loading?String(a.loading):''; if(!ld||ld==='未知'||ld==='Loading未知') ld='Loading未知';
  const vol=x.volume!=null?x.volume+' μL':'体积未知';
  return [cell,denat,conc,ld,vol].join('－');
}
function autoProteinId(s,dateStr){
  const d=dateStr||new Date().toISOString().slice(0,10);
  const pre='P'+String(d).replace(/-/g,'').slice(2);
  let max=0;
  for(const x of (s.samples||[])){ const m=new RegExp('^'+pre+'-(\\d+)$').exec(x.id); if(m) max=Math.max(max,Number(m[1])); }
  let id; do{ max++; id=pre+'-'+String(max).padStart(2,'0'); }while((s.samples||[]).some(x=>x.id===id));
  return id;
}
/* 常用操作下拉（按样本类型） */
function opPurposes(type){ return (OP_PURPOSES[type]||[['其他','']]).map(p=>[p[0],p[1]]); }

/* ---------- V0.3 蛋白样本快速录入：自动内部 ID + 可读名称，缺数据显未知不推断 ---------- */
function addProtein(s0,a){
  const s=clone(s0); a=a||{};
  const cell=String(a.cell||'').trim(); if(!cell) throw Error('请选择细胞株');
  const type=a.type==='待上样蛋白'?'待上样蛋白':'蛋白';
  const calc=proteinCalc(a);
  const id=String(a.id||'').trim()||autoProteinId(s,a.date||a.prepDate);
  if(s.samples.some(x=>x.id===id)) throw Error('内部编号已存在: '+id);
  let loading=String(a.loading||'').trim();
  if(calc.finalFoldLabel) loading=calc.finalFoldLabel;   /* 填了 原始体积+Loading 原液倍数+加入体积 → 自动计算最终倍数 */
  if(!loading) loading='未知';
  const needsConfirm=!/^(未知|未加)$/.test(loading);
  if(needsConfirm&&!a.loadingConfirmed) throw Error('请确认最终 Loading 倍数（'+loading+'）');
  const denatTemp=String(a.denatTemp||'').trim();
  const denatTime=optNum0(a.denatTime);
  const bcaConc=optNum0(a.bcaConc);
  const rawVolume=optNum0(a.rawVolume), loadingVol=optNum0(a.loadingVol);
  const loadingStock=String(a.loadingStock||'').trim();
  const explicitTotal=optNum0(a.totalVolume);
  let totalVolume=calc.totalVolume;
  if(explicitTotal!=null){
    if(totalVolume!=null&&Math.abs(explicitTotal-totalVolume)>0.01) throw Error('「加 Loading 后总体积」与 原始体积+加入体积 不一致（'+totalVolume+' μL）');
    totalVolume=explicitTotal;
  }
  if(totalVolume!=null&&totalVolume<0) throw Error('总体积不能为负');
  let finalConc=calc.finalConc;
  if(finalConc==null&&bcaConc!=null&&loading==='未加') finalConc=bcaConc;
  const qty=optNum0(a.qty);
  if(qty!=null&&qty<=0) throw Error('管数必须大于 0（留空表示未知）');
  if(qty==null&&totalVolume!=null) throw Error('请填写管数（留空管数时体积无法登记，可先只记未知）');
  const now=new Date().toISOString(), day=a.prepDate||now.slice(0,10);
  const attrs={denatTemp,denatTime,bcaConc,loading,loadingConfirmed:needsConfirm?true:!!a.loadingConfirmed,loadingStock,rawVolume,loadingVol,
    finalFold:calc.finalFold,finalFoldLabel:calc.finalFoldLabel||(needsConfirm?loading:''),finalConc,dilutionFactor:calc.dilutionFactor,
    bcaUnit:bcaConc==null?null:(a.bcaUnit||'μg/μL'),
    proteinSource:String(a.proteinSource||'').trim(),actualPrepDate:String(a.actualPrepDate||'').trim(),
    receivedDate:String(a.receivedDate||'').trim(),
    heatState:(a.heatState==='未加热'||a.heatState==='已加热'||a.heatState==='未知')?a.heatState:
      (denatTemp==='室温'?'未加热':(denatTemp&&denatTemp!=='未知'&&denatTemp!=='温度未知'?'已加热':'未知'))};
  const x={id,code:id,cell,type,status:'实存',qty,unit:a.unit||'管',initialQty:qty,volume:totalVolume,initialVolume:totalVolume,
    concentration:finalConc,concentrationUnit:finalConc==null?null:(a.concentrationUnit||'μg/μL'),dataStatus:qty==null?'待核实':'已确认',
    lastInventoryDate:qty==null?null:day,sourceId:null,sourceOpId:null,batchId:String(a.batchId||'').trim(),prepDate:a.prepDate||'',line:a.line||'',location:a.location||'',note:a.note||'',
    last:'新增蛋白样本',drug:'',attrs,createdAt:now,updatedAt:now};
  settle(x);
  s.samples.push(x);
  s.transactions.push({id:'tx-init-'+id+'-'+(s.transactions.length+1),time:now,opId:'init-'+id,sampleId:id,kind:'期初',qtyDelta:qty,qtyAfter:x.qty,volumeDelta:totalVolume,volumeAfter:x.volume,exp:'',reason:'新增蛋白样本期初'});
  return validate(s);
}
/* 新增细胞株（只进选择器，不自动生成任何库存） */
function addCellLine(s0,a){
  const s=clone(s0); a=a||{};
  const name=String(a.name||'').trim(); let code=String(a.code||'').trim();
  if(!name) throw Error('请填写细胞株名称');
  if(!code) code=name.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)||('C'+(s.cellLines||[]).length+1);
  if((s.cellLines||[]).some(c=>c.code===code)) throw Error('细胞株简称已存在: '+code);
  if((s.cellLines||[]).some(c=>c.name===name)) throw Error('细胞株名称已存在: '+name);
  s.cellLines=(s.cellLines||[]).concat([{code,name,createdAt:new Date().toISOString()}]);
  return validate(s);
}

/* ---------- V0.3 旧版 WB 参数 → 公共条件映射（仅用于升级保留旧记录） ---------- */
function legacyWbToCommon(p){
  const o={}; if(!p||typeof p!=='object') return o;
  if(p.gelConc) o.gelPct=String(p.gelConc);
  if(p.membrane) o.membrane=String(p.membrane);
  if(p.block) o.block=String(p.block);
  if(p.primary) o.primary=String(p.primary);
  if(p.secondary) o.secondary=String(p.secondary);
  if(p.wash) o.wash=String(p.wash);
  if(p.ecl) o.develop=String(p.ecl);
  if(p.transferMethod) o.transferMode=String(p.transferMethod);
  if(p.voltage){ const s=String(p.voltage); const v=s.match(/(\d+(?:\.\d+)?)\s*v/i), mn=parseMinutes(s); if(v)o.stackV=v[1]; if(mn)o.stackMin=String(mn); }
  if(p.transferCond){ const s=String(p.transferCond); const ma=s.match(/(\d+(?:\.\d+)?)\s*ma/i), mn=parseMinutes(s);
    if(ma)o.transferCur=ma[1]+' mA'; if(mn)o.transferTime=mn>=60?r3(mn/60)+' h':mn+' min'; }
  Object.assign(o,legacyCoolFromParams(p));
  return o;
}
function upgrade2to3(s){
  if(!s||typeof s!=='object') return s;
  if(s.version===3) return s;
  if(s.version!==2) return s;
  /* 细胞株：保留已有 + 补齐 5 株标准细胞株（OVCAR3），不生成任何库存 */
  if(Array.isArray(s.cellLines)){
    for(const c of CELL_LINES) if(!s.cellLines.some(x=>x.code===c.code||x.name===c.name)) s.cellLines.push(clone(c));
  }else s.cellLines=clone(CELL_LINES);
  s.wbTemplate=Object.assign(clone(DEFAULT_WB_TEMPLATE),s.wbTemplate||{});
  for(const x of (Array.isArray(s.samples)?s.samples:[])){
    if(!x.attrs||typeof x.attrs!=='object') x.attrs={};
    /* 旧样本保留原编号作为历史标识；不根据编号（A100/S75/AD100）自动确认变性温度 */
  }
  for(const e of (Array.isArray(s.experiments)?s.experiments:[])){
    if(!e.wb||typeof e.wb!=='object') e.wb={gels:[],params:{},actual:{}};
    const w=e.wb;
    if(!Array.isArray(w.gels)) w.gels=[];
    if(!w.params||typeof w.params!=='object') w.params={};
    if(!w.actual||typeof w.actual!=='object') w.actual={};
    if(w.legacyParams===undefined&&Object.keys(w.params).length) w.legacyParams=clone(w.params);
    if(w.legacyActual===undefined&&Object.keys(w.actual).length) w.legacyActual=clone(w.actual);
    if(!w.common||typeof w.common!=='object') w.common=legacyWbToCommon(w.params);
    if(w.actualConfirmed===undefined){
      const mapped=legacyWbToCommon(w.actual);
      w.actualConfirmed=Object.keys(w.actual).length>0;
      w.actual=mapped;
    }
    for(const g of w.gels){
      if(!g.override||typeof g.override!=='object') g.override={};
      if(!g.actualOverride||typeof g.actualOverride!=='object') g.actualOverride={};
      for(const l of (g.lanes||[])) wbNormalizeLane(l);
    }
    if(!Array.isArray(e.consumeLinks)) e.consumeLinks=[];
    if(!Array.isArray(e.consumedOpIds)) e.consumedOpIds=[];
  }
  s.version=3;
  return s;
}

/* ---------- V0.4：V3 → V4 幂等迁移（保留全部 ID/流水/审计/附件；不生成新消耗、不改数量体积） ---------- */
function upgrade3to4(s){
  if(!s||typeof s!=='object') return s;
  if(s.version===4) return s;
  if(s.version!==3) return s;
  /* 细胞株 / 模板：补齐默认，不覆盖用户已存 */
  s.cellLines=(s.cellLines||[]).slice();
  s.wbTemplate=Object.assign(clone(DEFAULT_WB_TEMPLATE),s.wbTemplate||{});
  for(const x of (Array.isArray(s.samples)?s.samples:[])){
    if(!x.attrs||typeof x.attrs!=='object') x.attrs={};
    x.batchId=String(x.batchId||'').trim();
    /* 蛋白：来源 / 制备日期 / 热变性 字段补默认（不从旧值推断） */
    if(PROTEIN_TYPES.includes(x.type)){
      const a=x.attrs;
      if(!a.proteinSource) a.proteinSource='';
      if(!a.actualPrepDate) a.actualPrepDate='';
      if(a.receivedDate===undefined) a.receivedDate='';
      /* 热变性状态：由旧 denatTemp 映射 —— 室温=未加热；有温度=已加热；否则未知 */
      if(!a.heatState){
        const dt=String(a.denatTemp||'').trim();
        if(!dt||dt==='未知'||dt==='温度未知') a.heatState='未知';
        else if(dt==='室温') a.heatState='未加热';
        else a.heatState='已加热';
      }
    }
  }
  for(const e of (Array.isArray(s.experiments)?s.experiments:[])){
    if(!e.wb||typeof e.wb!=='object') e.wb={gels:[],params:{},actual:{},common:{}};
    const w=e.wb;
    if(!Array.isArray(w.gels)) w.gels=[];
    if(!w.params||typeof w.params!=='object') w.params={};
    if(!w.actual||typeof w.actual!=='object') w.actual={};
    if(!w.common||typeof w.common!=='object') w.common={};
    /* 旧版冷却字段 → runCool / transferCool（仅当新版为空时，从 legacy 映射） */
    const legacyCool=legacyCoolFromParams(w.legacyParams||w.params);
    for(const k of ['runCool','transferCool']){
      if((w.common[k]===undefined||w.common[k]===null||String(w.common[k]).trim()==='')&&legacyCool[k]) w.common[k]=legacyCool[k];
    }
    for(const k of WB_KEYS){ if(w.common[k]===undefined) w.common[k]=''; if(w.actual[k]===undefined) w.actual[k]=''; }
    /* 阶段确认结构：由旧 actualConfirmed + actual 是否填 推导（不改变事实，只做结构等价映射）。
       actualConfirmed=true 且某项有值 → 该阶段「已确认」；否则「未确认」。未执行/未知的阶段不生成实际值。 */
    if(!w.stageConfirm||typeof w.stageConfirm!=='object'||Array.isArray(w.stageConfirm)){
      const sc={};
      for(const st of WB_STAGES){
        const filled=w.actualConfirmed===true&&st.conds.some(k=>String((w.actual||{})[k]||'').trim()!=='');
        sc[st.key]={state:filled?'confirmed':'unconfirmed',confirmedAt:filled?(w.actualConfirmedAt||''):'',unknownParams:[]};
      }
      w.stageConfirm=sc;
    }
    /* 保留旧 actualConfirmed 布尔仅作兼容；不再作为唯一事实来源 */
    for(const g of w.gels){
      if(!g.override||typeof g.override!=='object') g.override={};
      if(!g.actualOverride||typeof g.actualOverride!=='object') g.actualOverride={};
      if(!g.id) g.id='gel-'+(w.gels.indexOf(g)+1);
      for(const l of (g.lanes||[])) wbNormalizeLane(l);
    }
    if(!Array.isArray(e.consumeLinks)) e.consumeLinks=[];
    if(!Array.isArray(e.consumedOpIds)) e.consumedOpIds=[];
    /* 历史消耗关联补 gelId/laneId 占位（未知泳道=未分配，不猜测） */
    for(const l of e.consumeLinks){
      if(l.gelId===undefined) l.gelId='';
      if(l.laneId===undefined) l.laneId='';
      if(l.disposition===undefined) l.disposition='';   /* ''=未知 / loaded=上样 / discarded=丢弃 / exhausted=用尽 */
    }
    /* 状态机：旧「失败」保持；新增「终止」不自动改历史 */
  }
  s.version=4;
  return s;
}

/* ---------- V0.3 消耗记录与实验的双向关联（唯一 transactionId 关联；不重复扣减） ---------- */
function consumeOpSample(op){ return op.sourceId||((op.items||[])[0]&&op.items[0].sampleId)||''; }
function consumeOpVolume(op){ return r3(Number(op.sourceVolume)||(op.items||[]).reduce((n,it)=>n+(Number(it.volume)||0),0)); }
function allocatedVolume(s,opId){ let v=0; for(const e of s.experiments) for(const l of (e.consumeLinks||[])) if(l.opId===opId) v+=Number(l.volume)||0; return r3(v); }
/* 待关联消耗记录（含已耗尽样本的历史消耗）；返回剩余可分配体积 */
function unlinkedConsumes(s,opt){
  opt=opt||{}; const out=[];
  for(const o of s.operations){
    if(o.kind!=='消耗'||o.exp) continue;
    const sid=consumeOpSample(o); if(!sid) continue;
    if(opt.sampleId&&sid!==opt.sampleId) continue;
    if(opt.sampleIds&&!opt.sampleIds.includes(sid)) continue;
    const vol=consumeOpVolume(o), used=allocatedVolume(s,o.id);
    const remain=vol>0?r3(vol-used):null;
    if(vol>0&&remain<=0) continue;
    out.push({opId:o.id,sampleId:sid,sample:s.samples.find(x=>x.id===sid)||null,time:o.time,reason:o.reason||'',purpose:o.purpose||'',
      qty:Number(o.sourceQty)||0,volume:vol,allocated:used,remaining:remain});
  }
  return out.sort((a,b)=>String(b.time).localeCompare(String(a.time)));
}
/* 把一条历史消耗记录关联到实验并分配体积（可拆到多泳道/孔位）；只建立关联，不再扣库存。
   V0.4：links 每项可带 gelId / laneId / disposition（loaded=上样 / discarded=丢弃 / exhausted=用尽 / ''=未知） */
function linkConsumeToExp(s0,a){
  const s=clone(s0);
  const e=s.experiments.find(x=>x.id===a.expId); if(!e) throw Error('实验不存在: '+a.expId);
  const op=s.operations.find(o=>o.id===a.opId); if(!op) throw Error('消耗记录不存在: '+a.opId);
  if(op.kind!=='消耗') throw Error('只能关联「消耗」记录');
  if(op.exp&&op.exp!==a.expId) throw Error('该消耗记录已关联实验 '+op.exp+'；如需改关联请先取消原关联（不会撤销实际消耗）');
  if((e.consumeLinks||[]).some(l=>l.opId===a.opId)) throw Error('该消耗记录已关联到本实验（不会重复扣减）');
  const sampleId=consumeOpSample(op); if(!sampleId) throw Error('消耗记录缺少样本编号');
  const vol=consumeOpVolume(op), used=allocatedVolume(s,a.opId);
  let links=Array.isArray(a.links)?a.links.slice():[];
  const whole=!(vol>0);
  if(whole){
    if(links.length>1||op.allocations?.length)throw Error("整管只能关联一次");
    links=links.length?links:[{volume:0,whole:true,note:''}];
  }else{
    links=links.filter(l=>(Number(l.volume)||0)>0);
    const sum=r3(links.reduce((n,l)=>n+(Number(l.volume)||0),0));
    if(sum<=0) throw Error('请填写该消耗记录分配到本次实验的体积');
    if(sum+used>vol+EPS) throw Error('分配体积合计 '+sum+' μL 超过该消耗记录尚未分配的体积 '+r3(vol-used)+' μL');
  }
  if(!op.exp){ op.exp=a.expId; op.linkedAt=a.time||new Date().toISOString(); }
  op.allocations=(op.allocations||[]).concat(links.map(l=>({expId:a.expId,sampleId,volume:Number(l.volume)||0,whole:!!whole,note:l.note||'',gelId:l.gelId||'',laneId:l.laneId||'',disposition:l.disposition||''})));
  for(const t of s.transactions) if(t.opId===a.opId&&!t.exp) t.exp=a.expId;
  e.consumeLinks=e.consumeLinks||[];
  for(const l of links) e.consumeLinks.push({opId:a.opId,sampleId,volume:Number(l.volume)||0,whole:!!whole,note:l.note||'',time:op.time,gelId:l.gelId||'',laneId:l.laneId||'',disposition:l.disposition||''});
  e.consumedOpIds=[...new Set([...(e.consumedOpIds||[]),a.opId])];
  return validate(s);
}
/* 把一条历史消耗记录直接分配到某块胶的某条泳道（V0.4 泳道级关联；整管/部分体积/丢弃分别处理） */
function linkConsumeToLane(s0,a){
  const s=clone(s0);
  const e=s.experiments.find(x=>x.id===a.expId); if(!e) throw Error('实验不存在: '+a.expId);
  const op=s.operations.find(o=>o.id===a.opId); if(!op) throw Error('消耗记录不存在: '+a.opId);
  if(op.kind!=='消耗') throw Error('只能关联「消耗」记录');
  const g=e.wb&&e.wb.gels&&e.wb.gels[a.gelIndex]; if(!g) throw Error('胶不存在（胶序号 '+(a.gelIndex===undefined?'未填':a.gelIndex)+'）');
  const lane=g.lanes&&g.lanes[a.laneIndex]; if(!lane) throw Error('泳道不存在');
  const sampleId=consumeOpSample(op); if(!sampleId) throw Error('消耗记录缺少样本编号');
  if(!lane.sampleId) throw Error('请先在目标泳道选择蛋白样本，再关联消耗记录');
  if(lane.sampleId!==sampleId) throw Error('消耗记录样本 '+sampleId+' 与目标泳道样本 '+lane.sampleId+' 不一致，拒绝关联');
  const vol=consumeOpVolume(op);
  const disposition=a.disposition||(vol>0?'loaded':'loaded');
  const whole=!(vol>0);
  let link={volume:whole?0:(Number(a.volume)||0),whole,note:a.note||'',gelId:g.id,laneId:lane.n!=null?String(lane.n):String(a.laneIndex+1),disposition};
  if(lane.marker||op.items?.length) throw Error("请选择普通样本泳道及单样本历史流水");
  if(!whole&&(!Number.isFinite(link.volume)||link.volume<=0)) throw Error('请填写分配到该泳道的体积（大于 0）');
  const dup=(e.consumeLinks||[]).some(l=>l.opId===a.opId&&l.gelId===g.id&&l.laneId===link.laneId);
  if(dup) throw Error('该消耗记录已分配到这块胶的这条泳道（不会重复扣减）');
  if(whole && (op.allocations||[]).some(l=>l.whole))
    throw Error('该整管消耗记录已经分配过；请先核对是否重复关联');
  if(!whole){
    const used=allocatedVolume(s,a.opId);
    if(link.volume+used>vol+EPS) throw Error('该消耗记录可分配体积不足：剩余 '+r3(vol-used)+' μL，本次拟分配 '+link.volume+' μL');
  }
  if(op.exp&&op.exp!==a.expId) throw Error('该消耗记录已关联实验 '+op.exp+'；如需改关联请先取消原关联');
  if(!op.exp){ op.exp=a.expId; op.linkedAt=a.time||new Date().toISOString(); }
  op.allocations=(op.allocations||[]).concat([{expId:a.expId,sampleId,volume:link.volume,whole,note:link.note,gelId:g.id,laneId:link.laneId,disposition}]);
  for(const t of s.transactions) if(t.opId===a.opId&&!t.exp) t.exp=a.expId;
  e.consumeLinks=e.consumeLinks||[];
  e.consumeLinks.push({opId:a.opId,sampleId,volume:link.volume,whole,note:link.note,time:op.time,gelId:g.id,laneId:link.laneId,disposition});
  e.consumedOpIds=[...new Set([...(e.consumedOpIds||[]),a.opId])];
  return validate(s);
}
/* 取消实验关联 ≠ 撤销实际消耗：只解除关联，不动库存、不删流水 */
function unlinkConsumeFromExp(s0,a){
  const s=clone(s0);
  const e=s.experiments.find(x=>x.id===a.expId); if(!e) throw Error('实验不存在: '+a.expId);
  const op=s.operations.find(o=>o.id===a.opId);
  e.consumeLinks=(e.consumeLinks||[]).filter(l=>l.opId!==a.opId);
  e.consumedOpIds=(e.consumedOpIds||[]).filter(id=>id!==a.opId);
  if(op){
    op.allocations=(op.allocations||[]).filter(l=>l.expId!==a.expId);
    if(op.exp===a.expId&&!(op.allocations&&op.allocations.length)){ delete op.exp; delete op.linkedAt; }
  }
  for(const t of s.transactions) if(t.opId===a.opId&&t.exp===a.expId) t.exp='';
  return validate(s);
}
/* 某实验已由历史消耗记录覆盖的量：{sampleId:{volume,whole,ops}} */
function expCoverage(e,s){
  const map=Object.create(null);
  for(const op of s?.operations||[]){
    if(op.kind!=="消耗"||op.exp!==e.id||!op.items?.length)continue;
    for(const it of op.items){
      const m=map[it.sampleId]??={volume:0,whole:false,ops:[]};
      m.ops.push(op.id);m.volume=r3(m.volume+Number(it.volume||0));
      if(!it.volume&&it.qty>0)m.whole=true;
    }
  }
  for(const l of (e&&e.consumeLinks)||[]){
    if(l.disposition==="discarded"||s?.operations?.some(o=>o.id===l.opId&&o.exp===e.id&&o.items?.length))continue;
    const m=map[l.sampleId]=map[l.sampleId]||{volume:0,whole:false,ops:[]};
    if(l.whole) m.whole=true; else m.volume=r3(m.volume+(Number(l.volume)||0));
    if(!m.ops.includes(l.opId)) m.ops.push(l.opId);
  }
  return map;
}
/* ---------- V0.3 WB 公共条件 / 单胶覆盖 / 实际确认 / 步骤计时 ---------- */
function getWbTemplate(s){ return Object.assign(clone(DEFAULT_WB_TEMPLATE),(s&&s.wbTemplate)||{}); }
/* 本次实验公共条件（计划值）：优先实验自身保存的 common；fallback=true 时空缺用模板补齐（仅用于提示/计时，不写回） */
function wbCommonOf(e,tpl,fallback){
  const base=tpl||DEFAULT_WB_TEMPLATE, o={};
  for(const k of WB_KEYS){ const v=(e&&e.wb&&e.wb.common&&e.wb.common[k]); o[k]=(v===undefined||v===null||v==='')?(fallback===false?'':(base[k]||'')):v; }
  return o;
}
/* 某块胶实际生效条件：公共条件 + 该胶单独覆盖的差异项 */
function wbGelConds(e,gi,tpl,fallback){
  const c=wbCommonOf(e,tpl,fallback), g=e&&e.wb&&e.wb.gels&&e.wb.gels[gi];
  if(g&&g.override) for(const k of WB_KEYS) if(g.override[k]!==undefined&&g.override[k]!==null&&g.override[k]!=='') c[k]=g.override[k];
  return c;
}
/* 新建实验 / 载入模板：把个人模板复制为本次计划值（之后修改模板不影响历史实验） */
function wbApplyTemplate(e,tpl){
  e.wb=e.wb||{}; e.wb.common=Object.assign(clone(DEFAULT_WB_TEMPLATE),clone(tpl||DEFAULT_WB_TEMPLATE));
  /* 模板只作为计划值：未确认前不得当作实际事实；阶段确认结构初始化为全部「未执行」 */
  if(e.wb.actualConfirmed===undefined) e.wb.actualConfirmed=false;
  e.wb.actual=e.wb.actual||{};
  e.wb.stageConfirm=e.wb.stageConfirm||{};
  for(const st of WB_STAGES) if(!e.wb.stageConfirm[st.key]) e.wb.stageConfirm[st.key]={state:'unconfirmed',confirmedAt:'',unknownParams:[]};
  return e;
}
/* 一键确认实际执行按计划（兼容旧入口）：actual 复制 common，并把所有阶段标记为「已执行」。V0.4 推荐按阶段逐个确认。 */
function wbConfirmActualPlan(e,wb,time){
  wb=wb||(e&&e.wb)||{}; wb.actual=Object.assign({},wb.common||{}); wb.actualConfirmed=true; wb.actualConfirmedAt=time||new Date().toISOString();
  wb.stageConfirm=wb.stageConfirm||{};
  for(const st of WB_STAGES) wb.stageConfirm[st.key]={state:'confirmed',confirmedAt:time||wb.actualConfirmedAt,unknownParams:[]};
  return wb;
}
/* 撤销阶段确认只撤销确认状态；保留实际值作为待核对草稿，避免误点丢失科研记录。 */
function wbUnconfirmStage(e,key,time){
  const w=e&&e.wb; if(!w) return e;
  if(!WB_STAGES.some(s=>s.key===key)) throw Error('未知WB阶段: '+key);
  w.stageConfirm=w.stageConfirm||{};
  const prev=w.stageConfirm[key]||{};
  w.stageConfirm[key]={...prev,state:'unconfirmed',confirmedAt:'',unknownParams:prev.unknownParams||[],needsReconfirm:true};
  w.actualConfirmedAt=time||new Date().toISOString();
  return e;
}
/* 根据本次实验条件自动生成步骤计时（分钟；无法解析的步骤不生成，不猜测） */
function wbSteps(e,tpl){
  const c=wbGelConds(e,0,tpl,true), steps=[];
  const add=(key,label,v)=>{ const m=parseMinutes(v); if(m) steps.push({key,label,min:m}); };
  add('cast','做胶（配胶 + 凝固）',c.castMin);
  add('stack','浓缩胶电泳',c.stackMin); add('sep','分离胶电泳',c.sepMin); add('transfer','转膜',c.transferTime);
  add('block','封闭',c.block); add('primary','一抗孵育',c.primary); add('secondary','二抗孵育',c.secondary);
  return steps;
}
/* 样本转化规则：来源类型、产物类型、扣减维度 */
const RULES={
  复苏:{from:['冻存'],to:'活细胞',unit:'瓶',useQty:true,minQty:1},
  冻存:{from:['活细胞'],to:'冻存',unit:'管',useQty:true,minQty:1},
  传代:{from:['活细胞'],to:'活细胞',unit:'皿',useQty:true,minQty:0,multi:true},
  收集:{from:['活细胞'],to:'细胞沉淀',unit:'管',useQty:true,minQty:1},
  蛋白提取:{from:['活细胞','细胞沉淀'],to:'蛋白',unit:'管',useQty:true,minQty:1},
  RNA提取:{from:['活细胞','细胞沉淀'],to:'RNA',unit:'份',useQty:true,minQty:1},
  逆转录:{from:['RNA'],to:'cDNA',unit:'份',useVolume:true,minVol:true},
  分装:{from:null,to:'same',unit:null,useVolume:true,multi:true},
  稀释:{from:null,to:'same',unit:null,useVolume:true,minVol:true},
  加Loading:{from:['蛋白'],to:'待上样蛋白',unit:'管',useVolume:true,minVol:true},
};
const IMPORT_FORMAT='l1cam-lab-import';

/* ---------- 校验与迁移 ---------- */
function migrate(s){
  const now=new Date().toISOString();
  const out={version:2,cellLines:clone(CELL_LINES),samples:[],experiments:[],operations:[],transactions:[],tasks:[],imports:[],
    audit:clone(s.history||[]),settings:clone(DEFAULT_SETTINGS),createdAt:now,updatedAt:now};
  for(const x of (s.samples||[])){
    const num=v=>v===''||v==null?null:Number(v);
    const qty=num(x.qty), vol=num(x.volume), conc=num(x.concentration);
    out.samples.push({id:x.id,code:x.id,cell:x.cell||'',type:x.type||'蛋白',status:x.status||'实存',
      qty:Number.isFinite(qty)?qty:null,unit:x.unit||'管',initialQty:Number.isFinite(qty)?qty:null,
      volume:Number.isFinite(vol)?vol:null,initialVolume:Number.isFinite(vol)?vol:null,
      concentration:Number.isFinite(conc)?conc:null,concentrationUnit:Number.isFinite(conc)?'ng/μL':null,
      dataStatus:(qty===null||(LIQUID.includes(x.type)&&vol===null))?'待核实':'已确认',lastInventoryDate:null,
      sourceId:x.sourceId||null,sourceOpId:null,prepDate:'',line:x.line||'',location:x.location||'',note:x.note||'',last:x.last||'',drug:x.drug||'',attrs:{},
      createdAt:now,updatedAt:now});
    out.transactions.push({id:'tx-migrate-'+x.id,time:now,opId:'migrate',sampleId:x.id,kind:'期初',
      qtyDelta:Number.isFinite(qty)?qty:null,qtyAfter:Number.isFinite(qty)?qty:null,
      volumeDelta:Number.isFinite(vol)?vol:null,volumeAfter:Number.isFinite(vol)?vol:null,exp:'',reason:'V0.1 迁移期初余额'});
  }
  const statusMap={'计划':'计划中','执行中':'执行中','已完成':'已完成','失败':'失败','待确认':'待复核'};
  for(const e of (s.experiments||[])){
    out.experiments.push({id:e.id,type:e.type||'qPCR',title:e.title||'',date:e.date||'',exp:e.exp||'',status:statusMap[e.status]||e.status||'计划中',purpose:'',
      plan:e.plan||'',actual:e.actual||'',result:e.result||'',quality:'',review:e.review||'',conclusion:'',next:'',
      wb:{gels:[],params:{},actual:{},legacyLanes:clone(e.lanes||[]),legacyPlan:e.plan||'',legacyActual:e.actual||''},
      wells:clone(e.wells||{}),files:clone(e.files||[]),reference:e.reference||'GAPDH',control:e.control||'',analysis:e.analysis||null,dataKind:'',dataSource:'',log:[],consumedOpIds:[],
      createdAt:now,updatedAt:now});
  }
  return out;
}
function validate(s){
  if(!s||typeof s!=='object') throw Error('备份格式错误');
  if(s.version===1) s=migrate(s);
  if(s.version===2) s=upgrade2to3(s);   /* V0.2 → V0.3：只补充结构/默认值，保留全部数据与原 ID */
  if(s.version===3) s=upgrade3to4(s);   /* V0.3 → V0.4：阶段确认 / 冷却 / 泳道级关联 / 蛋白来源制备日期，幂等 */
  if(s.version!==DATA_VERSION) throw Error('备份格式或版本不支持');
  for(const k of ['samples','experiments','operations','transactions','tasks','imports','audit']) if(!Array.isArray(s[k])) throw Error('缺少数据表 '+k);
  if(!Array.isArray(s.cellLines)) s.cellLines=[];
  for(const c of CELL_LINES) if(!s.cellLines.some(x=>x.code===c.code||x.name===c.name)) s.cellLines.push(clone(c));
  s.settings=Object.assign(clone(DEFAULT_SETTINGS),s.settings||{});
  s.wbTemplate=Object.assign(clone(DEFAULT_WB_TEMPLATE),s.wbTemplate||{});
  for(const [k,list] of [['samples',s.samples],['experiments',s.experiments],['tasks',s.tasks]]){
    const ids=new Set;
    for(const x of list){ if(!x||!x.id||ids.has(x.id)) throw Error(k+' 编号为空或重复: '+(x&&x.id)); ids.add(x.id); }
  }
  for(const x of s.samples){
    if(x.qty===undefined) x.qty=null;
    if(x.volume===undefined) x.volume=null;
    if(x.concentration===undefined) x.concentration=null;
    if(x.qty!==null&&(!Number.isFinite(x.qty)||x.qty<0)) throw Error('样本 '+x.id+' 容器数量非法');
    if(x.volume!==null&&(!Number.isFinite(x.volume)||x.volume<0)) throw Error('样本 '+x.id+' 体积非法');
    if(x.concentration!==null&&(!Number.isFinite(x.concentration)||x.concentration<0)) throw Error('样本 '+x.id+' 浓度非法');
    if(!x.code) x.code=x.id;
    if(!x.attrs||typeof x.attrs!=='object') x.attrs={};
    if(x.batchId===undefined||x.batchId===null) x.batchId='';
  }
  for(const e of s.experiments){
    if(!e.wb) e.wb={gels:[],params:{},actual:{},common:{}};
    const w=e.wb;
    if(!Array.isArray(w.gels)) w.gels=[];
    if(!w.params||typeof w.params!=='object') w.params={};
    if(!w.actual||typeof w.actual!=='object') w.actual={};
    if(!w.common||typeof w.common!=='object') w.common={};
    if(typeof w.actualConfirmed!=='boolean') w.actualConfirmed=Object.keys(w.actual).length>0;
    if(!w.stageConfirm||typeof w.stageConfirm!=='object') w.stageConfirm={};
    /* 兼容早期 V0.4 八阶段试运行数据：stack + sep 合并为 electrophoresis，不丢失原阶段状态与实际参数。 */
    if(!w.stageConfirm.electrophoresis&&(w.stageConfirm.stack||w.stageConfirm.sep)){
      const prior=[w.stageConfirm.stack,w.stageConfirm.sep].filter(Boolean);
      const states=prior.map(x=>x.state||'unconfirmed');
      const mergedState=prior.length===2&&states.every(x=>x==='confirmed')?'confirmed':
        (states.every(x=>x==='unconfirmed')?'unconfirmed':
        (states.includes('terminated')?'terminated':(states.includes('paused')?'paused':
        (states.includes('unknown')?'unknown':'partial'))));
      w.stageConfirm.electrophoresis={
        state:mergedState,
        confirmedAt:prior.map(x=>x.confirmedAt||'').filter(Boolean).sort().slice(-1)[0]||'',
        unknownParams:[...new Set(prior.flatMap(x=>x.unknownParams||[]))]
      };
    }
    for(const st of WB_STAGES) if(!w.stageConfirm[st.key]) w.stageConfirm[st.key]={state:'unconfirmed',confirmedAt:'',unknownParams:[]};
    for(const k of WB_KEYS){ if(w.common[k]===undefined) w.common[k]=''; if(w.actual[k]===undefined) w.actual[k]=''; }
    for(const g of w.gels){
      if(!g.override||typeof g.override!=='object') g.override={};
      if(!g.actualOverride||typeof g.actualOverride!=='object') g.actualOverride={};
      if(!g.id) g.id='gel-'+(w.gels.indexOf(g)+1);
      for(const l of (g.lanes||[])) wbNormalizeLane(l);
    }
    if(!e.wells||typeof e.wells!=='object') e.wells={};
    if(!Array.isArray(e.files)) e.files=[];
    if(!Array.isArray(e.log)) e.log=[];
    if(!Array.isArray(e.consumedOpIds)) e.consumedOpIds=[];
    if(!Array.isArray(e.consumeLinks)) e.consumeLinks=[];
    for(const l of e.consumeLinks){ if(l.gelId===undefined)l.gelId=''; if(l.laneId===undefined)l.laneId=''; if(l.disposition===undefined)l.disposition=''; }
    if(!e.status) e.status='计划中';
    if(e.dataKind===undefined||e.dataKind===null) e.dataKind='';
    if(e.dataSource===undefined||e.dataSource===null) e.dataSource='';
  }
  return s;
}

/* ---------- 库存状态机：耗尽必须同时看容器数与剩余体积 ---------- */
const isLiquid=type=>LIQUID.includes(type);
/* 状态归位：容器数为 0（q0）或液体体积为 0（v0）→ 耗尽；从耗尽恢复（补入数量/体积或纠正）且仍有可用量 → 实存 */
function settle(x){
  const q0=x.qty!=null&&x.qty<=EPS;
  const v0=isLiquid(x.type)&&x.volume!=null&&x.volume<=EPS;
  if(q0||v0){ if(q0)x.qty=0; if(v0)x.volume=0; x.status='耗尽'; }
  else if(x.status==='耗尽'&&(x.qty==null||x.qty>EPS)&&(x.volume==null||x.volume>EPS)) x.status='实存';
  return x;
}
/* 整管取走 / 报废最后一只容器：管内容积随管一并取走，体积记 0；返回被清零的体积（μL） */
function clearOnEmpty(x){ if(x.qty!=null&&x.qty<=EPS&&x.volume!=null&&x.volume>EPS){ const v=x.volume; x.volume=0; x.qty=0; return v; } return 0; }

/* ---------- WB 泳道：目标上样量(计划) / 浓度 / 实际上样体积 / 实际上样质量 ----------
   实际上样质量只在「浓度已知」时由 浓度×体积 计算；浓度未知时为 null（界面显示「待确认」）。
   旧数据兼容：旧字段 loadMass 在浓度未知时视为「目标上样量」迁移到 targetMass，不冒充实测质量。 */
function wbNormalizeLane(l){
  if(!l||typeof l!=='object') return l;
  if(l.targetMass===undefined) l.targetMass=(l.conc==null||l.loadVolume==null)&&l.loadMass!=null?l.loadMass:null;
  if(l.concNote===undefined||l.concNote===null) l.concNote='';
  if(l.marker||l.conc==null||l.loadVolume==null) l.loadMass=null;
  else l.loadMass=r3(Number(l.conc)*Number(l.loadVolume));
  return l;
}

/* ---------- 通用小工具 ---------- */
function needSample(s,id){ const x=s.samples.find(x=>x.id===id); if(!x) throw Error('样本不存在: '+id); return x; }
function txPush(s,f){ const t=Object.assign({id:'tx-'+f.opId+'-'+(s.transactions.length+1),time:f.time||new Date().toISOString()},f); s.transactions.push(t); return t; }
function ensureOpNew(s,opId){
  if(!opId||typeof opId!=='string') throw Error('操作ID(opId)必填');
  if(s.operations.some(o=>o.id===opId)) throw Error('操作 '+opId+' 已执行（重复提交/重复导入已拦截）');
}
function needReason(a){ if(!a.reason||!String(a.reason).trim()) throw Error('请填写原因/说明'); }
function checkExp(s,exp){ if(exp&&!s.experiments.some(e=>e.id===exp)) throw Error('关联实验不存在: '+exp); }
const optNum=v=>v===''||v==null?null:Number(v);
const timeOf=a=>a.time||new Date().toISOString();
const dateOf=(a,time)=>a.date||time.slice(0,10);

/* ---------- 库存流水操作 ---------- */
function consume(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const x=needSample(s,a.sampleId);
  if(x.status!=='实存') throw Error('样本 '+x.id+' 状态为「'+x.status+'」，不能消耗');
  const purpose=String(a.purpose||'').trim();
  let reason=String(a.reason||'').trim();
  if(purpose==='其他'){ if(!reason) throw Error('选择「其他」时请填写用途说明'); }
  else if(purpose){ reason=purpose; }
  else if(!reason) throw Error('请填写原因/说明');
  checkExp(s,a.exp);
  const qty=Number(a.qty)||0, vol=Number(a.volume)||0, time=timeOf(a);
  if(qty<0||vol<0) throw Error('消耗数量/体积不能为负');
  if(qty<=0&&vol<=0) throw Error('消耗容器数量或体积至少填写一项且大于 0');
  const before={qty:x.qty,volume:x.volume};
  if(qty>0){ if(x.qty==null) throw Error('样本 '+x.id+' 容器数量未知，请先盘点'); if(qty-x.qty>EPS) throw Error('容器数量不足（现有 '+x.qty+'）'); x.qty=r3(x.qty-qty); if(x.qty<=EPS)x.qty=0; }
  if(vol>0){ if(x.volume==null) throw Error('样本 '+x.id+' 体积未知，请先盘点'); if(vol-x.volume>EPS) throw Error('体积不足（现有 '+x.volume+' μL）'); x.volume=r3(x.volume-vol); if(x.volume<=EPS)x.volume=0; }
  /* 取走/报废最后一管：管内容积随管一并取走/废弃，体积记 0（否则会出现「0 管却有剩余体积」的不一致状态） */
  let auto=0; if(qty>0&&x.qty===0) auto=clearOnEmpty(x);
  settle(x);
  x.last=reason; x.updatedAt=time;
  s.operations.push({id:a.opId,kind:'消耗',time,sourceId:x.id,sourceQty:qty,sourceVolume:vol,reason,purpose:purpose||'',exp:a.exp||'',before,after:{qty:x.qty,volume:x.volume,status:x.status},autoClearedVolume:auto||undefined});
  txPush(s,{opId:a.opId,sampleId:x.id,kind:'消耗',qtyDelta:qty?r3(-qty):0,volumeDelta:(vol||auto)?r3(-(vol+auto)):0,qtyAfter:x.qty,volumeAfter:x.volume,autoClearedVolume:auto||undefined,exp:a.exp||'',reason,purpose:purpose||'',time});
  return validate(s);
}
function stockIn(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const x=needSample(s,a.sampleId);
  if(x.status==='待到货') throw Error('待到货样本请用「确认到货/盘点」登记实际数量');
  needReason(a); checkExp(s,a.exp);
  const qty=Number(a.qty)||0, vol=Number(a.volume)||0, time=timeOf(a);
  if(qty<0||vol<0) throw Error('入库数量/体积不能为负');
  if(qty<=0&&vol<=0) throw Error('入库容器数量或体积至少填写一项且大于 0');
  if(qty>0){ if(x.qty==null) throw Error('当前容器数量未知，请用盘点确认总数'); x.qty=r3(x.qty+qty); }
  if(vol>0){ if(x.volume==null) throw Error('当前体积未知，请用盘点确认总体积'); x.volume=r3(x.volume+vol); }
  settle(x);
  x.last=a.reason; x.updatedAt=time;
  s.operations.push({id:a.opId,kind:'入库',time,sourceId:x.id,sourceQty:qty,sourceVolume:vol,reason:a.reason,exp:a.exp||''});
  txPush(s,{opId:a.opId,sampleId:x.id,kind:'入库',qtyDelta:r3(qty),volumeDelta:r3(vol),qtyAfter:x.qty,volumeAfter:x.volume,exp:a.exp||'',reason:a.reason,time});
  return validate(s);
}
/* 盘点 / 确认到货：对数量、体积、浓度做绝对值确认；未提供的维度保持不变 */
function inventoryCheck(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const x=needSample(s,a.sampleId);
  needReason(a);
  const time=timeOf(a);
  const hasQty=a.qty!==undefined&&a.qty!==null&&a.qty!=='';
  let hasVol=a.volume!==undefined&&a.volume!==null&&a.volume!=='';
  const qty=hasQty?Number(a.qty):null; let vol=hasVol?Number(a.volume):null;
  if(hasQty&&(!Number.isFinite(qty)||qty<0)) throw Error('盘点容器数量无效');
  if(hasVol&&(!Number.isFinite(vol)||vol<0)) throw Error('盘点体积无效');
  if(!hasQty&&!hasVol&&a.concentration===undefined) throw Error('至少填写盘点后的数量、体积或浓度之一');
  if(x.status==='待到货'&&!hasQty) throw Error('确认到货必须填写实际到货数量');
  /* 盘点为 0 管时：管内容积必然为 0。显式填了 >0 的体积属于矛盾数据，直接拒绝；未填则自动清零并记入流水 */
  if(hasQty&&qty===0&&hasVol&&vol>0) throw Error('容器数量为 0 时体积应为 0（请留空或填 0）：没有容器就不可能有剩余体积');
  const bq=x.qty, bv=x.volume;
  const wasPending=x.status==='待到货';
  if(hasQty&&qty===0&&!hasVol&&x.volume!=null&&x.volume>0){ hasVol=true; vol=0; }
  if(hasQty) x.qty=r3(qty);
  if(hasVol) x.volume=r3(vol);
  if(a.concentration!==undefined){ x.concentration=optNum(a.concentration); if(x.concentration!==null&&a.concentrationUnit) x.concentrationUnit=a.concentrationUnit; }
  if(a.location!==undefined) x.location=a.location;
  if(wasPending) x.status='实存';
  else if(x.status==='耗尽'&&((x.qty!=null&&x.qty>EPS)||(x.volume!=null&&x.volume>EPS))) x.status='实存';
  settle(x);
  if(hasQty&&x.initialQty==null) x.initialQty=x.qty;
  if(hasVol&&x.initialVolume==null) x.initialVolume=x.volume;
  x.dataStatus='已确认'; x.lastInventoryDate=dateOf(a,time);
  x.last='盘点: '+a.reason; x.updatedAt=time;
  s.operations.push({id:a.opId,kind:wasPending?'确认到货':'盘点',time,sourceId:x.id,reason:a.reason,exp:a.exp||'',before:{qty:bq,volume:bv},after:{qty:x.qty,volume:x.volume,status:x.status}});
  txPush(s,{opId:a.opId,sampleId:x.id,kind:'盘点',qtyDelta:hasQty&&bq!==null?r3(x.qty-bq):null,qtyAfter:x.qty,volumeDelta:hasVol&&bv!==null?r3(x.volume-bv):null,volumeAfter:x.volume,exp:a.exp||'',reason:a.reason,time});
  return validate(s);
}
/* 纠正流水：对指定历史流水追加纠正增量，原流水保留 */
function correctTx(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const orig=s.transactions.find(t=>t.id===a.txId); if(!orig) throw Error('原流水不存在: '+a.txId);
  const x=needSample(s,orig.sampleId);
  needReason(a);
  const dq=Number(a.qtyDelta)||0, dv=Number(a.volumeDelta)||0, time=timeOf(a);
  if(dq===0&&dv===0) throw Error('纠正变化量不能为 0（容器数量或体积至少一项）');
  if(dq!==0){ if(x.qty==null) throw Error('当前容器数量未知，请先盘点'); if(x.qty+dq<-EPS) throw Error('纠正后容器数量不能为负'); x.qty=r3(x.qty+dq); if(x.qty<=EPS)x.qty=0; }
  if(dv!==0){ if(x.volume==null) throw Error('当前体积未知，请先盘点'); if(x.volume+dv<-EPS) throw Error('纠正后体积不能为负'); x.volume=r3(x.volume+dv); if(x.volume<=EPS)x.volume=0; }
  let auto=0; if(x.qty!=null&&x.qty===0) auto=clearOnEmpty(x);
  if(x.qty>0&&x.status==='耗尽') x.status='实存';
  settle(x);
  x.last='纠正: '+a.reason; x.updatedAt=time;
  s.operations.push({id:a.opId,kind:'纠正',time,sourceId:x.id,corrects:a.txId,qtyDelta:dq,volumeDelta:r3(dv-auto),reason:a.reason,exp:orig.exp||''});
  txPush(s,{opId:a.opId,sampleId:x.id,kind:'纠正',corrects:a.txId,qtyDelta:r3(dq),volumeDelta:r3(dv-auto),qtyAfter:x.qty,volumeAfter:x.volume,autoClearedVolume:auto||undefined,exp:orig.exp||'',reason:a.reason,time});
  return validate(s);
}
/* 纠正一次消耗流水：把该次消耗量改为新的实际值（qty/volume 为“该次实际消耗量”）；已纠正过的按累计纠正量计算差额 */
function correctConsume(s0,a){
  const orig=(s0.transactions||[]).find(t=>t.id===a.txId); if(!orig) throw Error('原流水不存在: '+a.txId);
  const corrQ=(s0.transactions||[]).filter(t=>t.kind==='纠正'&&t.corrects===a.txId).reduce((n,t)=>n+(t.qtyDelta||0),0);
  const corrV=(s0.transactions||[]).filter(t=>t.kind==='纠正'&&t.corrects===a.txId).reduce((n,t)=>n+(t.volumeDelta||0),0);
  let dq=0,dv=0;
  if(a.qty!==undefined&&a.qty!==''&&a.qty!==null){ const v=Number(a.qty); if(!Number.isFinite(v)||v<0) throw Error('纠正后的数量无效'); dq=r3((-v)-((orig.qtyDelta||0)+corrQ)); }
  if(a.volume!==undefined&&a.volume!==''&&a.volume!==null){ const v=Number(a.volume); if(!Number.isFinite(v)||v<0) throw Error('纠正后的体积无效'); dv=r3((-v)-((orig.volumeDelta||0)+corrV)); }
  if(Math.abs(dq)<EPS&&Math.abs(dv)<EPS) throw Error('纠正前后一致，无需纠正');
  return correctTx(s0,{opId:a.opId,txId:a.txId,qtyDelta:dq,volumeDelta:dv,reason:a.reason});
}
/* 样本转化：来源扣减 + 产物新增 + 来源关系 + 操作流水，一次原子保存 */
function transform(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const rule=RULES[a.kind]; if(!rule) throw Error('不支持的转化操作: '+a.kind);
  const src=needSample(s,a.sourceId);
  if(src.status!=='实存') throw Error('来源样本 '+src.id+' 状态为「'+src.status+'」，不能转化');
  if(rule.from&&!rule.from.includes(src.type)) throw Error(a.kind+' 的来源类型应为 '+rule.from.join('/')+'，当前为 '+src.type);
  needReason(a); checkExp(s,a.exp);
  if(!Array.isArray(a.products)||!a.products.length) throw Error('至少登记一个产物');
  const time=timeOf(a), date=dateOf(a,time);
  let sq=Number(a.sourceQty)||0, sv=Number(a.sourceVolume)||0;
  if(sq<0||sv<0) throw Error('来源扣减量不能为负');
  if(!rule.useQty&&sq>0) throw Error(a.kind+' 不扣减容器数量');
  if(!rule.useVolume&&sv>0) throw Error(a.kind+' 不扣减体积');
  if(rule.minQty&&sq<rule.minQty-EPS) throw Error(a.kind+' 需扣减至少 '+rule.minQty+' 个来源容器');
  if(rule.minVol&&sv<=EPS) throw Error(a.kind+' 需填写来源扣减体积且大于 0');
  const out=[]; const seen=new Set();
  for(const p of a.products){
    const id=String(p.id||p.code||'').trim(); if(!id) throw Error('产物编号必填');
    if(s.samples.some(x=>x.id===id)||seen.has(id)) throw Error('产物编号重复或已存在: '+id);
    seen.add(id);
    const qty=p.qty===undefined||p.qty===''||p.qty===null?1:Number(p.qty);
    if(!Number.isFinite(qty)||qty<=0) throw Error('产物 '+id+' 数量无效');
    const vol=optNum(p.volume); if(vol!==null&&(!Number.isFinite(vol)||vol<0)) throw Error('产物 '+id+' 体积无效');
    if((a.kind==='分装'||a.kind==='稀释'||a.kind==='加Loading')&&(vol===null||vol<=0)) throw Error('产物 '+id+' 的体积必填且大于 0');
    const conc=optNum(p.concentration); if(conc!==null&&(!Number.isFinite(conc)||conc<0)) throw Error('产物 '+id+' 浓度无效');
    const type=rule.to==='same'?src.type:rule.to;
    const attrs=clone(p.attrs||{});
    if(a.kind==='加Loading') attrs.loadingAdded=true;
    out.push({id,code:id,cell:p.cell||src.cell,type,status:'实存',qty:r3(qty),unit:p.unit||rule.unit||src.unit,initialQty:r3(qty),
      volume:vol,initialVolume:vol,concentration:conc,concentrationUnit:conc===null?null:(p.concentrationUnit||null),
      dataStatus:'已确认',lastInventoryDate:date,last:a.kind+' 自 '+src.id,sourceId:src.id,sourceOpId:a.opId,
      batchId:String(p.batchId||a.batchId||(a.kind==='分装'?(src.batchId||src.id):'')).trim(),prepDate:p.prepDate||date,
      line:p.line??'',location:p.location??'',note:p.note??'',drug:'',attrs,createdAt:time,updatedAt:time});
  }
  if(a.kind==='分装'){
    const sum=r3(out.reduce((n,p)=>n+(p.volume||0),0));
    if(!sv) sv=sum;
    if(sv+EPS<sum) throw Error('分装产物总体积('+sum+' μL)不能超过来源扣减体积('+sv+' μL)');
  }
  if(a.kind==='稀释'&&out[0].volume!==null&&out[0].volume+EPS<sv) throw Error('稀释后体积不能小于取用的原液体积');
  if(sq>0){ if(src.qty==null) throw Error('来源容器数量未知，请先盘点'); if(sq-src.qty>EPS) throw Error('来源容器数量不足（现有 '+src.qty+'）'); }
  if(sv>0){ if(src.volume==null) throw Error('来源体积未知，请先盘点'); if(sv-src.volume>EPS) throw Error('来源体积不足（现有 '+src.volume+' μL）'); }
  const before={qty:src.qty,volume:src.volume};
  if(sq>0){ src.qty=r3(src.qty-sq); if(src.qty<=EPS) src.qty=0; }
  if(sv>0){ src.volume=r3(src.volume-sv); if(src.volume<=EPS) src.volume=0; }
  let auto=0; if(sq>0&&src.qty===0) auto=clearOnEmpty(src);
  settle(src);
  src.last=a.kind+' → '+out.map(p=>p.id).join(', '); src.updatedAt=time;
  for(const p of out) s.samples.push(p);
  s.operations.push({id:a.opId,kind:a.kind,time,date,sourceId:src.id,sourceQty:r3(sq),sourceVolume:r3(sv),autoClearedVolume:auto||undefined,products:out.map(p=>p.id),reason:a.reason,exp:a.exp||'',before,after:{qty:src.qty,volume:src.volume,status:src.status}});
  if(sq>0||sv>0||auto>0) txPush(s,{opId:a.opId,sampleId:src.id,kind:a.kind,qtyDelta:r3(-sq),volumeDelta:r3(-(sv+auto)),qtyAfter:src.qty,volumeAfter:src.volume,autoClearedVolume:auto||undefined,exp:a.exp||'',reason:a.reason,time});
  for(const p of out) txPush(s,{opId:a.opId,sampleId:p.id,kind:a.kind,qtyDelta:p.qty,volumeDelta:p.volume||0,qtyAfter:p.qty,volumeAfter:p.volume,exp:a.exp||'',reason:'产出 · '+a.reason,time});
  return validate(s);
}
/* 按实验确认消耗（WB 等）：一次操作可扣多份样本，重复 opId 拒绝 */
function consumeForExperiment(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const e=s.experiments.find(e=>e.id===a.expId); if(!e) throw Error('实验不存在: '+a.expId);
  if(!Array.isArray(a.items)||!a.items.length) throw Error('没有可确认的消耗项');
  needReason(a);
  const time=timeOf(a), done=[];
  const coverage=expCoverage(e,s),planned=new Map(wbEstimate(e).map(t=>[t.sampleId,t.volume]));
  const seen=new Set();
  for(const it of a.items){
    const x=needSample(s,it.sampleId);
    if(x.status!=='实存') throw Error('样本 '+x.id+' 状态为「'+x.status+'」，不能消耗');
    const unknown=x.volume==null,mode=it.mode||'measured';
    const qty=mode==='whole'?1:Number(it.qty??0),vol=Number(it.volume??0);
    if(!Number.isFinite(qty)||!Number.isFinite(vol)||vol!==r3(vol))throw Error('体积最多三位小数');
    if(seen.has(x.id))throw Error('同一样本请合并登记');
    seen.add(x.id);
    if(mode!=='measured'&&(!unknown||e.type!=='WB'||!planned.has(x.id)||!['partial','whole'].includes(mode)||vol<=0))throw Error('消耗方式与样本不符');
    if(mode==='whole'&&x.qty!==1)throw Error('仅剩一管时可整管核销');
    if(mode==='partial'&&qty)throw Error('部分取用不能扣管数');
    if(e.type==='WB'&&planned.has(x.id)){
      const c=coverage[x.id],remaining=r3(planned.get(x.id)-(c?.volume||0));
      if(c?.whole||remaining<=0||vol>remaining+EPS)throw Error(x.id+' 已覆盖或超出未登记量');
      if(mode==='whole'&&vol!==remaining)throw Error('整管用完时请核对实际泳道用量');
    }
    if(qty<0||vol<0) throw Error('消耗量不能为负');
    if(qty<=0&&vol<=0) continue;
    if(qty>0){ if(x.qty==null) throw Error(x.id+' 容器数量未知，请先盘点'); if(qty-x.qty>EPS) throw Error(x.id+' 容器数量不足'); x.qty=r3(x.qty-qty); if(x.qty<=EPS)x.qty=0; }
    if(vol>0&&mode==='measured'){ if(unknown) throw Error(x.id+' 请选择部分取用或整管用完'); if(vol-x.volume>EPS) throw Error(x.id+' 体积不足'); x.volume=r3(x.volume-vol); if(x.volume<=EPS)x.volume=0; }
    let auto=0; if(qty>0&&x.qty===0) auto=clearOnEmpty(x);
    settle(x);
    if(mode==='whole')x.volume=0;
    const detail=mode==='partial'?' · 取用 '+vol+' μL，余量待核':mode==='whole'?' · 整管用完，上样 '+vol+' μL，原体积未知':'';
    x.last='实验消耗 '+a.expId+': '+a.reason+detail; x.updatedAt=time;
    txPush(s,{opId:a.opId,sampleId:x.id,kind:'消耗',qtyDelta:r3(-qty),volumeDelta:r3(-(vol+auto)),qtyAfter:x.qty,volumeAfter:x.volume,autoClearedVolume:auto||undefined,exp:a.expId,reason:a.reason+detail,time,mode,usedVolume:vol,volumeWasUnknown:unknown});
    done.push({sampleId:x.id,mode,qty:r3(qty),volume:r3(vol),qtyAfter:x.qty,volumeAfter:x.volume,status:x.status});
  }
  if(!done.length) throw Error('消耗量为 0');
  s.operations.push({id:a.opId,kind:'消耗',time,exp:a.expId,items:done,reason:a.reason});
  e.consumedOpIds=[...new Set([...(e.consumedOpIds||[]),a.opId])];
  return validate(s);
}
/* 报废 / 丢失：与「耗尽」区分——耗尽=正常用完；报废=人为废弃（污染/失败/过期）；丢失=找不到。
   追加负数流水，不覆盖历史；整份样本处理完（容器清零，或液体体积清零）后状态记为「报废」/「丢失」。 */
function dispose(s0,a){
  const s=clone(s0); ensureOpNew(s,a.opId);
  const kind=a.kind;
  if(kind!=='报废'&&kind!=='丢失') throw Error('处理类型只能是「报废」或「丢失」');
  const x=needSample(s,a.sampleId);
  if(x.status!=='实存') throw Error('样本 '+x.id+' 状态为「'+x.status+'」，只有「实存」样本可以登记'+kind);
  needReason(a); checkExp(s,a.exp);
  const qty0=Number(a.qty)||0, vol0=Number(a.volume)||0, time=timeOf(a);
  if(qty0<0||vol0<0) throw Error(kind+'数量/体积不能为负');
  if(qty0<=0&&vol0<=0) throw Error(kind+'容器数量或体积至少填写一项且大于 0');
  const before={qty:x.qty,volume:x.volume};
  if(qty0>0){ if(x.qty==null) throw Error('样本 '+x.id+' 容器数量未知，请先盘点'); if(qty0-x.qty>EPS) throw Error(kind+'数量 '+qty0+' 超过现有容器数量 '+x.qty); x.qty=r3(x.qty-qty0); if(x.qty<=EPS)x.qty=0; }
  if(vol0>0){ if(x.volume==null) throw Error('样本 '+x.id+' 体积未知，请先盘点'); if(vol0-x.volume>EPS) throw Error(kind+'体积 '+vol0+' 超过现有体积 '+x.volume+' μL'); x.volume=r3(x.volume-vol0); if(x.volume<=EPS)x.volume=0; }
  /* 与消耗一致的核销规则：容器清零 → 管内容积一并核销；液体体积清零 → 余下容器一并核销 */
  let auto=0, autoQty=0;
  if(x.qty!=null&&x.qty<=EPS&&x.volume!=null&&x.volume>EPS) auto=clearOnEmpty(x);
  if(x.volume!=null&&x.volume<=EPS&&x.qty!=null&&x.qty>EPS){ autoQty=x.qty; x.qty=0; }
  const gone=(x.qty==null||x.qty<=EPS)&&(x.volume==null||x.volume<=EPS);
  if(gone) x.status=kind; else settle(x);
  x.last=kind+': '+a.reason; x.updatedAt=time;
  const qtyTotal=r3(qty0+autoQty), volTotal=r3(vol0+auto);
  s.operations.push({id:a.opId,kind,time,sourceId:x.id,sourceQty:qtyTotal,sourceVolume:volTotal,reason:a.reason,exp:a.exp||'',before,after:{qty:x.qty,volume:x.volume,status:x.status},autoClearedVolume:auto||undefined,autoClearedQty:autoQty||undefined});
  txPush(s,{opId:a.opId,sampleId:x.id,kind,qtyDelta:qtyTotal?r3(-qtyTotal):0,volumeDelta:volTotal?r3(-volTotal):0,qtyAfter:x.qty,volumeAfter:x.volume,autoClearedVolume:auto||undefined,autoClearedQty:autoQty||undefined,exp:a.exp||'',reason:a.reason,time});
  return validate(s);
}
function applyOp(s,op){
  if(!op||!op.opId) throw Error('每个操作必须包含 opId');
  switch(op.kind){
    case '消耗': return consume(s,op);
    case '入库': return stockIn(s,op);
    case '盘点': return inventoryCheck(s,op);
    case '纠正': return correctTx(s,op);
    case '报废': case '丢失': return dispose(s,op);
    default: if(RULES[op.kind]) return transform(s,op); throw Error('未知操作类型: '+op.kind);
  }
}

/* ---------- 稀释计算：质量守恒（用于稀释 / 加 Loading） ---------- */
function dilutionCalc(src,usedVolume,diluentVolume){
  const used=Number(usedVolume)||0, dil=Number(diluentVolume)||0;
  if(used<=0) throw Error('取用体积必须大于 0');
  if(dil<0) throw Error('稀释/加载体积不能为负');
  const total=r3(used+dil);
  const conc=src&&src.concentration!=null?Number(src.concentration):null;
  const mass=conc!==null?r3(conc*used):null;
  return {volume:total,concentration:conc!==null?r3(mass/total):null,mass};
}

/* ---------- WB 泳道估算 ---------- */
function wbEstimate(e){
  const map={};
  for(const g of ((e.wb&&e.wb.gels)||[])) for(const l of (g.lanes||[])){
    const v=Number(l.loadVolume)||0;
    if(!l.marker&&l.sampleId&&v>0) map[l.sampleId]=r3((map[l.sampleId]||0)+v);
  }
  return Object.entries(map).map(([sampleId,volume])=>({sampleId,volume}));
}

/* ---------- qPCR：Ct 导入、质控、相对表达 ---------- */
function ctImport(text,wells){
  const rows=String(text||'').trim().split(/\r?\n/);
  if(!/^well[,\t]ct$/i.test((rows.shift()||'').trim())) throw Error('表头须为 Well,Ct 或 Well<Tab>Ct');
  const out=clone(wells||{}), seen=new Set;
  for(const row of rows){
    if(!row.trim()) continue;
    const [raw,v,...extra]=row.split(/[,\t]/), m=/^([A-H])0?([1-9]|1[0-2])$/i.exec((raw||'').trim());
    if(!m||extra.length) throw Error('无效孔位或列数: '+row);
    const w=m[1].toUpperCase()+Number(m[2]);
    if(seen.has(w)) throw Error('重复孔位 '+w); seen.add(w);
    const ct=(v||'').trim(), und=/^undetermined$/i.test(ct);
    if(ct!==''&&!und&&(!Number.isFinite(Number(ct))||Number(ct)<0)) throw Error('Ct无效 '+w);
    /* 导入只覆盖 Ct 数值与状态：Undetermined → 未检出(nd)；空白 → 缺失(missing)；数字 → 正常 */
    out[w]=Object.assign({},out[w]||{},{ct:ct===''||und?null:Number(ct),ctStatus:ct===''?'missing':und?'nd':''});
  }
  return out;
}
const isNtc=t=>t.kind==='NTC'||/^ntc/i.test(t.sample||'');
const isNrt=t=>t.kind==='NRT'||/no[-_ ]?rt/i.test(t.sample||'');
function qpcr(e,settings){
  const cfg=Object.assign(clone(DEFAULT_SETTINGS),settings||{});
  const groups={}, warnings=[], allWells=Object.entries(e.wells||{});
  for(const [w,t] of allWells){
    if(isNtc(t)){
      if(Number.isFinite(t.ct)&&t.ct<cfg.ntcCtLimit) warnings.push({level:'warn',well:w,msg:'NTC 孔 '+w+' 出现扩增（Ct='+t.ct+' < '+cfg.ntcCtLimit+'）'});
      continue;
    }
    if(isNrt(t)){
      if(Number.isFinite(t.ct)&&t.ct<cfg.ntcCtLimit) warnings.push({level:'warn',well:w,msg:'No-RT 对照孔 '+w+' 出现扩增（Ct='+t.ct+'）'});
      continue;
    }
    if(!t.sample||!t.gene) continue;
    if(t.exclude) continue;
    if(!String(t.bioRep||'').trim()) warnings.push({level:'warn',well:w,msg:'孔 '+w+'（'+t.sample+' · '+t.gene+'）未填写生物学样本编号：只能合并为同一样本的技术复孔，不视为独立生物学样本'});
    if(!Number.isFinite(t.ct)){
      if(t.ctStatus==='missing') warnings.push({level:'warn',well:w,msg:'孔 '+w+'（'+t.sample+' · '+t.gene+'）Ct 未录入（待补充；未检出请标记为 ND）'});
      else warnings.push({level:'info',well:w,msg:'孔 '+w+' 未检出（Undetermined，无 Ct）（'+t.sample+' · '+t.gene+'）'});
      continue;
    }
    const k=[t.sample,t.gene,t.bioRep||''].join('|');
    (groups[k]=groups[k]||[]).push({well:w,ct:t.ct});
  }
  const rows=[];
  for(const k of Object.keys(groups)){
    const arr=groups[k], parts=k.split('|');
    const sample=parts[0], gene=parts[1], bio=parts[2]||'';
    const n=arr.length, mean=arr.reduce((a,v)=>a+v.ct,0)/n;
    const sd=n>1?Math.sqrt(arr.reduce((a,v)=>a+(v.ct-mean)*(v.ct-mean),0)/(n-1)):0;
    const flags=[];
    if(n===1) flags.push('单孔（无技术复孔）');
    if(n>1&&sd>cfg.techSdLimit) flags.push('技术复孔 SD='+sd.toFixed(3)+' 超过阈值 '+cfg.techSdLimit);
    rows.push({sample,gene,bioRep:bio,n,wells:arr.map(a=>a.well),mean:r3(mean),sd:r3(sd),flags});
  }
  const ref=e.reference||'';
  const find=(sample,gene,bio)=>rows.find(r=>r.sample===sample&&r.gene===gene&&r.bioRep===bio);
  for(const r of rows) if(ref&&r.gene!==ref&&!find(r.sample,ref,r.bioRep)) warnings.push({level:'warn',msg:'样本 '+r.sample+(r.bioRep?'（'+r.bioRep+'）':'')+' 缺少内参 '+ref+' 数据'});
  if(!ref) warnings.push({level:'warn',msg:'未设置内参基因'});
  else if(!rows.some(r=>r.gene===ref)) warnings.push({level:'warn',msg:'未找到内参 '+ref+' 的有效数据'});
  if(!allWells.some(([w,t])=>isNtc(t))) warnings.push({level:'info',msg:'未设置 NTC 对照孔'});
  /* 校准样本对照：取校准样本全部生物学重复的 ΔCt 平均值作为对照（对照样本与处理样本的生物学编号不同，如 C-Bio1 / T-Bio1，不能按编号相同配对） */
  const ctrlDelta={};
  if(e.control&&ref){
    const acc={};
    for(const r of rows){
      if(r.sample!==e.control||r.gene===ref) continue;
      const rr=find(e.control,ref,r.bioRep); if(!rr) continue;
      (acc[r.gene]=acc[r.gene]||[]).push(r.mean-rr.mean);
    }
    for(const g of Object.keys(acc)) ctrlDelta[g]=r3(acc[g].reduce((a,b)=>a+b,0)/acc[g].length);
  }
  const results=[];
  for(const r of rows){
    if(!ref||r.gene===ref) continue;
    const refRow=find(r.sample,ref,r.bioRep); if(!refRow) continue;
    const deltaCt=r3(r.mean-refRow.mean);
    let deltaDeltaCt=null, fold=null;
    if(e.control&&ctrlDelta[r.gene]!==undefined){
      deltaDeltaCt=r3(deltaCt-ctrlDelta[r.gene]); fold=r3(Math.pow(2,-deltaDeltaCt));
    }
    results.push({sample:r.sample,gene:r.gene,bioRep:r.bioRep,n:r.n,meanCt:r.mean,sdCt:r.sd,deltaCt,deltaDeltaCt,fold,flags:r.flags.slice()});
  }
  if(e.control&&ref&&rows.some(r=>r.gene!==ref)&&!Object.keys(ctrlDelta).length)
    warnings.push({level:'warn',msg:'校准样本 '+e.control+' 缺少可用于对比的「内参 + 靶标」数据（同一生物学样本编号下），无法计算 2^-ΔΔCt，仅输出 ΔCt'});
  const bioMap={};
  for(const x of results){ if(x.fold===null) continue; const k=x.sample+'|'+x.gene; (bioMap[k]=bioMap[k]||[]).push(x); }
  const bio=Object.keys(bioMap).map(k=>{
    const arr=bioMap[k], parts=k.split('|'), folds=arr.map(x=>x.fold);
    const reps=arr.map(x=>x.bioRep);
    const labelled=[...new Set(reps.filter(Boolean))];
    const mean=folds.reduce((a,b)=>a+b,0)/folds.length;
    const sd=folds.length>1?Math.sqrt(folds.reduce((a,v)=>a+(v-mean)*(v-mean),0)/(folds.length-1)):null;
    return {sample:parts[0],gene:parts[1],groups:arr.map(x=>({bioRep:x.bioRep,fold:x.fold})),nBio:labelled.length,nRows:arr.length,
      meanFold:r3(mean),sdFold:sd===null?null:r3(sd),note:!labelled.length?'未填写生物学样本编号：仅技术复孔，不能作为独立生物学样本统计':(labelled.length<arr.length?'含未编号的孔：未编号孔只按技术复孔合并，不计入独立生物学样本数':'')};
  });
  return {rows,results,bio,warnings};
}
function csvCell(v){ const s=v==null?'':String(v); return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; }
function toCsv(head,rows){ return [head.join(',')].concat(rows.map(r=>r.map(csvCell).join(','))).join('\n'); }
function qpcrCsv(e,settings){
  const q=qpcr(e,settings);
  const raw=toCsv(['Well','Sample','BioSample','Gene','Ct','Exclude','ExcludeReason','Kind'],
    Object.entries(e.wells||{}).map(([w,t])=>[w,t.sample||'',t.bioRep||'',t.gene||'',Number.isFinite(t.ct)?t.ct:(t.ctStatus==='nd'?'ND':''),t.exclude?'1':'0',t.excludeReason||'',t.kind||'']));
  const qc=toCsv(['Sample','Gene','BioSample','N','MeanCt','SdCt','Wells','Flags'],q.rows.map(r=>[r.sample,r.gene,r.bioRep,r.n,r.mean,r.sd,r.wells.join(' '),r.flags.join('; ')]));
  const res=toCsv(['Sample','Gene','BioSample','N','MeanCt','SdCt','DeltaCt','DeltaDeltaCt','Fold(2^-ddCt)','Flags'],
    q.results.map(r=>[r.sample,r.gene,r.bioRep,r.n,r.meanCt,r.sdCt,r.deltaCt,r.deltaDeltaCt==null?'':r.deltaDeltaCt,r.fold==null?'':r.fold,r.flags.join('; ')]));
  const bio=toCsv(['Sample','Gene','BioGroups','NBio','MeanFold','SdFold','Note'],q.bio.map(b=>[b.sample,b.gene,b.groups.map(g=>(g.bioRep||'-')+':'+g.fold).join(' '),b.nBio,b.meanFold,b.sdFold==null?'':b.sdFold,b.note]));
  const warn=toCsv(['Level','Well','Message'],q.warnings.map(w=>[w.level,w.well||'',w.msg]));
  return {raw,qc,results:res,bio,warn};
}

/* ---------- 实验记录一致性校验（保存实验时阻断 error，页面常驻显示 error/warning） ---------- */
function expCheck(e){
  const errors=[],warnings=[];
  if(!e) return {errors,warnings};
  const status=e.status||'计划中', plan=PLAN_STATUSES.includes(status), late=LATE_STATUSES.includes(status);
  const dk=e.dataKind||'', src=String(e.dataSource||'').trim();
  if(e.type==='qPCR'){
    const wells=Object.entries(e.wells||{});
    for(const [w,t] of wells){
      if(isNtc(t)||isNrt(t)||t.exclude) continue;
      if((t.sample||t.gene)&&!String(t.bioRep||'').trim())
        errors.push('孔 '+w+'（'+(t.sample||'?')+(t.gene?' · '+t.gene:'')+'）缺少生物学样本编号（如 C-Bio1）：每个样本孔必须归属到明确的独立生物学样本');
    }
    const ctWells=wells.filter(([w,t])=>!isNtc(t)&&!isNrt(t)&&!t.exclude&&t.sample&&t.gene&&Number.isFinite(t.ct)).map(([w])=>w);
    if(ctWells.length){
      if(plan&&dk!=='模拟') errors.push('状态为「'+status+'」却已录入 '+ctWells.length+' 个孔的 Ct：排练/测试数据请把「数据性质」标为「模拟/排练」；正式结果请把状态改为「执行中」或之后');
      if(dk==='实测'&&!src) errors.push('数据性质为「实测」，必须填写原始数据来源（仪器导出文件 / 运行编号）');
      if(late&&!dk) errors.push('状态为「'+status+'」时必须注明数据性质（实测 / 模拟·排练）');
      if(dk==='模拟'&&['已完成','已归档'].includes(status)) errors.push('模拟/排练数据不能标记为「'+status+'」');
    }
  }else if(e.type==='WB'){
    const lanes=((e.wb&&e.wb.gels)||[]).flatMap(g=>g.lanes||[]).filter(l=>!l.marker&&l.sampleId);
    if((e.consumedOpIds||[]).length&&plan) errors.push('已确认实际消耗，状态不应仍为「'+status+'」：请先更新为「执行中」或之后并保存');
    if(['已完成','已归档'].includes(status)&&!src) errors.push('状态为「'+status+'」时必须填写原始数据来源（原始图片文件名 / 仪器导出）');
    const linkOps=(e.consumeLinks||[]).map(l=>l.opId), dupOps=[...new Set(linkOps.filter((x,i)=>linkOps.indexOf(x)!==i))];
    if(dupOps.length) errors.push('同一消耗记录被重复关联：'+dupOps.join('、')+'（一次消耗只能关联一次，可拆分到多条泳道）');
    /* 阶段级确认：未确认任何阶段且已进入执行态 → 提示 */
    const st=wbActualStatus(e);
    if(!st.confirmedStages&&WB_EXEC_STATUSES.includes(status))
      warnings.push('本次实验尚未确认任何执行阶段：请按「制胶/电泳/转膜/封闭/一抗/二抗/显影」逐个确认，未执行的阶段保持「未执行」（不会把计划值当作实际事实）');
    /* 已确认阶段里的参数不应为空（除非该阶段标记了参数未知） */
    for(const si of st.stages){
      if(si.state==='confirmed'&&si.missing.length){
        const unknown=si.unknownParams||[];
        const realMissing=si.missing.filter(k=>!unknown.includes(k));
        if(realMissing.length) warnings.push('阶段「'+si.label+'」已确认执行，但参数仍有空项（'+realMissing.map(k=>{const m=WB_CONDS.find(x=>x[0]===k);return m?m[1]:k}).join('、')+'）：请补齐，或把该参数标记为「未知」');
      }
    }
    const seen=new Set();
    for(const l of lanes){
      const key=l.sampleId+'|'+l.loadVolume+'|'+l.targetMass+'|'+l.conc;
      if(l.loadVolume!=null&&l.conc==null){
        const m=l.sampleId+'：浓度未知，实际上样质量「待确认」（目标上样量 '+(l.targetMass!=null?l.targetMass+' μg':'未填')+' 尚未被浓度×体积证实）';
        if(!seen.has(m)){seen.add(m);warnings.push(m)}
      }
      if(l.loadMass!=null&&l.targetMass!=null&&Math.abs(l.loadMass-l.targetMass)>Math.max(0.5,Math.abs(l.targetMass)*0.1))
        warnings.push(l.sampleId+'：按 浓度×体积 计算实际上样质量 '+l.loadMass+' μg，与目标上样量 '+l.targetMass+' μg 相差超过 10%');
      if(l.targetMass!=null&&l.loadVolume==null) warnings.push(l.sampleId+'：填写了目标上样量但未填实际上样体积，无法估算实际质量与扣减体积');
      if(l.loadVolume!=null&&!l.conc&&!String(l.concNote||'').trim()) warnings.push(l.sampleId+'：未记录浓度来源（BCA 结果 / 检测记录）');
      void key;
    }
  }else{
    if(late&&!src) warnings.push('状态为「'+status+'」但未填写原始数据来源');
  }
  return {errors,warnings};
}

/* ---------- P1 科研数据一致性：信息完整度、计划/实际分层、来源链、批次、健康检查（全部只读，不改数据） ---------- */
const CORE_INFO_TYPES=['RNA','cDNA','蛋白','待上样蛋白'];
/* 实物状态（实存/耗尽…）与信息完整度分开：数据里登记「已确认」不代表浓度/变性/Loading 等字段已知 */
function infoStatus(x){
  if(!x) return {label:'无记录',missing:['样本不存在'],coreUnknown:true};
  const miss=[],t=x.type;
  if(x.qty==null) miss.push('数量未知');
  if(LIQUID.includes(t)&&x.volume==null) miss.push('体积未知');
  if(CORE_INFO_TYPES.includes(t)&&x.concentration==null) miss.push('浓度未知');
  if(PROTEIN_TYPES.includes(t)){
    const a=x.attrs||{};
    const dt=String(a.denatTemp||'').trim(),ld=String(a.loading||'').trim();
    if(!dt||dt==='未知'||dt==='温度未知') miss.push('变性温度未知');
    if(!ld||ld==='未知'||ld==='Loading未知') miss.push('Loading 未填');
    if(!String(a.proteinSource||'').trim()) miss.push('蛋白来源未知');
    if(!String(a.actualPrepDate||'').trim()) miss.push('制备日期未知');
  }
  const coreUnknown=(x.qty==null)||(LIQUID.includes(t)&&x.volume==null);
  const label=!miss.length?'信息完整':(coreUnknown?'待核实':'部分待核实');
  return {label,missing:miss,coreUnknown};
}
/* WB 分层状态：V0.4 改为「阶段级确认」——每个阶段 state = unconfirmed/confirmed/partial/unknown/paused/terminated。
   不再把单一 actualConfirmed 布尔当作完整实际记录。 */
const WB_EXEC_STATUSES=['执行中','待分析','已完成','待复核','已归档','终止'];
/* 某阶段实际填了哪些条件、缺哪些；state 说明见 stageStateLabel */
function wbStageInfo(e,key){
  const w=(e&&e.wb)||{},st=WB_STAGES.find(x=>x.key===key)||{key,label:key,conds:[]};
  const sc=(w.stageConfirm&&w.stageConfirm[key])||{state:'unconfirmed',confirmedAt:'',unknownParams:[]};
  const blank=v=>v===undefined||v===null||String(v).trim()==='';
  const filled=st.conds.filter(k=>!blank((w.actual||{})[k]));
  const missing=st.conds.filter(k=>blank((w.actual||{})[k]));
  return {key,label:st.label,conds:st.conds,state:sc.state,confirmedAt:sc.confirmedAt||'',unknownParams:sc.unknownParams||[],filled,missing,
    filledCount:filled.length,total:st.conds.length};
}
function stageStateLabel(state){ return ({unconfirmed:'未执行',confirmed:'已执行',partial:'部分确认',unknown:'已执行（参数未知）',paused:'暂停',terminated:'终止'})[state]||state||'未执行'; }
/* 汇总：确认阶段数 / 总阶段数；actual 是否被任何阶段确认 */
function wbActualStatus(e){
  const w=(e&&e.wb)||{};
  const infos=WB_STAGES.map(s=>wbStageInfo(e,s.key));
  const confirmed=infos.filter(i=>['confirmed','partial','unknown','paused','terminated'].includes(i.state));
  const fullyConfirmed=infos.filter(i=>i.state==='confirmed');
  const blank=v=>v===undefined||v===null||String(v).trim()==='';
  const filledK=WB_KEYS.filter(k=>!blank((w.actual||{})[k]));
  const missing=WB_KEYS.filter(k=>blank((w.actual||{})[k]));
  let level;
  if(!confirmed.length) level='none';
  else if(filledK.length>=WB_KEYS.length) level='complete';
  else level='partial';
  const label=!confirmed.length?'实际未确认（仅计划值）'
    :(level==='complete'?'实际全部确认（'+WB_KEYS.length+'/'+WB_KEYS.length+' 项）'
    :'实际部分确认（'+filledK.length+'/'+WB_KEYS.length+' 项，'+confirmed.length+'/'+WB_STAGES.length+' 阶段）');
  return {level,label,stages:infos,confirmedStages:confirmed.length,totalStages:WB_STAGES.length,
    filled:filledK.length,total:WB_KEYS.length,missing,
    missingLabels:missing.map(k=>{const m=WB_CONDS.find(x=>x[0]===k);return m?m[1]:k}),
    confirmed:!!confirmed.length,executed:WB_EXEC_STATUSES.includes(e&&e.status)};
}
/* 计划 vs 实际 逐项对照：actual 只在对应阶段已确认时视为实际值；未确认项为空（不把计划当实际） */
function wbDeviations(e){
  const w=(e&&e.wb)||{},c=w.common||{},a=w.actual||{};
  const stageConfirmedKey=k=>{ const st=WB_STAGES.find(s=>s.conds.includes(k)); if(!st) return true;
    const sc=(w.stageConfirm&&w.stageConfirm[st.key])||{}; return ['confirmed','partial','unknown','paused','terminated'].includes(sc.state); };
  const out=[];
  for(const [k,label] of WB_CONDS){
    const p=String(c[k]==null?'':c[k]).trim(),av=String(a[k]==null?'':a[k]).trim();
    const conf=stageConfirmedKey(k);
    if(!p&&!(conf&&av)) continue;
    out.push({key:k,label,plan:p,actual:conf?av:'',changed:conf&&av!==''&&p!==av,unfilled:conf&&av===''});
  }
  return out;
}
/* 阶段确认写入：state 支持 unconfirmed/confirmed/partial/unknown/paused/terminated；unknownParams 记录该阶段参数未知的键 */
function wbSetStage(s0,a){
  const s=clone(s0);
  const e=s.experiments.find(x=>x.id===a.expId); if(!e) throw Error('实验不存在: '+a.expId);
  const w=e.wb=e.wb||{}; w.stageConfirm=w.stageConfirm||{};
  const st=WB_STAGES.find(x=>x.key===a.stage); if(!st) throw Error('未知阶段: '+a.stage);
  const valid=['unconfirmed','confirmed','partial','unknown','paused','terminated'];
  const state=a.state; if(!valid.includes(state)) throw Error('未知阶段状态: '+state);
  const sc=w.stageConfirm[st.key]=w.stageConfirm[st.key]||{state:'unconfirmed',confirmedAt:'',unknownParams:[]};
  sc.needsReconfirm=state==='unconfirmed';
  if(state==='confirmed')for(const k of st.conds){
    w.actual=w.actual||{};
    if(!String(w.actual[k]??'').trim())w.actual[k]=String(w.common?.[k]??'');
  }
  sc.state=state;
  sc.confirmedAt=(state==='unconfirmed')?'':(a.time||new Date().toISOString());
  sc.unknownParams=Array.isArray(a.unknownParams)?a.unknownParams.slice():[];
  /* 阶段确认后：把该阶段涉及的条件值从计划复制到实际（仅当用户给了实际值或确认按计划；否则保持为空=未知） */
  if(a.confirmValues){
    for(const k of st.conds){
      const v=a.confirmValues[k];
      if(v===undefined||v===null) continue;
      w.actual=w.actual||{}; w.actual[k]=(v==='')?'':String(v);
    }
  }
  /* 撤销确认不删除实际值；保留为待核对草稿，不作为已确认事实。 */
  e.updatedAt=new Date().toISOString();
  return validate(s);
}
/* 所有实验类型统一的阶段信息：计划 / 实际 / 结果 / 原始数据是否已记录 */
function expStage(e){
  if(!e) return {status:'',stage:'',hasPlan:false,hasActual:false,hasResult:false,hasEvidence:false,actualLabel:''};
  const status=e.status||'计划中',w=e.wb||{};
  const hasPlan=e.type==='WB'?WB_KEYS.some(k=>String((w.common||{})[k]||'').trim()!==''):!!String(e.plan||'').trim();
  let hasActual,actualLabel;
  if(e.type==='WB'){ const st=wbActualStatus(e); hasActual=st.level!=='none'; actualLabel=st.label; }
  else { hasActual=!!String(e.actual||'').trim(); actualLabel=hasActual?'实际记录已填':'实际未填（仅计划）'; }
  const hasResult=!!(String(e.result||'').trim()||String(e.conclusion||'').trim());
  const hasEvidence=!!((e.files||[]).length||String(e.dataSource||'').trim());
  const stage=PLAN_STATUSES.includes(status)?(hasActual?'样本准备（已有实际记录）':'计划阶段')
    :(status==='执行中'?'执行中':(status==='终止'?'已终止':(LATE_STATUSES.includes(status)?'已执行 / 后处理':'其他（'+status+'）')));
  return {status,stage,hasPlan,hasActual,hasResult,hasEvidence,actualLabel};
}
/* 来源链（上游）与衍生（下游）：来源关系来自 sample.sourceId + 产生该样本的操作（流水），不依赖备注文字 */
function lineage(s,id){
  const byId=sid=>(s.samples||[]).find(x=>x.id===sid)||null;
  const up=[]; let cur=byId(id),guard=0;
  while(cur&&cur.sourceId&&guard++<50){
    const src=byId(cur.sourceId);
    const op=(cur.sourceOpId&&(s.operations||[]).find(o=>o.id===cur.sourceOpId))||(s.operations||[]).find(o=>(o.products||[]).includes(cur.id))||null;
    up.unshift({sampleId:cur.id,sourceId:cur.sourceId,sourceExists:!!src,
      via:op?op.kind:(cur.last||''),time:op?op.time:(cur.createdAt||''),date:cur.prepDate||(op&&op.date)||'',
      sourceVolume:op&&op.sourceVolume!=null?op.sourceVolume:null,sourceQty:op&&op.sourceQty?op.sourceQty:null,
      productVolume:cur.initialVolume!=null?cur.initialVolume:cur.volume,productQty:cur.initialQty!=null?cur.initialQty:cur.qty,
      reason:op?(op.reason||''):'',opId:op?op.id:''});
    if(!src) break; cur=src;
  }
  const down=[],seen=new Set([id]); let frontier=[id];
  while(frontier.length){
    const next=[];
    for(const x of (s.samples||[])) if(x.sourceId&&frontier.includes(x.sourceId)&&!seen.has(x.id)){ seen.add(x.id); down.push(x.id); next.push(x.id); }
    frontier=next;
  }
  return {id,root:up.length?up[0].sourceId:id,up,down};
}
function batchSiblings(s,id){
  const x=(s.samples||[]).find(v=>v.id===id); if(!x||!x.batchId) return [];
  return (s.samples||[]).filter(v=>v.id!==id&&v.batchId===x.batchId);
}
/* 手工补录 / 修正来源样本与批次（不改库存；拒绝自引用与循环来源） */
function setProvenance(s0,a){
  const s=clone(s0); const x=needSample(s,a.sampleId);
  if(a.sourceId!==undefined){
    const src=String(a.sourceId||'').trim();
    if(!src){ x.sourceId=null; x.sourceOpId=null; }
    else{
      if(src===x.id) throw Error('来源样本不能是样本自己');
      const p=s.samples.find(v=>v.id===src); if(!p) throw Error('来源样本不存在: '+src);
      let cur=p,guard=0;
      while(cur&&guard++<100){
        if(cur.id===x.id) throw Error('来源关系不能形成循环（'+src+' 的来源链中包含 '+x.id+'）');
        cur=cur.sourceId?s.samples.find(v=>v.id===cur.sourceId):null;
      }
      x.sourceId=src;
    }
  }
  if(a.batchId!==undefined) x.batchId=String(a.batchId||'').trim();
  x.updatedAt=new Date().toISOString();
  return validate(s);
}
/* 科研数据健康检查：只生成待核查清单，不修改任何数据。
   返回 {time,total,warnTotal,groups:[{id,title,severity,desc,items,count,hint}]} */
function healthCheck(s,opt){
  opt=opt||{};
  const byId=sid=>(s.samples||[]).find(x=>x.id===sid)||null;
  const groups=[];
  const add=(id,title,severity,desc,items,hint)=>{items=items||[];groups.push({id,title,severity,desc,items,count:items.length,hint:hint||''});};
  /* 1. 已消耗但未关联实验（库存已扣，仅缺关联；补关联不会重复扣减） */
  const un=unlinkedConsumes(s).map(o=>{
    let sug='';
    const x=o.sample;
    if(x&&PROTEIN_TYPES.includes(x.type)){
      for(const e of (s.experiments||[])){
        if(e.type!=='WB') continue;
        const hit=wbEstimate(e).find(t=>t.sampleId===x.id);
        if(hit&&hit.volume>0){ sug=e.id; break; }
      }
    }
    const how=o.volume>0?('消耗 '+o.volume+' μL'+(o.allocated?'（已分配 '+o.allocated+' μL，剩 '+(o.remaining==null?0:o.remaining)+' μL）':'')):('整管 '+o.qty+' 个（不按体积）');
    return {opId:o.opId,sampleId:o.sampleId,time:o.time,purpose:o.purpose,reason:o.reason,qty:o.qty,volume:o.volume,allocated:o.allocated,remaining:o.remaining,suggestExp:sug,
      msg:how+' · '+(o.purpose||o.reason||'消耗')+' · '+String(o.time||'').slice(0,16).replace('T',' ')+(sug?' · 疑似对应实验 '+sug:'')};
  });
  add('unlinked','已消耗但未关联实验','warn','这些出库记录已经扣过库存，但还没有关联到任何实验。补关联只建立追溯关系，不会再次扣减库存。',un,'点「关联到实验」选择实验并确认分配体积；疑似对应的实验已预先选中。');

  /* 2. WB 实际参数不完整却标记「已确认」 */
  const wbP=[];
  for(const e of (s.experiments||[])){
    if(e.type!=='WB') continue;
    const st=wbActualStatus(e);
    if(st.level==='partial') wbP.push({expId:e.id,missing:st.missing,missingLabels:st.missingLabels,filled:st.filled,total:st.total,
      msg:st.label+'，但已标记「已确认」；缺 '+st.missingLabels.join('、')});
  }
  add('wbActual','WB 实际参数不完整却标记「已确认」','warn','「实际按计划确认」只是一键复制计划值；未执行或未记录的条件应清空或补齐后再确认。未补齐前只算「部分确认」。',wbP,'打开实验 →「实际执行条件」逐项补齐；未执行的条件请清空，不要用计划值代替实际。');

  /* 3. WB 已上样执行但没有消耗关联 */
  const wbNo=[];
  for(const e of (s.experiments||[])){
    if(e.type!=='WB'||!WB_EXEC_STATUSES.includes(e.status)) continue;
    const lanes=((e.wb&&e.wb.gels)||[]).flatMap(g=>g.lanes||[]).filter(l=>!l.marker&&l.sampleId&&Number(l.loadVolume)>0);
    if(lanes.length&&!(e.consumeLinks||[]).length&&!(e.consumedOpIds||[]).length)
      wbNo.push({expId:e.id,msg:'状态「'+e.status+'」，泳道里填写了 '+lanes.length+' 个样本的上样体积，但没有任何消耗关联（也没有确认扣减）'});
  }
  add('wbNoConsume','WB 已上样执行但没有消耗关联','warn','有实际上样体积却没有任何消耗关联，库存扣减无法对应到这次实验。',wbNo,'打开实验 →「确认实际消耗并扣库存」，或导入历史待关联消耗记录。');

  /* 4. 蛋白变性温度 / Loading 未填 */
  const pa=(s.samples||[]).filter(x=>PROTEIN_TYPES.includes(x.type)&&x.status!=='作废').filter(x=>{
    const a=x.attrs||{},dt=String(a.denatTemp||'').trim(),ld=String(a.loading||'').trim();
    return !dt||dt==='未知'||dt==='温度未知'||!ld||ld==='未知'||ld==='Loading未知';
  });
  add('proteinAttrs','蛋白变性温度 / Loading 未填','info','不影响库存数量，只影响可读名称与 WB 泳道展示。Loading 常规按 5× 原液比例加入，最终为 1×，批量填「1×」即可。',pa.map(x=>({sampleId:x.id,msg:proteinName(s,x)})),'库存页 →「批量补填变性温度 / Loading」。');

  /* 5. 实存样本关键信息未确认（数量 / 体积 / 浓度） */
  const gaps=[];
  for(const x of (s.samples||[])){
    if(x.status!=='实存'&&x.status!=='待到货') continue;
    const st=infoStatus(x),m=st.missing.filter(t=>t!=='变性温度未知'&&t!=='Loading 未填');
    if(m.length) gaps.push({sampleId:x.id,missing:m,msg:'（'+x.type+'）'+m.join('、')});
  }
  add('infoGaps','实存样本关键信息未确认（数量 / 体积 / 浓度）','warn','这些样本实物存在，但部分信息仍是未知。未知保持「未知」，不要填 0 或推断值。',gaps,'打开样本 → 盘点 / 编辑属性补充。');

  /* 6. RNA → cDNA → 稀释 来源链缺少记录 */
  const prov=[];
  for(const x of (s.samples||[])){
    if(x.status==='作废'||['RNA','cDNA'].indexOf(x.type)<0) continue;
    if(!x.sourceId) prov.push({sampleId:x.id,msg:'（'+x.type+'）没有来源样本记录'+(x.type==='cDNA'?'：逆转录所用的 RNA 只能从备注文字里找':'（可能是稀释分装而来）')});
    else if(!byId(x.sourceId)) prov.push({sampleId:x.id,msg:'的来源样本 '+x.sourceId+' 在库中不存在'});
  }
  add('provenance','RNA → cDNA → 稀释 链缺少来源记录','info','来源关系应写进数据（sourceId + 操作流水），而不是只写在备注里。',prov,'点「来源关系补录（JSON）」或打开样本 → 编辑属性填写来源样本。');

  /* 7. 实验已完成但缺原始数据 / 结果 */
  const ev=[];
  for(const e of (s.experiments||[])){
    if(!['已完成','已归档'].includes(e.status)) continue;
    const hasFile=(e.files||[]).length>0,hasSrc=!!String(e.dataSource||'').trim(),hasRes=!!String(e.result||'').trim();
    if(!hasFile||!hasSrc||!hasRes){
      const m=[]; if(!hasFile)m.push('无附件'); if(!hasSrc)m.push('无原始数据来源'); if(!hasRes)m.push('无结果文字');
      ev.push({expId:e.id,msg:'（'+e.type+' · '+e.status+'）：'+m.join('、')});
    }
  }
  add('evidence','实验已完成但缺少原始数据 / 结果记录','warn','已完成 / 已归档的实验应有原始数据来源、附件（如膜图）和结果文字，否则结果无法复核。',ev,'打开实验 → 上传原始图片 / 导出文件，并填写原始数据来源与结果。');

  /* 8. 流水与库存数量不一致：期初 + 各操作流水累计 应等于样本当前 qty（液体还校验 volume） */
  const stockMismatch=[];
  for(const x of (s.samples||[])){
    if(x.status==='作废') continue;
    const txs=(s.transactions||[]).filter(t=>t.sampleId===x.id);
    const qtySum=r3(txs.reduce((n,t)=>n+(Number(t.qtyDelta)||0),0));
    if(x.qty!=null&&Number.isFinite(qtySum)&&Math.abs(qtySum-(Number(x.qty)||0))>EPS)
      stockMismatch.push({sampleId:x.id,msg:'流水累计数量 '+qtySum+' ≠ 当前登记 '+x.qty});
    if(LIQUID.includes(x.type)&&x.volume!=null){
      const volSum=r3(txs.reduce((n,t)=>n+(Number(t.volumeDelta)||0),0));
      if(Number.isFinite(volSum)&&Math.abs(volSum-(Number(x.volume)||0))>EPS)
        stockMismatch.push({sampleId:x.id,msg:'流水累计体积 '+volSum+' μL ≠ 当前登记 '+x.volume+' μL'});
    }
  }
  add('stockMismatch','流水与库存数量不一致','error','期初与各操作流水的累计数量/体积应当等于样本当前登记值；不一致说明有流水被误删或数量被直接改写。此检查只提示，不自动改数据。',stockMismatch,'逐条核对该样本的流水记录与当前登记值，找出差额来源后手动修正。');

  /* 9. 重复消耗关联：同一条消耗记录被多次写到 consumeLinks（可能重复扣减/重复追溯） */
  const dupConsume=[];
  for(const e of (s.experiments||[])){
    const seen=new Map();
    for(const l of (e.consumeLinks||[])){
      const key=l.opId+'|'+(l.gelId||'')+'|'+(l.laneId||'');
      if(seen.has(key)) dupConsume.push({expId:e.id,opId:l.opId,msg:'消耗记录 '+l.opId+' 在同一泳道/位置重复关联 '+seen.get(key)+' 次'});
      seen.set(key,(seen.get(key)||0)+1);
    }
  }
  add('dupConsume','重复消耗关联','warn','同一条消耗记录不应在同一泳道/位置重复建立关联，否则追溯与体积统计会重复计数。',dupConsume,'打开对应实验，移除重复的关联项（不会撤销实际消耗）。');

  /* 10. 已消耗但未分配到具体泳道（consumeLinks 有 volume 但 gelId/laneId 为空 = 待分配） */
  const unassignedLane=[];
  for(const e of (s.experiments||[])){
    for(const l of (e.consumeLinks||[])){
      if((Number(l.volume)||0)>0&&!l.gelId&&!l.laneId)
        unassignedLane.push({expId:e.id,opId:l.opId,sampleId:l.sampleId,msg:'消耗 '+l.opId+' 分配到 '+l.volume+' μL，但未落到具体胶/泳道（待分配）'});
    }
  }
  add('unassignedLane','已消耗但未分配到泳道','info','消耗体积已关联实验，但尚未落到某块胶的某条泳道。补齐后 WB 泳道图才能精确对应。',unassignedLane,'打开实验 → 泳道分配，把该消耗记录点到具体泳道（loaded / discarded / exhausted）。');

  /* 11. 名称与参数不一致：样本编号/名称里的温度、条件与实际 attrs 冲突（如「AD100」但变性温度≠100） */
  const nameMismatch=[];
  for(const x of (s.samples||[])){
    if(!PROTEIN_TYPES.includes(x.type)) continue;
    const a=x.attrs||{};
    const idTemp=(/[-_](\d{2,3})\s*(?:°|℃|c)?$/i.exec(String(x.id||''))||[])[1];
    const dt=String(a.denatTemp||'').trim();
    if(idTemp&&dt&&dt!=='室温'&&dt!=='未知'&&dt!=='温度未知'){
      const inDt=String(dt).match(/(\d{2,3})/); const d=(inDt||[])[1];
      if(d&&d!==idTemp) nameMismatch.push({sampleId:x.id,msg:'编号含 '+idTemp+'°，但变性温度登记为 '+dt});
    }
  }
  add('nameMismatch','名称与参数不一致','warn','样本编号/名称里暗示的温度或条件与实际登记的变性温度不一致，可能录错。',nameMismatch,'核对样本实际变性条件，修正 attrs 或重命名编号。');

  /* 12. 计划上样量超库存：WB 泳道计划上样体积合计超过该样本剩余体积 */
  const overPlan=[];
  for(const e of (s.experiments||[])){
    if(e.type!=='WB') continue;
    const est=wbEstimate(e);
    for(const t of est){
      const x=byId(t.sampleId); if(!x||!LIQUID.includes(x.type)) continue;
      const remain=x.volume; if(remain==null) continue;
      const covered=expCoverage(e,s)[t.sampleId];
      if(!covered?.whole&&t.volume-(covered?.volume||0)>remain+EPS)
        overPlan.push({expId:e.id,sampleId:t.sampleId,msg:'计划上样 '+t.volume+' μL > 剩余 '+remain+' μL（'+proteinName(s,x)+'）'});
    }
  }
  add('overPlan','计划上样量超库存','warn','WB 泳道计划上样体积合计超过了该样本当前剩余体积，实际执行可能不够。',overPlan,'核对泳道上样体积，或先补足库存/分装。');

  /* 13. 完整备份时间（由调用方传入 lastBackupAt；不传则不出这一组） */
  if('lastBackupAt' in opt){
    const at=opt.lastBackupAt,t=at?Date.parse(at):NaN,now=opt.now?new Date(opt.now).getTime():Date.now();
    const days=Number.isFinite(t)?(now-t)/86400000:null;
    const items=[];
    if(days===null) items.push({msg:'尚未导出过完整备份（ZIP）。浏览器 / 设备数据可能被系统清理，请导出完整备份并保存到 iPad「文件」App。'});
    else if(days>=7) items.push({msg:'距上次完整备份已 '+Math.floor(days)+' 天（'+String(at).slice(0,10)+'）。建议重新导出完整备份。'});
    add('backup','完整备份状态','info',days===null?'尚未备份':'最近完整备份 '+Math.floor(days)+' 天前',items,'数据管理 → 导出完整备份（ZIP）。');
  }
  const warnTotal=groups.filter(g=>g.severity==='warn').reduce((n,g)=>n+g.count,0);
  const total=groups.reduce((n,g)=>n+g.count,0);
  return {time:new Date().toISOString(),groups,total,warnTotal};
}

/* ---------- 增量导入（ChatGPT 生成 JSON） ---------- */
function previewImport(s0,obj){
  if(!obj||obj.format!==IMPORT_FORMAT||obj.version!==1) throw Error('不是有效的增量导入格式：format 须为 "'+IMPORT_FORMAT+'"，version 须为 1');
  if(!obj.importId) throw Error('importId 必填（用于防重复导入）');
  if(!Array.isArray(obj.operations)||!obj.operations.length) throw Error('operations 为空');
  let s=clone(s0);
  if(s.imports.some(i=>i.importId===obj.importId)) throw Error('导入批次 '+obj.importId+' 已执行过，拒绝重复导入');
  const before={};
  for(const x of s.samples) before[x.id]={qty:x.qty,volume:x.volume};
  const done=[];
  for(const op of obj.operations){
    if(!op||!op.opId) throw Error('每个操作必须包含 opId（全局唯一）');
    if(s.operations.some(o=>o.id===op.opId)) throw Error('操作 '+op.opId+' 已存在，拒绝重复执行');
    s=applyOp(s,op);
    done.push(op.opId);
  }
  const changes=[], created=[];
  for(const x of s.samples){
    const b=before[x.id];
    if(!b){ created.push(x.id); continue; }
    if(b.qty!==x.qty||b.volume!==x.volume) changes.push({sampleId:x.id,qtyBefore:b.qty,qtyAfter:x.qty,volumeBefore:b.volume,volumeAfter:x.volume});
  }
  for(const id of created){ const x=s.samples.find(v=>v.id===id); changes.push({sampleId:id,qtyBefore:null,qtyAfter:x.qty,volumeBefore:null,volumeAfter:x.volume,created:true}); }
  return {state:s,importId:obj.importId,ops:done,changes};
}
function applyImport(s0,obj){
  const r=previewImport(s0,obj);
  r.state.imports.push({importId:r.importId,time:new Date().toISOString(),ops:r.ops,operations:obj.operations});
  return r.state;
}

/* ---------- 库存清单批量导入（一次新增多条样本 + 期初流水；只新增，不删除/不覆盖现有样本） ---------- */
const STOCK_IMPORT_FORMAT='l1cam-stock-import';
function previewStockImport(s0,obj){
  if(!obj||obj.format!==STOCK_IMPORT_FORMAT||obj.version!==1) throw Error('不是有效的库存清单导入格式：format 须为 "'+STOCK_IMPORT_FORMAT+'"，version 须为 1');
  if(!obj.importId) throw Error('importId 必填（用于防重复导入）');
  if(!Array.isArray(obj.samples)||!obj.samples.length) throw Error('samples 为空');
  let s=clone(s0);
  s.imports=s.imports||[];
  const opPrefix='stock:'+obj.importId+':';
  if(s.imports.some(i=>i.importId===obj.importId)||s.imports.some(i=>(i.ops||[]).some(op=>String(op).startsWith(opPrefix))))
    throw Error('导入批次 '+obj.importId+' 已执行过，拒绝重复导入');
  const now=new Date().toISOString();
  const ymd=(()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())})();
  const seen=new Set(), created=[];
  for(const it of obj.samples){
    if(!it||typeof it!=='object') throw Error('samples 中存在无效项');
    const id=String(it.id||'').trim();
    if(!id) throw Error('每条样本必须有唯一编号 id');
    if(seen.has(id)||s.samples.some(x=>x.id===id)) throw Error('样本编号已存在或重复: '+id);
    seen.add(id);
    const type=String(it.type||'').trim();
    if(TYPES.indexOf(type)<0) throw Error(id+'：未知样本类型「'+type+'」（可用：'+TYPES.join(' / ')+'）');
    const cell=String(it.cell||'').trim();
    if(!s.cellLines.some(c=>c.code===cell)) throw Error(id+'：细胞株代码「'+cell+'」不存在（请先在「细胞管理」新增该细胞株）');
    const qty=optNum0(it.qty), vol=optNum0(it.volume), conc=optNum0(it.concentration);
    if(qty!=null&&qty<0) throw Error(id+'：数量不能为负');
    if(vol!=null&&vol<0) throw Error(id+'：体积不能为负');
    if(conc!=null&&conc<0) throw Error(id+'：浓度不能为负');
    const unit=String(it.unit||'').trim()||((type==='冻存'||type==='活细胞'||PROTEIN_TYPES.indexOf(type)>=0)?'管':'份');
    const status=it.status==='待到货'?'待到货':'实存';
    const ds=String(it.dataStatus||'').trim()||((qty!=null&&(!LIQUID.includes(type)||vol!=null))?'已确认':'待核实');
    const cu=conc!=null?(String(it.concentrationUnit||'').trim()||((type==='RNA'||type==='cDNA')?'ng/μL':'μg/μL')):null;
    const time=it.time||now;
    s.samples.push({id,code:id,cell,type,status,qty,unit,initialQty:qty,volume:vol,initialVolume:vol,concentration:conc,concentrationUnit:cu,
      dataStatus:ds,lastInventoryDate:qty==null?null:ymd,sourceId:String(it.sourceId||'').trim()||null,sourceOpId:null,batchId:String(it.batchId||'').trim(),prepDate:String(it.prepDate||''),
      line:String(it.line||''),location:String(it.location||''),note:String(it.note||''),last:String(it.last||'')||('批量录入'+(obj.reason?'：'+obj.reason:'')),
      drug:String(it.drug||''),attrs:clone(it.attrs||{}),createdAt:time,updatedAt:time});
    s.transactions.push({id:'tx-'+opPrefix+id,time,opId:opPrefix+id,sampleId:id,kind:'期初',qtyDelta:qty,qtyAfter:qty,volumeDelta:vol,volumeAfter:vol,exp:'',reason:String(obj.reason||('库存清单批量导入 '+obj.importId))});
    created.push(id);
  }
  /* 来源样本校验：必须在库中已存在，或在本批次的清单里（允许按顺序引用同批导入的 RNA / cDNA） */
  for(const it of obj.samples){
    const sid=String(it.sourceId||'').trim(); if(!sid) continue;
    if(sid===String(it.id)) throw Error(it.id+'：来源样本不能是样本自己');
    if(!s.samples.some(x=>x.id===sid)) throw Error(it.id+'：来源样本 '+sid+' 不存在（请先导入来源样本，或在本批次中写在它之前）');
  }
  s.imports.push({importId:obj.importId,time:now,ops:created.map(id=>opPrefix+id),operations:clone(obj.samples),kind:'库存清单批量导入'});
  s.updatedAt=now;
  s=validate(s);
  const changes=created.map(id=>{const x=s.samples.find(v=>v.id===id);return {sampleId:id,created:true,qtyBefore:null,qtyAfter:x.qty,volumeBefore:null,volumeAfter:x.volume};});
  return {state:s,importId:obj.importId,created,changes};
}
function applyStockImport(s0,obj){ return previewStockImport(s0,obj).state; }

/* ---------- 来源关系 / 批次补录（对已录入的样本补 sourceId / batchId；不改数量、体积、库存流水） ---------- */
const REL_IMPORT_FORMAT='l1cam-relation-import';
function previewRelationImport(s0,obj){
  if(!obj||obj.format!==REL_IMPORT_FORMAT||obj.version!==1) throw Error('不是有效的来源关系补录格式：format 须为 "'+REL_IMPORT_FORMAT+'"，version 须为 1');
  if(!obj.importId) throw Error('importId 必填（用于防重复导入）');
  if(!Array.isArray(obj.relations)||!obj.relations.length) throw Error('relations 为空');
  let s=clone(s0);
  s.imports=s.imports||[];
  if(s.imports.some(i=>i.importId===obj.importId)) throw Error('导入批次 '+obj.importId+' 已执行过，拒绝重复导入');
  const changed=[];
  for(const r of obj.relations){
    if(!r||!r.sampleId) throw Error('relations 中存在缺少 sampleId 的项');
    needSample(s,r.sampleId);
    if(r.sourceId!==undefined) s=setProvenance(s,{sampleId:r.sampleId,sourceId:r.sourceId});
    if(r.batchId!==undefined) s=setProvenance(s,{sampleId:r.sampleId,batchId:r.batchId});
    if(r.note!==undefined) s.samples.find(v=>v.id===r.sampleId).note=String(r.note);
    changed.push(r.sampleId);
  }
  s.imports.push({importId:obj.importId,time:new Date().toISOString(),ops:changed.map(id=>'rel:'+obj.importId+':'+id),operations:clone(obj.relations),kind:'来源关系补录'});
  s.updatedAt=new Date().toISOString();
  s=validate(s);
  return {state:s,importId:obj.importId,changed};
}
function applyRelationImport(s0,obj){ return previewRelationImport(s0,obj).state; }

/* ---------- 汇总、提醒、状态摘要 ---------- */
function alerts(s){
  const out=[];
  for(const x of s.samples){
    if(x.status==='待到货'){ out.push({level:'info',sampleId:x.id,msg:x.id+' 待到货（数量/日期待确认）'}); continue; }
    if(x.status==='作废') continue;
    if(x.status==='耗尽'){ out.push({level:'warn',sampleId:x.id,msg:x.id+' 已耗尽'}); continue; }
    if(x.status==='报废'||x.status==='丢失'){ out.push({level:'info',sampleId:x.id,msg:x.id+' 已'+x.status+(x.last?'（'+x.last+'）':'')}); continue; }
    if(x.status!=='实存') continue;
    if(x.qty==null) out.push({level:'warn',sampleId:x.id,msg:x.id+' 容器数量未知，待盘点'});
    else if(x.qty===0) out.push({level:'warn',sampleId:x.id,msg:x.id+' 容器数量为 0，请盘点/入库或标记耗尽'});
    else if(x.qty<=s.settings.lowQty) out.push({level:'info',sampleId:x.id,msg:x.id+' 余量偏低（'+x.qty+(x.unit||'')+'）'});
    if(LIQUID.includes(x.type)){
      if(x.volume==null) out.push({level:'info',sampleId:x.id,msg:x.id+' 体积未知'});
      else if(x.volume===0) out.push({level:'warn',sampleId:x.id,msg:x.id+' 体积为 0，建议盘点/关闭容器'});
      else if(x.volume<=s.settings.lowVolume) out.push({level:'info',sampleId:x.id,msg:x.id+' 体积偏低（'+x.volume+' μL）'});
      if(x.concentration==null&&['RNA','cDNA','蛋白','待上样蛋白'].includes(x.type)) out.push({level:'info',sampleId:x.id,msg:x.id+' 浓度未知'});
    }
  }
  return out;
}
function cellSummary(s){
  const codes=s.cellLines.map(c=>c.code);
  for(const x of s.samples) if(x.cell&&codes.indexOf(x.cell)<0) codes.push(x.cell);
  return codes.map(code=>{
    const name=(s.cellLines.find(c=>c.code===code)||{}).name||code;
    const items=s.samples.filter(x=>x.cell===code), act=t=>items.filter(x=>x.type===t&&x.status==='实存');
    const pack=t=>{ const l=act(t); return {n:r3(l.reduce((a,x)=>a+(x.qty||0),0)),unknown:l.some(x=>x.qty==null),count:l.length,
      vol:r3(l.reduce((a,x)=>a+(x.volume||0),0)),volUnknown:l.some(x=>x.volume==null)}; };
    return {cell:code,name,live:pack('活细胞'),frozen:pack('冻存'),protein:pack('蛋白'),loaded:pack('待上样蛋白'),rna:pack('RNA'),cdna:pack('cDNA'),pellet:pack('细胞沉淀'),
      pending:items.filter(x=>x.status==='待到货').length,exhausted:items.filter(x=>x.status==='耗尽').length};
  });
}
function totalMass(x){
  if(x.volume==null||x.concentration==null) return null;
  const cu=x.concentrationUnit||'';
  if((x.type==='RNA'||x.type==='cDNA')&&(/ng\/μL|ng\/ul/i.test(cu)||!cu)) return {value:r3(x.volume*x.concentration/1000),unit:'μg'};
  if(/μg\/μL|ug\/ul|mg\/mL/i.test(cu)) return {value:r3(x.volume*x.concentration),unit:'μg'};
  return null;
}
function summary(s){
  const L=[], pack=p=>p.unknown?(p.n?p.n+'+未知':'未知'):String(p.n), vol=v=>v?(' / '+v+' μL'):'';
  L.push('# L1CAM Lab Manager 科研状态摘要','','生成时间：'+new Date().toLocaleString(),'','## 当前库存（仅实存）','');
  L.push('| 细胞株 | 活细胞 | 冻存 | 蛋白 | 待上样 | RNA | cDNA | 沉淀 | 待到货 |','|---|---|---|---|---|---|---|---|---|');
  for(const c of cellSummary(s)) L.push('| '+c.cell+(c.name&&c.name!==c.cell?' ('+c.name+')':'')+' | '+pack(c.live)+' | '+pack(c.frozen)+' | '+pack(c.protein)+vol(c.protein.vol)+' | '+pack(c.loaded)+' | '+pack(c.rna)+vol(c.rna.vol)+' | '+pack(c.cdna)+vol(c.cdna.vol)+' | '+pack(c.pellet)+' | '+c.pending+' |');
  L.push('','## 样本明细','');
  for(const x of s.samples.filter(x=>x.status!=='耗尽'&&x.status!=='作废'&&x.status!=='报废'&&x.status!=='丢失')){
    const extra=[];
    if(x.volume!=null) extra.push(x.volume+' μL');
    if(x.concentration!=null) extra.push(x.concentration+' '+(x.concentrationUnit||''));
    L.push('- **'+x.id+'** · '+x.cell+' · '+x.type+' · '+x.status+' · '+(x.qty==null?'数量未知':x.qty+(x.unit||''))+(extra.length?' · '+extra.join(' / '):'')+(x.sourceId?' · 来源 '+x.sourceId:'')+(x.note?' · '+x.note:''));
  }
  const al=alerts(s);
  if(al.length){ L.push('','## 提醒',''); for(const a of al) L.push('- '+(a.level==='warn'?'[注意] ':'')+a.msg); }
  L.push('','## 实验（最近 10 个）','');
  for(const e of s.experiments.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,10)) L.push('- **'+e.id+'** '+e.type+' · '+e.title+' · '+e.status+(e.date?' · '+e.date:'')+(e.exp?' · '+e.exp:'')+(e.result?' · 结果: '+String(e.result).replace(/\s+/g,' ').slice(0,120):''));
  L.push('','## 研究任务','');
  for(const t of s.tasks) L.push('- **'+t.id+'** '+t.title+' · '+(t.status||'')+(t.progress?' · 进度: '+t.progress:'')+(t.gaps?' · 缺口: '+t.gaps:''));
  L.push('','## 最近操作（10 条）','');
  for(const o of s.operations.slice(-10).reverse()) L.push('- '+o.time.slice(0,16).replace('T',' ')+' · '+o.kind+' · '+(o.sourceId||'')+(o.sourceVolume?' · 体积 '+o.sourceVolume+' μL':'')+(o.sourceQty?' · 数量 '+o.sourceQty:'')+(o.products?' → '+o.products.join(','):'')+(o.exp?' · '+o.exp:'')+' · '+o.reason);
  return L.join('\n');
}

return {clone,r3,TYPES,LIQUID,DEFAULT_SETTINGS,CELL_LINES,RULES,IMPORT_FORMAT,PLAN_STATUSES,EXEC_STATUSES,LATE_STATUSES,DATA_KINDS,
  WB_CONDS,WB_CONDS_LEGACY,DEFAULT_WB_TEMPLATE,OP_PURPOSES,DENAT_TEMPS,LOADING_STATES,PROTEIN_ATTRS,DATA_VERSION,WB_KEYS,PROTEIN_TYPES,
  WB_STAGES,WB_STAGE_KEYS,stageStateLabel,wbStageInfo,wbSetStage,wbUnconfirmStage,
  migrate,upgrade2to3,upgrade3to4,legacyWbToCommon,validate,settle,wbNormalizeLane,expCheck,
  consume,stockIn,inventoryCheck,correctTx,correctConsume,transform,consumeForExperiment,dispose,applyOp,wbEstimate,dilutionCalc,
  parseFold,foldLabel,parseMinutes,proteinCalc,proteinName,autoProteinId,addProtein,opPurposes,addCellLine,
  infoStatus,wbActualStatus,wbDeviations,expStage,WB_EXEC_STATUSES,lineage,batchSiblings,setProvenance,healthCheck,
  REL_IMPORT_FORMAT,previewRelationImport,applyRelationImport,
  consumeOpSample,consumeOpVolume,allocatedVolume,unlinkedConsumes,linkConsumeToExp,linkConsumeToLane,unlinkConsumeFromExp,expCoverage,
  getWbTemplate,wbCommonOf,wbGelConds,wbApplyTemplate,wbConfirmActualPlan,wbSteps,
  ctImport,qpcr,qpcrCsv,previewImport,applyImport,STOCK_IMPORT_FORMAT,previewStockImport,applyStockImport,alerts,cellSummary,totalMass,summary};
})();
if(typeof module!=='undefined')module.exports=Lab;
