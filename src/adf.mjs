// Jira Cloud's REST API v3 takes rich text as Atlassian Document Format (ADF), not Markdown.
const paragraph = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const doc = (...content) => ({ type: "doc", version: 1, content });
const bullets = (items) => ({
  type: "bulletList",
  content: items.map((i) => ({ type: "listItem", content: [paragraph(i)] })),
});

// Jira needs a localId on task lists and items; it only has to be unique within the document.
const tasks = (items) => ({
  type: "taskList",
  attrs: { localId: "checks" },
  content: items.map((c, i) => ({
    type: "taskItem",
    attrs: { localId: `check-${i}`, state: c.done ? "DONE" : "TODO" },
    content: [{ type: "text", text: c.text }],
  })),
});

export const epicDescription = (epic) => doc(...(epic.goal || epic.title).split("\n").map(paragraph));

export function ticketDescription(ticket) {
  const parts = [];
  if (ticket.text) parts.push(paragraph(ticket.text));
  if (ticket.steps?.length) parts.push(paragraph("What to do"), bullets(ticket.steps));
  if (ticket.checks?.length) parts.push(paragraph("Checklist"), tasks(ticket.checks));
  if (ticket.ac.length) parts.push(paragraph("Acceptance criteria"), bullets(ticket.ac));
  return doc(...(parts.length ? parts : [paragraph(ticket.title)]));
}
