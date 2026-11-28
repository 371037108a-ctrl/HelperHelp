// Invitation possession plus an explicitly submitted name establishes membership.
// Run inside the caller's transaction so retries and concurrent joins stay atomic.
async function join({tx,h,householdId,id,role,name,requestId,invitationKind,inviterId,inviterName,optional,admin}) {
 const member=tx.collection('memberships').doc(id),binding=await optional(member);
 const same=role==='owner'?admin(h,id):(h.helperOpenIds||[]).includes(id);
 if(same)return {ok:true,joined:true,requestId,householdName:h.name,alreadyMember:true};
 if(role==='helper'&&h.helperPurgeQueue?.includes(id))return {ok:false,message:'原资料仍在删除，请稍后重试'};
 if(binding)return {ok:false,code:'IDENTITY_BOUND',message:'请先解绑目前的身份后再添加。'};
 const now=Date.now(),href=tx.collection('households').doc(householdId);
 const inviter=inviterId?{inviterId,...(inviterName?{inviterName}:{})}:{};
 if(role==='owner'){
  h.ownerOpenIds=[...new Set([h.ownerOpenId,...(h.ownerOpenIds||[]),id].filter(Boolean))];
  h.owners=[...(h.owners||[{id:h.ownerOpenId,name:h.ownerName}]).filter(x=>x.id!==id),{id,name}];
 }else{
  h.helperOpenIds=[...new Set([...(h.helperOpenIds||[]),id])];
  h.helpers=[...(h.helpers||[]).filter(x=>x.id!==id),{id,name,joinedAt:now}];
 }
 await member.set({data:{householdId,role,joinRequestId:requestId,joinedAt:now,...inviter}});
 await tx.collection('joinRequests').doc(requestId).set({data:{applicantId:id,name,role,householdId,householdName:h.name,status:'approved',createdAt:now,decidedAt:now,invitationKind,joinMethod:'invitation_direct',...inviter}});
 await href.update({data:{ownerOpenIds:h.ownerOpenIds||[h.ownerOpenId],owners:h.owners||[{id:h.ownerOpenId,name:h.ownerName}],helperOpenIds:h.helperOpenIds||[],helpers:h.helpers||[],pairingHistory:[{type:'join_approved',householdId,joinMethod:'invitation_direct',actorId:id,applicantId:id,name,role,createdAt:now},...(h.pairingHistory||[])]}});
 await require('./member-sync').emit(tx,h,householdId,id,'membership','',role==='helper'?id:'',role==='owner');
 return {ok:true,joined:true,requestId,householdName:h.name};
}
module.exports={join};
