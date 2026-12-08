# HelpDesk Lite (Trudesk) – Frontend

DCIT 321 · Group project C15 · SLA rules, automatic escalation, rules engine, monitoring.

Frontend implementation of our Figma designs. Plain HTML, CSS and JavaScript: no install and no build step.

## Run it
- Double-click `index.html`, **or**
- `npx serve .` and open the link it prints.

## Screens and the requirements they cover
| Screen | Route | Requirements |
|---|---|---|
| Login | `#/login` | FR-E1 |
| Dashboard (live SLA countdowns) | `#/dashboard` | FR-N3, NFR-6 |
| Tickets (tabs, search, sorted by SLA) | `#/tickets` | FR-N3, FR-E8 |
| Ticket detail (SLA timer, pause clock, escalation history) | `#/ticket/1042` | FR-N2, FR-N3, FR-N6 |
| New ticket (SLA preview) | `#/new` | FR-E2, FR-N1 |
| SLA Rules (admin only, change log) | `#/sla` | FR-N1, FR-N5, NFR-5 |
| Automation rules (rules engine) | `#/automation` | FR-N7 |
| Reports (compliance per priority + event log) | `#/reports` | FR-N8, FR-N9 |
| Settings (business hours, roles) | `#/settings` | FR-E1, FR-E6 |

## Code structure
- `js/sla-engine.js`: **rules engine (FR-N7)**. All SLA and escalation logic is here, separate from the UI.
- `js/data.js`: sample tickets, rules and users (replaced later by the Trudesk API and MongoDB).
- `js/app.js`: screens, router, and the live timer that runs escalation checks.
- `css/styles.css`: design tokens taken from the Figma style guide.

## Demo script (5 min)
1. Sign in as **Admin**. The dashboard shows live countdowns: green on track, ▲ amber at risk, ✕ red breached.
2. Ticket **#1044** breaches about 90 seconds after load. A red alert pops up, the bell gets a notification, and the status becomes *Escalated*. Exactly once (NFR-2).
3. Open **#1039**: breach banner, red SLA bar and the escalation history (FR-N6).
4. Open **#1042**, click *Waiting on requester*. The clock pauses (FR-N2).
5. **New ticket**: pick a priority and the SLA preview changes. Create it and the countdown starts.
6. **SLA Rules**: change High to `0.05` hours and save. High tickets breach and escalate within minutes. The change log records who changed it (NFR-5).
7. Switch *View as* to **Agent**. SLA Rules is now locked (US-1).
8. **Reports**: compliance by priority and the structured event log (FR-N8, FR-N9).

## Team workflow
```bash
git clone https://github.com/<team>/helpdesk-lite.git
git checkout -b feature/<your-name>-<screen>
# make changes
git add . && git commit -m "Add ..."
git push -u origin feature/<your-name>-<screen>
# open a Pull Request on GitHub, another member reviews and merges
```

## Next milestones
- Move these screens into the Trudesk codebase (github.com/polonel/trudesk) and connect them to its API.
- Jest unit tests for `sla-engine.js` (target ≥ 70% branch coverage, NFR-4), Stryker mutation tests, and GitHub Actions CI.
