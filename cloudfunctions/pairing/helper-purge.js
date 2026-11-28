const {randomBytes}=require('crypto');
const {isMissing}=require('./collection-status');
const pageSize=20;
const maxBatches=3;

async function detach({db,house,helperId,actor,admin,optional,self}){
  return db.runTransaction(async tx=>{
    const href=tx.collection('households').doc(house),h=await optional(href);
    if(!h||!admin(h,actor))throw Error('无管理权限');
    const pending=h.helperPurgeQueue||[];
    if(!h.helperOpenIds?.includes(helperId))return pending.includes(helperId);
    const member=tx.collection('memberships').doc(helperId),binding=await optional(member);
    if(binding&&(binding.householdId!==house||binding.role!=='helper'))throw Error('家庭关系已变更，请刷新');

    const now=Date.now(),person=(h.helpers||[]).find(member=>member.id===helperId);
    const departure={type:self?'helper_left':'helper_unbound',householdId:house,helperId,actorId:actor,createdAt:now};
    if(self)departure.name=person?.name||'';
    const patch={
      helpers:(h.helpers||[]).filter(person=>person.id!==helperId),
      helperOpenIds:h.helperOpenIds.filter(id=>id!==helperId),
      helperPurgeQueue:[...new Set([...pending,helperId])],
      dailyBoard:null,
      lastHelperRemovalAt:now,
      pairingHistory:[departure,...(h.pairingHistory||[]).filter(e=>e.type==='helper_left'||e.actorId!==helperId&&e.applicantId!==helperId&&e.helperId!==helperId)],
      syncEvents:(h.syncEvents||[]).filter(e=>e.actorId!==helperId&&e.helperId!==helperId)
        .map(e=>({...e,recipients:(e.recipients||[]).filter(id=>id!==helperId)}))
    };
    if(h.sharedContent){
      const helperRest={...h.sharedContent.helperRest};
      delete helperRest[helperId];
      const content={...h.sharedContent,version:(Number(h.sharedContent.version)||0)+1,helperRest,
        restProposals:(h.sharedContent.restProposals||[]).filter(x=>x.helperId!==helperId)};
      patch.sharedContent=db.command?.set?db.command.set(content):content;
    }
    if(h.pairCode&&h.pairCodeRole==='helper'){
      const ref=tx.collection('pairingCodes').doc(h.pairCode),code=await optional(ref);
      if(code?.householdId===house)await ref.update({data:{status:'revoked'}});
      Object.assign(patch,{pairCode:'',pairCodeStatus:'inactive',pairCodeExpiresAt:0});
    }
    if(binding)await member.remove();
    await href.update({data:patch});
    return true;
  });
}
async function query(db,name,query){
  try{return (await db.collection(name).where(query).limit(pageSize).get()).data;}
  catch(error){if(isMissing(error))return [];throw error;}
}
function receiptIds(rows,house,helperId){
  const prefix='/expenses/'+house+'/'+helperId+'/';
  const own=id=>typeof id==='string'&&id.startsWith('cloud://')&&id.slice(8).split('/').slice(1).join('/').startsWith(prefix.slice(1));
  return [...new Set(rows.flatMap(row=>[...(row.receipts||[]),...(row.history||[]).flatMap(entry=>entry.before?.receipts||[])]).filter(own))];
}
async function deleteReceipts(cloud,ids){
  for(let i=0;i<ids.length;i+=20){
    const fileList=ids.slice(i,i+20),result=await cloud.deleteFile({fileList});
    const accepted=new Set((result.fileList||[]).filter(x=>[0,-503003].includes(Number(x.status))).map(x=>x.fileID));
    if(fileList.some(id=>!accepted.has(id)))throw Error('收据删除未完成');
  }
}
async function runPurge({db,cloud,house,helperId,actor,admin,optional},token){
  const targets=[
    ['tasks',{householdId:house,helperId}],
    ['expenses',{householdId:house,helperId}],
    ['joinRequests',{householdId:house,applicantId:helperId,role:'helper'}]
  ];
  let batches=0;
  for(const [name,criteria] of targets){
    for(;;){
      const records=await query(db,name,criteria);
      if(!records.length)break;
      if(batches>=maxBatches)return false;
      // Check the marker again before taking a destructive step.
      const h=await optional(db.collection('households').doc(house));
      if(!h||!admin(h,actor)||!h.helperPurgeQueue?.includes(helperId)||h.helperOpenIds?.includes(helperId)||h.helperPurgeLocks?.find(lock=>lock.helperId===helperId)?.token!==token)return false;
      if(name==='expenses')await deleteReceipts(cloud,receiptIds(records,house,helperId));
      await Promise.all(records.map(record=>db.collection(name).doc(record._id).remove()));
      batches++;
    }
  }
  return db.runTransaction(async tx=>{
    const ref=tx.collection('households').doc(house),h=await optional(ref);
    if(!h||!admin(h,actor)||h.helperOpenIds?.includes(helperId)||h.helperPurgeLocks?.find(lock=>lock.helperId===helperId)?.token!==token)return false;
    if(h.helperPurgeQueue?.includes(helperId)){
      await ref.update({data:{helperPurgeQueue:h.helperPurgeQueue.filter(id=>id!==helperId),dailyBoard:null}});
    }
    return true;
  });
}
async function purge(args){
  const {db,house,helperId,actor,admin,optional}=args;
  const token=randomBytes(16).toString('hex');
  const claim=await db.runTransaction(async tx=>{
    const ref=tx.collection('households').doc(house),h=await optional(ref);
    if(!h||!admin(h,actor)||!h.helperPurgeQueue?.includes(helperId))return false;
    const locks=h.helperPurgeLocks||[],now=Date.now();
    if(locks.some(lock=>lock.helperId===helperId&&lock.expiresAt>now))return false;
    const claimed=[...locks.filter(lock=>lock.helperId!==helperId),{helperId,token,expiresAt:now+120000}];
    await ref.update({data:{helperPurgeLocks:claimed}});
    return true;
  });
  if(!claim)return false;
  try{return await runPurge(args,token);}
  finally{
    await db.runTransaction(async tx=>{
      const ref=tx.collection('households').doc(house),h=await optional(ref);
      if(h?.helperPurgeLocks?.find(lock=>lock.helperId===helperId)?.token!==token)return;
      const locks=h.helperPurgeLocks.filter(lock=>lock.helperId!==helperId);
      await ref.update({data:{helperPurgeLocks:locks}});
    });
  }
}
module.exports={detach,purge};
