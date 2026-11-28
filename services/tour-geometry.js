(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TourGeometry=factory();})(typeof window!=='undefined'?window:this,function(){
function fit(rect,card,clip,info){
 if(!rect||!rect.width||!rect.height)return null;
 const w=info.windowWidth||375,h=info.windowHeight||700;
 const left=Math.max(0,rect.left,clip?.left||0),top=Math.max(0,rect.top,clip?.top||0);
 const right=Math.min(w,rect.left+rect.width,clip?.right??w),bottom=Math.min(h,rect.top+rect.height,clip?.bottom??h);
 if(right-left<1||bottom-top<1)return null;
 const safeTop=Math.max(12,(info.statusBarHeight||0)+8),safeBottom=Math.max(12,h-(info.safeArea?.bottom??h));
 const cardHeight=Math.min(card?.height||210,h-safeTop-safeBottom-16),limit=h-safeBottom-cardHeight;
 const below=bottom+16,above=top-cardHeight-16;
 let cardTop=below<=limit?below:above>=safeTop?above:Math.max(safeTop,Math.min(limit,top>h/2?above:below));
 let radius=parseFloat(rect['border-radius']||0)||0;if(String(rect['border-radius']).includes('%'))radius=radius*Math.min(rect.width,rect.height)/100;
 return {tourX:left,tourY:top,tourWidth:right-left,tourHeight:bottom-top,tourRadius:Math.min(radius,(right-left)/2,(bottom-top)/2),tourCardTop:cardTop,tourSpotReady:true,tourCardReady:true};
}
function local(rect,origin,sx=1,sy=1){if(!rect)return null;const left=(rect.left-(origin?.left||0))/sx,top=(rect.top-(origin?.top||0))/sy,width=rect.width/sx,height=rect.height/sy;return {...rect,left,top,width,height,right:left+width,bottom:top+height};}
const ids={'.today-add':'tour-target-add','.recurring-tour-entry':'tour-target-templates','.expense-dock .primary':'helper-tour-expense','.language':'helper-tour-language','.tabs':'tour-target-tabs','.creative-overview':'tour-target-overview','.profile-card':'tour-target-profile','.handbook-tour-entry':'tour-target-handbook'};
function wrap(p){if(p._tourGeometryInstalled)return p;p._tourGeometryInstalled=true;
 const hide=p.onHide,unload=p.onUnload,resize=p.onResize;
 function stop(page){page._tourGeometryToken=(page._tourGeometryToken||0)+1;clearTimeout(page._tourGeometryTimer);}
 p.fitTourGeometry=fit;
 p.measureTourHighlight=function(token){
  if(!this.data.tourOpen||token!==this._tourGeometryToken)return;
  const step=this.tourSteps[this.data.tourIndex];if(!step)return;
  const q=wx.createSelectorQuery().in(this);q.select(step[1]).fields({rect:true,size:true,computedStyle:['border-radius']});q.select('.tour-card').boundingClientRect();q.select('.main-scroll').boundingClientRect();q.select('.tour-overlay').boundingClientRect();q.select('.bottom-nav').boundingClientRect();
  q.exec(rows=>{if(!this.data.tourOpen||token!==this._tourGeometryToken)return;const [target,card,scroller,overlay,nav]=rows||[];if(!overlay){this._tourGeometryTimer=setTimeout(()=>this.measureTourHighlight(token),100);return;}
   const r=local(target,overlay),c=local(scroller,overlay),n=local(nav,overlay),info=wx.getWindowInfo();
   const inScroll=!['.today-add','.expense-dock .primary','.language'].includes(step[1]);
   const clip=inScroll&&c?{...c,bottom:Math.min(c.bottom,n?.top??overlay.height)}:null;
   if(r&&clip&&r.height<=clip.bottom-clip.top&&(r.top<clip.top-1||r.bottom>clip.bottom+1)&&ids[step[1]]){this.setData({tourScrollTarget:''},()=>{if(this.data.tourOpen&&token===this._tourGeometryToken)this.setData({tourScrollTarget:ids[step[1]]});});}
   const fitted=fit(r,card,clip,{...info,windowWidth:overlay.width,windowHeight:overlay.height,statusBarHeight:Math.max(0,(info.statusBarHeight||0)-overlay.top),safeArea:{bottom:overlay.height-Math.max(0,(info.windowHeight||overlay.height)-(info.safeArea?.bottom??info.windowHeight??overlay.height))}});
   const patch=fitted||{tourSpotReady:false,tourCardReady:true,tourCardTop:Math.max(60,overlay.height-(card?.height||220)-30)};
   if(Object.keys(patch).some(k=>typeof patch[k]==='number'?Math.abs((this.data[k]??-999)-patch[k])>.35:this.data[k]!==patch[k]))this.setData(patch);
   this._tourGeometryTimer=setTimeout(()=>this.measureTourHighlight(token),220);
  });
 };
 p.showTourStep=function(){stop(this);const token=this._tourGeometryToken,step=this.tourSteps[this.data.tourIndex];if(!step)return;
  this.navigate(step[0]);this.setData({tourOpen:true,tourSpotReady:false,tourCardReady:false,tourTitle:step[2],tourCopy:step[3],tourScrollTarget:ids[step[1]]||'',tourScrollTop:0},()=>{
   const ready=()=>{this._tourGeometryTimer=setTimeout(()=>this.measureTourHighlight(token),60);};if(wx.nextTick)wx.nextTick(ready);else ready();
  });
 };
 const end=p.endTour;p.endTour=function(){stop(this);return end?.apply(this,arguments);};
 p.onHide=function(){stop(this);return hide?.apply(this,arguments);};
 const show=p.onShow;p.onShow=function(){const result=show?.apply(this,arguments);if(this.data.tourOpen)this.showTourStep();return result;};
 p.onResize=function(){const result=resize?.apply(this,arguments);if(this.data.tourOpen){stop(this);this.measureTourHighlight(this._tourGeometryToken);}return result;};
 p.onUnload=function(){stop(this);return unload?.apply(this,arguments);};return p;
}
const stepsByRole={"employer":[["today",".today-add","每日安排 / Daily flow","新增工作或記錄花費，從這裡開始。"],["me",".recurring-tour-entry","定期待辦管理 / Recurring to-dos","一次設定工作與每日、每週重複規則，之後自動按規則生成待辦，不用反覆添加。 Set it once; daily or weekly tasks repeat automatically."],["summary",".tabs","工作與花費 / Records","按日期切換工作與花費紀錄。"],["summary",".creative-overview","每日概覽 / Daily overview","查看完成進度與支出總額，下方展開明細。"],["me",".profile-card","我的 / Me","管理個人資料與通知偏好。"],["help",".handbook-tour-entry","入屋手冊 / Home handbook","按分類勾選適合你家的規則，與佣工共同確認，再一次導出 Word 轉發。 Choose rules for your home, agree them with your helper, and export one Word file to share."]],"helper":[["today",".language","Choose your language","Select English or 中文 for menus, instructions and task updates. You can change this anytime."],["today",".expense-dock .primary","每日安排 / Daily flow","新增工作或記錄花費，從這裡開始。"],["summary",".tabs","工作與花費 / Records","按日期切換工作與花費紀錄。"],["summary",".creative-overview","每日概覽 / Daily overview","查看完成進度與支出總額，下方展開明細。"],["me",".profile-card","我的 / Me","查看個人資料，管理家庭連接。 View your profile and household connection."]]};
return {fit,local,wrap,ids,steps:role=>stepsByRole[role]||[]};
});
