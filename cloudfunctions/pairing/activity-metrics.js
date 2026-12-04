const {createHash}=require('crypto');
const {authorized}=require('./household-metrics');
const collection='householdActivityEvents';
const features=new Set(['createTask','updateTaskStatus','updateTaskNote','saveRecurringTemplate','createExpense','markExpensePaid','generateInviteLink','generateFirstTaskInvite']);
const reportEvents=new Set([
  ...features,
  'cleaningAssignmentChanged',
  'cleaningCompletionChanged',
  'joinHelper',
  'leaveHousehold',
  'removeHelper',
  'partnerSurvey'
]);
const dayKey=time=>new Date(time+8*3600000).toISOString().slice(0,10);
const hash=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

async function record({db,id,membership,kind,session,details}){
  const house=membership?.household;
  if(!house||house.deletedAt||!id)return;
  const householdId=house._id||house.id;
  if(!householdId)return;
  const at=Date.now();
  const day=dayKey(at);
  const actor=hash([id]);
  const data={day,householdId,actor,role:membership.role==='helper'?'helper':'employer',kind,at,...(details?{details}:{})};
  const events=db.collection(collection);
  if(kind==='foreground'){
    if(typeof session!=='string'||!/^[a-z0-9-]{8,80}$/.test(session))return;
    await events.doc(hash([actor,session])).set({data});
  }else await events.add({data});
}

async function report({db,id,allowed,date}){
  if(!authorized(id,allowed))return {ok:false,code:'REPORT_FORBIDDEN'};
  const day=date||dayKey(Date.now()-86400000);
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||
    !Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return {ok:false,code:'INVALID_DATE'};
  const createRoles=()=>({employer:{users:new Set(),opens:0,features:{}},helper:{users:new Set(),opens:0,features:{}}});
  const summarize=roles=>Object.fromEntries(Object.entries(roles).map(
    ([role,value])=>[role,{activeUsers:value.users.size,opens:value.opens,features:value.features}]
  ));
  const count=(roles,event)=>{
    const role=roles[event.role];
    role.users.add(event.actor);
    if(event.kind==='foreground')role.opens++;
    else if(reportEvents.has(event.kind))role.features[event.kind]=(role.features[event.kind]||0)+1;
  };
  const households=new Map();
  const roles=createRoles();
  const query=db.collection(collection).where({day}).orderBy('_id','asc');
  for(let offset=0;;offset+=100){
    const {data}=await query.skip(offset).limit(100).get();
    for(const event of data){
      if(!Object.prototype.hasOwnProperty.call(roles,event.role)||!event.householdId)continue;
      if(!households.has(event.householdId))households.set(event.householdId,createRoles());
      count(roles,event);
      count(households.get(event.householdId),event);
    }
    if(data.length<100)break;
  }
  const householdRows=[];
  for(let offset=0;;offset+=100){
    const {data}=await db.collection('households').field({_id:true,name:true,deletedAt:true}).orderBy('_id','asc').skip(offset).limit(100).get();
    for(const house of data){
      const stats=households.get(house._id);
      if(house.deletedAt&&!stats)continue;
      householdRows.push({householdId:house._id,name:house.name||null,active:!!stats,roles:summarize(stats||createRoles())});
      households.delete(house._id);
    }
    if(data.length<100)break;
  }
  for(const [householdId,stats] of households)householdRows.push({householdId,name:null,active:true,roles:summarize(stats)});
  return {ok:true,day,supportedEvents:['foreground',...reportEvents],
    activeHouseholds:householdRows.filter(house=>house.active).length,roles:summarize(roles),households:householdRows};
}
module.exports={features,record,report};
