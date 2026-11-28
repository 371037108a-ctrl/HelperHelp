const crypto=require('crypto');
const Language=require('./task-language');
const Recurrence=require('./task-recurrence');
async function prepare(input,db,houseId){
 const title=String(input.title||'').trim(),date=String(input.date||''),time=String(input.time||''),duration=Number(input.duration);
 const parsed=Date.parse(date+'T00:00:00Z');
 if(!title||title.length>150||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==date||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!Number.isFinite(duration)||duration<1||duration>1440||!['Just today',...Recurrence.recurring].includes(input.repeat))throw Error('請檢查待辦內容和時間');
 const translated=await require('./task-translation').enrich({title},undefined,{db,houseId});
 const bilingual=Language.fields({...translated,title});
 if(!bilingual.titleZh||!bilingual.titleEn)throw Error('暫時無法翻譯，請重試。');
 return {title,...bilingual,date:Recurrence.start(input.repeat,date),time,duration,repeat:input.repeat,flexible:!!input.flexible,icon:/^[a-z0-9-]{1,50}$/.test(input.icon||'')?input.icon:'generic-checklist'};
}
async function attach({tx,inv,h,id,requestId}){
 const taskId='task-invite-'+requestId;
 const key=crypto.createHash('sha256').update(inv.householdId+'\n'+taskId).digest('hex');
 const task={...inv.firstTask,id:taskId,householdId:inv.householdId,helperId:id,helperJoinedAt:require('./helper-record-scope').joinedAt(h,id),status:'pending',responses:[],createdBy:inv.inviterId,createdAt:Date.now()};
 await tx.collection('tasks').doc(key).set({data:task});
}
module.exports={prepare,attach};
