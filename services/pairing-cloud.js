const HouseholdOrder=require('./household-order');
function householdRecordScope(h){
 const members=new Map((h.helpers||[]).map(x=>[x.id,Number(x.joinedAt)||0]));
 const left=new Map();
 for(const e of h.pairingHistory||[]){
  const id=e.helperId||e.applicantId,at=Number(e.createdAt||e.at)||0;
  if(e.type==='join_approved'&&e.role==='helper'&&members.has(id))members.set(id,Math.max(at,members.get(id)));
  if(e.type==='helper_left'||e.type==='helper_unbound')left.set(id,Math.max(at,left.get(id)||0));
 }
 return record=>{
  if(!h||record.householdId!==h.id)return false;
  const at=record.assignedAt||record.createdAt;
  const created=typeof at==='number'?at:Date.parse(at||'')||0;
  return members.has(record.helperId)&&(!record.helperJoinedAt||record.helperJoinedAt===members.get(record.helperId))&&created>=(members.get(record.helperId)||0)&&
   (!left.has(record.helperId)||created>left.get(record.helperId)||created===left.get(record.helperId)&&members.get(record.helperId)===created);
 };
}
function scopedRows(rows,visible,kind){
 const allowed=rows.filter(visible);
 if(kind!=='task')return allowed;
 const byId=new Map(allowed.map(task=>[task.id,task]));
 return allowed.filter(task=>{
  const helperId=task.helperId,checked=new Set();
  while(task.rootId||task.deferredFrom){
   if(checked.has(task.id))return false;
   checked.add(task.id);
   task=byId.get(task.rootId||task.deferredFrom);
   if(!task||task.helperId!==helperId)return false;
  }
  return true;
 });
}
function filterHouseholdRecords(db,h){
 const visible=householdRecordScope(h);
 for(const key of ['tasks','expenses']){
  const rows=db[key]||[];
  db[key]=[...rows.filter(record=>record.householdId!==h.id),...scopedRows(rows,visible,key==='tasks'?'task':'expense')];
 }
}
const config=require('./cloud-config');const KEY='home-work-unified-v1';
async function call(action,data={}){if(!wx.cloud)throw Error('云开发不可用，请升级微信后重试。');const name=['getCleaningChecklist','updateCleaningChecklist','createCleaningShare','getCleaningShare'].includes(action)?'cleaning':'pairing';const res=await wx.cloud.callFunction({name,config:{env:config.env},data:{timezoneOffset:new Date().getTimezoneOffset(),action,householdId:wx.getStorageSync(KEY)?.householdId||'',...(action==='createOwner'&&wx.getStorageSync('helperhelp-partner-referral-ready')===true?{partnerReferral:true}:{}),...data}});const result=res.result;if(action==='createOwner'&&result?.ok)wx.removeStorageSync?.('helperhelp-partner-referral-ready');if(result?.code==='AUTH_REQUIRED')throw Error(result.message);if(!result||(!result.ok&&action!=='getMine')){const error=Error(result?.message||'云服务未就绪，请检查部署。');error.code=result?.code;throw error;}return result;}
function wrap(page,role){const original={onLoad:page.onLoad,onReady:page.onReady,onShow:page.onShow,onHide:page.onHide,onUnload:page.onUnload,hasJoined:page.hasJoinedHousehold};
page.cloudRole=role;
page.scopeCloudRecords=function(rows,kind){
 const h=this.db.households?.find(x=>x.id===this.db.householdId);
 if(!h||!this.cloudVerified)return [];
 const visible=householdRecordScope(h);
 return scopedRows(rows,record=>visible(record)&&(role!=='helper'||record.helperId===this.db.boundHelperId),kind);
};
page.cloudError=function(e){const detail=e.message||e.errMsg||'网络连接失败，请重试。',stage=this._cloudStage||'初始化';console.error('Family service failed at '+stage,detail);this.setData({cloudLoading:false,cloudErrorText:stage+'：'+detail});};
page.cloudRun=async function(job){if(this._cloudBusy)return;this._cloudBusy=true;this._connectionEpoch=(this._connectionEpoch||0)+1;this.setData({cloudActionBusy:true});try{return await job();}catch(e){wx.showToast({title:e.message||'操作失败，请重试',icon:'none'});}finally{this._cloudBusy=false;this.setData({cloudActionBusy:false});}};
page.applyCloudHouse=function(h,userId,verifiedRole){const prior=this.db._actorId||(verifiedRole==='helper'?this.db.boundHelperId:this.db.employerId);if(prior&&prior!==userId){this.sharingInvitation=false;this._memberArrival=null;this._memberReviewScope=null;this.setData({currentInvite:null,inviteFallbackCode:false,inviteShareOpen:false,memberArrivalOpen:false,memberDeparture:false,memberReviewOpen:false});this.db.tasks=[];this.db.expenses=[];this.db.restProposals=[];this.db.customTypes=[];this.db.householdContent={};}this.db._actorId=userId;const id=h.id||h._id;const owners=h.owners||[{id:h.ownerOpenId,name:h.ownerName||'Employer'}];if(this.db.householdId!==id){
  this.sharingInvitation=false;
  this.setData({currentInvite:null,inviteRole:'helper',inviteFallbackCode:false,inviteShareOpen:false});
 }this.db.householdId=id;const local={id,name:h.name,createdAt:HouseholdOrder.created(h),creatorId:h.creatorOpenId||h.ownerOpenId||'',role:'employer',employers:owners,helpers:h.helpers||[],pairingHistory:h.pairingHistory||[],helperPurgeQueue:h.helperPurgeQueue||[],lastHelperRemovalAt:h.lastHelperRemovalAt||0};const existing=(this.db.households||[]).find(x=>x.id===id);if(!local.createdAt&&existing?.createdAt)local.createdAt=existing.createdAt;const list=(this.db.households||[]).filter(x=>x.role==='employer');this.db.households=verifiedRole==='helper'?[local]:HouseholdOrder.sort(list.some(x=>x.id===id)?list.map(x=>x.id===id?local:x):[...list,local]);this.db.settings[id]=this.db.settings[id]||{quiet:true,from:'22:00',to:'07:00',notifications:true,expenseUpdates:true,dailyDigest:true,digestTime:'20:00'};if(typeof h.dailyDigestEnabled==='boolean')this.db.settings[id].dailyDigest=h.dailyDigestEnabled;if(/^([01]\d|2[0-3]):[0-5]\d$/.test(h.dailyReportTime||''))this.db.settings[id].digestTime=h.dailyReportTime;if(this.data.inviteFallbackCode&&this.data.currentInvite?.householdId===id&&this.data.currentInvite.code===h.pairCode)this.setData({currentInvite:{...this.data.currentInvite,expires:h.pairCodeExpiresAt||0,revoked:h.pairCodeStatus!=='active'}});this.cloudVerified=true;wx.setStorageSync('home-work-role',verifiedRole==='helper'?'helper':'employer');if(verifiedRole==='helper'){this.db.boundHelperId=userId;this.db.helperId=userId;this.db.helperName=(h.helpers||[]).find(x=>x.id===userId)?.name||'';}else{this.db.employerId=userId;this.db.employerName=owners.find(x=>x.id===userId)?.name||h.ownerName||'';if(!(h.helpers||[]).some(x=>x.id===this.db.helperId))this.db.helperId=h.helpers?.[0]?.id||'';}if(verifiedRole==='helper'){this.db.tasks=(this.db.tasks||[]).filter(x=>x.householdId===id&&x.helperId===userId);this.db.expenses=(this.db.expenses||[]).filter(x=>x.householdId===id&&x.helperId===userId);}else{const allowed=new Set(this.db.households.map(x=>x.id));this.db.tasks=(this.db.tasks||[]).filter(x=>allowed.has(x.householdId));this.db.expenses=(this.db.expenses||[]).filter(x=>allowed.has(x.householdId));}filterHouseholdRecords(this.db,local);this.applyHouseholdContent?.(h.sharedContent);wx.setStorageSync(KEY,this.db);this.refresh();};
page.loadCloudState=async function(){const epoch=this._connectionEpoch||0,wasConnected=role==='helper'&&(this.cloudVerified||!!this.db.boundHelperId);const ownerHouse=role==='employer'&&(this.db.households||[]).some(h=>h.id===this.db.householdId&&(h.creatorId===this.db.employerId||h.employers?.some(m=>m.id===this.db.employerId)));this._cloudStage='获取家庭';const requestedHouse=this.db.householdId,mine=await call('getMine',{householdId:requestedHouse});if(epoch!==(this._connectionEpoch||0)||requestedHouse!==this.db.householdId)return;if(ownerHouse&&(!mine.ok||mine.role!=='owner'||!mine.households?.some(h=>(h.id||h._id)===this.db.householdId))){this.resetEmployerConnection(mine.role==='owner'?mine.households||[]:[]);return;}if(mine.ok&&(mine.role==='owner'?'employer':'helper')===role){if(role==='employer'&&Array.isArray(mine.households))this.db.households=mine.households.map(h=>({id:h.id||h._id,name:h.name,createdAt:HouseholdOrder.created(h),creatorId:h.creatorOpenId||h.ownerOpenId||'',role:'employer',employers:h.owners||[{id:h.ownerOpenId,name:h.ownerName}],helpers:h.helpers||[]}));this.applyCloudHouse(mine.household,mine.userId,mine.role);if(role==='employer'&&mine.household.helperPurgeQueue?.length)await this.retryQueuedHelperCleanup(mine.household);this._cloudStage='同步花费';try{await this.loadCloudExpenses?.();}catch(error){console.warn('Expense refresh unavailable',error.message);}if(epoch!==(this._connectionEpoch||0))return;this._cloudStage='同步待办';try{await this.loadCloudTasks?.();}catch(error){console.warn('Task refresh unavailable',error.message);}if(epoch!==(this._connectionEpoch||0))return;if(role==='helper'&&this.data.route==='welcome')this.navigate('today');if(role==='employer'){this._cloudStage='获取加入申请';const house=this.db.householdId,requests=await call('listRequests',{householdId:house});
 if(epoch!==(this._connectionEpoch||0)||this.db.householdId!==house)return;
 const scoped=requests.requests.filter(x=>x.householdId===house);
 const incoming=this.notifyJoinRequests(scoped,house);
 this.db.joinRequests=scoped.map(x=>({...x,id:x._id||x.id,role:x.role==='owner'?'employer':'helper'}));
 this.refresh();if(scoped.length){this.setData({connectionPromptOpen:false,journeyOpen:false});if(incoming&&!this.data.tourOpen&&!this.data.sheet&&['invite','connections'].includes(this.data.route))this.navigate('today');}this.maybeFirstTaskPrompt?.();}}else{if(wasConnected){this.resetHelperConnection({preserveInvite:true});wx.showToast({title:this.data.lang==='zh'?'僱傭關係已解除':'Relationship ended',icon:'none'});return;}this.cloudVerified=false;this.setData({cloudAccountRole:mine.ok?mine.role:''});this.db.households=[];this.db.householdId='';this.db.helperId='';this.db.boundHelperId='';wx.setStorageSync(KEY,this.db);this.refresh();}await this.checkCloudApproval();try{await this.refreshDailyBoard?.();}catch(error){console.warn('Daily board refresh unavailable',error.message);}if(mine.ok&&this.cloudVerified)this.notifyHouseholdUpdates?.(mine.household);this.restoreJoinUseGuide?.();this._cloudStage='';};
page.initializeCloud=async function(){this.setData({cloudLoading:true,cloudErrorText:''});try{await this.loadCloudState();if(this._cloudOptions?.inviteCode&&!this._inviteEntryHandled){this._inviteEntryHandled=true;this._incomingHelperInvite='';await this.openInvitation(this._cloudOptions.inviteCode,true);}this._cloudReady=true;
 // The first onShow can run before cloud initialization finishes.
 if(role==='employer')void this.loadManagementAccess?.();
 this.startConnectionPolling();this.setData({cloudLoading:false});this.scheduleDueReports();if(this._cloudOptions?.startRole==='1'&&!this._roleStartHandled){this._roleStartHandled=true;require('./household-left').startRole(this,role);}if(this._cloudOptions?.manageIdentity==='1'&&this.cloudVerified){this._cloudTourStarted=true;this.setData({tourOpen:false,journeyOpen:false,connectionPromptOpen:false});this.navigate('connections');}if(this._viewReady&&!this._cloudTourStarted&&!this.data.cloudPendingOpen&&!this.data.joinUseGuideOpen&&!this.data.memberArrivalOpen&&!this._incomingInviteActive&&!this._sharedArrival){this._cloudTourStarted=true;original.onReady?.call(this);}}catch(e){this.cloudError(e);if(this._cloudOptions?.inviteCode&&!this.data.inviteEntryOpen)await this.openInvitation(this._cloudOptions.inviteCode,true);}};
page.onLoad=function(options={}){this._cloudOptions=options;this._viewVisible=true;if(role==='employer'&&options.inviteCode)this.pendingEmployerInvite=true;if(role==='helper'&&options.inviteCode)this._incomingHelperInvite=String(options.inviteCode).trim().toUpperCase();this.cloudVerified=false;this._incomingInviteActive=!!options.inviteCode;original.onLoad?.call(this,{...options,inviteCode:undefined});this.measureHeader?.();this.initializeCloud();};
page.onReady=function(){this._viewReady=true;if(this._cloudReady&&!this._cloudTourStarted&&!this.data.cloudPendingOpen&&!this.data.joinUseGuideOpen&&!this.data.memberArrivalOpen&&!this._incomingInviteActive&&!this._sharedArrival){this._cloudTourStarted=true;original.onReady?.call(this);}};
page.onShow=async function(){this._viewVisible=true;if(!this._cloudReady)return;this._cleaningLastRead=0;try{await this.syncVisibleCloudState();if(this._restartHelperTour){this._restartHelperTour=false;original.onReady?.call(this);}else if(!this.data.cloudPendingOpen&&!this.data.joinUseGuideOpen&&!this.data.memberArrivalOpen&&!this._incomingInviteActive)original.onShow?.call(this);}catch(e){this.cloudError(e);}finally{this.startConnectionPolling();}};
page.onHide=function(){this._viewVisible=false;this.stopConnectionPolling();this.stopDueReports();original.onHide?.call(this);};
page.onUnload=function(){this._viewVisible=false;this.stopConnectionPolling();this.stopDueReports();original.onUnload?.call(this);};
page.waitingForCloudApproval=function(){return this._viewVisible!==false&&this.data.cloudPendingOpen&&this.data.cloudPendingStatus==="pending";};
page.startConnectionPolling=function(){
 this.stopConnectionPolling();
 if(!this.waitingForCloudApproval())return;
 this._connectionPoll=setInterval(async()=>{
  if(!this.waitingForCloudApproval()){this.stopConnectionPolling();return;}
  if(this._cloudBusy||this._connectionPollBusy||this._visibleSync)return;
  this._connectionPollBusy=true;
  try{
   await this.checkCloudApproval();
   if(this.cloudVerified&&!this.waitingForCloudApproval()&&this._viewVisible!==false)await this.syncVisibleCloudState();
  }catch(e){console.warn("Approval refresh unavailable",e.message);}
  finally{this._connectionPollBusy=false;if(!this.waitingForCloudApproval())this.stopConnectionPolling();}
 },5000);
 this._connectionPoll.unref?.();
};
page.stopConnectionPolling=function(){if(this._connectionPoll)clearInterval(this._connectionPoll);this._connectionPoll=null;};
page.syncVisibleCloudState=function(){
 if(!this._cloudReady||this._viewVisible===false||this._cloudBusy)return;
 const scope=this.db.householdId+"|"+(this._connectionEpoch||0);
 if(this._visibleSync?.scope===scope)return this._visibleSync.pending;
 const request={scope};
 this._visibleSync=request;
 request.pending=Promise.resolve().then(async()=>{
  if(this._viewVisible===false||this._cloudBusy)return;
  await this.loadCloudState();
  this.scheduleDueReports();
 }).finally(()=>{if(this._visibleSync===request)this._visibleSync=null;});
 return request.pending;
};
page.refreshOnPull=async function(){
 if(this.data.cloudPullRefreshing)return;
 if(!this._cloudReady||this._cloudBusy||this.data.sheet){this.setData({cloudPullRefreshing:false});return;}
 this.setData({cloudPullRefreshing:true});
 try{
  if(this._cleaningPoll)await this._cleaningPoll;
  this._cleaningLastRead=0;
  await this.syncVisibleCloudState();
  if(this.data.route==="today")await this.refreshCleaningProgress?.();
 }catch(e){wx.showToast({title:this.data.lang==="zh"?"刷新失敗，請重試":"Could not refresh. Try again.",icon:"none"});}
 finally{this.setData({cloudPullRefreshing:false});}
};
page.stopDueReports=function(){clearTimeout(this._dailyDueTimer);clearTimeout(this._weeklyDueTimer);};
page.scheduleDueReports=function(){
 this.stopDueReports();
 if(role!=="employer"||this._viewVisible===false||!this.cloudVerified||!this.dailyBoardHasHelpers?.())return;
 const house=this.db.householdId,settings=this.db.settings[house]||{},now=Date.now();
 const run=(delay,refresh)=>{
  const timer=setTimeout(()=>{if(this._viewVisible!==false&&this.db.householdId===house)Promise.resolve(refresh()).catch(e=>console.warn("Scheduled report unavailable",e.message));},delay);
  timer.unref?.();return timer;
 };
 const board=require("./daily-board-model");
 if(settings.dailyDigest!==false){
  const today=board.dueAt(board.clock(now).date,settings.digestTime);
  const next=new Date(now);next.setDate(next.getDate()+1);
  const daily=today>now?today:board.dueAt(board.clock(next.getTime()).date,settings.digestTime);
  this._dailyDueTimer=run(daily-now,()=>this.refreshDailyBoard());
 }
 const dayMs=86400000,hongKong=new Date(now+8*3600000);
 const sunday=Date.UTC(hongKong.getUTCFullYear(),hongKong.getUTCMonth(),hongKong.getUTCDate(),12)+(7-hongKong.getUTCDay())%7*dayMs;
 const weekly=sunday>now?sunday:sunday+7*dayMs;
 this._weeklyDueTimer=run(weekly-now,async()=>{
  await this._cleaningPoll;
  if(this._viewVisible!==false&&this.db.householdId===house)await this.refreshCleaningProgress?.(true);
 });
};
page.notifyJoinRequests=function(requests,house){
 if(role!=='employer'||!house||house!==this.db.householdId||!this.db.employerId)return 0;
 const key='join-notifications-seen-'+this.db.employerId+'-'+house;
 const old=wx.getStorageSync(key),legacy=wx.getStorageSync('join-notifications-seen-'+this.db.employerId);
 const seen=new Set(Array.isArray(old)?old:Array.isArray(legacy)?legacy:[]);
 const own=requests.filter(x=>x.householdId===house&&x.status==='pending'&&(x._id||x.id));
 const incoming=own.filter(x=>!seen.has(x._id||x.id));
 for(const request of own)seen.add(request._id||request.id);wx.setStorageSync(key,Array.from(seen).slice(-200));if(incoming.length)wx.showToast({title:this.data.lang==='zh'?'收到 '+incoming.length+' 個新的加入申請':incoming.length+' new join request'+(incoming.length>1?'s':''),icon:'none'});return incoming.length;};
page.confirmRelationshipChange=function(title,content){return new Promise(resolve=>wx.showModal({title,content,confirmText:this.data.lang==='zh'?'確認解除':'Unbind',cancelText:this.data.lang==='zh'?'取消':'Cancel',confirmColor:'#258b59',success:r=>resolve(!!r.confirm),fail:()=>resolve(false)}));};
page.checkCloudApproval=async function(){const pending=wx.getStorageSync('cloud-join-pending-'+role);if(!pending)return;const epoch=this._connectionEpoch||0,result=await call('requestStatus',pending);if(epoch!==(this._connectionEpoch||0))return;if(result.status==='withdrawn'){this.clearPendingApplication();return;}if(result.status==='unbound'){wx.setStorageSync('cloud-join-pending-'+role,'');if(role==='helper')this.resetHelperConnection({preserveInvite:true});return;}if(result.status==='approved'){wx.setStorageSync('cloud-join-pending-'+role,'');this.setData({cloudPendingOpen:false,pendingJoinStatus:'',employerJoinPending:false});this.applyCloudHouse(result.household,result.session.userId,result.session.role);this.db.onboarded=true;this._incomingInviteActive=false;this.navigate('today');this.announceInviteJoined(result.household.name,pending.requestId);if(role==='helper'&&!wx.getStorageSync('tour-helper-v5')){this._cloudTourStarted=true;original.onReady?.call(this);}}else{this.setData({cloudPendingOpen:true,cloudPendingStatus:result.status,pendingJoinStatus:result.status,cloudPendingFamily:pending.householdName,pendingFamilyFont:this.fitWaitName?this.fitWaitName(pending.householdName):28});}};
page.clearPendingApplication=function(){this.stopConnectionPolling();this._connectionEpoch=(this._connectionEpoch||0)+1;wx.setStorageSync('cloud-join-pending-'+role,'');wx.setStorageSync('pending-helper-join','');this._incomingHelperInvite='';this._incomingInviteActive=false;this.setData({cloudPendingOpen:false,cloudPendingStatus:'',pendingJoinStatus:'',pendingJoinFamily:'',cloudPendingFamily:'',sheet:'',code:'',connectionPromptOpen:false});if(role==='helper')this.navigate('welcome');};
page.withdrawJoinApplication=async function(){if(this._cloudBusy||this._withdrawConfirmOpen)return;const pending=wx.getStorageSync('cloud-join-pending-'+role);if(!pending)return;this._withdrawConfirmOpen=true;const confirmed=await new Promise(resolve=>wx.showModal({title:this.data.lang==='zh'?'退出等待並撤回申請？':'Withdraw your application?',content:this.data.lang==='zh'?'撤回後，可向雇主索取新邀請碼，重新申請加入家庭。':'You can ask your employer for a new invitation code and apply again.',confirmText:this.data.lang==='zh'?'撤回申請':'Withdraw',cancelText:this.data.lang==='zh'?'繼續等待':'Keep waiting',confirmColor:'#258b59',success:r=>resolve(!!r.confirm),fail:()=>resolve(false)}));this._withdrawConfirmOpen=false;if(!confirmed)return;return this.cloudRun(async()=>{const result=await call('withdrawRequest',{requestId:pending.requestId});if(result.status==='approved'){await this.checkCloudApproval();return;}if(!['withdrawn','rejected','unbound'].includes(result.status))throw Error('申请状态已变化，请刷新后重试。');this.clearPendingApplication();wx.showToast({title:this.data.lang==='zh'?'已撤回，可重新加入':'Withdrawn. You can apply again.',icon:'none'});});};
page.retryCloudApplication=function(){if(this.data.cloudPendingStatus!=='rejected')return;this.clearPendingApplication();};
page.finishDirectInvitation=async function(result){const joined=await call('requestStatus',{requestId:result.requestId});if(joined.status!=='approved'||!joined.household||!joined.session)throw Error(this.db.lang==='zh'?'加入状态尚未确认，请重试。':'Unable to confirm membership. Try again.');this._connectionEpoch=(this._connectionEpoch||0)+1;for(const key of ['cloud-join-pending-'+role,'invite-entry-pending-'+role,'pending-helper-join'])wx.setStorageSync(key,'');this._incomingInviteActive=false;this._incomingHelperInvite='';this.pendingEmployerInvite=false;this.applyCloudHouse(joined.household,joined.session.userId,joined.session.role);this.db.onboarded=true;wx.setStorageSync(KEY,this.db);this.setData({inviteEntryOpen:false,inviteEntryWaiting:false,cloudPendingOpen:false,pendingJoinStatus:'',employerJoinPending:false,sheet:'',cloudErrorText:'',cloudLoading:false,tourOpen:false,connectionPromptOpen:false});this._cloudReady=true;this._cloudTourStarted=true;this.navigate('today');this.startConnectionPolling();this.scheduleDueReports();};
page.submitCloudJoin=function(expected){return this.cloudRun(async()=>{const name=String((expected==='owner'?this.data.employerName:this.data.applicantName)||'').trim();if(!name)throw Error('请填写你的姓名。');const value=expected==='owner'?this._employerInviteCode:this.data.code;const result=await call(expected==='owner'?'joinOwner':'joinHelper',{pairCode:value,name});if(result.joined){await this.finishDirectInvitation(result);this.announceInviteJoined(result.householdName,result.requestId);return result;}if(!result.pending)throw Error('申请响应无效，请重试。');wx.setStorageSync('cloud-join-pending-'+role,{requestId:result.requestId,householdName:result.householdName});this.setData({sheet:'',cloudPendingOpen:true,cloudPendingStatus:'pending',cloudPendingFamily:result.householdName,pendingFamilyFont:this.fitWaitName?this.fitWaitName(result.householdName):28,pendingJoinStatus:'pending'});this.startConnectionPolling();});};
if(role==='employer'){
page.openHouseholds=function(){if(!(this.data.households?.length>1))return;this.setData({sheet:'households',headerHelperPicker:false});this.loadCloudState().catch(e=>wx.showToast({title:e.message,icon:'none'}));};
page.changeHousehold=function(e){const keepMe=this.data.route==='me';const target=e.currentTarget.dataset.id;if(!target)return;return this.cloudRun(async()=>{if(this.data.route==='add')this.drafts[this.db.householdId]={...this.data.form};const result=await call('getMine',{householdId:target});if(!result.ok||result.role!=='owner'||(result.household.id||result.household._id)!==target)throw Error('无法访问此家庭，请刷新后重试');this.applyCloudHouse(result.household,result.userId,'owner');this.setData({sheet:'',expanded:false,detailTask:null,detailExpense:null,customName:'',connectionPromptOpen:false,journeyOpen:false});this.navigate(keepMe?'me':'today');await this.loadCloudState();});};
page.viewFamilyManagement=async function(e){await this.changeHousehold(e);if(this.db.householdId===e.currentTarget.dataset.id)this.navigate('connections');};
page.digestTimeChange=function(e){const time=e.detail.value;if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return;return this.cloudRun(async()=>{const result=await call('setDailyReportTime',{time});this.applyCloudHouse(result.household,this.db.employerId,'owner');this.scheduleDueReports();});};
page.deleteCurrentHouse=async function(){if(!this.canInviteMembers()||this._cloudBusy)return;const house=this.db.householdId,name=this.db.households.find(h=>h.id===house)?.name||'',zh=this.db.lang==='zh';const ask=(title,content,confirmText)=>new Promise(resolve=>wx.showModal({title,content,confirmText,cancelText:zh?'取消':'Cancel',confirmColor:'#ba3b42',success:r=>resolve(!!r.confirm),fail:()=>resolve(false)}));if(!await ask(zh?'刪除此家庭？':'Delete this household?',name+'\n'+(zh?'所有成員將失去此家庭的使用權，佣工需要重新加入其他家庭。':'All members will lose access. Helpers will need a new invitation to another household.'),zh?'繼續':'Continue'))return;if(!await ask(zh?'最後確認刪除':'Confirm deletion',zh?'家庭將無法恢復。歷史關係記錄保留，其他家庭不受影響。曾建立家庭的帳號，即使刪除家庭後重新受邀，亦無法獲得新用戶推薦獎勵。':'This household cannot be restored. If you have previously created a household, deleting it and joining through a new invitation does not qualify you for the new-user referral reward. Relationship audit records are retained. Other households are unaffected.',zh?'刪除家庭':'Delete'))return;if(this.db.householdId!==house)return;return this.cloudRun(async()=>{await call('deleteHousehold',{householdId:house});this.db.households=this.db.households.filter(h=>h.id!==house);this.db.householdId=this.db.households[0]?.id||'';this.db.helperId='';wx.setStorageSync(KEY,this.db);this.setData({sheet:'',familySwitchHintOpen:false,dailyBoardOpen:false});await this.loadCloudState();this.navigate(this.db.householdId?'connections':'me');});};
page.createHouse=function(){return this.cloudRun(async()=>{const name=String(this.data.employerName||'').trim(),householdName=String(this.data.newHouseName||'').trim();if(!name||!householdName)throw Error('请填写家庭名称和雇主姓名。');const requestId=this._newHouseRequestId||(this._newHouseRequestId='create-'+Date.now()+'-'+Math.random().toString(36).slice(2,12));const result=await call('createOwner',{name,householdName,createNew:true,requestId});this._newHouseRequestId='';this.applyCloudHouse(result.household,result.session.userId,'owner');if(result.partnerTrialActivated)this.showPartnerTrial?.(result.partnerTrialActivated);const house=result.session.householdId;
 this.setData({sheet:'',route:'invite',inviteRole:'helper',currentInvite:null,inviteFallbackCode:false});this.showFamilySwitchHint?.();await prepareInvitation.call(this,false);});};
page.showFallbackInviteCode=function(){return this.cloudRun(async()=>{
 const house=this.db.householdId,inviteRole=this.data.inviteRole==='employer'?'employer':'helper';
 if(!house||!this.canInviteMembers(inviteRole))return;
 const current=this.data.currentInvite;
 const r=await call('generateCode',{householdId:house,targetRole:inviteRole==='employer'?'owner':'helper'});
 if(this.db.householdId!==house||this.data.inviteRole!==inviteRole||(r.household.id||r.household._id)!==house)return;
 const linkToken=current?.householdId===house&&current.targetRole===inviteRole?current.linkToken:undefined;
 this.setData({inviteFallbackCode:true,currentInvite:{householdId:house,targetRole:inviteRole,linkToken,code:r.household.pairCode,expires:r.household.pairCodeExpiresAt,clockOffset:r.household.pairCodeCreatedAt-Date.now()}});
});};
async function prepareInvitation(renew){
 const householdId=this.db.householdId,targetRole=this.data.inviteRole==='employer'?'employer':'helper';
 if(!householdId||!this.canInviteMembers(targetRole))return;
 const result=await call('generateInviteLink',{householdId,targetRole:targetRole==='employer'?'owner':'helper',renew:!!renew});
 if(this.db.householdId!==householdId||this.data.inviteRole!==targetRole||result.householdId!==householdId)return;
 this.setData({currentInvite:{householdId,targetRole,linkToken:result.token},inviteFallbackCode:false});
}
page.generateInvite=function(renew){return this.cloudRun(()=>prepareInvitation.call(this,renew));};
page.retryInviteLink=function(){return this.generateInvite(false);};
page.reviewEmployerInvite=async function(code){try{const r=await call('previewInvite',{code});if(r.role!=='owner')throw Error('这是佣工邀请码，请选择佣工身份。');this._employerInviteCode=code;this.pendingEmployerInvite=true;this.setData({sheet:'joinEmployer',joiningFamilyName:r.name,employerName:'',tourOpen:false,connectionPromptOpen:false});}catch(e){wx.showToast({title:e.message,icon:'none'});}};
page.acceptEmployerInvite=function(){return this.submitCloudJoin('owner');};
page.decideJoinRequest=function(e){return this.cloudRun(async()=>{const result=await call('reviewRequest',{householdId:this.db.householdId,requestId:e.currentTarget.dataset.id,decision:e.currentTarget.dataset.decision});await this.loadCloudState();wx.showToast({title:this.data.lang==='zh'?(result.alreadyProcessed?'其他雇主已處理':'申請已處理'):(result.alreadyProcessed?'Already handled':'Request handled'),icon:'none'});return result;});};
page.retryQueuedHelperCleanup=async function(h){
 const house=h.id||h._id,helperId=h.helperPurgeQueue[0];
 try{await call('retryHelperCleanup',{householdId:house,helperId});}catch(error){console.warn('Household record cleanup will retry',error.message);}
};
page.finishHelperRemoval=async function(house,helperId,removed){
 return this.cloudRun(async()=>{
  let result=await call(removed?'removeHelper':'retryHelperCleanup',{householdId:house,helperId});
  if(this.db.householdId!==house)return;
  if(removed)this.db.helperId=this.nextHelperAfter(result.household.helpers||[],removed);
  this.applyCloudHouse(result.household,this.db.employerId,'owner');
  if(removed&&this.data.route!=='today')this.navigate('today');
  for(let attempt=0;result.cleanupPending&&attempt<3;attempt++){
   result=await call('retryHelperCleanup',{householdId:house,helperId});
   if(this.db.householdId!==house)return;
   this.applyCloudHouse(result.household,this.db.employerId,'owner');
  }
  if(result.cleanupPending){
   this.notify(this.data.lang==='zh'?'資料未刪完，請在家庭關係繼續刪除。':'Some records remain. Continue deleting in Household relationships.');
  }
  await this.loadCloudState();
 });
};
page.removeHelperConnection=async function(e){
 const house=this.db.householdId,helper=this.data.helpers.find(x=>x.id===e.currentTarget.dataset.helperId);
 if(!helper)return;
 const zh=this.data.lang==='zh';
 const confirmed=await this.confirmRelationshipChange(zh?'刪除佣工 '+helper.name+'？':'Remove '+helper.name+'?',
  zh?'此佣工在本家庭的待辦、花費、收據及個人資料將永久刪除。':'This helper’s tasks, expenses, receipts and personal records in this household will be permanently deleted.');
 if(confirmed&&this.db.householdId===house)return this.finishHelperRemoval(house,helper.id,helper);
};
page.resumeHelperRemoval=function(e){
 const house=this.db.householdId,id=e.currentTarget.dataset.helperId;
 if(this.data.household?.helperPurgeQueue?.includes(id))return this.finishHelperRemoval(house,id,null);
};
page.removeEmployerConnection=async function(e){const house=this.db.householdId,h=this.db.households.find(x=>x.id===house),target=e.currentTarget.dataset.ownerId,person=h?.employers?.find(x=>x.id===target),zh=this.data.lang==='zh';if(!h||h.creatorId!==this.db.employerId||target===h.creatorId||!person)return;if(this._cloudBusy)return wx.showToast({title:zh?'正在同步，请稍后重试':'Syncing. Try again shortly.',icon:'none'});const yes=await this.confirmRelationshipChange(zh?'移除雇主 '+person.name+'？':'Remove employer '+person.name+'?',zh?'对方将无法查看或管理此家庭，可通过新邀请重新加入。':'They will lose household access and can rejoin with a new invitation.');if(!yes||this.db.householdId!==house)return;return this.cloudRun(async()=>{await call('removeOwner',{householdId:house,ownerId:target});await this.loadCloudState();});};
page.leaveEmployerIdentity=async function(){const zh=this.data.lang==='zh';if(this._ownerExitPending)return;if(this._cloudBusy){wx.showToast({title:zh?'正在同步，请稍后重试':'Syncing. Please try again shortly.',icon:'none'});return;}const house=this.db.householdId,h=this.db.households.find(x=>x.id===house);if(!h){wx.showToast({title:zh?'未找到当前家庭，请刷新重试':'Household unavailable. Refresh and retry.',icon:'none'});return;}if(h.creatorId===this.db.employerId){wx.showToast({title:zh?'创建人请先在家庭管理中处理家庭':'Creators must manage their household before leaving.',icon:'none'});return;}this._ownerExitPending=true;this.setData({ownerExitBusy:true});try{const confirmed=await new Promise((resolve,reject)=>wx.showModal({title:zh?'退出当前雇主身份？':'Leave your employer role?',content:zh?(this.db.households.length>1?'退出此家庭后，更换身份前仍需解除其他家庭关联。':'退出后无法再查看此家庭内容；重新加入需要新的邀请。'):(this.db.households.length>1?'To change roles, you must also leave your other households.':'You will lose access. A new invitation is needed to rejoin.'),confirmText:zh?'确认退出':'Leave',cancelText:zh?'取消':'Cancel',confirmColor:'#b65b58',success:r=>resolve(!!r.confirm),fail:reject}));if(!confirmed||house!==this.db.householdId)return;await this.cloudRun(async()=>{const result=await call('leaveOwner',{householdId:house});this.resetEmployerConnection(result.households||[]);});}catch(e){wx.showToast({title:e.message||e.errMsg||(zh?'退出未完成，请重试':'Could not leave. Please retry.'),icon:'none'});}finally{this._ownerExitPending=false;this.setData({ownerExitBusy:false});}};
}else{
page.leaveHousehold=async function(){if(!this.cloudVerified)return;const house=this.db.householdId,helperId=this.db.boundHelperId||this.db.helperId,confirmed=await this.confirmRelationshipChange(this.data.lang==='zh'?'退出僱傭關係？':'Leave this household?',this.data.lang==='zh'?'退出後，你在此家庭的待辦和花費將永久刪除。':'Leaving permanently deletes your tasks and expenses in this household.');if(!confirmed||house!==this.db.householdId||!this.cloudVerified)return;return this.cloudRun(async()=>{let result=await call('leaveHousehold',{householdId:house});this.resetHelperConnection();for(let attempt=0;result.cleanupPending&&attempt<3;attempt++){try{result=await call('retryHelperCleanup',{householdId:house,helperId});}catch(error){break;}}wx.showToast({title:this.data.lang==='zh'?'已退出僱傭關係':'Household left',icon:'none'});});};
page.hasJoinedHousehold=function(){return !!this.cloudVerified&&original.hasJoined.call(this);};
page.join=function(){return this.cloudRun(async()=>{if(this.data.pendingJoinStatus==='pending')return;const r=await call('previewInvite',{code:this.data.code});if(r.role!=='helper')throw Error('这是雇主邀请码，请选择雇主身份。');this.setData({sheet:'join',sheetTitle:this.data.lang==='zh'?'確認家庭':'Confirm household',joinHouseName:r.name});});};page.confirmJoin=function(){return this.submitCloudJoin('helper');};page.checkJoinApproval=function(){return this.checkCloudApproval().catch(e=>wx.showToast({title:e.message,icon:'none'}));};
}if(role==='employer'){require('./member-review').wrap(page);require('./partner-household').install(page,call);}require('./cleaning-checklist').install(page,role,call);require('./household-sync').install(page,role,call);require('./invite-entry').install(page,role,{preview:code=>call('previewInvite',{code,targetRole:role==='employer'?'owner':'helper'}),submit:async function(code,name,invitationScope){const result=await call(role==='employer'?'joinOwner':'joinHelper',{pairCode:code,name,invitationScope});if(result.joined){await this.finishDirectInvitation(result);return result;}if(!result.pending)throw Error('申请未完成，请重试。');this._cloudReady=true;wx.setStorageSync('cloud-join-pending-'+role,{requestId:result.requestId,householdName:result.householdName});this.setData({cloudErrorText:'',cloudLoading:false,sheet:'',cloudPendingOpen:true,cloudPendingStatus:'pending',cloudPendingFamily:result.householdName,pendingFamilyFont:this.fitWaitName?this.fitWaitName(result.householdName):28,pendingJoinStatus:'pending'});this.startConnectionPolling();return result;}});require('./household-left').install(page,role);
const navigate=page.navigate;
page.navigate=function(){
 const previous=this.data.route,result=navigate.apply(this,arguments);
 if(this.data.route!==previous&&["today","summary","me"].includes(this.data.route)&&!this.data.tourOpen){
  this.syncVisibleCloudState()?.catch(e=>console.warn("Page refresh unavailable",e.message));
 }
 return result;
};
if(role==="employer"){
 const selectHelper=page.selectHouseholdHelper;
 page.selectHouseholdHelper=function(){
  const previous=this.db.helperId,result=selectHelper.apply(this,arguments);
  if(this.db.helperId!==previous)this.syncVisibleCloudState()?.catch(e=>console.warn("Helper refresh unavailable",e.message));
  return result;
 };
}
if(role==='employer')require('./creator-profile').install(page,{save:async function(input){const wasBusy=this._cloudBusy;this._cloudBusy=true;this._connectionEpoch=(this._connectionEpoch||0)+1;try{const result=await call(input.householdId?'updateCreatorProfile':'createOwner',{...input,createNew:!input.householdId});this.applyCloudHouse(result.household,result.session.userId,'owner');if(result.partnerTrialActivated)this.showPartnerTrial?.(result.partnerTrialActivated);this.db.onboarded=true;wx.setStorageSync(KEY,this.db);this.startConnectionPolling();return result;}finally{this._cloudBusy=wasBusy;}}});return require('./tour-geometry').wrap(require('./loading-tips').wrap(require('./first-task-guide').wrap(require('./record-focus').install((role==='employer'?x=>require('./stable-page').wrap(require('./today-scroll').wrap(require('./employer-actions').wrap(x))):x=>require('./stable-page').wrap(require('./helper-expense-ui').wrap(x)))(require('./historical-status').wrap(require('./daily-board-cloud').wrap(require('./expense-cloud').wrap(require('./task-cloud').wrap(page,role,call),role,call),role,call),role)),role)),{role}));}
module.exports={wrap,call};
