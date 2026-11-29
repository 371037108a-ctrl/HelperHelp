module.exports = function localConsole(role, month, currentMonth) {
 if (role === 'visitor') throw Error('此帳號未開通管理權限。');
 const platform = role === 'platform' || role === 'approver';
 const agency = platform ? (role === 'approver' ? '審批人管理' : '創建人管理') : '機構專區 · 測試機構';
 const seeded = month === currentMonth;
 const platformSummary = platform && seeded ? [
  {key:'direct-HKD',name:'直客',currency:'HKD',gross:380000,refunds:0,net:380000,commission:0},
  {key:'agency-HKD',name:'測試機構',currency:'HKD',gross:600000,refunds:39600,net:560400,commission:112080}
 ] : [];
 const invoice = !platform && seeded ? [{currency:'HKD',amount:560400,commission:112080,status:'open'}] : [];
 return {
  enabled:true, platform, agency, month, role:platform ? role : 'manager',
  platformSummary, invoice, summary:{touches:0,referred:0,adViews:0},
  reports:[], links:[], leads:[], reportCandidates:[]
 };
};
