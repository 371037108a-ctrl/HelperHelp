const crypto = require('crypto');

const COLLECTION = 'partnerData';
const DAY = 86400000;
const HK = 8 * 3600000;
const digest = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const key = (type, ...parts) => digest(type, ...parts);
const monthOf = time => new Date(time + HK).toISOString().slice(0, 7);
const dayOf = time => new Date(time + HK).toISOString().slice(0, 10);
const isMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const monthStart = month => Date.parse(month + '-01T00:00:00+08:00');
const offset = (month, delta) => { const [year, number] = month.split('-').map(Number); return new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7); };
const idText = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const label = (value, limit = 60) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const tokenOK = value => typeof value === 'string' && /^[a-f0-9]{48}$/.test(value);

function docs(store) { return store.collection(COLLECTION); }
function doc(store, type, ...parts) { return docs(store).doc(key(type, ...parts)); }
async function rows(store, collection, query) {
 const result = [];
 for (let skip = 0; ; skip += 100) {
  const batch = (await store.collection(collection).where(query).skip(skip).limit(100).get()).data;
  result.push(...batch);
  if (batch.length < 100) return result;
 }
}

function validateAgency(agency, now) {
 return agency?.active && (!agency.endsAt || agency.endsAt > now) && (!agency.startsAt || agency.startsAt <= now);
}

async function capture({ id, token, db, optional, now, influencerOnly=false }) {
 if (!tokenOK(token)) return { ok: true, referralReady: false };
 return db.runTransaction(async tx => {
  const link = await optional(doc(tx, 'link', token));
  if (!link?.active || link.expiresAt <= now || (link.householdId && link.userId !== id)) return { ok: true, referralReady: false };
  const agency = await optional(doc(tx, 'agency', link.agencyId));
  if (!validateAgency(agency, now) || (influencerOnly&&agency.channelKind!=='influencer')) return { ok: true, referralReady: false };
  const stateRef = doc(tx, 'referral', id);
  const state = await optional(stateRef);
  const touchRef = doc(tx, 'touch', id, token, dayOf(now));
  const touch = await optional(touchRef);
  if (!touch) await touchRef.set({ data: {
   type: 'touch', userId: id, agencyId: link.agencyId, linkId: link.linkId,
   channel: link.channel, occurredAt: now, month: monthOf(now)
  } });
  if (state?.householdId) return { ok: true, referralReady: false };
  const mayCapture=!state||link.dedicated||state.capturedAt<now-30*DAY||(influencerOnly&&state.agencyId===link.agencyId);
  if(influencerOnly&&!mayCapture)return {ok:true,referralReady:false};
  if (mayCapture) {
   await stateRef.set({ data: {
    type: 'referral', userId: id, agencyId: link.agencyId, linkId: link.linkId,
    token, touchKey: key('touch', id, token, dayOf(now)), channel: link.channel, capturedAt: now
   } });
  }
  return { ok: true, referralReady: true };
 });
}

// Prepare document writes before the caller starts writing the new household transaction.
async function attributionWrites({ tx, id, house, now, optional }) {
 const stateRef = doc(tx, 'referral', id);
 const state = await optional(stateRef);
 if (!state || state.householdId || state.capturedAt < now - 30 * DAY || state.capturedAt > now) return [];
 const link = await optional(doc(tx, 'link', state.token));
 const agency = await optional(doc(tx, 'agency', state.agencyId));
 if (!link?.active || link.expiresAt <= now || (link.dedicated && link.householdId) || !validateAgency(agency, now)) return [];
 const days=Number.isInteger(agency.trialDays)&&agency.trialDays>0?agency.trialDays:0;
 const trial=days?{startedAt:now,originalEndsAt:now+days*DAY,endsAt:now+days*DAY,rewardMonths:0}:null;
 return [
  [doc(tx, 'attribution', house), {
   type: 'attribution', householdId: house, userId: id, agencyId: state.agencyId,
   customerCode: 'HH-' + digest(state.agencyId, house).slice(0, 10).toUpperCase(),
   linkId: state.linkId, channel: state.channel, touchKey: state.touchKey,
   lockedAt: now, month: monthOf(now), ruleVersion: 1, trial,
   ...(agency.channelKind==='influencer'?{channelKind:'influencer'}:{ }),
   ...(link.dedicated?{referredHelperName:link.helperName,referredEmployerName:link.employerName}:{})
  }],
  [stateRef, { ...stripId(state), householdId: house, lockedAt: now }],
  ...(link.dedicated?[[doc(tx,'link',state.token),{...stripId(link),householdId:house,userId:id,redeemedAt:now}]]:[])
 ];
}
function stripId({ _id, ...value }) { return value; }

const dimensions = [
 ['completion', '任務完成率', 25], ['spending', '開支變化', 10],
 ['activity', '活躍度', 15], ['lateness', '逾期任務佔比', 25], ['cleaning', '清潔完成率', 25]
];
const scoringRules = {
 completion:'未完成到期任務 ÷ 到期任務 × 100。至少 10 項。',
 spending:'本月每活躍日開支與前兩月基線的絕對偏差率 × 100，上限 100。三個月各至少 5 筆開支及 1 個活躍日。',
 activity:'上月活躍日佔比減本月活躍日佔比，乘以 100。下限 0，本月至少觀察 14 天，且上月須有完整觀察期。',
 lateness:'逾期完成任務 ÷ 可核對完成時間與截止時間的已完成任務 × 100。至少 10 項。',
 cleaning:'未完成清潔項目 ÷ 已分派清潔項目 × 100。至少 5 項。'
};
function averageAxisScore(axes){
 const values=(axes||[]).map(axis=>axis.value).filter(Number.isFinite);
 return values.length===dimensions.length?Math.round(values.reduce((sum,value)=>sum+value,0)/values.length):null;
}
const satisfaction = { satisfied: 0, neutral: 50, dissatisfied: 100 };
const percent = ratio => Math.round(100 * Math.max(0, Math.min(1, ratio)));
function score(metrics, answer) {
 const axes = dimensions.map(([id, name, weight]) => ({ id, name, weight, description:scoringRules[id], value: metrics[id] ?? null }));
 const valid = axes.filter(axis => Number.isFinite(axis.value));
 const weight = valid.reduce((sum, axis) => sum + axis.weight, 0);
 const behavior = valid.length >= 3 && weight >= 60
  ? Math.round(valid.reduce((sum, axis) => sum + axis.value * axis.weight, 0) / weight) : null;
 const total = behavior === null || !Object.prototype.hasOwnProperty.call(satisfaction, answer)
  ? null : Math.round(0.6 * satisfaction[answer] + 0.4 * behavior);
 return { axes, averageScore:averageAxisScore(axes), behavior, score: total, opportunity: total === null ? null : total >= 70 ? 'high' : total >= 40 ? 'medium' : 'low' };
}
function completionStamp(task) {
 const stamp = task.completedAt || task.doneAt || [...(task.history || [])].reverse().find(event=>event.toStatus==='done')?.at;
 if (stamp) return typeof stamp === 'number' ? stamp : Date.parse(stamp);
 return NaN;
}
function median(a, b) { return (a + b) / 2; }
function measurements({ tasks, expenses, activeDays, cleaning, month, createdAt, now }) {
 const start = monthStart(month);
 const end = Math.min(monthStart(offset(month, 1)), now);
 const taskDeadline = task => Date.parse(task.date + 'T' + task.time + ':00+08:00') + (Number(task.duration) || 0) * 60000;
 const due = tasks.filter(task => task.date?.slice(0, 7) === month && !task.deletedAt &&
  ['done', 'pending', 'in_progress', 'failed', 'explained'].includes(task.status) &&
  (Number.isFinite(taskDeadline(task)) ? taskDeadline(task) <= end : task.date < dayOf(end)));
 const done = due.filter(task => task.status === 'done');
 const timed = done.filter(task => Number.isFinite(completionStamp(task)) && Number.isFinite(taskDeadline(task)));
 const expensesFor = value => expenses.filter(row => !row.deletedAt && row.date?.startsWith(value) &&
  Number.isSafeInteger(row.amount) && row.amount > 0);
 const activeFor = value => new Set(activeDays.filter(day => day.startsWith(value))).size;
 const prev = [offset(month, -1), offset(month, -2)];
 const spending = value => {
  const entries = expensesFor(value), days = activeFor(value);
  return entries.length < 5 || !days ? null : entries.reduce((sum, row) => sum + row.amount, 0) / days;
 };
 const [prior1, prior2] = prev.map(spending);
 const currentSpend = spending(month);
 const base = prior1 === null || prior2 === null ? null : median(prior1, prior2);
 const startDay = Math.max(start, createdAt || start);
 const inUse = Math.max(0, Math.ceil((end - startDay) / DAY));
 const priorMonthDays = (start - monthStart(prev[0])) / DAY;
 const priorActivity = createdAt && createdAt <= monthStart(prev[0]) ? activeFor(prev[0]) / priorMonthDays : null;
 const assigned = cleaning.reduce((n, row) => n + row.total, 0);
 const cleanDone = cleaning.reduce((n, row) => n + row.done, 0);
 return {
  completion: due.length >= 10 ? percent(1 - done.length / due.length) : null,
  spending: currentSpend !== null && base > 0 ? percent(Math.abs(currentSpend - base) / base) : null,
  activity: inUse >= 14 && priorActivity !== null ? percent(priorActivity - activeFor(month) / inUse) : null,
  lateness: timed.length >= 10 ? percent(timed.filter(task => completionStamp(task) > taskDeadline(task)).length / timed.length) : null,
  cleaning: assigned >= 5 ? percent(1 - cleanDone / assigned) : null
 };
}

function csvCell(value) {
 const text = String(value ?? '');
 return '"' + (/^[\s]*[=+\-@\t\r\n]/.test(text) && typeof value !== 'number' ? "'" : '') + text.replace(/"/g, '""') + '"';
}
function csv(data) { return '\uFEFF' + data.map(row => row.map(csvCell).join(',')).join('\r\n'); }

module.exports = {
 COLLECTION, DAY, digest, key, monthOf, dayOf, monthStart, offset, isMonth, idText, label, tokenOK,
 doc, rows, capture, attributionWrites, validateAgency, score, measurements, dimensions, scoringRules, averageAxisScore, satisfaction, stripId, csv
};
