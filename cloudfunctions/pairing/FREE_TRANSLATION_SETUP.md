# Free-only translation setup

Current deployment (2026-11-05): **Alibaba Cloud TranslateGeneral only**.
Volcengine is paused after returning `account status abnormal: unsynchronized`;
Microsoft is not connected. `activeProviders` in both copies of
`translation-policy.js` is `["ali"]`. Even configured credentials cannot enable
a paused provider. Alibaba stops at 990,000 reserved characters per China
calendar month; exhaustion stops translation without another provider fallback.
Existing usage ledgers must be retained.

The adapters retain the original Volcengine → Alibaba → Microsoft F0 capability
for an explicitly requested future reactivation. There is no TokenHub, premium
model, paid-tier or unmetered retry fallback.

## Register and enable

* Volcengine: https://console.volcengine.com/ — enable standard machine/text
  translation, not the token-metered translation large model.
* Alibaba Cloud: https://mt.console.aliyun.com/ — enable general-purpose text
  translation, not the professional, document or image editions.
* Microsoft: https://portal.azure.com/ — create a single-service Translator
  resource with **F0** pricing. An Azure account/subscription is required. Do not
  choose S1 or upgrade the resource to a paid tier.

Only give credentials translation API permissions. Configure secrets in the
existing `pairing` cloud function's environment variables, never in source code,
the Mini Program, HTML, storage accessible to clients, or chat messages:

| Service | Environment variables |
| --- | --- |
| Volcengine | `VOLC_TRANSLATION_ACCESS_KEY_ID`, `VOLC_TRANSLATION_SECRET_ACCESS_KEY` |
| Alibaba | `ALI_TRANSLATION_ACCESS_KEY_ID`, `ALI_TRANSLATION_ACCESS_KEY_SECRET` |
| Microsoft | `MS_TRANSLATION_KEY`, `MS_TRANSLATION_REGION` (omit region for a global single-service resource) |

Optional temporary credential tokens: `VOLC_TRANSLATION_SESSION_TOKEN`,
`ALI_TRANSLATION_SECURITY_TOKEN`. Keys are read exclusively on the server.

## Confirm the initial free allowance

Set `TRANSLATION_FREE_CONFIG` to JSON. Add only services that have actually been
opened. Example for newly opened, unused accounts in November 2026:

```json
{
  "volc": {"accountId":"ACTUAL_VOLC_ACCOUNT_ID","month":"2026-11","usedBefore":0,"exclusive":true},
  "ali": {"accountId":"ACTUAL_ALI_MAIN_ACCOUNT_ID","month":"2026-11","usedBefore":0,"exclusive":true},
  "microsoft": {"accountId":"AZURE_SUBSCRIPTION_ID_AND_TRANSLATOR_RESOURCE_ID","month":"2026-11","usedBefore":0,"exclusive":true,"tier":"F0"}
}
```

Use the actual setup month and stable billing identity, not the access key ID.
Rotating access keys must not change `accountId` or reset usage. `usedBefore`
includes console/API tests and all usage outside this ledger before activation;
for Microsoft conservatively include usage over the preceding 33 days. Zero is
valid only for a new unused service. A missing/invalid baseline, credentials,
dedicated-account confirmation, F0 confirmation or quota store disables external
calls instead of assuming that free quota remains. Placeholder IDs above must be
replaced with the account/resource IDs from the respective consoles.

`exclusive:true` confirms that all future consumption of this account's free
quota goes through this deployment and ledger. Alibaba subaccounts share the
main account allowance. Do not use the same billing account/key in another
project, cloud environment, playground, document translation tool or training
job without including its usage in the same budget. This application cannot
enforce a limit against calls made outside it. Increasing an in-month baseline
only reduces available quota; lowering it never refunds prior reservations.

## Limits and reset

| Priority | Service free allowance | Application cutoff | Window |
| --- | ---: | ---: | --- |
| 1 | Volcengine 2,000,000 characters | 1,980,000 | China calendar month |
| 2 | Alibaba general 1,000,000 characters | 990,000 | China calendar month |
| 3 | Microsoft F0 2,000,000 characters | 1,980,000 | Conservative rolling 33 days |

The 1% reserve is intentional. Microsoft documents a subscription month; its
window is not reset early on the first of the calendar month. The rolling guard
may leave some free allowance unused but prevents a calendar-month double grant.
No request is sent in the last minute of a Volc/Alibaba billing month, and a
reservation is checked again immediately before sending.

One server transaction reserves the complete source text length *before* any
network request. Punctuation, spaces, newlines and digits count. UTF-16 length
conservatively counts supplementary Unicode symbols as two characters. The
ledger is shared by all households and users, scoped by service billing identity.
Each target and each retry needs its own reservation. Failures, timeouts,
interruption and uncertain responses are never refunded. Provider outages may
fall through to the next configured service, always with a separate reservation.
If all providers are exhausted, save the original record and pause translation.

Successful translations are encrypted with AES-256-GCM and cached with a household-scoped hash and a concurrent
request lease. Cache hits and built-in bilingual labels do not consume API quota.
The authoritative records still store bilingual fields for task/expense sharing.

The cloud function creates `translationUsage` and `translationCache` on its first
configured request. Keep direct client read/write permissions disabled (records
have no client owner `_openid`); only the cloud function should access them.
Do not delete or roll back these collections during a billing window or use a
second database against the same billing identity. A missing usage document
after initialization fails closed. Database failures never authorize a call.

`health` returns mode, configured services, order and cutoffs without exposing
credentials. An employer's explicit `translationProbe` uses the same reservations
and cache as all other translation paths. No actual provider call has been
verified until a configured account passes this check.

## Sources checked 2026-11-04

* Volcengine billing: https://docs.volcengine.com/docs/machine-translation/product-billing?lang=zh
* Volcengine API: https://docs.volcengine.com/docs/machine-translation/text-translation-api?lang=zh
* Alibaba general pricing: https://help.aliyun.com/zh/machine-translation/product-overview/pricing-of-machine-translation-general-purpose-edition
* Alibaba API: https://api.aliyun.com/document/alimt/2018-10-12/TranslateGeneral
* Microsoft F0: https://azure.microsoft.com/en-us/pricing/details/translator/
* Microsoft subscription month: https://www.microsoft.com/en-us/translator/business/faq/
