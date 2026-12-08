import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, matchesOnly } from "../src/parse.mjs";
import { ticketDescription } from "../src/adf.mjs";

const plan = readFileSync(new URL("../examples/plan.md", import.meta.url), "utf8");

test("parses epics, drops day counts and sections without tickets", () => {
  const epics = parse(plan);
  assert.deepEqual(epics.map((e) => e.title), ["Storefront", "Orders"]);
  assert.equal(epics[0].goal, "visitors can see the menu and find the stand.");
  assert.equal(epics[0].tickets.length, 2);
});

test("maps sizes to story points and keeps acceptance criteria", () => {
  const [menu, map] = parse(plan)[0].tickets;
  assert.deepEqual([menu.title, menu.size, menu.points], ["Menu page", "M", 2]);
  assert.equal(map.points, 1);
  assert.equal(menu.ac.length, 2);
  assert.equal(parse(plan)[1].tickets[0].points, 3);
});

test("a bracket that is not a known size stays in the title", () => {
  const [epic] = parse("## E\n- **Fix login (urgent).** text\n- **Other (XL).** text");
  assert.equal(epic.tickets[0].title, "Fix login (urgent)");
  assert.equal(epic.tickets[0].points, null);
  assert.equal(epic.tickets[1].title, "Other (XL)");
});

test("custom size map is honoured", () => {
  const [epic] = parse("## E\n- **Big thing (XL).** text", { XL: 8 });
  assert.equal(epic.tickets[0].points, 8);
});

test("ticket without description or criteria still gets a description", () => {
  const [epic] = parse("## E\n- **Bare ticket (S).**");
  const d = ticketDescription(epic.tickets[0]);
  assert.equal(d.content[0].content[0].text, "Bare ticket");
});

test("Do: steps, Labels: and multi-line epic goals", () => {
  const [epic] = parse("## E\nGoal: first\nsecond\nLabels: a, b\n- **T (S).** text\n  - Do: step one\n  - AC: done\n  - Labels: x");
  assert.equal(epic.goal, "first\nsecond");
  assert.deepEqual(epic.labels, ["a", "b"]);
  const [t] = epic.tickets;
  assert.deepEqual([t.steps, t.ac, t.labels], [["step one"], ["done"], ["x"]]);
  assert.equal(ticketDescription(t).content[1].content[0].text, "What to do");
});

test("--only matches whole epic names, not prefixes of longer ones", () => {
  assert.equal(matchesOnly("E1 Foundation", "E1"), true);
  assert.equal(matchesOnly("E10 Payments", "E1"), false);
  assert.equal(matchesOnly("Storefront", "storefront"), true);
  assert.equal(matchesOnly("Anything", undefined), true);
});

test("checkboxes become a Jira task list and Due: sets the due date", () => {
  const [epic] = parse("## E\n- **Study.** text\n  - [ ] unit 1\n  - [x] unit 2\n  - Due: 2026-12-04");
  const t = epic.tickets[0];
  assert.equal(t.due, "2026-12-04");
  assert.deepEqual(t.checks, [{ text: "unit 1", done: false }, { text: "unit 2", done: true }]);
  const list = ticketDescription(t).content.find((n) => n.type === "taskList");
  assert.deepEqual(list.content.map((i) => i.attrs.state), ["TODO", "DONE"]);
  assert.equal(list.content[1].content[0].text, "unit 2");
});

test("Part: lines start headed checklists and Start: sets the start date", () => {
  const [epic] = parse("## E\n- **Study.** text\n  - Start: 2026-12-07\n  - Part: Part 1\n  - [ ] a\n  - [ ] b\n  - Part: Part 2\n  - [ ] c");
  const t = epic.tickets[0];
  assert.equal(t.start, "2026-12-07");
  const nodes = ticketDescription(t).content;
  const heads = nodes.filter((n) => n.type === "paragraph").map((n) => n.content[0].text);
  assert.deepEqual(heads, ["text", "Part 1", "Part 2"]);
  const lists = nodes.filter((n) => n.type === "taskList");
  assert.deepEqual(lists.map((l) => l.content.length), [2, 1]);
  assert.notEqual(lists[0].attrs.localId, lists[1].attrs.localId);
});

import { parseKeys, pickTransition, textToAdf } from "../src/actions.mjs";

test("expands key ranges and lists", () => {
  assert.deepEqual(parseKeys("AC-1..AC-3,ac-9"), ["AC-1", "AC-2", "AC-3", "AC-9"]);
  assert.deepEqual(parseKeys("AC-4..6"), ["AC-4", "AC-5", "AC-6"]);
  assert.throws(() => parseKeys("AC-5..AC-2"), /backwards/);
  assert.throws(() => parseKeys("nope"), /Not an issue key/);
});

test("picks the transition by target status, case-insensitive", () => {
  const ts = [{ id: "11", name: "To Do", to: { name: "To Do" } }, { id: "2", name: "Ready for QA", to: { name: "Ready for QA" } }];
  assert.equal(pickTransition(ts, "ready for qa"), "2");
  assert.throws(() => pickTransition(ts, "Done"), /choices: To Do, Ready for QA/);
});

test("turns comment text into paragraphs", () => {
  assert.equal(textToAdf("a\n\nb").content.length, 2);
});
