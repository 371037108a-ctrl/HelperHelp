const required=['households','pairingCodes','joinRequests','memberships','tasks','expenses','cleaningChecklists'];
function isMissing(error){const code=Number(error?.errCode||error?.code),message=String(error?.message||error?.errMsg||'');return code===-502005||/DATABASE_COLLECTION_NOT_EXIST|database collection not exists|Db or Table not exist/i.test(message);}
async function health(db){const checks={};for(const name of required){try{await db.collection(name).limit(1).get();checks[name]='ok';}catch(e){checks[name]=isMissing(e)?'missing':'unavailable';}}return {ok:Object.values(checks).every(x=>x==='ok'),checks,missingCollections:required.filter(name=>checks[name]==='missing')};}
module.exports={required,isMissing,health};
