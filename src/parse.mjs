export const DEFAULT_POINTS = { S: 1, M: 2, L: 3 };

/**
 * Turns a Markdown plan into epics and tickets.
 *
 *   ## Epic title (3 days)          -> epic ("(N days)" is dropped)
 *   Goal: one line                  -> epic description
 *   - **Ticket title (M).** text    -> ticket; "(M)" is a size if it is a key of `points`
 *     - AC: a criterion             -> bullet under "Acceptance criteria"
 *     - [ ] a step                  -> Jira checkbox ("[x]" = ticked)
 *     - Part: Part 1 (Mon 7 Dec)    -> the checkboxes after it get their own headed list
 *     - Start: 2026-12-01           -> start date
 *     - Due: 2026-12-04             -> due date
 *
 * Sections without tickets (summaries, risks) are ignored. `---` ends the current epic.
 */
export function parse(md, points = DEFAULT_POINTS) {
  const epics = [];
  let epic = null;
  let ticket = null;
  let part = null;

  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();

    const heading = line.match(/^## (.+)$/);
    if (heading) {
      epic = { title: heading[1].replace(/\s*\(\d+ days?\)$/, "").trim(), goal: "", labels: [], tickets: [] };
      epics.push(epic);
      ticket = null;
      continue;
    }
    if (!epic) continue;
    if (line === "---") {
      epic = null;
      ticket = null;
      continue;
    }

    const bullet = line.match(/^- \*\*(.+?)\.\*\* ?(.*)$/);
    if (bullet) {
      const sized = bullet[1].match(/^(.*\S) \(([^)]+)\)$/);
      const hasSize = sized && Object.hasOwn(points, sized[2]);
      ticket = {
        title: hasSize ? sized[1] : bullet[1],
        size: hasSize ? sized[2] : null,
        points: hasSize ? points[sized[2]] : null,
        text: bullet[2],
        ac: [],
        steps: [],
        checks: [],
        start: null,
        due: null,
        labels: [],
      };
      part = null;
      epic.tickets.push(ticket);
      continue;
    }

    const check = line.match(/^\s+- \[( |x)\] (.+)/i);
    if (check && ticket) {
      ticket.checks.push({ text: check[2], done: check[1] !== " ", ...(part && { part }) });
      continue;
    }
    const sub = line.match(/^\s+- (AC|Do|Labels|Due|Start|Part): (.+)/);
    if (sub && ticket) {
      if (sub[1] === "AC") ticket.ac.push(sub[2]);
      else if (sub[1] === "Do") ticket.steps.push(sub[2]);
      else if (sub[1] === "Due") ticket.due = sub[2].trim();
      else if (sub[1] === "Start") ticket.start = sub[2].trim();
      else if (sub[1] === "Part") part = sub[2].trim();
      else ticket.labels = sub[2].split(",").map((l) => l.trim());
    } else if (line && !ticket && !line.startsWith("-")) {
      const labels = line.match(/^Labels: (.+)/);
      if (labels) epic.labels = labels[1].split(",").map((l) => l.trim());
      else epic.goal += (epic.goal ? "\n" : "") + line.replace(/^Goal: /, "");
    }
  }

  return epics.filter((e) => e.tickets.length > 0);
}

/** `--only "E1"` matches the epic "E1 Foundation" but not "E10 Payments". */
export function matchesOnly(title, only) {
  if (!only) return true;
  const t = title.toLowerCase();
  const o = only.toLowerCase();
  return t === o || t.startsWith(`${o} `);
}
