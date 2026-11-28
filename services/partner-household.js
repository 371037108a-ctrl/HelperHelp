function install(page, call) {
 const cloudHouse=page.applyCloudHouse;
 const navigate=page.navigate;
 const show=page.onShow;
 page.syncPartnerHousehold=async function() {
  const house=this.db?.householdId, route=this.data.route;
  if(!this.cloudVerified||!house||!['me','today'].includes(route))return;
  const key=house+'|'+route;
  const now=Date.now();
  if(this._partnerLookup===key&&now-this._partnerLookupAt<60000)return;
  this._partnerLookup=key;this._partnerLookupAt=now;
  try {
   const state=await call('partnerHome',{householdId:house,visit:route==='today'});
   if(this.db.householdId!==house)return;
   this.setData({partnerAvailable:!!state.canManage,partnerAd:state.ad||null});
   if(route==='me'&&this.data.route==='me'&&state.ad)call('partnerAdView',{householdId:house}).catch(()=>{});
   if(!state.surveyDue||this.data.route!=='today')return;
   const zh=this.db.lang==='zh';
   wx.showActionSheet({
    alertText:zh?'你對目前的佣工滿意嗎？':'Are you happy with your current helper?',
    itemList:zh?['滿意','一般','不滿意','暫不回答']:['Satisfied','Neutral','Dissatisfied','Not now'],
    success:({tapIndex})=>call('partnerSurvey',{householdId:house,answer:['satisfied','neutral','dissatisfied','skipped'][tapIndex]}).catch(()=>{}),
    fail:()=>call('partnerSurvey',{householdId:house,answer:'skipped'}).catch(()=>{})
   });
  } catch (_) {
   if(this.db?.householdId===house)this.setData({partnerAvailable:false,partnerAd:null});
  }
 };
 page.applyCloudHouse=function(...args){
  const before=this.db?.householdId;
  const result=cloudHouse.apply(this,args);
  if(before!==this.db.householdId)this.setData({partnerAvailable:false,partnerAd:null});
  this.syncPartnerHousehold();return result;
 };
 page.onShow=function(...args){const result=show?.apply(this,args);this.syncPartnerHousehold();return result;};
 page.navigate=function(...args){const result=navigate.apply(this,args);this.syncPartnerHousehold();return result;};
 page.openPartnerHousehold=function(){
  if(!this.db?.householdId)return;
  wx.navigateTo({url:'/pages/partner/index?house='+encodeURIComponent(this.db.householdId)+'&lang='+this.db.lang});
 };
 page.openPartnerAd=function(){
  const house=this.db?.householdId;if(!house)return;
  call('partnerAdClick',{householdId:house}).catch(()=>{});
  if(this.data.partnerAvailable)this.openPartnerHousehold();
  else if(this.data.partnerAd)wx.showModal({title:this.data.partnerAd.name,content:this.data.partnerAd.caption||this.data.partnerAd.headline,showCancel:false});
 };
}
module.exports={install};
