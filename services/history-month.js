const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
function historyMonthLabel(year,month,lang){
 return lang==='zh'?year+'年 '+(month+1)+'月':monthNames[month]+' '+year;
}
module.exports={historyMonthLabel};
