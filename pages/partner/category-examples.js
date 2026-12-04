const agencies=[
 {id:'demo-sunny',name:'晴天僱傭',rate:20,families:[['陳氏家庭','滿意','低',[92,84,88,91,93]],['李氏家庭','一般','中',[72,66,76,81,69]]],receipts:'HK$396.00',commission:'HK$79.20'},
 {id:'demo-onka',name:'安家僱傭',rate:20,families:[['何氏家庭','不滿意','高',[54,65,45,50,52]],['黃氏家庭','','',[]]],receipts:'HK$600.00',commission:'HK$120.00'}
];
const axes=['任務執行','時間管理','溝通回報','清潔表現','家庭適應'];
function overview(id){
 const agency=agencies.find(row=>row.id===id)||agencies[0];
 return {rate:agency.rate,canWrite:false,totals:[{currency:'HKD',receiptsLabel:agency.receipts,commissionLabel:agency.commission}],
  families:agency.families.map(([name,answer,opportunity,values],index)=>({id:agency.id+'-'+index,name,report:answer?{
   answer,opportunity,axes:values.map((value,i)=>({name:axes[i],value}))
  }:null}))};
}
function operations(month,currentMonth){
 if(month===currentMonth)return [42,18,37,124,26,81,80,51,562,16];
 const previous=new Date(currentMonth+'-01T00:00:00Z');
 previous.setUTCMonth(previous.getUTCMonth()-1);
 if(month===previous.toISOString().slice(0,7))return [34,13,29,103,21,69,69,40,438,12];
 return null;
}
module.exports={agencies:agencies.map(({id,name})=>({id,name})),overview,operations};
