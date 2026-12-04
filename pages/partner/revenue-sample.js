const channels=[
 {agencyId:'example-agency',name:'晴天僱傭',families:[
  {id:'chan',name:'陳氏家庭',gross:19800,refunds:0,commission:3960},
  {id:'lee',name:'李氏家庭',gross:19800,refunds:19800,commission:0}
 ]},
 {agencyId:'example-onka',name:'安家僱傭',families:[
  {id:'lam',name:'林氏家庭',gross:30000,refunds:0,commission:6000},
  {id:'ho',name:'何氏家庭',gross:30000,refunds:0,commission:6000}
 ]},
 {agencyId:'example-woshun',name:'和信僱傭',families:[
  {id:'cheung',name:'張氏家庭',gross:19800,refunds:0,commission:3960},
  {id:'lau',name:'劉氏家庭',gross:19800,refunds:0,commission:3960}
 ]},
 {agencyId:'example-influencer',channelKind:'influencer',name:'家庭好物研究所',commissionRule:{introMonths:2,introBps:2500,laterBps:1000},families:[
  {id:'demo-kwok',name:'郭氏家庭',gross:19800,refunds:0,commission:4950},
  {id:'demo-tse',name:'謝氏家庭',gross:19800,refunds:0,commission:1980}
 ]},
 {agencyId:'',name:'C 端自然用戶',families:[
  {id:'wong',name:'黃氏家庭',gross:2800,refunds:0,commission:0}
 ]}
];
const platformSummary=channels.map(({families,...channel})=>{
 const totals={gross:0,refunds:0,commission:0};
 for(const row of families)for(const field of Object.keys(totals))totals[field]+=row[field];
 return {...channel,commissionRule:channel.agencyId?(channel.commissionRule||{introMonths:3,introBps:2000,laterBps:1000}):null,...totals,net:totals.gross-totals.refunds,key:channel.agencyId||'direct',currency:'HKD'};
});
const transactions=channels.flatMap(channel=>channel.families.flatMap(family=>{
 const payment={id:family.id+'-payment',name:family.name,channel:channel.name,kind:'收款',amount:(family.gross/100).toFixed(2)};
 return family.refunds?[payment,{...payment,id:family.id+'-refund',kind:'退款',amount:'−'+(family.refunds/100).toFixed(2)}]:[payment];
}));
function previousMonth(month){
 const date=new Date(month+'-01T00:00:00Z');
 date.setUTCMonth(date.getUTCMonth()-1);
 return date.toISOString().slice(0,7);
}
function families(agencyId,month,current){
 const rows=channels.find(channel=>channel.agencyId===agencyId)?.families||[];
 const labels={wong:'月費',lam:'年費',ho:'年費'};
 const selected=month===current?rows:month===previousMonth(current)?rows.filter(row=>row.id!=='ho'):[];
 return selected.map(row=>({...row,commission:month!==current&&row.id==='lee'?3960:row.commission,billingLabel:labels[row.id]||'季費'}));
}
function summary(month,current){
 return platformSummary.map(row=>{
  const data=families(row.agencyId,month,current);
  return {...row,refunds:0,gross:data.reduce((sum,item)=>sum+item.gross,0),commission:data.reduce((sum,item)=>sum+item.commission,0)};
 }).filter(row=>row.gross);
}
function prior(month,current){
 const rows=summary(previousMonth(month),current);
 return rows.length?{HKD:rows.reduce((total,row)=>({gross:total.gross+row.gross,commission:total.commission+row.commission}),{gross:0,commission:0})}:{};
}
module.exports={platformSummary,transactions,families,summary,prior};
