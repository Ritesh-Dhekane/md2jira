# md2jira

A command-line tool for developers and teams: create Jira Cloud epics and tickets from a Markdown plan. No dependencies, Node 22 or newer.

[![A Markdown plan turning into Jira epics and tickets](docs/demo.gif)](https://ritesh-dhekane.github.io/md2jira/)

Docs, an animated demo and a [setup prompt for your coding agent](https://ritesh-dhekane.github.io/md2jira/#prompt): <https://ritesh-dhekane.github.io/md2jira/>

Write your plan once as Markdown, check it with a dry run, then create every epic and ticket in one go,
with acceptance criteria in the description and sizes turned into story points.

## Plan format

See [examples/plan.md](examples/plan.md).

```md
## Storefront (3 days)
Goal: visitors can see the menu.

- **Menu page (M).** Show each drink with a price.
  - AC: every drink has a price.
```

- `## Title` is an epic. A trailing `(N days)` is dropped.
- The first plain line under it is the epic description (`Goal:` is stripped).
- `- **Title (M).** text` is a ticket under that epic. `M` becomes story points when it is a key of `points`.
- `  - AC: …` lines become the "Acceptance criteria" list, `  - Do: …` lines a "What to do" list.
- `  - [ ] text` lines become Jira checkboxes (`[x]` = ticked), and `  - Due: 2026-12-04` sets the due date.
- `  - Part: heading` starts a new headed checklist for the checkboxes after it, and `  - Start: 2026-12-01`
  sets the start date (the space needs a "Start date" field).
- `Labels: a, b` under an epic, or `  - Labels: a, b` under a ticket, sets Jira labels.
- Sections with no tickets are ignored, and `---` ends the current epic.

## Setup

1. Clone this repo. There is nothing to install.
2. Create an API token at <https://id.atlassian.com/manage-profile/security/api-tokens>
   (**Create API token**, not the scoped variant). Choose a short expiry.
3. In the folder you run it from, create `.env` (it is git-ignored):

   ```
   JIRA_EMAIL=the-email-you-log-into-atlassian-with
   JIRA_TOKEN=the-token
   ```

4. Create `md2jira.config.json` (see [md2jira.config.example.json](md2jira.config.example.json)):
   your site (`your-team.atlassian.net`), the space key, the issue types and the size-to-points map.

## Use

```sh
node bin/md2jira.mjs plan.md                            # dry run: prints what it would create
node bin/md2jira.mjs plan.md --apply --only "Storefront" --max 2   # real test: a couple of issues
node bin/md2jira.mjs plan.md --apply                    # everything
```

| Option | Meaning |
|---|---|
| `--apply` | Actually create the issues. Without it nothing is written. |
| `--only "text"` | Only the epic whose title is, or starts with, the text as whole words (`E1` does not match `E10`). |
| `--update` | Also overwrite tickets (not epics) created by an earlier run with what the plan says now (summary, description, checkboxes, due date, labels, points). The dry run lists them. |
| `--fix-points` | Also set story points on tickets created by an earlier run. |
| `--max N` | Stop after creating N issues. |
| `--config file` | Config path (default `md2jira.config.json` in the current folder). |
| `--state file` | Where created keys are remembered (default `.md2jira-state.json`). |

### Several Jira projects

Keep one folder per project under `tickets/` (git-ignored), each with its own `plan.md`,
`md2jira.config.json` and state file. Credentials stay in the repo root's `.env`, which is used when the
folder has none. Switch projects by switching folders:

```sh
cd tickets/my-project && node ../../bin/md2jira.mjs plan.md
```

Re-running skips anything already in the state file, so it never creates duplicates. Edits to a ticket that
was already created are pushed to Jira only with `--update`. It replaces the description, so boxes ticked in
Jira are reset to the plan's `[ ]` / `[x]`: check them with `--read` first. Keys are remembered by epic and
ticket title, so a renamed ticket is created as a new one.

### Read

```sh
node bin/md2jira.mjs --read                                        # every issue in the space
node bin/md2jira.mjs --read --jql "project = LIFE AND labels = mca ORDER BY duedate"
```

Prints `key | status | due date | ticked checkboxes | summary` per issue. It only reads.

### Move, assign, comment

```sh
node bin/md2jira.mjs --board AC-1..AC-20 --apply              # backlog -> board (--backlog for the reverse)
node bin/md2jira.mjs --status AC-21..AC-25 "Ready for QA" --apply
node bin/md2jira.mjs --assign AC-21,AC-30 me --apply          # me, none, a name/email (one match) or an account id
node bin/md2jira.mjs --comments AC-21                         # read comments as plain text
node bin/md2jira.mjs --comment AC-21 "Fixed on dev." --apply
```

Keys are a comma list and/or ranges (`AC-1..AC-5` or `AC-1..5`). Without `--apply` these commands only say
what they would do. The board is found from the space; set `"boardId"` in `md2jira.config.json` if the
space has several. Board moves show in Jira after a few seconds.

## Notes

- Works with team-managed and company-managed Jira Cloud spaces. Tickets are linked to their epic with the
  `parent` field.
- If the story-points field is not on the space's create screen, points are set right after each ticket is
  created. If Jira refuses that too, tickets are created without points; add the field to the issue layout and
  run again with `--fix-points`.
- The token is only ever read from the environment or `.env`. Keep `.env` out of version control.

## Development

```sh
npm test
```

Work on a `feat/…` branch, open a PR into `dev`, then release with a PR from `dev` into `prod`.

## License

[MIT](LICENSE)

Author: [Ritesh Dhekane](https://ritesh-dhekane.github.io/)
