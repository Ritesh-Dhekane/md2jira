/** "AC-1..AC-5,AC-9" -> ["AC-1", ..., "AC-5", "AC-9"] */
export function parseKeys(spec) {
  return spec.split(",").flatMap((part) => {
    const m = part.trim().match(/^([A-Z][A-Z0-9]*)-(\d+)(?:\.\.(?:\1-)?(\d+))?$/i);
    if (!m) throw new Error(`Not an issue key or range: "${part}"`);
    const [, prefix, from, to = from] = m;
    if (+to < +from) throw new Error(`Range runs backwards: "${part}"`);
    return Array.from({ length: to - from + 1 }, (_, i) => `${prefix.toUpperCase()}-${+from + i}`);
  });
}

/** The transition that reaches the named status (case-insensitive), or an error listing the choices. */
export function pickTransition(transitions, status) {
  const t = transitions.find((x) => x.to.name.toLowerCase() === status.toLowerCase() || x.name.toLowerCase() === status.toLowerCase());
  if (!t) throw new Error(`No transition to "${status}"; choices: ${[...new Set(transitions.map((x) => x.to.name))].join(", ")}`);
  return t.id;
}

const adfText = (node) => (node?.type === "text" ? node.text : (node?.content ?? []).map(adfText).join(node?.type === "paragraph" ? "" : "\n").trim());

export const textToAdf = (text) => ({ type: "doc", version: 1, content: text.split(/\n{2,}/).map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] })) });

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function boardId(jira, project, configured) {
  if (configured) return configured;
  const { values } = await jira(`/rest/agile/1.0/board?projectKeyOrId=${project}`);
  if (!values?.length) throw new Error(`No board found for ${project}; set "boardId" in md2jira.config.json`);
  return values[0].id;
}

/** Moves issues between a board's backlog and the board itself (Jira takes 50 per call; applies after a few seconds). */
export async function moveToBoard(jira, { project, board, keys, toBacklog = false }) {
  const id = await boardId(jira, project, board);
  const path = toBacklog ? `/rest/agile/1.0/backlog/${id}/issue` : `/rest/agile/1.0/board/${id}/issue`;
  for (const issues of chunks(keys, 50)) await jira(path, { method: "POST", body: JSON.stringify({ issues }) });
}

export async function setStatus(jira, keys, status, log = console.log) {
  for (const key of keys) {
    const { transitions } = await jira(`/issue/${key}/transitions`);
    await jira(`/issue/${key}/transitions`, { method: "POST", body: JSON.stringify({ transition: { id: pickTransition(transitions, status) } }) });
    log(`${key} -> ${status}`);
  }
}

/** who: "me", "none" (unassign), an account id, or a name/email to search for (must match one user). */
export async function findUser(jira, who) {
  if (who === "none") return { accountId: null, displayName: "nobody" };
  if (who === "me") return jira("/myself");
  const users = (await jira(`/user/search?query=${encodeURIComponent(who)}`)).filter((u) => u.accountType === "atlassian");
  if (users.length !== 1) throw new Error(`"${who}" matches ${users.length} users${users.length ? `: ${users.map((u) => u.displayName).join(", ")}` : ""}`);
  return users[0];
}

export async function assign(jira, keys, user, log = console.log) {
  for (const key of keys) {
    await jira(`/issue/${key}/assignee`, { method: "PUT", body: JSON.stringify({ accountId: user.accountId }) });
    log(`${key} -> ${user.displayName}`);
  }
}

export async function readComments(jira, key) {
  const { comments } = await jira(`/issue/${key}/comment?orderBy=created&maxResults=100`);
  return comments.map((c) => ({ author: c.author?.displayName, created: c.created?.slice(0, 16).replace("T", " "), text: adfText(c.body) }));
}

export const addComment = (jira, key, text) => jira(`/issue/${key}/comment`, { method: "POST", body: JSON.stringify({ body: textToAdf(text) }) });
