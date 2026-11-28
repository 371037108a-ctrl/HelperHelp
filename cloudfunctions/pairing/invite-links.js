const crypto=require('crypto');
const valid=x=>/^[A-F0-9]{64}$/.test(String(x||''));
const unavailable=()=>({ok:false,code:'INVITE_LINK_UNAVAILABLE',message:'邀请链接已失效'});
const slotFor=(role,id)=>role+'_'+crypto.createHash('sha256').update(id).digest('hex');
function issuer(h,id){
 const inviterName=(h.owners||[]).find(owner=>owner.id===id)?.name||(h.ownerOpenId===id?h.ownerName:'');
 return inviterName?{inviterId:id,inviterName}:{inviterId:id};
}
async function revokeIssuerLinks({tx,householdId,h,id,optional}){
 for(const role of ['helper','owner']){
  const token=h.invitationTokensByIssuer?.[slotFor(role,id)];
  if(!token)continue;
  const ref=tx.collection('pairingCodes').doc('link-'+token),inv=await optional(ref);
  if(inv?.householdId===householdId&&inv.role===role&&inv.inviterId===id&&inv.status==='active'){
   await ref.update({data:{status:'revoked',revokedAt:Date.now()}});
  }
 }
}
async function handle({event,id,db,mine,creator,admin,optional,findIdentity=mine}){
 const action=event.action,token=String(event.code||event.pairCode||'').trim().toUpperCase();if(action==='generateFirstTaskInvite'||(action==='generateInviteLink'&&event.firstTask))throw Error('请在家庭邀请页发送邀请。');if(action!=='generateInviteLink'&&!(['previewInvite','joinHelper','joinOwner'].includes(action)&&valid(token)))return null;
 if(action==='generateInviteLink'){
  if(!event.householdId)throw Error('请选择家庭');
  const found=await mine(id);
  if(!found||found.role!=='owner'||found.household._id!==event.householdId)throw Error('只有雇主可以邀请佣工，且仅创建人可邀请家中其他雇主');
  return db.runTransaction(async tx=>{
   const house=found.household._id,href=tx.collection('households').doc(house),h=await optional(href);
   const role=event.targetRole==='owner'?'owner':'helper';
   if(!h||!(role==='owner'?creator(h,id):admin(h,id)))throw Error('只有雇主可以邀请佣工，且仅创建人可邀请家中其他雇主');
   const links={...(h.invitationTokensByIssuer||{})},slot=slotFor(role,id),token=links[slot];
   const ref=token&&tx.collection('pairingCodes').doc('link-'+token),previous=ref&&await optional(ref);
   if(previous?.status==='active'&&previous.householdId===house&&previous.role===role&&previous.inviterId===id){
    if(!event.renew&&previous.singleUse===true&&!previous.activityId&&!previous.claimedBy)return {ok:true,token,householdId:house};
    await ref.update({data:{status:'revoked',revokedAt:Date.now()}});
   }
   const next=crypto.randomBytes(32).toString('hex').toUpperCase();
   await tx.collection('pairingCodes').doc('link-'+next).set({data:{householdId:house,role,status:'active',createdAt:Date.now(),kind:'link',singleUse:true,...issuer(h,id)}});
   links[slot]=next;
   await href.update({data:{invitationTokensByIssuer:links}});
   return {ok:true,token:next,householdId:house};
  });
 }
 const prior=await findIdentity(id);
 return db.runTransaction(async tx=>{
  const ref=tx.collection('pairingCodes').doc('link-'+token);
  const inv=await optional(ref);
  if(!inv||inv.singleUse!==true||inv.activityId||inv.firstTask)return unavailable();
  const h=await optional(tx.collection('households').doc(inv.householdId));
  if(!h||h.deletedAt)return unavailable();
  const role=action==='previewInvite'?(event.targetRole||inv.role):action==='joinOwner'?'owner':'helper';
  if(inv.role!==role)throw Error('邀请身份不符');
  const same=role==='owner'?admin(h,id):(h.helperOpenIds||[]).includes(id);
  if(action!=='previewInvite'&&inv.status==='used'&&inv.usedBy===id&&same){
   const binding=await optional(tx.collection('memberships').doc(id));
   if(binding?.householdId===inv.householdId&&binding.joinRequestId===inv.requestId){
    return {ok:true,joined:true,requestId:inv.requestId,householdName:h.name,alreadyMember:true};
   }
  }
  if(inv.status!=='active'||(inv.claimedBy&&inv.claimedBy!==id))return unavailable();
  const inviter=inv.inviterId;
  const current=inviter&&h.invitationTokensByIssuer?.[slotFor(role,inviter)];
  if(current!==token||!(role==='owner'?creator(h,inviter):admin(h,inviter))||inviter===id)return unavailable();
  if(prior&&!same)return {ok:false,code:'IDENTITY_BOUND',message:'请先解绑目前的身份后再添加。'};
  if(action==='previewInvite'){
   if(same)return unavailable();
   if(!inv.claimedBy)await ref.update({data:{claimedBy:id,claimedAt:Date.now()}});
   return {ok:true,name:h.name,invitationScope:{householdId:inv.householdId,createdAt:inv.createdAt},role:inv.role};
  }
  if(inv.claimedBy!==id||same)return unavailable();
  const name=String(event.name||'').trim();
  if(!name||name.length>60)throw Error('请填写姓名');
  if(event.invitationScope&&(event.invitationScope.householdId!==inv.householdId||event.invitationScope.createdAt!==inv.createdAt)){
   throw Error('邀请已变更，请向雇主索取新邀请');
  }
  const requestId=crypto.createHash('sha256').update(token+'\n'+id).digest('hex');
  const result=await require('./direct-membership').join({tx,h,householdId:inv.householdId,id,role,name,requestId,invitationKind:'link',inviterId:inv.inviterId,inviterName:inv.inviterName,optional,admin});
  if(result.joined)await ref.update({data:{status:'used',usedBy:id,usedAt:Date.now(),requestId}});
  return result;
 });
}
module.exports={handle,valid,issuer,revokeIssuerLinks};
