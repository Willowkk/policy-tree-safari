# CVP Kits · Policy Tree

> Collaborators and agents: read [`AGENTS.md`](AGENTS.md) first — red lines, commands and known traps live there.

[简体中文](README_CN.md) · [Product design](Design_EN.md) · [Open app](https://willowkk.github.io/policy-tree-safari/)

A personal workbench PWA with no login and local storage. The Hub organizes entry points by kit and currently ships two: **Policy Tree** (v0.5 core) and **Sacred Seats**. They keep separate records and separate backup keys while sharing one write lock. There is no automatic sync, account binding, system reminder, focus timer, or reservation scheduling.

## The Hub: CVP Kits

Opening the app lands on the CVP Kits Hub: one full-width row per kit with its name, live status and a chevron, followed by a "Data and updates" group. On an iPhone the two kits and every global action fit on one screen without scrolling.

- Kits register under a stable ID. `policy_tree` is Policy Tree's backup key, at route `#/kit/policy-tree`. Unrecognised addresses fall back to the Hub.
- Under each card name sits one status line from the kit itself, such as "5 policies · last night pending". It is read-only and never triggers a write.
- Only one kit is mounted at a time. Return with `[← HUB]`, the leftmost bottom-nav item. Policy Tree keeps `[← HUB] 今日 · My Tree`; Sacred Seats has the return link only.
- The Hub footer holds the **global backup**: export writes one CVP Kits JSON envelope (`envelope_version` 4) covering every registered kit; import validates everything, shows a summary, then asks you to confirm.
- Restore is all-or-nothing: every target key is snapshotted first, and any failed write rolls all of them back. If the rollback itself fails, the workspace turns read-only and tells you to export immediately rather than pretending the restore worked.
- Older single-app `policy-tree-backup` v3 files still import. If they carry seats, the review says "this backup contains N seats and will also import the Sacred Seats kit"; an empty seat list stays a plain single-kit restore. Without the seat kit installed, such a file is refused whole.
- The write lock is inherited from Policy Tree: a read-only window can still export, but cannot import or confirm.

## The Policy Tree Kit

Every section below describes behaviour inside Policy Tree.

## Today: Practice and Maintain

Prepare a name and free-text rule in Candidate Library, retaining Draft and Returned items. Choose one trial, practice it, select “I did it,” explicitly choose an active parent or top level, and activate.

- Days change at **noon** in **Asia/Shanghai**: logical day D covers D 12:00 to D+1 11:59:59, so an early-morning activation still belongs to the previous day. Activate at most one node daily. Export filenames always use the natural calendar date.
- Top-level, child, and rebuilt rounds all consume the allowance. Ending it on the activation day does not refund it.
- A new round starts at1. Later counts require genuine consecutive confirmation evidence, without automatic calendar growth.
- **“All maintained last night”** confirms every node active before last night's sleep, across all directions. Today's new activations are excluded from that confirmation; the same date never counts twice.
- Miss a whole confirmation day and the next open/interaction ends every current round. Complete archives, terminal markers, and removal from the current tree save together. No undo, backfill, or revival through an old backup.

Example: the25th button confirms through the24th; no button is pressed on the26th; the app settles on the27th. The unmaintained business date is25, the missed-button date26, and actual processing timestamp27. A closed page does not claim to have executed background settlement, and the discovery day is not a success.

## My Tree: Current Tree and Complete Archives

Nodes show a name and bare number. Click for details, click the same node again to collapse. Details retain content, activation time, maintained count, and edits. An edit records its time and before/after text without resetting the round start or daily allowance.

All, Capability, Vitality, and Presence filters change viewing only. Retain necessary ancestor context without changing relationships, maintenance scope, or failure propagation. Older records without a direction remain unassigned until you choose.

A reported violation first previews effects and ends the node and its active descendants, retaining ancestors and siblings. Missed maintenance ends the whole tree. Both preserve full rules/versions, parents, activation/end information, confirmation dates/times, evidence-supported days, elapsed duration, reasons, reflections, and raw events.

Past Rounds expands on demand. A returned template can start a new round with a new ID, activation time, and count1; old rounds retain their evidence and identity in the archive. Display hides creation/selection bookkeeping, but complete JSON retains every saved event.

## Growth Observations

The collapsed section under the tree organizes observations by Capability, Vitality, and Presence. Choose a date and write free text: improvement, difficulty, or no change are all valid.

Comparison, linked policies, and follow-ups are optional. “Record a change” on a node preselects its link. Links are “possibly related,” not causal proof, and retain content snapshots even after edits or closure. Observations never add maintenance, backfill a missing date, or revive a round.

## Sacred Seats

- Manage multiple seats, each retaining its name/rule, main/reservation chains, precedents, and full history.
- A collapsed card shows its name and main-chain count. Click to expand or collapse.
- Select Main or Reservation and manually record a completion to add1 only to that chain. A situation may be allowed as a precedent or confirmed as a violation.
- A condition allowed in the current generation cannot become a violation in that generation. Allowing alone adds no success. A violation resets only the selected chain and opens its next generation, preserving the other chain, other seats, and old records/precedents.
- Edits keep before/after versions without resetting counts. Switching seats preserves their own current-page drafts and chain choice, without carrying stale violation confirmation between seats.
- Record real outcomes manually. There is no timer, reservation start, or automatic detection. Missed tree maintenance does not reset seats; seat failure does not end policies.

Unsubmitted drafts are not saved records; reload persistence of drafts is not a backup guarantee.

## The Sacred Seats kit

Its own key, `policy-tree:sacred-seat:v1`, uses the same v4 envelope and revision rules with a `sacred-seat-backup` v1 payload. The card reads "N seats" and appends " · N chains cleared" when a chain was reset.

On the first launch after upgrading, seats that used to live inside the Policy Tree record are split out under the workspace lock: write the new key, read it back, then clear the old field, committed together. The Hub shows one notice when that happens; a read-only window skips the split without complaining.

## Data and updates: Complete JSON Backup and Restore

Backups and updates have exactly one home, the "Data and updates" group on the Hub: **export global JSON, import a backup, check for updates**. Kits no longer carry their own settings page, so returning to the Hub is always right there.

- An export is one Kits envelope (`envelope_version` 4) holding both kits; use it for full-device migration and long-term archive.
- An import validates, summarises, then asks you to confirm, all-or-nothing. An older single-kit backup carrying seats says so in the summary and imports the Sacred Seats kit as well.
- **Check for updates** appears in production builds only: it requests newer assets once and reports "a new version is ready", "preparing assets", "already current", or "cannot check". The app never updates, reloads, or replaces data behind your back.

The Hub export includes current and all saved past rounds, complete rules/versions, maintenance and activation allowances, observations/linked snapshots, candidates/drafts/returns/trials, every seat's two chains/generations/precedents/history, and retained legacy source material.

Import accepts JSON only. Validate the whole file, review a summary, confirm, then save atomically.

| Situation | Behavior |
| --- | --- |
| New IDs | Add to the corresponding collection |
| Existing IDs | Local current content wins; append nonconflicting new history |
| Locally ended round is active in an older file | Terminal evidence wins; never revive |
| Conflicting relationships/dates/rounds/allowance/references/seat facts/trials | Reject the whole import, without partial writes or changed dates |
| Invalid/oversized file or failed storage | Show an error and retain data/input |
| Legacy records lack maintenance evidence | Preserve original content/verifiable history as unknown; never fabricate success |

Restoring a complete file into empty storage is appropriate for device replacement. Import is not sync and cannot undo locally saved settlement. The app never uploads backups automatically. On iPhone, choose Save to Files in a share sheet or find downloads in Safari/Files. Canceling sharing is not a completed backup.

## Updating an Older Version

Continue at the [same address](https://willowkk.github.io/policy-tree-safari/). Do not clear Safari website data, remove the original entry, or change addresses to update.

1. Export complete JSON from the original entry.
2. Save open forms, then accept the app's update notice.
3. Reopen and check policies, candidates, and seat history.
4. Confirm last night's maintenance under the new rules and export regularly.

Retain the old storage key and migrate envelopes1/2 to3 while preserving the complete original snapshot. Legacy daily evidence is unknown; old calendar numbers are not genuine successes. Strict maintenance starts on the migration date rather than retroactively penalizing older app dates. An old v0.4 tab cannot write envelope3; update it before editing so it cannot overwrite new history.

Migration does not replay queued operations or automatically confirm activations. New devices/entries start empty, without demonstrations. A read, migration, or save error retains the original records and stops writes; an error must not be treated as empty storage.

## iPhone and Other Devices

Open the [app](https://willowkk.github.io/policy-tree-safari/) in Safari, use it directly, or choose Share → Add to Home Screen. Keep the first open online until offline resources are ready. Cached core records then work offline. No Apple developer membership or weekly signing renewal is needed.

- **Install first, then start recording.** On iOS a Home Screen web app and a Safari tab hold separate storage: records created in Safari never appear in the installed app, or the reverse. Pick the entry point you intend to keep and start empty or import a backup there.
- **iOS / iPadOS 15.4 or newer is required.** The write lock depends on `navigator.locks`; older systems fall back to read-only, where you can read and export but not save.
- The Home Screen app is exempt from Safari's seven-day data cap, but the system can still reclaim it under storage pressure. Regular JSON exports remain the only reliable external copy.

Use a modern browser on Mac or Windows. Devices, browsers, private windows, addresses, and Home Screen entries do not necessarily share storage. Keep one primary entry, transfer with JSON, and remember that friends at the same URL have their own records.

Updates change the program, not personal records; installation/cache is not backup. You choose when to update. Failed saves retain usable data and drafts with an error. One safely locked writer is allowed per data space; others are read-only. Missing safe locks also means read-only, with access/export of the last saved snapshot rather than unprotected writes.

“Irreversible” applies to saved local history. Empty storage cannot know what happened elsewhere after an old backup. Cleared/evicted data requires external backup; there is no server copy.

## Development and Verification

```sh
npm ci
npm run dev
npm test
POLICY_TREE_BASE=/policy-tree-safari/ npm run build
POLICY_TREE_BASE=/policy-tree-safari/ npm run preview
```

The entry is [index.html](index.html), the kit shell is in [public/app/shell](public/app/shell/) (registry, Hub, backup envelope, routing), business modules are in [public/app](public/app/), and output is `dist/`. Use HTTP/HTTPS; double-clicking build files is not an installation method. GitHub Actions retains the original Pages address.

The project passes **221/221** tests, including the 11:23 activation, maintenance, export and cold-read workflows: the kit shell (registry, Hub, routing and import, write lock, multi-key commit), the seat domain and A1 migration, the seat kit, page structure, and the tree's noon day boundary (12:00 turnover, upgrade-window clamp, real clock reversal still rejected). The project-path build verifies the deployed shell and its offline assets. See [Design_EN.md Sections 13 and 14](Design_EN.md); GitHub Actions records publication after a main push. Physical iPhone Home Screen installation, system sharing, and file restoration remain untested.
