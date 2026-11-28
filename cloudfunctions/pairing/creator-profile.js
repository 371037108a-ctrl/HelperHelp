async function handle({event,id,db,optional,creator}){
 const house=String(event.householdId||''),name=String(event.name||'').trim(),householdName=String(event.householdName||'').trim();
 if(!house||!name||name.length>60||!householdName||householdName.length>50)throw Error('请填写有效的称呼和家庭名称');
 return db.runTransaction(async tx=>{const ref=tx.collection('households').doc(house),h=await optional(ref);if(!h||!creator(h,id))throw Error('只有家庭创建人可以修改此信息');const owners=(h.owners||[{id:h.ownerOpenId,name:h.ownerName}]).map(x=>x.id===id?{...x,name}:x),patch={name:householdName,owners,profileCompletedAt:Date.now()};if(h.ownerOpenId===id)patch.ownerName=name;await ref.update({data:patch});Object.assign(h,patch);await require('./member-sync').emit(tx,h,house,id,'household_profile_updated','',null,true);const {invitationTokensByIssuer,...response}=h;return {ok:true,household:{...response,id:house},session:{role:'owner',userId:id,householdId:house,name}};});
}
module.exports={handle};
