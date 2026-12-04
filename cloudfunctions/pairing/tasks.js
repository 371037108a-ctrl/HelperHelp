const RecordScope=require('./helper-record-scope');
const Language=require('./task-language');
const crypto=require('crypto');
const taskRef=(db,house,id)=>db.collection('tasks').doc(crypto.createHash('sha256').update(house+'\n'+id).digest('hex'));
const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const Recurrence=require('./task-recurrence');
const allowed=['Just today',...Recurrence.recurring];
const occurs=(root,day)=>validDate(day)&&Recurrence.occurs(root,day);
async function rows(db,query){const result=[];for(let skip=0;;skip+=100){const r=await db.collection('tasks').where(query).skip(skip).limit(100).get();result.push(...r.data);if(r.data.length<100)break;}return result;}
async function handleTasks({event,id,db,mine,admin,optional}){
 if(process.env.PARTNER_FEATURE_ENABLED==='1'&&['createTask','updateTask','rescheduleTask','saveRecurringTemplate','setRecurringException','updateEmployerTaskNote'].includes(event.action)){
  const status=await require('./partners').handle({event:{action:'membershipTaskAccess',householdId:event.householdId},id,db,optional});
  if(status?.blocked)return {ok:false,code:'MEMBERSHIP_REQUIRED',message:'免費使用期已結束，請先開通會員。'};
 }
 const rescheduled=await require('./task-time').reschedule({event,id,db,mine,admin,optional,rows,taskRef});if(rescheduled)return rescheduled;const action=event.action;if(!['resetRecurringTasks','saveRecurringTemplate','setRecurringException','updateTask','createTask','listTasks','updateTaskStatus','updateTaskNote','updateEmployerTaskNote','deleteTask','translateContent'].includes(action))return null;
 const found=await mine(id);if(!found)throw Error('请先加入家庭');const houseId=found.household._id;
 if(['resetRecurringTasks','saveRecurringTemplate','setRecurringException'].includes(action)){
  if(found.role!=='owner')throw Error('只有雇主可以管理定期待辦');
  return db.runTransaction(async tx=>{
   const h=(await tx.collection('households').doc(houseId).get()).data;
   if(!admin(h,id))throw Error('家庭關係已解除');
   const now=Date.now(),today=new Date(now+28800000).toISOString().slice(0,10),visible=RecordScope.scope(h);
   if(action==='resetRecurringTasks'){
    const tasks=(await rows(tx,{householdId:houseId})).filter(task=>visible(task)&&!task.deletedAt);
    const list=tasks.filter(task=>!task.rootId&&!task.recurrenceCancelled&&Recurrence.recurring.includes(task.repeat));
    const ids=new Set(list.map(task=>task.id));
    for(const task of tasks.filter(task=>ids.has(task.rootId)&&task.date>=today&&task.status==='pending'))await taskRef(tx,houseId,task.id).update({data:{deletedAt:new Date(now).toISOString()}});
    for(const task of list)await taskRef(tx,houseId,task.id).update({data:{recurrenceCancelled:true,...(task.date>=today&&task.status==='pending'?{deletedAt:new Date(now).toISOString()}:{})}});
    await require('./member-sync').emit(tx,h,houseId,id,'taskUpdated','',null,true);
    return {ok:true};
   }
   if(action==='saveRecurringTemplate'){
    const repeat=event.repeat,days=repeat==='Weekdays'?[1,2,3,4,5]:repeat==='Weekends'?[0,6]:null,helperId=String(event.helperId||''),items=event.items;
    if(!days||!(h.helperOpenIds||[]).includes(helperId)||!Array.isArray(items)||!items.length||items.length>12||!/^[a-z0-9-]{8,64}$/.test(event.batchId||''))throw Error('請選擇佣工並確認安排');
    for(let index=0;index<items.length;index++){
     const item=items[index],itemRepeat=item.repeat||repeat,title=String(item.title||'').trim(),time=String(item.time||''),duration=Number(item.duration);
     if(!Recurrence.recurring.includes(itemRepeat)||itemRepeat==='Weekly'||Recurrence.names.some((_,day)=>!days.includes(day)&&Recurrence.applies({repeat:itemRepeat},day))||!title||title.length>150||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!Number.isInteger(duration)||duration<5||duration>720)throw Error('請檢查工作和時間');
     const taskId=event.batchId+'-'+index,ref=taskRef(tx,houseId,taskId);
     if(await optional(ref))continue;
     await ref.set({data:{id:taskId,householdId:houseId,helperId,helperJoinedAt:RecordScope.joinedAt(h,helperId),title,...Language.fields({title,titleEn:item.titleEn}),date:Recurrence.start(itemRepeat,today),time,duration,repeat:itemRepeat,flexible:item.flexible!==false,employerNotes:item.employerNote?[{authorId:id,authorName:(h.owners||[]).find(member=>member.id===id)?.name||'',text:String(item.employerNote).trim().slice(0,200),createdAt:now}]:[],icon:/^[a-z0-9-]{1,50}$/.test(item.icon||'')?item.icon:'generic-checklist',status:'pending',responses:[],createdBy:id,createdAt:now}});
    }
    await require('./member-sync').emit(tx,h,houseId,id,'taskCreated','',helperId);
    return {ok:true};
   }
   const day=Number(event.day),ref=taskRef(tx,houseId,String(event.taskId||'')),source=await optional(ref);
   if(!Number.isInteger(day)||day<0||day>6||!source||source.rootId||source.deletedAt||!visible(source)||!Recurrence.recurring.includes(source.repeat))throw Error('找不到定期工作');
   const exceptions={...(source.weekdayExceptions||{})};
   if(event.restore)delete exceptions[day];
   else if(event.skip)exceptions[day]={skip:true};
   else{
    const title=String(event.task?.title||'').trim(),time=String(event.task?.time||''),duration=Number(event.task?.duration);
    if(!title||title.length>150||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!Number.isInteger(duration)||duration<5||duration>720)throw Error('請檢查工作和時間');
    const note=String(event.task?.employerNote||'').trim().slice(0,200),baseNotes=exceptions[day]?.employerNotes||source.employerNotes||[];
    const otherNotes=baseNotes.filter(entry=>entry.authorId!==id);
    const previous=baseNotes.find(entry=>entry.authorId===id);
    const employerNotes=note?[...otherNotes,{authorId:id,authorName:(h.owners||[]).find(member=>member.id===id)?.name||previous?.authorName||'',text:note,createdAt:previous?.createdAt||now}]:otherNotes;
    exceptions[day]={title,...Language.fields({title}),time,duration,employerNotes,flexible:!!event.task.flexible,icon:/^[a-z0-9-]{1,50}$/.test(event.task.icon||'')?event.task.icon:source.icon};
   }
   await ref.update({data:{weekdayExceptions:exceptions}});
   await require('./member-sync').emit(tx,h,houseId,id,'taskUpdated',source.id,source.helperId);
   return {ok:true};
  });
 }
 if(action==='translateContent'){if(found.role!=='owner')throw Error('只有雇主可以設定工作類型');const title=String(event.text||'').trim();if(!title||title.length>150)throw Error('請輸入1–150字內容');return {ok:true,translation:await require('./task-translation').enrich({title},undefined,{db,houseId})};}
 if(action==='listTasks'){
  const query={householdId:houseId};if(found.role==='helper')query.helperId=id;
  let tasks=RecordScope.visibleTasks(found.household,await rows(db,query));const dates=[...new Set(Array.isArray(event.dates)?event.dates:[])].filter(validDate).slice(0,2);
  for(const root of tasks.filter(x=>!x.rootId&&Recurrence.recurring.includes(x.repeat)))for(const day of dates){if(!occurs(root,day))continue;const childId=root.id+'@'+day;if(tasks.some(x=>x.id===childId))continue;
   await db.runTransaction(async tx=>{const h=(await tx.collection('households').doc(houseId).get()).data;if(found.role==='owner'?!admin(h,id):!(h.helperOpenIds||[]).includes(id))throw Error('家庭关系已解除');const source=await optional(taskRef(tx,houseId,root.id));if(!source||!RecordScope.scope(h)(source)||!occurs(source,day))return;const ref=taskRef(tx,houseId,childId);if(await optional(ref))return;const child={id:childId,rootId:root.id,householdId:houseId,helperId:source.helperId,helperJoinedAt:RecordScope.joinedAt(h,source.helperId),date:day,title:source.title,...Language.fields(source),...(source.titleId?{titleId:source.titleId}:{}),time:source.repeatTime||source.time,duration:source.duration,repeat:source.repeat,flexible:source.flexible,icon:source.icon,employerNotes:source.employerNotes||[],status:'pending',responses:[],createdAt:Date.now()};const exception=source.weekdayExceptions?.[new Date(day+'T00:00:00Z').getUTCDay()];if(exception&&!exception.skip)Object.assign(child,exception);await ref.set({data:child});});
  }
  const latest=await mine(id);
  if(!latest||latest.role!==found.role||latest.household._id!==houseId)throw Error('家庭关系已解除');
  tasks=RecordScope.visibleTasks(latest.household,await rows(db,query));
  const roots=new Map(tasks.filter(task=>!task.rootId).map(task=>[task.id,task]));
  tasks=tasks.map(task=>{
   const root=roots.get(task.rootId);
   if(task.employerNotes!==undefined||!root||root.helperId!==task.helperId||!root.employerNotes?.length)return task;
   return {...task,employerNotes:root.employerNotes};
  });
  const translation=require('./task-translation');
  tasks=event.language==='id'?tasks:await translation.enrichTasks({tasks,db,houseId,taskRef,optional,mine,id});
  if(event.language==='id'||event.language==='en')tasks=await translation.localizeIndonesianTasks(tasks,{db,houseId,dates,target:event.language});return {ok:true,tasks:tasks.map(({_id,...task})=>({...task,cloudSynced:true}))};
 }
 const input=event.task||{},taskId=String(action==='createTask'?input.id:event.taskId||'');if(!/^[A-Za-z0-9@_-]{1,180}$/.test(taskId))throw Error('待办编号无效');
 const standaloneNote=action==='updateEmployerTaskNote';
 const formNote=['createTask','updateTask'].includes(action)&&Object.prototype.hasOwnProperty.call(input,'employerNote');
 const rawNote=standaloneNote?event.note:formNote?input.employerNote:'';
 if(typeof rawNote!=='string'||rawNote.trim().length>200)throw Error('備註最多 200 字');
 const employerNote=rawNote.trim();
 const fromIndonesian=(input.sourceLanguage||event.sourceLanguage)==='id';
 let employerNoteLanguages={};
 if(standaloneNote||formNote&&employerNote){
  if(found.role!=='owner')throw Error('只有雇主可以修改自己的備註');
  if(standaloneNote&&!employerNote)throw Error('請輸入備註');
  const translated=await require('./task-translation').enrich({title:employerNote},undefined,{db,houseId}).catch(()=>({}));
  employerNoteLanguages={textEn:fromIndonesian?'':translated.titleEn||'',textZh:translated.titleZh||'',...(fromIndonesian?{textId:employerNote}:{})};
 }
 function notePatch(existing,household,expected){
  const notes=existing.employerNotes||[],previous=notes.find(note=>note.authorId===id);
  if((previous?.text||'')===employerNote)return {};
  if((expected||'')!==(previous?.text||''))throw Error('備註已更新，請重新開啟後再修改');
  const authorName=(household.owners||[]).find(person=>person.id===id)?.name||(household.ownerOpenId===id?household.ownerName:'')||'';
  const entry={authorId:id,authorName,text:employerNote,...employerNoteLanguages,createdAt:previous?.createdAt||Date.now()};
  return {employerNotes:employerNote?[...notes.filter(note=>note.authorId!==id),entry]:notes.filter(note=>note.authorId!==id)};
 }
 const savedResult=await db.runTransaction(async tx=>{const h=(await tx.collection('households').doc(houseId).get()).data,owner=found.role==='owner'&&admin(h,id),helper=found.role==='helper'&&(h.helperOpenIds||[]).includes(id);if(!owner&&!helper)throw Error('家庭关系已解除');const ref=taskRef(tx,houseId,taskId),existing=await optional(ref);
  const visible=RecordScope.scope(h),importing=event.importLegacy||!event.checkTimeOverlap&&!!input.createdAt;
  if(action==='createTask'&&owner&&importing&&!visible({helperId:input.helperId,createdAt:input.createdAt}))return {ok:true,skipped:true};
  if(existing&&!visible(existing))throw Error('待办不存在');
  if(action==='createTask'){
   if(!owner)throw Error('只有雇主可以创建待办');if(input.householdId&&input.householdId!==houseId)throw Error('不可跨家庭创建待办');if(existing)return {ok:true,task:{...existing,cloudSynced:true}};
   const title=String(input.title||'').trim(),date=String(input.date||''),time=String(input.time||''),duration=Number(input.duration);if(!title||title.length>150||!validDate(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!Number.isFinite(duration)||duration<1||duration>1440||!allowed.includes(input.repeat))throw Error('请检查待办内容和时间');if(!(h.helperOpenIds||[]).includes(input.helperId))throw Error('所选佣工尚未加入家庭');
   const task={id:taskId,householdId:houseId,helperId:input.helperId,helperJoinedAt:RecordScope.joinedAt(h,input.helperId),title,...Language.fields({title,titleEn:String(input.titleEn||'').slice(0,1000),titleZh:String(input.titleZh||input.zh||'').slice(0,1000)}),date:input.rootId?date:Recurrence.start(input.repeat,date),time,duration,repeat:input.repeat,flexible:!!input.flexible,icon:/^[a-z0-9-]{1,50}$/.test(input.icon||'')?input.icon:'generic-checklist',status:'pending',responses:[],createdBy:id,createdAt:Date.now()};
   if(input.rootId){const root=await optional(taskRef(tx,houseId,String(input.rootId)));if(!root||!RecordScope.scope(h)(root)||root.helperId!==task.helperId||!occurs(root,date)||taskId!==root.id+'@'+date)throw Error('重复任务无效');Object.assign(task,{rootId:root.id,title:root.title,...Language.fields(root),time:root.repeatTime||root.time,duration:root.duration,repeat:root.repeat,icon:root.icon,employerNotes:root.employerNotes||[]});}
   if(event.checkTimeOverlap&&!input.rootId){const conflicts=require('./task-time').overlaps(task,task.time,(await rows(tx,{householdId:houseId,helperId:task.helperId})).filter(visible));const token=crypto.createHash('sha256').update(JSON.stringify({id:task.id,title:task.title,date:task.date,time:task.time,duration:task.duration,helperId:task.helperId,conflicts:conflicts.map(t=>[t.id,t.date,t.time,t.duration,t.updatedAt||'']).sort()})).digest('hex');if(conflicts.length&&event.conflictToken!==token)return {ok:true,conflict:true,conflictToken:token,conflicts:conflicts.map(t=>({id:t.id,title:t.title,date:t.date,time:t.time,duration:t.duration}))};}
   if(fromIndonesian)task.titleId=title;
   if(formNote&&employerNote)Object.assign(task,notePatch(task,h));
   await ref.set({data:task});await require('./member-sync').emit(tx,h,houseId,id,'taskCreated',task.id,task.helperId);return {ok:true,task:{...task,cloudSynced:true}};
  }
  if(!existing||existing.householdId!==houseId)throw Error('待办不存在');
  if(owner&&(action==='updateTask'||standaloneNote)&&existing.rootId&&existing.employerNotes===undefined){
   const root=await optional(taskRef(tx,houseId,existing.rootId));
   if(root&&visible(root)&&root.helperId===existing.helperId&&root.employerNotes?.length)existing.employerNotes=root.employerNotes;
  }
  if(action==='updateTask'){if(!owner)throw Error('只有雇主可以修改待办');if(existing.deletedAt)throw Error('待办已删除');const fields=t=>JSON.stringify([t.title,t.time,Number(t.duration),t.repeat,t.helperId,t.icon,!!t.flexible]);if(!event.expectedTask||fields(existing)!==fields(event.expectedTask))throw Error('待办已被其他雇主修改，请刷新后重试');const title=String(input.title||'').trim(),time=String(input.time||''),duration=Number(input.duration);if(!title||title.length>150||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!Number.isFinite(duration)||duration<1||duration>1440||!allowed.includes(input.repeat))throw Error('请检查待办内容和时间');if(!(h.helperOpenIds||[]).includes(input.helperId))throw Error('所选佣工尚未加入家庭');const patch={title,time,duration,repeat:input.repeat,helperId:input.helperId,flexible:!!input.flexible,icon:/^[a-z0-9-]{1,50}$/.test(input.icon||'')?input.icon:'generic-checklist',editedAt:new Date().toISOString()};if(title!==existing.title)Object.assign(patch,Language.fields({title}),{zh:'',translationStatus:'',translationRetryAt:0});if(patch.helperId!==existing.helperId){if((existing.note||'')||existing.status!=='pending'||(existing.responses||[]).length)throw Error('已有佣工回报的待办不能转派，请为另一位佣工新建待办');Object.assign(patch,{assignedAt:Date.now(),helperJoinedAt:RecordScope.joinedAt(h,patch.helperId),note:'',noteEn:'',noteZh:'',noteHistory:[],history:[],reason:'',reasonEn:'',reasonZh:'',proposed:'',proposedEn:'',proposedZh:'',responses:[]});}const candidate={...existing,...patch},conflicts=require('./task-time').overlaps(candidate,time,(await rows(tx,{householdId:houseId,helperId:candidate.helperId})).filter(RecordScope.scope(h))),token=crypto.createHash('sha256').update(JSON.stringify({taskId,patch:{...patch,editedAt:''},before:fields(existing),conflicts:conflicts.map(t=>[t.id,t.date,t.time,t.duration,t.editedAt||'',t.updatedAt||'']).sort()})).digest('hex');if(conflicts.length&&event.conflictToken!==token)return {ok:true,conflict:true,conflictToken:token,conflicts:conflicts.map(t=>({id:t.id,title:t.title,date:t.date,time:t.time,duration:t.duration}))};if(title!==existing.title)patch.titleId=fromIndonesian?title:'';if(formNote)Object.assign(patch,notePatch(existing,h,(event.expectedTask?.employerNotes||[]).find(note=>note.authorId===id)?.text));await ref.update({data:patch});await require('./member-sync').emit(tx,h,houseId,id,'taskUpdated',taskId,patch.helperId,false,existing.helperId);return {ok:true,task:{...existing,...patch,cloudSynced:true}};}
  if(action==='updateEmployerTaskNote'){
   if(!owner||existing.deletedAt)throw Error('只能修改有效待辦的本人備註');
   const notes=existing.employerNotes||[],previous=notes.find(note=>note.authorId===id);
   if(previous?.text===employerNote)return {ok:true,task:{...existing,cloudSynced:true}};
   if((event.expectedNote||'')!==(previous?.text||''))throw Error('備註已更新，請重新開啟後再修改');
   const authorName=(h.owners||[]).find(person=>person.id===id)?.name||(h.ownerOpenId===id?h.ownerName:'')||'';
   const entry={authorId:id,authorName,text:employerNote,...employerNoteLanguages,createdAt:previous?.createdAt||Date.now()};
   const employerNotes=previous?notes.map(note=>note.authorId===id?entry:note):[...notes,entry];
   await ref.update({data:{employerNotes}});
   await require('./member-sync').emit(tx,h,houseId,id,'taskNote',taskId,existing.helperId);
   return {ok:true,task:{...existing,employerNotes,cloudSynced:true}};
  }
  if(action==='deleteTask'){if(!owner)throw Error('只有雇主可以删除待办');if(existing.deletedAt)return {ok:true};await ref.update({data:{deletedAt:new Date().toISOString(),updatedAt:new Date().toISOString()}});await require('./member-sync').emit(tx,h,houseId,id,'taskDeleted',taskId,existing.helperId);return {ok:true};}
  if(!helper||existing.helperId!==id||existing.deletedAt)throw Error('只能回报指派给自己的待办');if(action==='updateTaskNote'){if(typeof event.note!=='string'||event.note.length>1000)throw Error('说明内容过长或格式不正确');const note=event.note.trim();if(note===(existing.note||''))return {ok:true,task:{...existing,cloudSynced:true}};const now=new Date().toISOString(),updates={note,noteId:fromIndonesian?note:'',...Language.reset(existing,'note',note),noteUpdatedAt:now,noteUpdatedBy:id,noteHistory:[...(existing.noteHistory||[]).slice(-99),{note:existing.note||'',...Language.textFields(existing,'note'),at:now,actorId:id}]};await ref.update({data:updates});await require('./member-sync').emit(tx,h,houseId,id,action==='updateTaskNote'?'taskNote':'taskStatus',taskId,existing.helperId);return {ok:true,task:{...existing,...updates,cloudSynced:true}};}const status=event.status;if(!['pending','done','explained'].includes(status))throw Error('状态无效');const reason=String(event.reason||'').trim().slice(0,1000),proposed=String(event.proposed||'').trim().slice(0,200);if(status==='explained'&&!reason)throw Error('请填写未完成原因');if(status===existing.status)return {ok:true,task:{...existing,cloudSynced:true}};const historical=existing.date<require('./daily-board-model').clock(Date.now(),event.timezoneOffset).date,correctionReason=String(event.correctionReason||'').trim();if(historical&&(!correctionReason||correctionReason.length>300))throw Error('修改历史待办须填写1–300字原因，并确认通知雇主');if(historical&&event.expectedStatus!==existing.status)throw Error('待办状态已变化，请刷新后重试');const transitionAt=Date.now();const updates={completedAt:status==='done'?transitionAt:0,...(historical?{historicalCorrectionAt:new Date().toISOString(),historicalCorrectionReason:correctionReason}:{}),status,reason:status==='explained'?reason:'',proposed:status==='explained'?proposed:'',...Language.reset(existing,'reason',status==='explained'?reason:''),...Language.reset(existing,'proposed',status==='explained'?proposed:''),...(historical?Language.reset(existing,'historicalCorrectionReason',correctionReason):{}),updatedAt:new Date().toISOString(),history:[...(existing.history||[]).slice(-99),{status:existing.status,toStatus:status,at:new Date().toISOString(),actorId:id,...(historical?{correctionReason}: {})}]};await ref.update({data:updates});await require('./member-sync').emit(tx,h,houseId,id,action==='updateTaskNote'?'taskNote':'taskStatus',taskId,existing.helperId);return {ok:true,activityTransition:{from:existing.status,to:status,at:transitionAt},task:{...existing,...updates,cloudSynced:true}};
 });
 if(['createTask','updateTask','updateTaskNote','updateTaskStatus'].includes(action)&&savedResult.task&&!savedResult.conflict){try{const translated=await require('./task-translation').enrichTasks({tasks:[savedResult.task],db,houseId,taskRef,optional,mine,id,budget:3,fields:action==='updateTaskNote'?['note','title']:action==='updateTaskStatus'?['reason','proposed','historicalCorrectionReason','title']:['title','note','reason','proposed','historicalCorrectionReason']});savedResult.task=translated[0];}catch(e){savedResult.task={...savedResult.task,translationStatus:'failed'};}}return savedResult;
}
module.exports={handleTasks};
