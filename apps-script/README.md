# Elevate Goal Setting Portal — Google Apps Script version

KRA/KPI goal entry with weight validation, manager Submit → Approve/Return →
Resubmit workflow, dashboards, and a separate promotion-readiness
self-assessment (rate yourself against your next career-ladder level's
competencies, with live level indicators) — all running entirely inside
Google Sheets + Apps Script. No installs, no database to stand up — deploy
straight from your browser.

Data lives in a Google Sheet (one tab per table); the UI is served by
Apps Script's `HtmlService`.

## Deploy (about 5 minutes)

1. **Create a new Google Sheet.** Go to [sheets.google.com](https://sheets.google.com) → Blank spreadsheet.
2. **Open the script editor.** Extensions → Apps Script.
3. **Create the files.** This project has 10 script files (`.gs`) and 3 HTML
   files. In the Apps Script editor:
   - Delete the default empty `Code.gs` content (you'll paste real content into it next).
   - For each file below, use the `+` next to "Files" → **Script** (for `.gs`) or **HTML** (for `.html`),
     name it exactly as shown (no extension needed when naming — Apps Script adds it), and paste in the matching file's contents from this folder:
     - `Schema.gs`
     - `Db.gs`
     - `Domain.gs`
     - `Auth.gs`
     - `Repository.gs`
     - `SeedData.gs` *(large — it's the embedded competency dictionary + role mapping)*
     - `PromotionData.gs` *(the promotion-ladder competency mapping)*
     - `Seed.gs`
     - `Code.gs`
     - `Admin.gs`
     - `Report.gs` *(builds the downloadable .xlsx report)*
     - `Index.html`
     - `Stylesheet.html`
     - `Javascript.html`
4. **Seed the data.** In the Apps Script editor toolbar, select the function
   dropdown (next to the Debug button), choose `seedAll`, and click **Run**.
   - The first run will prompt you to authorize the script (it needs
     permission to edit the Sheet it's bound to) — click through the
     "Google hasn't verified this app" warning (Advanced → Go to project (unsafe));
     this is normal for a script you wrote/pasted yourself.
   - Check the *Execution log* for `Seed complete: 19 competencies, 40 designations, 11 promotion levels.`
   - This also creates/populates tabs in your Sheet: Employee Details,
     Designations, Competencies, CompetencyLevels, RoleCompetencyMap,
     PromotionLevels, PromotionCompetencyMap, PromotionRatings, GoalCycles,
     Goals, KRAs, KPIs, ApprovalHistory.
   - **If you get "No spreadsheet found"**: your script isn't bound to a
     Sheet — this happens if you created the project at script.google.com
     directly instead of via a Sheet's Extensions menu. Fix it without
     starting over: open `Db.gs`, find `setupFromSheetUrl()` near the top,
     replace `"PASTE_YOUR_GOOGLE_SHEET_URL_HERE"` with your actual Sheet's
     URL (copy it from the browser address bar), select `setupFromSheetUrl`
     in the function dropdown, click **Run** once, then run `seedAll` as normal.
5. **Deploy as a web app.** Deploy → New deployment → gear icon → **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone** (or **Anyone within [your org]** if you're on Workspace and want it restricted)
   - Click **Deploy**, authorize again if prompted, then copy the web app URL.
6. **Open the URL.** You'll see the login screen.

Demo accounts (password `password123` for all — seeded by `seedAll`). The
login screen itself no longer lists these — it just tells people to sign in
with their work email and their Employee Code as the password, since that's
what real employees will actually do (see "Adding real employees" below):

| Email | Role | Business Role |
|---|---|---|
| `employee@example.com` | Employee (Business Analyst) | Associate |
| `manager@example.com` | Manager | Manager |
| `hr.admin@example.com` | HR Admin | — |

## Adding real employees

There's no separate database to set up — the **Employee Details** tab
created by `seedAll()` *is* the employee database, and it's already live
once you've deployed. You can add people two ways:

**Option A — edit the sheet directly.** Open the **Employee Details** tab
and add one row per person, in this exact column order:

| Column | Meaning |
|---|---|
| Employee Code | Unique per person — this is their row's internal id, so it must not repeat or be blank. |
| Name | Full name. Also what **Manager** below is matched against for other employees. |
| Brand | Free text (e.g. which brand/business unit they sit under). Shown on the My Details card as its own **Brand** row. |
| Designation | Must exactly match a name in the **Designations** tab, or leave blank. Purely informational — shown on the profile, no longer drives anything functional. |
| Business Role | Their level on the promotion ladder — must exactly match a name in the **PromotionLevels** tab (e.g. `Associate`, `Manager`, `Senior Vice President`). Usually leave this **blank**: for Full-Time staff, Designation already *is* a ladder level name, so it resolves automatically with no manual entry. Only fill this in when Designation uses a different job title than the ladder (or leave both blank for Faculty, not on this ladder yet). |
| Manager | Must exactly match another employee's **Name** in this same sheet, or leave blank. Add managers before the people who report to them. Shown in the UI as **Reporting Manager**. |
| Role | `EMPLOYEE`, `MANAGER`, or `HR_ADMIN` — controls app permissions (who can see the approval queue, etc). Not shown on the employee's own profile, just used internally. |
| Goal Cycle | Informational label for which round of goal-setting this is. |
| Assessment Period | Informational label for which performance/promotion assessment period this is. No longer shown on the employee's My Details card, but still included as a column in the downloadable Report. |
| Email | Their login email. Must be unique. |
| Password | Their login password — stored and compared as **plain text** (see note below), typically set to the same value as Employee Code. |
| Entity | Free text, separate from Brand. Shown on the My Details card as its own **Entity** row, right below Brand. This column is appended after Password (not inserted earlier in the order) specifically so adding it to an already-seeded sheet is just "add one new column at the end" — every other column keeps its existing position. |

Typos in Designation, Business Role, or Manager fail silently (that person
just won't see the relevant My Development-screen competencies, or their
goal won't route to the right approver) — there's no validation on a
hand-typed row.

**Option B — run a script.** In the Apps Script editor, open `Admin.gs`,
edit the values in `addEmployeeFromTemplate()` near the bottom (same
fields as above, in function-argument form), select it in the function
dropdown, and click **Run**. This validates Designation and Manager
against what's actually in the sheet before saving, so a typo throws an
error immediately instead of silently breaking that person's approvals
later. (Business Role isn't validated here since it doesn't apply to
everyone yet — e.g. Faculty.) Check the *Execution log* for
`Added new employee: ...`.

Either way, re-running with the same Employee Code updates that person
(name, password, role, designation, manager, etc.) instead of creating a
duplicate row — that's also how you reset someone's password later.

**On passwords**: they're stored as plain text, not hashed. Given the
password is typically just the Employee Code — already visible in the
next cell over — hashing it would only add friction, not real security.
This tool was already documented as not production-grade auth (see
Notes/limitations below); treat the Sheet itself as the sensitive asset
and control who has access to it.

## KPI weightage and units of measurement

Each KPI under a KRA now carries its own weightage and a Unit of
Measurement, alongside the existing Title and Target fields — not just
the KRA-level weight. When a KRA has any KPIs at all, their weightages
must sum to 100% (same all-or-nothing rule as KRA weights summing to
100% for the goal); a KRA with zero KPIs has no such requirement, since
KPIs stay optional. This is enforced both live in the UI (a per-KRA "KPI
weightage: X% / 100%" badge next to that KRA's KPIs) and server-side in
`validateKras_()` (`Domain.gs`), so it can't be bypassed by calling the
RPC directly.

The UOM dropdown's options are a plain JS array, `UOM_OPTIONS` near the
top of `Javascript.html` (currently `%`, `Number`, `Days`) — add more by
editing that one array, no schema change needed. The two new columns
(`weight`, `uom`) are appended at the end of the **KPIs** sheet's header
row in `Schema.gs`, matching the same "append, don't insert" pattern used
elsewhere for this reason: the KPIs tab is pure app output (never
hand-edited), so this doesn't carry the same live-sheet-corruption risk
the Employee Details columns do, but the pattern is kept consistent
anyway.

## Branding

The Elevate Education logo is embedded directly in `Javascript.html` as a
base64 `LOGO_BASE64` constant (no external image hosting needed) — it shows
on the login screen and in the top nav bar on every authenticated screen.
To swap it for a new logo, replace that constant's value with a new
base64-encoded PNG.

## Design system

`Stylesheet.html` defines the whole visual language as CSS custom
properties at the top of the file (`:root { --plum-800: ...; --gold-500:
...; }` etc.) — change a color, spacing value, or radius there and it
applies everywhere, rather than hunting through individual rules.

- **Colors** are sampled directly from the Elevate Education logo: a deep
  plum (`--plum-800`, `#450a3f`) as the primary color for headings, links,
  and primary buttons, and a warm gold (`--gold-500`, `#b3873f`) used
  sparingly as an accent (the login card's top border, the competency
  meter's gradient). Everything else — body text, borders, card
  backgrounds — is a warm-tinted neutral scale, not the generic cool gray
  most admin tools default to, so plum and gold don't have to fight the
  chrome for attention. Status badges (Draft/Submitted/Revision
  Required/Approved) use a separate semantic palette (gray/blue/amber/
  green) deliberately kept outside the plum/gold family, so a status is
  never mistaken for a brand accent.
- **Type scale**: headings (`h1`/`h2`) use a serif, **Source Serif 4**,
  loaded from Google Fonts via a `<link>` in `Index.html`'s `<head>` (with
  a `Georgia`/`Times New Roman` fallback stack for offline/blocked
  networks); body text, labels, buttons, and data use **Inter**. This is
  the app's one deliberate stylistic choice — a warm editorial serif
  paired with a clean sans reads as considered and calm rather than
  generic SaaS, which is the tone an internal HR tool used daily should
  have. `h3` is a small uppercase Inter label (`text-transform:
  uppercase`) used for sub-headers like "My Details" or "Manager
  decision" — worth knowing if you ever grep test/screenshot text for
  exact casing, since rendered text comes back uppercase even though the
  HTML has normal casing.
- **The competency meter** (Development tab) is the other deliberate
  choice: since the app's whole premise is a career *ladder* (five
  lettered bands, A through E), the rating control is styled to look like
  one instead of a bare `<input type="range">` — a plum-to-gold gradient
  fill with the five rungs marked underneath (`.meter`/`.meter-ticks` in
  Stylesheet.html), and the current score shown as a large serif number
  next to the competency name rather than a small floating badge. It's
  still a real native range input under the hood (see
  `meterFillPercent_`/`meterTicksHtml_`/`updatePromotionRatingLevelUI` in
  `Javascript.html`) — just a CSS custom property (`--fill`) driving the
  gradient — so keyboard control (arrow keys), screen-reader value
  announcements, and touch dragging all keep working exactly as they do
  on any other range input.
- **Accessibility**: every interactive element gets a visible plum focus
  ring on keyboard focus (`:focus-visible`, not `:focus`, so it doesn't
  show on mouse clicks) instead of relying on the browser default; color
  is never the only signal (status badges and buttons all carry text, not
  just color); `prefers-reduced-motion` disables the small hover/transition
  animations.
- **Responsive**: a single breakpoint at 640px stacks the nav links,
  shrinks the heading scale, and turns each row-style card (My Details,
  team member rows) into a stacked layout so it's usable on a phone
  without a separate mobile build.

## What employees see after logging in

Right after signing in, employees see a one-time **guidelines** screen
(edit the `GUIDELINES` array near the top of `Javascript.html` to change
the text) before landing on the **Employee Dashboard**. The dashboard also
shows a **My Details** card with their Employee Code, Brand, Entity,
Designation, Reporting Manager, and Goal Cycle. Assessment Period isn't
shown here (still included in the downloadable Report). Business Role isn't shown here
either (it's usually just a duplicate of Designation now that it
auto-resolves — see below) but still drives what they see on the My
Development tab; the internal permissions Role and their Email/Password
aren't shown either.

For managers, the dashboard's **My team** section shows their **entire
downline** (direct and indirect reports), split into two labeled groups —
**Direct reports** and **Skip-level reports** — so it's clear at a glance
who reports to them directly versus further down the chain (the
Skip-level group only appears when there is one). This is purely a
visibility grouping, computed client-side in `renderDashboard()` /
`teamMemberCardHtml_()` from the `isDirectReport` flag `getDashboard`
attaches to each team member (`emp.managerId === userId`); who can
actually approve/return a goal is still limited to that person's direct
manager — see `getApprovalQueue` in `Code.gs`, which is unchanged. HR's
**Org-wide rollup** stays a flat list, since the direct/skip-level
distinction doesn't apply to HR (they're not anyone's actual reporting
manager in the data).

## Role Readiness (the "My Development" tab)

Separate from goal-setting, every employee has a **My Development** screen
(titled "Role Readiness") where they self-rate against the competencies
expected at their *next* level on the Full-Time promotion ladder (their own
level's competencies, if they're already at the top). This isn't scored as
part of the goal — KRAs are the whole goal now — but it's tracked as a
standing development record (`PromotionRatings`), independent of any goal
cycle, so it survives `clearGoalData_()` and re-seeding.

The screen also shows an **Expected Average Rating badge** at the top (e.g.
"Expected Average Rating: 4–5/10"), pulled from the target level's
`maturityMin`/`maturityMax` in the PromotionLevels tab — generic, with no
role name attached, so a Senior Associate sees Assistant Manager's expected
average without it being spelled out.

**A goal can't be submitted until every competency on this screen has been
rated at least once** (see `validatePromotionRatingsComplete_()` in
`Repository.gs`) — but only when there's actually something to rate: an
employee whose Business Role/Designation doesn't resolve to a ladder level
(blank, a typo, or intentionally out of scope like Faculty) has no
competencies to rate, so their submission isn't blocked by a screen they
have nothing to fill in.

**The guided flow — one submit, for both:** the My Goals screen only has a
"Next: Rate competencies →" button, no Submit button of its own. Once your
KRAs are filled in, Next takes you to the My Development tab, which has the
*only* "Submit for approval" button — it saves and submits the KRAs and the
competency ratings together as one package (as long as your goal was loaded
this session and is still editable).

**Ratings lock with the goal.** Once submitted, both the KRAs and the
competency ratings become read-only (sliders disabled, no Save/Submit
buttons) until a manager decides. A manager's **Approve** locks them for
the rest of the cycle; a **Return** unlocks both again for editing and
resubmission — `savePromotionRatings` is gated on the same goal-status
check as `saveGoalDraft` (`getOrCreateGoal_` → `DRAFT`/`RETURNED`), so
there's no separate lock state to keep in sync.

**HR Admin can reopen an already-Approved goal.** Normally once a manager
Approves, that's final for the cycle — the only way back to editable is a
manager's Return, and only while the goal is still Submitted. As an
exception, an **HR Admin** (not a manager, even the employee's own manager)
can also Return a goal that's already **Approved**, from the same Approval
Detail screen — a dedicated "HR: Return for revision" card appears there
only for HR Admin, only on an Approved goal, with a required comment field
(same validation as a normal Return). This goes through the same
`decideGoal` RPC and the same RETURNED status as a regular Return; a
manager without HR Admin's `systemRole` never sees this control and is
rejected server-side if they somehow try. **This does delete Progress
Tracker data**, by design (confirmed as acceptable): achievement values
live on the KRA/KPI rows themselves, and once the employee edits and
resubmits, `saveGoalDraft` deletes and recreates those rows from scratch —
so any actuals a manager or HR had already entered against the old
KRAs/KPIs are gone the moment the employee saves over them. There's no
separate warning beyond the one shown on this screen at Return time.

**Managers review both together.** The existing Approval Detail screen
(Approvals → click an employee) now has a **Role Readiness** section right
below the KRAs, showing the same competency cards the employee sees
(rating, level name, behaviour indicators, self-assessment comments) —
read-only, no separate screen. It's populated by
`getPromotionReadinessSnapshot_()` in `Repository.gs`, added to the
`getApprovalDetail` payload. Since that RPC is only ever reached for a
goal that's already Submitted or later (via the approval queue), a
manager never sees an employee's still-drafting ratings. Approve/Return
still uses the one existing comment field — there's no separate
competency-specific comment.

**Business Role auto-resolves from Designation.** For Full-Time staff,
Designation already *is* a ladder level name (e.g. `Senior Associate`), so
it's picked up with zero manual data entry. Business Role only needs
filling in by hand when Designation doesn't match the ladder wording.

The ladder itself (`PromotionLevels`/`PromotionCompetencyMap` tabs) is
hand-transcribed from a "Promotion Architecture" proposal deck — 11
Full-Time levels (Associate → ... → Senior Vice President), each with 4-5
promotion-critical competencies and a target maturity band. That deck
marks the mapping as **proposed, pending validation** — if it changes,
edit those two tabs directly (same hand-editable pattern as
Designations/RoleCompetencyMap); `seedAll()` only upserts by name, so it
won't overwrite your edits. **Faculty is intentionally out of scope for
now** — it's a separate qualification-gated track in the source deck, not
a competency ladder, so Faculty employees should just leave Business Role
and Designation blank (or use a Designation that doesn't match a ladder
name) until that's designed.

## Progress Tracker (tracking actuals against KRAs/KPIs)

Separate from goal-setting and Role Readiness, there's a third screen,
**Progress Tracker**, for recording how much of an *Approved* goal has
actually been achieved so far. It only becomes available once a goal is
Approved — KRAs/KPIs are frozen at that point (the goal is no longer
editable), so progress numbers are never wiped out by a later edit.

**Who enters it:** the employee's direct manager, or HR Admin. Employees
see their own tracker read-only. Skip-level managers can already *see*
their downline on the dashboard, but entering progress stays with the
direct manager specifically, same authority boundary as Approve/Return.

**What gets entered, and how completion is computed:** for each KPI, the
manager enters the **actual current value in that KPI's own unit** — e.g.
`12` against a Target of `20` with UOM `%`, or `60` against a Target of
`500` with UOM `Number` — not an abstract 0–100 number. The KPI's
completion % is then `actual ÷ target × 100`. A KRA's completion % is the
weighted average of its KPIs' completion, using the same KPI weightages
validated to sum to 100% at submit time (`weightedKraCompletionPct_()` in
`Repository.gs`); a KPI with no achievement entered yet counts as 0% in
that average rather than being excluded, so a KRA doesn't misleadingly
read as "on track" just because its highest-weighted KPI happened to be
updated. A KRA with **zero KPIs** has no KPI data to compute from, so it
gets its own manually-entered completion % instead. The whole goal's
completion is the same weighted-average pattern one level up, using KRA
weights.

**Editing the sheet directly instead of the form.** Since the achievement
values live in ordinary columns on the existing KRAs/KPIs tabs (see
below), you can skip the in-app form entirely and just type a number
directly into a cell — the portal always reads the live sheet, so it
shows up immediately with no sync step, exactly like hand-editing
Employee Details. Two columns exist purely to make this practical:
**KRAs** and **KPIs** each got a denormalized, read-only-by-convention
`employeeName` column (and KPIs also got `kraTitle`), auto-filled by the
app when the row is created, so you can actually find the right row by
eye instead of chasing an opaque internal id.

The new columns, all appended at the end (never inserted earlier in the
order, same reasoning as Employee Details' Entity column): **KRAs** gets
`achievement`, `employeeName`; **KPIs** gets `achievement`, `employeeName`,
`kraTitle`.

## Report (a downloadable .xlsx, not a Sheet tab)

Managers and HR Admins both get a **Report** nav link with a single
"Download report (.xlsx)" button. Clicking it builds a formatted
spreadsheet and downloads it straight to the browser's Downloads folder —
there's no "Report" tab to go find in this Sheet anymore, and nothing
here writes to any tab you might hand-edit.

**Scope:** HR Admin's report covers everyone org-wide. A Manager's report
covers their **entire downline** (direct and skip-level reports, same
visibility as the dashboard's "My team" section) — this is a read-only
report, not an approval action, so it isn't limited to direct reports the
way Approve/Return is.

**Columns**, grouped left to right — Identity (Employee Code, Name,
Designation, Reporting Manager), Goal (Status, KRA Count, Total KRA
Weightage), Progress (Goal Progress % — the same weighted rollup the
Progress Tracker screen shows, blank if that goal isn't Approved yet),
Role Readiness (Current Level, Target Level, Competencies Rated, Avg
Self-Rating). The Goal Status and Goal Progress % cells are background-
colored to match the in-app badges (green Approved / 100%, amber
partial/Revision Required, etc.) so the whole sheet scans at a glance.

**How it's actually built** (worth knowing if this ever needs debugging):
Apps Script can't hand-craft `.xlsx` bytes directly, so
`buildReportXlsxBase64_()` in `Report.gs` creates a real temporary Google
Sheet, formats it (bold header, frozen row, the status/progress coloring
above), exports it through Sheets' own export endpoint
(`.../export?format=xlsx`), base64-encodes the bytes, and **deletes the
temp Sheet** before the RPC returns — it exists only for the duration of
that one click, nothing is left behind in Drive. The browser then turns
that base64 payload into a real file download client-side
(`downloadBase64File_()` in `Javascript.html`) via a Blob and a throwaway
`<a download>` link, since there's no way to trigger a native "Save As"
dialog directly from Apps Script. The very first time this runs, Google
may prompt for a one-time re-authorization (creating/deleting Drive files
is a broader permission than the rest of the app uses) — same kind of
click-through as the first time you ran `seedAll()`.

## Re-seeding

`seedAll()` is safe to re-run at any time, including after you've added
real employees or they've started entering goals. It upserts the reference
data (Competencies, CompetencyLevels, Designations, RoleCompetencyMap,
PromotionLevels, PromotionCompetencyMap, the `FY2025-26` cycle) by matching
on name rather than wiping the tabs, so existing ids and any data that
references them stay valid. It never touches an existing employee (demo or
real) or any Goal/KRA/KPI/ApprovalHistory/PromotionRatings data — only
inserts the 3 demo accounts if they're missing. Use it to pick up changes
to the competency dictionary or promotion mapping without disturbing
anyone's real data.

If you deliberately want to wipe all goal data and start a cycle over,
select `clearGoalData_` in the function dropdown and run it manually —
`seedAll()` never calls it automatically.

## Updating the code after editing a deployment

If you change any file's content in the editor, existing web app URLs keep
serving the **old** code until you create a new deployment version:
Deploy → Manage deployments → pick the deployment → Edit (pencil icon) →
Version: **New version** → Deploy.

## Regenerating SeedData.gs

`SeedData.gs` is generated from `prisma/seed-data/competency-dictionary.json`
and `prisma/seed-data/role-competency-map.json` (the same source files the
Next.js version seeds from). If those change, regenerate with:

```bash
python3 -c "
import json
with open('../prisma/seed-data/competency-dictionary.json') as f: d = json.load(f)
with open('../prisma/seed-data/role-competency-map.json') as f: r = json.load(f)
out = '/** Embedded reference data (generated). Do not hand-edit. */\n\n'
out += 'var COMPETENCY_DICTIONARY = ' + json.dumps(d, ensure_ascii=False) + ';\n\n'
out += 'var ROLE_COMPETENCY_MAP = ' + json.dumps(r, ensure_ascii=False) + ';\n'
open('SeedData.gs', 'w').write(out)
"
```

## Notes / limitations vs. the Next.js version

- **Auth is minimal by design**: passwords are stored as plain text (see
  "On passwords" above), and the "session" is just the logged-in user's
  row id held in the browser tab's memory for the page's lifetime — not a
  real auth token. Fine for a demo/test tool; not something to expose
  with real employee data as-is.
- **No cycle-switching UI**: like the Next.js version, one active
  `GoalCycle` at a time (seeded as `FY2025-26`).
- **No HR admin screen for editing the dictionary/role mapping** — same as
  the Next.js version, that's managed via `seedAll()` / editing the Sheet
  tabs directly for now.
