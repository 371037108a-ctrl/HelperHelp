const DAY_MS = 86400000;
const TRIAL_DAYS = 31; const PLAN_DAYS=Object.freeze({monthly:31,quarterly:91,yearly:365 + 31 * 2});
const REMINDER_DAYS = new Set([15, 10, 5, 4, 3, 2, 1]);
const PLANS = Object.freeze({ monthly: 1990, quarterly: 5590, yearly: 19900 });

function trialStatus({ firstTaskAt, rewardCount = 0, remindedDays = [] }, now) {
  if (!Number.isFinite(firstTaskAt) || firstTaskAt <= 0) return { state: 'pending' };
  const totalDays = TRIAL_DAYS * (1 + rewardCount);
  const endsAt = firstTaskAt + totalDays * DAY_MS;
  const remainingDays = Math.max(0, Math.ceil((endsAt - now) / DAY_MS));
  return {
    state: remainingDays ? 'active' : 'expired',
    endsAt,
    totalDays,
    remainingDays,
    shouldRemind: REMINDER_DAYS.has(remainingDays) && !remindedDays.includes(remainingDays)
  };
}

function qualifiesForReferral({ referrerHouseholdId, referredHouseholdId, pairedAt, firstTaskAt, rewardedAt }) {
  return Boolean(referrerHouseholdId && referredHouseholdId &&
    referrerHouseholdId !== referredHouseholdId &&
    pairedAt > 0 && firstTaskAt > 0 && !rewardedAt);
}

function effectiveTrial({ firstTaskAt, partnerTrial, friendDays = 0 }, now) {
  const startedAt = firstTaskAt || partnerTrial?.startedAt;
  if (!startedAt) return null;
  const partnerDays = partnerTrial?.originalEndsAt && partnerTrial.startedAt
    ? Math.max(0, Math.ceil((partnerTrial.originalEndsAt - partnerTrial.startedAt) / DAY_MS)) : 0;
  const legacyFriendDays = partnerTrial?.originalEndsAt && partnerTrial.endsAt
    ? Math.max(0, Math.ceil((partnerTrial.endsAt - partnerTrial.originalEndsAt) / DAY_MS)) : 0;
  const rewardDays = legacyFriendDays + friendDays;
  const endsAt = startedAt + (TRIAL_DAYS + partnerDays + rewardDays) * DAY_MS;
  return { startedAt, endsAt, partnerDays, friendDays: rewardDays,
    remainingDays: Math.max(0, Math.ceil((endsAt - now) / DAY_MS)) };
}
function nextWorkday(now) {
  const offset = 8 * 3600000;
  const date = new Date(now + offset);
  date.setUTCHours(0, 0, 0, 0);
  do {
    date.setUTCDate(date.getUTCDate() + 1);
  } while ([0, 6].includes(date.getUTCDay()));
  return date.getTime() - offset;
}
module.exports = { PLAN_DAYS, nextWorkday, effectiveTrial, PLANS, TRIAL_DAYS, trialStatus, qualifiesForReferral };
