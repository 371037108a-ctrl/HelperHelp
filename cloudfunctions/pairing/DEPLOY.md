# Family membership service

- Only the household creator generates employer or Helper invitations. Codes are role-bound, single-use and expire after 60 seconds.
- Any employer in the same household can see and approve Helper applications. One atomic approval creates membership; later decisions return the existing status without duplicating or undoing it. Employer applications remain creator-approved.
- Employers may unbind one Helper; a Helper may leave. Both actions revoke the current code and remove membership while preserving pairing history. Rebinding requires a new invitation and approval.
- Application reminders are in-app: visible in Today and Me, refreshed every 12 seconds while the app page is foreground. This does not send WeChat subscription messages.
- Deploy cloudfunctions/pairing using cloud dependency installation, then recompile the Mini Program. The family membership flow uses its existing collections.

Verify with separate accounts: creator invitation -> Helper application -> second employer approval -> membership -> employer unbind / Helper leave -> fresh code and reapply. Do not use production people or records for automated mutation tests.

## Categorised expenses

- The existing `expenses` collection stores category ids: dining, groceries, transport, shopping, household, classes, medical, other. Keep client database reads and writes disabled; the pairing cloud function enforces household membership and assigns the trusted Helper identity.
- Helpers create their own expense records; employers read current-household history and record reimbursements. Old uncategorised records are shown as Other. Historical local records import idempotently when their Helper opens the updated app.
- Deploy the pairing function including expenses.js, then recompile the client. Week ranges run Monday to Sunday; monthly analysis uses calendar months and expense dates.

## Daily board

- `getDailyBoard`, `claimDailyBoard`, `dismissDailyBoard`, and `setDailyBoardEnabled` require membership as an employer in the selected household.
- Only one current snapshot is stored in the household document. A changed Hong Kong date or send time replaces it. Per-employer delivery state stores only the latest day; changing the time does not cause a second home popup that day.
- The Mini Program checks while foreground or on reopening. It cannot open an application page while the Mini Program is closed. There are no external subscription messages in this flow.
- Notification preferences contains a manual reopen entry rather than the dashboard itself. The first close shows guidance, and Continue reopens the same board.

## Free-only translation

See [FREE_TRANSLATION_SETUP.md](FREE_TRANSLATION_SETUP.md) for registration, server-only credentials, initial usage and the Volcengine → Alibaba general → Microsoft F0 order. The global quota ledger and cache use `translationUsage` and `translationCache`; missing setup fails closed. No paid fallback is used.
