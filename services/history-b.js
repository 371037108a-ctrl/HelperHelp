(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./task-language'));
  else root.HistoryB=factory(root.TaskLanguage);
})(typeof window!=='undefined'?window:this,function(Language){
  const money=cents=>(cents/100).toFixed(2);
  const pendingFor=(records,house)=>(records||[]).filter(x=>house&&!x.deletedAt&&x.householdId===house&&x.status!=='paid');
  const eventData=e=>e.currentTarget.dataset;
  const localized=(record,field,lang)=>Language.textFields(record,field)[field+(lang==='zh'?'Zh':'En')];
  const sortTime=(a,b)=>String(a.time||'').localeCompare(String(b.time||''));
  function install(page,call,role='employer'){
    if(page._historyBInstalled)return page;
    page._historyBInstalled=true;
    const defaults={historyGroup:'date',historyStatus:'',historyReimburseOpen:false,historyReimburseBusy:false,historyReimburseEmpty:false,historyTasks:[],historyExpenseGroups:[],historyExpenseCount:0};
    if(call)Object.assign(page.data,defaults);
    else page.setData(defaults);
    const refresh=page.refresh;
    page.refresh=function(){
      const result=refresh.apply(this,arguments);
      if(this.data.route==='summary')this.refreshHistoryB();
      else if(this.data.historyReimburseOpen)this.setData({historyReimburseOpen:false});
      return result;
    };
    page.refreshHistoryB=function(){
      const {householdId}=this.db;
      const helperId=role==='helper'?this.db.boundHelperId||this.db.helperId:'';
      const {selectedDate,year,month,historyGroup,historyStatus,historyReimburseOpen,lang}=this.data;
      const monthKey=year+'-'+String(month+1).padStart(2,'0');
      const records=householdId&&(role==='employer'||helperId)?(this.db.expenses||[]).filter(x=>!x.deletedAt&&x.householdId===householdId&&(!helperId||x.helperId===helperId)):[];
      const monthRecords=records.filter(x=>String(x.date).startsWith(monthKey+'-'));
      const daily=records.filter(x=>x.date===selectedDate);
      const scoped=historyGroup==='project'?monthRecords:daily;
      const visible=scoped.filter(x=>!historyStatus||(x.status==='paid'?'paid':'pending')===historyStatus);
      const groupMap=new Map();
      const linkedTasks=historyGroup==='project'?new Map((this.db.tasks||[]).filter(task=>task.householdId===householdId&&!task.deletedAt).map(task=>[task.id,task])):null;
      for(const record of [...visible].sort((a,b)=>b.date.localeCompare(a.date)||sortTime(a,b))){
        const display=this.expenseDisplay(record);
        const title=localized(record,'title',lang)||display.categoryLabel;
        const linked=linkedTasks?.get(record.taskId);
        const label=historyGroup==='project'?(linked?(localized(linked,'title',lang)||display.categoryLabel):title):record.date;
        const key=historyGroup==='project'?((record.taskId?display.taskTitle:display.title)||display.categoryLabel||label):label;
        if(!groupMap.has(key))groupMap.set(key,{id:key,label,rows:[]});
        groupMap.get(key).rows.push({...display,title});
      }
      const costs=new Map();
      for(const expense of daily)if(expense.taskId)costs.set(expense.taskId,(costs.get(expense.taskId)||0)+expense.amount);
      const taskRows=[...(this.data.summaryTasks||[])].sort(sortTime).map(task=>({
        ...task,
        title:localized(task,'title',lang)||(lang==='zh'?'待辦':'To-do'),
        subtitle:'',
        note:localized(task,'note',lang),
        reasonText:localized(task,'reason',lang),
        linkedMoney:costs.has(task.id)?money(costs.get(task.id)):'',
      }));
      const patch={historyTasks:taskRows,historyExpenseGroups:[...groupMap.values()],
        historyExpenseCount:visible.length,historyPendingMoney:money(scoped.filter(x=>x.status!=='paid').reduce((sum,x)=>sum+x.amount,0))};
      if(historyReimburseOpen){
        const context=this._historyReimbursement;
        if(!context||context.house!==householdId||context.helper!==helperId){
          patch.historyReimburseOpen=false;
        }else{
          const pending=pendingFor(records,householdId);
          const groups=new Map();
          for(const record of pending){
            const date=record.date||'';
            if(!groups.has(date))groups.set(date,[]);
            groups.get(date).push(record);
          }
          const chosen=context.selected;
          const selectedRecords=pending.filter(x=>chosen.has(x.id));
          patch.historyReimburseEmpty=!pending.length;
          patch.historyReimbursePendingCount=pending.length;
          patch.historyReimbursePendingMoney=money(pending.reduce((sum,x)=>sum+x.amount,0));
          patch.historyReimburseAll=pending.length>0&&selectedRecords.length===pending.length;
          patch.historyReimburseDays=[...groups.keys()].sort().reverse().map(date=>{
            const day=groups.get(date);
            const selected=day.filter(x=>chosen.has(x.id)).length;
            const open=!context.collapsed.has(date);
            return {date,open,pending:day.length,selected,all:selected===day.length,
              total:money(day.reduce((sum,x)=>sum+x.amount,0)),
              items:open?day.sort(sortTime).map(x=>({...this.expenseDisplay(x),selected:chosen.has(x.id)})):[]};
          });
          patch.historyReimburseCount=selectedRecords.length;
          patch.historyReimburseMoney=money(selectedRecords.reduce((sum,x)=>sum+x.amount,0));
        }
      }
      this.setData(patch);
    };
    page.historyMonth=function(e){
      const next=new Date(this.data.year,this.data.month+Number(eventData(e).step),1);
      const year=next.getFullYear(),month=next.getMonth();
      const selectedDate=year+'-'+String(month+1).padStart(2,'0')+'-01';
      this.setData({year,month,selectedDate,expanded:true});
      this.refresh();
    };
    page.historyToday=function(){
      const today=this.data.today;
      const [year,month]=today.split('-').map(Number);
      this.setData({selectedDate:today,year,month:month-1,expanded:true,historyGroup:'date',historyStatus:''});
      this.refresh();
    };
    page.historyExpenseGroup=function(e){
      this.setData({historyGroup:eventData(e).group});
      this.refreshHistoryB();
    };
    page.historyExpenseStatus=function(e){
      this.setData({historyStatus:['','pending','paid'][Number(e.detail.value)]||''});
      this.refreshHistoryB();
    };
    if(role==='helper')return page;
    page.historyOpenReimburse=function(){
      const house=this.db.householdId,helper='';
      if(this.data.historyReimburseBusy)return;
      if(role!=='employer'||!house)return;
      const selected=new Set(pendingFor(this.db.expenses,house).map(x=>x.id));
      this._historyReimbursement={house,helper,selected,collapsed:new Set()};
      this.setData({historyReimburseOpen:true});
      this.refreshHistoryB();
    };
    page.historyCloseReimburse=function(){
      if(this.data.historyReimburseBusy)return;
      this._historyReimbursement=null;
      this.setData({historyReimburseOpen:false});
    };
    page.historyExpandReimburse=function(e){
      const state=this._historyReimbursement;
      if(!state||this.data.historyReimburseBusy)return;
      const date=eventData(e).date;
      if(state.collapsed.has(date))state.collapsed.delete(date);
      else state.collapsed.add(date);
      this.refreshHistoryB();
    };
    page.historySelectReimburse=function(e){
      const state=this._historyReimbursement;
      if(!state||this.data.historyReimburseBusy)return;
      const {id,date,all:global}=eventData(e);
      const records=pendingFor(this.db.expenses,state.house).filter(x=>global||(id?x.id===id:(x.date||'')===date));
      const all=records.every(x=>state.selected.has(x.id));
      records.forEach(x=>all?state.selected.delete(x.id):state.selected.add(x.id));
      this.refreshHistoryB();
    };
    page.historyConfirmReimburse=async function(){
      const state=this._historyReimbursement;
      if(!state||this.data.historyReimburseBusy||this._cloudBusy||state.house!==this.db.householdId)return;
      const zh=this.data.lang==='zh';
      if(call&&(!this.cloudVerified||this.data.expenseSetupRequired)){
        this.notify(zh?'請先連接家庭花費服務':'Connect household expense service first');
        return;
      }
      const records=pendingFor(this.db.expenses,state.house).filter(x=>state.selected.has(x.id));
      if(!records.length)return;
      this.setData({historyReimburseBusy:true});
      const save=async()=>{
        let updated=0;
        for(const record of records){
          if(this.db.householdId!==state.house||this._historyReimbursement!==state)break;
          try{
            if(call){
              const result=await call('markExpensePaid',{householdId:state.house,expenseId:record.id,expectedVersion:record.updatedAt||record.createdAt||''});
              if(result.expense?.status!=='paid')throw Error('Expense status was not updated');
              const current=this.db.expenses.find(x=>x.id===record.id&&x.householdId===state.house);
              if(current)Object.assign(current,result.expense);
            }else{
              const time=new Date().toISOString();
              record.status='paid';
              record.updatedAt=time;
              (record.history||(record.history=[])).push({by:this.db.employerName||'Employer',time,action:'Reimbursement recorded'});
            }
            state.selected.delete(record.id);
            updated++;
          }catch(e){
            console.warn('Expense status update failed',e.message);
          }
        }
        this.refresh();
        if(updated===records.length){
          this.setData({historyReimburseOpen:false});
          this._historyReimbursement=null;
        }
        this.notify(updated===records.length?(zh?'已記錄報銷':'Reimbursement recorded'):
          (zh?'已記錄 '+updated+' 筆，'+(records.length-updated)+' 筆未更新':'Recorded '+updated+'; '+(records.length-updated)+' not updated'));
      };
      try{
        if(call)await this.cloudRun(save);
        else await save();
      }finally{
        this.setData({historyReimburseBusy:false});
      }
    };
    return page;
  }
  return {install};
});
