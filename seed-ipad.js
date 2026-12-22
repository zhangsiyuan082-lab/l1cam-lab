'use strict';
/* L1CAM Lab Manager · iPad 版 初始基线（V0.4）
   空白正式库：不嵌入任何真实库存数量、真实实验结果或原始附件数据。
   首次使用请按最近一次实际盘点 / 实验记录录入；历史摘要仅作为独立档案保存在电脑端，不进入本库。 */
const SEED=(()=>{
  const now=new Date().toISOString();
  return {
    version:4,
    cellLines:[
      {code:'A',name:'A2780'},
      {code:'A-D',name:'A2780/DDP'},
      {code:'S',name:'SKOV3'},
      {code:'S-D',name:'SKOV3/DDP'},
      {code:'OV3',name:'OVCAR3'}
    ],
    wbTemplate:{gelPct:'6%',castMin:'25',stackV:'80',stackMin:'30',runCool:'冰盒',sepV:'120',sepMin:'60',transferMode:'湿转',transferCur:'250 mA',transferTime:'2.5 h',transferCool:'冰盒＋泡沫箱加冰',membrane:'0.45 μm PVDF',block:'1 h',primary:'L1CAM 室温 1 h',wash:'10 min × 3',secondary:'30 min',develop:'ECL 1:1'},
    settings:{techSdLimit:0.5,ntcCtLimit:38,lowVolume:10,lowQty:1},
    samples:[],
    transactions:[],
    operations:[],
    experiments:[],
    tasks:[],
    imports:[],
    audit:[{time:now,kind:'初始化',reason:'iPad 空白库初始化（V0.4）：未嵌入任何真实库存或实验结果；请以实际盘点 / 已确认实验记录为准录入。'}],
    createdAt:now,
    updatedAt:now
  };
})();
if(typeof module!=='undefined')module.exports=SEED;
