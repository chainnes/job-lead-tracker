# Briefing: how to use the job tracker

This page explains the recommended settings, how to read the scores, and a short daily routine. The same text appears on the site at `/briefing`.

## Recommended job preferences

These are the defaults in `config/preferences.yaml`.

- **Roles:** AI automation engineering. That includes AI automation engineer, automation engineer, n8n, Make, and Zapier developers, LLM and AI agent engineers, AI implementation specialists, and workflow automation roles.
- **Work setup:** fully remote, and open to Philippines-based applicants applying directly. Postings limited to another country or to a region are excluded, even if the region includes the Philippines.
- **Pay:** any dollar currency, such as USD, AUD, CAD, NZD, SGD, or HKD. Jobs that only pay in pesos or in a non-dollar currency are hidden. Jobs with no stated pay are kept and marked "Salary not listed".
- **Contract type:** contract, part-time, or freelance only. Full-time employment is excluded. If a posting does not state a type, it goes to "Needs review".
- **Schedule:** a morning Manila shift that starts by about 11:00 AM PHT, or flexible, output-based, or async work where you choose your hours. Fixed night shifts and required US or EU overlap hours are excluded.
- **Excluded roles:** Data Analyst, Data Scientist, Junior or Jr roles, Business Insights Analyst, plain software engineer roles, Power Platform-focused roles, and AI data-labeling or rating gigs.

## Recommended default filters

The dashboard opens with these filters. They match the preferences above.

| Filter | Default |
| --- | --- |
| Contract type | Contract, part-time, freelance |
| Remote eligibility | Philippines OK, worldwide |
| Shift | Morning PHT, async |
| Pay | Dollar pay, or pay not stated |
| Minimum fit score | 40 |
| Sort | Highest fit score |

Change any filter and the address bar updates, so you can bookmark or share a view. Use **Reset to defaults** to return to this view.

## How to read the scores

**Fit score** measures how well a posting matches your preferences. Points are added for:

- a title on your include list (30) or a close synonym (20)
- pay in a dollar currency (20)
- the Philippines named in the posting (10)
- a confirmed morning or async schedule (15)
- a stated contract, part-time, or freelance type (5)
- keywords such as n8n, Zapier, LLM, or AI agents (10)
- posted within the last 3 days (5)

A score of 70 or more is a strong match. Between 40 and 69 is worth a look. Below 40 usually means something is missing, such as unstated pay or schedule.

**Hire-speed score** (0 to 100) estimates how quickly a posting is likely to move. It rises when a job was posted recently, is contract or freelance, states its pay, and names the Philippines. Apply to high hire-speed leads first, because they may close sooner.

Scores are a guide. Always read the original posting before applying.

## How to get started

1. **Add the email secret.** In GitHub, open **Settings → Secrets and variables → Actions** and add `RESEND_API_KEY` with your Resend API key. The digest is sent to `charlenecordero28@gmail.com` unless `DIGEST_TO` is set. The default sender, `onboarding@resend.dev`, only delivers to the email address of your Resend account, so use the Resend account that owns that Gmail address. To send from your own address later, verify `chainnes.com` in Resend and set `RESEND_FROM`.
2. **Check daily.** The tracker runs at about 7:00 AM PHT. Read the digest email, or open the dashboard.
3. **Apply to the top 5 each morning.** Start with the highest fit scores, and prefer high hire-speed leads.
4. **Track status.** Mark each lead New, Saved, Applied, or Rejected. Turn on sign-in first if you want to keep private notes (see the README).

Never pay a fee to apply for a job.
