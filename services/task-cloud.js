function wrap(page,role,call){
 const publish=page.publish;
 page.loadCloudTasks=async function(){if(!this.cloudVerified)return;this.db.tasks=this.db.tasks||[];const house=this.db.householdId,epoch=this._connectionEpoch||0;
  if(role==='employer'){
const helpers=new Set((this.db.households.find(h=>h.id===house)?.helpers||[]).map(h=>h.id));const local=this.db.tasks.filter(t=>t.householdId===house&&!t.cloudSynced&&!t.deletedAt&&helpers.has(t.helperId)).sort((a,b)=>Number(!!a.rootId)-Number(!!b.rootId));for(const task of local){if(epoch!==(this._connectionEpoch||0)||house!==this.db.householdId)return;const result=await call('createTask',{task,importLegacy:true});if(!result.skipped)Object.assign(task,result.task,{cloudSynced:true});}}
  const language=this.db.lang;const result=await call('listTasks',{language,dates:[this.day||this.data.today,this.data.selectedDate].filter(Boolean)});if(epoch!==(this._connectionEpoch||0)||house!==this.db.householdId||language!==this.db.lang)return;this.db.tasks=[...this.db.tasks.filter(t=>t.householdId!==house),...this.scopeCloudRecords(result.tasks,'task')];wx.setStorageSync('home-work-unified-v1',this.db);const opened=this.data.detailTask;if(opened&&this.data.sheet==='task'){const live=this.db.tasks.find(x=>x.householdId===house&&x.id===opened.id&&!x.deletedAt);this.setData(live?{detailTask:this.taskDisplay(live)}:{detailTask:null,sheet:''});}this.refresh();
 };
 const selectDay=page.selectDay;
 if(selectDay)page.selectDay=function(e){
  const previous=this.data.selectedDate;
  const result=selectDay.call(this,e);
  if(this.cloudVerified&&this.data.selectedDate!==previous){
   this.loadCloudTasks().catch(error=>this.cloudError(error));
  }
  return result;
 };
 if(role==='employer'){
  page.resetRoutineTasks=function(){
   const house=this.db.householdId,zh=this.db.lang==='zh';
   wx.showModal({title:zh?'重置所有定期待辦？':'Reset recurring to-dos?',content:zh?'所有定期待辦（包含已確認及未確認的待辦）重置後都會消失。是否確認？':'All confirmed and unconfirmed recurring to-dos will disappear from this schedule. Continue?',success:r=>{
    if(!r.confirm||this.db.householdId!==house)return;
    this.cloudRun(async()=>{
     if(this.cloudVerified){
      const result=await call('resetRecurringTasks',{});
      if(!result?.ok)throw Error(result?.message||(zh?'未能重置定期待辦':'Could not reset recurring to-dos'));
     }else if(this.data.routines?.length){
      throw Error(zh?'請先連接家庭後再重置':'Connect to the household before resetting');
     }
     for(const group of ['work','rest'])this.setRoutineDraft(null,this.routineDraftKey(group,house));
     if(this.db.householdId!==house)return;
     this.db.tasks=(this.db.tasks||[]).map(task=>task.householdId===house&&!task.rootId&&task.repeat!=='Just today'?{...task,recurrenceCancelled:true}:task);
     this.setData({routineComposer:false,routineTemplate:null});
     this.selectRoutineScope({currentTarget:{dataset:{scope:'work'}}});
     if(this.cloudVerified)await this.loadCloudTasks();
    });
   }});
  };
  page.saveRoutineTemplate=function(){
   const draft=this.data.routineTemplate,house=this.db.householdId,helper=this.data.helpers.find(x=>x.id===this.db.helperId)||this.data.helpers[0];
   if(!draft?.items.length||draft.house!==house)return;
   if(!helper){this.inviteFromToday();return;}
   const zh=this.db.lang==='zh';
   wx.showModal({title:zh?'確認這些定期待辦？':'Confirm these recurring to-dos?',content:zh?'共 '+draft.items.length+' 項工作':' '+draft.items.length+' to-dos',success:r=>{if(r.confirm&&this.db.householdId===house&&this.data.routineTemplate?.batchId===draft.batchId)this.cloudRun(async()=>{await call('saveRecurringTemplate',{...draft,helperId:helper.id});this.setRoutineDraft(null,this.routineDraftKey(draft.group,house));await this.loadCloudTasks();});}});
  };
  page.restoreRoutineWork=function(event){
   const taskId=event.currentTarget.dataset.id,day=this.routineDays()[0];
   return this.cloudRun(async()=>{await call('setRecurringException',{taskId,day,restore:true});await this.loadCloudTasks();});
  };
  page.deleteConfirmedRoutine=function(task,day){
   const house=this.db.householdId,zh=this.db.lang==='zh',one=Number.isInteger(day);
   wx.showModal({title:zh?'刪除此待辦？':'Delete this to-do?',content:one?(zh?'只影響選定星期。':'Only the selected day is affected.'):(zh?'會停止整個定期安排。':'This stops the entire recurring schedule.'),success:r=>{
    if(!r.confirm||this.db.householdId!==house)return;
    this.cloudRun(async()=>{if(one)await call('setRecurringException',{taskId:task.id,day,skip:true});else await call('deleteTask',{taskId:task.id});await this.loadCloudTasks();});
   }});
  };
  page.removeRoutineWork=function(event){
   const taskId=event.currentTarget.dataset.id,day=this.routineDays()[0];
   wx.showModal({title:this.db.lang==='zh'?'略過這一天的工作？':'Skip this day?',success:r=>{if(r.confirm)this.cloudRun(async()=>{await call('setRecurringException',{taskId,day,skip:true});await this.loadCloudTasks();});}});
  };
  function confirmSavedNote(page,task,expected){
   if(typeof expected!=='string')return;
   const saved=task.employerNotes?.find(note=>note.authorId===page.db.employerId)?.text||'';
   if(saved===expected.trim())return;
   const zh=page.db.lang==='zh';
   wx.showModal({title:zh?'備註未同步':'Note not synced',content:zh?'待辦已儲存，但雲端沒有回傳這次備註。請更新後再開啟待辦補填。':'The to-do was saved, but the server did not confirm the note. Update the app before editing the note again.',showCancel:false});
  }
page.translateCustomType=async function(name){return (await call('translateContent',{text:name})).translation;};
page.requestTaskTimeChange=function(task,time){return this.cloudRun(async()=>{let result=await call('rescheduleTask',{taskId:task.id,time,expectedTime:task.time});for(let retry=0;result.conflict&&retry<3;retry++){if(!await this.confirmTimeOverlap(result.conflicts))return;result=await call('rescheduleTask',{taskId:task.id,time,expectedTime:task.time,conflictToken:result.conflictToken});}if(result.conflict)throw Error('时间安排已变化，请重新选择。');Object.assign(task,result.task);await this.loadCloudTasks();});};
  page.publish=function(){this.flushComposerNote?.();if(this.data.routineComposer&&!this.data.editingTaskId)return this.stageRoutineWork();if(!this.data.editingTaskId&&!this.data.helpers.length)return this.inviteFromToday();if(this.data.editingTaskId)return publish.call(this);const f=this.data.form;if(!String(f.title||'').trim()||!this.data.helpers.some(h=>h.id===f.helperId))return publish.call(this);return this.cloudRun(async()=>{if(!this.cloudVerified)throw Error('请先连接家庭');const task={...f,id:'task-'+Date.now()+'-'+Math.random().toString(36).slice(2,10),householdId:this.db.householdId,date:this.day};let result=await call('createTask',{task:{...task,sourceLanguage:this.db.lang},checkTimeOverlap:true});for(let retry=0;result.conflict&&retry<3;retry++){if(!await this.confirmTimeOverlap(result.conflicts))return;result=await call('createTask',{task:{...task,sourceLanguage:this.db.lang},checkTimeOverlap:true,conflictToken:result.conflictToken});}if(result.conflict)throw Error('时间安排已变化，请重新确认。');if(this.data.routineComposer){this.setData({routineComposer:false});this.navigate('templates');await this.loadCloudTasks();confirmSavedNote(this,result.task,task.employerNote);return;}this._cloudPublishedTask=result.task;await publish.call(this);if(result.task.repeat!=='Just today')await this.loadCloudTasks();confirmSavedNote(this,result.task,task.employerNote);});};
  page.saveTaskEdit=function(){const original=this._editingTaskOriginal,house=this.db.householdId,form={...this.data.form};if(!original||original.householdId!==house||this.data.editingTaskHouse!==house)return;return this.cloudRun(async()=>{if(Number.isInteger(this.data.routineExceptionDay)){await call('setRecurringException',{taskId:original.id,day:this.data.routineExceptionDay,task:form});this.finishTaskEdit(original);await this.loadCloudTasks();return;}let result=await call('updateTask',{taskId:original.id,task:{...form,sourceLanguage:this.db.lang},expectedTask:original});for(let retry=0;result.conflict&&retry<3;retry++){if(!await this.confirmTimeOverlap(result.conflicts))return;if(house!==this.db.householdId||JSON.stringify(form)!==JSON.stringify(this.data.form))return;result=await call('updateTask',{taskId:original.id,task:{...form,sourceLanguage:this.db.lang},expectedTask:original,conflictToken:result.conflictToken});}if(result.conflict)throw Error('时间安排已变化，请重新确认。');if(house!==this.db.householdId)return;const local=this.db.tasks.find(t=>t.id===original.id&&t.householdId===house);if(local)Object.assign(local,result.task);this.finishTaskEdit(result.task);await this.loadCloudTasks();confirmSavedNote(this,result.task,form.employerNote);});};
  page.deleteTask=async function(){const task=this.data.detailTask;if(!task||this._cloudBusy)return;const house=this.db.householdId,zh=this.data.lang==='zh';const yes=await new Promise(resolve=>wx.showModal({title:zh?'刪除此待辦？':'Delete this to-do?',content:zh?'將從清單移除這一次待辦，相關花費保留。':'Remove this occurrence. Linked expenses are kept.',confirmText:zh?'刪除':'Delete',cancelText:zh?'取消':'Cancel',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(!yes||house!==this.db.householdId)return;return this.cloudRun(async()=>{await call('deleteTask',{taskId:task.id});this.setData({sheet:'',detailTask:null});await this.loadCloudTasks();});};
 }else{
  page.saveTaskNote=function(deleting){const task=this.own(this.data.noteTaskId),note=String(this.data.taskNoteDraft||'').trim();if(!task)return;if(!note&&!task.note){this.setData({error:this.tr('Enter a note first.','請先填寫說明。')});return;}return this.cloudRun(async()=>{const result=await call('updateTaskNote',{taskId:task.id,note,sourceLanguage:this.db?.lang});Object.assign(task,result.task);this.refresh();this.closeSheet();this.toast(deleting===true?'Note deleted':'Note saved',deleting===true?'說明已刪除':'說明已儲存');});};
  page.tapStatus=function(e){const task=this.own(e.currentTarget.dataset.id);if(!task)return;return this.cloudRun(async()=>{const result=await call('updateTaskStatus',{correctionReason:this._historyEditReason||'',expectedStatus:this._historyExpectedStatus||task.status,taskId:task.id,status:task.status==='done'?'pending':'done'});Object.assign(task,result.task);this.setData({animationTaskId:task.id});this.refresh();});};
  page.saveStatus=function(){const task=this.own(this.data.detail.id),status=this.data.draftStatus;if(!task||!['pending','done','explained'].includes(status))return;if(status==='explained'&&!this.data.reason.trim()){this.setData({error:this.tr('Please explain what prevented completion.','請填寫未完成原因。')});return;}return this.cloudRun(async()=>{const result=await call('updateTaskStatus',{correctionReason:this._historyEditReason||'',expectedStatus:this._historyExpectedStatus||task.status,taskId:task.id,status,reason:this.data.reason,proposed:this.data.delay});Object.assign(task,result.task);this.refresh();this.closeSheet();this.toast('Update saved','已儲存回報');});};
 }return page;
}
module.exports={wrap};
