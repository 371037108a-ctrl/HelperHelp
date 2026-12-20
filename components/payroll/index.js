const Model=require('./model');
const {historyMonthLabel}=require('../../services/history-month');
const Image=require('./image');
const {call}=require('../../services/pairing-cloud');
const {TYPES,money,hkToday}=Model;
const types=TYPES.map(([id,label,color])=>({id,label,color}));
const weekdays=['一','二','三','四','五','六','日'];
const restOptions=[1,2,3,4,5,6,0];
const shortDate=key=>Number(key.slice(5,7))+'月'+Number(key.slice(8,10))+'日';
const display=bill=>({...bill,amount:money(bill.total),
 rows:bill.rows.map(row=>({...row,amount:row.unit===null&&row.count?'待確認':money(row.cents)})),
 extras:bill.extras.map(row=>({...row,amount:money(row.cents)}))});
function joinedDate(value){
 const time=Number(value);
 return Number.isFinite(time)&&time>=Date.UTC(2000,0,1)&&time<=Date.now()?hkToday(time):'';
}
const value=e=>e.detail.value;
const dataset=e=>e.currentTarget.dataset;
Component({
 properties:{reader:{type:Boolean,value:false},lang:{type:String,value:'zh'},house:{type:String,value:''},helper:{type:String,value:''},actor:{type:String,value:''},joined:{type:String,value:''}},
 data:{types,weekdays,editor:null,preview:null,busy:false,selected:'',year:'',historyOpen:false,openMonth:'',extra:null},
 observers:{'house,helper,actor,joined':function(){if(this._ready)this.reload();},lang:function(){if(this._ready&&this.store)this.render();}},
 lifetimes:{attached(){this._ready=true;this.reload();},detached(){this._ready=false;this._generation=(this._generation||0)+1;}},
 methods:{
  reload(){
   const scope=[this.data.actor,this.data.house,this.data.helper,this.data.joined].map(encodeURIComponent);
   const key=this.data.house&&this.data.helper&&this.data.actor?'helperhelp-payroll-v1:'+scope.join(':'):'';
   if(this.store&&this.key===key)return;
   this._generation=(this._generation||0)+1;
   this.key=key;
   const today=hkToday(),period=today.slice(0,7);
   this.holidays=(wx.getStorageSync('helperhelp-hk-holidays-v1')||{}).days||[];
   this.store={...Model.defaults(),...(!this.data.reader&&this.key?wx.getStorageSync(this.key):null)};
   this._issued={};
   this.setData({available:!!this.key,today,period,year:period.slice(0,4),editor:null,preview:null,extra:null,busy:false,openMonth:'',selected:''});
   this.render();
   if(this.key){if(this.data.reader)this.loadStatements();else{this.loadHolidays(today);this.showReminder();}}
  },
  showReminder(){
   if(!this.store.since||!this.data.reminder)return;
   const key=this.key+':reminder:'+this.data.today;
   if(wx.getStorageSync(key))return;
   try{wx.setStorageSync(key,true);}catch(_){return;}
   const generation=this._generation,period=this.data.bill.period;
   wx.showModal({title:'明天發薪',content:period+' 工資單合計 HK$ '+this.data.bill.amount,
    confirmText:'查看工資單',cancelText:'稍後',confirmColor:'#258b59',
    success:result=>{
     if(result.confirm&&this._ready&&this._generation===generation)this.openImage({currentTarget:{dataset:{mode:'save'}}},this.bill(period));
    }});
  },
  async loadStatements(){
   const scope=this.key;
   this.setData({statementLoading:true,statementError:''});
   try{
    const records=[];
    let cursor=0;
    do{
     const result=await call('listPayrollStatements',{householdId:this.data.house,offset:cursor});
     if(!this._ready||this.key!==scope)return;
     records.push(...result.statements);
     cursor=result.nextOffset;
    }while(cursor!==null);
    this._issued=Object.fromEntries(records.map(statement=>[statement.period,statement]));
    this.render();
   }catch(_){if(this._ready&&this.key===scope)this.setData({statementError:'暫時無法載入工資單，請下拉重試。'});}
   finally{if(this._ready&&this.key===scope)this.setData({statementLoading:false});}
  },
  statementFor(bill){
   if(bill.view)return bill;
   const store=this.store;
   const calendar=Model.calendar(this.payrollStore(),bill.period,bill.cutoff)
    .filter(day=>day.valid&&day.color).map(day=>({day:day.day,type:day.type}));
   return {...bill,view:{salary:store.salary,startDay:store.start,rest:store.rest,calendar}};
  },
  async refreshAfterPull(){
   if(!this.key)return;
   if(this.data.reader){this.setData({today:hkToday()});return this.loadStatements();}
   const today=hkToday();
   this.store={...Model.defaults(),...wx.getStorageSync(this.key)};
   this.setData({today,selected:''});
   this.render();
   await this.loadHolidays(today,true);
  },
  async loadHolidays(today,force=false){
   const key='helperhelp-hk-holidays-v1',cached=wx.getStorageSync(key)||{};
   const refreshKey=today.slice(5)==='12-31'?today:today.slice(0,7);
   if(!force&&cached.refreshKey===refreshKey&&cached.days?.length)return;
   const scope=this.key;
   try{
    const {days}=await call('payrollHolidays');
    if(!Array.isArray(days)||!days.length)return;
    wx.setStorageSync(key,{refreshKey,days});
    if(this._ready&&scope===this.key){this.holidays=days;this.render();}
   }catch(_){}
  },
  commit(next){
   if(!this.key)return false;
   try{wx.setStorageSync(this.key,next);}catch(_){this.toast('未能儲存，請重試');return false;}
   this.store=next;this.render();return true;
  },
  toast(title){wx.showToast({title,icon:'none'});},
  payrollStore(){
   return {...this.store,holidays:this.holidays};
  },
  bill(period){
   const saved=this.store.saved[period];
   return saved?.paid?saved:Model.calculate(this.payrollStore(),period,this.data.today);
  },
  historyBills(activePeriod,today){
   const {saved,since,days,extras}=this.store;
   const records=Object.fromEntries(Object.entries(saved).filter(([,bill])=>bill.end<today));
   const firstDay=[joinedDate(this.data.joined),since,...Object.keys(days)].filter(Boolean).sort()[0];
   const firstPeriod=firstDay?Model.periodFor(firstDay,this.store.start):activePeriod;
   const periods=new Set(Object.keys(extras).filter(period=>period<activePeriod));
   for(let period=firstPeriod;period<activePeriod;period=Model.monthKey(period,1))periods.add(period);
   for(const period of periods){
    const record=records[period];
    if(record&&(record.paid||record.cutoff===record.end))continue;
    const bill=this.bill(period);
    if(bill.end<today)records[period]=bill;
   }
   return records;
  },
  render(){
   const {period,today,year}=this.data;
   const reader=this.data.reader,issued=this._issued||{},store=this.store;
   const activePeriod=Model.periodFor(today,store.start);
   const current=reader?Object.values(issued).find(record=>record.start<=today&&record.end>=today):this.bill(activePeriod);
   const bill=current||this.bill(activePeriod);
   const hasBill=!!current;
   const records=reader?Object.fromEntries(Object.entries(issued).filter(([,record])=>record.end<today)):this.historyBills(activePeriod,today);
   this._history=records;
   const years=[...new Set([today.slice(0,4),...Object.keys(records).map(k=>k.slice(0,4))])].sort().reverse();
   const history=Object.values(records).filter(b=>b.period.startsWith(year)).sort((a,b)=>b.period.localeCompare(a.period)).map(b=>({...display(b),month:Number(b.period.slice(5))+' 月'}));
   const month=Number(period.slice(5)),todayMonth=Number(today.slice(5));
   const reminder=Number(today.slice(8))+1===Math.min(store.payday,new Date(Date.UTC(Number(today.slice(0,4)),todayMonth,0)).getUTCDate())&&!bill.paid;
   const view=reader?current?.view:undefined;
   const colors=new Map(types.map(t=>[t.id,t.color]));
   const marked=new Map((issued[period]?.view?.calendar||[]).map(day=>[day.day,day.type]));
   const days=Model.calendar(this.payrollStore(),period,today);
   this.setData({hasBill,payBasis:store.payBasis,bill:display(bill),calendar:reader?days.map(day=>({...day,color:colors.get(marked.get(day.day))||''})):days,monthTitle:historyMonthLabel(Number(period.slice(0,4)),month-1,this.data.lang),
    salary:reader&&!view?'—':money(view?.salary??store.salary),
    cycle:reader?bill.start+' – '+bill.end:(store.start===1?'每月 1 日至月底':store.start+' 日至次月 '+(store.start-1)+' 日'),
    payday:'每月 '+(reader?bill.payday:store.payday)+' 日',rest:(reader?(view?.rest||[]):store.rest).map(n=>'週'+weekdays[(n+6)%7]).join('、')||'—',
    cutoff:shortDate(bill.start)+' – '+shortDate(bill.cutoff),years,yearIndex:Math.max(0,years.indexOf(year)),history,reminder:!reader&&reminder});
  },
  changePayBasis(e){
   const mode=dataset(e).basis;
   if(this.data.reader||!['fixed30','actual'].includes(mode)||mode===this.store.payBasis)return;
   const paid=this.data.bill.paid;
   if(this.commit({...this.store,payBasis:mode})&&paid)this.toast('已發薪工資單保留原計算結果');
  },
  stepMonth(e){this.changeMonth(Model.monthKey(this.data.period,Number(dataset(e).step)));},
  todayMonth(){this.changeMonth(this.data.today.slice(0,7));},
  firstTouch(e){this._touch=e.changedTouches[0];},
  lastTouch(e){const t=this._touch,n=e.changedTouches[0];this._touch=null;if(t&&n&&Math.abs(n.clientX-t.clientX)>60&&Math.abs(n.clientY-t.clientY)<40)this.changeMonth(Model.monthKey(this.data.period,n.clientX<t.clientX?1:-1));},
  changeMonth(period){this.setData({period,selected:''});this.render();},
  chooseDate(e){
   if(this.data.reader)return;
   const key=dataset(e).date;
   if(!dataset(e).valid||!key)return;
   if(this.data.selected===key){this.hideDate();return;}
   this.createSelectorQuery().select('#payroll-day-'+key).boundingClientRect().select('.payroll-calendar').boundingClientRect().exec(([cell,wrap])=>{
    if(!cell||!wrap)return;
    const when=cell.left-wrap.left, left=when>=126;
    const width=120, preferred=left?when-width-6:cell.right-wrap.left+6;
    this.setData({selected:key,daySide:left?'left':'right',
     popLeft:Math.max(4,Math.min(wrap.width-width-4,preferred)),popTop:Math.max(38,cell.top-wrap.top-72)});
   });
  },
  hideDate(){this.setData({selected:''});},
  setDay(e){
   const day=this.data.selected;
   if(!day)return;
   if(Object.values(this.store.saved).some(bill=>bill.paid&&day>=bill.start&&day<=bill.end))return this.toast('已發薪的記錄已鎖定');
   if(this.commit({...this.store,since:this.store.since&&this.store.since<day?this.store.since:day,days:{...this.store.days,[day]:dataset(e).type}}))this.hideDate();
  },
  edit(e){
   if(this.data.reader)return;
   const {field,period}=dataset(e),store=this.store;
   const titles={salary:'基礎月薪',start:'計薪週期',payday:'發薪日期',rest:'休息日',status:'發薪狀態'};
   this.setData({selected:'',editor:{field,title:titles[field],input:field==='salary'?String(store.salary/100):String(store[field]??''),
    restChoices:restOptions.map(n=>({id:n,label:'星期'+weekdays[(n+6)%7],checked:store.rest.includes(n)})),
    rest:store.rest,period,paid:!!(period?this._history[period]?.paid:this.data.bill.paid)}});
  },
  editRate(e){
   if(this.data.reader)return;
   const type=TYPES.find(t=>t[0]===dataset(e).type),saved=this.store.rates[type[0]];
   const mode=saved?.mode||'multiplier';
   this.setData({selected:'',editor:{field:'rate',title:type[1]+'薪酬',type:type[0],mode,
    multiplier:mode==='multiplier'?String(saved?.value??type[3]??''):'',
    amount:mode==='amount'?String(saved.value/100):''}});
  },
  inputEditor(e){this.setData({'editor.input':value(e)});},
  inputRate(e){
   const key=dataset(e).mode,other=key==='amount'?'multiplier':'amount';
   this.setData({'editor.mode':key,['editor.'+key]:value(e),['editor.'+other]:''});
  },
  checkRest(e){this.setData({'editor.rest':value(e).map(Number)});},
  checkStatus(e){this.setData({'editor.paid':value(e)==='yes'});},
  closeEditor(){this.setData({editor:null});},
  confirmEditor(){
   const edit=this.data.editor,store=this.store,{field}=edit;
   const next={...store};
   let updatedBill;
   if(field==='status'){
    const bill=edit.period?this._history[edit.period]:this.bill(this.data.bill.period);
    if(!bill)return;
    if(edit.paid&&bill.pending)return this.toast('請先確認病假薪酬');
    if(edit.paid&&!bill.rows.some(row=>row.count))return this.toast('暫無計薪日數');
    updatedBill=this.statementFor({...bill,paid:edit.paid});
    next.saved={...store.saved,[bill.period]:updatedBill};
   }else if(field==='rate'){
    const raw=edit[edit.mode],number=Number(raw),fixed=edit.mode==='amount';
    if(raw===''||!Number.isFinite(number)||number<0||number>(fixed?999999:20))return this.toast('請輸入有效數值');
    next.rates={...store.rates,[edit.type]:{mode:edit.mode,value:fixed?Math.round(number*100):number}};
   }else if(field==='rest'){next.rest=edit.rest;
   }else{
    const number=Number(edit.input),salary=field==='salary';
    if(!edit.input||!Number.isFinite(number)||number<(salary?0.01:1)||number>(salary?999999:31)||(!salary&&!Number.isInteger(number)))return this.toast('請輸入有效數值');
    next[field]=salary?Math.round(number*100):number;
    if(salary)next.since=next.since||this.data.today;
   }
   if(this.commit(next)){
    this.closeEditor();
    if(field==='status'){
     const scopedKey=this.key;
     call('publishPayrollStatement',{householdId:this.data.house,helperId:this.data.helper,bill:updatedBill})
      .catch(()=>{if(this._ready&&this.key===scopedKey)this.toast('本機已更新，未能同步給佣工，請重試');});
    }
   }
  },
  openExtra(){if(!this.data.bill.paid)this.setData({extra:{label:'',amount:''}});},
  closeExtra(){this.setData({extra:null});},
  inputExtra(e){this.setData({['extra.'+dataset(e).field]:value(e)});},
  confirmExtra(){
   const {extra,bill}=this.data,{period}=bill;
   if(!extra||bill.paid)return;
   const label=extra.label.trim(),amount=Number(extra.amount);
   if(!label||!Number.isFinite(amount)||amount<=0||amount>999999)return this.toast('請填寫說明和有效金額');
   if((this.store.extras[period]||[]).length>=80)return this.toast('補充項已達 80 筆');
   const extras=[...(this.store.extras[period]||[]),{id:Date.now()+'-'+(this.store.extras[period]?.length||0),label,cents:Math.round(amount*100)}];
   if(this.commit({...this.store,extras:{...this.store.extras,[period]:extras}}))this.closeExtra();
  },
  deleteExtra(e){
   const {bill}=this.data,{period}=bill;if(bill.paid)return;
   const extras=(this.store.extras[period]||[]).filter(row=>row.id!==dataset(e).id);
   this.commit({...this.store,extras:{...this.store.extras,[period]:extras}});
  },
  toggleHistory(){this.setData({historyOpen:!this.data.historyOpen});},
  pickYear(e){this.setData({year:this.data.years[Number(value(e))],historyOpen:true,openMonth:''});this.render();},
  toggleHistoryMonth(e){const period=dataset(e).period;this.setData({openMonth:this.data.openMonth===period?'':period});},
  async prepareShare(period){
   if(this.data.reader||!this._ready||!this.key)throw Error('工資單暫未就緒');
   const chosen=period?this._history[period]:this.bill(this.data.bill.period);
   if(!chosen)throw Error('找不到工資單');
   const bill=this.statementFor(chosen);
   const {house,helper}=this.data,key=this.key;
   const signature=JSON.stringify([key,bill]);
   const cached=this._lastShare;
   const cover=new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(null),1000);
    Image.draw(bill,true,this).then(resolve,()=>resolve(null)).finally(()=>clearTimeout(timer));
   });
   let link=cached?.signature===signature?cached:null;
   if(!link||link.expiresAt<=Date.now()+60000){
    link={signature,expiresAt:Infinity};
    link.promise=call('createPayrollShare',{householdId:house,helperId:helper,bill}).then(result=>{
     if(!/^[a-f0-9]{36}$/.test(result.token||'')||!(result.expiresAt>Date.now()))throw Error('無法生成工資單連結');
     link.expiresAt=result.expiresAt;
     return result.token;
    }).catch(error=>{
     if(this._lastShare===link)this._lastShare=null;
     throw error;
    });
    this._lastShare=link;
   }
   const [token,imageUrl]=await Promise.all([link.promise,cover]);
   if(!this._ready||this.key!==key)throw Error('工資單已切換');
   return {title:bill.period+' 工資單 · HK$ '+money(bill.total)+'｜點擊查看詳情',
    path:'/pages/payroll-shared/index?token='+encodeURIComponent(token),imageUrl:imageUrl||'/assets/share/app-warm.jpg'};
  },
  async openImage(e,retryBill){
   if(this.data.busy)return;
   const {period}=dataset(e),generation=++this._generation;
   const target=period||this.data.bill.period;
   const chosen=retryBill||(this.data.reader?this._issued?.[target]:(period?this._history[target]:this.bill(target)));
   if(!chosen)return;
   const bill=this.data.reader?chosen:this.statementFor(chosen);
   const stillHere=()=>this._ready&&this._generation===generation;
   const screen=wx.getWindowInfo?.()||wx.getSystemInfoSync?.()||{windowWidth:375,windowHeight:667};
   const bodyLimit=Math.max(160,Math.floor(screen.windowHeight*750/screen.windowWidth*.85-240));
   const image=Image.dimensions(bill);
   const imageHeight=Math.ceil(image.height*600/image.width);
   this.setData({busy:true,selected:'',preview:{image:'',period:bill.period,bill,imageHeight,bodyLimit},previewError:'',albumSettings:false});
   try{
    const image=await Image.draw(bill,false,this);
    if(stillHere())this.setData({'preview.image':image});
   }catch(_){
    if(stillHere())this.setData({previewError:'未能生成圖片，請點擊重新生成。'});
   }finally{if(stillHere())this.setData({busy:false});}
  },
  async confirmSave(){
   const {preview,busy}=this.data;if(!preview?.image||busy)return;
   this.setData({busy:true,previewError:'',albumSettings:false});const generation=this._generation;
   try{
    await new Promise((resolve,reject)=>wx.saveImageToPhotosAlbum({filePath:preview.image,success:resolve,fail:reject}));
    if(!this._ready||generation!==this._generation)return;
    const bill=preview.bill;
    if(!this.data.reader&&!this.store.saved[bill.period]?.paid)this.commit({...this.store,saved:{...this.store.saved,[bill.period]:bill}});
    this.closePreview();this.toast('已保存至相簿');
   }catch(error){
    if(!this._ready||generation!==this._generation)return;
    const message=String(error?.errMsg||error?.message||'');
    if(/privacy|隱私|隐私/i.test(message)||Number(error?.errno)===112){
     this.setData({previewError:'微信未允許相簿保存。請確認小程序私隱授權後再試。'});
    }else if(/auth|deny|permission|相簿|相册/i.test(message)){
     this.setData({previewError:'請在微信設定允許保存到相簿，再點確認保存。',albumSettings:true});
    }else if(/file.*(not exist|no such)|不存在|invalid file/i.test(message)){
     this.setData({'preview.image':'',previewError:'圖片已失效，請重新生成後保存。'});
    }else{
     this.setData({previewError:'未能保存圖片，請重試。'});
    }
   }finally{if(this._ready&&generation===this._generation)this.setData({busy:false});}
  },
  retryImage(){
   const bill=this.data.preview?.bill;
   if(bill)return this.openImage({currentTarget:{dataset:{period:bill.period,mode:'save'}}},bill);
  },
  closePreview(){this._generation++;this.setData({preview:null,busy:false,previewError:'',albumSettings:false});},
  swallow(){}
 }
});
