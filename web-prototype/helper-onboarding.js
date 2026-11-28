(()=>{
const key='tour-helper-v5',phone=document.querySelector('.phone');
const steps=[['today','.language','Choose your language','Select English or 中文 for menus, instructions and task updates. You can change this anytime.'],['today','.expense-dock .primary','每日安排 / Daily flow','新增工作或記錄花費，從這裡開始。'],['summary','.tabs','工作與花費 / Records','按日期查看工作與花費。'],['summary','.creative-overview','每日概覽 / Overview','查看完成進度、支出總額與明細。'],['me','.profile-card','我的 / Me','管理個人資料與通知偏好。']];
window.replayIntroduction=()=>{
 let index=0,token=0,mask,observer;
 const changes=new MutationObserver(()=>requestAnimationFrame(layout));changes.observe(document.getElementById('app-root'),{childList:true,subtree:true});
 __page.setData({tourOpen:true,previewWithoutHouse:false,connectionPromptOpen:false});
 function close(){token++;observer?.disconnect();changes.disconnect();mask?.remove();localStorage.setItem(key,'1');wx.setStorageSync(key,true);__page.setData({tourOpen:false});__page.finishOnboarding();}
 function localRect(element){const b=phone.getBoundingClientRect(),r=element.getBoundingClientRect(),sx=b.width/phone.offsetWidth||1,sy=b.height/phone.offsetHeight||1;const left=(r.left-b.left)/sx-phone.clientLeft,top=(r.top-b.top)/sy-phone.clientTop;return {left,top,width:r.width/sx,height:r.height/sy,right:left+r.width/sx,bottom:top+r.height/sy,'border-radius':getComputedStyle(element).borderRadius};}
 function layout(){if(!mask?.isConnected)return;const target=phone.querySelector(steps[index][1]);if(!target)return;const scroller=target.closest('.main-scroll');
  const card=mask.querySelector('.web-tour-card'),spot=mask.querySelector('.web-tour-circle');
  const fit=__page.fitTourGeometry(localRect(target),{height:card.offsetHeight},scroller?localRect(scroller):null,{windowWidth:phone.clientWidth,windowHeight:phone.clientHeight,statusBarHeight:28,safeArea:{bottom:phone.clientHeight-12}});
  if(!fit)return;Object.assign(spot.style,{left:fit.tourX+'px',top:fit.tourY+'px',width:fit.tourWidth+'px',height:fit.tourHeight+'px',borderRadius:fit.tourRadius+'px'});card.style.top=fit.tourCardTop+'px';mask.style.visibility='visible';
 }
 function show(){const mine=++token;mask?.remove();__page.navigate(steps[index][0]);
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(token!==mine)return;
   const step=steps[index],target=phone.querySelector(step[1]),scroller=target?.closest('.main-scroll');
   if(scroller&&target){const r=target.getBoundingClientRect(),s=scroller.getBoundingClientRect();if(r.top<s.top)scroller.scrollTop-=s.top-r.top;if(r.bottom>s.bottom)scroller.scrollTop+=r.bottom-s.bottom;}
   mask=document.createElement('div');mask.className='web-tour-mask';mask.style.cssText='visibility:hidden;overflow:hidden';
   mask.innerHTML='<div class="web-tour-circle"></div><div class="web-tour-card"><small>'+(index+1)+' / 5</small><h3>'+step[2]+'</h3><p>'+step[3]+'</p><div class="web-tour-actions"><button class="skip">跳過 / Skip</button><button class="next">'+(index===steps.length-1?'開始 / Start':'下一步 / Next')+'</button></div></div>';
   phone.append(mask);const card=mask.querySelector('.web-tour-card');card.style.cssText='max-height:'+Math.max(180,phone.clientHeight-90)+'px;overflow:auto;box-sizing:border-box';
   if(index===0){const choices=document.createElement('div');choices.style.cssText='display:flex;gap:12px;margin:12px 0';for(const [lang,label] of [['en','English'],['zh','中文']]){const button=document.createElement('button');button.textContent=label;button.style.cssText='flex:1;padding:10px;border:1px solid #d4e3c0;border-radius:7px;background:#e0efba;color:#31552d';button.onclick=()=>{__page.language({currentTarget:{dataset:{lang}}});requestAnimationFrame(()=>requestAnimationFrame(layout));};choices.append(button);}card.querySelector('.web-tour-actions').before(choices);}
   mask.querySelector('.skip').onclick=close;mask.querySelector('.next').onclick=()=>{if(++index===steps.length)close();else show();};
   layout();observer?.disconnect();observer=new ResizeObserver(layout);observer.observe(phone);observer.observe(card);if(target)observer.observe(target);document.fonts.ready.then(layout);
  }));
 }
 show();
};
const query=new URLSearchParams(location.search),incoming=String(query.get('inviteCode')||'').trim().toUpperCase();
if(incoming){setTimeout(()=>{__page.setData({tourOpen:false,connectionPromptOpen:false,route:'welcome',code:incoming});__page.join();},250);}
else if(!localStorage.getItem(key))window.replayIntroduction();else{wx.setStorageSync(key,true);__page.showConnectionPrompt();}
})();
