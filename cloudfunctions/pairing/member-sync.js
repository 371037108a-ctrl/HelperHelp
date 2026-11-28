// Events contain routing metadata only; record contents stay in permission-checked APIs.
const owners=h=>[...new Set([h.ownerOpenId,...(h.ownerOpenIds||[])].filter(Boolean))];
function audience(h,actorId,helperId,publicChange=false,previousHelperId){
 const employer=owners(h).includes(actorId);
 return [...new Set([...owners(h),...(employer?(publicChange?h.helperOpenIds||[]:[helperId,previousHelperId]):[])])].filter(x=>x&&x!==actorId&&(owners(h).includes(x)||(h.helperOpenIds||[]).includes(x)));
}
async function emit(tx,h,house,actorId,kind,recordId='',helperId='',publicChange=false,previousHelperId){
 const seq=(Number(h.syncVersion)||0)+1,event={seq,actorId,kind,recordId,helperId,at:Date.now(),recipients:audience(h,actorId,helperId,publicChange,previousHelperId)};
 const events=[...(h.syncEvents||[]),event].slice(-200);
 await tx.collection('households').doc(house).update({data:{syncVersion:seq,syncEvents:events}});
 h.syncVersion=seq;h.syncEvents=events;
}
function visible(h,id){return (h.syncEvents||[]).filter(e=>(e.recipients||[]).includes(id)).map(({recipients,...e})=>e);}
module.exports={owners,audience,emit,visible};
