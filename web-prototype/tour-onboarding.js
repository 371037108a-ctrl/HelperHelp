(()=>{
const role=document.currentScript.dataset.role,key='tour-'+role+'-v5',phone=document.querySelector('.phone');let dispose;
window.replayIntroduction=()=>{
 dispose?.();let index=0,token=0,mask,raf=0,resizeObserver;const steps=TourGeometry.steps(role);
 __page._webTourActive=true;phone.classList.add('web-tour-active');__page.setData({tourOpen:role==='helper',previewWithoutHouse:false,connectionPromptOpen:false,journeyOpen:false,firstTaskGuideOpen:false});
 function cleanup(){token++;cancelAnimationFrame(raf);mutations.disconnect();resizeObserver?.disconnect();phone.removeEventListener('scroll',queue,true);phone.removeEventListener('load',queue,true);window.removeEventListener('resize',queue);mask?.remove();phone.classList.remove('web-tour-active');__page._webTourActive=false;__page.setData({tourOpen:false});}
 dispose=cleanup;
 function close(handbook=false){cleanup();localStorage.setItem(key,'1');wx.setStorageSync(key,true);__page.finishOnboarding();if(handbook){__page.setData({journeyOpen:false,connectionPromptOpen:false});__page.openHandbook();}}
 function rect(element){const m=mask.getBoundingClientRect(),sx=m.width/mask.offsetWidth||1,sy=m.height/mask.offsetHeight||1;return TourGeometry.local(element.getBoundingClientRect(),m,sx,sy);}
 function layout(){raf=0;if(!mask?.isConnected)return;const step=steps[index],target=phone.querySelector(step[1]),card=mask.querySelector('.web-tour-card'),spot=mask.querySelector('.web-tour-circle');
  const scroller=target?.closest('.main-scroll'),nav=phone.querySelector('.bottom-nav');
  if(scroller&&target){const t=target.getBoundingClientRect(),s=scroller.getBoundingClientRect(),bottom=Math.min(s.bottom,nav?.getBoundingClientRect().top??s.bottom),available=bottom-s.top;if(t.height>available){if(Math.abs(t.top-s.top)>1)scroller.scrollTop+=t.top-s.top;}else if(t.top<s.top-1)scroller.scrollTop-=s.top-t.top;else if(t.bottom>bottom+1)scroller.scrollTop+=t.bottom-bottom;}
  let clip=scroller?rect(scroller):null;
  if(clip&&nav)clip.bottom=Math.min(clip.bottom,rect(nav).top);
  const fit=TourGeometry.fit(target?{...rect(target),'border-radius':getComputedStyle(target).borderRadius}:null,{height:card.offsetHeight},clip,{windowWidth:mask.clientWidth,windowHeight:mask.clientHeight,statusBarHeight:28,safeArea:{bottom:mask.clientHeight-12}});
  spot.hidden=!fit;mask.classList.toggle('is-waiting',!fit);if(fit){Object.assign(spot.style,{left:fit.tourX+'px',top:fit.tourY+'px',width:fit.tourWidth+'px',height:fit.tourHeight+'px',borderRadius:fit.tourRadius+'px'});card.style.top=fit.tourCardTop+'px';}else card.style.top=Math.max(50,mask.clientHeight-card.offsetHeight-24)+'px';mask.style.visibility='visible';
 }
 function queue(){if(!raf)raf=requestAnimationFrame(layout);}
 const mutations=new MutationObserver(queue);mutations.observe(document.getElementById('app-root'),{childList:true,subtree:true});phone.addEventListener('scroll',queue,true);phone.addEventListener('load',queue,true);window.addEventListener('resize',queue);
 function show(){const mine=++token;mask?.remove();resizeObserver?.disconnect();const step=steps[index];__page.navigate(step[0]);requestAnimationFrame(()=>requestAnimationFrame(()=>{if(mine!==token)return;
  const target=phone.querySelector(step[1]),scroller=target?.closest('.main-scroll');if(scroller&&target){const t=target.getBoundingClientRect(),s=scroller.getBoundingClientRect(),n=phone.querySelector('.bottom-nav')?.getBoundingClientRect(),bottom=Math.min(s.bottom,n?.top??s.bottom);if(t.top<s.top)scroller.scrollTop-=s.top-t.top;else if(t.bottom>bottom)scroller.scrollTop+=t.bottom-bottom;}
  mask=document.createElement('div');mask.className='web-tour-mask';mask.style.visibility='hidden';mask.innerHTML='<div class="web-tour-circle"></div><div class="web-tour-card"><small></small><h3></h3><p></p><div class="web-tour-actions"><button class="skip">跳過 / Skip</button><button class="next"></button></div></div>';
  mask.querySelector('small').textContent=(index+1)+' / '+steps.length;mask.querySelector('h3').textContent=step[2];mask.querySelector('p').textContent=step[3];mask.querySelector('.next').textContent=index===steps.length-1?(role==='employer'?'查看手冊 / Open handbook':'開始 / Start'):'下一步 / Next';
  phone.append(mask);const card=mask.querySelector('.web-tour-card');card.style.cssText='box-sizing:border-box;max-height:'+Math.max(140,mask.clientHeight-90)+'px;overflow:auto;';
  if(role==='helper'&&index===0){const choices=document.createElement('div');choices.className='tour-language-options';for(const [lang,label] of [['en','English'],['zh','中文']]){const button=document.createElement('button');button.textContent=label;button.onclick=()=>__page.language({currentTarget:{dataset:{lang}}});choices.append(button);}card.querySelector('.web-tour-actions').before(choices);}
  mask.querySelector('.skip').onclick=()=>close();mask.querySelector('.next').onclick=()=>{if(++index===steps.length)close(role==='employer');else show();};
  layout();resizeObserver=new ResizeObserver(queue);resizeObserver.observe(phone);resizeObserver.observe(card);if(target)resizeObserver.observe(target);document.fonts.ready.then(queue);
 }));}
 show();
};
window.addEventListener('pagehide',()=>dispose?.());
if(window.__dailyBoardDesignPreview||new URLSearchParams(location.search).has('firstTaskPreview'))return;
const incoming=new URLSearchParams(location.search).get('inviteCode');if(incoming)return;
if(!localStorage.getItem(key))window.replayIntroduction();else{wx.setStorageSync(key,true);__page.showConnectionPrompt();}
})();
