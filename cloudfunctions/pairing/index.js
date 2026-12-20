const cloud=require('wx-server-sdk');const crypto=require('crypto');cloud.init({env:cloud.DYNAMIC_CURRENT_ENV});const db=cloud.database(),TTL=60000;
const DEFAULT_BILLING_STATUS='free';
const creator=(h,id)=>!h.deletedAt&&(h.creatorOpenId||h.ownerOpenId)===id;
function visibleHousehold(h,id){h={...h,id:h.id||h._id,billingStatus:h.billingStatus??DEFAULT_BILLING_STATUS,createdAt:h.createdAt||(h.pairingHistory||[]).find(x=>x.type==='household_created')?.createdAt||0};if(!creator(h,id))delete h.invitationTokens;delete h.invitationTokensByIssuer;delete h.dailyBoard;delete h.dailyBoardSeen;delete h.dailyBoardHints;delete h.helperPurgeLocks;const owner=admin(h,id);if(!owner)delete h.helperPurgeQueue;h.syncEvents=require('./member-sync').visible(h,id);h.pairingHistory=(h.pairingHistory||[]).filter(x=>!x.householdId||x.householdId===(h._id||h.id));h.sharedContent=require('./household-content').project(h.sharedContent,id,owner);if(!owner){h.helpers=(h.helpers||[]).filter(x=>x.id===id);h.helperOpenIds=(h.helperOpenIds||[]).filter(x=>x===id);h.pairingHistory=(h.pairingHistory||[]).filter(x=>x.applicantId===id||x.helperId===id||x.actorId===id);}if(creator(h,id)||owner&&h.pairCodeRole==='helper')return h;const copy={...h};for(const key of ['pairCode','pairCodeRole','pairCodeStatus','pairCodeCreatedAt','pairCodeExpiresAt'])delete copy[key];return copy;}

const admin=(h,id)=>!h.deletedAt&&(h.ownerOpenId===id||(h.ownerOpenIds||[]).includes(id));
const code=()=>Array.from({length:6},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[crypto.randomInt(32)]).join('');
async function optional(ref){try{return (await ref.get()).data||null;}catch(e){if(/not.exist|not found|不存在|DOCUMENT_NOT_EXIST/i.test(e.message||e.errMsg||''))return null;throw e;}}
// Initialize older households without overwriting a status saved by a concurrent update.
async function initializeBillingStatus(h,id){
 if(!creator(h,id)||h.billingStatus!=null)return h;
 try{
  return await db.runTransaction(async tx=>{
   const ref=tx.collection('households').doc(h._id),fresh=await optional(ref);
   if(!fresh||!creator(fresh,id))return h;
   if(fresh.billingStatus!=null)return {...h,billingStatus:fresh.billingStatus};
   await ref.update({data:{billingStatus:DEFAULT_BILLING_STATUS}});
   return {...h,billingStatus:DEFAULT_BILLING_STATUS};
  });
 }catch(error){
  console.warn('Household billing initialization will retry');
  return h;
 }
}
async function ownerHouses(id){const all=[];for(let skip=0;;skip+=100){let query=db.collection('households').where(db.command.or([{ownerOpenId:id},{ownerOpenIds:id}]));if(skip)query=query.skip(skip);const r=await query.limit(100).get();all.push(...r.data);if(r.data.length<100)break;}return all.filter(h=>!h.deletedAt);}
async function mine(id,householdId){if(householdId){const h=await optional(db.collection('households').doc(String(householdId)));if(!h||h.deletedAt)return null;if(admin(h,id))return {role:'owner',household:{...h,_id:String(householdId)}};if((h.helperOpenIds||[]).includes(id))return {role:'helper',household:{...h,_id:String(householdId)}};return null;}let r=await db.collection('households').where(db.command.or([{ownerOpenId:id},{ownerOpenIds:id}])).limit(1).get();if(r.data.length)return {role:'owner',household:r.data[0]};r=await db.collection('households').where({helperOpenIds:id}).limit(1).get();return r.data.length?{role:'helper',household:r.data[0]}:null;}
async function issue(h,id,role){for(let attempt=0;attempt<10;attempt++){const value=code();try{return await db.runTransaction(async tx=>{const ref=tx.collection('pairingCodes').doc(value),old=await optional(ref);if(old)throw Error('COLLISION');const href=tx.collection('households').doc(h._id||h.id),fresh=(await href.get()).data;if(!(role==='owner'?creator(fresh,id):admin(fresh,id)))throw Error('只有雇主可以邀请佣工，且仅创建人可邀请家中其他雇主');const now=Date.now();if(fresh.pairCode){const previous=await optional(tx.collection('pairingCodes').doc(fresh.pairCode));if(previous&&previous.householdId===(h._id||h.id))await tx.collection('pairingCodes').doc(fresh.pairCode).update({data:{status:'revoked'}});}await ref.set({data:{householdId:h._id||h.id,role,status:'active',createdAt:now,expiresAt:0,activatedAt:0,startsOnOpen:true,...require('./invite-links').issuer(fresh,id)}});await href.update({data:{pairCode:value,pairCodeRole:role,pairCodeStatus:'active',pairCodeCreatedAt:now,pairCodeActivatedAt:0,pairCodeExpiresAt:0}});const {invitationTokensByIssuer,...response}=fresh;return {ok:true,household:{...response,id:h._id||h.id,pairCode:value,pairCodeRole:role,pairCodeStatus:'active',pairCodeCreatedAt:now,pairCodeActivatedAt:0,pairCodeExpiresAt:0}};});}catch(e){if(e.message==='COLLISION')continue;throw e;}}throw Error('生成失败，请重试');}
async function ownedPending(invite,store,id,role){if(!invite||invite.status!=='used'||!invite.requestId)return null;const request=await optional(store.collection('joinRequests').doc(invite.requestId));if(!request||request.householdId!==invite.householdId||request.applicantId!==id||request.status!=='pending'||(role&&request.role!==role))return null;const h=await optional(store.collection('households').doc(request.householdId));if(!h||h.deletedAt)return null;return {ok:true,pending:true,requestId:invite.requestId,householdName:h.name,role:request.role,applicantName:request.name};}
const dispatch=async (event={})=>{const context=cloud.getWXContext()||{},id=context.OPENID,action=event.action;try{
if(!id&&event.Type==='Timer'&&event.TriggerName==='partner-monthly')return await require('./partners').generateClosedMonth({db,optional});
if(['contractPhotoList','contractPhotoSave','contractPhotoRead','contractPhotoDelete'].includes(action))return require('./contract-photos').handle({event,id,db,mine:userId=>mine(userId,event.householdId),optional});
if(require('./partners').actions.has(action))return await require('./partners').handle({event,id,db,optional});
if(['updateHouseholdContent','sendRestProposal','decideRestProposal','replyTask','agreeTask','setHelperRest'].includes(action)){if(!id)throw Error('请先登录');return await require('./household-content').handle({event,id,db,mine:userId=>mine(userId,event.householdId),admin,optional});}
if(action==='generateInviteLink'||action==='generateFirstTaskInvite'||(['previewInvite','joinHelper','joinOwner'].includes(action)&&require('./invite-links').valid(String(event.code||event.pairCode||'').trim().toUpperCase()))){if(!id)throw Error('请先登录');return await require('./invite-links').handle({event,id,db,mine:userId=>mine(userId,event.householdId),creator,admin,optional,findIdentity:userId=>mine(userId)});}
if(['createPayrollShare','getPayrollShare','publishPayrollStatement','listPayrollStatements'].includes(action))return await require('./payroll-share').handle({event,id,db,optional,admin});
if(action==='payrollHolidays'){if(!id)throw Error('請先登入');return {ok:true,days:await require('./payroll-holidays').load()};}
if(action==='getSharedRecord'){if(!id)throw Error('请先登录');return await require('./shared-record').handle({event,id,db,mine:userId=>mine(userId,event.householdId),optional});}
if(action==='health'){const translation=require('./task-translation').status();if(event.translationProbe&&id){const access=await mine(id,event.householdId);if(access?.role==='owner')translation.probe=await require('./task-translation').enrich({title:'Museum admission ticket'},undefined,{db,houseId:access.household._id,diagnostic:true,provider:['volc','ali','microsoft'].includes(event.translationProbe)?event.translationProbe:undefined});}return {...await require('./collection-status').health(db),translation,invitationJoinMode:'direct-v2'};}
if(typeof id!=='string'||!id.trim())return {ok:false,code:'AUTH_REQUIRED',message:'未获取到微信用户身份。请通过小程序调用；控制台连接测试请使用 action: health。'};
if(action==='getHouseholdHelperCount'){let allowed=[];try{allowed=require('./report-access.json').allowedOpenIdSha256||[];}catch(e){}return await require('./household-metrics').handle({id,db,allowed});}
if(action==='updateCreatorProfile')return await require('./creator-profile').handle({event,id,db,optional,creator});
if(action==='deleteHousehold'){const houseId=String(event.householdId||'');if(!houseId)throw Error('请选择家庭');return await db.runTransaction(async tx=>{const ref=tx.collection('households').doc(houseId),h=await optional(ref);if(!h||h.deletedAt)throw Error('家庭不存在');if(!creator(h,id))throw Error('只有创建人可删除家庭');const now=Date.now();for(const helperId of [...(h.helperOpenIds||[]),...(h.ownerOpenIds||[])]){const member=tx.collection('memberships').doc(helperId),binding=await optional(member);if(binding?.householdId===houseId)await member.remove();}if(h.pairCode){const codeRef=tx.collection('pairingCodes').doc(h.pairCode),invite=await optional(codeRef);if(invite?.householdId===houseId)await codeRef.update({data:{status:'revoked',revokedAt:now}});}await ref.update({data:{deletedAt:now,deletedBy:id,ownerOpenId:'',ownerOpenIds:[],helperOpenIds:[],helpers:[],pairCodeStatus:'revoked',pairCodeExpiresAt:now,pairingHistory:[...(h.pairingHistory||[]),{type:'household_deleted',actorId:id,createdAt:now}]}});return {ok:true};});}
if(action==='getMine'){const homes=await ownerHouses(id);if(homes.length){const active=homes.find(h=>h._id===event.householdId)||homes[0],h=await initializeBillingStatus(active,id);return {ok:true,userId:id,role:'owner',household:visibleHousehold(h,id),households:homes.map(home=>visibleHousehold(home._id===h._id?h:home,id))};}const found=await mine(id);return found?{ok:true,userId:id,...found,household:visibleHousehold(found.household,id),households:[visibleHousehold(found.household,id)]}:{ok:false};}
if(action==='setDailyReportTime'){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(event.time||'')))return {ok:false,message:'请选择有效的日报发送时间'};const found=await mine(id,event.householdId);if(!found||found.role!=='owner')return {ok:false,message:'无管理权限'};return await db.runTransaction(async tx=>{const ref=tx.collection('households').doc(found.household._id),h=(await ref.get()).data;if(!admin(h,id))throw Error('无管理权限');await ref.update({data:{dailyReportTime:event.time}});await require('./member-sync').emit(tx,h,found.household._id,id,'reportTime','','',true);return {ok:true,household:visibleHousehold({...h,id:found.household._id,dailyReportTime:event.time},id)};});}
if(action==='previewInvite'){const prior=await mine(id);return await db.runTransaction(async tx=>{const ref=tx.collection('pairingCodes').doc(String(event.code||'').trim().toUpperCase()),invite=await optional(ref);const pending=await ownedPending(invite,tx,id);if(pending)return {...pending,name:pending.householdName,invitationScope:{householdId:invite.householdId,createdAt:invite.createdAt}};if(!invite||invite.status!=='active'||(invite.expiresAt?invite.expiresAt<=Date.now():!invite.startsOnOpen))throw Error('邀请码无效或已过期');if(event.targetRole&&event.targetRole!==invite.role)throw Error('邀请身份不符');const href=tx.collection('households').doc(invite.householdId),h=await optional(href);if(!h||h.deletedAt||h.pairCode!==String(event.code||'').trim().toUpperCase())throw Error('邀请码已失效');const same=invite.role==='owner'?admin(h,id):(h.helperOpenIds||[]).includes(id);if((prior||await optional(tx.collection('memberships').doc(id)))&&!same)return {ok:false,code:'IDENTITY_BOUND',message:'请先解绑目前的身份后再添加。'};if(!same)await require('./invite-code-clock').activate(ref,invite,href);return {ok:true,name:h.name,invitationScope:{householdId:invite.householdId,createdAt:invite.createdAt},inviterName:h.ownerName,role:invite.role,alreadyMember:same,expiresAt:invite.expiresAt,serverNow:Date.now()};});}
if(action==='createOwner'){const found=await mine(id);if(found&&found.role!=='owner')return {ok:false,message:'请先离开佣工家庭'};let h=event.createNew?null:found&&found.household;if(!h){const name=String(event.name||'').trim(),houseName=String(event.householdName||name+' Household').trim();if(!name||!houseName)return {ok:false,message:'请填写家庭名称和雇主姓名'};const data={name:houseName,billingStatus:DEFAULT_BILLING_STATUS,createdAt:Date.now(),creatorOpenId:id,ownerOpenId:id,ownerOpenIds:[id],owners:[{id,name}],ownerName:name,helperOpenIds:[],helpers:[],pairingHistory:[{type:'household_created',actorName:name,createdAt:Date.now()}]};if(event.createNew){const requestId=String(event.requestId||'');if(!/^[A-Za-z0-9_-]{8,100}$/.test(requestId))throw Error('创建请求无效，请重试');const hid=crypto.createHash('sha256').update(id+'\n'+requestId).digest('hex');h=await db.runTransaction(async tx=>{const ref=tx.collection('households').doc(hid),existing=await optional(ref);if(existing){if(!creator(existing,id))throw Error('无权限');return {...existing,_id:hid};}const partnerWrites=event.partnerReferral===true&&!found&&process.env.PARTNER_FEATURE_ENABLED==='1'?await require('./partner-core').attributionWrites({tx,id,house:hid,now:data.createdAt,optional}):[];const rewardWrites=process.env.PARTNER_FEATURE_ENABLED==='1'&&!found?await require('./household-trial-rewards').prepare({tx,id,house:hid,now:data.createdAt,optional}):[];await ref.set({data});for(const [partnerRef,entry] of [...partnerWrites,...rewardWrites])await partnerRef.set({data:entry});return {...data,_id:hid};});}else{const created=await db.collection('households').add({data});h={...data,_id:created._id};}}const result=await issue(h,id,'helper');
 const C=require('./partner-core');
 const referral=event.partnerReferral===true?await optional(C.doc(db,'attribution',h._id)):null;
 const agency=referral?.trial?await optional(C.doc(db,'agency',referral.agencyId)):null;
 return {...result,partnerTrialActivated:agency?.name||'',session:{role:'owner',userId:id,householdId:h._id,name:event.name||h.ownerName}};}
if(action==='generateCode'){if(!event.householdId)throw Error('请选择家庭');const found=await mine(id,event.householdId);if(!found||found.role!=='owner'||!(event.targetRole==='owner'?creator(found.household,id):admin(found.household,id)))return {ok:false,message:'只有雇主可以邀请佣工，且仅创建人可邀请家中其他雇主'};return await issue(found.household,id,event.targetRole==='owner'?'owner':'helper');}
if(action==='joinHelper'||action==='joinOwner'){const role=action==='joinOwner'?'owner':'helper',name=String(event.name||'').trim(),value=String(event.pairCode||'').trim().toUpperCase();if(!name||name.length>60||!/^[A-Z2-9]{6}$/.test(value))return {ok:false,message:'请填写姓名和六位邀请码'};const prior=await mine(id);return await db.runTransaction(async tx=>{const ref=tx.collection('pairingCodes').doc(value),invite=await optional(ref);if(!invite||invite.role!==role)throw Error('邀请码失效或身份不符，请向雇主索取新码');if(event.invitationScope&&(event.invitationScope.householdId!==invite.householdId||event.invitationScope.createdAt!==invite.createdAt))throw Error('邀请已变更，请向雇主索取新邀请');const h=await optional(tx.collection('households').doc(invite.householdId));if(!h||h.deletedAt)throw Error('家庭已删除');const same=role==='owner'?admin(h,id):(h.helperOpenIds||[]).includes(id);if(invite.status==='used'&&same){const r=invite.requestId&&await optional(tx.collection('joinRequests').doc(invite.requestId));if(r?.householdId===invite.householdId&&r.applicantId===id&&r.status==='approved')return {ok:true,joined:true,requestId:invite.requestId,householdName:h.name};}if(invite.status!=='active')throw Error('邀请码已过期或已使用，请索取新码');if(prior&&!same)return {ok:false,code:'IDENTITY_BOUND',message:'请先解绑目前的身份后再添加。'};if(h.pairCode!==value)throw Error('邀请码已失效');if(await optional(tx.collection('memberships').doc(id)))return {ok:false,code:'IDENTITY_BOUND',message:'请先解绑目前的身份后再添加。'};await require('./invite-code-clock').activate(ref,invite,tx.collection('households').doc(invite.householdId));if(!invite.expiresAt||invite.expiresAt<=Date.now())throw Error('邀请码已过期，请索取新码');const requestId=crypto.createHash('sha256').update(value+'\n'+invite.createdAt+'\n'+id).digest('hex'),result=await require('./direct-membership').join({tx,h,householdId:invite.householdId,id,role,name,requestId,invitationKind:'code',inviterId:invite.inviterId,inviterName:invite.inviterName,optional,admin});if(!result.ok)return result;await ref.update({data:{status:'used',requestId,usedAt:Date.now()}});await tx.collection('households').doc(invite.householdId).update({data:{pairCodeStatus:'used',pairCodeExpiresAt:Date.now()}});return result;});}
if(action==='listRequests'){
 if(!event.householdId)throw Error('请选择家庭');
 const found=await mine(id,event.householdId);if(!found||found.role!=='owner')return {ok:false,message:'无管理权限'};
 const query={householdId:found.household._id,status:'pending'};if(!creator(found.household,id))query.role='helper';
 const rows=await db.collection('joinRequests').where(query).get();return {ok:true,requests:rows.data.sort((a,b)=>b.createdAt-a.createdAt)};
}
if(action==='withdrawRequest'){
 return await db.runTransaction(async tx=>{
  const ref=tx.collection('joinRequests').doc(String(event.requestId||'')),request=await optional(ref);if(!request)throw Error('申请不存在');
  if(request.applicantId!==id)throw Error('无权限撤回此申请');
  if(request.status!=='pending')return {ok:true,status:request.status,alreadyProcessed:true};
  const now=Date.now(),href=tx.collection('households').doc(request.householdId),h=await optional(href);
  if(h)await href.update({data:{pairingHistory:[{type:'join_withdrawn',actorId:id,applicantId:id,name:request.name,role:request.role,createdAt:now},...(h.pairingHistory||[])]}});
  await ref.update({data:{status:'withdrawn',withdrawnAt:now}});return {ok:true,status:'withdrawn'};
 });
}
if(action==='reviewRequest'){
 return await db.runTransaction(async tx=>{
  const requestId=String(event.requestId||''),ref=tx.collection('joinRequests').doc(requestId),request=await optional(ref);
  if(!request||request.householdId!==event.householdId)throw Error('当前家庭没有此申请');
  const href=tx.collection('households').doc(request.householdId),h=(await href.get()).data;
  if(request.role==='helper'?!admin(h,id):!creator(h,id))throw Error('没有权限处理此申请');
  if(!['approve','reject'].includes(event.decision))throw Error('无效操作');
  if(request.status!=='pending')return {ok:true,alreadyProcessed:true,status:request.status};
  const approved=event.decision==='approve',now=Date.now();
  if(approved){
   if(request.role==='helper'&&h.helperPurgeQueue?.includes(request.applicantId))throw Error('原资料仍在删除，请稍后重试');
   const member=tx.collection('memberships').doc(request.applicantId),existing=await optional(member);if(existing)throw Error('申请人已有家庭身份，请重新核实');
   if(request.role==='owner'){
    h.ownerOpenIds=[...new Set([h.ownerOpenId,...(h.ownerOpenIds||[]),request.applicantId])];h.owners=[...(h.owners||[{id:h.ownerOpenId,name:h.ownerName}]),{id:request.applicantId,name:request.name}];
   }else{h.helperOpenIds=[...new Set([...(h.helperOpenIds||[]),request.applicantId])];h.helpers=[...(h.helpers||[]).filter(x=>x.id!==request.applicantId),{id:request.applicantId,name:request.name,joinedAt:now}];}
   await member.set({data:{householdId:request.householdId,role:request.role,joinRequestId:requestId,joinedAt:now}});
  }
  h.pairingHistory=[{type:approved?'join_approved':'join_rejected',householdId:request.householdId,actorId:id,applicantId:request.applicantId,name:request.name,role:request.role,createdAt:now},...(h.pairingHistory||[])];
  await href.update({data:{ownerOpenIds:h.ownerOpenIds||[h.ownerOpenId],owners:h.owners||[{id:h.ownerOpenId,name:h.ownerName}],helperOpenIds:h.helperOpenIds||[],helpers:h.helpers||[],pairingHistory:h.pairingHistory}});
  await ref.update({data:{status:approved?'approved':'rejected',decidedBy:id,decidedAt:now}});return {ok:true,status:approved?'approved':'rejected'};
 });
}
if(action==='requestStatus'){
 const requestId=String(event.requestId||''),request=await optional(db.collection('joinRequests').doc(requestId));if(!request)return {ok:false,message:'申请不存在'};
 if(request.applicantId!==id)return {ok:false,message:'无权限'};if(request.status!=='approved')return {ok:true,status:request.status};
 const h=await optional(db.collection('households').doc(request.householdId));if(!h||h.deletedAt)return {ok:true,status:'unbound'};
 const member=await optional(db.collection('memberships').doc(id));
 const valid=request.role==='owner'?admin(h,id):(h.helperOpenIds||[]).includes(id)&&member&&member.householdId===request.householdId&&(!member.joinRequestId||member.joinRequestId===requestId);
 if(!valid)return {ok:true,status:'unbound'};
 return {ok:true,status:'approved',household:visibleHousehold({...h,id:request.householdId},id),session:{role:request.role,userId:id,householdId:request.householdId,name:request.name}};
}
if(action==='leaveOwner'||action==='removeOwner')return await require('./owner-exit').leaveOwner({event,id,db,optional,admin,creator,ownerHouses,visibleHousehold});
if(['removeHelper','leaveHousehold','retryHelperCleanup'].includes(action)){
 const self=action==='leaveHousehold',retry=action==='retryHelperCleanup';
 const house=String(event.householdId||'');
 const found=retry?null:await mine(id,house);
 const householdId=house||found?.household._id,helperId=self?id:String(event.helperId||'');
 if(!householdId||!helperId)return {ok:false,message:'无管理权限'};
 const allowed=(h,actor)=>!h.deletedAt&&(admin(h,actor)||actor===helperId&&(self||retry&&(h.pairingHistory||[]).some(e=>e.type==='helper_left'&&e.helperId===actor)));
 const service=require('./helper-purge'),args={db,cloud,house:householdId,helperId,actor:id,admin:allowed,optional,self};
 if(!retry&&!(self?found?.role==='helper':found?.role==='owner'))return {ok:false,message:'无管理权限'};
 let started;
 if(retry){
  const h=await optional(db.collection('households').doc(householdId));
  if(!h||!allowed(h,id))return {ok:false,message:'无管理权限'};
  started=!!h.helperPurgeQueue?.includes(helperId);
 }else started=await service.detach(args);
 let cleanupPending=false;
 if(started){
  try{cleanupPending=!(await service.purge(args));}catch(error){cleanupPending=true;}
 }
 if(self||retry&&id===helperId)return {ok:true,cleanupPending,activityDetached:started};
 const updated=await optional(db.collection('households').doc(householdId));
 if(!updated||!admin(updated,id))return {ok:false,message:'无管理权限'};
 return {ok:true,cleanupPending,activityDetached:started,household:visibleHousehold({...updated,id:householdId},id)};
}
if(['getDailyBoard','claimDailyBoard','dismissDailyBoard','setDailyBoardEnabled'].includes(action))return await require('./daily-board').handleDailyBoard({event,id,db,mine:userId=>mine(userId,event.householdId),admin,optional});
if(['createExpense','listExpenses','markExpensePaid','updateExpense','deleteExpense'].includes(action))return await require('./expenses').handleExpenses({event,id,db,mine:userId=>mine(userId,event.householdId),admin,optional});
const taskResult=await require('./tasks').handleTasks({event,id,db,mine:userId=>mine(userId,event.householdId),admin,optional});if(taskResult)return taskResult;return {ok:false,message:'Unsupported pairing action'};
}catch(e){console.error('pairing',action,e);return {ok:false,message:e.message||'操作失败，请重试'};}};

const activity=require('./activity-metrics');
exports.main=async(event={})=>{
  const {OPENID:id}=cloud.getWXContext()||{};
  const {action,householdId}=event;
  if(action==='getHouseholdActivity'){
    let allowed=[];
    try{allowed=require('./report-access.json').allowedOpenIdSha256||[];}catch(e){}
    return activity.report({db,id,allowed,date:event.date});
  }
  const foreground=action==='recordHouseholdForeground';
  const exit=action==='leaveHousehold'||action==='removeHelper';
  const before=exit&&id&&householdId?await mine(id,householdId).catch(()=>null):null;
  const {activityTransition,activityDetached,...result}=foreground?{ok:true}:await dispatch(event);
  if(id&&result?.ok&&!result.conflict&&(foreground||activity.features.has(action)||exit||action==='joinHelper'||action==='partnerSurvey')){
    try{
      if((exit&&!activityDetached)||(action==='updateTaskStatus'&&!activityTransition))return result;
      const membership=exit?before:await mine(id,householdId||result.session?.householdId);
      const task=result.task,expense=result.expense;
      const helperId=task?.helperId||(action==='removeHelper'?event.helperId:
        ['leaveHousehold','joinHelper'].includes(action)?id:null);
      const details=task?{taskId:task.id,helperId,helperJoinedAt:task.helperJoinedAt||0,
        date:task.date,time:task.time,duration:task.duration,status:task.status,...activityTransition}
        :expense?{expenseId:expense.id,helperId:expense.helperId,helperJoinedAt:expense.helperJoinedAt||0,date:expense.date,amount:expense.amount,status:expense.status}
        :helperId&&membership?{helperId,helperJoinedAt:require('./helper-record-scope').joinedAt(membership.household,helperId)}
        :action==='partnerSurvey'?{answer:event.answer}:undefined;
      await activity.record({db,id,membership,kind:foreground?'foreground':action,session:event.session,details});
      if(process.env.PARTNER_FEATURE_ENABLED==='1'&&membership?.household?._id&&(foreground||action==='createTask'))await require('./household-trial-rewards').apply({db,optional,house:membership.household._id,now:Date.now()});
    }catch(error){
      console.warn('household activity write failed',action,error.code||error.errCode||'unknown');
      if(foreground)return {ok:false,code:'ACTIVITY_WRITE_FAILED'};
    }
  }
  return result;
};
