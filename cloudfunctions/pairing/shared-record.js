const crypto=require('crypto'),Language=require('./task-language');
async function handle({event,id,db,mine,optional}){
 if(event.action!=='getSharedRecord')return null;
 const found=await mine(id);if(!found)throw Error('无权查看此记录');const house=found.household._id,kind=event.kind,recordId=String(event.recordId||'');
 if(!['task','expense'].includes(kind)||!/^[A-Za-z0-9@_-]{1,180}$/.test(recordId))throw Error('记录链接无效');
 const get=(name,rid)=>optional(db.collection(name).doc(crypto.createHash('sha256').update(house+'\n'+rid).digest('hex'))),row=await get(kind==='task'?'tasks':'expenses',recordId);
 const visible=require('./helper-record-scope').scope(found.household);
 if(!row||!visible(row)||row.deletedAt||row.householdId!==house||found.role==='helper'&&row.helperId!==id)throw Error('记录不存在或无权查看');
 const validTask=async task=>{
  const checked=new Set();
  while(task&&task.helperId===row.helperId&&visible(task)&&!checked.has(task.id)){
   checked.add(task.id);
   const sourceId=task.rootId||task.deferredFrom;
   if(!sourceId)return true;
   task=await get('tasks',sourceId);
  }
  return false;
 };
 if(kind==='task'&&!await validTask(row))throw Error('记录不存在或无权查看');
 const linked=kind==='expense'&&row.taskId?await get('tasks',row.taskId):null;
 const task=kind==='task'?row:linked&&await validTask(linked)?linked:null;
 const names=Language.fields(task&&task.helperId===row.helperId?task:row),h=found.household;
 const record={kind,householdId:house,helperId:row.helperId,title:task&&task.helperId===row.helperId?task.title:row.title,...names,date:row.date,time:task&&task.helperId===row.helperId?task.time:'',taskId:kind==='task'?row.id:row.taskId||'',helperName:(h.helpers||[]).find(x=>x.id===row.helperId)?.name||'Helper'};
 if(kind==='task')Object.assign(record,{employerName:(h.owners||[]).find(x=>x.id===row.createdBy)?.name||h.ownerName||'Employer',duration:row.duration,repeat:row.repeat});
 else Object.assign(record,{expenseId:row.id,amount:row.amount,category:row.category,payer:row.payer||record.helperName,description:row.title,descriptionEn:row.titleEn||'',descriptionZh:row.titleZh||row.zh||'',note:row.note||'',...Language.textFields(row,'note')});
 const target=event.language;
 const subject=task||row;
 if(target==='id'||target==='en'&&subject.titleId===subject.title){
  const translation=require('./task-translation');
  const localized={date:row.date,title:record.title,titleId:subject.titleId,titleEn:record.titleEn,note:record.note};
  const details=kind==='expense'?{date:row.date,title:record.description}:null;
  await translation.localizeIndonesianTasks(details?[localized,details]:[localized],{db,houseId:house,dates:[row.date],target});
  if(localized.titleId)record.titleId=localized.titleId;
  if(localized.titleEn)record.titleEn=localized.titleEn;
  if(localized.noteId)record.noteId=localized.noteId;
  if(details?.titleId)record.descriptionId=details.titleId;
 }
 return {ok:true,record};
}
module.exports={handle};
