const crypto=require('crypto');
function authorized(id,allowed){return typeof id==='string'&&id.length>0&&Array.isArray(allowed)&&allowed.includes(crypto.createHash('sha256').update(id).digest('hex'));}
async function count(db){let withHelpers=0,activeHouseholds=0;const limit=100,startedAt=Date.now();
 for(let offset=0;;offset+=limit){const r=await db.collection('households').field({_id:true,deletedAt:true,helperOpenIds:true}).orderBy('_id','asc').skip(offset).limit(limit).get();if(!Array.isArray(r.data))throw Error('家庭统计读取失败');for(const h of r.data){if(h.deletedAt)continue;activeHouseholds++;if(Array.isArray(h.helperOpenIds)&&h.helperOpenIds.some(id=>typeof id==='string'&&id.trim()))withHelpers++;}if(r.data.length<limit)break;}
 return {ok:true,metric:'households_with_approved_helpers',count:withHelpers,activeHouseholds,startedAt,generatedAt:Date.now()};
}
async function handle({id,db,allowed}){if(!authorized(id,allowed))return {ok:false,code:'REPORT_FORBIDDEN',message:'无权读取此统计'};return count(db);}
module.exports={handle,authorized,count};
