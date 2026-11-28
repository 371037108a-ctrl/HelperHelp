const Sync=require('./member-sync');
const time=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s||'');
const base=()=>({version:0,settings:{},customTypes:[],handbook:[],restProposals:[],helperRest:{}});
function project(content,id,owner){const c={...base(),...content};return owner?c:{...c,restProposals:c.restProposals.filter(x=>x.helperId===id),helperRest:c.helperRest[id]?{[id]:c.helperRest[id]}:{}};}
async function handle({event,id,db,mine,admin,optional}){
 if(!['updateHouseholdContent','sendRestProposal','decideRestProposal','replyTask','agreeTask','setHelperRest'].includes(event.action))return null;
 const found=await mine(id);if(!found)throw Error('请先加入家庭');const house=found.household._id;
 return db.runTransaction(async tx=>{
  const href=tx.collection('households').doc(house),h=await optional(href),owner=h&&found.role==='owner'&&admin(h,id),helper=h&&!h.deletedAt&&(h.helperOpenIds||[]).includes(id);
  if(!owner&&!helper)throw Error('家庭关系已解除');
  if(event.action==='replyTask'||event.action==='agreeTask'){
   if(!owner)throw Error('只有雇主可以回复待办');const crypto=require('crypto'),ref=tx.collection('tasks').doc(crypto.createHash('sha256').update(house+'\n'+String(event.taskId||'')).digest('hex')),task=await optional(ref),text=String(event.text||'').trim();
   if(!task||!require('./helper-record-scope').scope(h)(task)||task.householdId!==house||task.deletedAt||event.action==='replyTask'&&(!text||text.length>1000))throw Error('待办或回复无效');
   if(event.action==='agreeTask'){
    if(task.agreed)return {ok:true,task:{...task,cloudSynced:true}};
    if(task.status!=='explained')throw Error('只有已说明的待办可以确认延期');
    const followId='deferred-'+task.id,next=new Date(Date.parse(task.date+'T00:00:00Z')+86400000).toISOString().slice(0,10),followRef=tx.collection('tasks').doc(crypto.createHash('sha256').update(house+'\n'+followId).digest('hex')),old=await optional(followRef),follow=old||{id:followId,householdId:house,helperId:task.helperId,date:next,title:task.title,...require('./task-language').fields(task),time:'09:00',duration:task.duration,repeat:'Just today',icon:task.icon,status:'pending',deferredFrom:task.id,responses:[],createdBy:id,createdAt:Date.now()};
    if(!old)await followRef.set({data:follow});await ref.update({data:{agreed:true}});await Sync.emit(tx,h,house,id,'taskAgreed',task.id,task.helperId);return {ok:true,task:{...task,agreed:true,cloudSynced:true},follow:{...follow,cloudSynced:true}};
   }
   const response={text,by:(h.owners||[]).find(x=>x.id===id)?.name||h.ownerName||'Employer',actorId:id,time:new Date().toISOString()},patch={responses:[...(task.responses||[]).slice(-99),response]};
   await ref.update({data:patch});await Sync.emit(tx,h,house,id,'taskReply',task.id,task.helperId);return {ok:true,task:{...task,...patch,cloudSynced:true}};
  }
  const c={...base(),...h.sharedContent};
  if(event.action==='setHelperRest'){if(!owner)throw Error('只有雇主可以修改休息时间');if(event.expectedVersion!==c.version)throw Error('家庭信息已更新，请刷新后重试');const x=event.rest||{};if(!(h.helperOpenIds||[]).includes(x.helperId)||!time(x.from)||!time(x.to)||x.from===x.to)throw Error('休息时间无效');c.helperRest={...c.helperRest,[x.helperId]:{from:x.from,to:x.to,restCustomized:true}};}else if(event.action==='updateHouseholdContent'){
   if(!owner)throw Error('只有雇主可以发布家庭公共信息');
   if(event.expectedVersion!==c.version)throw Error('家庭信息已被其他雇主修改，请刷新后重试');
   const input=event.patch||{};if(!Object.keys(input).length||Object.keys(input).some(k=>!['settings','customTypes','handbook'].includes(k)))throw Error('公共信息字段无效');
   if(input.settings){const s=input.settings;if(Object.keys(s).some(k=>!['quiet','from','to','restCustomized'].includes(k))||s.from&&!time(s.from)||s.to&&!time(s.to)||s.quiet!==undefined&&typeof s.quiet!=='boolean'||s.restCustomized!==undefined&&typeof s.restCustomized!=='boolean')throw Error('休息设置无效');c.settings={...c.settings,...s};if(c.settings.from===c.settings.to&&c.settings.from)throw Error('开始与结束时间不能相同');}
   if(input.customTypes){if(!Array.isArray(input.customTypes)||input.customTypes.length>100)throw Error('自建类型过多');const seen=new Set();c.customTypes=input.customTypes.map(x=>{if(!/^[A-Za-z0-9_-]{1,180}$/.test(x.id||'')||!String(x.name||'').trim()||String(x.name).length>150||seen.has(x.id))throw Error('工作类型无效');seen.add(x.id);return {id:x.id,householdId:house,name:String(x.name).trim(),nameEn:String(x.nameEn||'').slice(0,1000),nameZh:String(x.nameZh||'').slice(0,1000),icon:/^[a-z0-9-]{1,50}$/.test(x.icon||'')?x.icon:'generic-checklist'};});}
   if(input.handbook){if(!Array.isArray(input.handbook)||input.handbook.length>1000||input.handbook.some(x=>typeof x!=='string'||x.length>100))throw Error('手册内容无效');c.handbook=[...new Set(input.handbook)];}
  }else if(event.action==='sendRestProposal'){
   const input=event.proposal||{},helperId=owner?String(input.helperId||''):id;
   if(!(h.helperOpenIds||[]).includes(helperId)||!time(input.from)||!time(input.to)||input.from===input.to)throw Error('休息安排或佣工无效');
   const pending=c.restProposals.find(x=>x.helperId===helperId&&x.status==='pending'&&x.from===input.from&&x.to===input.to);if(pending)return {ok:true,content:project(c,id,owner)};
   c.restProposals=[...c.restProposals.slice(-199),{id:'rest-'+require('crypto').randomBytes(12).toString('hex'),householdId:house,helperId,from:input.from,to:input.to,sender:owner?'employer':'helper',actorId:id,status:'pending',createdAt:new Date().toISOString()}];
  }else{
   const x=c.restProposals.find(x=>x.id===event.proposalId);if(!x||x.status!=='pending'||!['approved','declined'].includes(event.decision))throw Error('休息申请已变化，请刷新');
   if(x.sender==='helper'?!owner:owner||x.helperId!==id)throw Error('不能处理此休息申请');x.status=event.decision;x.decidedAt=new Date().toISOString();x.decidedBy=id;
   if(x.status==='approved')c.helperRest={...c.helperRest,[x.helperId]:{from:x.from,to:x.to,restCustomized:true}};
  }
  c.version++;await href.update({data:{sharedContent:c}});
  const proposal=event.action==='sendRestProposal'?c.restProposals[c.restProposals.length-1]:c.restProposals.find(x=>x.id===event.proposalId);
  await Sync.emit(tx,h,house,id,event.action==='updateHouseholdContent'?'householdContent':'rest',proposal?.id||'',event.action==='setHelperRest'?event.rest.helperId:proposal?.helperId||'',event.action==='updateHouseholdContent');
  return {ok:true,content:project(c,id,owner)};
 });
}
module.exports={handle,project};
