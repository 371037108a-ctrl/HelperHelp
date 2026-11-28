(function(){
const mask=document.getElementById('identity-loading-a');if(!mask)return;
const role=localStorage.getItem('home-work-role');let lang='zh';
try{const profile=JSON.parse(localStorage.getItem('home-work-'+role+'-v1')||'null');lang=profile?.lang||'zh';}catch(e){}
const page={data:{lang},setData(patch){Object.assign(this.data,patch);mask.querySelector('.connection-loading-title').textContent=this.data.loadingTipTitle||'';mask.querySelector('.connection-loading-subtitle').textContent=this.data.loadingTipSubtitle||'';mask.querySelectorAll('.loading-tip-copy').forEach(el=>el.classList.toggle('is-leaving',this.data.loadingTipPhase==='leaving'));}};
const controller=LoadingTips.create(page,{role});
const update=()=>controller.sync(mask.isConnected&&!document.hidden);
const observer=new MutationObserver(()=>{if(!mask.isConnected){controller.stop();observer.disconnect();document.removeEventListener('visibilitychange',update);}});
observer.observe(document.body,{childList:true,subtree:true});document.addEventListener('visibilitychange',update);window.addEventListener('pagehide',()=>{controller.stop();observer.disconnect();document.removeEventListener('visibilitychange',update);},{once:true});update();
})();
