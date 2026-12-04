const crypto=require('crypto');
const C=require('./partner-core');
async function invite({db,optional,house,id,now}){
 const target=await optional(db.collection('households').doc(house));
 if(!target||target.deletedAt||!((target.creatorOpenId||target.ownerOpenId)===id||(target.ownerOpenIds||[]).includes(id)||(target.owners||[]).some(owner=>owner.id===id)))throw Error('此帳號沒有家庭推薦權限');
 const token=await db.runTransaction(async tx=>{
  const ref=C.doc(tx,'trialFriendPermanent',house,id);
  const prior=await optional(ref);
  if(C.tokenOK(prior?.token))return prior.token;
  const value=crypto.randomBytes(15).toString('hex')+'0'.repeat(18);
  await C.doc(tx,'trialFriendInvite',value).set({data:{type:'trialFriendInvite',house,id,permanent:true}});
  await ref.set({data:{type:'trialFriendPermanent',token:value}});
  return value;
 });
 const result=await require('wx-server-sdk').openapi.wxacode.getUnlimited({
  scene:'tf'+token.slice(0,30),page:'pages/entry/index',width:360,checkPath:false
 });
 if(!Buffer.isBuffer(result.buffer)||!result.buffer.length)throw Error('未能產生邀請小程式碼');
 return {ok:true,token,codeBase64:result.buffer.toString('base64')};
}
async function capture({db,optional,id,token,now}){
 if(!C.tokenOK(token))return {ok:true};
 return db.runTransaction(async tx=>{
  const ref=C.doc(tx,'trialFriendCapture',id);
  const [link,prior]=await Promise.all([optional(C.doc(tx,'trialFriendInvite',token)),optional(ref)]);
  if(!link||(!link.permanent&&link.expiresAt<=now)||link.id===id||prior?.usedAt)return {ok:true};
  if(!prior||prior.expiresAt<=now)await ref.set({data:{type:'trialFriendCapture',referrer:link.house,expiresAt:link.permanent?now+30*C.DAY:link.expiresAt}});
  return {ok:true};
 });
}
async function prepare({tx,optional,id,house,now}){
 const ref=C.doc(tx,'trialFriendCapture',id), captured=await optional(ref);
 if(!captured||captured.usedAt||captured.expiresAt<=now||captured.referrer===house)return [];
 return [[C.doc(tx,'trialFriendReward',house),{type:'trialFriendReward',householdId:house,referrer:captured.referrer,userId:id,createdAt:now}],
  [ref,{...C.stripId(captured),usedAt:now}]];
}
function addMonth(time){
 const hk=8*3600000,result=new Date(time+hk),day=result.getUTCDate();
 result.setUTCDate(1);result.setUTCMonth(result.getUTCMonth()+1);
 const last=new Date(Date.UTC(result.getUTCFullYear(),result.getUTCMonth()+1,0)).getUTCDate();
 result.setUTCDate(Math.min(day,last));return result.getTime()-hk;
}
async function apply({db,optional,house,now}){
 const initial=await optional(C.doc(db,'trialFriendReward',house));
 if(!initial||initial.rewardedAt)return;
 const tasks=await db.collection('tasks').where({householdId:house,createdAt:db.command.gte(initial.createdAt)}).limit(1).get();
 if(!tasks.data.length)return;
 return db.runTransaction(async tx=>{
  const ref=C.doc(tx,'trialFriendReward',house),entry=await optional(ref);
  if(!entry||entry.rewardedAt)return;
  const child=await optional(tx.collection('households').doc(house));
  const parent=await optional(tx.collection('households').doc(entry.referrer));
  if(!child||child.deletedAt||(child.creatorOpenId||child.ownerOpenId)!==entry.userId||!child.helperOpenIds?.length||!parent||parent.deletedAt)return;
  const balances=await Promise.all([house,entry.referrer].map(async householdId=>{
   const balanceRef=C.doc(tx,'trialFriendBalance',householdId);
   return {balanceRef,prior:await optional(balanceRef)};
  }));
  for(const {balanceRef,prior} of balances){
   await balanceRef.set({data:{type:'trialFriendBalance',rewardCount:(prior?.rewardCount??Math.floor((prior?.days||0)/30))+1,days:((prior?.rewardCount??Math.floor((prior?.days||0)/30))+1)*31,updatedAt:now}});
  }
  await ref.update({data:{rewardedAt:now}});
 });
}
async function list({db,optional,house}){
 const entries=await C.rows(db,C.COLLECTION,{type:'trialFriendReward',referrer:house});
 const results=[];
 for(let start=0;start<entries.length;start+=12){
  const batch=await Promise.all(entries.slice(start,start+12).map(async entry=>{
   let id=entry.householdId;
   if(!id){
    for(const field of ['creatorOpenId','ownerOpenId']){
     const homes=await C.rows(db,'households',{[field]:entry.userId});
     id=homes.find(home=>C.key('trialFriendReward',home._id)===entry._id)?._id;
     if(id)break;
    }
   }
   const child=id&&await optional(db.collection('households').doc(id));
   return {key:entry._id,name:child&&!child.deletedAt?child.name||'受邀家庭':'受邀家庭',
    createdAt:entry.createdAt,rewardedAt:entry.rewardedAt||0,
    status:entry.rewardedAt?'rewarded':child?.deletedAt?'unavailable':child?.helperOpenIds?.length?'pendingTask':'pendingPairing'};
  }));
  results.push(...batch);
 }
 return {ok:true,invitations:results.sort((a,b)=>b.createdAt-a.createdAt)};
}
module.exports={invite,capture,prepare,apply,addMonth,list};
