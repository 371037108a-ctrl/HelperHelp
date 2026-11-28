const Language=require('./task-language');
const ShareCard=require('./cleaning-share-card');
const previewItems=require('./cleaning-preview-items');
const periods=['daily','weekly'];
const hasChinese=text=>/[\u3400-\u9fff]/.test(text);
const labels={
 daily:['每日','Daily','今日完成'],weekly:['每週','Weekly','本週完成'],
 monthly:['每月','Monthly','本月完成'],yearly:['每年','Yearly','本年完成']
};
function install(page,role,call){
 const owner=role==='employer';
 function message(p,error){
  const raw=error.message||'',zh=p.data.lang==='zh';
  if(/Unsupported pairing action/.test(raw))return zh?'清潔清單服務尚未更新。':'The cleaning checklist service has not been updated yet.';
  if(/collection not exist|database_collection_not_exist|Db or Table not exist|502005/i.test(raw))return zh?'清潔清單尚未完成設定。':'The cleaning checklist is not set up yet.';
  return raw||(zh?'暫時無法載入清潔清單。':'Could not load the cleaning checklist.');
 }
 Object.assign(page.data,{cleaningOwner:owner,cleaningOpen:false,cleaningPeriod:'daily',cleaningDone:0,cleaningTotal:0,cleaningTabs:periods.map(id=>({id,zh:labels[id][0],en:labels[id][1]}))});
 function scope(p){
  const house=p.db?.householdId,helper=owner?p.db?.helperId:p.db?.boundHelperId;
  return p.cloudVerified&&house&&helper?{householdId:house,helperId:helper}:null;
 }
 function same(p,target){
  const now=scope(p);
  return now?.householdId===target.householdId&&now?.helperId===target.helperId;
 }
 const key=(p,target)=>'cleaning-seen-'+p.db.employerId+'-'+target.householdId+'-'+target.helperId;
 const noticeId=notice=>notice.changedAt+':'+(notice.report?.due||0);
 function apply(p,r,target,period,replace){
  if(!same(p,target))return;
  const seenKey=key(p,target),seen=wx.getStorageSync(seenKey)||{};
  const notices=r.notices.filter(n=>periods.includes(n.period)&&seen[n.id]!==noticeId(n));
  const isVisible=replace&&p.data.cleaningOpen&&p.data.cleaningPeriod===period;
  const openedNotices=isVisible?notices.filter(n=>n.period===period):[];
  if(openedNotices.length){
   for(const notice of openedNotices)seen[notice.id]=noticeId(notice);
   wx.setStorageSync(seenKey,Object.fromEntries(Object.entries(seen).slice(-64)));
  }
  const patch={cleaningDone:r.daily.completed,cleaningTotal:r.daily.total,cleaningUnread:notices.some(n=>seen[n.id]!==noticeId(n))};
  if(isVisible){
   const c=r.checklist;
   const items=owner?c.items.slice().sort((a,b)=>Number(!!b.assigned)-Number(!!a.assigned)):c.items;
   patch.cleaningChecklist={...c,completionLabel:labels[period][2],canAssign:period==='daily'||!!c.rule,
    items};
  }
  p.setData(patch);
  announce(p,target,notices);
 }
 function announce(p,target,notices){
  if(!owner)return;
  const k=key(p,target)+'-announced',announced=wx.getStorageSync(k)||{};
  const unread=notices.filter(n=>n.report&&periods.includes(n.report.period)&&!announced[n.id]);
  const fresh=unread.find(n=>n.report.period==='weekly')||unread[0];
  if(!fresh)return;
  announced[fresh.id]=true;wx.setStorageSync(k,Object.fromEntries(Object.entries(announced).slice(-64)));
  const report=fresh.report,zh=p.data.lang==='zh',period=labels[report.period][zh?0:1];
  wx.showToast({title:zh?period+'清潔 '+report.completed+'/'+report.total+' 項完成':period+' cleaning: '+report.completed+'/'+report.total+' done',icon:'none'});
 }
 async function load(p,period,replace){
  const target=scope(p);if(!target)return;
  const revision=p._cleaningMutation||0,r=await call('getCleaningChecklist',{...target,period});
  if(revision!==(p._cleaningMutation||0)||p.data.cleaningBusy)return;
  apply(p,r,target,period,replace);
 }
 const refresh=page.refresh;
 page.refresh=function(){
  const result=refresh.apply(this,arguments),target=scope(this);
  const cache=target?target.householdId+'|'+target.helperId:'';
  if(cache!==this._cleaningScope){
   this._cleaningScope=cache;this._cleaningLastRead=0;
   if(this.data.cleaningOpen||this.data.cleaningTotal||this.data.cleaningUnread)this.setData({cleaningOpen:false,cleaningChecklist:null,cleaningDone:0,cleaningTotal:0,cleaningUnread:false,cleaningShare:null});
  }
  if(this.data.route==='today')this.refreshCleaningProgress();
  return result;
 };
 page.refreshCleaningProgress=function(atDeadline=false){
  const target=scope(this);
  if(!target||this._viewVisible===false||this._cleaningPoll||(!atDeadline&&Date.now()-(this._cleaningLastRead||0)<=20000))return this._cleaningPoll;
  this._cleaningLastRead=Date.now();
  const open=this.data.cleaningOpen,period=atDeadline?'weekly':(open?this.data.cleaningPeriod:'daily');
  const targets=[target];
  if(owner){
   const others=(this.data.helpers||[]).filter(member=>member.id!==target.helperId);
   if(atDeadline)targets.push(...others.map(member=>({...target,helperId:member.id})));
   else if(others.length){
    const member=others[(this._cleaningOtherIndex||0)%others.length];
    this._cleaningOtherIndex=(this._cleaningOtherIndex||0)+1;
    targets.push({...target,helperId:member.id});
   }
  }
  this._cleaningPoll=Promise.allSettled(targets.map(item=>item===target?load(this,period,open):call('getCleaningChecklist',{...item,period:atDeadline?'weekly':'daily'}).then(r=>{
   if(!same(this,target))return;
   const seen=wx.getStorageSync(key(this,item))||{};
   announce(this,item,r.notices.filter(n=>seen[n.id]!==noticeId(n)));
  }))).finally(()=>{this._cleaningPoll=null;});
  return this._cleaningPoll;
 };
 page.openCleaningChecklist=function(){
  if(!scope(this)&&!owner)return;
  this.setData({cleaningOpen:true,cleaningPeriod:'daily',cleaningChecklist:null,cleaningError:'',cleaningShare:null,cleaningEditor:''});
  return this.selectCleaningPeriod({currentTarget:{dataset:{period:'daily'}}});
 };
 page.closeCleaningChecklist=function(){this.setData({cleaningOpen:false,cleaningShare:null,cleaningEditor:''});};
 page.selectCleaningPeriod=async function(e){
  const period=e.currentTarget.dataset.period;
  if(!periods.includes(period)||this.data.cleaningBusy)return;
  this.setData({cleaningPeriod:period,cleaningChecklist:null,cleaningError:'',cleaningShare:null,cleaningEditor:''});
  if(owner&&!this.data.helpers?.length){
   this.setData({cleaningChecklist:{preview:true,items:previewItems[period]}});
   return;
  }
  try{await load(this,period,true);}catch(error){if(this.data.cleaningPeriod===period)this.setData({cleaningError:message(this,error)});}
 };
 function confirmCleaningRemoval(lang){
  const zh=lang==='zh';
  return new Promise(resolve=>{
   wx.showModal({
    title:zh?'佣工已完成此項目':'Helper has completed this item',
    content:zh?'取消安排後，佣工端會移除此項目，完成狀態也會清除。確定要取消嗎？':'Removing this item takes it off the helper’s list and clears its completion status.',
    confirmText:zh?'取消安排':'Remove',cancelText:zh?'保留項目':'Keep',confirmColor:'#214a37',
    success:result=>resolve(result.confirm),fail:()=>resolve(false),
   });
  });
 }
 page.changeCleaning=async function(data){
  const target=scope(this),period=this.data.cleaningPeriod;if(!target||!this.data.cleaningChecklist||this.data.cleaningBusy)return;
  this._cleaningMutation=(this._cleaningMutation||0)+1;
  this.setData({cleaningBusy:true,cleaningError:''});
  try{
   const request={...target,period,...data};
   const isCurrent=()=>same(this,target)&&this.data.cleaningOpen&&this.data.cleaningPeriod===period&&this.data.cleaningChecklist?.id===request.cycle;
   let r=await call('updateCleaningChecklist',request);
   for(let retry=0;r.removalConfirmation&&retry<2;retry++){
    if(!isCurrent())return;
    apply(this,r,target,period,true);
    if(!await confirmCleaningRemoval(this.data.lang)||!isCurrent())return;
    r=await call('updateCleaningChecklist',{...request,confirmedCompletionAt:r.removalConfirmation.completedAt});
   }
   if(r.removalConfirmation)throw Error(this.data.lang==='zh'?'完成狀態已更新，請再試一次。':'Completion status changed. Please try again.');
   if(same(this,target)){
    if(data.change==='add')this.setData({cleaningEditor:''});
    apply(this,r,target,period,true);
   }
  }catch(error){if(same(this,target))this.setData(data.change==='add'?{cleaningItemProblem:message(this,error)}:{cleaningError:message(this,error)});}
  finally{this._cleaningMutation++;this.setData({cleaningBusy:false});}
 };
 page.toggleCleaningItem=function(e){
  if(owner&&this.data.cleaningChecklist?.preview){
   const zh=this.data.lang==='zh';
   wx.showModal({
    title:zh?'先邀請佣工加入家庭':'Invite a helper first',
    content:zh?'佣工加入後，即可分配清潔工作。':'Once your helper joins, you can assign cleaning tasks.',
    confirmText:zh?'邀請佣工':'Invite',
    cancelText:zh?'取消':'Cancel',
    confirmColor:'#258b59',
    success:result=>{
     if(!result.confirm)return;
     this.closeCleaningChecklist();
     this.openHeaderHelperInvite();
    }
   });
   return;
  }
  const item=this.data.cleaningChecklist?.items.find(x=>x.id===e.currentTarget.dataset.id);
  if(!item)return;
  return this.changeCleaning({change:owner?'assign':'toggleDone',itemId:item.id,checked:owner?!item.assigned:!item.done,cycle:this.data.cleaningChecklist.id});
 };
 function cancelTranslation(p){
  clearTimeout(p._cleaningTranslationTimer);
  p._cleaningTranslationId=(p._cleaningTranslationId||0)+1;
 }
 page.editCleaningItem=function(){
  if(!owner||this.data.cleaningBusy||!this.data.cleaningChecklist?.canAssign)return;
  cancelTranslation(this);
  this.setData({cleaningEditor:'item',cleaningFocusedInput:'',cleaningItemDraft:'',cleaningItemTranslation:'',cleaningItemTranslating:false,cleaningItemProblem:''});
 };
 page.closeCleaningEditor=function(){
  if(this.data.cleaningBusy)return;
  cancelTranslation(this);
  this.setData({cleaningEditor:''});
 };
 page.focusCleaningItemInput=function(e){
  this.setData({cleaningFocusedInput:e.currentTarget.dataset.field});
 };
 page.blurCleaningItemInput=function(e){
  if(this.data.cleaningFocusedInput===e.currentTarget.dataset.field)this.setData({cleaningFocusedInput:''});
 };
 page.inputCleaningItem=function(e){
  cancelTranslation(this);
  const draft=e.detail.value,text=draft.trim(),revision=this._cleaningTranslationId,target=scope(this);
  const sourceZh=hasChinese(text),valid=sourceZh||/[A-Za-z]/.test(text);
  const seeded=Language.fields({title:text});
  const translated=valid?(sourceZh?seeded.titleEn:seeded.titleZh):'';
  const needsTranslation=valid&&!translated&&!!target;
  this.setData({cleaningItemDraft:draft,cleaningItemSourceZh:sourceZh,cleaningItemTranslation:translated,cleaningItemTranslating:needsTranslation,cleaningItemProblem:''});
  if(!needsTranslation)return;
  this._cleaningTranslationTimer=setTimeout(async ()=>{
   const isCurrent=()=>revision===this._cleaningTranslationId&&this.data.cleaningEditor==='item'&&same(this,target);
   if(!isCurrent())return;
   let translation='';
   try{
    const r=await call('translateContent',{text});
    translation=Language.cleanTranslation(sourceZh?r.translation?.titleEn:r.translation?.titleZh);
   }catch(error){}
   if(!isCurrent())return;
   const valid=sourceZh?/[A-Za-z]/.test(translation)&&translation.length<=90:hasChinese(translation)&&translation.length<=60;
   const zh=this.data.lang==='zh';
   this.setData({cleaningItemTranslation:valid?translation:'',cleaningItemTranslating:false,cleaningItemProblem:valid?'':zh?'暫時無法翻譯，請手動填寫。':'Could not translate. Enter the translation manually.'});
  },380);
 };
 page.inputCleaningTranslation=function(e){
  cancelTranslation(this);
  this.setData({cleaningItemTranslation:e.detail.value,cleaningItemTranslating:false,cleaningItemProblem:''});
 };
 page.saveCleaningItem=function(){
  if(this.data.cleaningEditor!=='item'||this.data.cleaningBusy||this.data.cleaningItemTranslating)return;
  const {cleaningItemDraft,cleaningItemTranslation,cleaningItemSourceZh,lang}=this.data;
  const title=cleaningItemDraft.trim(),translated=cleaningItemTranslation.trim();
  const name=cleaningItemSourceZh?title:translated,english=cleaningItemSourceZh?translated:title;
  if(!hasChinese(name)||!/[A-Za-z]/.test(english)||name.length>60||english.length>90){
   this.setData({cleaningItemProblem:lang==='zh'?'請填寫中文（最多 60 字）和英文（最多 90 字）。':'Enter Chinese (up to 60 characters) and English (up to 90 characters).'});
   return;
  }
  return this.changeCleaning({change:'add',name,english});
 };
 page.prepareCleaningShare=async function(){
  const target=scope(this);if(!target||!owner||this.data.cleaningBusy||!this.data.cleaningTotal)return;
  this.setData({cleaningBusy:true,cleaningError:''});
  try{
   const r=await call('createCleaningShare',{...target,period:'daily'});
   const card=ShareCard.content(r.report);
   let imageUrl='';
   try{imageUrl=await ShareCard.cover(card,r.report.start);}catch(error){}
   if(same(this,target)&&this.data.cleaningOpen){
    this.setData({cleaningShare:{...card,date:r.report.start,imageUrl,titleText:ShareCard.previewTitle(card),token:r.token,house:target.householdId}});
   }
  }catch(error){if(same(this,target))this.setData({cleaningError:error.message});}
  finally{this.setData({cleaningBusy:false});}
 };
 page.closeCleaningShare=function(){this.setData({cleaningShare:null});};
 const share=page.onShareAppMessage;
 page.onShareAppMessage=function(event){
  const card=this.data.cleaningShare;
  if(event?.from==='button'&&event.target?.dataset?.cleaningShare&&card){
   return {title:card.titleText,path:'/pages/cleaning-shared/index?house='+encodeURIComponent(card.house)+'&token='+card.token,...(card.imageUrl?{imageUrl:card.imageUrl}:{})};
  }
  return share?.apply(this,arguments);
 };
 return page;
}
module.exports={install};
