(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.CreatorProfile=factory();})(typeof window!=='undefined'?window:this,function(){
const clean=v=>String(v||'').trim();
function state(p){const h=(p.db?.households||[]).find(h=>h.id===p.db.householdId),id=p.db?.employerId,editable=!h||!!id&&(h.creatorId||h.employers?.[0]?.id)===id;const name=h?clean(h.employers?.find(x=>x.id===id)?.name):'',householdName=h?clean(h.name):'';return {h,id,editable,missing:editable&&(!name||!householdName),name,householdName};}
function install(p,adapter={}){
 if(p._creatorProfileInstalled)return p;p._creatorProfileInstalled=true;
 const refresh=p.refresh,invite=p.openInvite,fromToday=p.inviteFromToday,generate=p.generateInvite,fallback=p.showFallbackInviteCode,share=p.shareInvitationLink,hide=p.onHide,unload=p.onUnload,show=p.onShow;
 function stopDemo(page){clearTimeout(page._emptyDemoTimer);page._emptyDemoTimer=null;page._emptyDemoActive=false;}
 function syncDemo(page){const visible=page.data.route==='today'&&!page.data.todayHasTasks;if(!visible){stopDemo(page);return;}if(page._emptyDemoActive)return;page._emptyDemoActive=true;const reduced=()=>typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;const next=done=>{if(!page._emptyDemoActive)return;page.setData({emptyDemoDone:reduced()||done});if(!reduced())page._emptyDemoTimer=setTimeout(()=>next(!done),done?3600:5400);};next(false);}
 function stopHint(page){clearTimeout(page._inviteHintTimer);if(page.data.inviteHintMotion)page.setData({inviteHintMotion:false});}
 p.updateCreatorProfileState=function(){if(!this.db)return;syncDemo(this);const s=state(this),patch={creatorProfileEditable:s.editable,creatorProfileMissing:s.missing,setupNeedsHouse:!s.h,setupNeedsProfile:s.missing,setupInviteTitle:!s.h?(this.db.lang==='zh'?'先创建家庭，再邀请佣工':'Create your household, then invite a helper'):s.missing?(this.db.lang==='zh'?'补全家庭信息后，即可邀请佣工':'Complete your household details to invite a helper'):(this.db.lang==='zh'?'邀請佣工加入家庭':'Invite a helper to join your household'),setupInviteAction:!s.h?(this.db.lang==='zh'?'创建家庭并邀请佣工':'Create household and invite'):s.missing?(this.db.lang==='zh'?'补全信息并邀请佣工':'Complete details and invite'):(this.db.lang==='zh'?'现在就去添加佣工':'Add a helper now')};if(!s.h){patch.creatorProfileDisplayName=this.db.lang==='zh'?'待补全':'Complete your details';patch.creatorProfileDisplayHouse=this.db.lang==='zh'?'我的家庭':'My household';}else{patch.creatorProfileDisplayName=s.name||this.db.lang==='zh'&&'待补全'||'Complete your details';patch.creatorProfileDisplayHouse=s.householdName||this.db.lang==='zh'&&'我的家庭'||'My household';}if(Object.keys(patch).some(k=>this.data[k]!==patch[k]))this.setData(patch);
  const lastRemoval=(s.h?.pairingHistory||[]).reduce((latest,event)=>
   ['helper_unbound','helper_left'].includes(event.type)?Math.max(latest,Number(event.createdAt||event.at)||0):latest,Number(s.h?.lastHelperRemovalAt)||0);
  const key=[this.db.employerId||'new',this.db.householdId||'new',lastRemoval].join('|');
  if(this._inviteHintVisitKey!==key){stopHint(this);this._inviteHintVisitKey=key;this._inviteHintPlayed=false;}
  const eligible=this.data.route==='today'&&!this.data.helpers?.length&&(this.data.canInvite||s.missing)&&
   !this.data.householdLeft&&!this.data.sheet&&!this.data.tourOpen&&!this._webTourActive&&!this.data.connectionPromptOpen&&
   !this.data.cloudLoading&&!this.data.creatorProfileOpen;
  if(!eligible){stopHint(this);return;}
  const seenKey='invite-hint-focus-v3-'+key;
  if(!this._inviteHintPlayed&&!wx.getStorageSync(seenKey)){
   this._inviteHintPlayed=true;
   wx.setStorageSync(seenKey,true);
   this.setData({inviteHintMotion:true});
   this._inviteHintTimer=setTimeout(()=>this.setData({inviteHintMotion:false}),4300);
  }
 };
 p.openCreatorProfile=function(options={}){const s=state(this);if(!s.editable)return;this._creatorProfileResume=typeof options.resume==='function'?options.resume:null;this._creatorProfileContext={householdId:s.h?.id||'',actorId:s.id||''};this._creatorProfileRequest=this._creatorProfileRequest||'profile-'+Date.now()+'-'+Math.random().toString(36).slice(2,12);stopHint(this);this.setData({creatorProfileOpen:true,creatorReferralAvailable:!s.h&&!(this.db.households||[]).length&&!wx.getStorageSync('helperhelp-first-household-profile-saved'),creatorProfileCreating:!!options.creating,creatorProfileContinue:!!this._creatorProfileResume,creatorReferralCode:wx.getStorageSync('helperhelp-creator-referral-prefill')||'',creatorProfileName:s.name,creatorProfileHouse:s.householdName,creatorProfileError:'',creatorProfileBusy:false,connectionPromptOpen:false,journeyOpen:false,firstTaskGuideOpen:false,sheet:''});};
 p.closeCreatorProfile=function(){if(this.data.creatorProfileBusy)return;this._creatorProfileResume=null;this.setData({creatorProfileOpen:false});};
 p.creatorProfileInput=function(e){const field=e.currentTarget.dataset.field;if(!['creatorProfileName','creatorProfileHouse','creatorReferralCode'].includes(field))return;this.setData({[field]:String(e.detail.value||'').slice(0,field==='creatorProfileName'?60:50),creatorProfileError:''});};
 function guard(page,resume){if(!state(page).missing)return false;page.openCreatorProfile({resume});return true;}
 p.openInvite=function(){const args=arguments;if(guard(this,()=>invite.apply(this,args)))return;return invite.apply(this,args);};
 p.inviteFromToday=function(){const args=arguments;if(guard(this,()=>this.openInvite()))return;return fromToday.apply(this,args);};
 if(generate)p.generateInvite=function(){const args=arguments;if(guard(this,()=>generate.apply(this,args)))return;return generate.apply(this,args);};
 if(fallback)p.showFallbackInviteCode=function(){const args=arguments;if(guard(this,()=>fallback.apply(this,args)))return;return fallback.apply(this,args);};
 if(share)p.shareInvitationLink=function(){const args=arguments;if(guard(this,()=>this.openInvite()))return;return share.apply(this,args);};
 p.saveCreatorProfile=async function(){if(this.data.creatorProfileBusy)return;const s=state(this),name=clean(this.data.creatorProfileName),householdName=clean(this.data.creatorProfileHouse),context=this._creatorProfileContext||{},zh=this.db.lang==='zh';
  const referralCode=this.data.creatorReferralAvailable?clean(this.data.creatorReferralCode).toUpperCase():'';
  if(!name||!householdName||name.length>60||householdName.length>50){this.setData({creatorProfileError:zh?'请填写你的称呼和家庭名称。':'Enter your name and household name.'});return;}
  if(!s.editable||(s.h?.id||'')!==context.householdId||(s.id||'')!==context.actorId){this.setData({creatorProfileError:zh?'家庭已变化，请关闭后重试。':'Your household changed. Close this and try again.'});return;}
  this.setData({creatorProfileBusy:true,creatorProfileError:''});try{
   if(referralCode&&this._capturedCreatorReferral!==referralCode){
    if(!/^(?:\d{6}|V-[A-F0-9]{12})$/.test(referralCode))throw Error(zh?'請輸入有效的 6 位數字推薦碼':'Enter a valid six-digit referral code.');
    const referral=await require('./pairing-cloud').call('partnerCapture',{ordinaryCode:referralCode});
    if(referral.alreadyCreatedHousehold)throw Error(zh?'您已經建立家庭，無法使用推薦。':'You have already created a household and cannot use this referral.');
    if(!referral.referralReady)throw Error(zh?'推薦碼無效或已有推薦歸屬':'Referral code unavailable');
    this._capturedCreatorReferral=referralCode;
    wx.setStorageSync('helperhelp-partner-referral-ready',true);
   }
   if(adapter.save)await adapter.save.call(this,{householdId:context.householdId,name,householdName,requestId:this._creatorProfileRequest});
   else{const id=s.id||'employer-'+Date.now();let h=s.h;this.db.employerId=id;this.db.employerName=name;if(h){h.name=householdName;h.employers=h.employers.map(x=>x.id===id?{...x,name}:x);}else{h={id:'house-'+Date.now(),name:householdName,createdAt:Date.now(),creatorId:id,role:'employer',employers:[{id,name}],helpers:[]};this.db.households.push(h);this.db.householdId=h.id;this.db.helperId='';this.db.settings[h.id]={quiet:true,from:'22:00',to:'07:00',dailyDigest:true,digestTime:'20:00'};}this.db.onboarded=true;wx.setStorageSync('home-work-unified-v1',this.db);this.refresh();}
   if(!context.householdId){wx.setStorageSync('helperhelp-first-household-profile-saved',true);wx.removeStorageSync?.('helperhelp-creator-referral-prefill');}
   this._creatorProfileRequest='';const resume=this._creatorProfileResume;this._creatorProfileResume=null;this.setData({creatorProfileOpen:false,creatorProfileBusy:false});this.refresh();if(this.data.creatorProfileCreating){this.setData({creatorProfileCreating:false});this.navigate('today');}if(resume)resume();
  }catch(e){this.setData({creatorProfileBusy:false,creatorProfileError:e.message||(zh?'保存失败，请重试。':'Unable to save. Try again.')});}
 };
 p.refresh=function(){const result=refresh.apply(this,arguments);this.updateCreatorProfileState();return result;};
 p.onHide=function(){stopDemo(this);stopHint(this);return hide?.apply(this,arguments);};p.onUnload=function(){stopDemo(this);stopHint(this);return unload?.apply(this,arguments);};
 p.onShow=function(){const result=show?.apply(this,arguments);if(this.db)syncDemo(this);return result;};
 if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{stopDemo(p);stopHint(p);},{once:true});
 return p;
}
return {install,state};
});
