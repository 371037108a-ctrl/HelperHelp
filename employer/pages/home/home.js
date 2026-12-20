const {historyMonthLabel}=require('../../../services/history-month');
const {displayEmployerNotes:DisplayEmployerNotes}=require('../../../services/employer-task-notes');
const InviteEntry=require('../../../services/invite-entry');
const HouseholdOrder=require('../../../services/household-order');
const HandbookUI=require('../../../services/handbook-ui');
const TaskLanguage=require('../../../services/task-language');
const DailyBoardModel=require('../../../services/daily-board-model');
const ExpenseAnalysis=require('../../../services/expense-analysis');
const TaskShare=require('../../../services/task-share');
const PairingCloud=require('../../../services/pairing-cloud');
const M=require('../../utils/model');
const labels=require('../../utils/labels');
const guide=require('../../utils/guide');
const KEY='home-work-unified-v1';
const taskMinutes=Array.from({length:12},(_,index)=>String(index*5).padStart(2,'0'));
const quarterHourMinutes=['00','15','30','45'];
const types=[['bath','Clean bathroom','清潔浴室','brush'],['mop','Mop floors','拖地','mop'],['dishes','Wash dishes','洗碗','plate'],['iron','Iron clothes','熨衣','iron'],['bed','Change bedsheets','更換床單','bed'],['shop','Buy groceries','採購食材','basket'],['bin','Take out rubbish','倒垃圾','bin'],['plant','Water plants','澆花','plant'],['wardrobe','Organise wardrobe','整理衣櫃','hanger'],['kitchen','Clean kitchen','清潔廚房','kitchen']];
const quick=[['tidy','Tidy up','整理','sofa'],['food','Prepare food','準備餐點','pot'],['laundry','Do the laundry','洗衣','laundry'],['school','School run','接送孩子','school-run']];
const Recurrence=require('../../../services/task-recurrence');
const repeats=Recurrence.options;
Page(PairingCloud.wrap(HandbookUI.wrap({
 switchHistoryMode(event){
  this.clearPayrollCard();
  this.setData({payrollMode:event.currentTarget.dataset.payroll==='payroll'});
 },
 async refreshHistorySurface(event){
  if(this.data.cloudPullRefreshing)return;
  const payroll=this.data.route==='summary'&&this.data.payrollMode?this.selectComponent('#payroll-view'):null;
  await Promise.all([this.refreshOnPull(event),payroll?.refreshAfterPull()]);
 },
 preparePayrollCard(event){
  if(this.data.route!=='summary'||!this.data.payrollMode)return;
  const {title,imageUrl,path,period,amount,expiresAt}=event.detail;
  const {payrollHouse:house,payrollHelper:helper,payrollActor:actor}=this.data;
  if(!house||!helper||!actor||!title||!path)return;
  this._payrollCard={title,imageUrl,path,house,helper,actor,expiresAt};
  this.setData({payrollSharePreview:{imageUrl,period,amount,house,helper,actor}});
 },
 clearPayrollCard(){
  this._payrollCard=null;
  if(this.data.payrollSharePreview)this.setData({payrollSharePreview:null});
 },


 membershipDateTap(){
  const now=Date.now();
  this._membershipTaps=(this._membershipTaps||[]).filter(t=>now-t<1600);
  this._membershipTaps.push(now);
  if(this._membershipTaps.length===3){this._membershipTaps=[];this.setData({membershipTest:!this.data.membershipTest,membershipView:""});}
 },
 showPartnerTrial(agency){
  this.setData({partnerTrialPopup:{agency},partnerTrialBurst:true});
 },
 closePartnerTrial(){this.setData({partnerTrialPopup:null,partnerTrialBurst:false});},
 replayPartnerTrial(){this.setData({partnerTrialBurst:false},()=>this.setData({partnerTrialBurst:true}));},
 openPartnerTrialMembership(){this.closePartnerTrial();return this.membershipOpen();},
 async membershipOpen(){
  const house=this.db?.householdId;
  this.setData({familyTrialCodeOpen:false,trialInvitationsOpen:false,trialInvitations:[],familyTrialToken:'',membershipView:'family',membershipPlan:0,familyRegisteredLabel:HouseholdOrder.created((this.db?.households||[]).find(item=>item.id===house)||{})?new Date(HouseholdOrder.created(this.db.households.find(item=>item.id===house))+8*3600000).toISOString().slice(0,10):'',familyTrial:null,familyPaid:null,familyPaidOpen:false,familyFriendDays:0,familyFreeUse:null,familyTrialLoading:!!house,familyTrialError:''});
  if(!house)return;
  try{
   const response=await PairingCloud.call('partnerHouseholdTrial',{householdId:house});
   const trial=response.trial;
   if(house===this.db?.householdId)this.setData({familyPaid:response.membership?{...response.membership,
    endLabel:response.membership.endsAt?new Date(response.membership.endsAt+8*3600000).toISOString().slice(0,10):'',
    paidHistory:response.membership.paidHistory.map(row=>({...row,planLabel:{monthly:'月度會員',quarterly:'季度會員',yearly:'年度會員'}[row.plan],
     dateLabel:new Date(row.paidAt+8*3600000).toISOString().slice(0,16).replace('T',' ')}))}:null,familyFriendDays:response.friendDays||0,familyFreeUse:response.freeUse||null,familyTrial:trial?{...trial,agency:response.agency,
    startLabel:trial.startedAt?new Date(trial.startedAt+8*3600000).toISOString().slice(0,10):'',partnerDays:trial.partnerDays||0,friendDays:trial.friendDays||0,endLabel:new Date(trial.endsAt+8*3600000).toISOString().slice(0,10)}:null});
  }catch(error){if(house===this.db?.householdId)this.setData({familyTrialError:'暫時無法取得家庭試用資料'});}
  finally{if(house===this.db?.householdId)this.setData({familyTrialLoading:false});}
 },
 togglePaidMembership(){this.setData({familyPaidOpen:!this.data.familyPaidOpen});},
 async prepareFamilyTrialShare(){
  const house=this.db?.householdId;
  if(!house||this.data.familyTrialShareLoading)return;
  this.setData({familyTrialShareLoading:true});
  try{const result=await PairingCloud.call('partnerTrialInvite',{householdId:house});if(house===this.db?.householdId&&result.token){
   if(!result.codeBase64)throw Error('暫時無法取得邀請碼');
   const path=wx.env.USER_DATA_PATH+'/trial-'+result.token+'.png';
   const files=wx.getFileSystemManager();
   let cached=false;
   try{cached=files.statSync(path).size>0;}catch(error){}
   if(!cached){
    try{files.writeFileSync(path,result.codeBase64,'base64');}
    catch(error){
     const message=String(error.errMsg||error.message||'');
     if(!/maximum size|storage limit|quota/i.test(message))throw error;
     for(const name of files.readdirSync(wx.env.USER_DATA_PATH)){
      if(!/^trial-[a-f0-9]{48}\.png$/.test(name)||wx.env.USER_DATA_PATH+'/'+name===path)continue;
      try{files.unlinkSync(wx.env.USER_DATA_PATH+'/'+name);}catch(cleanupError){}
     }
     try{files.writeFileSync(path,result.codeBase64,'base64');}
     catch(retryError){throw Error('小程式儲存空間不足，請稍後重試。');}
    }
   }
   this.setData({familyTrialToken:result.token,familyTrialCode:path,familyTrialCodeError:''});
  }}
  catch(error){this.setData({familyTrialCodeError:error.message||'暫時無法取得邀請碼'});}
  finally{this.setData({familyTrialShareLoading:false});}
 },
 openFreeUseCode(){
  this._freeUseBack=this.data.membershipView;
  this.setData({membershipView:'free-use-code',freeUseInput:'',freeUseError:''});
 },
 changeFreeUseInput(event){this.setData({freeUseInput:event.detail.value,freeUseError:''});},
 closeFreeUseCode(){if(!this.data.freeUseBusy)this.setData({membershipView:this._freeUseBack||'family',freeUseInput:'',freeUseError:''});},
 async redeemFreeUseCode(){
  const householdId=this.db?.householdId,code=(this.data.freeUseInput||'').trim();
  if(this.data.freeUseBusy||!code)return;
  if(!householdId){this.setData({freeUseError:'請先建立或選擇家庭'});return;}
  this.setData({freeUseBusy:true,freeUseError:''});
  try{
   const result=await PairingCloud.call('partnerFreeUseCode',{step:'redeem',householdId,code});
   if(!result.freeUse)throw Error('未能兌換優惠碼');
   if(this.db?.householdId!==householdId)return;
   await this.membershipOpen();
   wx.showToast({title:'免費使用已開通',icon:'success'});
  }catch(error){if(this.db?.householdId===householdId)this.setData({freeUseError:error.message||'優惠碼兌換失敗'});}
  finally{this.setData({freeUseBusy:false});}
 },
 membershipClose(){if(this.data.membershipView==='free-use-code')return this.closeFreeUseCode();const view=this.data.membershipView;if(view==='trial-code')return this.closeTrialCode();this.setData({membershipView:view==='plans'?'family':''});},
 membershipShowPlans(){this.setData({membershipView:'plans',membershipPlan:0});},
 membershipSelect(e){this.setData({membershipPlan:Number(e.currentTarget.dataset.plan)});},
 membershipInvite(){
  this.setData({familyTrialCodeOpen:true,familyTrialCode:'',familyTrialCodeError:''});
  return this.prepareFamilyTrialShare();
 },
 closeTrialCode(){this.setData({familyTrialCodeOpen:false});},
 async toggleTrialInvitations(){
  if(this.data.trialInvitationsOpen){this.setData({trialInvitationsOpen:false});return;}
  this.setData({trialInvitationsOpen:true});
  return this.loadTrialInvitations();
 },
 async loadTrialInvitations(){
  const house=this.db?.householdId;
  if(!house||this.data.trialInvitationsLoading)return;
  this.setData({trialInvitationsLoading:true,trialInvitationsError:'',trialInvitations:[]});
  try{
   const result=await PairingCloud.call('partnerTrialInvitations',{householdId:house});
   if(!Array.isArray(result.invitations))throw Error('暫時無法取得邀請紀錄');
   const labels={rewarded:'雙方已獲贈 30 天',pendingTask:'待新增首筆待辦',pendingPairing:'待配對佣工',unavailable:'家庭已停用'};
   const date=timestamp=>new Date(timestamp+8*3600000).toISOString().slice(0,10);
   if(house===this.db?.householdId)this.setData({trialInvitations:result.invitations.map(row=>({...row,
    statusLabel:labels[row.status],dateLabel:date(row.rewardedAt||row.createdAt)}))});
  }catch(error){if(house===this.db?.householdId)this.setData({trialInvitationsError:'暫時無法取得邀請紀錄'});}
  finally{this.setData({trialInvitationsLoading:false});}
 },
 saveTrialCode(){
  if(this.data.familyTrialCode)wx.saveImageToPhotosAlbum({filePath:this.data.familyTrialCode,
   success:()=>wx.showToast({title:'已保存到相簿'}),
   fail:()=>wx.showToast({title:'無法保存，請確認相簿權限',icon:'none'})
  });
 },

 async membershipLivePay(){
  if(this.data.membershipPaymentBusy)return;
  if(typeof wx.requestVirtualPayment!=='function')return wx.showToast({title:'請更新微信後再付款',icon:'none'});
  this.setData({membershipPaymentBusy:true});
  const houseId=this.db?.householdId,key='membership-live-order:'+houseId;
  try{
   let outTradeNo=wx.getStorageSync(key);
   if(!outTradeNo){
    const plan=['yearly','quarterly','monthly'][this.data.membershipPlan];
    const login=await new Promise((resolve,reject)=>wx.login({success:resolve,fail:reject}));
    const result=await PairingCloud.call('membershipLiveOrder',{plan,loginCode:login.code,householdId:houseId});
    outTradeNo=result.outTradeNo;
    wx.setStorageSync(key,outTradeNo);
    try{
     await new Promise((resolve,reject)=>wx.requestVirtualPayment({...result.payment,success:resolve,fail:reject}));
    }catch(error){
     const paymentError=error.errMsg||error.message||'';
     if(error.errCode===-2||/cancel/i.test(paymentError)){wx.removeStorageSync(key);return;}
     if(/PRODUCT_ID_NOT_PUBLISH|COIN_OR_PRODUCT_ID_CREATED_IN_RECENTLY/.test(paymentError)){
      wx.removeStorageSync(key);
      throw Error('會員商品尚未在微信現網發佈或同步，請稍後再試。');
     }
     throw error;
    }
   }
   const status=await PairingCloud.call('membershipLiveConfirm',{outTradeNo,householdId:houseId});
   if(status.status==='not_found'){
    const response=await wx.showModal({title:'微信未找到訂單',content:'訂單尾號 '+status.orderSuffix+'。請先查看微信支付帳單。若已扣款或不確定，請保留此訂單。',
     confirmText:'未扣款',cancelText:'保留訂單'});
    if(response.confirm&&wx.getStorageSync(key)===outTradeNo){
     wx.removeStorageSync(key);
     wx.showToast({title:'可重新選擇方案付款',icon:'none'});
    }
    return;
   }
   if(status.status!=='paid')return wx.showToast({title:'付款確認中，請稍後再點查詢',icon:'none'});
   wx.removeStorageSync(key);
   wx.showToast({title:'會員已開通'});
   await this.membershipOpen();
  }catch(error){wx.showModal({title:'付款未確認',content:error.message||error.errMsg||'請稍後再試',showCancel:false});}
  finally{this.setData({membershipPaymentBusy:false});}
 },
 composerKeyboardChange(e){this.setData({composerKeyboardOpen:e.detail.height>0});},
 composerKeyboardBlur(){this.setData({composerKeyboardOpen:false});},
 composerNoteInput(event){this._composerNoteValue=event.detail.value;},
 composerNoteBlur(event){
  if(this.data.route!=='add')return;
  const value=event.detail.value;
  if(typeof value==='string')this._composerNoteValue=value;
  this.flushComposerNote();
  this.composerKeyboardBlur();
 },
 flushComposerNote(){
  const value=this._composerNoteValue;
  this._composerNoteValue=undefined;
  if(typeof value==='string'&&value!==this.data.form.employerNote)this.setData({'form.employerNote':value});
 },
 data:{membershipTest:false,routineDayLabels:['一','二','三','四','五'],expenseSetupRequired:false,dailyBoardVariant:'a',checkinPresentation:'modal',summaryEmphasis:'a',overviewVariant:'c',wechatShareVariant:'a',shareVariant:'a',giftVariant:'b',summaryTheme:'a',inviteArtDesign:'a',inviteVariant:'c',guideOpen:'',digestPreview:false,statusVariant:'b',route:'today',sheet:'',lang:'zh',t:labels('zh'),navigationTop:0,navigationHeight:32,statusHeight:24,navSpace:8,windowHeight:844,today:'',selectedDate:'',year:2026,month:9,calendar:[],summaryTab:'todo',expanded:true,form:{title:'',employerNote:'',time:'15:00',duration:30,repeat:'Just today',helperId:'jamie',flexible:true,icon:'generic-checklist'},selectedTaskType:'',customName:'',customIcon:'box',iconOptions:['box','sofa','pot','laundry','basket','brush','mop','plate','iron','bed','plant','hanger','generic-checklist','generic-star','generic-more'],replyText:'',newHouseName:'',invitationCode:'',durations:['15 min','30 min','45 min','60 min','90 min','120 min'],durationIndex:1,repeatOptions:repeats,repeatIndex:0,helperIndex:0,inviteTab:'invite',draftRestFrom:'22:00',draftRestTo:'07:00',toast:'',weekdays:['Mon','Tue','Wed','Thu','Fri','Sat','Sun']},
 previewReceipt(ev){const x=this.data.detailExpense;const urls=x&&x.receipts||[];if(urls.length)wx.previewImage({current:urls[Number(ev.currentTarget.dataset.index)||0],urls});},
 unifiedTimeChange(e){const i=Number(e.currentTarget.dataset.timeIndex),v=e.detail.value;const time=String(Number(v[0])).padStart(2,'0')+':'+(i===1?taskMinutes:quarterHourMinutes)[Number(v[1])];const handler=this.unifiedTimeHandlers[i];this[handler]({...e,detail:{value:time}});this.updateTimeWheels();},updateTimeWheels(){const get=p=>p.split('.').reduce((a,k)=>a&&a[k],this.data)||'00:00';const hours=Array.from({length:24},(_,i)=>String(i).padStart(2,'0'));this.setData({unifiedTimeRange:[hours,quarterHourMinutes],taskTimeRange:[hours,taskMinutes],unifiedTimeValues:this.unifiedTimePaths.map((p,index)=>{const t=get(p).split(':');const step=index===1?5:15;return [Number(t[0])||0,Math.min(60/step-1,Math.floor((Number(t[1])||0)/step))];})});},unifiedTimePaths:["settings.digestTime", "form.time", "draftRestFrom", "draftRestTo", "settings.digestTime"],unifiedTimeHandlers:["digestTimeChange", "timeChange", "restTime", "restTime", "digestTimeChange"],switchRole(){wx.reLaunch({url:'/pages/entry/index'});},tourSteps:[["today", ".today-add", "每日安排 / Daily flow", "新增工作或記錄花費，從這裡開始。"], ["me", ".recurring-tour-entry", "定期待辦管理 / Recurring to-dos", "一次設定工作與每日、每週重複規則，之後自動按規則生成待辦，不用反覆添加。 Set it once; daily or weekly tasks repeat automatically."], ["summary", ".history-tiles", "工作與花費 / Records", "按日期切換工作與花費紀錄。"], ["summary", ".history-b .calendar", "每日概覽 / Daily overview", "選擇日期，下方會顯示當天的工作和支出。"], ["me", ".profile-card", "我的 / Me", "管理個人資料與通知偏好。"], ["help",".handbook-tour-entry","入屋手冊 / Home handbook","按分類勾選適合你家的規則，與佣工共同確認，再一次導出 Word 轉發。 Choose rules for your home, agree them with your helper, and export one Word file to share."]],maybeFirstTaskPrompt(){if(this.data.familySwitchHintOpen||!this.db||this.data.tourOpen||this.data.sheet||this.data.cloudLoading||!wx.getStorageSync('tour-employer-v5'))return false;const h=this.db.households.find(x=>x.id===this.db.householdId);if(!h||!h.helpers.length)return false;if((this.db.joinRequests||[]).some(x=>x.householdId===h.id&&x.status==='pending'&&this.canReviewJoinRequest(x)))return false;const key='first-task-welcome-'+(this.db.employerId||'employer')+'-'+h.id;if(wx.getStorageSync(key)||(this.db.tasks||[]).some(x=>x.householdId===h.id&&!x.deletedAt))return false;wx.setStorageSync(key,true);this.db.employerSetupPending=false;wx.setStorageSync(KEY,this.db);this.navigate('today');this.setData({connectionPromptOpen:false,journeyOpen:true,journeyAction:'first-task',journeyTitle:this.db.lang==='zh'?'讓我們從建立第一個任務開始吧':'Let’s create your first task',journeyCopy:'',journeyButton:this.db.lang==='zh'?'確認':'Confirm'});return true;},showConnectionPrompt(){if(this._webTourActive)return;if(this.db&&!this.db.households.some(home=>home.id===this.db.householdId&&home.helpers?.length)){this.setData({connectionPromptOpen:false,connectionPromptDismissed:true});return;}if(!this.db||this.pendingEmployerInvite||this.data.familySwitchHintOpen)return;if(this.maybeFirstTaskPrompt())return;if((this.db.joinRequests||[]).some(x=>x.householdId===this.db.householdId&&x.status==='pending'&&this.canReviewJoinRequest(x))){this.setData({connectionPromptOpen:false,journeyOpen:false});return;}if(this.db.households.some(x=>x.id===this.db.householdId)&&!this.canInviteMembers()){this.setData({connectionPromptOpen:false,connectionPromptDismissed:false});return;}const joined=this.db.households.some(h=>h.id===this.db.householdId&&h.helpers.length);if(this.inviteFlowActive&&!joined){this.setData({connectionPromptOpen:false,connectionPromptDismissed:true});return;}if(joined)this.inviteFlowActive=false;this.setData({connectionPromptDismissed:false});if(this.data.tourOpen||!wx.getStorageSync('tour-employer-v5')){this.setData({connectionPromptOpen:false});return;}const h=this.db.households.find(h=>h.id===this.db.householdId);this.setData({connectionPromptOpen:!h||!h.helpers.length,connectionPromptTitle:!h?(this.db.lang==='zh'?'先创建家庭，再邀请佣工':'Create your household first'):(this.db.lang==='zh'?'邀請佣工加入家庭':'Invite a helper to your household'),connectionPromptCopy:!h?(this.db.lang==='zh'?'填写你的称呼和家庭名称，再邀请佣工，一起安排工作并管理消费。':'Enter your name and household name, then invite a helper to share tasks and expenses.'):(this.db.lang==='zh'?'連接佣工後，即可安排工作並管理消費。':'Connect your helper to assign tasks and manage expenses.'),connectionPromptButton:!h?(this.db.lang==='zh'?'创建家庭':'Create household'):(this.db.lang==='zh'?'邀請佣工加入':'Invite helper')});},dismissConnectionPrompt(){this.setData({connectionPromptDismissed:true,connectionPromptOpen:false});},continueConnection(){this.setData({connectionPromptOpen:false});this.inviteFromToday();},onReady(){this.measureHeader();if(this.pendingEmployerInvite)return;if(!wx.getStorageSync('tour-employer-v5'))this.beginTour();else this.showConnectionPrompt();},beginTour(){this.setData({connectionPromptOpen:false,connectionPromptDismissed:false,tourIndex:0});this.showTourStep();},showTourStep(){const st=this.tourSteps[this.data.tourIndex];this.navigate(st[0]);this.setData({tourOpen:true,tourTitle:st[2],tourCopy:st[3]});setTimeout(()=>{wx.createSelectorQuery().in(this).select(st[1]).fields({rect:true,size:true,computedStyle:['border-radius']},rect=>{const info=wx.getWindowInfo(),w=info.windowWidth||375,h=info.windowHeight;const left=rect?rect.left:20,top=rect?rect.top:120,width=rect?rect.width:w-40,height=rect?rect.height:80;const selector=st[1];const pill=selector==='.today-add'||selector==='.expense-dock .primary'||selector==='.tabs';this.setData({tourX:Math.max(0,left),tourY:Math.max(0,top),tourWidth:Math.min(w-left,width),tourHeight:height,tourRadius:rect?parseFloat(rect['border-radius']||0):12,tourCardTop:top+height<h*.6?Math.min(h-210,top+height+18):Math.max(70,top-195)});}).exec();},120);},nextTour(){if(this.data.tourIndex===this.tourSteps.length-1){this.endTour();this.setData({journeyOpen:false,connectionPromptOpen:false});return this.openHandbook();}this.setData({tourIndex:this.data.tourIndex+1});this.showTourStep();},finishOnboarding(){this.db.onboarded=true;this.navigate('today');this.setData({journeyOpen:false});this.showConnectionPrompt();},journeyContinue(){const action=this.data.journeyAction;this.setData({journeyOpen:false});if(action==='first-task'){this.navigate('add');}else if(action==='create'){this.navigate('connections');this.newHouse();}else if(action==='connect')this.openInvite();},dismissJourney(){this.setData({journeyOpen:false});},checkSetupConnection(){if(!this.db||!this.db.employerSetupPending||this.data.tourOpen)return;const latest=wx.getStorageSync(KEY);if(latest)this.db=latest;const h=this.db.households.find(h=>h.id===this.db.householdId);if(h&&!['alex','lee'].includes(h.id)&&h.helpers.length)this.finishOnboarding();},tapManagementAvatar(){
 const now=Date.now();
 const taps=(this._managementTaps||[]).filter(time=>now-time<=1000);
 taps.push(now);
 this._managementTaps=taps;
 if(taps.length<3)return;
 this._managementTaps=[];
 wx.scanCode({
  onlyFromCamera:false,
  scanType:['qrCode'],
  success:({result})=>{
   const approver=/^HH-(APPROVER|AGENCY|INFLUENCER)-1:([a-f0-9]{48})$/.exec(result||'');
   if(approver){
    wx.navigateTo({url:'/pages/partner/index?managementInvite='+({AGENCY:'agency',INFLUENCER:'influencer',APPROVER:'approver'}[approver[1]])+'&token='+approver[2]});
    return;
   }
   const match=/^HH-CREATOR-1:([a-f0-9]{64})$/.exec(result||'');
   if(!match){wx.showToast({title:'無效的創建人綁定碼',icon:'none'});return;}
   wx.showModal({
    title:'綁定平台創建人',
    content:'使用目前登入的微信帳號綁定平台創建人。',
    success:async ({confirm})=>{
     if(!confirm)return;
     try{
      await PairingCloud.call('partnerClaimCreator',{token:match[1]});
      await this.loadManagementAccess();
      wx.showToast({title:'綁定成功'});
     }catch(error){wx.showToast({title:error.message||'綁定失敗',icon:'none'});}
    }
   });
  }
 });
},
openGoldPlate(){
 const entries=this.data.managementEntries||[];
 if(!entries.length)return;
 const open=async entry=>{
  const access=await this.loadManagementAccess(false);
  if(!access){
   wx.showToast({title:'暫時無法核對權限，請重試',icon:'none'});
   return;
  }
  if(access[entry.scope]!==true){
   const role={creator:'創建人',approver:'審批人',agency:'機構管理員',influencer:'合作大 V'}[entry.scope];
   wx.showModal({title:'權限已變更',content:'您已被取消'+role+'資格。',showCancel:false});
   return;
  }
  wx.navigateTo({url:'/pages/partner/index?scope='+entry.scope+'&lang='+this.data.lang});
 };
 if(entries.length===1)return open(entries[0]);
 wx.showActionSheet({
  itemList:entries.map(entry=>this.data.lang==='zh'?entry.zh:entry.en),
  success:({tapIndex})=>{if(entries[tapIndex])open(entries[tapIndex]);}
 });
},
watchApproverAccess(){
 clearTimeout(this._approverWatchTimer);
 if(!this._approverWatchUntil||Date.now()>=this._approverWatchUntil||!this._managementPageVisible)return;
 this.loadManagementAccess(false);
 this._approverWatchTimer=setTimeout(()=>this.watchApproverAccess(),5000);
},
watchManagementIcons(){
 clearTimeout(this._managementIconTimer);
 if(!this._managementPageVisible)return;
 this._managementIconTimer=setTimeout(async ()=>{
  if(this._managementPageVisible&&this.data.route==='me'&&!(this._approverWatchUntil>Date.now()))await this.loadManagementAccess(false);
  this.watchManagementIcons();
 },5000);
},
managementEntriesFor(access){
 return [
  {scope:'creator',icon:'♛',zh:'創建人入口',en:'Creator'},
  {scope:'approver',icon:'✓',zh:'審批人入口',en:'Approver'},
  {scope:'agency',icon:'⌂',zh:'管理員入口',en:'Manager'},
  {scope:'influencer',icon:'★',zh:'大V入口',en:'Creator partner'}
 ].filter(entry=>access?.[entry.scope]===true);
},
async loadManagementAccess(retry=true){
 const environment=this.appManagementEnvironment();
 if(!environment)return;
 const key='helperhelp-management-v1:'+environment;
 const actor=this.db?._actorId;
 if(this._managementActor!==actor){
  this._managementActor=actor;
  const cached=actor&&wx.getStorageSync(key+':'+actor);
  this.setData({managementEntries:this.managementEntriesFor(cached)});
 }
 const request=this._managementRequest=(this._managementRequest||0)+1;
 clearTimeout(this._managementAccessRetry);
 try{
  const access=await PairingCloud.call('partnerAccess');
  if(request!==this._managementRequest)return;
  if(this.db?._actorId!==actor)return this.loadManagementAccess(retry);
  if(access.enabled===false){this.setData({managementEntries:[]});return access;}
  const verifiedActor=access.userId||actor;
  if(verifiedActor&&(!actor||verifiedActor===actor)){
   const flags={creator:access.creator===true,approver:access.approver===true,agency:access.agency===true,influencer:access.influencer===true};
   try{wx.setStorageSync(key+':'+verifiedActor,flags);}catch{}
  }
  this.setData({managementEntries:this.managementEntriesFor(access)});
  if(this._approverWatchUntil && access[this._pendingManagementScope]===true){
   this._approverWatchUntil=0;
   clearTimeout(this._approverWatchTimer);
   wx.showToast({title:this._pendingManagementScope==='agency'?'管理員入口已開通':'審批人入口已開通',icon:'none'});
  }
  return access;
 }catch{
  if(retry&&request===this._managementRequest)this._managementAccessRetry=setTimeout(()=>this.loadManagementAccess(false),1200);
 }
},
appManagementEnvironment(){
 const app=getApp().globalData;
 return app.cloudEnabled ? app.cloudEnvironment : '';
},
onShow(){this._managementPageVisible=true;this.watchManagementIcons();this.checkContractReminder();const pendingApprover=wx.getStorageSync('helperhelp-approver-pending-until');if(pendingApprover){wx.removeStorageSync('helperhelp-approver-pending-until');this._pendingManagementScope='approver';this._approverWatchUntil=pendingApprover;}if(this._approverWatchUntil>Date.now())this.watchApproverAccess();else this.loadManagementAccess();this.checkSetupConnection();this.showConnectionPrompt();},endTour(){wx.setStorageSync('tour-employer-v5',true);this.setData({tourOpen:false});this.finishOnboarding();},measureHeader(){try{const info=wx.getWindowInfo(),cap=wx.getMenuButtonBoundingClientRect();const status=info.statusBarHeight||0;const bottom=cap&&cap.bottom>status?cap.bottom:status+32;this.setData({statusHeight:status,todayCapsuleLeft:cap?.left>=180?cap.left:0,navigationTop:cap&&cap.top>0?cap.top:status+4,navigationHeight:cap&&cap.height>0?cap.height:32,navSpace:Math.max(0,bottom-status)+10,windowHeight:info.windowHeight});}catch(e){this.setData({navSpace:42});}},onLoad(options={}){this.setData({managementEntries:[],friendShareDesign:options.friendShare==='a'?'a':'b'});if(['a','b','c'].includes(options.inviteart))this.setData({inviteArtDesign:options.inviteart});this.setData({inviteHintVariant:'a'});this.db=wx.getStorageSync(KEY)||M.seed();this.db.roleLanguages=this.db.roleLanguages||{};this.db.lang=this.db.roleLanguages.employer||(this.db.roleLanguages.employer='zh');const demoIds=new Set(this.db.households.filter(h=>(h.id==='alex'&&h.name==="Alex's household")||(h.id==='lee'&&h.name==="Lee's household")).map(h=>h.id));if(demoIds.size){this.db.households=this.db.households.filter(h=>!demoIds.has(h.id));for(const key of ['tasks','expenses','invitations','checkins','restProposals','customTypes'])this.db[key]=(this.db[key]||[]).filter(x=>!demoIds.has(x.householdId));for(const id of demoIds)delete this.db.settings[id];if(demoIds.has(this.db.householdId)){this.db.householdId=this.db.households[0]?.id||'';this.db.helperId='';this.db.boundHelperId='';}wx.setStorageSync(KEY,this.db);}if(!this.db.cleanStartV1){this.db.tasks=[];this.db.expenses=[];this.db.checkins=[];this.db.cleanStartV1=true;wx.setStorageSync(KEY,this.db);}if(this.db.version!==1)this.db=M.seed();this.day=M.todayKey();this.drafts={};const d=this.day.split('-').map(Number);let statusHeight=24,navSpace=8,windowHeight=844;try{const windowInfo=wx.getWindowInfo();statusHeight=windowInfo.statusBarHeight;windowHeight=windowInfo.windowHeight;const c=wx.getMenuButtonBoundingClientRect();navSpace=c.bottom-statusHeight+8;}catch(e){}this.setData({today:this.day,selectedDate:this.day,year:d[0],month:d[1]-1,statusHeight,navSpace,windowHeight,route:this.db.onboarded?'today':'welcome',lang:this.db.lang});this.refresh();if(options.inviteCode)this.reviewEmployerInvite(options.inviteCode);},
 onResize(e){this.setData({windowHeight:e.size.windowHeight});},
 toggleTaskCompletion(e){const id=e.currentTarget.dataset.id,task=this.db.tasks.find(x=>x.id===id&&x.householdId===this.db.householdId&&x.helperId===this.db.helperId&&!x.deletedAt);if(!task||this._statusNoticeOpen)return;this._statusNoticeOpen=true;wx.showModal({title:this.db.lang==='zh'?'工作狀態':'Task status',content:this.db.lang==='zh'?'只能由佣工點擊確認':'Only your helper can confirm task completion.',showCancel:false,confirmText:this.db.lang==='zh'?'知道了':'OK',confirmColor:'#258b59',success:()=>{this._statusNoticeOpen=false;},fail:()=>{this._statusNoticeOpen=false;}});},persist(){wx.setStorageSync(KEY,this.db);},
 retryExpenseSync(){if(this.initializeCloud)return this.initializeCloud();this.refresh();},money(c){return (c/100).toLocaleString('en-HK',{maximumFractionDigits:2});},
 title(x){return TaskLanguage.display(x,this.db.lang);},
 decideJoinRequest(e){const latest=wx.getStorageSync(KEY);if(latest)this.db=latest;const request=(this.db.joinRequests||[]).find(x=>x.id===e.currentTarget.dataset.id&&x.householdId===this.db.householdId&&x.status==='pending');const h=this.db.households.find(h=>h.id===this.db.householdId&&h.role==='employer');if(!request||!h||!this.canReviewJoinRequest(request))return;request.status=e.currentTarget.dataset.decision==='approve'?'approved':'rejected';request.decidedAt=Date.now();request.decidedBy=this.db.employerName||'Employer';if(request.status==='approved'){const members=request.role==='employer'?(h.employers=h.employers||[]):h.helpers;if(!members.some(x=>x.id===request.applicantId))members.push({id:request.applicantId,name:request.name});if(request.role==='helper'&&!h.helpers.some(x=>x.id===this.db.helperId))this.db.helperId=request.applicantId;}this.db.pairingHistory=this.db.pairingHistory||[];this.db.pairingHistory.push({type:'join_'+request.status,householdId:h.id,applicantId:request.applicantId,name:request.name,role:request.role,at:Date.now()});this.refresh();this.maybeFirstTaskPrompt();return request;},compareHelperNames(a,b){
   const name=person=>String(person.name||'').trim().toLowerCase();
   return name(a).localeCompare(name(b))||String(a.id||'').localeCompare(String(b.id||''));
 },
 nextHelperAfter(helpers,removed){
   const sorted=[...helpers].sort((a,b)=>this.compareHelperNames(a,b));
   return (removed&&sorted.find(person=>this.compareHelperNames(person,removed)>0)||sorted[0])?.id||'';
 },
 refresh(){const localDay=M.todayKey();
 const dayIndex=new Date(localDay+'T12:00:00').getDay();
 const weekday=(this.db.lang==='zh'?['星期日','星期一','星期二','星期三','星期四','星期五','星期六']:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[dayIndex];
 if(this.data.todayWeekday!==weekday)this.setData({todayWeekday:weekday});if(this.data.today!==localDay){this.day=localDay;this.setData({today:localDay});}this.db.households=HouseholdOrder.sort(this.db.households||[]);this.setData({connectionsHouseListHeight:HouseholdOrder.height(this.db.households)});const db=this.db,lang=db.lang,t=labels(lang),h=M.household(db)||{id:'',name:'',helpers:[]};const activeByHouse=new Map(db.households.map(home=>[home.id,new Set((home.helpers||[]).map(member=>member.id))]));
 const active=activeByHouse.get(h.id)||new Set();
 const isVisible=record=>!activeByHouse.has(record.householdId)||activeByHouse.get(record.householdId).has(record.helperId);
 for(const field of ['tasks','expenses','checkins','restProposals']){
  if(Array.isArray(db[field]))db[field]=db[field].filter(isVisible);
 }
 h.helpers.sort((a,b)=>this.compareHelperNames(a,b));
 const previous=this.data.household?.id===h.id?this.data.helper:null;
 if(previous?.id&&!active.has(previous.id))db.helperId=this.nextHelperAfter(h.helpers,previous);
 else if(!active.has(db.helperId))db.helperId=this.nextHelperAfter(h.helpers);

 const removed=this.data.household?.id===h.id&&(this.data.helpers||[]).some(member=>!active.has(member.id));
 if(removed){
  if(db.dailyBoardCurrent)delete db.dailyBoardCurrent[h.id];
  this._dailyBoard=null;
  this._dailyBoardRenderToken=(this._dailyBoardRenderToken||0)+1;
  if(this.drafts?.[h.id]&&!active.has(this.drafts[h.id].helperId))delete this.drafts[h.id];
  this.setData({sheet:'',detailTask:null,detailExpense:null,editingTaskId:'',editingTaskHouse:'',
   dailyBoardOpen:false,dailyBoard:null,dailyBoardChart:'',historyReimburseOpen:false,shareConfirmOpen:false,
   firstTaskGuideOpen:false,journeyOpen:false,connectionPromptOpen:false,
   ...(!active.size?{route:'today',arrivalId:'',arrivalFlash:false,memberArrivalOpen:false,memberReviewOpen:false}:{})});
 }
 if(!this.cloudRole){M.ensureDay(db,this.day);M.ensureDay(db,this.data.selectedDate);}const helper=h.helpers.find(x=>x.id===db.helperId)||{id:'',name:'—'};const td=M.tasksFor(db,this.day);const expensesByTask=new Map();for(const expense of M.expensesFor(db,this.day)){if(!expense.taskId)continue;const key=expense.helperId+'|'+expense.taskId;const items=expensesByTask.get(key)||[];items.push(this.expenseDisplay(expense));expensesByTask.set(key,items);}const rows=td.map(x=>({...this.taskDisplay(x),taskExpenses:expensesByTask.get(x.helperId+'|'+x.id)||[]}));const settings=M.restSettings(db,h.id);if(settings.taskDelivery===undefined)settings.taskDelivery=true;if(settings.dailyDigest===undefined)settings.dailyDigest=true;const report=M.reportSchedule(settings.digestTime);settings.digestTime=report.reportTime;rows.sort((a,b)=>a.time.localeCompare(b.time));const historyDb=this.data.route==='summary'?{...db,helperId:''}:db;const totals=M.totals(historyDb,this.data.selectedDate);const summaryTasks=M.tasksFor(historyDb,this.data.selectedDate).map(x=>this.taskDisplay(x));const expenses=M.expensesFor(historyDb,this.data.selectedDate).map(x=>this.expenseDisplay(x));const ds=this.data.selectedDate.split('-').map(Number);const selectedLabel=lang==='zh'?ds[1]+'月'+ds[2]+'日':ds[2]+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][ds[1]-1];const statsText=lang==='zh'?totals.done+' 已完成 · '+totals.explained+' 未完成':totals.done+' done · '+totals.explained+' not done';const monthLabel=historyMonthLabel(this.data.year,this.data.month,lang);
 const contractKey=this.contractPhotoKey();
 this.setData({contractPhotos:contractKey?(wx.getStorageSync(contractKey)||[]):[],dailyCheckinTime:report.checkinTime,checkinPreviousDay:report.checkinPreviousDay,isCreator:this.canInviteMembers(),canInvite:!h.id||this.canInviteMembers('helper'),pendingJoinRequests:(db.joinRequests||[]).filter(x=>x.householdId===db.householdId&&x.status==='pending'&&this.canReviewJoinRequest(x)),guideSections:guide(lang),guideMainSections:guide(lang).filter(x=>x.id!=='diy'),employerName:db.employerName||'',lang,t,household:h,households:db.households.filter(x=>x.role==='employer'),helper,helpers:h.helpers,helperNames:h.helpers.map(x=>x.name),helperIndex:Math.max(0,h.helpers.findIndex(x=>x.id===db.helperId)),payrollHouse:db.householdId||'',payrollHelper:helper.id||'',payrollActor:db._actorId||'',payrollJoined:String(helper.joinedAt||''),todayHasTasks:td.length>0,timeline:rows,summaryTasks,expenses,totals,totalMoney:(totals.cents/100).toFixed(2),reimbursementMoney:this.money(totals.reimbursement),statsText,pendingText:lang==='zh'?totals.pending+' 待更新':totals.pending+' awaiting update',selectedLabel,monthLabel,calendar:M.calendar(this.data.year,this.data.month,this.data.selectedDate,historyDb),weekdays:lang==='zh'?['一','二','三','四','五','六','日']:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],types:types.map(a=>({id:a[0],name:a[lang==='zh'?2:1],icon:a[3]})),quick:quick.map(a=>({id:a[0],name:a[lang==='zh'?2:1],icon:a[3]})),customTypes:db.customTypes.filter(x=>x.householdId===h.id).map(x=>{const saved=db.tasks.find(t=>t.householdId===h.id&&t.title===x.name);return {...x,name:TaskLanguage.display({title:x.name,titleEn:x.nameEn||saved?.titleEn,titleZh:x.nameZh||saved?.titleZh},lang)};}),settings,repeatOptions:Recurrence.choices(this.data.form.repeat).map(value=>Recurrence.label(value,lang)),invitations:(this.canInviteMembers()?db.invitations:[]).filter(x=>x.householdId===h.id).map(x=>({...x,stateText:x.revoked?t.cancelled:x.expires&&Date.now()>x.expires?t.expired:t.pending})),routines:db.tasks.filter(x=>x.householdId===h.id&&!x.deletedAt&&!x.rootId&&!x.recurrenceCancelled&&Recurrence.recurring.includes(x.repeat)).map(x=>this.taskDisplay(x)),routineRows:this.routineView(db.tasks.filter(x=>x.householdId===h.id&&!x.deletedAt&&!x.rootId&&!x.recurrenceCancelled&&Recurrence.recurring.includes(x.repeat)).map(x=>this.taskDisplay(x))),restProposals:db.restProposals.filter(x=>x.householdId===h.id),menu:[{id:'templates',icon:'list',label:t.templates},{id:'notifications',icon:'bell',label:t.notifications},{id:'help',icon:'help',label:lang==='zh'?'香港佣工僱傭攻略':'Hong Kong helper guide'}]});if(this.data.route==='templates')this.updateRoutineDisplayRows();this.updateTimeWheels();this.persist();this.refreshExpenseAnalytics();this.refreshLocalDailyBoard();},
 taskDisplay(x){const t=labels(this.db.lang);return {...x,employerNotes:DisplayEmployerNotes(x,this.db.households.find(h=>h.id===x.householdId),this.db.lang,this.db.employerId),hasOwnEmployerNote:(x.employerNotes||[]).some(note=>note.authorId===this.db.employerId),note:TaskLanguage.content(x,'note',this.db.lang),timeWheel:[Number(x.time.slice(0,2)),Math.floor(Number(x.time.slice(3))/5)],title:this.title(x),kind:'task',reasonText:TaskLanguage.content(x,'reason',this.db.lang),proposedText:TaskLanguage.content(x,'proposed',this.db.lang),statusLabel:x.status==='done'?t.done:t.notFinished,subtitle:x.status==='explained'?t.notFinished+' · '+(TaskLanguage.content(x,'reason',this.db.lang)):x.duration+' min · '+Recurrence.label(x.repeat,this.db.lang)};},
 expenseDisplay(x){const t=labels(this.db.lang);const task=this.db.tasks.find(y=>y.id===x.taskId&&y.householdId===this.db.householdId);return {...x,note:TaskLanguage.content(x,'note',this.db.lang),categoryLabel:ExpenseAnalysis.category(x.category,this.db.lang).label,title:this.title(x),money:this.money(x.amount),statusLabel:x.status==='paid'?t.paid:t.reimbursement,taskTitle:task?this.title(task):t.noLinked,icon:x.id==='taxi'?'car':'cart'};},
 language(e){this.db.lang=e.currentTarget.dataset.lang;this.loadCloudTasks?.().catch(error=>this.cloudError(error));this.db.roleLanguages=this.db.roleLanguages||{};this.db.roleLanguages.employer=this.db.lang;if(this.data.form?.title){const names=TaskLanguage.fields(this.data.form);if(names.titleEn&&names.titleZh)this.setData({'form.title':this.db.lang==='zh'?names.titleZh:names.titleEn});}if((this.db.tasks||[]).some(t=>!t.deletedAt&&t.householdId===this.db.householdId&&TaskLanguage.missing(t,this.db.lang)))wx.showToast({title:this.db.lang==='en'?'Some tasks have no English translation yet':'部分待辦尚無中文譯文',icon:'none'});this.refresh();if(this.data.detailTask)this.setData({detailTask:this.taskDisplay(this.db.tasks.find(x=>x.id===this.data.detailTask.id))});if(this.data.detailExpense)this.setData({detailExpense:this.expenseDisplay(this.db.expenses.find(x=>x.id===this.data.detailExpense.id))});},
 openProfileFeature(e){
  const {feature}=e.currentTarget.dataset;
  if(feature==='bilingual')return this.go({currentTarget:{dataset:{route:'add'}}});
  if(feature==='clean'){
   this.navigate('today');
   return this.openCleaningChecklist();
  }
  if(feature==='expenses'){
   this.navigate('summary');
   this.historyToday();
   this.summaryTab({currentTarget:{dataset:{tab:'expense'}}});
  }
 },
 closeMembershipExpiry(){this.setData({membershipExpiry:null});},
 viewMembershipExpiry(){this.closeMembershipExpiry();return this.membershipOpen();},
 async mayChangeMembershipTask(){
  const householdId=this.db?.householdId;
  if(!householdId)return true;
  try{
   const status=await PairingCloud.call('membershipTaskAccess',{householdId});
   if(householdId!==this.db?.householdId)return false;
   if(!status.blocked)return true;
   const zh=this.data.lang==='zh',id=this.data.lang==='id';
   this.setData({membershipExpiry:{
    title:zh?'免費使用期已結束':id?'Masa uji coba berakhir':'Free trial ended',
    content:zh?'邀請家庭或開通會員都可以繼續使用哦':id?'Undang keluarga atau aktifkan keanggotaan untuk terus menggunakan aplikasi.':'Invite a household or activate membership to keep using HelperHelp.',
    action:zh?'查看':id?'Lihat':'View'
   }});
   return false;
  }catch(error){
   if(error.code!=='MEMBERSHIP_REQUIRED')return true;
   return false;
  }
 },
 async go(e){
  const route=e.currentTarget.dataset.route,firstAdd=route==='add'&&this.data.route==='today';
  if(route==='add'&&!await this.mayChangeMembershipTask())return;
  this.navigate(route);
  if(firstAdd)this.maybePromptBatchAdd();
 },
 maybePromptBatchAdd(){
  const key='batch-add-intro-v1:'+(this.db.employerId||'local');
  if(this._batchAddPromptOpen||wx.getStorageSync(key))return;
  this._batchAddPromptOpen=true;
  setTimeout(()=>{
   if(this.data.route!=='add'||this.data.editingTaskId||this.data.routineComposer){this._batchAddPromptOpen=false;return;}
   const zh=this.db.lang==='zh';
   wx.showModal({
    title:zh?'是否批量新增？':'Add to-dos in bulk?',
    content:zh?'可使用模板一次建立工作日或週末的待辦。':'Use a template to set up weekday or weekend to-dos together.',
    confirmText:zh?'是':'Yes',cancelText:zh?'否':'No',confirmColor:'#24593e',
    success:result=>{
     wx.setStorageSync(key,true);
     if(!result.confirm||this.data.route!=='add')return;
     this.navigate('templates');
     this.selectRoutineScope({currentTarget:{dataset:{scope:'work'}}});
    },
    complete:()=>{this._batchAddPromptOpen=false;}
   });
  },220);
 },

 updateRoutineDisplayRows(){
  const confirmed=(this.data.routineRows||[]).map(item=>({...item,renderKey:'saved-'+item.id}));
  const pending=(this.data.routineTemplate?.items||[]).map((item,draftIndex)=>({...item,pending:true,draftIndex,renderKey:'draft-'+draftIndex}));
  this.setData({routineDisplayRows:[...confirmed,...pending].sort((a,b)=>a.time.localeCompare(b.time))});
 },
 routineGroup(){return this.routineDays().every(day=>day===0||day===6)?'rest':'work';},
 routineDraftKey(group=this.routineGroup(),house=this.db.householdId){return JSON.stringify([house,group]);},
 setRoutineDraft(draft,key=this.routineDraftKey()){
  this._routineDrafts??=new Map();
  if(draft)this._routineDrafts.set(key,draft);else this._routineDrafts.delete(key);
  if(key===this.routineDraftKey()){this.setData({routineTemplate:draft});this.updateRoutineDisplayRows();}
 },
 routineDays(){return this.data.routineDays||[1,2,3,4,5];},
 routineView(rows){
  const days=this.routineDays(),group=days.length>1;
  const rowFor=(task,day)=>{const exception=task.weekdayExceptions?.[day];return exception&&!exception.skip?this.taskDisplay({...task,...exception}):task;};
  if(!group)return rows.filter(task=>Recurrence.applies(task,days[0])||task.weekdayExceptions?.[days[0]]?.skip).map(task=>({...rowFor(task,days[0]),canEdit:!task.weekdayExceptions?.[days[0]]?.skip,hasRoutineException:!!task.weekdayExceptions?.[days[0]],routineSkipped:!!task.weekdayExceptions?.[days[0]]?.skip})).sort((a,b)=>a.time.localeCompare(b.time));
  const key=task=>JSON.stringify([task.title,task.time,task.duration,task.icon,task.helperId,task.employerNotes||[]]);
  const matches=group?rows.filter((task,index)=>rows.findIndex(other=>key(other)===key(task))===index&&days.every(day=>rows.some(other=>Recurrence.applies(other,day)&&key(rowFor(other,day))===key(task)))):rows.filter(task=>Recurrence.applies(task,days[0]));
  return matches.sort((a,b)=>a.time.localeCompare(b.time)).map(task=>({...task,canEdit:!group&&[Recurrence.names[days[0]],'Weekly'].includes(task.repeat)}));
 },
 selectRoutineScope(event){
  const scope=event.currentTarget.dataset.scope;
  const days=scope==='work'?[1,2,3,4,5]:scope==='rest'?[6,0]:[Number(scope)];
  if(days.some(day=>!Number.isInteger(day)||day<0||day>6))return;
  if(String(scope)===this.data.routineScope&&days.length===1){this.selectRoutineScope({currentTarget:{dataset:{scope:days[0]===0||days[0]===6?'rest':'work'}}});return;}
  const group=days.every(day=>day===0||day===6)?'rest':'work',draft=this._routineDrafts?.get(this.routineDraftKey(group))||null;
  this.setData({routineScope:String(scope),routineDays:days,routineRows:[],routineTemplate:draft});
  this.refresh();
 },
 addRoutineWork(){
  const days=this.routineDays();
  const repeat=days.length===1?Recurrence.names[days[0]]:days[0]===1?'Weekdays':'Weekends';
  this.navigate('add');
  const helper=this.data.helpers.find(member=>member.id===this.db.helperId)||this.data.helpers[0];
  const form={title:'',employerNote:'',time:this.nextTaskStartTime(),duration:30,repeat,helperId:helper?.id||'',flexible:true,icon:'generic-checklist'};
  this.setData({routineComposer:true,routineDraftIndex:null,routineAddDay:days.length===1?days[0]:null,routineAddShared:days.length>1,form,selectedTaskType:'',durationIndex:1,repeatOptions:Recurrence.choices(repeat).map(value=>Recurrence.label(value,this.db.lang)),repeatIndex:Recurrence.choices(repeat).indexOf(repeat),formHelperIndex:Math.max(0,this.data.helpers.indexOf(helper))});
  this.updateTimeWheels();
 },
 openConfirmedRoutine(event){
  const id=event.currentTarget.dataset.id,task=this.db.tasks.find(item=>item.id===id&&item.householdId===this.db.householdId&&!item.deletedAt);
  if(!task)return;
  const house=this.db.householdId,zh=this.db.lang==='zh';
  const days=this.routineDays().filter(day=>Recurrence.applies(task,day));
  const labels=['日','一','二','三','四','五','六'];
  const chooseScope=deleting=>{
   const scopes=[...days];
   const entire=task.repeat==='Weekdays'?(zh?'全部工作日':'All weekdays'):task.repeat==='Weekends'?(zh?'整個週末':'All weekend days'):(zh?'整個定期安排':'Entire recurring schedule');
   const actions=[...scopes.map(day=>zh?'僅週'+labels[day]:this.data.weekdays[(day+6)%7]),entire];
   wx.showActionSheet({itemList:actions,success:choice=>{
    if(this.db.householdId!==house)return;
    const day=scopes[choice.tapIndex];
    if(deleting){this.deleteConfirmedRoutine(task,day);return;}
    this.editTask({currentTarget:{dataset:{id}}});
    if(!this.data.editingTaskId)return;
    const exception=task.weekdayExceptions?.[day];
    const form=exception?{...this.data.form,...exception,employerNote:(exception.employerNotes||[]).find(note=>note.authorId===this.db.employerId)?.text||''}:this.data.form;
    this.setData({routineComposer:true,routineExceptionDay:day??null,form,durationIndex:[15,30,45,60,90,120].indexOf(Number(form.duration))});
    this.updateTimeWheels();
   }});
  };
  wx.showActionSheet({itemList:zh?['修改待辦','刪除待辦']:['Edit to-do','Delete to-do'],success:result=>chooseScope(result.tapIndex===1)});
 },
 editRoutineWork(event){
  const id=event.currentTarget.dataset.id,day=this.routineDays()[0],row=this.data.routineRows.find(task=>task.id===id);
  if(!row)return;
  this.editTask(event);
  if(!this.data.editingTaskId)return;
  this.setData({routineComposer:true,routineExceptionDay:day,'form.title':row.title,'form.employerNote':(row.employerNotes||[]).find(note=>note.authorId===this.db.employerId)?.text||'','form.time':row.time,'form.duration':row.duration,'form.icon':row.icon,'form.flexible':row.flexible});
  this.updateTimeWheels();
 },
 setRoutineAddScope(event){
  const day=this.data.routineAddDay,shared=event.currentTarget.dataset.scope==='shared';
  if(!Number.isInteger(day))return;
  this.setData({routineAddShared:shared,'form.repeat':shared?(day===0||day===6?'Weekends':'Weekdays'):Recurrence.names[day]});
 },
 editRoutineTemplateRow(event){
  const index=Number(event.currentTarget.dataset.index),draft=this.data.routineTemplate,item=draft?.items[index];
  if(!item||draft.house!==this.db.householdId)return;
  this.addRoutineWork();
  this.setData({routineDraftIndex:index,routineAddDay:null,form:{...this.data.form,...item,repeat:item.repeat||draft.repeat,employerNote:item.employerNote||'',flexible:item.flexible!==false},durationIndex:[15,30,45,60,90,120].indexOf(item.duration)});
  this.updateTimeWheels();
 },
 stageRoutineWork(){
  const form=this.data.form,title=String(form.title||'').trim(),house=this.db.householdId;
  if(!title){this.setData({taskRequiredError:this.db.lang==='zh'?'請輸入工作事項':'Enter a to-do'});return;}
  const group=this.routineGroup(),current=this._routineDrafts?.get(this.routineDraftKey(group));
  const draft=current?.house===house?current:{house,group,repeat:group==='work'?'Weekdays':'Weekends',items:[],batchId:'routine-'+Date.now()+'-'+Math.random().toString(36).slice(2,9)};
  const item={title,time:form.time,duration:Number(form.duration),repeat:form.repeat,icon:form.icon,flexible:!!form.flexible,employerNote:String(form.employerNote||'').trim()};
  this.setData({routineComposer:false});
  this.setRoutineDraft({...draft,items:(Number.isInteger(this.data.routineDraftIndex)?draft.items.map((entry,index)=>index===this.data.routineDraftIndex?{...entry,...item,titleEn:entry.title===item.title?entry.titleEn:''}:entry):[...draft.items,item]).sort((a,b)=>a.time.localeCompare(b.time))});
  this.navigate('templates');
 },
 chooseRoutineTemplate(event){
  const kind=event.currentTarget.dataset.kind,repeat=kind==='work'?'Weekdays':'Weekends';
  const items=(kind==='work'?[
   ['08:00','準備早餐','Prepare breakfast',30,'pot'],['10:00','打掃衛生','Clean the home',45,'generic-checklist'],['12:00','準備午餐','Prepare lunch',45,'pot'],['15:30','洗衣及晾衫','Do the laundry',30,'laundry'],['18:00','準備晚餐','Prepare dinner',60,'pot'],['20:00','整理廚房','Tidy the kitchen',30,'generic-checklist']
  ]:[['09:00','準備早餐','Prepare breakfast',30,'pot'],['11:00','整理客廳','Tidy the living room',30,'sofa'],['18:00','準備晚餐','Prepare dinner',60,'pot']]).map(([time,title,titleEn,duration,icon])=>({time,title,titleEn,duration,icon,preset:true}));
  this.selectRoutineScope({currentTarget:{dataset:{scope:kind}}});
  this.setRoutineDraft({house:this.db.householdId,group:kind,repeat,items,hasPreset:true,batchId:'routine-'+Date.now()+'-'+Math.random().toString(36).slice(2,9)});
 },
 removeRoutineTemplateRow(event){
  const draft=this.data.routineTemplate,index=Number(event.currentTarget.dataset.index);
  if(!draft||!draft.items[index])return;
  wx.showModal({title:this.db.lang==='zh'?'刪除這項工作？':'Remove this work?',success:result=>{if(result.confirm&&this.data.routineTemplate?.batchId===draft.batchId){const items=draft.items.filter((_,i)=>i!==index);this.setRoutineDraft({...draft,items,hasPreset:items.some(item=>item.preset)});};}});
 },
 dismissAdd(){const route=this.data.routineComposer?'templates':'today';this.setData({routineComposer:false,routineExceptionDay:null});this.navigate(route);},nextTaskStartTime(){const now=new Date(),minutes=((Math.floor((now.getHours()*60+now.getMinutes())/15)+1)*15)%1440;return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');},navigate(route){if(this.data.route==='add')this.flushComposerNote();if(this.data.route==='add'&&!this.data.editingTaskId){this.drafts[this.db.householdId]={...this.data.form};this.draftTypeSelections=this.draftTypeSelections||{};this.draftTypeSelections[this.db.householdId]=this.data.selectedTaskType;}if(this.data.editingTaskId&&route!=='add'){this._editingTaskOriginal=null;this.setData({editingTaskId:'',editingTaskHouse:''});}if(route==='summary')this.setData({summaryTab:'todo',selectedDate:this.day,year:Number(this.day.slice(0,4)),month:Number(this.day.slice(5,7))-1,expanded:true});this.setData({route,sheet:'',replyText:'',digestPreview:false});if(route==='add'){const draft={...(this.drafts[this.db.householdId]||{title:'',employerNote:'',duration:30,repeat:'Just today',helperId:this.db.helperId,flexible:true,icon:'generic-checklist'}),time:this.nextTaskStartTime()};if(!this.data.helpers.some(x=>x.id===draft.helperId))draft.helperId=this.db.helperId;this.setData({form:draft,selectedTaskType:draft.title&&this.draftTypeSelections?.[this.db.householdId]||'',taskRequiredError:'',repeatIndex:Recurrence.choices(draft.repeat).indexOf(draft.repeat),durationIndex:[15,30,45,60,90,120].indexOf(draft.duration),formHelperIndex:Math.max(0,this.data.helpers.findIndex(x=>x.id===draft.helperId))});}if(route==='rest')this.setData({draftRestFrom:this.data.settings.from,draftRestTo:this.data.settings.to});this.refresh();},
 start(){this.db.onboarded=true;this.navigate('today');if(!wx.getStorageSync('tour-employer-v5'))this.beginTour();},
 onboardingInvite(){this.db.onboarded=true;this.navigate('connections');this.setData({sheet:'newHouse'});},
 back(){this.navigate(['connections','templates','rest','notifications','privacy','help','invite','expenseAnalysis'].includes(this.data.route)?'me':'today');},
 openHeaderCreateHousehold(){
  if(this.data.households?.length)return;
  this.navigate('connections');
  this.newHouse();
 },
 openHeaderHelperInvite(){
  if(!this.data.households?.length)return this.openHeaderCreateHousehold();
  if(!this.canInviteMembers('helper'))return;
  this.setData({inviteRole:'helper',sheet:'',currentInvite:null,inviteFallbackCode:false});
  this.navigate('invite');
  if(!this.data.creatorProfileMissing)return this.generateInvite(false);
 },
 completeHeaderInviteProfile(){
  this.openCreatorProfile({resume:()=>this.openInvite()});
 },
 openHeaderHelpers(){
  if(this.data.helpers?.length>1)this.setData({sheet:'households',headerHelperPicker:true});
 },
 openHouseholds(){if(this.data.households?.length>1)this.setData({sheet:'households',headerHelperPicker:false});},
 viewFamilyManagement(e){const id=e.currentTarget.dataset.id;if(id!==this.db.householdId){this._connectionEpoch=(this._connectionEpoch||0)+1;M.switchHousehold(this.db,id);wx.setStorageSync(KEY,this.db);this.setData({sheet:'',expanded:true});this.refresh();}this.navigate('connections');},inviteFamilyMember(e){if(!this.canInviteMembers(e.currentTarget.dataset.role))return;this.setData({inviteRole:e.currentTarget.dataset.role==='employer'?'employer':'helper'});this.openInvite();},changeHousehold(e){const keepMe=this.data.route==='me';const id=e.currentTarget.dataset.id;if(this.data.route==='add'){this.drafts[this.db.householdId]={...this.data.form};this.draftTypeSelections=this.draftTypeSelections||{};this.draftTypeSelections[this.db.householdId]=this.data.selectedTaskType;}this._connectionEpoch=(this._connectionEpoch||0)+1;M.switchHousehold(this.db,id);wx.setStorageSync(KEY,this.db);this.setData({sheet:'',expanded:true,detailTask:null,detailExpense:null,customName:''});this.navigate(keepMe?'me':'today');},
 refreshExpenseAnalytics(){const lang=this.db.lang,house=this.db.householdId,unit=this.data.expenseAnalysisUnit||'month',periods=ExpenseAnalysis.periods(this.db.expenses,house,this.day,unit,lang);const people=(M.household(this.db)?.helpers||[]).map(x=>({id:x.id,name:x.name}));for(const x of this.db.expenses){if(x.householdId===house&&!x.deletedAt&&x.helperId&&!people.some(p=>p.id===x.helperId))people.push({id:x.helperId,name:x.payer||x.helperName||(lang==='zh'?'已離開的佣工':'Former helper')});}const options=[{id:'',name:lang==='zh'?'匯總金額':'All helpers'},...people],helperId=this.data.expenseFilterHouse===house&&options.some(x=>x.id===this.data.expenseFilterHelper)?this.data.expenseFilterHelper:'',helperIndex=options.findIndex(x=>x.id===helperId);let index=Math.max(0,periods.findIndex(p=>p.key===this.data.expenseAnalysisKey));const selected=periods[index]||ExpenseAnalysis.period(this.day,unit),today=ExpenseAnalysis.summarize(this.db.expenses,{householdId:house,helperId:this.db.helperId,start:this.day,end:this.day,lang}),day=ExpenseAnalysis.summarize(this.db.expenses,{householdId:house,helperId:this.db.helperId,start:this.data.selectedDate,end:this.data.selectedDate,lang}),history=ExpenseAnalysis.summarize(this.db.expenses,{householdId:house,helperId,start:selected.start,end:selected.end,lang});for(const [scope,summary,date]of [['day',day,this.data.selectedDate],['today',today,this.day]]){const key='_'+scope+'ExpenseCategory',scopeKey='_'+scope+'ExpenseScope',filter=[house,this.db.helperId,date].join('|');if(this[scopeKey]!==filter){this[scopeKey]=filter;this[key]='';}summary.groups=summary.groups.map(group=>({...group,open:this[key]===group.id,records:this.db.expenses.filter(x=>!x.deletedAt&&x.householdId===house&&(!this.db.helperId||x.helperId===this.db.helperId)&&x.date===date&&Number.isSafeInteger(x.amount)&&x.amount>0&&ExpenseAnalysis.category(x.category,lang).id===group.id).map(x=>({...this.expenseDisplay(x),payerName:x.payer||people.find(p=>p.id===x.helperId)?.name||(lang==='zh'?'佣工':'Helper')}))}));summary.active=summary.groups.filter(g=>g.count);}const detailScope=[house,helperId,unit,selected.start,selected.end].join('|');if(this._expenseDetailScope!==detailScope){this._expenseDetailScope=detailScope;this._expenseDetailCategory='';}const scoped=this.db.expenses.filter(x=>!x.deletedAt&&x.householdId===house&&(!helperId||x.helperId===helperId)&&ExpenseAnalysis.validDate(x.date)&&x.date>=selected.start&&x.date<=selected.end&&Number.isSafeInteger(x.amount)&&x.amount>0);history.groups=history.groups.map(group=>({...group,open:this._expenseDetailCategory===group.id,records:scoped.filter(x=>ExpenseAnalysis.category(x.category,lang).id===group.id).sort((a,b)=>b.date.localeCompare(a.date)||String(b.id).localeCompare(String(a.id))).map(x=>({...this.expenseDisplay(x),payerName:x.payer||people.find(p=>p.id===x.helperId)?.name||(lang==='zh'?'佣工':'Helper')}))}));this.setData({expenseFilterHouse:house,expenseFilterHelper:helperId,expenseHelperOptions:options,expenseHelperLabels:options.map(x=>x.name),expenseHelperIndex:helperIndex,expenseHelperLabel:options[helperIndex].name,todayExpenseAnalysis:today,dayExpenseAnalysis:day,historyExpenseAnalysis:history,expenseAnalysisUnit:unit,expenseAnalysisKey:selected.key,expensePeriodLabels:periods.map(p=>p.label),expensePeriodIndex:index,expensePeriodCount:periods.length,expensePeriodLabel:periods[index]?.label||'',expensePeriodStart:selected.start,expensePeriodEnd:selected.end});const token=this._expenseChartToken=(this._expenseChartToken||0)+1;for(const [key,summary]of [['todayExpenseChart',today],['dayExpenseChart',day],['historyExpenseChart',history]]){if(!summary.cents){this.setData({[key]:''});continue;}ExpenseAnalysis.chart(summary).then(src=>{if(token===this._expenseChartToken&&house===this.db.householdId)this.setData({[key]:src});}).catch(()=>{if(token===this._expenseChartToken)this.setData({[key]:''});});}},toggleSpendingCategory(e){const scope=e.currentTarget.dataset.scope,id=e.currentTarget.dataset.category;if(!['day','today'].includes(scope)||!ExpenseAnalysis.categories.some(c=>c.id===id))return;const key='_'+scope+'ExpenseCategory';this[key]=this[key]===id?'':id;this.refreshExpenseAnalytics();},toggleExpenseCategoryDetails(e){const id=e.currentTarget.dataset.category;if(!ExpenseAnalysis.categories.some(c=>c.id===id))return;this._expenseDetailCategory=this._expenseDetailCategory===id?'':id;this.refreshExpenseAnalytics();},expenseHelperChange(e){const p=(this.data.expenseHelperOptions||[])[Number(e.detail.value)];if(!p)return;this.setData({expenseFilterHouse:this.db.householdId,expenseFilterHelper:p.id});this.refreshExpenseAnalytics();},expenseAnalysisUnitChange(e){this.setData({expenseAnalysisUnit:e.currentTarget.dataset.unit,expenseAnalysisKey:''});this.refreshExpenseAnalytics();},expensePeriodChange(e){const unit=this.data.expenseAnalysisUnit||'month',periods=ExpenseAnalysis.periods(this.db.expenses,this.db.householdId,this.day,unit,this.db.lang),p=periods[Number(e.detail.value)];if(p){this.setData({expenseAnalysisKey:p.key});this.refreshExpenseAnalytics();}},expensePeriodStep(e){const i=this.data.expensePeriodIndex+Number(e.currentTarget.dataset.step);if(i>=0&&i<this.data.expensePeriodCount)this.expensePeriodChange({detail:{value:i}});},renderLocalDailyBoard(board){this._dailyBoard=board;const lang=this._boardPreviewLang||this.db.lang,value=DailyBoardModel.present(board,lang,TaskShare.bilingual);this.setData({dailyBoard:value,dailyBoardLang:lang});const token=this._dailyBoardRenderToken=(this._dailyBoardRenderToken||0)+1;ExpenseAnalysis.chart(value.expense).then(src=>{if(token===this._dailyBoardRenderToken)this.setData({dailyBoardChart:src});}).catch(()=>{});},localDailyBoard(){const now=Date.now(),clock=DailyBoardModel.clock(now),h=M.household(this.db);if(!h||!(h.helpers||[]).length)return null;const settings=M.restSettings(this.db,h.id),time=DailyBoardModel.schedule(settings.digestTime),due=settings.dailyDigest!==false&&now>=DailyBoardModel.dueAt(clock.date,time),key=clock.date+'|'+time+'|'+new Date(now).getTimezoneOffset();this.db.dailyBoardCurrent=this.db.dailyBoardCurrent||{};let board=due&&this.db.dailyBoardCurrent[h.id]?.key===key?this.db.dailyBoardCurrent[h.id]:null;if(!board){M.ensureDay(this.db,clock.date);board=DailyBoardModel.build({household:h,date:clock.date,time,tasks:this.db.tasks,expenses:this.db.expenses,analysis:ExpenseAnalysis,now,sent:due});if(due){this.db.dailyBoardCurrent[h.id]=board;this.persist();}}return {board,due,seenKey:'daily-board-seen-'+this.db.employerId+'-'+h.id};},refreshLocalDailyBoard(){if(this._sharedArrival)return;if(typeof window==='undefined'||window.__dailyBoardDesignPreview||this._boardDesignPreview)return;const result=this.localDailyBoard();if(!result){this.setData({dailyBoardOpen:false});return;}this.renderLocalDailyBoard(result.board);if(result.due&&wx.getStorageSync(result.seenKey)!==result.board.date&&(this.data.helpers||[]).length&&this.data.route==='today'&&wx.getStorageSync('tour-employer-v5')&&!this.data.tourOpen&&!this.data.sheet&&!this.data.journeyOpen&&!this.data.connectionPromptOpen&&!this.data.familySwitchHintOpen&&!this._dailyBoardHintOpen&&!this.data.dailyBoardOpen){wx.setStorageSync(result.seenKey,result.board.date);this.setData({dailyBoardOpen:true,dailyBoardVariant:this.data.dailyBoardVariant||'a'});}},openDailyBoard(){if(this._boardDesignPreview){this.setData({dailyBoardOpen:true});return;}const result=this.localDailyBoard();if(!result){this.notify(this.db.lang==='zh'?'連接佣工後即可查看今日速覽':'Connect a helper to view Today at a glance');return;}if(result.due)wx.setStorageSync(result.seenKey,result.board.date);this.renderLocalDailyBoard(result.board);this.setData({dailyBoardOpen:true,dailyBoardVariant:this.data.dailyBoardVariant||'a'});},closeDailyBoard(){if(!this.data.dailyBoardOpen)return;this.setData({dailyBoardOpen:false});const key='daily-board-close-hint-'+this.db.employerId+'-'+this.db.householdId,first=this._boardDesignPreview?!this._demoBoardHintSeen:!wx.getStorageSync(key);if(this._boardDesignPreview)this._demoBoardHintSeen=true;else wx.setStorageSync(key,true);if(first){this._dailyBoardHintOpen=true;wx.showModal({title:(this._boardPreviewLang||this.db.lang)==='zh'?'隨時回看今日速覽':'Revisit Today at a glance',content:(this._boardPreviewLang||this.db.lang)==='zh'?'可到「我的 → 通知偏好」查看今日速覽。點擊「繼續查看」重新展開。':'Find Today at a glance in Me → Notification preferences. Continue to reopen it.',confirmText:(this._boardPreviewLang||this.db.lang)==='zh'?'繼續查看':'Continue',cancelText:(this._boardPreviewLang||this.db.lang)==='zh'?'知道了':'Got it',confirmColor:'#258b59',success:r=>{this._dailyBoardHintOpen=false;if(r.confirm)this.openDailyBoard();},fail:()=>{this._dailyBoardHintOpen=false;}});}},helperChange(e){this.db.helperId=this.data.helpers[Number(e.detail.value)].id;this.setData({expanded:true});this.refresh();},
 selectHouseholdHelper(e){
  const id=e.currentTarget.dataset.id,index=this.data.helpers.findIndex(person=>person.id===id);
  if(index<0)return;
  this.setData({sheet:''});
  this.helperChange({detail:{value:index}});
 },
 onHide(){this._managementPageVisible=false;clearTimeout(this._managementIconTimer);clearTimeout(this._approverWatchTimer);clearTimeout(this._managementAccessRetry);},onUnload(){this.onHide();this._managementRequest=(this._managementRequest||0)+1;},
 input(e){const key=e.currentTarget.dataset.field;this.setData({[key]:e.detail.value});if(key==='form.title')this.setData({taskRequiredError:''});},
 formHelper(e){this.setData({'form.helperId':this.data.helpers[Number(e.detail.value)].id,formHelperIndex:Number(e.detail.value),taskRequiredError:''});},
 timeChange(e){this.setData({'form.time':e.detail.value});},
 durationChange(e){const i=Number(e.detail.value);this.setData({'form.duration':[15,30,45,60,90,120][i],durationIndex:i});},
 repeatChange(e){const i=Number(e.detail.value);this.setData({'form.repeat':Recurrence.choices(this.data.form.repeat)[i],repeatIndex:i});},
 toggleFlexible(){this.setData({'form.flexible':!this.data.form.flexible});},
 openOthers(){this.setData({sheet:'others'});},
 noop(){},closeSheet(){this.setData({sheet:'',customName:''});},
 fill(title,icon,typeId=''){
  const selected=this.data.selectedTaskType===typeId&&!!typeId;
  const text=selected?(this.data.form.title===title?'':this.data.form.title):title;
  this.setData({'form.title':text,'form.icon':selected?'generic-checklist':icon,selectedTaskType:selected?'':typeId,sheet:'',taskRequiredError:''});
 },
 chooseQuick(e){
  const item=this.data.quick.find(x=>x.id===e.currentTarget.dataset.id);
  if(item)this.fill(item.name,item.icon,item.id);
 },
 async deleteCustomType(e){const id=e.currentTarget.dataset.id,house=this.db.householdId,type=this.db.customTypes.find(x=>x.id===id&&x.householdId===house);if(!type)return;const zh=this.db.lang==='zh',yes=await new Promise(resolve=>wx.showModal({title:zh?'刪除此工作類型？':'Delete this task type?',content:type.name,confirmText:zh?'刪除':'Delete',cancelText:zh?'取消':'Cancel',confirmColor:'#b65b58',success:r=>resolve(!!r.confirm),fail:()=>resolve(false)}));if(!yes||this.db.householdId!==house)return;this.db.customTypes=this.db.customTypes.filter(x=>!(x.id===id&&x.householdId===house));this.refresh();},chooseType(e){const x=this.data.types.find(x=>x.id===e.currentTarget.dataset.id)||this.data.customTypes.find(x=>x.id===e.currentTarget.dataset.id);if(x)this.fill(x.name,x.icon,x.id);},
 custom(){this.setData({sheet:'custom',customName:'',customIcon:'box'});},
 backOthers(){this.setData({sheet:this.data.sheet==='icons'?'custom':'others'});},
 iconPicker(){this.setData({sheet:'icons'});},
 chooseIcon(e){this.setData({customIcon:e.currentTarget.dataset.icon,sheet:'custom'});},
 async saveType(){const name=this.data.customName.trim();if(!name||this.db.customTypes.some(x=>x.householdId===this.db.householdId&&x.name.toLowerCase()===name.toLowerCase()))return this.notify(this.data.t.validationType);const record=M.addType(this.db,name,this.data.customIcon),house=this.db.householdId;this.fill(name,record.icon,record.id);let names=TaskLanguage.fields({title:name});try{if((!names.titleEn||!names.titleZh)&&this.translateCustomType)names=await this.translateCustomType(name);}catch(e){}if(house===this.db.householdId&&this.db.customTypes.includes(record)){Object.assign(record,{nameEn:names.titleEn||'',nameZh:names.titleZh||''});this.refresh();}},
 dismissShareConfirm(){this.setData({shareConfirmOpen:false});},confirmSavedShare(){const payload=this.savedSharePayload;this.setData({shareConfirmOpen:false});if(payload&&wx.shareTaskText){const url=new URL('shared.html',location.href);url.searchParams.set('payload',JSON.stringify(payload));if(payload.kind==='task')return TaskShare.browserShare(payload,url.href,()=>wx.setClipboardData({data:TaskShare.title(payload)+'\n'+url.href}));wx.shareTaskText({title:payload.summary,text:payload.summary+'\n'+url.href,fallback:()=>wx.setClipboardData({data:payload.summary+'\n'+url.href})});}},taskShareSenderName(){const h=M.household(this.db);return ((h&&h.employers||[]).find(x=>x.id===this.db.employerId)||{}).name||this.db.employerName||(this.db.lang==='zh'?'雇主':'Employer');},taskShareRecipientName(payload){const h=M.household(this.db),task=this.db.tasks.find(x=>x.id===payload.taskId&&x.householdId===this.db.householdId&&!x.deletedAt),helperId=task?.helperId||payload.helperId||this.db.helperId;return (h?.helpers||[]).find(x=>x.id===helperId)?.name||payload.helperName||'Helper';},showSavedShare(payload){this.shareTaskId=null;if(payload.kind==='task')payload={...payload,employerName:this.taskShareSenderName(),helperName:this.taskShareRecipientName(payload),summary:TaskShare.title(payload)};this.savedSharePayload=payload;this.setData({shareConfirmOpen:true,shareConfirmText:payload.summary,shareConfirmImage:''});if(payload.kind==='task')TaskShare.image(payload).then(src=>{if(this.savedSharePayload===payload)this.setData({shareConfirmImage:src});}).catch(()=>{});},
async editTask(event){const id=event?.currentTarget?.dataset?.id||this.data.detailTask?.id;if(!await this.mayChangeMembershipTask())return;const task=this.db.tasks.find(x=>x.id===id&&x.householdId===this.db.householdId&&!x.deletedAt);if(!task)return;this._editingTaskOriginal=JSON.parse(JSON.stringify(task));this.navigate('add');const form={title:task.title,employerNote:(task.employerNotes||[]).find(note=>note.authorId===this.db.employerId)?.text||'',time:task.time,duration:task.duration,repeat:task.repeat,helperId:task.helperId,flexible:!!task.flexible,icon:task.icon};this.setData({editingTaskId:task.id,editingTaskHouse:task.householdId,form,firstTaskPrompt:false,selectedTaskType:'',taskRequiredError:'',repeatOptions:Recurrence.choices(form.repeat).map(value=>Recurrence.label(value,this.db.lang)),repeatIndex:Recurrence.choices(form.repeat).indexOf(form.repeat),durationIndex:[15,30,45,60,90,120].indexOf(form.duration),formHelperIndex:Math.max(0,this.data.helpers.findIndex(x=>x.id===form.helperId))});this.updateTimeWheels();},taskTranslationMessage(task,success){return task.translationStatus==='quota_exhausted'?(this.db.lang==='zh'?'已儲存，免費翻譯額度已用完，暫時保留原文':'Saved. Free translation quota used up; original text kept.'):task.translationStatus==='unconfigured'?(this.db.lang==='zh'?'已儲存，翻譯服務尚未開通':'Saved. Translation is not configured.'):task.translationStatus==='failed'?(this.db.lang==='zh'?'已儲存，翻譯暫時失敗':'Saved. Translation is temporarily unavailable.'):success;},finishTaskEdit(task){this.db.helperId=task.helperId;this.setData({editingTaskId:'',editingTaskHouse:'',sheet:'',detailTask:null,route:this.data.routineComposer?'templates':'today',routineComposer:false,routineExceptionDay:null});this._editingTaskOriginal=null;this.refresh();this.notify(this.taskTranslationMessage(task,this.db.lang==='zh'?'已儲存修改':'To-do updated'));},async saveTaskEdit(){const original=this._editingTaskOriginal,house=this.db.householdId,form={...this.data.form};if(!original||original.householdId!==house||this.data.editingTaskHouse!==house)return;const task=this.db.tasks.find(x=>x.id===original.id&&x.householdId===house&&!x.deletedAt);if(!task){this.notify(this.db.lang==='zh'?'待辦已刪除，請返回列表':'This to-do was deleted. Return to the list.');return;}const candidate={...task,...form,title:String(form.title).trim()},conflicts=this.findTimeConflicts(candidate);if(conflicts.length&&!await this.confirmTimeOverlap(conflicts))return;if(house!==this.db.householdId||JSON.stringify(form)!==JSON.stringify(this.data.form))return;const translation=candidate.title===task.title?{titleEn:task.titleEn||'',titleZh:task.titleZh||task.zh||''}:TaskLanguage.fields({title:candidate.title});Object.assign(task,form,{title:candidate.title,...translation,zh:translation.titleZh||'',translationStatus:(!translation.titleEn||!translation.titleZh)?'unconfigured':'ready',editedAt:new Date().toISOString()});this.finishTaskEdit(task);},
async publish(){const zh=this.data.lang==='zh',missing=[];if(!String(this.data.form.title||'').trim())missing.push(zh?'工作事項':'Task description');if(!this.data.form.helperId||!this.data.helpers.some(h=>h.id===this.data.form.helperId))missing.push(zh?'指派佣工':'Assigned helper');if(missing.length){const message=zh?'請填寫必填項：'+missing.join('、')+'。':'Required: '+missing.join(', ')+'.';this.setData({taskRequiredError:message});this.notify(message);return;}this.setData({taskRequiredError:''});if(this.data.editingTaskId)return this.saveTaskEdit();if(!this._cloudPublishedTask){const house=this.db.householdId,snapshot=JSON.stringify(this.data.form),conflicts=this.findTimeConflicts({...this.data.form,date:this.day,householdId:house});if(conflicts.length&&!await this.confirmTimeOverlap(conflicts))return;if(house!==this.db.householdId||snapshot!==JSON.stringify(this.data.form))return;}const created=this._cloudPublishedTask||M.addTask(this.db,this.data.form,this.day);this._cloudPublishedTask=null;if(!this.db.tasks.some(x=>x.id===created.id))this.db.tasks.push(created);this.db.employerSetupPending=false;this.lastPublishedTask=created;this.setData({firstTaskPrompt:false});this.db.helperId=this.data.form.helperId;this.drafts[this.db.householdId]=null;this.setData({route:'today',sheet:'',form:{title:'',employerNote:'',time:'15:00',duration:30,repeat:'Just today',helperId:this.db.helperId,flexible:true,icon:'generic-checklist'}});this.refresh();created.translationStatus=created.translationStatus||((TaskLanguage.missing(created,'en')||TaskLanguage.missing(created,'zh'))?'unconfigured':'ready');this.notify(this.taskTranslationMessage(created,this.data.t.created));this.showSavedShare({kind:'task',taskId:created.id,householdId:created.householdId,helperId:created.helperId,title:created.title,titleEn:created.titleEn,titleZh:created.titleZh||created.zh,date:created.date,time:created.time,duration:created.duration,repeat:created.repeat,status:created.status,lang:this.db.lang,summary:this.title(created)+' · '+created.date+' '+created.time+' · '+created.duration+' min'});},
 monthChange(e){const d=new Date(this.data.year,this.data.month+Number(e.currentTarget.dataset.step),1);this.setData({year:d.getFullYear(),month:d.getMonth(),expanded:true});this.refresh();},
 selectDay(e){if(!e.currentTarget.dataset.valid)return;this.setData({selectedDate:e.currentTarget.dataset.date,expanded:true});this.refresh();},
 summaryTab(e){this.setData({summaryTab:e.currentTarget.dataset.tab,expanded:true});},
 accordion(){this.setData({expanded:!this.data.expanded});},
 taskDetail(e){const id=e.currentTarget.dataset.id;if(id==='checkin'){this.status();return;}const x=this.db.tasks.find(x=>!x.deletedAt&&x.id===id&&x.householdId===this.db.householdId&&(this.data.route==='summary'||x.helperId===this.db.helperId));if(x)this.setData({sheet:'task',detailTask:this.taskDisplay(x),replyText:''});},
 status(){this.setData({sheet:'checkin',checkinItems:M.tasksFor(this.db,this.day).map(x=>this.taskDisplay(x))});},
 saveReply(){const x=this.db.tasks.find(x=>x.id===this.data.detailTask.id&&x.householdId===this.db.householdId);if(!x||!this.data.replyText.trim())return;const response={text:this.data.replyText.trim(),time:new Date().toISOString(),by:this.db.employerName||'Employer'};x.responses=x.responses||[];x.responses.push(response);this.setData({replyText:'',detailTask:this.taskDisplay(x)});this.refresh();this.notify(this.data.t.replySaved);},
 agree(){const x=this.db.tasks.find(x=>x.id===this.data.detailTask.id&&x.householdId===this.db.householdId);if(!x||x.agreed)return;x.agreed=true;const next=new Date(Date.parse(x.date+'T00:00:00Z')+86400000).toISOString().slice(0,10);const follow={id:'deferred-'+x.id,householdId:x.householdId,helperId:x.helperId,date:next,title:x.title,zh:x.zh,time:'09:00',duration:x.duration,repeat:'Just today',icon:x.icon,status:'pending',deferredFrom:x.id,responses:[]};if(!this.db.tasks.some(t=>t.id===follow.id))this.db.tasks.push(follow);x.responses=x.responses||[];x.responses.push({text:this.db.lang==='zh'?'同意建議延期時間。原工作仍保留未完成記錄。':'Agreed to proposed time. Original work remains recorded as unfinished.',by:this.db.employerName||'Employer',time:new Date().toISOString()});this.setData({detailTask:this.taskDisplay(x)});this.refresh();},
 expenseDetail(e){const x=this.db.expenses.find(x=>x.id===e.currentTarget.dataset.id&&x.householdId===this.db.householdId&&(this.data.route==='summary'||x.helperId===this.db.helperId));if(x)this.setData({sheet:'expense',detailExpense:this.expenseDisplay(x)});},
 async recordPaid(){const x=this.db.expenses.find(x=>x.id===this.data.detailExpense.id&&x.householdId===this.db.householdId);if(!x||x.status==='paid')return;const res=await new Promise(resolve=>wx.showModal({title:this.data.t.confirmPaid,content:this.data.t.confirmPaidBody,success:resolve}));if(!res.confirm)return;x.status='paid';x.updatedAt=new Date().toISOString();x.history.push({by:this.db.employerName||'Employer',time:new Date().toISOString(),action:'Reimbursement recorded'});this.setData({detailExpense:this.expenseDisplay(x)});this.refresh();},
 inviteFromToday(){this.setData({inviteRole:'helper'});this.inviteFlowActive=true;this.setData({connectionPromptOpen:false,connectionPromptDismissed:true});if(!this.db.households.some(h=>h.id===this.db.householdId)){this.navigate('connections');this.newHouse();}else this.openInvite();},canManageHousehold(){const h=this.db.households.find(x=>x.id===this.db.householdId);return !!h&&(this.canInviteMembers()||(h.employers||[]).some(x=>x.id===this.db.employerId));},canReviewJoinRequest(request){return this.canManageHousehold()&&(request.role==='helper'||this.canInviteMembers());},removeHelperConnection(e){if(!this.canManageHousehold())return;const h=this.db.households.find(x=>x.id===this.db.householdId),person=h.helpers.find(x=>x.id===e.currentTarget.dataset.helperId);if(!person)return;wx.showModal({title:this.db.lang==='zh'?'解除僱傭關係？':'Unbind helper?',content:this.db.lang==='zh'?'解除後對方無法查看家庭內容，可使用新邀請重新申請。':'They will lose household access and can apply again with a new invitation.',confirmColor:'#258b59',success:r=>{if(!r.confirm)return;h.helpers=h.helpers.filter(x=>x.id!==person.id);for(const inv of this.db.invitations)if(inv.householdId===h.id)inv.revoked=true;this.db.pairingHistory=this.db.pairingHistory||[];this.db.pairingHistory.push({type:'helper_unbound',householdId:h.id,helperId:person.id,name:person.name,actorId:this.db.employerId,at:Date.now()});this.db.helperId=this.nextHelperAfter(h.helpers,person);this.navigate('today');}});},canInviteMembers(target='employer'){const h=this.db.households.find(x=>x.id===this.db.householdId),id=this.db.employerId;return !!h&&!!id&&((h.creatorId||h.employers?.[0]?.id)===id||target==='helper'&&(h.employers||[]).some(x=>x.id===id));},openInvite(){const inviteRole=this.data.inviteRole==='employer'?'employer':'helper';if(!this.canInviteMembers(inviteRole)){this.notify(this.db.lang==='zh'?'只有家庭創建人可以邀請成員。':'Only the household creator can invite members.');return;}this.setData({inviteRole});this.navigate('invite');this.generateInvite(false);},
 chooseInviteRole(e){if(this._cloudBusy)return;if(!this.canInviteMembers(e.currentTarget.dataset.role)){this.notify(this.db.lang==='zh'?'只有家庭創建人可以邀請成員。':'Only the household creator can invite members.');return;}this.setData({inviteRole:e.currentTarget.dataset.role,inviteFallbackCode:false});this.generateInvite(true);},reviewEmployerInvite(code){const inv=this.db.invitations.find(x=>x.code===String(code).toUpperCase()&&x.targetRole==='employer'&&!x.revoked&&!x.usedAt&&(!x.expires||x.expires>Date.now()));const h=inv&&this.db.households.find(h=>h.id===inv.householdId);if(!h){this.notify(this.db.lang==='zh'?'邀請已失效或身份不符。':'Invitation expired or role mismatch.');return;}this.pendingEmployerInvite=inv.id;this.setData({tourOpen:false,connectionPromptOpen:false,sheet:'joinEmployer',joiningFamilyName:h.name,employerName:''});},acceptEmployerInvite(){const name=String(this.data.employerName||'').trim();if(!name)return this.notify(this.db.lang==='zh'?'請填寫雇主姓名。':'Enter your name.');const latest=wx.getStorageSync(KEY);if(latest)this.db=latest;const inv=this.db.invitations.find(x=>x.id===this.pendingEmployerInvite&&x.targetRole==='employer'&&!x.revoked&&!x.usedAt&&(!x.expires||x.expires>Date.now()));if(!inv)return this.notify(this.db.lang==='zh'?'邀請已失效。':'Invitation expired.');const h=this.db.households.find(h=>h.id===inv.householdId);if(!h)return;const id='employer-'+Date.now();this.db.joinRequests=this.db.joinRequests||[];const request={id:'request-'+id,householdId:h.id,applicantId:id,name,role:'employer',status:'pending',createdAt:Date.now()};this.db.joinRequests.push(request);inv.revoked=true;inv.usedAt=Date.now();wx.setStorageSync(KEY,this.db);this.setData({sheet:'',joiningFamilyName:h.name,employerJoinPending:true});this.notify(this.db.lang==='zh'?'申請已提交，等待家庭雇主確認。':'Request submitted. Await employer approval.');},uniqueInviteCode(){let code;do{code=Array.from({length:6},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join('')}while(this.db.invitations.some(x=>x.code===code));return code;},generateInvite(force=true){if(!this.canInviteMembers()){this.notify(this.db.lang==='zh'?'只有家庭創建人可以邀請成員。':'Only the household creator can invite members.');return;}let inv=this.db.invitations.find(x=>x.householdId===this.db.householdId&&!x.link&&!x.revoked&&(!x.expires||x.expires>Date.now()));if(!inv||force){this.db.invitations.filter(x=>x.householdId===this.db.householdId&&!x.link&&!x.revoked).forEach(x=>x.revoked=true);inv={id:'invite-'+Date.now(),householdId:this.db.householdId,targetRole:this.data.inviteRole||'helper',invitedBy:this.db.employerName||'',code:this.uniqueInviteCode(),expires:0,activatedAt:0,startsOnOpen:true,revoked:false};this.db.invitations.push(inv);}this.setData({currentInvite:inv});this.refresh();},
 renew(){this.generateInvite(true);},
 dismissInviteShare(){this.setData({inviteShareOpen:false});},copyInvite(){if(!this.canInviteMembers(this.data.inviteRole==='employer'?'employer':'helper')){this.notify(this.db.lang==='zh'?'只有家庭創建人可以邀請成員。':'Only the household creator can invite members.');return;}const inv=this.data.currentInvite;if(!inv||inv.householdId!==this.db.householdId||inv.targetRole!==this.data.inviteRole||inv.revoked||(inv.expires&&inv.expires<=Date.now()+(inv.clockOffset||0))){this.notify(this.db.lang==='zh'?'邀請碼已過期，請重新生成。':'Code expired. Generate a new one.');return;}wx.setClipboardData({data:inv.code,success:()=>{if(this.db.householdId===inv.householdId&&this.data.currentInvite?.code===inv.code&&this.data.inviteRole===inv.targetRole)this.setData({inviteShareOpen:true});}});},
 inviteMode(e){this.setData({inviteTab:e.currentTarget.dataset.tab});},
 checkCode(){this.notify(this.db.lang==='zh'?'請向家庭創建人索取有效的邀請碼。':'Ask the household creator for a valid invitation code.');},
 revoke(e){if(!this.canInviteMembers()){this.notify(this.db.lang==='zh'?'只有家庭創建人可以邀請成員。':'Only the household creator can invite members.');return;}const inv=this.db.invitations.find(x=>x.id===e.currentTarget.dataset.id&&x.householdId===this.db.householdId);if(inv){inv.revoked=true;this.refresh();}},
 showFamilySwitchHint(){const house=this.db.householdId;this.setData({familySwitchHintOpen:false,connectionPromptOpen:false,journeyOpen:false});setTimeout(()=>{if(this.db.householdId!==house)return;wx.createSelectorQuery().in(this).select('.house-pill').fields({rect:true,size:true,computedStyle:['border-radius']},rect=>{if(!rect||rect.width<=0)return;const info=wx.getWindowInfo();this.setData({familySwitchHintOpen:true,familyHintX:rect.left,familyHintY:rect.top,familyHintWidth:rect.width,familyHintHeight:rect.height,familyHintRadius:parseFloat(rect['border-radius'])||20,familyHintCardTop:Math.min(rect.top+rect.height+18,info.windowHeight-180)});}).exec();},220);},dismissFamilySwitchHint(){this.setData({familySwitchHintOpen:false});},newHouse(){this._newHouseRequestId='create-'+Date.now()+'-'+Math.random().toString(36).slice(2,12);this.setData({sheet:'newHouse',newHouseName:'',employerName:this.db.employerName||''});},
 createHouse(){const name=this.data.newHouseName.trim(),employerName=String(this.data.employerName||'').trim();if(!name||!employerName){this.notify(this.db.lang==='zh'?'請填寫家庭名稱及雇主姓名。':'Enter household and employer names.');return;}const employerId=this.db.employerId||'employer-'+Date.now();this.db.employerId=employerId;this.db.employerName=employerName;const id='house-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);this.db.households.push({id,name,createdAt:Date.now(),role:'employer',creatorId:employerId,employers:[{id:employerId,name:employerName}],helpers:[]});this.db.settings[id]={quiet:true,from:'22:00',to:'07:00',notifications:true,expenseUpdates:true};this._connectionEpoch=(this._connectionEpoch||0)+1;M.switchHousehold(this.db,id);wx.setStorageSync(KEY,this.db);this.db.employerSetupPending=true;this.setData({sheet:''});this.openInvite();this.showFamilySwitchHint();},
 setting(e){const k=e.currentTarget.dataset.key;this.db.settings[this.db.householdId][k]=e.detail.value;this.refresh();},
 exportData(){wx.setClipboardData({data:JSON.stringify({household:this.data.household,tasks:this.db.tasks.filter(x=>x.householdId===this.db.householdId),expenses:this.db.expenses.filter(x=>x.householdId===this.db.householdId)},null,2)});},
 useTemplate(e){this.navigate('add');const x=this.db.customTypes.find(x=>x.id===e.currentTarget.dataset.id&&x.householdId===this.db.householdId);if(x)this.fill(x.name,x.icon,x.id);},
 notify(text){wx.showToast({title:text,icon:'none',duration:2200});},
 async deleteTask(){const task=this.data.detailTask;if(!task)return;const householdId=this.db.householdId,helperId=this.db.helperId;const zh=this.db.lang==='zh';const r=await new Promise(resolve=>wx.showModal({title:zh?'刪除此待辦？':'Delete this to-do?',content:(zh?'將從清單和完成情況統計中移除這一次待辦。相關花費會保留。':'This occurrence will be removed from the list and completion totals. Linked expenses are kept.')+(task.repeat!=='Just today'?(zh?' 後續定期安排不受影響。':' Future recurring tasks are unchanged.'):''),
 confirmText:zh?'刪除':'Delete',cancelText:zh?'取消':'Cancel',success:resolve}));if(!r.confirm||this.db.householdId!==householdId||this.db.helperId!==helperId)return;if(M.deleteTask(this.db,task.id)){this.setData({sheet:'',detailTask:null});this.refresh();this.notify(zh?'已刪除待辦':'To-do deleted');}},
 prepareTaskShare(e){const id=e.currentTarget.dataset.id||(this.data.detailTask&&this.data.detailTask.id);this.shareTaskId=id;},openTaskShare(e){const task=this.db.tasks.find(x=>x.id===e.currentTarget.dataset.id&&x.householdId===this.db.householdId&&x.helperId===this.db.helperId&&!x.deletedAt);if(!task)return;const d=this.taskDisplay(task),zh=this.db.lang==='zh';const text=[d.title,task.date+' · '+task.time,(zh?'預計時長：':'Duration: ')+task.duration+(zh?' 分鐘':' min'),(zh?'狀態：':'Status: ')+d.statusLabel,zh?'分享時的狀態快照':'Status at the time of sharing'].join('\n');this.setData({sheet:'shareTask',shareText:text,shareTitle:d.title});},
 copyTaskShare(){if(this.data.shareText)wx.setClipboardData({data:this.data.shareText});},
 shareTaskExternal(){if(!this.data.shareText)return;if(wx.shareTaskText){wx.shareTaskText({title:this.data.shareTitle,text:this.data.shareText,fallback:()=>this.copyTaskShare()});}else{wx.showModal({title:this.db.lang==='zh'?'複製後轉發':'Copy to forward',content:this.db.lang==='zh'?'複製內容後，貼到微信對話中。':'Copy the task text, then paste it into WeChat or another conversation.',confirmText:this.db.lang==='zh'?'複製':'Copy',success:r=>{if(r.confirm)this.copyTaskShare();}});}},
 contractPhotoKey(){
 const account=this.db?.employerId;
 const household=this.db?.householdId;
 return account && household ? 'helperhelp-contract-photos:'+account+':'+household : '';
},
checkContractReminder(){
 const key=this.contractPhotoKey();
 if(!key||this._contractReminderOpen)return;
 const memo=wx.getStorageSync(key+':memo');
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 if(!memo?.remindOn||memo.reminded||today<memo.remindOn)return;
 this._contractReminderOpen=true;
 wx.showModal({
  title:'合約到期提醒',content:'合約截止日為 '+memo.end+'。',showCancel:false,
  success:()=>{
   const saved=wx.getStorageSync(key+':memo');
   if(saved?.savedAt===memo.savedAt)wx.setStorageSync(key+':memo',{...saved,reminded:true});
  },
  complete:()=>{this._contractReminderOpen=false;}
 });
},
editContractMemo(){this.setData({contractMemoEditing:true});},
updateContractMemo(event){
 if(this.data.contractMemo.savedAt&&!this.data.contractMemoEditing)return;
 const field=event.currentTarget.dataset.field;
 if(!['start','months','days'].includes(field))return;
 const draft={...this.data.contractMemo,[field]:event.detail.value};
 const months=Number(draft.months), days=Number(draft.days);
 draft.end='';draft.remindOn='';
 if(/^\d{4}-\d{2}-\d{2}$/.test(draft.start)&&Number.isInteger(months)&&months>=1&&months<=120){
  const date=new Date(draft.start+'T00:00:00Z');
  const day=date.getUTCDate();
  date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
  const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
  date.setUTCDate(Math.min(day,last)-1);
  draft.end=date.toISOString().slice(0,10);
  if(/^\d+$/.test(String(draft.days))&&days<=3650) draft.remindOn=new Date(Math.max(Date.parse(draft.start),date.getTime()-days*86400000)).toISOString().slice(0,10);
 }
 this.setData({contractMemo:draft});
},
saveContractMemo(){
 const key=this.contractPhotoKey(),memo=this.data.contractMemo;
 if(!key||key!==this._contractMemoHouseKey||!memo?.end||!memo.remindOn)return;
 try{
  const prior=wx.getStorageSync(key+':memo')||{};
  const saved={...memo,savedAt:Date.now(),reminded:prior.remindOn===memo.remindOn&&prior.end===memo.end&&prior.reminded};
  wx.setStorageSync(key+':memo',saved);
  this.setData({contractMemo:saved,contractMemoEditing:false});
  wx.showToast({title:'合約備忘已保存'});
 }catch(error){wx.showToast({title:'無法保存合約備忘',icon:'none'});}
},
async openContractPhotos(){
 const key=this.contractPhotoKey();
 if(!key){
  if(!this.db?.householdId&&this.openCreatorProfile){
   this.openCreatorProfile({creating:true,resume:()=>this.openContractPhotos()});
   return;
  }
  wx.showToast({title:this.data.lang==='zh'?'請先選擇家庭':'Select a household first',icon:'none'});
  return;
 }
 this._contractMemoHouseKey=key;
 this.setData({contractMemoEditing:false,contractMemo:wx.getStorageSync(key+':memo')||{start:'',months:'',days:'',end:'',remindOn:''},contractPhotoOpen:true,contractPhotos:[],contractDraft:[],contractSaving:true});
 try{
  for(const path of wx.getStorageSync(key)||[]){if(key!==this.contractPhotoKey())return;await this.uploadContractPhoto(path);}
  if(key!==this.contractPhotoKey())return;
  await this.loadContractPhotos();
  wx.removeStorageSync(key);
 }catch(error){
  if(key===this.contractPhotoKey())this.setData({contractPhotos:wx.getStorageSync(key)||[]});
  wx.showToast({title:error.message||'暫時無法同步合約相片',icon:'none'});
 }finally{this.setData({contractSaving:false});}
},
closeContractPhotos(){
 if(this.data.contractSaving)return;
 this._contractPickerRequest=(this._contractPickerRequest||0)+1;
 this.setData({contractPhotoOpen:false,contractDraft:[]});
},
chooseContractPhotos(event){
 if(this.data.contractSaving)return;
 const key=this.contractPhotoKey(),source=event.currentTarget.dataset.source;
 if(!key||!['album','camera'].includes(source))return;
 this._contractPickerRequest=(this._contractPickerRequest||0)+1;
 const request=this._contractPickerRequest;
 wx.chooseImage({count:source==='camera'?1:9,sourceType:[source],sizeType:['original'],success:({tempFilePaths})=>{
  if(this.data.contractPhotoOpen&&key===this.contractPhotoKey()&&request===this._contractPickerRequest){
   this.setData({contractDraft:[...this.data.contractDraft,...tempFilePaths]});
  }
 }});
},
removeContractDraft(event){
 if(this.data.contractSaving)return;
 const index=Number(event.currentTarget.dataset.index);
 this.setData({contractDraft:this.data.contractDraft.filter((_,i)=>i!==index)});
},
async deleteContractPhoto(event){
 if(this.data.contractSaving)return;
 const filePath=event.currentTarget.dataset.path,key=this.contractPhotoKey(),zh=this.data.lang==='zh';
 if(!key||!this.data.contractPhotos.includes(filePath))return;
 const choice=await wx.showModal({title:zh?'刪除合約相片':'Delete contract photo',content:zh?'確定要刪除這張相片？':'Delete this photo?',confirmColor:'#a83f3f'});
 if(!choice.confirm||!this.data.contractPhotoOpen||key!==this.contractPhotoKey()||this.data.contractSaving)return;
 try{
  const photoId=this._contractCloudIds?.[filePath];
  if(photoId)await PairingCloud.call('contractPhotoDelete',{householdId:this.db.householdId,photoId});
  const photos=this.data.contractPhotos.filter(path=>path!==filePath);
  if(!photoId)wx.setStorageSync(key,photos);
  this.setData({contractPhotos:photos});
  wx.getFileSystemManager().unlink({filePath,fail:()=>{}});
 }catch{wx.showToast({title:zh?'刪除失敗，請重試':'Could not delete photo',icon:'none'});}
},
previewContractPhoto(event){
 const urls=this.data[event.currentTarget.dataset.group]||[];
 const current=urls[event.currentTarget.dataset.index];
 if(current)wx.previewImage({current,urls});
},
async uploadContractPhoto(path){
 const householdId=this.db.householdId,fs=wx.getFileSystemManager();
 let data=fs.readFileSync(path,'base64');
 if(data.length>640000&&typeof wx.compressImage==='function'){
  const compressed=await new Promise((resolve,reject)=>wx.compressImage({src:path,quality:65,success:resolve,fail:reject}));
  data=fs.readFileSync(compressed.tempFilePath,'base64');
 }
 if(data.length>640000)throw Error('相片過大，請選擇較小的清晰相片');
 return PairingCloud.call('contractPhotoSave',{householdId,data});
},
async loadContractPhotos(){
 const key=this.contractPhotoKey(),householdId=this.db.householdId,fs=wx.getFileSystemManager();
 const {ids}=await PairingCloud.call('contractPhotoList',{householdId});
 const photos=[],byPath={};
 for(const photoId of ids){
  const photo=await PairingCloud.call('contractPhotoRead',{householdId,photoId});
  if(key!==this.contractPhotoKey())return;
  const path=wx.env.USER_DATA_PATH+'/contract-'+photoId+'.'+(photo.ext==='png'?'png':'jpg');
  fs.writeFileSync(path,photo.data,'base64');
  photos.push(path);byPath[path]=photoId;
 }
 if(key!==this.contractPhotoKey())return;
 this._contractCloudIds=byPath;
 this.setData({contractPhotos:photos});
},
async saveContractPhotos(){
 if(this.data.contractSaving||!this.data.contractDraft?.length)return;
 const key=this.contractPhotoKey();
 this.setData({contractSaving:true});
 try{
  for(const path of this.data.contractDraft){
   if(key!==this.contractPhotoKey())return;
   await this.uploadContractPhoto(path);
  }
  if(key!==this.contractPhotoKey())return;
  await this.loadContractPhotos();
  this.setData({contractDraft:[]});
  wx.showToast({title:'合約相片已同步'});
 }catch(error){wx.showToast({title:error.message||'保存失敗，請重試',icon:'none'});}
 finally{this.setData({contractSaving:false});}
},
guideToggle(e){if(e.currentTarget.dataset.id==="hire"){const key=this.contractPhotoKey();this.setData({contractPhotos:key?(wx.getStorageSync(key)||[]):[]});}const id=e.currentTarget.dataset.id;this.setData({guideOpen:this.data.guideOpen===id?'':id});},
 guideSource(e){const message=this.db.lang==='zh'?'链接已复制':'Link copied';wx.setClipboardData({data:e.currentTarget.dataset.url,showToast:false,successToast:message,success:()=>{wx.hideToast?.();wx.showToast({title:message,icon:'none'});}});},
 async confirmTimeOverlap(conflicts){const zh=this.db.lang==='zh',end=t=>{const n=Number(t.time.slice(0,2))*60+Number(t.time.slice(3))+Number(t.duration||0);return (n>=1440?(zh?'次日 ':'next day '):'')+String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(n%60).padStart(2,'0');},list=conflicts.slice(0,5).map(t=>t.title+' · '+t.time+'–'+end(t)).join('\n');return new Promise(resolve=>wx.showModal({title:zh?'待辦時間重疊':'Overlapping to-dos',content:(zh?'這項待辦與以下事項時間重疊：\n':'This to-do overlaps with:\n')+list+(conflicts.length>5?(zh?'\n另有其他待辦':'\nAnd other to-dos'):'')+(zh?'\n請返回修改，或確認可同時辦理。':'\nEdit the time, or confirm both can be handled together.'),cancelText:zh?'返回修改':'Edit',confirmText:zh?'同時辦理':'OK',confirmColor:'#258b59',success:r=>resolve(!!r.confirm),fail:()=>{this.notify(zh?'時間重疊提示未能開啟，請重試':'Unable to open the overlap warning. Please try again.');resolve(false);}}));},findTimeConflicts(task){const start=t=>Date.parse(t.date+'T00:00:00Z')+(Number(t.time.slice(0,2))*60+Number(t.time.slice(3)))*60000,a=start(task),b=a+Number(task.duration)*60000;return this.db.tasks.filter(t=>t.id!==task.id&&!t.deletedAt&&t.householdId===task.householdId&&t.helperId===task.helperId&&start(t)<b&&start(t)+Number(t.duration)*60000>a);},taskTimeChange(e){const v=e.detail.value;if(!Array.isArray(v)||v.length!==2)return;const h=Number(v[0]),m=Number(v[1]);if(!Number.isInteger(h)||h<0||h>23||!Number.isInteger(m)||m<0||m>=taskMinutes.length)return;const time=String(h).padStart(2,'0')+':'+taskMinutes[m],task=this.db.tasks.find(t=>t.id===e.currentTarget.dataset.id&&t.householdId===this.db.householdId&&t.helperId===this.db.helperId&&!t.deletedAt);if(!task||time===task.time)return;return this.requestTaskTimeChange(task,time);},async requestTaskTimeChange(task,time){const house=this.db.householdId,old=task.time,start=t=>Date.parse(t.date+'T00:00:00Z')+(Number(t.time.slice(0,2))*60+Number(t.time.slice(3)))*60000,a=start({...task,time}),b=a+task.duration*60000,conflicts=this.db.tasks.filter(t=>t.id!==task.id&&!t.deletedAt&&t.householdId===house&&t.helperId===task.helperId&&start(t)<b&&start(t)+t.duration*60000>a);if(conflicts.length&&!await this.confirmTimeOverlap(conflicts))return;if(house!==this.db.householdId)return;task=this.db.tasks.find(t=>t.id===task.id&&t.householdId===house&&!t.deletedAt);if(!task||task.time!==old)return;if(!task.rootId&&Recurrence.recurring.includes(task.repeat))task.repeatTime=task.repeatTime||old;task.time=time;task.timeUpdatedAt=new Date().toISOString();this.refresh();},digestTimeChange(e){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.detail.value))return;this.db.settings[this.db.householdId].digestTime=e.detail.value;this.refresh();},
 previewDigest(){this.openDailyBoard();},
 onShareAppMessage(event){
 if(event?.from!=='button')return TaskShare.appCard();
 const dataset=event.target?.dataset;
 if(dataset?.payrollShare){
  const card=this._payrollCard;
  if(this.data.route==='summary'&&this.data.payrollMode&&card&&(!card.expiresAt||card.expiresAt>Date.now())&&
     card.house===this.data.payrollHouse&&card.helper===this.data.payrollHelper&&card.actor===this.data.payrollActor){
   return {title:card.title,path:card.path,...(card.imageUrl?{imageUrl:card.imageUrl}:{})};
  }
  this.clearPayrollCard();
  return {title:'工資單連結已失效',path:'/pages/payroll-shared/index'};
 }
 if(dataset?.appShare==='trial'&&this.data.familyTrialCodeOpen&&this.data.familyTrialToken)return {...TaskShare.appCard(),title:'邀請你試用 HelperHelp',imageUrl:this.data.familyTrialCode,path:'/pages/entry/index?trialRef='+encodeURIComponent(this.data.familyTrialToken)};
 if(dataset?.appShare==='friends')return TaskShare.appCard();
 if(dataset?.inviteShare){
  const invite=this.data.currentInvite,role=invite?.targetRole,token=invite?.linkToken;
  if(this.data.route!=='invite'||!['helper','employer'].includes(role)||!token||
     dataset.inviteToken!==token||dataset.inviteHousehold!==invite.householdId||
     invite.householdId!==this.db.householdId||dataset.inviteRole!==role||
     role!==this.data.inviteRole||!this.canInviteMembers(role)||invite.revoked)return TaskShare.appCard();
  return {title:InviteEntry.shareTitle(invite),path:'/'+role+'/pages/home/home?inviteCode='+encodeURIComponent(token),imageUrl:InviteEntry.shareImage(invite)};
 }
 if(!dataset?.recordShare)return TaskShare.appCard();
 let p=dataset.recordShare==='saved'?this.savedSharePayload:null;const task=dataset.recordShare==='task'&&this.db.tasks.find(x=>x.id===(dataset.id||this.shareTaskId)&&x.householdId===this.db.householdId&&!x.deletedAt);if(task){p={kind:'task',taskId:task.id,householdId:task.householdId,helperId:task.helperId,title:task.title,titleEn:task.titleEn,titleZh:task.titleZh||task.zh,date:task.date,time:task.time,duration:task.duration,repeat:task.repeat,status:task.status,lang:this.db.lang,summary:this.title(task)+' · '+task.date+' '+task.time+' · '+task.duration+' min'};}if(p&&p.kind==='task')return TaskShare.card({...p,employerName:this.taskShareSenderName(),helperName:this.taskShareRecipientName(p)});return p?{title:p.summary,path:'/pages/shared/index?payload='+encodeURIComponent(JSON.stringify(p))}:TaskShare.appCard();} 
},'employer'),'employer'));
