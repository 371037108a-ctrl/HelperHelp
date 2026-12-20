const required=['households','pairingCodes','joinRequests','memberships','tasks','expenses','cleaningChecklists'];
function isMissing(error){const code=Number(error?.errCode||error?.code),message=String(error?.message||error?.errMsg||'');return code===-502005||/DATABASE_COLLECTION_NOT_EXIST|database collection not exists|Db or Table not exist/i.test(message);}
async function state(db,name){
 try{await db.collection(name).limit(1).get();return 'ok';}
 catch(error){return isMissing(error)?'missing':'unavailable';}
}
async function health(db){
 const checks={};
 for(const name of required)checks[name]=await state(db,name);
 const payrollShares=await state(db,'payrollShares');
 return {ok:Object.values(checks).every(status=>status==='ok'),checks,
  missingCollections:required.filter(name=>checks[name]==='missing'),
  features:{payrollShare:{apiVersion:2,ready:payrollShares==='ok',collection:payrollShares}}};
}
module.exports={required,isMissing,health};
