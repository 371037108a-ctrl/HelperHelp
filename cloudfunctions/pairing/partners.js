const crypto = require('crypto');
const C = require('./partner-core');
const RecordScope = require('./helper-record-scope');
const surveyAnswers = new Set(['satisfied', 'neutral', 'dissatisfied', 'skipped']);
const allowedRoles = new Set(['manager', 'agent', 'finance']);
const referralActions = new Set([
 'partnerCapture', 'partnerHome', 'partnerSurvey', 'partnerPreferences', 'partnerAdClick', 'partnerAdView',
 'membershipLiveOrder', 'membershipLiveConfirm', 'membershipSandboxOrder', 'membershipBillingConfig', 'membershipTaskAccess', 'partnerRequest', 'partnerClaimCreator', 'partnerAccess', 'partnerApproverInvite', 'partnerApproverAccept', 'partnerApproverList', 'partnerSetApprover', 'partnerConsole', 'partnerRevenueFamilies', 'partnerRevenueSample', 'partnerCreateLink', 'partnerDisableLink', 'partnerRunReport',
 'partnerExport', 'partnerLeadStatus', 'partnerListPool', 'partnerAssignLead',
 'partnerProvision', 'partnerAgencyInvite', 'partnerAgencyAccept', 'partnerAgencyRequests', 'partnerApproveAgencyManager', 'partnerSetAd', 'partnerRecordPayment', 'partnerCommissionRule', 'partnerSettleMonth', 'partnerRevenueProof', 'partnerSaveRevenueProof', 'partnerAgencyDirectory', 'partnerAgencyRemoval', 'partnerAgencyDelegate', 'partnerAgencyReissue', 'partnerBusiness', 'partnerOperations', 'partnerHouseholdTrial', 'partnerTrialInvite', 'partnerTrialInvitations', 'partnerTrialCapture', 'partnerInfluencer', 'partnerFreeUseCode'
]);
const previous90 = (row, now) => row.occurredAt >= now - 90 * C.DAY && row.occurredAt <= now;
const platformIds = () => new Set(String(process.env.PARTNER_ADMIN_OPENIDS || '').split(',').map(s => s.trim()).filter(Boolean));
const isPlatform = id => platformIds().has(id);
const docTime = value => typeof value === 'number' ? value : Date.parse(value || '') || 0;
const reject = (message, code = 'PARTNER_FORBIDDEN') => Object.assign(Error(message), { code });
const success = value => ({ ok: true, ...value });

function viewHouseholdTrial(trial,now){
 if(!trial?.endsAt)return null;
 return {startedAt:trial.startedAt,originalEndsAt:trial.originalEndsAt,endsAt:trial.endsAt,
  remainingDays:Math.max(0,Math.ceil((trial.endsAt-now)/C.DAY)),rewardMonths:trial.rewardMonths||0};
}

async function activeFreeUse(store,optional,householdId){
 const binding=await optional(C.doc(store,'freeUseBinding',householdId));
 if(!binding?.codeId)return null;
 const code=await optional(C.doc(store,'freeUseCode',binding.codeId));
 return code?.state==='redeemed'&&code.householdId===householdId?{codeId:binding.codeId,codeHint:code.hint,redeemedAt:code.redeemedAt}:null;
}
function useHousehold(h, id) {
 return h && !h.deletedAt && (h.ownerOpenIds || [h.ownerOpenId]).includes(id);
}
function canShare(pref, source) {
 return pref?.report === true && pref.agencyId === source?.agencyId;
}
function visiblePayment(entry) {
 return {
  month: entry.month, customerCode: entry.customerCode, order: entry.order,
  eventId: entry.eventId, currency: entry.currency, amount: entry.amount,
  feeAmount: entry.feeAmount, basis: entry.basis, commission: entry.commission, rateBps: entry.rateBps,
  contractVersion: entry.contractVersion
 };
}

async function issueDedicatedReferral({event,db,id,agencyId,now,channelKind}){
   const employerName=C.label(event.employerName,60),helperName=C.label(event.helperName,60);
   if(!employerName||!helperName)throw reject('請填寫雇主和佣工姓名');
   const scene=crypto.randomBytes(16).toString('hex'), token=scene+'0000000000000000';
   const result=await require('wx-server-sdk').openapi.wxacode.getUnlimited({scene,page:'pages/entry/index',width:360,checkPath:false});
   if(!Buffer.isBuffer(result.buffer)||!result.buffer.length)throw reject('未能產生推薦小程式碼');
   const linkId=crypto.randomBytes(10).toString('hex'),expiresAt=now+90*C.DAY;
   await C.doc(db,'link',token).set({data:{type:'link',agencyId,createdBy:id,token,linkId,channel:channelKind==='influencer'?'大 V 推薦':'機構推薦',expiresAt,active:true,createdAt:now,employerName,helperName,dedicated:true}});
   return success({qr:'data:image/png;base64,'+result.buffer.toString('base64'),token,expiresAt});
}
async function influencerWechatCode(scene){
 const result=await require('wx-server-sdk').openapi.wxacode.getUnlimited({scene,page:'pages/entry/index',width:360,checkPath:false});
 if(!Buffer.isBuffer(result.buffer)||!result.buffer.length)throw reject('未能產生大 V 小程式碼');
 return 'data:image/png;base64,'+result.buffer.toString('base64');
}
function channelCommissionRule(agency,month,at=Date.now()){
 const active=(agency?.commissionPolicyHistory||[]).slice().reverse().find(rule=>rule.effectiveAt<=at);
 if(active)return active;
 const rules=agency?.commissionRules||[];
 for(let index=rules.length-1;index>=0;index--){
  if(rules[index].month<=month)return rules[index];
 }
 const rate=agency?.rateBps??0;
 return {month:'',introMonths:0,introBps:rate,laterBps:rate};
}
function commissionAnniversary(firstPaidAt,months){
 const start=new Date(firstPaidAt+8*3600000),day=start.getUTCDate();
 start.setUTCHours(0,0,0,0);
 start.setUTCDate(1);
 start.setUTCMonth(start.getUTCMonth()+months);
 const last=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
 start.setUTCDate(Math.min(day,last));
 return start.getTime()-8*3600000;
}
async function handle({ event, id, db, optional }) {
 const action = event.action;
 if (!referralActions.has(action)) return null;
 if (process.env.PARTNER_FEATURE_ENABLED !== '1') return success({ enabled: false });
 const now = Date.now(), currentMonth = C.monthOf(now);
 const houseId = C.idText(event.householdId) ? event.householdId : '';
 const month = C.isMonth(event.month) && event.month <= currentMonth ? event.month : currentMonth;
 const get = (type, ...parts) => optional(C.doc(db, type, ...parts));
 const query = (type, fields = {}) => C.rows(db, C.COLLECTION, { type, ...fields });
 if (!id) throw reject('請先登入');
 const acceptingManagementInvite=['partnerApproverAccept','partnerAgencyAccept'].includes(action)||
  (action==='partnerInfluencer'&&event.step==='accept');
 let helperOnly=false;
 if(acceptingManagementInvite||action==='partnerAccess'||(action==='partnerConsole'&&event.scope)){
  const result=await db.collection('households').where({helperOpenIds:id}).field({deletedAt:true}).get();
  helperOnly=result.data.some(household=>!household.deletedAt);
  if(helperOnly&&acceptingManagementInvite)throw reject('請先退出佣工身份，再切換到雇主身份');
 }

 const creatorRef = C.doc(db,'platformCreator','primary');
 if (action === 'partnerClaimCreator') {
  const expected = process.env.PARTNER_CREATOR_BOOTSTRAP_SHA256 || '';
  const expiresAt = Date.parse(process.env.PARTNER_CREATOR_BOOTSTRAP_EXPIRES_AT || '');
  if (!/^[a-f0-9]{64}$/.test(expected) || !Number.isFinite(expiresAt) || now >= expiresAt ||
      typeof event.token !== 'string' || !/^[a-f0-9]{64}$/.test(event.token)) throw reject('創建人綁定碼無效或已過期');
  const supplied = crypto.createHash('sha256').update(event.token).digest();
  if (!crypto.timingSafeEqual(supplied,Buffer.from(expected,'hex'))) throw reject('創建人綁定碼無效或已過期');
  if (typeof db.createCollection === 'function') {
   try { await db.createCollection(C.COLLECTION); }
   catch (error) {
    const detail = [error.code,error.errCode,error.message,error.errMsg].filter(Boolean).join(' ');
    if (!/DATABASE_COLLECTION_ALREADY_EXIST|ResourceUnavailable\.ResourceExist|already exist|COLLECTION_EXIST|已存在/i.test(detail)) throw error;
   }
  }
  return db.runTransaction(async tx=>{
   const ref = C.doc(tx,'platformCreator','primary');
   const existing = await optional(ref);
   if (existing?.userId === id) return success({});
   if (existing || platformIds().size) throw reject('平台已設定創建人');
   if (Date.now() >= expiresAt) throw reject('創建人綁定碼已過期');
   await ref.set({data:{type:'platformCreator',userId:id,createdAt:now}});
   return success({});
  });
 }
 const platformCreator = await optional(creatorRef);
 const creator = platformCreator ? platformCreator.userId === id : isPlatform(id);
 if(action==='partnerCommissionRule'){
  if(!creator)throw reject('僅創建人可設定渠道分成');
  const {agencyId,introMonths,introBps,laterBps}=event;
  if(!C.idText(agencyId)||!C.isMonth(event.month)||event.month!==month||
   !Number.isInteger(introMonths)||introMonths<0||introMonths>120||
   ![introBps,laterBps].every(rate=>Number.isInteger(rate)&&rate>=0&&rate<=10000))
   throw reject('請檢查生效月份、月數與分成比例','PARTNER_INVALID');
  return db.runTransaction(async tx=>{
   const ref=C.doc(tx,'agency',agencyId);
   const [agency,owner]=await Promise.all([optional(ref),optional(C.doc(tx,'platformCreator','primary'))]);
   if(!(owner?owner.userId===id:isPlatform(id)))throw reject('僅創建人可設定渠道分成');
   if(!C.validateAgency(agency,now))throw reject('合作渠道尚未生效或已停用');
   const savedAt=Date.now(),effectiveAt=require('./membership-rules').nextWorkday(savedAt);
   const version=(agency.contractVersion||0)+1;
   const rule={introMonths,introBps,laterBps,savedAt,effectiveAt,version,savedBy:id};
   const commissionPolicyHistory=[...(agency.commissionPolicyHistory||[]),rule];
   await ref.update({data:{commissionPolicyHistory,contractVersion:version}});
   return success({rule});
  });
 }
 if(action==='membershipTaskAccess'){
  const billing=await get('membershipBilling','primary');
  if(!billing?.enabled||!billing.startsAt||now<billing.startsAt)return success({blocked:false});
  const house=houseId&&await optional(db.collection('households').doc(houseId));
  if(!useHousehold(house,id))throw reject('此帳號沒有家庭會員權限');
  const status=await handle({event:{action:'partnerHouseholdTrial',householdId:houseId},id,db,optional});
  return success({blocked:!!status.trial&&!status.hasFreeAccess,startsAt:billing.startsAt,trial:status.trial});
 }
 if(action==='membershipSandboxOrder'){
  if(!creator)throw reject('僅平台創建人可以測試沙箱支付');
  const house=houseId&&await optional(db.collection('households').doc(houseId));
  if(!useHousehold(house,id))throw reject('請先選擇家庭');
  return require('./virtual-payment-sandbox').createSandboxOrder({event,id,houseId,db,C});
 }
 if(action==='membershipLiveOrder'||action==='membershipLiveConfirm'){
  const house=houseId&&await optional(db.collection('households').doc(houseId));
  if(!useHousehold(house,id))throw reject('請先選擇家庭');
  const pay=require('./virtual-payment-live');
  if(action==='membershipLiveConfirm')return pay.confirm({event,id,houseId,db,C,optional,now,recordPayment});
  if(!(await get('membershipBilling','primary'))?.enabled)throw reject('正式付款尚未開放');
  return pay.create({event,id,houseId,db,C});
 }
 if(action==='membershipBillingConfig'){
  if(!creator)throw reject('僅平台創建人可以管理收費');
  const ref=C.doc(db,'membershipBilling','primary');
  if(Object.prototype.hasOwnProperty.call(event,'enabled')){
   if(typeof event.enabled!=='boolean')throw reject('無效的開關狀態');
   if(event.enabled && !require('./virtual-payment-live').ready())throw reject('微信支付尚未接通');
      await db.runTransaction(async tx=>{
    const config=C.doc(tx,'membershipBilling','primary'),previous=await optional(config);
    if(previous?.enabled===event.enabled)return;
    await config.set({data:{type:'membershipBilling',enabled:event.enabled,
     enabledAt:event.enabled?now:0,startsAt:0,
     updatedBy:id,updatedAt:now}});
   });
  }
  return success({billingEnabled:(await optional(ref))?.enabled===true,paymentReady:require('./virtual-payment-live').ready()});
 }
 async function replacePartnerRole(tx,userId,keep){
  const previous=await Promise.all(['approver','member','influencerMember'].filter(type=>type!==keep).map(async type=>{
   const ref=C.doc(tx,type,userId),row=await optional(ref);
   if(!row?.active||type==='member'&&row.role!=='manager')return null;
   const channelRef=row.agencyId?C.doc(tx,'agency',row.agencyId):null;
   const channel=channelRef?await optional(channelRef):null;
   return {type,ref,channelRef,channel};
  }));
  const pendingRef=C.doc(tx,'approverRequest',userId);
  const pending=keep!=='approver'?await optional(pendingRef):null;
  for(const entry of previous.filter(Boolean)){
   const {type,ref,channelRef,channel}=entry;
   await ref.update({data:{active:false,revokedAt:now,updatedAt:now}});
   const field=type==='member'?'founderId':'influencerUserId';
   if(channel?.[field]===userId)await channelRef.update({data:{[field]:''}});
  }
  if(pending?.state==='pending')await pendingRef.update({data:{state:'superseded',updatedAt:now}});
 }
 async function approvalDetails(rows){
  const owner=await get('platformCreator','primary');
  const ids=[...new Set(rows.map(row=>row.approvedBy||row.createdBy||row.updatedBy).filter(Boolean))];
  const names=new Map();
  for(let start=0;start<ids.length;start+=12){
   await Promise.all(ids.slice(start,start+12).map(async userId=>{
    const name=(owner?owner.userId===userId:isPlatform(userId))?'James':(await get('approver',userId))?.name;
    names.set(userId,name||'未記錄');
   }));
  }
  return rows.map(row=>{
   const at=docTime(row.approvedAt||row.createdAt||row.updatedAt);
   return {approvalName:row.approvedByName||names.get(row.approvedBy||row.createdBy||row.updatedBy)||'未記錄',
    approvalTime:at>0?new Date(at+8*3600000).toISOString().slice(0,16).replace('T',' '):'未記錄'};
  });
 }
 if(action==='partnerInfluencer'){
  async function canManageInfluencers(store,userId,owner){
   return (owner?owner.userId===userId:isPlatform(userId))||
    (await optional(C.doc(store,'approver',userId)))?.active===true;
  }
  const manager=creator||(await optional(C.doc(db,'approver',id)))?.active===true;
  const step=event.step;
  if(step==='create'){
   if(!manager)throw reject('僅創建人或審批人可新增大 V 合作');
   const name=C.label(event.name,60),contactMethod=C.label(event.contactMethod,120);
   if(!name||!contactMethod)throw reject('請填寫大 V 名稱與聯絡方式');
   const agencyId=crypto.randomBytes(12).toString('hex'),token=crypto.randomBytes(15).toString('hex')+'000000000000000000',expiresAt=now+30*60000;
   const qr=await require('qrcode').toDataURL('HH-INFLUENCER-1:'+token,{width:340,margin:4});
   return db.runTransaction(async tx=>{
    const owner=await optional(C.doc(tx,'platformCreator','primary'));
    if(!(await canManageInfluencers(tx,id,owner)))throw reject('僅創建人或審批人可新增大 V 合作');
    await C.doc(tx,'agency',agencyId).set({data:{type:'agency',agencyId,channelKind:'influencer',name,contactMethod,
     rateBps:0,contractVersion:1,active:true,startsAt:now,createdBy:id,createdAt:now,approvedBy:id,approvedAt:now,approvedByName:creator?'James':(await optional(C.doc(tx,'approver',id)))?.name||''}});
    await C.doc(tx,'influencerInvite',token).set({data:{type:'influencerInvite',agencyId,expiresAt,createdBy:id,state:'issued'}});
    return success({qr,token,expiresAt});
   });
  }
  if(step==='accept'){
   if(!C.tokenOK(event.token))throw reject('綁定碼無效');
   return db.runTransaction(async tx=>{
    const inviteRef=C.doc(tx,'influencerInvite',event.token),invite=await optional(inviteRef);
    if(!invite||invite.expiresAt<=Date.now()||invite.state!=='issued')throw reject('綁定碼無效或已使用');
    const agencyRef=C.doc(tx,'agency',invite.agencyId),memberRef=C.doc(tx,'influencerMember',id);
    const [agency,owner]=await Promise.all([optional(agencyRef),optional(C.doc(tx,'platformCreator','primary'))]);
    if(!(await canManageInfluencers(tx,invite.createdBy,owner))||!C.validateAgency(agency,now)||agency.channelKind!=='influencer'||agency.influencerUserId)
     throw reject('大 V 合作已綁定或停用');
    await replacePartnerRole(tx,id,'influencerMember');
    await memberRef.set({data:{type:'influencerMember',agencyId:invite.agencyId,userId:id,active:true,createdAt:now}});
    await agencyRef.update({data:{influencerUserId:id,boundAt:now}});
    await inviteRef.update({data:{state:'redeemed',redeemedAt:now}});
    return success({name:agency.name});
   });
  }
  if(step==='directory'){
   if(!manager)throw reject('僅創建人或審批人可查看大 V 名單');
   const archived=event.includeDeleted===true;
   const rows=(await query('agency',archived?{channelKind:'influencer'}:{channelKind:'influencer',active:true})).filter(row=>row.active||archived&&row.deletedAt).sort((a,b)=>Number(!!a.deletedAt)-Number(!!b.deletedAt));
   const approvals=await approvalDetails(rows);
   return success({partners:rows.map((row,index)=>({...approvals[index],id:row.agencyId,name:row.name+(row.deletedAt?' · 已刪除':''),deleted:!!row.deletedAt,contactMethod:row.contactMethod,bound:!!row.influencerUserId}))});
  }
  if(step==='deletePartner'){
   if(!manager||event.confirmed!==true||!C.idText(event.agencyId))throw reject('請由創建人或審批人確認刪除');
   return db.runTransaction(async tx=>{
    const platform=await optional(C.doc(tx,'platformCreator','primary'));
    if(!(await canManageInfluencers(tx,id,platform)))throw reject('僅創建人或審批人可刪除大 V 合作');
    const agencyRef=C.doc(tx,'agency',event.agencyId);
    const agency=await optional(agencyRef);
    if(agency?.channelKind!=='influencer')throw reject('找不到大 V 合作');
    if(!agency.active)return success({});
    const memberRef=agency.influencerUserId?C.doc(tx,'influencerMember',agency.influencerUserId):null;
    const member=memberRef?await optional(memberRef):null;
    await agencyRef.update({data:{active:false,deletedAt:now,deletedBy:id}});
    if(member?.agencyId===agency.agencyId)await memberRef.update({data:{active:false,updatedAt:now}});
    return success({});
   });
  }
  if(step==='reissue'){
   if(!manager)throw reject('僅創建人或審批人可補發綁定碼');
   const agency=await get('agency',event.agencyId);
   if(!C.validateAgency(agency,now)||agency.channelKind!=='influencer'||agency.influencerUserId)throw reject('此大 V 已綁定或停用');
   const token=crypto.randomBytes(15).toString('hex')+'000000000000000000',expiresAt=now+30*60000;
   const qr=await require('qrcode').toDataURL('HH-INFLUENCER-1:'+token,{width:340,margin:4});
   await C.doc(db,'influencerInvite',token).set({data:{type:'influencerInvite',agencyId:agency.agencyId,expiresAt,createdBy:id,state:'issued'}});
   return success({qr,token,expiresAt});
  }
  if(!['overview','referral','dedicatedReferral','remove'].includes(step))throw reject('無效大 V 操作');
  const membership=await get('influencerMember',id);
  const own=membership?.active===true;
  const agencyId=manager&&C.idText(event.agencyId)?event.agencyId:own?membership.agencyId:'';
  if(!agencyId)throw reject('此帳號沒有大 V 合作權限');
  const agency=await get('agency',agencyId);
  const archived=!!(manager&&step==='overview'&&agency?.deletedAt);
  if((!archived&&!C.validateAgency(agency,now))||agency.channelKind!=='influencer'||(!manager&&agency.influencerUserId!==id)||(!archived&&!agency.influencerUserId&&!['referral','dedicatedReferral'].includes(step)))throw reject('此帳號沒有大 V 合作權限');
  if(step==='dedicatedReferral')return issueDedicatedReferral({event,db,id,agencyId,now,channelKind:'influencer'});
  if(step==='referral'){
   const credentials=await db.runTransaction(async tx=>{
    const agencyRef=C.doc(tx,'agency',agencyId),fresh=await optional(agencyRef);
    const owner=await optional(C.doc(tx,'platformCreator','primary'));
    if(!C.validateAgency(fresh,Date.now())||fresh.channelKind!=='influencer'||
      (fresh.influencerUserId!==id&&!(await canManageInfluencers(tx,id,owner))))throw reject('此帳號沒有大 V 推薦權限');
    const saved=C.tokenOK(fresh.referralToken)&&await optional(C.doc(tx,'link',fresh.referralToken));
    const reuse=saved?.active&&saved.agencyId===agencyId&&saved.expiresAt>now;
    const token=reuse?fresh.referralToken:crypto.randomBytes(16).toString('hex')+'0000000000000000';
    let ordinaryCode=reuse&&/^\d{6}$/.test(fresh.ordinaryReferralCode||'')?fresh.ordinaryReferralCode:'';
    for(let attempt=0;!ordinaryCode&&attempt<12;attempt++){
     const candidate=String(crypto.randomInt(100000,1000000));
     if(!await optional(C.doc(tx,'influencerReferralCode',candidate)))ordinaryCode=candidate;
    }
    if(!ordinaryCode)throw reject('暫時無法產生推薦碼，請重試');
    const codeRef=C.doc(tx,'influencerReferralCode',ordinaryCode), code=await optional(codeRef);
    if(code&&code.token!==token)throw reject('暫時無法產生推薦碼，請重試');
    if(!code)await codeRef.set({data:{type:'influencerReferralCode',agencyId,token}});
    if(!reuse)await C.doc(tx,'link',token).set({data:{type:'link',agencyId,createdBy:id,token,linkId:token.slice(0,20),
     channel:'大 V 推薦',expiresAt:253402300799999,active:true,createdAt:now}});
    if(!reuse||fresh.ordinaryReferralCode!==ordinaryCode)await agencyRef.update({data:{referralToken:token,ordinaryReferralCode:ordinaryCode}});
    return {token,ordinaryCode};
   });
   return success({...credentials,qr:await influencerWechatCode(credentials.token.slice(0,32))});
  }
  if(step==='remove'){
   if(!/^[a-f0-9]{64}$/.test(event.recordId||''))throw reject('請選擇推薦家庭');
   return db.runTransaction(async tx=>{
    const ref=tx.collection(C.COLLECTION).doc(event.recordId);
    const [source,fresh,owner]=await Promise.all([optional(ref),optional(C.doc(tx,'agency',agencyId)),optional(C.doc(tx,'platformCreator','primary'))]);
    const managerNow=await canManageInfluencers(tx,id,owner);
    if(!C.validateAgency(fresh,Date.now())||fresh.channelKind!=='influencer'||(!managerNow&&fresh.influencerUserId!==id)||
     source?.type!=='attribution'||source.agencyId!==agencyId||source.channelKind!=='influencer')throw reject('無權移除此推薦家庭');
    if(!source.removedAt){
     const house=await optional(tx.collection('households').doc(source.householdId));
     await ref.update({data:{removedAt:now,removedBy:id}});
     await C.doc(tx,'familyRemovalNotice',source.householdId).set({data:{type:'familyRemovalNotice',agency:fresh.name,
      household:house?.name||source.customerCode,actor:managerNow?(creator?'創建人':'審批人'):fresh.name,removedAt:now}});
    }
    return success({});
   });
  }
  const [sources,touches,payments,previousPayments]=await Promise.all([query('attribution',{agencyId}),query('touch',{agencyId,month}),query('payment',{agencyId,month}),query('payment',{agencyId,month:C.offset(month,-1)})]);
  const live=sources.filter(row=>!row.removedAt);
  const families=live.map(row=>({id:row.customerCode,recordId:row._id,joinedAt:row.lockedAt}));
  const totals={};
  for(const payment of payments){
   const total=totals[payment.currency]||={currency:payment.currency,receipts:0,commission:0};
   total.receipts+=payment.amount;total.commission+=payment.commission||0;
  }
  const priorCommission={};
  for(const row of previousPayments)priorCommission[row.currency]=(priorCommission[row.currency]||0)+(row.commission||0);
  return success({priorCommission,name:agency.name+(archived?' · 已刪除':''),deleted:archived,familyCount:live.length,monthlyCount:live.filter(row=>row.month===month).length,
   visitors:new Set(touches.map(row=>row.userId)).size,totals:Object.values(totals),rateBps:agency.rateBps||0,families});
 }
 if (action === 'partnerApproverInvite') {
  if (!creator) throw reject('僅平台創建人可邀請審批人');
  const token=crypto.randomBytes(24).toString('hex');
  const expiresAt=now+30*60000;
  const qr=await require('qrcode').toDataURL('HH-APPROVER-1:'+token,{width:340,margin:4});
  await C.doc(db,'approverInvite',token).set({data:{type:'approverInvite',createdBy:id,expiresAt,state:'issued'}});
  return success({qr,token,expiresAt});
 }
 if (action === 'partnerApproverAccept') {
  const name=C.label(event.name,40);
  if (!name || !/^[a-f0-9]{48}$/.test(event.token||'')) throw reject('請填寫姓名並掃描有效邀請碼');
  return db.runTransaction(async tx=>{
   const ref=C.doc(tx,'approverInvite',event.token);
   const invite=await optional(ref);
   const current=await optional(C.doc(tx,'platformCreator','primary'));
   if (!invite || invite.state!=='issued' || invite.expiresAt<=Date.now() ||
       (current ? current.userId!==invite.createdBy : !isPlatform(invite.createdBy))) throw reject('邀請已失效');
   const request=C.doc(tx,'approverRequest',id);
   const membership=await optional(C.doc(tx,'approver',id));
   if(membership?.active)throw reject('此帳號已是審批人');
   await request.set({data:{type:'approverRequest',userId:id,name,state:'pending',submittedAt:now,invitedBy:invite.createdBy}});
   await ref.update({data:{state:'redeemed',redeemedAt:now}});
   return success({});
  });
 }
 if (action === 'partnerApproverList') {
  if (!creator) throw reject('僅平台創建人可管理審批人');
  const [pending,members]=await Promise.all([query('approverRequest',{state:'pending'}),query('approver',{active:true})]);
  const approvals=await approvalDetails(members);
  return success({pending:pending.map(({_id,name,submittedAt})=>({id:_id,name,submittedAt})),
   members:members.map(({_id,name,updatedAt},index)=>({...approvals[index],id:_id,name:name||'既有審批人',updatedAt}))});
 }
 if (action === 'partnerSetApprover') {
  if (!creator) throw reject('僅平台創建人可管理審批人');
  if (!/^[a-f0-9]{64}$/.test(event.recordId||'') || typeof event.active!=='boolean') throw reject('請選擇有效的審批人記錄');
  return db.runTransaction(async tx=>{
   const ref=tx.collection(C.COLLECTION).doc(event.recordId);
   const row=await optional(ref);
   if(event.active){
    if(row?.type!=='approverRequest'||row.state!=='pending'||row.invitedBy!==id)throw reject('申請已處理或不屬於你');
    await replacePartnerRole(tx,row.userId,'approver');
    await C.doc(tx,'approver',row.userId).set({data:{type:'approver',userId:row.userId,name:row.name,active:true,approvedBy:id,approvedByName:'James',approvedAt:now,updatedBy:id,updatedAt:now}});
    await ref.update({data:{state:'approved',approvedAt:now}});
   }else{
    if(row?.type==='approverRequest'&&row.state==='pending'){await ref.update({data:{state:'rejected',updatedBy:id,updatedAt:now}});return success({});}
    if(row?.type!=='approver'||!row.active)throw reject('審批人已撤權');
    await ref.update({data:{active:false,updatedBy:id,updatedAt:now}});
   }
   return success({});
  });
 }
 if (action === 'partnerAccess' || (action === 'partnerConsole' && event.scope)) {
  const member = await get('member', id);
  const approver = await get('approver', id);
  const institution = member?.active && member.role === 'manager' && await get('agency', member.agencyId);
  const influencer=await get('influencerMember',id);
  const influencerChannel=influencer?.active&&await get('agency',influencer.agencyId);
  const access = {creator:creator&&!helperOnly,approver:false,agency:false,influencer:false};
  const candidates=[
   ['approver',approver?.active===true,approver?.updatedAt],
   ['agency',!!C.validateAgency(institution,now),member?.activatedAt||member?.createdAt],
   ['influencer',!!C.validateAgency(influencerChannel,now)&&influencerChannel.channelKind==='influencer'&&influencerChannel.influencerUserId===id,influencer?.createdAt]
  ];
  const latest=candidates.filter(([,eligible])=>eligible).sort((a,b)=>(Number(b[2])||0)-(Number(a[2])||0))[0];
  if(!helperOnly&&latest)access[latest[0]]=true;
  if (action === 'partnerAccess') return success({ ...access, userId:id });
  if (!Object.prototype.hasOwnProperty.call(access, event.scope) || !access[event.scope]) throw reject('此帳號未獲授權');

 }
 if(action==='partnerTrialInvitations'){
  const house=houseId&&await optional(db.collection('households').doc(houseId));
  if(!useHousehold(house,id))throw reject('此帳號沒有家庭推薦權限');
  return require('./household-trial-rewards').list({db,optional,house:houseId});
 }
 if(action==='partnerTrialInvite')return require('./household-trial-rewards').invite({db,optional,house:houseId,id,now});
 if(action==='partnerTrialCapture')return require('./household-trial-rewards').capture({db,optional,id,token:event.token,now});
 if(action==='partnerFreeUseCode'){
  const step=event.step;
  if(step==='redeem'){
   const raw=typeof event.code==='string'&&event.code.length<=80?event.code.replace(/[\s-]/g,'').toUpperCase():'';
   if(!houseId||!/^[0-9A-F]{16}$/.test(raw))throw reject('請輸入有效的優惠碼');
   const codeId=C.digest(raw);
   return db.runTransaction(async tx=>{
    const house=await optional(tx.collection('households').doc(houseId));
    if(!useHousehold(house,id))throw reject('此帳號沒有家庭會員權限');
    const ref=C.doc(tx,'freeUseCode',codeId),code=await optional(ref);
    if(!code||code.state==='revoked')throw reject('優惠碼無效或已撤銷');
    if(code.state==='redeemed'&&code.householdId!==houseId)throw reject('此優惠碼已被使用');
    const active=await activeFreeUse(tx,optional,houseId);
    if(active?.codeId===codeId)return success({freeUse:active});
    if(active)throw reject('此家庭已有有效的免費使用碼');
    if(code.state!=='issued')throw reject('此優惠碼已被使用');
    await ref.update({data:{state:'redeemed',householdId:houseId,householdName:house.name||'家庭',redeemedBy:id,redeemedAt:now}});
    await C.doc(tx,'freeUseBinding',houseId).set({data:{type:'freeUseBinding',householdId:houseId,codeId}});
    return success({freeUse:{codeId,codeHint:code.hint,redeemedAt:now}});
   });
  }
  if(!creator)throw reject('僅創建人可管理免費使用碼');
  if(step==='list'){
   const rows=await query('freeUseCode');
   const householdIds=[...new Set(rows.map(row=>row.householdId).filter(Boolean))];
   const households=new Map();
   for(let start=0;start<householdIds.length;start+=12){
    await Promise.all(householdIds.slice(start,start+12).map(async householdId=>{
     const [house,source]=await Promise.all([
      optional(db.collection('households').doc(householdId)),get('attribution',householdId)
     ]);
     households.set(householdId,{house,source});
    }));
   }
   const agencyIds=[...new Set([...households.values()].map(({source})=>source?.agencyId).filter(Boolean))];
   const agencies=new Map();
   for(let start=0;start<agencyIds.length;start+=12){
    await Promise.all(agencyIds.slice(start,start+12).map(async agencyId=>{
     agencies.set(agencyId,await get('agency',agencyId));
    }));
   }
   return success({codes:rows.sort((a,b)=>b.createdAt-a.createdAt).map(row=>{
    const {house,source}=households.get(row.householdId)||{};
    const agency=agencies.get(source?.agencyId);
    let channelLabel='';
    if(row.householdId){
     channelLabel='C 端自然用戶';
     if(source?.agencyId){
      const kind=(source.channelKind||agency?.channelKind)==='influencer'?'大 V':'合作機構';
      channelLabel=[kind,agency?.name,agency?.deletedAt?'已刪除':''].filter(Boolean).join(' · ');
     }
    }
    return {id:row.codeId,hint:row.hint,state:row.state,householdId:row.householdId||'',
     householdName:house?.name||row.householdName||'',householdDeleted:!!house?.deletedAt,
     channelLabel,redeemedAt:row.redeemedAt||0};
   })});
  }
  if(!['create','revoke'].includes(step))throw reject('無效優惠碼操作');
  return db.runTransaction(async tx=>{
   const owner=await optional(C.doc(tx,'platformCreator','primary'));
   if(!(owner?owner.userId===id:isPlatform(id)))throw reject('僅創建人可管理免費使用碼');
   if(step==='create'){
    const raw=crypto.randomBytes(8).toString('hex').toUpperCase(),codeId=C.digest(raw);
    await C.doc(tx,'freeUseCode',codeId).set({data:{type:'freeUseCode',codeId,hint:raw.slice(-4),state:'issued',createdAt:now,createdBy:id}});
    return success({code:raw.match(/.{4}/g).join('-')});
   }
   if(typeof event.codeId!=='string'||!/^[a-f0-9]{64}$/.test(event.codeId))throw reject('請選擇優惠碼');
   const ref=C.doc(tx,'freeUseCode',event.codeId),code=await optional(ref);
   if(!code)throw reject('此優惠碼不存在');
   if(code.state!=='revoked')await ref.update({data:{state:'revoked',revokedAt:now,revokedBy:id}});
   return success({});
  });
 }
 if(action==='partnerHouseholdTrial'){
  if(!houseId)throw reject('請選擇家庭');
  const [house,source]=await Promise.all([optional(db.collection('households').doc(houseId)),get('attribution',houseId)]);
  if(!useHousehold(house,id))throw reject('此帳號沒有家庭會員權限');
  const agency=source?await get('agency',source.agencyId):null;
  const [freeUse,balance,firstTasks,billing]=await Promise.all([
   activeFreeUse(db,optional,houseId),get('trialFriendBalance',houseId),
   db.collection('tasks').where({householdId:houseId,createdAt:db.command.gt(0)}).orderBy('createdAt','asc').limit(1).get(),get('membershipBilling','primary')
  ]);
  const friendDays=(balance?.rewardCount??Math.floor((balance?.days||0)/30))*31;
  const trial=require('./membership-rules').effectiveTrial({
   firstTaskAt:billing?.enabled && billing.startsAt && (!house.createdAt || house.createdAt<=billing.enabledAt)
    ? billing.startsAt : firstTasks.data[0]?.createdAt,partnerTrial:source?.trial,friendDays
  },now);
  const {PLAN_DAYS,TRIAL_DAYS}=require('./membership-rules');
  const paidHistory=(await query('virtualLiveOrder',{houseId})).filter(row=>row.fulfilledAt&&PLAN_DAYS[row.plan])
   .map(row=>({key:row._id,plan:row.plan,days:row.days|| (row.plan==='yearly'?365:PLAN_DAYS[row.plan]),paidAt:row.paidAt||row.fulfilledAt}))
   .sort((a,b)=>b.paidAt-a.paidAt);
  const paidDays=paidHistory.reduce((sum,row)=>sum+row.days,0);
  const registeredAt=Number(house.createdAt)||0;
  const freeDays=TRIAL_DAYS+(trial?.partnerDays||0)+(trial?.friendDays??friendDays);
  const endsAt=registeredAt?registeredAt+(freeDays+paidDays)*C.DAY:0;
  const membership={registeredAt,officialDays:TRIAL_DAYS,freeDays,paidDays,paidHistory,endsAt,
   remainingDays:endsAt?Math.max(0,Math.ceil((endsAt-now)/C.DAY)):null};
  return success({trial,friendDays,membership,agency:agency?.name||'',freeUse,
   hasFreeAccess:!!freeUse||trial?.remainingDays>0||(paidDays>0&&endsAt>now)});
 }
 if (action==='partnerBusiness') {
  const member=await get('member',id), approver=await get('approver',id);
  const platform=creator||approver?.active===true;
  if(!platform&&(!member?.active||member.role!=='manager'))throw reject('此帳號沒有機構權限');
  if(event.step==='removalNotices'){
   if(!creator)throw reject('僅創建人可查看家庭移除通知');
   const rows=await query('familyRemovalNotice');
   return success({notices:rows.sort((a,b)=>b.removedAt-a.removedAt).slice(0,30).map(row=>({id:row._id,agency:row.agency,household:row.household,actor:row.actor,removedAt:row.removedAt}))});
  }
  if(event.step==='agencies'){
   const list=await query('agency',platform&&event.includeDeleted?{}:platform?{active:true}:{active:true,agencyId:member.agencyId});
   return success({agencies:list.filter(row=>row.channelKind!=='influencer'&&(C.validateAgency(row,now)||platform&&event.includeDeleted&&row.deletedAt)).sort((a,b)=>Number(!!a.deletedAt)-Number(!!b.deletedAt)).map(row=>({id:row.agencyId,name:row.name+(row.deletedAt?' · 已刪除':''),deleted:!!row.deletedAt}))});
  }
  const agencyId=event.agencyId;
  if(!C.idText(agencyId)||(!platform&&agencyId!==member.agencyId))throw reject('此帳號沒有該機構權限');
  const agency=await get('agency',agencyId);
  const archived=!!(platform&&event.step==='overview'&&agency?.deletedAt);
  if((!archived&&!C.validateAgency(agency,now))||agency.channelKind==='influencer')throw reject('機構已停用');
  if(['referral','remove'].includes(event.step)&&!platform&&member.access==='viewer')throw reject('此帳號只有查看權限');
  if(event.step==='trialSettings'){
   if(!creator)throw reject('僅創建人可設定機構試用');
   if(event.days===undefined)return success({days:agency.trialDays||0});
   if(!Number.isInteger(event.days)||event.days<0||event.days>365)throw reject('請輸入 0 至 365 天');
   await db.runTransaction(async tx=>{
    const owner=await optional(C.doc(tx,'platformCreator','primary'));
    if(!(owner?owner.userId===id:isPlatform(id)))throw reject('僅創建人可設定機構試用');
    const ref=C.doc(tx,'agency',agencyId),fresh=await optional(ref);
    if(!C.validateAgency(fresh,Date.now()))throw reject('機構已停用');
    await ref.update({data:{trialDays:event.days,trialUpdatedAt:now,trialUpdatedBy:id}});
   });
   return success({days:event.days});
  }
  if(event.step==='referral')return issueDedicatedReferral({event,db,id,agencyId,now});
  if(event.step==='remove'){
   if(!C.idText(houseId))throw reject('請選擇有效家庭');
   return db.runTransaction(async tx=>{
    const ref=C.doc(tx,'attribution',houseId), source=await optional(ref);
    const [currentAgency,owner,reviewer,actor]=await Promise.all([
     optional(C.doc(tx,'agency',agencyId)),optional(C.doc(tx,'platformCreator','primary')),
     optional(C.doc(tx,'approver',id)),optional(C.doc(tx,'member',id))
    ]);
    const permitted=(owner?owner.userId===id:isPlatform(id))||reviewer?.active===true||
     (actor?.active&&actor.role==='manager'&&actor.agencyId===agencyId&&actor.access!=='viewer');
    if(!permitted||!C.validateAgency(currentAgency,Date.now())||source?.agencyId!==agencyId)throw reject('無權移除此推薦家庭');
    if(!source.removedAt){
     const house=await optional(tx.collection('households').doc(houseId));
     const notice=C.doc(tx,'familyRemovalNotice',houseId);
     await ref.update({data:{removedAt:now,removedBy:id}});
     await notice.set({data:{type:'familyRemovalNotice',agency:currentAgency.name,household:house?.name||'家庭',
      actor:owner&&owner.userId===id?'創建人':reviewer?.active?reviewer.name||'審批人':actor?.name||'機構管理員',removedAt:now}});
    }
    return success({});
   });
  }
  if(event.step!=='overview')throw reject('無效機構操作');
  const trendMonths=Array.from({length:6},(_,index)=>C.offset(month,index-5));
  const [sources,payments,reports,preferences,previousPayments]=await Promise.all([
   query('attribution',{agencyId}),query('payment',{agencyId,month}),query('report',{agencyId,month:db.command.in(trendMonths)}),query('preferences',{agencyId,report:true}),query('payment',{agencyId,month:C.offset(month,-1)})
  ]);
  const live=sources.filter(row=>!row.removedAt);
  const families=[];
  for(let start=0;start<live.length;start+=20){
   const batch=await Promise.all(live.slice(start,start+20).map(async source=>{
    const h=await optional(db.collection('households').doc(source.householdId));
    if(!h||h.deletedAt)return null;
    const permit=preferences.some(pref=>pref.householdId===source.householdId&&pref.userId===(h.creatorOpenId||h.ownerOpenId));
    const history=permit?new Map(reports.filter(row=>row.householdId===source.householdId).map(row=>[row.month,row])):new Map();
    const report=history.get(month);
    const trends=trendMonths.map(period=>{
     const snapshot=history.get(period);
     return {month:period,satisfaction:['dissatisfied','neutral','satisfied'].indexOf(snapshot?.answer),
      averageScore:C.averageAxisScore(snapshot?.axes)};
    });
    return {id:source.householdId,name:h.name||'家庭',trial:platform?viewHouseholdTrial(source.trial,now):null,report:report?{helperName:source.referredHelperName||'',answer:answerLabel(report.answer),axes:(report.axes||[]).map(axis=>({...axis,description:C.scoringRules[axis.id]||axis.description})),trends,score:report.score,opportunity:levelLabel(report.opportunity)}:null};
   }));
   families.push(...batch.filter(Boolean));
  }
  const totals={};
  for(const row of payments){
   const total=totals[row.currency] ||= {currency:row.currency,receipts:0,commission:0};
   total.receipts+=row.amount;
   total.commission+=row.commission||0;
  }
  const priorCommission={};
  for(const row of previousPayments)priorCommission[row.currency]=(priorCommission[row.currency]||0)+(row.commission||0);
  const newFamilies=live.filter(row=>row.month===month&&families.some(family=>family.id===row.householdId)).length;
  const platformHelperAverage=families.some(family=>family.report)?await monthlyHelperAverage(query,month):null;
  return success({families,platformHelperAverage,totals:Object.values(totals),priorCommission,newFamilies,rateBps:agency.rateBps,deleted:archived,canWrite:!archived&&(platform||member.access!=='viewer')});
 }
 if(action==='partnerOperations'){
  if(!creator)throw reject('僅平台創建人可查看營運數據');
  const begin=C.monthStart(month),end=C.monthStart(C.offset(month,1));
  const day=C.dayOf(month===currentMonth?now-C.DAY:end-1);
  const command=db.command;
  const [events,dailyEvents,homes,sources]=await Promise.all([
   C.rows(db,'householdActivityEvents',{at:command.gte(begin).and(command.lt(end))}),
   C.rows(db,'householdActivityEvents',{day}),
   C.rows(db,'households',{createdAt:command.gte(begin).and(command.lt(end))}),query('attribution',{month})
  ]);
  const unique=(rows,field)=>new Set(rows.map(row=>row[field]).filter(Boolean)).size;
  const valid=homes.filter(house=>!house.deletedAt), referred=new Map(sources.map(row=>[row.householdId,row.channelKind||'institution']));
  const elapsedDays=Math.min((end-begin)/C.DAY,Math.floor((now-begin)/C.DAY)+1);
  const newHouseholdDays=Array.from({length:Math.max(0,elapsedDays)},(_,index)=>({day:index+1,institution:0,influencer:0,direct:0}));
  for(const house of valid){
   const row=newHouseholdDays[Math.floor((house.createdAt-begin)/C.DAY)];
   if(!row)continue;
   const kind=referred.get(house._id);
   row[kind==='influencer'?'influencer':kind?'institution':'direct']++;
  }
  const newHouseholdTotals=newHouseholdDays.reduce((total,row)=>{
   for(const key of ['institution','influencer','direct'])total[key]+=row[key];
   return total;
  },{institution:0,influencer:0,direct:0});
  const employer=events.filter(row=>row.role==='employer'),helper=events.filter(row=>row.role==='helper');
  const asOf=now-30*C.DAY;
  const endOfCohort=C.monthStart(C.offset(month,1));
  const cohortReady=endOfCohort<=asOf;
  let conversion=null;
  if(cohortReady){
   const trialRows=await query('attribution');
   const cohort=trialRows.filter(row=>row.trial?.endsAt>=begin&&row.trial.endsAt<endOfCohort);
   let paid=0;
   for(let offset=0;offset<cohort.length;offset+=12){
    const batch=await Promise.all(cohort.slice(offset,offset+12).map(async row=>{
     const payments=await query('payment',{householdId:row.householdId});
     let first=Infinity;
     for(const payment of payments)if(payment.amount>0&&payment.occurredAt>0)first=Math.min(first,payment.occurredAt);
     return first>=row.trial.startedAt&&first<=row.trial.endsAt+30*C.DAY;
    }));
    paid+=batch.filter(Boolean).length;
   }
   conversion={eligible:cohort.length,paid,rate:cohort.length?Math.round(1000*paid/cohort.length)/10:null};
  }
  return success({day,month,conversion,newHouseholdDays,newHouseholdTotals,influencerHouseholds:newHouseholdTotals.influencer,dailyEmployer:unique(dailyEvents.filter(row=>row.role==='employer'),'actor'),dailyHelper:unique(dailyEvents.filter(row=>row.role==='helper'),'actor'),values:[
   newHouseholdTotals.direct,newHouseholdTotals.institution,
   unique(dailyEvents,'actor'),unique(events,'actor'),unique(dailyEvents,'householdId'),unique(events,'householdId'),
   unique(employer,'actor'),unique(helper,'actor'),events.filter(row=>row.kind==='createTask').length,
   unique(events.filter(row=>row.kind==='joinHelper'),'householdId')
  ]});
 }
 if (action === 'partnerCapture') {
  const ordinaryCode=C.label(event.ordinaryCode,32).toUpperCase();
  if(!ordinaryCode&&!C.tokenOK(event.refToken))return success({referralReady:false});
  const [created,legacy]=await Promise.all([
   db.collection('households').where({creatorOpenId:id}).limit(1).get(),
   queryHouseholdOwnerHistory()
  ]);
  if(created.data.length||legacy.some(house=>!house.creatorOpenId))return success({referralReady:false,alreadyCreatedHousehold:true});
  if(event.checkOnly===true)return success({referralReady:false});
  function queryHouseholdOwnerHistory(){return C.rows(db,'households',{ownerOpenId:id});}
  if(ordinaryCode){
   if(!/^(?:\d{6}|V-[A-F0-9]{12})$/.test(ordinaryCode))throw reject('推薦碼無效');
   const referral=await get('influencerReferralCode',ordinaryCode);
   return C.capture({id,token:referral?.token,db,optional,now,influencerOnly:true});
  }
  return C.capture({ id, token: event.refToken, db, optional, now });
 }

 if (['partnerHome', 'partnerSurvey', 'partnerPreferences', 'partnerAdClick', 'partnerAdView', 'partnerRequest'].includes(action)) {
  const h = houseId && await optional(db.collection('households').doc(houseId));
  if (!useHousehold(h, id)) throw reject('請選擇有權使用的家庭');
  const creator = (h.creatorOpenId || h.ownerOpenId) === id;
  const attribution = await get('attribution', houseId);
  const source = attribution?.removedAt||attribution?.channelKind==='influencer'?null:attribution;
  const org = source && await get('agency', source.agencyId);
  const ad = C.validateAgency(org, now) ? await get('ad', source.agencyId) : null;
  const activeAd = ad?.enabled && (!ad.startsAt || ad.startsAt <= now) && (!ad.endsAt || ad.endsAt > now)
   ? { name: org.name, headline: ad.headline, caption: ad.caption } : null;
  if (['partnerAdClick','partnerAdView'].includes(action)) {
   if(!activeAd)return success({enabled:true});
   const type=action==='partnerAdClick'?'adClick':'adView';
   const ref=C.doc(db,type,houseId,id,C.dayOf(now));
   await ref.set({ data: { type, houseId, agencyId: source.agencyId, month: currentMonth, occurredAt: now } });
   return success({ enabled: true });
  }
  if (!creator) return action === 'partnerHome' ? success({ enabled: true, ad: activeAd }) : (() => { throw reject('只有家庭創建人可以設定'); })();
  const prefs = await get('preferences', houseId);
  const lead = await get('lead', houseId);
  const suggested = lead?.candidate && await get('agency', lead.candidate);
  if (action === 'partnerHome') {
   let surveyDue = false;
   if (event.visit === true) {
    const activeRef = C.doc(db, 'activity', houseId, C.dayOf(now));
    await activeRef.set({ data: { type: 'activity', householdId: houseId, day: C.dayOf(now), month: currentMonth } });
    if (Number(C.dayOf(now).slice(-2)) >= 20 && h.helperOpenIds?.length) {
     surveyDue = await db.runTransaction(async tx => {
      const ref = C.doc(tx, 'survey', houseId, currentMonth);
      if (await optional(ref)) return false;
      await ref.set({ data: { type: 'survey', householdId: houseId, month: currentMonth, shownAt: now } });
      return true;
     });
    }
   }
   return success({
    enabled: true, canManage: true, surveyDue, month: currentMonth, ad: activeAd,
    agency: C.validateAgency(org, now) ? org.name : '', report: canShare(prefs, source),
    lead: lead && { status: lead.status, candidate: C.validateAgency(suggested, now) ? suggested.name : '' }
   });
  }
  if (action === 'partnerSurvey') {
   if (!surveyAnswers.has(event.answer)) throw reject('請選擇滿意度', 'PARTNER_INVALID');
   return db.runTransaction(async tx => {
    const ref = C.doc(tx, 'survey', houseId, currentMonth);
    const entry = await optional(ref);
    if (!entry || entry.answer) throw reject('本月回訪已結束', 'PARTNER_INVALID');
    const fresh = await optional(tx.collection('households').doc(houseId));
    if (!useHousehold(fresh, id) || (fresh.creatorOpenId || fresh.ownerOpenId) !== id) throw reject('家庭關係已改變');
    await ref.update({ data: { answer: event.answer, answeredAt: now } });
    return success({});
   });
  }
  if (action === 'partnerPreferences') {
   if (event.report === true && !C.validateAgency(org, now)) throw reject('沒有可分享報告的推薦機構');
   await C.doc(db, 'preferences', houseId).set({ data: {
    type: 'preferences', householdId: houseId, userId: id, agencyId: source?.agencyId || '',
    report: event.report === true, version: 1, updatedAt: now
   } });
   return success({});
  }
  return db.runTransaction(async tx => {
   const ref = C.doc(tx, 'lead', houseId);
   const current = await optional(ref);
   if (event.withdraw === true) {
    if (current) await ref.set({ data: { ...C.stripId(current), status: 'withdrawn', contact: '', withdrawnAt: now } });
    return success({ status: 'withdrawn' });
   }
   if (['assigned', 'in_progress', 'won', 'closed'].includes(current?.status)) return success({ status: current.status });
   const candidate = current?.candidate || (C.validateAgency(org, now) ? source.agencyId : '');
   const contact = C.label(event.contact, 80);
   const accept = event.confirmed === true;
   if (candidate && !accept) return success({ status: 'confirm' });
   if (candidate) {
    const agency = await optional(C.doc(tx, 'agency', candidate));
    if (!C.validateAgency(agency, now) || agency.name !== event.agencyName || !contact) {
     throw reject('請確認機構和有效聯絡方式', 'PARTNER_INVALID');
    }
   }
   const status = candidate ? 'assigned' : 'pool';
   await ref.set({ data: {
    type: 'lead', householdId: houseId, householdName: h.name, candidate, agencyId: candidate, status,
    contact: candidate ? contact : '', userId: id, createdAt: current?.createdAt || now,
    assignedAt: candidate ? now : 0, consentVersion: candidate ? 1 : 0
   } });
   return success({ status });
  });
 }


 if (action === 'partnerRevenueProof' || action === 'partnerSaveRevenueProof') {
  if(!creator)throw reject('此帳號沒有結算憑證權限');
  const {agencyId,currency,proof,mime,expectedRevision,expectedCommission}=event;
  if(!C.idText(agencyId)||!['HKD','CNY'].includes(currency)||!C.isMonth(event.month)||event.month>=currentMonth)
   throw reject('請選擇已結束的月份及幣種','PARTNER_INVALID');
  if(action==='partnerRevenueProof'){
   const record=await get('settlement',agencyId,month,currency);
   if(record?.status!=='paid')throw reject('這筆結算尚未完成');
   const image=await get('settlementProof',agencyId,month,currency);
   return success({proof:image?.proof||'',mime:image?.mime||''});
  }
  if(typeof proof!=='string'||proof.length>400000||proof.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(proof)||
     !Number.isSafeInteger(expectedRevision)||expectedRevision<0||!Number.isSafeInteger(expectedCommission))
   throw reject('憑證資料無效','PARTNER_INVALID');
  const bytes=Buffer.from(proof,'base64');
  const detected=bytes.length>=12&&(bytes.subarray(0,3).equals(Buffer.from([255,216,255]))?'image/jpeg':
   bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':
   bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':'');
  if(!detected||detected!==mime)throw reject('請上傳有效的憑證圖片','PARTNER_INVALID');
  return db.runTransaction(async tx=>{
   const settlement=C.doc(tx,'settlement',agencyId,month,currency);
   const image=C.doc(tx,'settlementProof',agencyId,month,currency);
   const [old,balance,previous]=await Promise.all([optional(settlement),optional(C.doc(tx,'balance',agencyId,month,currency)),optional(image)]);
   if((previous?.revision||0)!==expectedRevision)throw reject('憑證已更新，請重新開啟明細');
   if(!balance?.count||balance.commission<=0||balance.commission!==expectedCommission)throw reject('沒有可結算的分成，或金額已更新');
   const {amount,commission,count}=balance;
   const revision=expectedRevision+1;
   await image.set({data:{type:'settlementProof',agencyId,month,currency,proof,mime,revision,updatedAt:now,updatedBy:id}});
   if(old?.status!=='paid')await settlement.set({data:{type:'settlement',agencyId,month,currency,status:'paid',
    signature:C.digest(amount,commission,count),amount,commission,updatedAt:now,
    history:[...(old?.history||[]),{status:'paid',actorId:id,at:now}]}});
   return success({status:'paid',revision});
  });
 }

 if (action === 'partnerSettleMonth') {
  const member=await get('member',id), platform=creator;
  const agencyId=platform&&C.idText(event.agencyId)?event.agencyId:member?.agencyId;
  const canConfirm=member?.active&&member.access!=='viewer'&&member.agencyId===agencyId&&['manager','finance'].includes(member.role);
  const currency=event.currency;
  if(!agencyId||!['HKD','CNY'].includes(currency)||!C.isMonth(event.month)||event.month>=currentMonth)throw reject('請選擇已結束的月份及幣種','PARTNER_INVALID');
  if(event.step==='confirm'?!canConfirm:!platform)throw reject('沒有結算操作權限');
  const controls={review:['','reviewed'],confirm:['reviewed','confirmed'],pay:['confirmed','paid']};
  const control=controls[event.step];
  if(!control)throw reject('結算操作無效');
  return db.runTransaction(async tx=>{
   const ref=C.doc(tx,'settlement',agencyId,event.month,currency);
   const old=await optional(ref);
   const balance=await optional(C.doc(tx,'balance',agencyId,event.month,currency));
   if(!balance?.count)throw reject('本月無可結算的交易');
   const {amount,commission,count}=balance;
   const signature=C.digest(amount,commission,count);
   if((old?.status||'')!==control[0])throw reject('結算狀態已更新');
   const paymentReference=C.label(event.paymentReference,80);
   if(event.step==='pay'&&!paymentReference)throw reject('請輸入付款憑證編號');
   if(event.step!=='review'&&old.signature!==signature)throw reject('結算金額已變更，請重新核對');
   await ref.set({data:{type:'settlement',agencyId,month:event.month,currency,status:control[1],signature,amount,commission,
    paymentReference,updatedAt:now,history:[...(old?.history||[]),{status:control[1],actorId:id,at:now}]}});
   return success({status:control[1]});
  });
 }

 if (action === 'partnerAgencyInvite') {
  if (!creator && (await get('approver',id))?.active !== true) throw reject('此帳號沒有設定機構權限');
  const name=C.label(event.name), contact=C.label(event.contact,80), contactMethod=C.label(event.contactMethod,120);
  const rateBps=event.rateBps??0;
  if(!name||!contact||!contactMethod||!Number.isInteger(rateBps)||rateBps<0||rateBps>10000)throw reject('請填妥機構及分成資料');
  const agencyId=crypto.randomBytes(12).toString('hex');
  const token=crypto.randomBytes(24).toString('hex');
  const expiresAt=now+30*60000;
  const qr=await require('qrcode').toDataURL('HH-AGENCY-1:'+token,{width:340,margin:4});
  return db.runTransaction(async tx=>{
   await C.doc(tx,'agency',agencyId).set({data:{type:'agency',agencyId,name,contact,contactMethod,rateBps,
    contractVersion:1,active:true,startsAt:now,createdBy:id,createdAt:now,approvedBy:id,approvedAt:now,approvedByName:creator?'James':(await optional(C.doc(tx,'approver',id)))?.name||''}});
   await C.doc(tx,'agencyInvite',token).set({data:{type:'agencyInvite',agencyId,createdBy:id,expiresAt,state:'issued'}});
   return success({agencyId,qr,token,expiresAt});
  });
 }
 if (action === 'partnerAgencyAccept') {
  const name=C.label(event.name,40);
  if(!name||!/^[a-f0-9]{48}$/.test(event.token||''))throw reject('請填寫姓名並掃描有效邀請碼');
  const bind=()=>db.runTransaction(async tx=>{
   const ref=C.doc(tx,'agencyInvite',event.token);
   const invite=await optional(ref);
   if(invite?.state==='redeemed'&&invite.redeemedBy===id){
    const existing=await optional(C.doc(tx,'member',id));
    if(existing?.active&&existing.agencyId===invite.agencyId)return success({});
   }
   if(!invite||invite.state!=='issued'||invite.expiresAt<=Date.now())throw reject('邀請已失效');
   const agency=await optional(C.doc(tx,'agency',invite.agencyId));
   const member=await optional(C.doc(tx,'member',id));
   const owner=await optional(C.doc(tx,'platformCreator','primary'));
   const approver=await optional(C.doc(tx,'approver',invite.createdBy));
   const issuer=invite.delegate?await optional(C.doc(tx,'member',invite.createdBy)):null;
   const platformIssuer=(owner ? owner.userId===invite.createdBy : isPlatform(invite.createdBy))||approver?.active===true;
   if(!C.validateAgency(agency,Date.now())||(invite.delegate?
      !issuer?.active||issuer.agencyId!==invite.agencyId||agency.founderId!==invite.createdBy:
      !platformIssuer||!!agency.founderId))throw reject('邀請已失效');
   if(member?.active&&member.role!=='manager')throw reject('此帳號已有機構角色');
   if(member?.active&&member.agencyId!==agency.agencyId){
    const oldRef=C.doc(tx,'agency',member.agencyId),old=await optional(oldRef);
    if(old?.founderId===id)await oldRef.update({data:{founderId:''}});
   }
   await replacePartnerRole(tx,id,'member');
   await C.doc(tx,'member',id).set({data:{type:'member',userId:id,agencyId:agency.agencyId,name,role:'manager',
    access:invite.delegate?'viewer':'founder',active:true,createdAt:now}});
   if(!invite.delegate)await C.doc(tx,'agency',agency.agencyId).update({data:{founderId:id}});
   await ref.update({data:{state:'redeemed',redeemedAt:now,redeemedBy:id}});
   return success({});
  });
  for(let attempt=0;attempt<3;attempt++){
   try{return await bind();}
   catch(error){
    if(!/TransactionBusy/i.test(String(error.message||error.errMsg||'')))throw error;
    if(attempt===2)throw reject('系統忙碌，請稍等片刻後再確認綁定');
    await new Promise(resolve=>setTimeout(resolve,100*(attempt+1)));
   }
  }
 }
 if (['partnerAgencyDirectory','partnerAgencyRemoval','partnerAgencyDelegate','partnerAgencyReissue'].includes(action)) {
  const member=await get('member',id), approver=await get('approver',id);
  const platform=creator||approver?.active===true;
  if(!platform&&!member?.active)throw reject('此帳號未獲授權');
  if(action==='partnerAgencyDirectory'){
   const ownOnly=event.ownOnly===true;
   if(ownOnly&&!member?.active)throw reject('此帳號沒有已綁定機構');
   const globalDirectory=platform&&!ownOnly;
   const [agencies,members,removals]=await Promise.all([
    globalDirectory?query('agency',{active:true}):query('agency',{agencyId:member.agencyId,active:true}),
    globalDirectory?query('member',{active:true}):query('member',{agencyId:member.agencyId,active:true}),
    globalDirectory?query('agencyRemoval',{state:'pending'}):Promise.resolve([])
   ]);
   const institutions=agencies.filter(row=>row.channelKind!=='influencer');
   const names=new Map(institutions.map(row=>[row.agencyId,row.name]));
   const approvals=await approvalDetails(institutions);
   return success({agencies:institutions.map((row,index)=>({...approvals[index],id:row.agencyId,name:row.name,contact:row.contact,
    phone:row.contactMethod,canInvite:row.founderId===id,pending:removals.some(request=>request.agencyId===row.agencyId&&request.kind==='agency'),
    members:members.filter(m=>m.agencyId===row.agencyId).map(m=>({id:globalDirectory?m._id:undefined,name:m.name||'機構成員',pending:removals.some(request=>request.memberId===m._id),founder:m.userId===row.founderId}))})),
    pending:creator&&globalDirectory?removals.map(row=>({id:row._id,agency:names.get(row.agencyId)||row.agencyId,name:row.name,kind:row.kind})):[]});
  }
  const agencyId=event.agencyId;
  if(action==='partnerAgencyDelegate'||action==='partnerAgencyReissue'){
   if(!C.idText(agencyId))throw reject('請選擇機構');
   const agency=await get('agency',agencyId), delegate=action==='partnerAgencyDelegate';
   if(!C.validateAgency(agency,now)||agency.channelKind==='influencer'||(delegate?(!member?.active||agency.founderId!==id||member.agencyId!==agencyId):(!platform||!!agency.founderId)))
    throw reject('此帳號沒有發出機構碼的權限');
   const token=crypto.randomBytes(24).toString('hex'),expiresAt=now+30*60000;
   const qr=await require('qrcode').toDataURL('HH-AGENCY-1:'+token,{width:340,margin:4});
   await C.doc(db,'agencyInvite',token).set({data:{type:'agencyInvite',agencyId,createdBy:id,delegate,expiresAt,state:'issued'}});
   return success({agencyId,qr,token,expiresAt});
  }
  if(!platform)throw reject('此帳號沒有送審權限');
  return db.runTransaction(async tx=>{
   const [owner,reviewer]=await Promise.all([optional(C.doc(tx,'platformCreator','primary')),optional(C.doc(tx,'approver',id))]);
   const ownerNow=owner?owner.userId===id:isPlatform(id);
   if(!ownerNow&&reviewer?.active!==true)throw reject('此帳號未獲授權');
   const kind=event.kind, memberId=event.memberId||'';
   if(event.step==='request'){
    if(!C.idText(agencyId)||!['agency','member'].includes(kind)||(kind==='member'&&!/^[a-f0-9]{64}$/.test(memberId)))throw reject('請選擇移除對象');
    const agency=await optional(C.doc(tx,'agency',agencyId));
    const target=kind==='member'?await optional(tx.collection(C.COLLECTION).doc(memberId)):null;
    if(!agency?.active||agency.channelKind==='influencer'||(kind==='member'&&(target?.type!=='member'||!target.active||target.agencyId!==agencyId)))throw reject('移除對象已變更');
    const ref=C.doc(tx,'agencyRemoval',agencyId,kind,memberId);
    const previous=await optional(ref);
    if(previous?.state==='pending')return success({});
    await ref.set({data:{type:'agencyRemoval',agencyId,kind,memberId,name:kind==='member'?target.name||'機構成員':agency.name,
     state:'pending',requestedBy:id,requestedAt:now}});
    return success({});
   }
   if(!ownerNow||!['approve','reject'].includes(event.step)||!/^[a-f0-9]{64}$/.test(event.recordId||''))throw reject('僅創建人可處理審核');
   const ref=tx.collection(C.COLLECTION).doc(event.recordId), row=await optional(ref);
   if(row?.type!=='agencyRemoval'||row.state!=='pending')throw reject('此申請已處理');
   if(event.step==='approve'){
    const agencyRef=C.doc(tx,'agency',row.agencyId), agency=await optional(agencyRef);
    if(row.kind==='agency'&&agency?.active)await agencyRef.update({data:{active:false,deletedAt:now,endedAt:now,deletedBy:id}});
    if(row.kind==='member'&&agency?.active){
     const targetRef=tx.collection(C.COLLECTION).doc(row.memberId),target=await optional(targetRef);
     if(target?.active&&target.agencyId===row.agencyId){
      await targetRef.update({data:{active:false,updatedAt:now}});
      if(agency.founderId===target.userId)await agencyRef.update({data:{founderId:''}});
     }
    }
   }
   await ref.update({data:{state:event.step==='approve'?'approved':'rejected',reviewedBy:id,reviewedAt:now}});
   return success({});
  });
 }

 if (action === 'partnerAgencyRequests' || action === 'partnerApproveAgencyManager') {
  if (!creator && (await get('approver',id))?.active!==true)throw reject('此帳號沒有審批權限');
  if(action==='partnerAgencyRequests'){
   const [requests,agencies]=await Promise.all([query('agencyManagerRequest',{state:'pending'}),query('agency')]);
   const names=new Map(agencies.filter(a=>C.validateAgency(a,now)).map(a=>[a.agencyId,a.name]));
   return success({pending:requests.filter(row=>names.has(row.agencyId)).map(row=>({id:row._id,name:row.name,agency:names.get(row.agencyId)}))});
  }
  if(!/^[a-f0-9]{64}$/.test(event.recordId||''))throw reject('請選擇待確認申請');
  return db.runTransaction(async tx=>{
   const ref=tx.collection(C.COLLECTION).doc(event.recordId);
   const row=await optional(ref);
   if(row?.type!=='agencyManagerRequest'||row.state!=='pending')throw reject('申請已處理');
   const [agency,owner,approver,member]=await Promise.all([
    optional(C.doc(tx,'agency',row.agencyId)),optional(C.doc(tx,'platformCreator','primary')),
    optional(C.doc(tx,'approver',id)),optional(C.doc(tx,'member',row.userId))
   ]);
   if(!(owner?owner.userId===id:isPlatform(id))&&approver?.active!==true)throw reject('此帳號沒有審批權限');
   if(!C.validateAgency(agency,Date.now())||member?.active)throw reject('機構或申請人狀態已變更');
   await replacePartnerRole(tx,row.userId,'member');
   await C.doc(tx,'member',row.userId).set({data:{type:'member',userId:row.userId,agencyId:row.agencyId,name:row.name,role:'manager',active:true,createdAt:now}});
   await ref.update({data:{state:'approved',approvedBy:id,approvedAt:now}});
   return success({});
  });
 }
 if (action === 'partnerProvision') {
  if (!creator && (await get('approver',id))?.active !== true) throw reject('此帳號沒有設定機構權限');
  const agencyId = C.idText(event.agencyId) ? event.agencyId : '';
  const name = C.label(event.name);
  const role = event.role || 'manager';
  if (!agencyId || !name || !allowedRoles.has(role) || !C.idText(event.memberId) ||
      !Number.isInteger(event.rateBps) || event.rateBps < 0 || event.rateBps > 10000) {
   throw reject('請檢查機構、帳號、角色與分成比例', 'PARTNER_INVALID');
  }
  return db.runTransaction(async tx => {
   const agencyRef = C.doc(tx, 'agency', agencyId);
   const memberRef = C.doc(tx, 'member', event.memberId);
   const [org, member] = await Promise.all([optional(agencyRef), optional(memberRef)]);
   if (member && member.agencyId !== agencyId) throw reject('該帳號已屬於其他機構');
   await agencyRef.set({ data: {
    type: 'agency', agencyId, name, active: event.active !== false, startsAt: org?.startsAt || now,
    rateBps: event.rateBps, contractVersion: (org?.contractVersion || 0) + 1, updatedAt: now
   } });
   await memberRef.set({ data: { type: 'member', agencyId, userId: event.memberId, role, active: true } });
   return success({ agencyId });
  });
 }

 if (action === 'partnerListPool' || action === 'partnerAssignLead' || action === 'partnerRecordPayment') {
  if (!creator) throw reject('僅平台管理員可以執行');
  if (action === 'partnerRecordPayment') return recordPayment({ event, db, optional, now, id });
  const allocation = async () => {
   const [pool, agencies, attributions, payments, proposals] = await Promise.all([query('lead',{ status:'pool' }),query('agency'),query('attribution'),query('payment'),query('lead',{allocationMonth:currentMonth})]);
   const active = agencies.filter(agency => agency.channelKind!=='influencer'&&C.validateAgency(agency, now));
   const counts = active.map(agency => {
    const refs = attributions.filter(row => row.agencyId === agency.agencyId && row.lockedAt >= now - 90*C.DAY);
    const paid = payments.filter(row => row.agencyId === agency.agencyId && previous90(row,now));
    const totals = new Map();
    for (const row of paid) totals.set(row.householdId, (totals.get(row.householdId) || 0) + row.amount);
    return { agencyId: agency.agencyId, name: agency.name, referrals:refs.length, paid:[...totals.values()].filter(n => n>0).length };
   });
   const totalRef = counts.reduce((n,row) => n+row.referrals,0), totalPaid=counts.reduce((n,row)=>n+row.paid,0);
   return {
    month: currentMonth, pool: pool.map(row => ({ leadId:row._id, createdAt:row.createdAt })),
    agencies: counts.map(row => ({ ...row, allocated:proposals.filter(lead=>lead.candidate===row.agencyId&&lead.status!=='withdrawn').length, weight: Math.round(10000*(.4*(totalRef?row.referrals/totalRef:1/counts.length)+.6*(totalPaid?row.paid/totalPaid:1/counts.length)))/100 }))
   };
  };
  const distribution=await allocation();
  if(action==='partnerListPool')return success(distribution);
  const allocated=distribution.agencies.reduce((sum,row)=>sum+row.allocated,0);
  const next=[...distribution.agencies].sort((a,b)=>((b.weight-a.weight)*(allocated+1)/100)-(b.allocated-a.allocated)||a.agencyId.localeCompare(b.agencyId))[0];
  const agencyId=next?.agencyId||'';
  if (!/^[a-f0-9]{64}$/.test(event.leadId || '') || !agencyId) throw reject('請選擇業務線索與機構','PARTNER_INVALID');
  return db.runTransaction(async tx => {
   const leadRef = tx.collection(C.COLLECTION).doc(event.leadId);
   const [old, agency] = await Promise.all([optional(leadRef),optional(C.doc(tx,'agency',agencyId))]);
   if (old?.type !== 'lead' || old.status !== 'pool' || !C.validateAgency(agency,now) || agency.channelKind==='influencer') throw reject('此業務線索或機構不可分配');
   await leadRef.update({ data: { candidate: agencyId, status:'proposed', proposedAt:now, proposedBy:id, allocationMonth:currentMonth, allocationRule:1, allocationWeight:next.weight } });
   return success({});
  });
 }

 if(action==='partnerRevenueSample'){
  if(!creator)throw reject('此帳號沒有收入示例權限');

  return db.runTransaction(async tx=>{
   const sampleRef=C.doc(tx,'revenueSample','agency-demo-v2');
   const existing=await optional(sampleRef);
   if(existing)return success({sample:existing.sample});
   const fixture=require('./revenue-sample');
   const sample={
    platformSummary:fixture.platformSummary,transactions:fixture.transactions,
    families:fixture.platformSummary.map(row=>({agencyId:row.agencyId,rows:fixture.families(row.agencyId)}))
   };
   await sampleRef.set({data:{type:'revenueSample',sample,createdAt:now,createdBy:id}});
   return success({sample});
  });
 }
 if(action==='partnerRevenueFamilies'){
  if(!creator&&(await get('approver',id))?.active!==true)throw reject('此帳號沒有收入明細權限');
  const agencyId=event.agencyId||'';
  if((agencyId&&!C.idText(agencyId))||!['HKD','CNY'].includes(event.currency))throw reject('請選擇收入渠道與幣別');
  const payments=await query('payment',{month,currency:event.currency});
  const families=new Map();
  for(const payment of payments){
   if((payment.agencyId||'')!==agencyId||!payment.householdId)continue;
   if(!families.has(payment.householdId))families.set(payment.householdId,{id:payment.householdId,name:payment.customerCode||'家庭',gross:0,refunds:0,commission:0,cycles:[]});
   const row=families.get(payment.householdId);
   row.gross+=Math.max(0,payment.amount);
   row.refunds+=Math.max(0,-payment.amount);
   row.commission+=payment.commission||0;
   if(payment.amount>0&&['monthly','quarterly','yearly'].includes(payment.billingCycle)&&!row.cycles.includes(payment.billingCycle))row.cycles.push(payment.billingCycle);
  }
  const rows=[...families.values()];
  for(let start=0;start<rows.length;start+=15){
   await Promise.all(rows.slice(start,start+15).map(async row=>{
    const house=await optional(db.collection('households').doc(row.id));
    if(house&&!house.deletedAt)row.name=house.name||row.name;
   }));
  }
  const settlement=creator&&agencyId?await get('settlement',agencyId,month,event.currency):null;
  const proof=settlement?.status==='paid'?await get('settlementProof',agencyId,month,event.currency):null;
  return success({settlement:settlement?{status:settlement.status,revision:proof?.revision||0}:null,
   families:rows.sort((a,b)=>b.gross-a.gross||a.name.localeCompare(b.name)).map(({cycles,...row})=>({
    ...row,billingLabel:cycles.map(cycle=>({monthly:'月費',quarterly:'季費',yearly:'年費'}[cycle])).join('／')
   }))});
 }
 const platformSummary = [], priorRevenue = {};
 const revenueReviewer=action==='partnerConsole'&&event.scope==='approver'&&(await get('approver',id))?.active===true;
 if (action === 'partnerConsole' && (creator||revenueReviewer) && event.scope !== 'agency') {
  const [payments,previousPayments] = await Promise.all([query('payment', { month }),query('payment', { month:C.offset(month,-1) })]);
  for(const payment of previousPayments){
   const prior=priorRevenue[payment.currency] ||= {gross:0,commission:0};
   prior.gross+=Math.max(0,payment.amount);
   prior.commission+=payment.commission||0;
  }
  const groups = new Map();
  for (const payment of payments) {
   const agencyId = payment.agencyId || '';
   const key = JSON.stringify([agencyId, payment.currency]);
   if (!groups.has(key)) groups.set(key, {
    key, agencyId, currency:payment.currency, gross:0, refunds:0, commission:0
   });
   const row = groups.get(key);
   row.gross += Math.max(0, payment.amount);
   row.refunds += Math.max(0, -payment.amount);
   row.commission += payment.commission || 0;
  }
  const agencies = await query('agency');
  const channels = new Map(agencies.map(agency => [agency.agencyId, agency]));
  if(creator){
   const recorded=new Set([...groups.values()].map(row=>row.agencyId));
   for(const agency of agencies){
    if(!C.validateAgency(agency,now)||recorded.has(agency.agencyId))continue;
    const key=JSON.stringify([agency.agencyId,'HKD']);
    groups.set(key,{key,agencyId:agency.agencyId,currency:'HKD',gross:0,refunds:0,commission:0,configurationOnly:true});
   }
  }
  for (const row of groups.values()) {
   const channel=channels.get(row.agencyId);
   platformSummary.push({...row,channelKind:channel?.channelKind==='influencer'?'influencer':row.agencyId?'institution':'direct',
    deleted:!!channel?.deletedAt,name:row.agencyId ? (channel?.name || row.agencyId)+(channel?.deletedAt?' · 已刪除':'') : 'C 端自然用戶',
    net:row.gross - row.refunds,commissionRule:channel?channelCommissionRule(channel,month):null,commissionPolicyHistory:creator?(channel?.commissionPolicyHistory||[]).map(({savedBy,...entry})=>entry):[],canEditCommissionRule:creator&&!!C.validateAgency(channel,now)});
  }
 }
 platformSummary.sort((a,b)=>Number(a.deleted)-Number(b.deleted));
 const member = await get('member', id);
 if(revenueReviewer)return success({enabled:true,platform:true,agency:'平台管理',role:'approver',month,platformSummary,priorRevenue,summary:{},links:[],reports:[],invoice:[],leads:[],reportCandidates:[]});
 if(action==='partnerConsole'&&creator&&(event.scope==='creator'||!member?.active))return success({enabled:true,platform:true,agency:'平台管理',role:'platform',month,platformSummary,priorRevenue,summary:{},links:[],reports:[],invoice:[],leads:[],reportCandidates:[]});
 if(member?.access==='viewer'&&action!=='partnerConsole')throw reject('此帳號只有查看權限');
 if (!member?.active || !allowedRoles.has(member.role)) throw reject('此帳號未開通機構工作台');
 const agencyId = member.agencyId;
 const agency = await get('agency', agencyId);
 if (!C.validateAgency(agency, now)) throw reject('機構服務尚未生效');
 const sales = member.role !== 'finance', manage = member.role === 'manager', finance = member.role !== 'agent';
 if (action === 'partnerCreateLink') {
  if (!sales) throw reject('沒有邀請連結權限');
  const token = crypto.randomBytes(24).toString('hex');
  const linkId = crypto.randomBytes(10).toString('hex');
  const channel = C.label(event.channel,40) || '微信';
  const expiresAt = now + 90*C.DAY;
  await C.doc(db,'link',token).set({data:{type:'link', agencyId, createdBy:id, token, linkId, channel, expiresAt, active:true, createdAt:now }});
  return success({ token, linkId, channel, expiresAt });
 }
 if (action === 'partnerDisableLink') {
  if (!sales || !C.tokenOK(event.refToken)) throw reject('沒有邀請連結權限');
  const ref = C.doc(db,'link',event.refToken), link=await optional(ref);
  if (link?.agencyId !== agencyId || !manage && link.createdBy !== id) throw reject('沒有此連結權限');
  await ref.update({data:{active:false,disabledAt:now}});
  return success({});
 }
 if (action === 'partnerSetAd') {
  if (!manage) throw reject('僅機構主管可設定');
  const headline = C.label(event.headline,38), caption = C.label(event.caption,60);
  if (event.enabled && !headline) throw reject('請輸入展示標題','PARTNER_INVALID');
  await C.doc(db,'ad',agencyId).set({data:{type:'ad',agencyId,headline,caption,enabled:event.enabled===true,updatedAt:now}});
  return success({});
 }
 if (action === 'partnerLeadStatus') {
  if (!sales || !['in_progress','won','closed'].includes(event.status) || !/^[a-f0-9]{64}$/.test(event.leadId||'')) throw reject('沒有業務線索權限');
  return db.runTransaction(async tx => {
   const ref=tx.collection(C.COLLECTION).doc(event.leadId), lead=await optional(ref);
   if (lead?.type!=='lead'||lead.agencyId!==agencyId||!['assigned','in_progress'].includes(lead.status)) throw reject('業務線索已關閉');
   await ref.update({data:{status:event.status, updatedAt:now, updatedBy:id}});
   return success({});
  });
 }

 if (action === 'partnerRunReport') {
  if (!sales) throw reject('沒有月報權限');
  const source = C.idText(event.customerCode) && (await query('attribution',{agencyId,customerCode:event.customerCode}))[0];
  if (!source) throw reject('推薦家庭不存在');
  const report = await buildReport({ source, month, now, db, optional, query });
  if (!report) throw reject('此家庭未開放月報');
  return success({ report });
 }

 const reportMonths=Array.from({length:6},(_,index)=>C.offset(month,index-5));
 const [sources, snapshots, paymentRows, touches, links, leads, adViews, adClicks] = await Promise.all([
  query('attribution',{agencyId}), sales ? query('report',{agencyId,month:db.command.in(reportMonths)}) : [], finance ? query('payment',{agencyId,month}) : [],
  query('touch',{agencyId,month}),sales ? query('link',{agencyId}) : [],sales ? query('lead',{agencyId}) : [],
  query('adView',{agencyId,month}),query('adClick',{agencyId,month})
 ]);
 const consents = sales ? await query('preferences',{agencyId,report:true}) : [];
 const activeSources=new Set(sources.filter(source=>!source.removedAt).map(source=>source.householdId));
 const permitted = new Set(consents.filter(p=>activeSources.has(p.householdId)).map(p => p.householdId));
 const reports = [];
 for (const row of snapshots.filter(row => row.month===month&&permitted.has(row.householdId))) {
  const h = await optional(db.collection('households').doc(row.householdId));
  if (!h || h.deletedAt || (h.creatorOpenId || h.ownerOpenId) !== consents.find(p=>p.householdId===row.householdId)?.userId) continue;
  const history=new Map(snapshots.filter(snapshot=>snapshot.householdId===row.householdId).map(snapshot=>[snapshot.month,snapshot]));
  const trends=reportMonths.map(period=>{
   const snapshot=history.get(period);
   return {month:period,satisfaction:['dissatisfied','neutral','satisfied'].indexOf(snapshot?.answer),averageScore:C.averageAxisScore(snapshot?.axes)};
  });
  reports.push({ trends,customerCode:row.customerCode, name:h.name, month:row.month, answer:row.answer, axes:(row.axes||[]).map(axis=>({...axis,description:C.scoringRules[axis.id]||axis.description})), score:row.score, opportunity:row.opportunity, revision:row.revision, generatedAt:row.generatedAt });
 }
 if(action==='partnerConsole'&&reports.length){
  const platformHelperAverage=await monthlyHelperAverage(query,month);
  for(const report of reports)report.platformHelperAverage=platformHelperAverage;
 }
 const entries = paymentRows.map(visiblePayment);
 const statusRows=finance?await query('settlement',{agencyId,month}):[];
 if (action === 'partnerExport') {
  if (event.kind === 'settlement') {
   if (!finance) throw reject('沒有結算匯出權限');
   return success({ fileName:'settlement-'+month+'.csv', csv:C.csv([
    ['月份','客戶編號','訂單','流水','幣種','實收／退款（分）','扣除（分）','計佣基數（分）','費率（萬分比）','佣金（分）','合同版本'],
    ...entries.map(row=>[row.month,row.customerCode,row.order,row.eventId,row.currency,row.amount,row.feeAmount,row.basis,row.rateBps,row.commission,row.contractVersion])
   ]) });
  }
  if (!sales) throw reject('沒有月報匯出權限');
  if (event.kind === 'referral') return success({ fileName:'referral-'+month+'.csv', csv:C.csv([
   ['客戶編號','推薦渠道','歸屬月份','月報可見'], ...sources.map(row=>[row.customerCode,row.channel,row.month,permitted.has(row.householdId)?'是':'否'])
  ]) });
  return success({ fileName:'report-'+month+'.csv', csv:C.csv([
   ['客戶編號','家庭名稱','月份','雇主滿意度',...C.dimensions.map(axis=>axis[1]),'換佣可能','參考分','版本'],
   ...reports.map(row=>[row.customerCode,row.name,row.month,answerLabel(row.answer),...row.axes.map(axis=>axis.value??''),levelLabel(row.opportunity),row.score??'',row.revision])
  ]) });
 }
 const invoice = Object.values(entries.reduce((group,row)=>{
  const total=group[row.currency]||(group[row.currency]={currency:row.currency,amount:0,commission:0});
  total.amount+=row.amount;total.commission+=row.commission;return group;
 },{}));
 return success({
  enabled:true, agency:agency.name, role:member.role, readOnly:member.access==='viewer', month, platform:creator && event.scope !== 'agency', platformSummary,
  summary:{ touches:touches.length, referred:sources.filter(row=>row.month===month).length, adViews:adViews.length, adClicks:adClicks.length },
  links:links.filter(row=>manage||row.createdBy===id).map(row=>({token:row.token,linkId:row.linkId,channel:row.channel,active:row.active && row.expiresAt>now})),
  reportCandidates:sales?sources.filter(row=>row.month<=month&&permitted.has(row.householdId)).map(row=>({customerCode:row.customerCode,channel:row.channel})):[],
  reports, invoice:invoice.map(row=>({...row,status:statusRows.find(x=>x.currency===row.currency)?.status||'open'})),
  leads:leads.filter(row=>row.consentVersion===1&&['assigned','in_progress','won','closed'].includes(row.status))
   .map(row=>({leadId:row._id,name:row.householdName,status:row.status,contact:['assigned','in_progress'].includes(row.status)?row.contact:''}))
 });
}

async function monthlyHelperAverage(query,month){
  const monthlyReports=await query('report',{month});
  const scoresByHelper=new Map();
  for(const report of monthlyReports){
   const score=C.averageAxisScore(report.axes);
   if(!report.scoredHelperId||!Number.isFinite(score))continue;
   const previous=scoresByHelper.get(report.scoredHelperId);
   if(!previous||previous.generatedAt<report.generatedAt){
    scoresByHelper.set(report.scoredHelperId,{score,generatedAt:report.generatedAt});
   }
  }
  return scoresByHelper.size?
   [...scoresByHelper.values()].reduce((sum,entry)=>sum+entry.score,0)/scoresByHelper.size:null;
}

function answerLabel(value) {
 return {satisfied:'滿意',neutral:'一般',dissatisfied:'不滿意',skipped:'未回答'}[value] || '未回答';
}
function levelLabel(value) { return {high:'高',medium:'中',low:'低'}[value] || '資料不足'; }

async function buildReport({ source, month, now, db, optional, query, onlyIfMissing=false }) {
 if(source.channelKind==='influencer')return null;
 const house=source.householdId;
 if(onlyIfMissing&&await optional(C.doc(db,'report',house,month)))return null;
 const [h,pref]=await Promise.all([optional(db.collection('households').doc(house)),optional(C.doc(db,'preferences',house))]);
 if(!h||h.deletedAt||!canShare(pref,source)||(h.creatorOpenId||h.ownerOpenId)!==pref.userId)return null;
 const [survey,activity,tasks,expenses]=await Promise.all([
  optional(C.doc(db,'survey',house,month)),
  query('activity',{householdId:house}),C.rows(db,'tasks',{householdId:house}),C.rows(db,'expenses',{householdId:house}).catch(error=>{
   if(require('./collection-status').isMissing(error))return [];
   throw error;
  })
 ]);
 const cleaning=[];
 for(const helperId of h.helperOpenIds||[]){
  const k=crypto.createHash('sha256').update(['checklist',house,helperId,RecordScope.joinedAt(h,helperId)].join('\n')).digest('hex');
  const entry=await optional(db.collection('cleaningChecklists').doc(k)).catch(error=>{
   if(require('./collection-status').isMissing(error))return null;
   throw error;
  });
  for(const cycle of entry?.cycles||[]){
   if(!['daily','weekly'].includes(cycle.period)||!cycle.due||cycle.due>now||C.monthOf(cycle.due)!==month)continue;
   const total=cycle.report?.total??cycle.items?.length??0;
   const done=cycle.report?.completed??(cycle.items||[]).filter(item=>cycle.done?.includes(item.id)).length;
   cleaning.push({total,done});
  }
 }
 const signals=C.measurements({tasks:RecordScope.visibleTasks(h,tasks), expenses:expenses.filter(RecordScope.scope(h)),
  activeDays:activity.map(row=>row.day),cleaning,month,createdAt:docTime(h.createdAt),now});
 const result=C.score(signals,survey?.answer);
 return db.runTransaction(async tx=>{
  const [fresh, freshHouse, activeSource] = await Promise.all([
   optional(C.doc(tx,'preferences',house)), optional(tx.collection('households').doc(house)), optional(C.doc(tx,'attribution',house))
  ]);
  if(!canShare(fresh,source)||!freshHouse||freshHouse.deletedAt||(freshHouse.creatorOpenId||freshHouse.ownerOpenId)!==fresh.userId||activeSource?.agencyId!==source.agencyId)return null;
  const latestRef=C.doc(tx,'report',house,month), latest=await optional(latestRef);
  if(onlyIfMissing&&latest)return null;
  const helperIds=h.helperOpenIds||[];
  const freshHelperIds=freshHouse.helperOpenIds||[];
  const scoredHelperId=helperIds.length===1&&freshHelperIds.length===1&&
   helperIds[0]===freshHelperIds[0]&&RecordScope.joinedAt(h,helperIds[0])===RecordScope.joinedAt(freshHouse,helperIds[0])?helperIds[0]:null;
  const document={type:'report',scoredHelperId,agencyId:source.agencyId,householdId:house,customerCode:source.customerCode,month,
   answer:survey?.answer||null,...result,ruleVersion:1, generatedAt:now,revision:(latest?.revision||0)+1};
  await C.doc(tx,'reportVersion',house,month,document.revision).set({data:{...document,type:'reportVersion'}});
  await latestRef.set({data:document});
  return {name:freshHouse.name,customerCode:source.customerCode,month,answer:document.answer,...result,revision:document.revision};
 });
}

async function recordPayment({ event, db, optional, now, id }) {
 const { eventId, order, householdId, amount, feeAmount = 0, currency, kind, occurredAt = now } = event;
 if (![eventId,order,householdId].every(C.idText) || !['payment','refund'].includes(kind) ||
     !['HKD','CNY'].includes(currency) || !Number.isSafeInteger(amount) || amount<=0 || amount>100000000 ||
     !Number.isSafeInteger(feeAmount) || feeAmount<0 || feeAmount>amount ||
     !Number.isSafeInteger(occurredAt) || occurredAt<=0 || occurredAt>now) throw reject('請檢查支付事件','PARTNER_INVALID');
 const billingCycle=event.billingCycle||'';
 if(billingCycle&&!['monthly','quarterly','yearly'].includes(billingCycle))throw reject('訂閱週期無效','PARTNER_INVALID');
 const sign=kind==='refund'?-1:1;
 const firstPaymentRef=C.doc(db,'householdFirstPayment',householdId);
 let historicalFirst=0;
 if(kind==='payment'&&!(await optional(firstPaymentRef))?.occurredAt){
  const history=await C.rows(db,C.COLLECTION,{type:'payment',householdId});
  historicalFirst=history.reduce((earliest,row)=>row.amount>0&&Number.isSafeInteger(row.occurredAt)&&row.occurredAt>0&&
   (!earliest||row.occurredAt<earliest)?row.occurredAt:earliest,0);
 }
 return db.runTransaction(async tx=>{
  const eventRef=C.doc(tx,'payment',eventId), orderRef=C.doc(tx,'order',order);
  const [seen,existing,source]=await Promise.all([optional(eventRef),optional(orderRef),optional(C.doc(tx,'attribution',householdId))]);
  if(seen){
   if(seen.order!==order||seen.householdId!==householdId||seen.currency!==currency||seen.amount!==sign*amount||seen.feeAmount!==sign*feeAmount||(seen.billingCycle||'')!==(kind==='payment'?billingCycle:''))throw reject('支付事件已存在且內容不符','PARTNER_INVALID');
   return success({duplicate:true});
  }
  const direct=existing ? existing.agencyId==='' : !source;
  if(direct && !existing){
   const house=await optional(tx.collection('households').doc(householdId));
   if(!house||house.deletedAt)throw reject('找不到有效家庭');
  }
  const channel=direct?{agencyId:'',customerCode:''}:source;
  if(!channel)throw reject('找不到推薦歸屬');
  if(kind==='payment'&&existing)throw reject('訂單已入帳');
  if(kind==='refund'&&(!existing||existing.householdId!==householdId||existing.currency!==currency||existing.refunded+amount>existing.amount||existing.refundedBasis+amount-feeAmount>existing.basis))throw reject('退款超過原交易或交易不符');
  const agency = direct?null:await optional(C.doc(tx,'agency',channel.agencyId));
  if(!direct&&kind==='payment'&&!C.validateAgency(agency,occurredAt))throw reject('機構合同不在有效期');
  const originalMonth=C.monthOf(occurredAt);
  const anchorRef=C.doc(tx,'householdFirstPayment',householdId);
  const anchor=kind==='payment'?await optional(anchorRef):null;
  const firstPaidAt=anchor?.occurredAt||historicalFirst||occurredAt;
  if(kind==='payment'&&occurredAt<firstPaidAt)throw reject('付款日期早於已入帳的首次付款，請先核對歷史訂單','PARTNER_INVALID');
  const rule=channelCommissionRule(agency,originalMonth,occurredAt);
  const initialPeriod=rule.introMonths>0&&occurredAt<commissionAnniversary(firstPaidAt,rule.introMonths);
  const rateBps=existing?.rateBps??(initialPeriod?rule.introBps:rule.laterBps);
  const contractVersion=existing?.contractVersion??rule.version??agency?.contractVersion??0;
  const locked=direct?null:await optional(C.doc(tx,'settlement',channel.agencyId,originalMonth,currency));
  const month=locked?C.monthOf(now):originalMonth;
  const balanceRef=C.doc(tx,'balance',channel.agencyId,month,currency);
  const balance=direct?null:await optional(balanceRef);
  const basis=amount-feeAmount;
  const commission=kind==='payment'?Math.round(basis*rateBps/10000):
   Math.round((existing.refundedBasis+basis)*rateBps/10000)-Math.round(existing.refundedBasis*rateBps/10000);
  if(kind==='payment'&&!anchor)await anchorRef.set({data:{type:'householdFirstPayment',householdId,occurredAt:firstPaidAt}});
  if(!direct)await balanceRef.set({data:{type:'balance',agencyId:channel.agencyId,month,currency,count:(balance?.count||0)+1,
   amount:(balance?.amount||0)+sign*amount,commission:(balance?.commission||0)+sign*commission}});
  await eventRef.set({data:{type:'payment',agencyId:channel.agencyId,householdId,customerCode:channel.customerCode,
   eventId,order,currency,amount:sign*amount,feeAmount:sign*feeAmount,basis:sign*basis,commission:sign*commission,rateBps,contractVersion,
   occurredAt,month,billingCycle:kind==='payment'?billingCycle:'',recordedBy:id,recordedAt:now}});
  await orderRef.set({data:existing?{...C.stripId(existing),refunded:existing.refunded+amount,refundedBasis:existing.refundedBasis+basis}:
   {type:'order',householdId,agencyId:channel.agencyId,currency,amount,basis,rateBps,contractVersion,refunded:0,refundedBasis:0}});
  return success({commission:sign*commission});
 });
}


async function generateClosedMonth({db, optional, now=Date.now()}) {
 if(process.env.PARTNER_FEATURE_ENABLED!=='1')return success({enabled:false});
 const current=C.monthOf(now);
 if(Number(C.dayOf(now).slice(-2))<3)return success({pending:true});
 const month=C.offset(current,-1);
 const jobRef=C.doc(db,'monthJob',month), last=await optional(jobRef);
 if(last?.complete)return success({complete:true,month});
 const query=(type,fields={})=>C.rows(db,C.COLLECTION,{type,...fields});
 const filter={type:'attribution'};
 if(last?.cursor)filter._id=db.command.gt(last.cursor);
 const batch=(await db.collection(C.COLLECTION).where(filter).orderBy('_id','asc').limit(12).get()).data;
 let generated=0;
 for(const source of batch){
  if(source.month>month)continue;
  const agency=await optional(C.doc(db,'agency',source.agencyId));
  if(!C.validateAgency(agency,now)||agency.channelKind==='influencer')continue;
  if(await buildReport({source,month,now,db,optional,query,onlyIfMissing:true}))generated++;
 }
 await db.runTransaction(async tx=>{
  const ref=C.doc(tx,'monthJob',month), progress=await optional(ref);
  if(progress?.complete||(progress?.cursor||'')!==(last?.cursor||''))return;
  await ref.set({data:{type:'monthJob',month,cursor:batch[batch.length-1]?._id||last?.cursor||'',
   complete:batch.length<12,touchedAt:now}});
 });
 return success({month,generated,more:batch.length===12});
}

module.exports = { actions: referralActions, handle, answerLabel, levelLabel, generateClosedMonth };
