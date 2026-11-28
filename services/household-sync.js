(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.HouseholdSync=factory();})(typeof window!=='undefined'?window:this,function(){
const clone=x=>JSON.parse(JSON.stringify(x));
function apply(p,content,role){
 if(!p.db||!content)return;const house=p.db.householdId,c=clone(content);p.db.householdContent=p.db.householdContent||{};p.db.householdContent[house]=c;
 p.db.settings[house]={...p.db.settings[house],...(c.settings||{})};
 p.db.helperRest=p.db.helperRest||{};p.db.helperRest[house]=c.helperRest||{};
 if(c.version>0){p.db.customTypes=[...(p.db.customTypes||[]).filter(x=>x.householdId!==house),...(c.customTypes||[])];p.db.restProposals=[...(p.db.restProposals||[]).filter(x=>x.householdId!==house),...(c.restProposals||[])];}
 p.db.publishedHandbooks=p.db.publishedHandbooks||{};const previous=p.db.publishedHandbooks[house];p.db.publishedHandbooks[house]=c.handbook||[];if(role==='helper'&&c.version>0&&p.handbookKey&&JSON.stringify(previous)!==JSON.stringify(c.handbook||[]))wx.setStorageSync(p.handbookKey(),c.handbook||[]);
 if(role==='employer'&&c.version>0&&p.handbookKey)wx.setStorageSync(p.handbookKey(),c.handbook||[]);
}
function notify(p,h,role){
 const actor=role==='employer'?p.db.employerId:p.db.boundHelperId||p.db.helperId;if(!actor||(h.id||h._id)!==p.db.householdId)return;
 const key='member-sync-seen-'+actor+'-'+(h.id||h._id),stored=wx.getStorageSync(key),version=Number(h.syncVersion)||0;
 // Initial load establishes a baseline, and never replays old household activity.
 const fresh=typeof stored==='number'?(h.syncEvents||[]).filter(e=>e.seq>stored&&e.actorId!==actor):[];
 wx.setStorageSync(key,Math.max(typeof stored==='number'?stored:0,version));
 if(fresh.length){const zh=p.db.lang==='zh',helperChange=role==='employer'&&fresh.some(e=>!(h.owners||h.employers||[]).some(o=>o.id===e.actorId));wx.showToast({title:zh?(helperChange?'佣工更新已同步':'家庭更新已同步'):(helperChange?'Helper updates synced':'Household updates synced'),icon:'none'});}
 return fresh;
}
function install(p,role,call){
 p.applyHouseholdContent=function(c){apply(this,c,role);};p.notifyHouseholdUpdates=function(h){return notify(this,h,role);};
 const commit=async(p,patch)=>{const house=p.db.householdId,c=p.db.householdContent?.[house]||{};if(!c.version){const settings=p.db.settings[house]||{},initial={settings:Object.fromEntries(['quiet','from','to','restCustomized'].filter(k=>settings[k]!==undefined).map(k=>[k,settings[k]])),customTypes:(p.db.customTypes||[]).filter(x=>x.householdId===house),handbook:p.handbookSelection?Array.from(p.handbookSelection()):[]};patch={...initial,...patch,settings:{...initial.settings,...patch.settings}};}const r=await call('updateHouseholdContent',{householdId:house,expectedVersion:c.version||0,patch});if(p.db.householdId===house){apply(p,r.content,role);p.refresh();}return r;};
 const run=(p,fn)=>p.cloudRun?p.cloudRun(fn):fn().catch(e=>wx.showToast({title:e.message||'Could not save',icon:'none'}));
 if(role==='employer'){
  p.todayRowTap=function(e){};
  p.openTodayItem=function(e){return this.taskDetail(e);};
  for(const name of ['saveType','deleteCustomType','toggleHandbookRule','toggleHandbookCategory']){const old=p[name];if(!old)continue;p[name]=function(){const args=arguments;return run(this,async()=>{const house=this.db.householdId,before=clone(this.db.customTypes||[]),book=this.handbookKey?wx.getStorageSync(this.handbookKey()):[],beforeKey=this.handbookKey?.();try{await old.apply(this,args);if(house!==this.db.householdId)return;const types=name==='saveType'||name==='deleteCustomType',patch=types?{customTypes:this.db.customTypes.filter(x=>x.householdId===house)}:{handbook:Array.from(this.handbookSelection())};if(JSON.stringify(types?before.filter(x=>x.householdId===house):book)!==JSON.stringify(types?patch.customTypes:patch.handbook))await commit(this,patch);}catch(e){if(house===this.db.householdId){this.db.customTypes=before;if(beforeKey)wx.setStorageSync(beforeKey,book||[]);this.refresh();this.refreshHandbook?.();}throw e;}});};}
  p.clearHandbookSelection=function(){const zh=this.db.lang==='zh';wx.showModal({title:zh?'清空已选规则？':'Clear selected rules?',confirmText:zh?'清空':'Clear',cancelText:zh?'取消':'Cancel',success:r=>{if(r.confirm)run(this,()=>commit(this,{handbook:[]}));}});};
  const setting=p.setting;p.setting=function(e){const k=e.currentTarget.dataset.key;if(!['quiet','from','to','restCustomized'].includes(k))return setting?.call(this,e);return run(this,()=>commit(this,{settings:{[k]:e.detail.value}}));};
  p.agree=function(){const task=this.data.detailTask;if(!task)return;return run(this,async()=>{const r=await call('agreeTask',{taskId:task.id}),x=this.db.tasks.find(x=>x.id===task.id&&x.householdId===this.db.householdId);if(x)Object.assign(x,r.task);if(r.follow&&!this.db.tasks.some(x=>x.id===r.follow.id&&x.householdId===r.follow.householdId))this.db.tasks.push(r.follow);this.setData({detailTask:this.taskDisplay(r.task)});this.refresh();});};
  p.saveReply=function(){const text=String(this.data.replyText||'').trim(),task=this.data.detailTask;if(!text||!task)return;return run(this,async()=>{const r=await call('replyTask',{taskId:task.id,text}),x=this.db.tasks.find(x=>x.id===task.id&&x.householdId===this.db.householdId);if(x)Object.assign(x,r.task);this.setData({replyText:'',detailTask:this.taskDisplay(r.task)});this.refresh();});};
 }else{
 }
 return p;
}
return {apply,notify,install};
});
