#!/usr/bin/env node
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parse, matchesOnly, DEFAULT_POINTS } from "../src/parse.mjs";
import { createClient, importPlan, readIssues } from "../src/jira.mjs";
import { parseKeys, moveToBoard, setStatus, findUser, assign, readComments, addComment } from "../src/actions.mjs";

const USAGE = `Usage: md2jira <plan.md> [--apply] [--update] [--only "<epic title start>"] [--max N] [--fix-points] [--config file] [--state file]
       md2jira --read [--jql "<query>"] [--config file]
       md2jira --board <keys> | --backlog <keys>            move between the board and its backlog
       md2jira --status <keys> "<status>"                   e.g. --status AC-1..AC-5 "In Progress"
       md2jira --assign <keys> <me|none|name|accountId>
       md2jira --comments <key> | --comment <key> "<text>"
<keys>: AC-1..AC-5,AC-9. Dry run unless --apply (reading commands always run). Credentials: JIRA_EMAIL and JIRA_TOKEN (environment or .env).`;

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const file = args.find((a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--"));
const ACTIONS = ["--board", "--backlog", "--status", "--assign", "--comments", "--comment"];
const action = ACTIONS.find((a) => args.includes(a));
const reading = args.includes("--read");
if ((!file && !reading && !action) || args.includes("--help")) {
  console.log(USAGE);
  process.exit(file || reading || action ? 0 : 1);
}

// .env in the current folder, then the repo root's (shared credentials for tickets/<project>/ folders).
// Neither overrides variables already set.
for (const envFile of [".env", new URL("../.env", import.meta.url)]) {
  try {
    process.loadEnvFile(envFile);
  } catch {
    /* no .env file there: use the real environment */
  }
}

const configPath = resolve(flag("--config") ?? "md2jira.config.json");
const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {};
const settings = {
  // The folder's config wins: the shared root .env may name another project.
  site: config.site ?? process.env.JIRA_SITE,
  project: config.project ?? process.env.JIRA_PROJECT,
  epicType: config.epicType ?? "Epic",
  ticketType: config.ticketType ?? "Story",
  points: config.points ?? DEFAULT_POINTS,
};

const { JIRA_EMAIL, JIRA_TOKEN } = process.env;
function client() {
  if (!JIRA_EMAIL || !JIRA_TOKEN || !settings.site || !settings.project) {
    console.error("Need JIRA_EMAIL, JIRA_TOKEN, and a site and project (md2jira.config.json or JIRA_SITE / JIRA_PROJECT).");
    process.exit(1);
  }
  return createClient({ site: settings.site, email: JIRA_EMAIL, token: JIRA_TOKEN });
}

if (action) {
  const [target, value] = [flag(action), args[args.indexOf(action) + 2]];
  const jira = client();
  if (action === "--comments") {
    for (const c of await readComments(jira, target)) console.log(`${c.created} ${c.author}:
${c.text}
`);
  } else {
    const keys = action === "--comment" ? [target] : parseKeys(target ?? "");
    const what = { "--board": "move to the board", "--backlog": "move to the backlog", "--status": `set status "${value}"`, "--assign": `assign to ${value}`, "--comment": "add a comment to" }[action];
    if ((["--status", "--assign", "--comment"].includes(action)) && !value) throw new Error(`${action} needs a value after the keys`);
    if (!args.includes("--apply")) {
      console.log(`Would ${what} ${keys.length} issues: ${keys.join(", ")}
Dry run only. Add --apply to do it.`);
    } else if (action === "--board" || action === "--backlog") {
      await moveToBoard(jira, { project: settings.project, board: config.boardId, keys, toBacklog: action === "--backlog" });
      console.log(`Moved ${keys.length} issues (Jira shows it after a few seconds).`);
    } else if (action === "--status") await setStatus(jira, keys, value);
    else if (action === "--assign") await assign(jira, keys, await findUser(jira, value));
    else console.log(`Commented on ${target}: ${(await addComment(jira, target, value)).id}`);
  }
} else if (reading) {
  const jql = flag("--jql") ?? `project = ${settings.project} ORDER BY created`;
  const issues = await readIssues(client(), jql);
  for (const i of issues) {
    console.log([i.key, i.status, i.due ?? "-", i.checks ? `${i.done}/${i.checks} done` : "-", i.summary].join(" | "));
  }
  console.log(`${issues.length} issues for: ${jql}`);
} else {
  const only = flag("--only")?.toLowerCase();
  const epics = parse(readFileSync(resolve(file), "utf8"), settings.points).filter((e) => matchesOnly(e.title, only));
  const ticketCount = epics.reduce((n, e) => n + e.tickets.length, 0);
  console.log(`Parsed ${epics.length} epics, ${ticketCount} tickets.`);
  for (const e of epics) console.log(`  ${e.title}: ${e.tickets.length}`);

  const update = args.includes("--update");
  const statePath = resolve(flag("--state") ?? ".md2jira-state.json");
  if (!args.includes("--apply")) {
    if (update && existsSync(statePath)) {
      const state = JSON.parse(readFileSync(statePath, "utf8"));
      for (const e of epics) {
        for (const id of e.tickets.map((t) => `${e.title}/${t.title}`)) if (state[id]) console.log(`  would update ${state[id]} ${id}`);
      }
    }
    console.log(`Dry run only. Add --apply to ${update ? "create and update" : "create"} them in Jira.`);
  } else {
    const max = flag("--max") ? Number(flag("--max")) : Infinity;
    const { made, updated } = await importPlan({
      jira: client(),
      epics,
      project: settings.project,
      epicType: settings.epicType,
      ticketType: settings.ticketType,
      statePath,
      max,
      fixPoints: args.includes("--fix-points"),
      update,
    });
    console.log(`Created ${made} issues${update ? `, updated ${updated}` : ""}.`);
  }
}
