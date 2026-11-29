const crypto = require('crypto');
const C = require('./partner-core');
const RecordScope = require('./helper-record-scope');
const surveyAnswers = new Set(['satisfied', 'neutral', 'dissatisfied', 'skipped']);
const allowedRoles = new Set(['manager', 'agent', 'finance']);
const referralActions = new Set([
 'partnerCapture', 'partnerHome', 'partnerSurvey', 'partnerPreferences', 'partnerAdClick', 'partnerAdView',
 'partnerRequest', 'partnerClaimCreator', 'partnerAccess', 'partnerSetApprover', 'partnerConsole', 'partnerCreateLink', 'partnerDisableLink', 'partnerRunReport',
 'partnerExport', 'partnerLeadStatus', 'partnerListPool', 'partnerAssignLead',
 'partnerProvision', 'partnerSetAd', 'partnerRecordPayment', 'partnerSettleMonth'
]);
const previous90 = (row, now) => row.occurredAt >= now - 90 * C.DAY && row.occurredAt <= now;
const platformIds = () => new Set(String(process.env.PARTNER_ADMIN_OPENIDS || '').split(',').map(s => s.trim()).filter(Boolean));
const isPlatform = id => platformIds().has(id);
const docTime = value => typeof value === 'number' ? value : Date.parse(value || '') || 0;
const reject = (message, code = 'PARTNER_FORBIDDEN') => Object.assign(Error(message), { code });
const success = value => ({ ok: true, ...value });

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
 const creatorRef = C.doc(db,'platformCreator','primary');
 if (action === 'partnerClaimCreator') {
  const expected = process.env.PARTNER_CREATOR_BOOTSTRAP_SHA256 || '';
  const expiresAt = Date.parse(process.env.PARTNER_CREATOR_BOOTSTRAP_EXPIRES_AT || '');
  if (!/^[a-f0-9]{64}$/.test(expected) || !Number.isFinite(expiresAt) || now >= expiresAt ||
      typeof event.token !== 'string' || !/^[a-f0-9]{64}$/.test(event.token)) throw reject('創建人綁定碼無效或已過期');
  const supplied = crypto.createHash('sha256').update(event.token).digest();
  if (!crypto.timingSafeEqual(supplied,Buffer.from(expected,'hex'))) throw reject('創建人綁定碼無效或已過期');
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
 if (action === 'partnerSetApprover') {
  if (!creator) throw reject('僅平台創建人可管理審批人');
  if (!C.idText(event.memberId) || typeof event.active !== 'boolean') throw reject('請提供有效帳號與授權狀態','PARTNER_INVALID');
  await C.doc(db,'approver',event.memberId).set({data:{
   type:'approver', userId:event.memberId, active:event.active, updatedBy:id, updatedAt:now
  }});
  return success({});
 }
 if (action === 'partnerAccess' || (action === 'partnerConsole' && event.scope)) {
  const member = await get('member', id);
  const approver = await get('approver', id);
  const institution = member?.active && member.role === 'manager' && await get('agency', member.agencyId);
  const access = { creator:creator, approver:approver?.active === true, agency:!!C.validateAgency(institution, now) };
  if (action === 'partnerAccess') return success(access);
  if (!Object.prototype.hasOwnProperty.call(access, event.scope) || !access[event.scope]) throw reject('此帳號未獲授權');
  if (event.scope === 'approver') return success({enabled:true,agency:'審批人管理',role:'approver',platform:true,month,reports:[],invoice:[],summary:{}});
 }
 if (action === 'partnerCapture') return C.capture({ id, token: event.refToken, db, optional, now });

 if (['partnerHome', 'partnerSurvey', 'partnerPreferences', 'partnerAdClick', 'partnerAdView', 'partnerRequest'].includes(action)) {
  const h = houseId && await optional(db.collection('households').doc(houseId));
  if (!useHousehold(h, id)) throw reject('請選擇有權使用的家庭');
  const creator = (h.creatorOpenId || h.ownerOpenId) === id;
  const source = await get('attribution', houseId);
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


 if (action === 'partnerSettleMonth') {
  const member=await get('member',id), platform=creator;
  const agencyId=platform&&C.idText(event.agencyId)?event.agencyId:member?.agencyId;
  const canConfirm=member?.active&&member.agencyId===agencyId&&['manager','finance'].includes(member.role);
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
   const active = agencies.filter(agency => C.validateAgency(agency, now));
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
   if (old?.type !== 'lead' || old.status !== 'pool' || !C.validateAgency(agency,now)) throw reject('此業務線索或機構不可分配');
   await leadRef.update({ data: { candidate: agencyId, status:'proposed', proposedAt:now, proposedBy:id, allocationMonth:currentMonth, allocationRule:1, allocationWeight:next.weight } });
   return success({});
  });
 }

 const platformSummary = [];
 if (action === 'partnerConsole' && creator && event.scope !== 'agency') {
  const payments = await query('payment', { month });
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
  const names = new Map(agencies.map(agency => [agency.agencyId, agency.name]));
  for (const row of groups.values()) {
   platformSummary.push({...row, name:row.agencyId ? names.get(row.agencyId) || row.agencyId : '直客',
    net:row.gross - row.refunds});
  }
 }
 const member = await get('member', id);
 if(action==='partnerConsole'&&creator&&(event.scope==='creator'||!member?.active))return success({enabled:true,platform:true,agency:'平台管理',role:'platform',month,platformSummary,summary:{},links:[],reports:[],invoice:[],leads:[],reportCandidates:[]});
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

 const [sources, snapshots, paymentRows, touches, links, leads, adViews, adClicks] = await Promise.all([
  query('attribution',{agencyId}), sales ? query('report',{agencyId,month}) : [], finance ? query('payment',{agencyId,month}) : [],
  query('touch',{agencyId,month}),sales ? query('link',{agencyId}) : [],sales ? query('lead',{agencyId}) : [],
  query('adView',{agencyId,month}),query('adClick',{agencyId,month})
 ]);
 const consents = sales ? await query('preferences',{agencyId,report:true}) : [];
 const permitted = new Set(consents.map(p => p.householdId));
 const reports = [];
 for (const row of snapshots.filter(row => permitted.has(row.householdId))) {
  const h = await optional(db.collection('households').doc(row.householdId));
  if (!h || h.deletedAt || (h.creatorOpenId || h.ownerOpenId) !== consents.find(p=>p.householdId===row.householdId)?.userId) continue;
  reports.push({ customerCode:row.customerCode, name:h.name, month:row.month, answer:row.answer, axes:row.axes, score:row.score, opportunity:row.opportunity, revision:row.revision, generatedAt:row.generatedAt });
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
  enabled:true, agency:agency.name, role:member.role, month, platform:creator && event.scope !== 'agency', platformSummary,
  summary:{ touches:touches.length, referred:sources.filter(row=>row.month===month).length, adViews:adViews.length, adClicks:adClicks.length },
  links:links.filter(row=>manage||row.createdBy===id).map(row=>({token:row.token,linkId:row.linkId,channel:row.channel,active:row.active && row.expiresAt>now})),
  reportCandidates:sales?sources.filter(row=>row.month<=month&&permitted.has(row.householdId)).map(row=>({customerCode:row.customerCode,channel:row.channel})):[],
  reports, invoice:invoice.map(row=>({...row,status:statusRows.find(x=>x.currency===row.currency)?.status||'open'})),
  leads:leads.filter(row=>row.consentVersion===1&&['assigned','in_progress','won','closed'].includes(row.status))
   .map(row=>({leadId:row._id,name:row.householdName,status:row.status,contact:['assigned','in_progress'].includes(row.status)?row.contact:''}))
 });
}

function answerLabel(value) {
 return {satisfied:'滿意',neutral:'一般',dissatisfied:'不滿意',skipped:'未回答'}[value] || '未回答';
}
function levelLabel(value) { return {high:'高',medium:'中',low:'低'}[value] || '資料不足'; }

async function buildReport({ source, month, now, db, optional, query, onlyIfMissing=false }) {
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
  const document={type:'report',agencyId:source.agencyId,householdId:house,customerCode:source.customerCode,month,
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
 const sign=kind==='refund'?-1:1;
 return db.runTransaction(async tx=>{
  const eventRef=C.doc(tx,'payment',eventId), orderRef=C.doc(tx,'order',order);
  const [seen,existing,source]=await Promise.all([optional(eventRef),optional(orderRef),optional(C.doc(tx,'attribution',householdId))]);
  if(seen){
   if(seen.order!==order||seen.householdId!==householdId||seen.currency!==currency||seen.amount!==sign*amount||seen.feeAmount!==sign*feeAmount)throw reject('支付事件已存在且內容不符','PARTNER_INVALID');
   return success({duplicate:true});
  }
  if(!source)throw reject('找不到推薦歸屬');
  if(kind==='payment'&&existing)throw reject('訂單已入帳');
  if(kind==='refund'&&(!existing||existing.householdId!==householdId||existing.currency!==currency||existing.refunded+amount>existing.amount||existing.refundedBasis+amount-feeAmount>existing.basis))throw reject('退款超過原交易或交易不符');
  const agency = await optional(C.doc(tx,'agency',source.agencyId));
  if(kind==='payment'&&!C.validateAgency(agency,occurredAt))throw reject('機構合同不在有效期');
  const rateBps=existing?.rateBps??agency.rateBps;
  const contractVersion=existing?.contractVersion??agency.contractVersion;
  const originalMonth=C.monthOf(occurredAt);
  const locked=await optional(C.doc(tx,'settlement',source.agencyId,originalMonth,currency));
  const month=locked?C.monthOf(now):originalMonth;
  const balanceRef=C.doc(tx,'balance',source.agencyId,month,currency);
  const balance=await optional(balanceRef);
  const basis=amount-feeAmount;
  const commission=kind==='payment'?Math.round(basis*rateBps/10000):
   Math.round((existing.refundedBasis+basis)*rateBps/10000)-Math.round(existing.refundedBasis*rateBps/10000);
  await balanceRef.set({data:{type:'balance',agencyId:source.agencyId,month,currency,count:(balance?.count||0)+1,
   amount:(balance?.amount||0)+sign*amount,commission:(balance?.commission||0)+sign*commission}});
  await eventRef.set({data:{type:'payment',agencyId:source.agencyId,householdId,customerCode:source.customerCode,
   eventId,order,currency,amount:sign*amount,feeAmount:sign*feeAmount,basis:sign*basis,commission:sign*commission,rateBps,contractVersion,
   occurredAt,month,recordedBy:id,recordedAt:now}});
  await orderRef.set({data:existing?{...C.stripId(existing),refunded:existing.refunded+amount,refundedBasis:existing.refundedBasis+basis}:
   {type:'order',householdId,currency,amount,basis,rateBps,contractVersion,refunded:0,refundedBasis:0}});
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
  if(!C.validateAgency(agency,now))continue;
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
