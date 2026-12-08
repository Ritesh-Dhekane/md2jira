import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { epicDescription, ticketDescription } from "./adf.mjs";

export function createClient({ site, email, token }) {
  const auth = "Basic " + Buffer.from(`${email}:${token}`).toString("base64");
  return async function jira(path, init = {}) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      // Paths starting with /rest/ (e.g. the agile API) are used as given.
      const res = await fetch(`https://${site}${path.startsWith("/rest/") ? "" : "/rest/api/3"}${path}`, {
        ...init,
        headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json" },
      });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        continue;
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body.errors ?? body.errorMessages ?? body)}`);
      return body;
    }
    throw new Error(`Jira kept failing on ${path}`);
  };
}

/**
 * Creates the epics and their tickets. Anything already in the state file is skipped,
 * so a re-run (or a run after `--max`) never creates duplicates.
 */
export async function importPlan({ jira, epics, project, epicType, ticketType, statePath, max = Infinity, fixPoints = false, update = false, log = console.log }) {
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
  const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));

  const { issueTypes } = await jira(`/project/${project}`);
  const names = issueTypes.map((t) => t.name);
  const epicName = names.find((n) => n.toLowerCase() === epicType.toLowerCase());
  const ticketName = names.find((n) => n.toLowerCase() === ticketType.toLowerCase());
  if (!epicName || !ticketName) throw new Error(`Issue types "${epicType}" and "${ticketType}" needed; space has: ${names.join(", ")}`);

  const fields = await jira("/field");
  const pointsField = fields.find((f) => /^story point/i.test(f.name));
  const startField = fields.find((f) => /^start date$/i.test(f.name));
  // "create": send points with the new issue. "edit": the create screen lacks the field, so set it
  // right after creating. "none": the field cannot be set at all.
  let mode = pointsField ? "create" : "none";
  log(`Types: ${epicName} / ${ticketName}. Points field: ${pointsField ? `${pointsField.name} (${pointsField.id})` : "not found, points skipped"}`);

  const isFieldError = (err) => pointsField && String(err.message).includes(pointsField.id);

  async function setPoints(key, points) {
    if (points == null || mode === "none") return;
    try {
      await jira(`/issue/${key}`, { method: "PUT", body: JSON.stringify({ fields: { [pointsField.id]: points } }) });
      if (mode === "create") mode = "edit";
    } catch (err) {
      if (!isFieldError(err)) throw err;
      mode = "none";
      log(`! "${pointsField.name}" can be set neither on create nor on edit: add it to the issue layout, then run again with --fix-points.`);
    }
  }

  async function create(extra, points) {
    const fieldsBody = { project: { key: project }, ...extra };
    const inline = points != null && mode === "create";
    if (inline) fieldsBody[pointsField.id] = points;
    let issue;
    try {
      issue = await jira("/issue", { method: "POST", body: JSON.stringify({ fields: fieldsBody }) });
    } catch (err) {
      if (!inline || !isFieldError(err)) throw err;
      log(`  (create screen lacks "${pointsField.name}": setting points after creating)`);
      mode = "edit";
      return create(extra, points);
    }
    if (points != null && !inline) await setPoints(issue.key, points);
    return issue;
  }

  // --update: overwrite an already-created ticket with what the plan says now. Epics are left alone:
  // several plan files can share one epic.
  async function overwrite(key, fields, points) {
    await jira(`/issue/${key}`, { method: "PUT", body: JSON.stringify({ fields }) });
    await setPoints(key, points);
    updated++;
    log(`~ ${key} ${fields.summary}`);
  }

  let made = 0;
  let updated = 0;
  for (const epic of epics) {
    let epicKey = state[epic.title];
    if (!epicKey) {
      if (made + updated >= max) break;
      const r = await create({ issuetype: { name: epicName }, summary: epic.title, description: epicDescription(epic), labels: epic.labels });
      epicKey = state[epic.title] = r.key;
      save();
      made++;
      log(`${r.key} ${epic.title}`);
    }
    for (const t of epic.tickets) {
      const id = `${epic.title}/${t.title}`;
      const fields = { summary: t.title, description: ticketDescription(t), labels: t.labels ?? [] };
      if (startField && (t.start || update)) fields[startField.id] = t.start ?? null;
      if (t.start && !startField) log(`! No "Start date" field in this space: start date skipped for ${t.title}`);
      if (state[id]) {
        if (update) {
          if (made + updated >= max) return { made, updated };
          await overwrite(state[id], { ...fields, duedate: t.due ?? null }, t.points);
        } else if (fixPoints) await setPoints(state[id], t.points);
        continue;
      }
      if (made + updated >= max) return { made, updated };
      const r = await create({ issuetype: { name: ticketName }, parent: { key: epicKey }, ...fields, ...(t.due && { duedate: t.due }) }, t.points);
      state[id] = r.key;
      save();
      made++;
      log(`  ${r.key} ${t.title}${t.points != null ? ` [${t.points} pt]` : ""}`);
    }
  }
  return { made, updated };
}

const taskStates = (node) => (node?.type === "taskItem" ? [node.attrs?.state] : (node?.content ?? []).flatMap(taskStates));

/** Every issue matching the JQL, with how many of its description checkboxes are ticked. */
export async function readIssues(jira, jql) {
  const issues = [];
  let nextPageToken;
  do {
    const body = { jql, fields: ["summary", "status", "duedate", "labels", "parent", "description"], maxResults: 100, nextPageToken };
    const page = await jira("/search/jql", { method: "POST", body: JSON.stringify(body) });
    issues.push(...page.issues);
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return issues.map(({ key, fields: f }) => {
    const states = taskStates(f.description);
    return { key, summary: f.summary, status: f.status?.name, due: f.duedate, labels: f.labels, parent: f.parent?.key, done: states.filter((s) => s === "DONE").length, checks: states.length };
  });
}
