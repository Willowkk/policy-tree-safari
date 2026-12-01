# Policy Tree · Safari Local Edition Design

> Version: v0.5 core + CVP Kits shell · Updated: December 1, 2026
> Product: A Safari PWA with no login and local storage
> Basis: The approved HTML prototype and confirmed rules. This document defines the target; test and release results are recorded separately.

> **Reading scope:** Sections 1–11 retain the historical v0.4 design and delivery facts. Section 12 defines the v0.5 implementation and acceptance criteria; its counting, missed-day, archive, migration, and concurrency rules take precedence. Section 13 covers the CVP Kits shell launched on 2026-11-30 and changes none of those business rules. Record this release only after verification, without treating earlier test counts as current evidence.

## 1. Purpose and Scope

Policy Tree helps a person prepare practical rules, successfully practice at most one new rule per day, and grow a visible tree of commitments. Sacred Seats provide separate manual records of focus commitments and their results.

The published address remains [Open Policy Tree](https://willowkk.github.io/policy-tree-safari/). The redesign retains static hosting and introduces no account or cloud database.

| Area | Decision |
| --- | --- |
| Audience | Long-term personal use; friends have independent local records |
| Platforms | Prioritize iPhone Safari; support modern Mac and Windows browsers |
| Installation | Use in a browser or add to the iPhone Home Screen; no development-signing renewal |
| Identity | No login or ChatGPT, QQ, or WeChat account binding |
| Storage | Persist in the current browser; report success only after a successful write |
| Transfer | Manual JSON export and import; no automatic synchronization |
| Reminders | No library replenishment prompt, scheduled reminder, push, calendar reminder, or notification permission |
| Policies | A name and a free-text rule; prepare first, practice, then activate |
| Sacred Seats | Multiple independent seats, manual records only |
| Visual style | Approved Preview.html: pale gray, white rounded surfaces, dark/gray text, restrained blue controls |

Native clients, QQ login, WeChat Mini Programs, cloud synchronization, and focus timing are outside this release. Program caching, local records, and exported files serve different purposes: offline launch, routine saving, and external recovery.

## 2. Principles

1. Reduce destinations and text. Remove slogans, decorative statistics, and repeated instructions.
2. Reveal details on demand. Click a node or seat to expand; click it again to collapse.
3. Let the user judge behavior. Missing a record, not opening the app, and not making a reservation are not automatic failures.
4. Preserve trustworthy history. Edits, returns, and broken chains leave records; updates and imports cannot silently discard local data.
5. Give accurate feedback. Failed writes are not successes, and read errors are not empty data.

## 3. Navigation and Visual Language

Use the same four bottom navigation destinations on phones and desktop windows:

| Order | Destination | Visible navigation |
| --- | --- | --- |
| 1 | Today | Text: 今日 |
| 2 | My Tree | Tree outline icon only |
| 3 | Settings | Text: 设置 |
| 4 | Sacred Seats | Chair outline icon only |

Icon buttons retain accessible names and selection states. Remove the top-left “国策树” brand from every page. The candidate library is accessible only from the top-right action on Today. Do not restore separate Library, History, or replenishment destinations.

Reference colors: background `#f5f5f7`, white surfaces, primary text `#1d1d1f`, secondary text `#6e6e73`, and accent `#0071e3`. Use system fonts, generous spacing, fine gray connectors, and a light selection outline. Avoid gradients, heavy shadows, badges, and dense metric panels.

Node names are approximately 17px and wrap instead of shrinking. Numbers have more emphasis. Forms, buttons, rounded corners, and focus states are consistent across pages. Preserve touch targets, visible keyboard focus, text scaling, and bottom safe areas. A wide tree scrolls inside its own region rather than overflowing the whole page.

## 4. Today and the Candidate Library

### 4.1 Prepare

Open Today → Candidate Library and enter a name and a free-text rule. Add multiple Ready policies whenever convenient; five is neither a limit nor a prompt threshold in this release. Incomplete drafts and previously Returned policies remain accessible.

Timing, triggers, actions, and exceptions can stay in one paragraph. Optional writing prompts must not become required steps or overwrite text.

### 4.2 Practice

Today is primarily one white card: name, full rule, “I did it,” and “Choose another.” Remove motivational slogans and statistics. An empty library provides a direct creation action.

Choosing a candidate creates Today's Trial, not an activation. Replacing it returns the previous candidate to Ready and does not consume the allowance. There is at most one trial at a time; choosing one each day is optional.

### 4.3 Activate

After “I did it,” explicitly select an Active parent or a top-level position and confirm. Do not silently attach a new node to the root. An invalid suggested parent must be reselected rather than silently becoming top-level.

A successful local save makes activation formal. After using today's allowance, users can still inspect the tree, prepare candidates, edit content, and record outcomes. Keep feedback short; do not add “That's all for today” text.

## 5. My Tree and Policies

### 5.1 Relationships

Show real parent-child connectors, with parents above children. Support multiple top-level branches, at most one parent per node, and no cycles. The visual starting point is a layout anchor, not a policy or an activation.

Relationships express return dependencies; the app does not claim to prove behavioral causality.

### 5.2 Cards and Details

A node displays its name and one bare number. This is its current adherence-day count since its most recent activation; omit visible “days” or “maintained” labels on the card while providing an accessible explanation.

The activation date counts as **1**, the next date as **2**. Use calendar-date difference in Asia/Shanghai plus one, not completed 24-hour periods. Returned nodes leave the Active tree; reactivation starts again at 1 and retains history. No daily check-in is required, and the app does not independently verify adherence.

Click a node to reveal details below the tree. Click the same node to collapse; click another to switch. The only information fields are:

| Field | Content |
| --- | --- |
| Content | Full rule and an Edit action |
| Activated at | Most recent activation timestamp, displayed in Beijing time to match the business day boundary |
| Maintained | Same day count as the tree |
| Changes | Edit time, previous full text, and new full text; an empty state if there are no changes |

Do not add creation time, status, parent name, child count, or repeated duration explanations. Recording a violation is an action; affected branches appear during confirmation rather than becoming extra detail fields.

### 5.3 Editing

Active policies allow direct rule-content editing. Save the timestamp and before/after text; unchanged content creates no change record. Do not change the ID, name, parent, activation time, adherence count, or daily allowance.

Directly reparenting an Active node is outside this release. Users judge the significance of a rule change; the app does not analyze it and automatically reset the node.

Do not independently collect a creation timestamp for new nodes. Existing creation fields may be retained for compatibility but are not displayed or substituted for activation time. Do not invent missing historical values. Save, operation, and edit timestamps serve different purposes and are not adherence start dates.

### 5.4 Allowance and States

| Rule | Definition |
| --- | --- |
| Daily allowance | At most one formal activation per local data space per day; optional |
| Boundary | Midnight in Asia/Shanghai, using the device clock |
| Equal treatment | Top-level, child, and reactivated nodes each consume one activation |
| No refund | A same-day return does not restore the allowance |
| Unlimited actions | Preparing candidates, editing content, choosing trials, reflections, and seat records |
| Old trials | Reselect a previous-date trial before activating it for today |

Compatible states remain Draft → Ready → Today's Trial → Active; a violation produces Returned, which can be revised, restored to Ready, and tried again. Editing or restoring does not replay activation or automatically restore descendants.

### 5.5 Violations and Reflection

A user initiates a violation. Preview the affected node and its Active descendants before confirmation. Return only that branch; retain ancestors, siblings, and history. A return is not deletion. Reasons and free-text reflections are optional and do not require a separate navigation destination.

Not opening the app, not recording an outcome, or not triggering a rule does not automatically fail it.


### 5.6 Visible History

My Tree's global Records shows activations, direct violations, dependent returns, reflections, and readable edits. Hide creation, trial selection, restoration to Ready, and import events so operational bookkeeping does not overwhelm the history.

An edit is readable when its trimmed note is nonempty, or its trimmed before/after content differs and at least one side is nonempty. Hide empty, whitespace-only, or unchanged edits without a readable note. A node's Changes uses the same test and shows “No changes yet” when nothing qualifies.

This filters presentation only. Retain every original event in local storage and JSON backups; activation allowances, data compatibility, and historical recovery are unchanged. This increment does not change Sacred Seat history.

## 6. Sacred Seats

### 6.1 Purpose and Cards

Record events reported by the user. There is no timer, countdown, running task, Start button, reservation-signal monitoring, 15-minute scheduling, or automatic outcome. Real-world reservation, initiation, and focus happen outside the app.

Create multiple seats with a name and rule. A real empty installation must not receive the prototype's example seats, success counts, or history.

Collapsed cards show only the seat name and the **current main-chain success count**. Expand a card to show its rule, chain selector, actions, precedents, and history. Click it again to collapse or another card to switch.

### 6.2 Independent Chains

| Chain | Meaning | Success | Violation |
| --- | --- | --- | --- |
| Main | Completed a task under the focus rule after starting | Manually add 1 | Reset only this seat's main chain |
| Reservation | Started as promised after making a reservation | Manually add 1 | Reset only this seat's reservation chain |

New chains start at 0; the first success makes 1. Multiple records per day are allowed. Inactivity, no reservation signal, and not opening the app do not break a chain. A successful reservation does not automatically complete the main chain; a failed reservation leaves the main chain intact, and a failed task does not undo an already fulfilled reservation.

Seats are also independent. Seat violations do not return policy nodes, and policy returns do not reset seats.

### 6.3 Record Completion

Select a chain, choose Record Completion, optionally describe the event, and save. Record the save time rather than inferring real start or finish times. Increment only after saving successfully; duplicate submission must not increment twice.

### 6.4 Situations and Precedents

Describe the situation and applicable conditions, optionally choosing an existing current precedent, then select:

- **Allow and save as precedent:** Retain the count and save the condition for this seat, this chain, and its current generation. The same condition must remain allowed during that generation.
- **Rule a violation:** Preview the chain and count that will reset. Confirm to reset only that chain and begin its next generation.

A condition covered by an allowed precedent in the current generation cannot be ruled a violation. Allowing a situation does not automatically count as completing a task. The app matches explicit selections or identical condition text; it does not claim to infer semantic equivalence between different descriptions.

Breaking a chain retains prior successes, violations, allowed situations, and the previous count. Old-generation precedents are archived and visible but do not constrain the new generation. The other chain's generation and precedents stay unchanged.

### 6.5 Editing and Drafts

Seat names and rules can be edited. Record the time and before/after contents without resetting chains. History distinguishes main successes, reservation successes, allowances, violations, and edits, with their chains and timestamps. Precedents and records expand on demand.

Opening Record Situation must not lock the seat cards. Switching or collapsing preserves each seat's own unsaved text, chain selection, and edit draft; returning restores that seat's draft. A pending violation confirmation must not transfer to another seat and requires a new confirmation after switching. Drafts do not increase counts or appear as saved backup records. Persistence of unsaved drafts across reload is outside this release.

## 7. Settings: JSON Only

Settings normally contains only Export JSON and Import JSON. Do not add replenishment, language, timer, or installation controls. Necessary storage errors and update notices remain visible when relevant.

### 7.1 Export

Include policies, relationships, activations, returns, content changes, reflections, and all seats, chains, precedents, and seat records. Retain compatibility metadata when necessary. Unsubmitted forms must not be exported as completed records.

Share or download a `.json` file. Canceling system sharing must not report a completed backup. The file contains private original text; users choose a trusted destination, and the app does not upload it automatically.

### 7.2 Production Import

Accept JSON files only. Parse and validate structure, fields, relationships, daily allowance, and chain consistency before confirmation and one atomic save.

| Situation | Behavior |
| --- | --- |
| New policy, event, or seat IDs | Merge them into local data |
| Existing IDs | Current local records win; old backups do not overwrite them |
| Inconsistent tree, same-day activations, or chain data after merging | Reject the entire import; no partial write |
| Invalid/oversized file or failed storage write | Show an error and retain saved local data |
| Older production backup without seats | Read compatibly with an empty seat collection; do not add demo data |
| Compatible earlier cloud snapshot | Migrate saved state; never replay queued operations, confirm pending activations, or restore reminders |
| HTML prototype `policy-tree-preview` v1 | Convert the tree, candidates, Today state, content changes, and seat records, then apply the same production validation and merge |

Import is recovery and supplementation, not two-way synchronization. Editing a policy on a computer and importing it to a phone does not overwrite the phone's existing same-ID policy. Importing a complete backup into an empty space is the preferred replacement-device flow.

Version 1 of the separate HTML demonstration format is supported through strict conversion, with stable IDs for tree nodes and changes to prevent duplicate imports. Converted data still merges safely rather than replacing all production data. If the prototype activates multiple nodes on one day or contains invalid relationships or records, reject the entire import. Never change activation dates or discard nodes to bypass the rules; retain the original backup. Import and export files are limited to 20 MiB.

## 8. Compatibility, Persistence, and Offline Use

Retain the existing production storage entry point and saved policy IDs, states, relationships, activation events, and reflections. Use versioned validation and migration for new fields. Older events without before/after text must not acquire fabricated differences. Do not replay old sync queues or keep obsolete reminders and replenishment preferences active in the interface.

Keep the storage key `policy-tree:local:v1`. New writes use local envelope version 2; the new client reads both versions 1 and 2. Reading an old record does not itself write; the next successful save upgrades it. Old-version windows still open must refresh before modifying upgraded data, preventing old code from overwriting new seat records. Business JSON keeps `schemaVersion: 1`, separate from the envelope version.

Same-origin ordinary tabs may share records. Different devices, browsers, origins, and Home Screen entries cannot be assumed to share storage. Each friend has a separate space; there is no server copy or cross-device allowance enforcement.

Read the latest state, validate, then write a complete snapshot before showing success. Use Web Locks where supported and page-local serialization otherwise. On quota, removal, or corruption errors, preserve recoverable data and do not silently overwrite with an empty tree.

First access needs a network connection. Once the static cache is ready, core reading, editing, activation, violations, seats, and export can work offline. Report readiness only when the app's own Service Worker registration is active, not because another scope has a worker.

Users choose when to apply an available update and save their forms first. Program updates retain personal records. Failed compatibility validation must show an error instead of initializing over existing data. Installation and caching are not backups; clearing or reclaiming browser storage requires a previously exported JSON for recovery.

## 9. Implementation and Release

| Layer | Direction |
| --- | --- |
| Interface | React and TypeScript components matching approved HTML |
| Rules | Independent policy and seat transitions and validation |
| Persistence | localStorage snapshot, repository, deduplication, concurrency coordination |
| Backup | JSON export, old-version migration, safe merge, full validation |
| Offline | Static Service Worker cache and user-confirmed updates |
| Delivery | Vite, GitHub Actions, GitHub Pages at `/policy-tree-safari/` |

This repository is the current implementation. v0.5 starts at [index.html](index.html) with [public/app](public/app/) business modules. The earlier React implementation and tests remain for compatibility checks; external historical implementations and HTML mockups are not runtime dependencies or real-record sources.

Keep the original public URL. Before release, run type checking, rule/storage/backup tests, production builds, and desktop interaction checks, then inspect deployed assets, update behavior, and old-data compatibility. Record actual results separately from these targets.

## 10. Acceptance and Validation Limits

| Area | Acceptance |
| --- | --- |
| Navigation | Four destinations in order; icon-only tree/chair with accessible names; no brand heading |
| Today | No slogans or replenishment prompt; selection is not activation; explicit parent choice |
| Tree | Real connectors, toggle details, first day 1, correct rollover and rebuilding |
| Edits | Active content changes record before/after/time without altering parent, activation, or allowance |
| Returns | Preview and return only the node and Active descendants; retain history and consumed allowance |
| Seats | Independent seats, minimal collapsed cards, per-seat drafts after switching |
| Chains | Independent increment/reset; no inactivity failure; no duplicate-submission increment |
| Precedents | Current-generation protection; archived old generations; other seats and chains unaffected |
| Storage | Reload retains data; failed writes are not successes; damaged data is not silently replaced |
| Backup | Old production snapshots migrate; complete JSON round trip; local IDs win; contradictions reject atomically |
| Offline/update | Core flows work after caching; readiness uses own scope; updates retain data |
| Device | Physical-device checks for touch, keyboard, safe areas, file save/import, and Home Screen installation |

### 10.1 Local Validation Record (October 18, 2026)

- **79/79 automated tests passed**, along with TypeScript checking and the GitHub Pages project-path production build.
- In the desktop in-app browser at a `390 × 844` viewport, verified candidate selection, explicit parent selection, day-1 activation, before/after content changes, and node expansion/collapse.
- Verified per-seat drafts and precedent switching, independent chains, and a reservation-chain violation leaving the main chain unchanged.
- Downloaded a real JSON file and restored **5 policies and 2 seats** into an empty local entry point.
- After stopping the local server, reload still worked; a seat record added offline survived another reload. Existing records also survived a Service Worker update.

These results cover local automation and desktop browser checks. Physical iPhone Home Screen installation and system file sharing/restoration have not been tested; a simulated phone viewport is not a device test.


### 10.2 Publication Record (October 18, 2026)

This iteration was published at the [existing address](https://willowkk.github.io/policy-tree-safari/) from commit `fea2a58c4c0b4641d9b0c1a64bb4224af356b96e`. The [GitHub Actions deployment](https://github.com/Willowkk/policy-tree-safari/actions/runs/39123725458) succeeded.

The live HTML, JavaScript, CSS, Service Worker, and manifest returned HTTP 200. JavaScript `index-DSJHs01r.js` and CSS `index-BItqZ4Ix.css` matched the locally validated build. A desktop browser with the earlier v0.3 cache offered Update Now; applying it opened the new four-destination interface without clearing website data.

These publication checks do not add physical iPhone coverage. Installation, system file sharing, and recovery still need device validation.

### 10.3 History Filtering Validation and Publication (October 18, 2026)

For this increment, **82/82 automated tests passed**, along with type checking and the GitHub project-path production build. In a desktop browser at `390 × 844`, importing a backup containing older operational events produced 3 visible global records (activation, an actual content edit, and reflection) and 1 visible node change. A JSON downloaded through the interface still contained all **11 original events**, confirming that filtering changes presentation only.

Commit `e491f918e78f51247fa26ba7907ee7e111686854` was deployed successfully by [GitHub Actions](https://github.com/Willowkk/policy-tree-safari/actions/runs/39129864315). Live JavaScript `index-ChCRTE4H.js` and CSS `index-BItqZ4Ix.css` matched the validated build. After clicking Update in the desktop browser, the loaded script changed from `index-DSJHs01r.js` to `index-ChCRTE4H.js`, as verified.

These incremental results retain the historical records in 10.1 and 10.2 and add no physical iPhone installation or system-file-operation coverage.

## 11. References and Revision

- Historical approved prototype (not a production data source)
- [Chinese design](Design.md)
- [Chinese design](Design.md)
- [English usage guide](README_EN.md)
- EDmond reference article (historical research material, not distributed with the app)

Older visual mockups are retained only as historical references. No new image generation is required for this revision.

| Date | Version | Change |
| --- | --- | --- |
| October 18, 2026 | 1.0 (historical document) | Consolidated the earlier Safari local edition and five-page navigation |
| October 18, 2026 | v0.4 | Approved minimal four destinations, editable nodes and day-1 counting, multiple manual Sacred Seats, local-data and JSON compatibility |
| October 18, 2026 | v0.4 increment | Simplified My Tree history by hiding operational events and unreadable edits; retained all raw events and JSON backup data |

## 12. v0.5 Current Implementation and Release Acceptance (October 26, 2026)

### 12.1 Scope and Source Entries

v0.5 retains the complete candidate, edit, violation, reflection, two-chain Sacred Seat, and JSON baseline while integrating the approved direction filters, daily maintenance, complete past rounds, and growth observations. Keep the pale-gray background, white rounded surfaces, dark/gray text, blue actions, four destinations, on-demand details, and accessible icon names.

- [Production entry](index.html)
- [Production business modules](public/app/)
- [English guide](README_EN.md) · [中文说明](README_CN.md) · [中文设计](Design.md)

Production uses the real Beijing date, persistent local records, and PWA offline caches. There is no inspection clock or example reset; query parameters such as `?audit` cannot switch real records to simulated time. New storage is empty, and supported legacy local records migrate without copying demonstration data. Reopening never reseeds a tree.

The following records implementation and acceptance requirements. Final test and deployment results are recorded separately; unfinished checks must not be described as passed.

### 12.2 Complete Baseline and Replacements

| Area | Preserve | Addition or explicit replacement |
| --- | --- | --- |
| Navigation and style | Today, tree icon, Settings, chair icon; no brand heading, slogans, or replenishment prompts | Add maintenance and disclosures within existing pages, not a dense dashboard |
| Candidates | Today entry; name and free text; Ready, Draft, Returned; create, edit, replace a trial, restore to Ready | Associate Capability/Vitality/Presence directions; do not leave only a sample Active tree |
| Activation | After practice, explicitly choose an Active parent or top level; first day 1; at most one activation daily; no same-day refund | Rebuilding creates a new round, preserving actual relationships rather than splitting into three trees |
| Tree and details | Real connectors, name and number, click to expand/collapse; content, activation time, count, changes | Count genuinely confirmed maintenance days instead of v0.4 calendar differences |
| Editing | Active content edits retain timestamp and before/after text; no change to activation, parent, or allowance | Archive all rule versions; an edit is not evidence of growth |
| Violations and reflections | Preview affected node and Active descendants; retain ancestors, siblings, and reflection access | Open complete snapshots of ended rounds; never revive an old round through rebuilding |
| History | Section 5.6's meaningful-event filtering, readable edits/reflections | Include missed-maintenance settlement; retain every raw event and backup record |
| Sacred Seats | Multiple seats, names/rules, independent main/reservation chains, completions/situations, precedents, generations, edits, history | Remain manual and exempt from tree-wide daily maintenance/end rules |
| Seat interaction | Same-card toggle, per-seat drafts and chain selection, no transferred violation confirmation | No timer, countdown, reservation scheduling, or automatic detection |
| Settings and data | No login, isolated persistent local storage; JSON export and import; local IDs win; contradictions reject atomically | Include rounds, observations, maintenance; prevent archived-round revival; reject conflicting trials |

### 12.3 Daily Maintenance Replaces Calendar Counting and Missed-Day Rules

Continue using calendar days in `Asia/Shanghai`. Today offers one confirmation that all policies Active last night were maintained. A node activated today does not receive an additional count from this confirmation of last night. Direction filters do not change the confirmation's scope.

| Situation | New agreement |
| --- | --- |
| Newly activated | Round starts at 1 and consumes the day's sole activation |
| Confirm last night's maintenance | Record the applicable date for eligible Active rounds; increase only for genuine dates not already counted, never recounting the activation day |
| Not yet confirmed today | No increase merely because the date changed; do not invent success records |
| Repeat clicks or submissions | No duplicate count; at most one record per round and confirmation date |
| A whole calendar day missed without confirmation | On the next open, settle and end all then-Active rounds, not only the filtered direction |
| Settled round | No undo, revival, or retroactive confirmation; retain a complete archive for reflection/repreparation |
| Reactivation | A new round and activation time, starting at 1 and still subject to one activation daily |

Confirmation reports adherence last night. A streak is supported only by actual consecutive confirmation dates in the same round; summing records across a gap does not create continuity. Calendar differences, observation dates, edits, imports, and follow-up observations cannot add maintenance days. Missing early history remains unknown, and only a later evidenced consecutive segment may be counted. There is no backfilling, manual increment, historical-date editing, or revival of ended rounds.

For example, the October 25 button confirms through October 24. No confirmation is submitted throughout October 26. The app discovers and settles this on October 27, ending all current rounds. Keep the three dates distinct: endedAt, the first unmaintained business date, is October 25; missedSubmissionDate, the missed-button date, is October 26; recordedAt is the actual October 27 processing timestamp. Preserve the supported day count separately from elapsed calendar duration, without counting the missing dates or discovery day as successes.

Sections 1–11's automatic calendar growth and no-failure-on-inactivity rule describe published v0.4 only. They do not govern the v0.5 policy tree. Sacred Seats still follow manual outcomes and are not reset by inactivity, no reservation, or missed tree maintenance.

### 12.4 One Tree and Direction Filters

Maintain one real parent-child tree with All, Capability, Vitality, and Presence filters. Directions organize viewing and reflection; they do not create separate data spaces or alter failure propagation, activation allowance, confirmation, or settlement.

Retain ancestor context needed to understand filtered relationships, optionally de-emphasizing indirect matches. Never reparent matching children to the root, break relationships in data, or treat a hidden node as inactive. Nodes in different directions may have real dependencies. Older records without a known direction remain unclassified, not silently assigned to Capability; the user explicitly selects a primary direction during editing. Secondary directions are optional, and all views reference one node and one set of maintenance records.

### 12.5 Past Rounds and Complete Archives

User-reported violations still preview and confirm the selected node and its Active descendants. Missed-day settlement ends the entire tree under Section 12.3. Both retain definitions and complete history.

Persist the archive snapshot, removal from the current tree, and closure marker as one complete snapshot. A failed write must not report success or discard records/input drafts. Mandatory settlement is saved first; a subsequent failed edit, import, or other action cannot undo a committed closure. Reopening does not archive the same round repeatedly.

Every ended round must retain:

- Round ID, source-policy ID, name, direction, complete rule text, and every before/after rule version.
- Original parent-child relationships and end-of-round node/branch snapshots that remain understandable after removal.
- Activation time, actual interruption/end information, actual app settlement timestamp, and reason; do not collapse distinct meanings or backdate processing.
- Genuinely confirmed dates and operation timestamps, with the count supported by those records; do not invent confirmations for missed days.
- Violation notes, impact source, reflections, and relevant history.

Past Rounds expands on demand and opens complete snapshots. Current rule text must not replace old versions. Rebuilding never reuses an ended round's Active identity, count, or confirmations. Candidates may retain source-round links, but new practice and activation create a new round.

### 12.6 Growth Observations

Growth Observations is collapsed by default and independent of maintenance. Record improvement, ongoing difficulty, no change, or a new question without requiring a success narrative or claiming that a policy caused the outcome.

The minimum is a date and free text, organized by Capability, Vitality, or Presence. Optional additions:

- A comparison with an earlier situation.
- Links to one or more current nodes or ended rounds as possibly related policies.
- A follow-up to an existing observation, forming a continuing thread while retaining earlier text and links.

Click an observation to expand full text, comparison, linked nodes, and its related thread; click again to collapse. Links retain snapshots from the time of recording. Even after a round ends, its rule changes, or its direction is filtered out, users can open the recorded content, maintenance evidence, changes, and reflections. Follow-ups must not overwrite earlier observations or revive linked rounds.

An observation date can describe when something happened, but it is not maintenance confirmation or backfilling. Creating, editing, or following up cannot increase maintenance days.

### 12.7 Preserve Complete, Independent Sacred Seats

Keep multiple seats, each with its own name/rule, main/reservation success counts, current-generation allowed precedents, and complete history. Collapsed cards retain only the name and main count; details support manual completion, situations, allowed precedents, confirmed violations, and editing.

Chains increment independently and break into their own next generations. Archive old records/precedents; current-generation allowed conditions cannot be ruled violations. Edits retain timestamps and before/after text without resets. Switching seats preserves separate drafts and must never apply one seat's chain selection, text, or violation confirmation to another.

Do not introduce timing, reservation initiation, notifications, or compelled signals. Tree maintenance, missed-day settlement, and rebuilding do not affect seat counts, and seat failures do not affect policy rounds. Growth Observations must not reduce this baseline to a single sample counter card.

### 12.8 Complete JSON Backup, Import, and Compatibility

Settings retains both Export JSON and Import JSON, not export alone. Complete JSON includes the current tree and real relationships; ended rounds/version snapshots; observations with threads and linked snapshots; Ready/Draft/Returned/Today's Trial; maintenance and activation-allowance history; all raw tree-edit/violation/reflection events; and every seat's two chains, generations, precedents, edits, and history.

Validate before confirmation, merge with local priority, and save atomically:

| Situation | Treatment |
| --- | --- |
| New IDs | Add to the corresponding collection |
| Existing IDs | Current content wins; append new history by stable event ID; reject contradictions with immutable saved facts |
| Evidence that the same round is archived | Never restore that round as Active; archival evidence takes precedence over an older backup's Active status |
| Different trials in local data and backup | Reject the entire import rather than silently discarding or activating either |
| Contradictory relationships, rounds, confirmations, allowance, observation references, or seats | Reject in full; no partial import or changed dates to bypass rules |
| Older data without maintenance evidence | Preserve verifiable raw history; do not convert old calendar differences into fabricated confirmations |

When older production or Growth v1 data lacks confirmation evidence, mark `legacyMaintenanceUnknown`. Retain the former displayed number only as `legacyDisplayedDays`, never as genuine confirmation records or maintenance days. Explain that the evidence is unknown; retain original text and verifiable history without inventing past successes to fill missing fields.

Production starts with an empty data space and never creates demonstration nodes, seats, counts, or history. There is no example-reset escape hatch. Restore complete backups into empty storage or safely merge into existing data; validate, settle, and confirm in either case.

Export/recovery preserves hidden raw events; filtering affects display only. Import does not replay queued operations or count as maintenance, growth, or activation. Old archives cannot revive ended rounds; rebuilding requires practice and a new round.

v0.5 retains the original application address and local-storage key, migrates supported older envelopes, and preserves the original snapshot. Section 12.12 defines migration and old-client write protection.

Where Web Locks is supported, only one window in the same local data space may write; other windows are read-only. If safe locking is unavailable or denied, remain read-only: do not initialize, settle, or write; allow reading/export of the last saved records and explain the need for a supported environment with safe locks, such as the original HTTPS app address. Automatic rereads retain unsubmitted drafts, while explicit imports clear them through confirmation. Read/write errors preserve the last usable records and show an error instead of overwriting original storage with empty data or examples.

### 12.9 Acceptance Checklist

| Area | Evidence required |
| --- | --- |
| Baseline | Four pages, candidates/drafts/returns, explicit parenting, edits, violation scope, reflections, meaningful history |
| One filtered tree | Filters do not change relationships or tree-wide maintenance/end scope |
| Genuine counts | Activation starts at1; only consecutive evidence counts; no automatic/duplicate/observation increments |
| Missed-day settlement | All active rounds end; archive, removal, and terminal markers save together, with no undo/backfilling |
| Complete archives | Original rule and versions, parents, evidence/counts/elapsed duration, three distinct dates, reflections and observation snapshots |
| Sacred Seats | Independent multiple two-chain seats, precedents/generations/edits/history/drafts, unaffected by tree-wide ending |
| JSON | Complete tree/archive/maintenance/observation/candidate/seat round trips; no revival; contradictions reject atomically |
| Legacy data | Actual local envelopes and backups migrate with raw data preserved; unknown evidence remains unknown |
| Storage/concurrency | Refresh persists; failures retain data/drafts; unavailable safe locks mean read-only |
| PWA | Subpath resources, offline cache, release fingerprint, explicit update action, retained personal records |

### 12.10 Validation and Publication Record

On October 26, 2026, the production project passed **162/162 tests**: 82 legacy compatibility tests, 63 regressions executing the released maintenance/archive/backup/storage/seat/observation modules, eight real local-storage migration tests, five production PWA tests, two production clock/JSON format tests, and two executable-asset fingerprint tests. Run `npm test`.

The actual project-path build, `POLICY_TREE_BASE=/policy-tree-safari/ npm run build`, verifies 10 script dependencies and 20 offline assets. Every classic executable URL has a content hash, and the worker release fingerprints all deployed files. Production exports use `policy-tree-backup` version 3 without example markers.

Desktop browser checks against the built project path covered a blank installation, candidate creation and explicit parenting with activation at 1, linked growth observations, a seat with main 0 and reservation success 1, full JSON export/import and reload, an explicit PWA update that loaded new fingerprinted scripts while retaining records, and reopening after the local server stopped. Actual released-model fixtures verify old local-envelope migration, original raw preservation, and refusal of writes from a still-open old client.

This main-branch change is the v0.5 release. A push triggers the [GitHub Pages workflow](https://github.com/Willowkk/policy-tree-safari/actions/workflows/deploy.yml); its result for the commit is the publication evidence. Physical iPhone verification remains outstanding.

### 12.11 Boundaries

- **Local history:** A known terminal marker blocks revival in that local data space. Empty storage cannot know what happened after an old backup was exported elsewhere; no global rollback prevention across devices, edited files, or cleared storage is promised.
- **Storage entry:** Do not assume that addresses, browsers, private sessions, and Home Screen entries share storage. Transfer using complete JSON; browser clearing/eviction still requires external backup.
- **Concurrency:** One safely locked writer per data space. Missing or denied locks means read-only access to the last saved records and export, never an unprotected write fallback.
- **Actual settlement:** A closed page is not claimed to execute an exact-time background reset. Settle before interaction when reopened in a writable environment and retain the actual processing timestamp. Failed storage cannot be reported as successful settlement; clock reversal cannot backfill.
- **Physical device:** Desktop checks do not establish physical iPhone Safari storage, system share, Files restore, or Home Screen installation behavior. This iteration has not been tested on a physical iPhone.

### 12.12 Existing Local Data Upgrade

Retain the original address and `policy-tree:local:v1` key. Read legacy `policy-tree-local` envelopes1/2 and migrate under safe write ownership to envelope3. Preserve the complete original snapshot; migration or write failure must not overwrite the saved record. Old v0.4 clients cannot decode envelope3, preventing an old open tab from writing its earlier model over archives/observations. Update those tabs before editing again.

Legacy data has no daily-maintenance evidence. Preserve nodes, complete events, both seat chains, and original content; old calendar numbers are retained only as legacy display values, never fabricated success records. Arm strict maintenance on the migration date without retroactively penalizing dates governed by the older app. Unassigned directions require user confirmation instead of being silently labeled Capability.

Migration is not automatic sync. Never replay queued operations or pending activations, and never offer a way to undo already-saved terminal facts. Old JSON restored into fresh storage follows the same unknown-evidence and genuine-maintenance rules.

## 13. CVP Kits Shell (launched 2026-11-30)

> This section describes the kit layer only. The maintenance, missed-day settlement, archive, observation, and seat rules in Section 12 remain in force unchanged.

### 13.1 Goal and Constraints

Policy Tree needs company: further tools that share the same local storage, backup format, and visual language, without introducing accounts, sync, or cross-device machinery.

| Constraint | Decision |
| --- | --- |
| Shape | Still a static PWA: no server, no database, no account |
| Data space | Every kit shares one local data space and one write lock |
| Dependencies | The shell is a classic script with no build-time or runtime third-party library |
| Mounting | Exactly one kit is mounted at a time; switching unmounts the previous one |
| Branding | The Hub is titled CVP Kits; inside a kit no brand heading is shown |

### 13.2 Hub and Routing

| Route | Presentation |
| --- | --- |
| `#/` | Hub: two-column kit grid plus global backup controls |
| `#/kit/<id>` | That kit; underscores become hyphens in the route |

- Cards combine an 80px icon with the kit name; a kit without an icon falls back to its first letter, marked `aria-hidden`.
- An unrecognised hash is normalised back to `#/` with `history.replaceState` rather than rendering a blank page.
- The document title is `CVP Kits` or `<kit name> · CVP Kits`.
- After a route change focus moves to the Hub heading or the kit container, and the page returns to the top. Re-entering the same kit neither remounts it nor moves focus again.
- `[← HUB]` returns from a kit, sitting leftmost in Policy Tree's bottom navigation rather than consuming one of the four primary entries.

### 13.3 Kit Contract

| Field | Requirement |
| --- | --- |
| `id` | `^[a-z][a-z0-9_]*$`; also the backup payload key, so it must not change after release |
| `name` | Non-empty; used by the card and the title |
| `icon` | Optional relative icon URL |
| `version` | Non-empty string |
| `mount(container, context)` | Render; `context` exposes `navigate` and `notifyStatusChange` |
| `unmount()` | Release the view; the local data session may outlive it |
| `getStatusSummary()` | Return a summary synchronously, without writing |
| `exportData()` | Return the kit's complete payload synchronously |
| `validateAndImportData(data, { dryRun })` | Validate before committing; `dryRun` returns a summary only |

A missing method, an invalid id, or a duplicate registration throws, and the registry itself is frozen against runtime extension.

### 13.4 Global Backup Envelope v4

| Field | Meaning |
| --- | --- |
| `envelope_version` | Fixed at 4 |
| `app` | Fixed at `cvp_kits_suite` |
| `exported_at` | ISO timestamp that must also be a valid calendar date |
| `active_kits` | Non-empty, duplicate-free key list that mirrors `payload` exactly |
| `payload` | Object keyed by kit id |
| `revision` | Optional non-negative safe integer; local records must carry it |

- Files are capped at 20 MiB and rejected above that.
- Export prefers the system share sheet, named `cvp-kits-YYYY-MM-DD.json`. A cancelled share counts as incomplete and never degrades into a silent download; hosts without sharing fall back to a download.
- Restore is fixed as validate → summarise → confirm → commit in registration order. If any kit fails validation, or the backup names an unknown kit, it is rejected whole before confirmation.
- A multi-kit write is not a cross-kit transaction: after confirmation each kit commits in turn, and a mid-way failure names both the kits saved and the kit that failed, keeping the pending import retryable. Policy Tree's merge rules are idempotent by ID, so a retry does not double-count.
- Legacy single-app `policy-tree-backup` v3 and local `policy-tree-growth-local` v3 files still import, wrapped as a `policy_tree` payload and flagged as migrated.

### 13.5 Local Storage and Older Clients

The local record stays on `policy-tree:local:v1`, now holding a Kits envelope with a `revision`. An older client refuses that shape instead of overwriting it, so a still-open old tab cannot write back the old model and drop archives or observations. A local envelope may carry exactly one kit payload.

### 13.6 Write Lock and Read-Only Boundary

| Writer state | Hub behaviour |
| --- | --- |
| `loading` | Export, import, and confirm all disabled |
| `readonly` | Export only; import and confirm disabled |
| `primary` | Everything enabled |

The state comes from the same Policy Tree safety lock. A writable window settles missed maintenance before entering a kit, matching Section 12; a read-only window can still browse, read, and export the last saved record.

### 13.7 Manual Update Check

Production builds only. It requests newer assets once and reports "a new version is ready", "preparing assets", "already current", "cannot check", or a temporary failure. The app never updates, reloads, or replaces records on its own.

### 13.8 Verification and Boundaries

On 2026-12-01 the project passed **202/202** tests, 32 of them covering the shell: 6 for the registry contract, 10 for the Hub, 16 for shell flows. Those tests use `node:test`, a `vm` context, and a minimal DOM stub, adding no dependency such as jsdom. The project-path build and the GitHub Pages workflow both pass.

Boundaries: physical iPhone Home Screen installation, system sharing, and file restoration remain untested; multi-kit restore validates everything first and then commits kit by kit, so a storage failure can leave some kits already written; a second kit does not exist yet, so how a two-column grid breathes with a single card is unverified on a real device.
