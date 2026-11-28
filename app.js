const config=require('./services/cloud-config');
App({
  globalData:{prototype:false,cloudEnvironment:config.env,cloudEnabled:false},
  onLaunch(){
    if(wx.cloud){
      wx.cloud.init({env:config.env,traceUser:true});
      this.globalData.cloudEnabled=true;
    }
  },
  onShow(){
    if(!this.globalData.cloudEnabled)return;
    const pages=getCurrentPages();
    const householdId=pages[pages.length-1]?.db?.householdId;
    const session=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    wx.cloud.callFunction({
      name:'pairing',config:{env:config.env},
      data:{action:'recordHouseholdForeground',householdId,session}
    }).catch(()=>{});
  }
});
