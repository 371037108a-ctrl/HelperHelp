(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.LoadingTips=factory();})(typeof window!=='undefined'?window:this,function(){
'use strict';
const initial={zh:['看看今天有没有什么新的事项需要同步','Checking for new things to sync today'],en:['Checking for new things to sync today','看看今天有没有什么新的事项需要同步']};
const common=[
 {id:'bilingual',zh:['双语待办，自动翻译，减少来回切换语言','今日 → 点击待办'],en:['To-dos translate automatically, so you can switch languages less','Today → Tap a to-do']},
 {id:'review',zh:['回看每天的工作进度，完成和未完成都有记录','历史 → 选择日期 → 当日工作'],en:['Review daily progress, with completed and unfinished work recorded','History → Choose a date → Today’s tasks']}
];
const employer=[
 {id:'handbook',zh:['入屋手册，全面了解佣工管理细节，选出适合你家的约定','我的 → 香港佣工僱傭攻略 → 入屋手册'],en:['Explore the home handbook and choose arrangements that suit your household','Me → Hong Kong helper guide → Home handbook']},
 {id:'recurring',zh:['定期待办管理，重复性工作一次录入，按设定重复安排','我的 → 定期待办管理'],en:['Enter recurring work once and repeat it on your chosen schedule','Me → Recurring to-dos']},
 common[0],
 {id:'spending',zh:['花费分类汇总，展开分类就能追溯每笔明细','我的 → 花费汇总'],en:['See spending by category and expand each category for details','Me → Expense summary']},common[1]
];
const helper=[
 {id:'note',zh:['点击待办下方添加说明，已添加的说明也能修改或删除','今日 → 待办 → 添加说明'],en:['Add a note to a to-do; tap a saved note to edit or delete it','Today → To-do → Add note']},
 {id:'expense',zh:['花费记在对应待办下，其他花费从页面底部添加','今日 → 添加花费 / 添加其他花费'],en:['Record spending under its to-do, or add other expenses at the bottom','Today → Add expense / Add other expense']},...common
];
function cards(role){return role==='employer'?employer:role==='helper'?helper:common;}
function copy(role,index,lang){const row=index<0?initial:cards(role)[index%cards(role).length];return row[lang==='en'?'en':'zh'];}
function create(page,options={}){
 const schedule=options.setTimeout||setTimeout,cancel=options.clearTimeout||clearTimeout,raw=options.write||((patch)=>page.setData(patch));
 let active=false,index=-1,turn=0,timer=null,fade=null;
 const clear=()=>{if(timer!==null)cancel(timer);if(fade!==null)cancel(fade);timer=fade=null;};
 const publish=()=>{const row=copy(options.role,index,page.data.lang);raw({loadingTipTitle:row[0],loadingTipSubtitle:row[1],loadingTipPhase:'visible',loadingTipIndex:index});};
 function next(){const token=turn;raw({loadingTipPhase:'leaving'});fade=schedule(()=>{fade=null;if(!active||token!==turn)return;index=(index+1)%cards(options.role).length;publish();timer=schedule(next,5000);},180);}
 return {sync(visible){if(!visible){if(active){active=false;turn++;clear();index=-1;}return;}if(active){const row=copy(options.role,index,page.data.lang);if(page.data.loadingTipTitle!==row[0])publish();return;}active=true;turn++;index=-1;publish();timer=schedule(next,3200);},stop(){active=false;turn++;clear();index=-1;},get active(){return active;}};
}
function wrap(page,options={}){
 if(page._loadingTipsWrapped)return page;page._loadingTipsWrapped=true;
 const load=page.onLoad,show=page.onShow,hide=page.onHide,unload=page.onUnload;
 function ensure(target){if(target._loadingTipsController)return target._loadingTipsController;const raw=target.setData;let hidden=false;
 const controller=create(target,{...options,write:patch=>raw.call(target,patch)});
 const visible=()=>!hidden&&(options.entry?!!target.data.resolving:!!target.data.cloudLoading&&!target.data.cloudErrorText);
 target.setData=function(patch,cb){const result=raw.call(this,patch,cb);controller.sync(visible());return result;};
 controller.hide=()=>{hidden=true;controller.stop();};controller.show=()=>{hidden=false;controller.sync(visible());};target._loadingTipsController=controller;controller.sync(visible());return controller;}
 page.onLoad=function(){ensure(this);return load&&load.apply(this,arguments);};
 page.onShow=function(){ensure(this).show();return show&&show.apply(this,arguments);};
 page.onHide=function(){this._loadingTipsController?.hide();return hide&&hide.apply(this,arguments);};
 page.onUnload=function(){this._loadingTipsController?.hide();return unload&&unload.apply(this,arguments);};
 page.startLoadingTips=function(){ensure(this).show();};
 return page;
}
return {wrap,create,copy,cards};
});
