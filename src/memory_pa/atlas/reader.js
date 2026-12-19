const $ = id => document.getElementById(id);
const calendar = new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", year: "numeric", timeZone: "UTC"});
const dateLabel = value => value ? calendar.format(new Date(value + "T00:00:00Z")) : "Undated";
const capital = value => value.charAt(0).toUpperCase() + value.slice(1);
const topicLabel = value => capital(value.replaceAll("-", " ")).replace(/^(Ai|Cad)\b/, word => word.toUpperCase());
const quantity = (count, word, plural = word + "s") => count + " " + (count === 1 ? word : plural);

function element(tag, className = "", text = "") {
  const result = document.createElement(tag);
  if (className) result.className = className;
  result.textContent = text;
  return result;
}
function actionButton(label, action, cls = "") {
  const result = element("button", cls, label);
  result.type = "button";
  result.onclick = action;
  return result;
}
function control(name, label, action, cls = "icon-button") {
  const result = actionButton("", action, cls);
  result.setAttribute("aria-label", label);
  result.title = label;
  result.append(AtlasArt.icon(name));
  return result;
}
function tabButtons(container, items, active, onSelect) {
  const restoreFocus = container.contains(document.activeElement);
  container.replaceChildren(...items.map(([key, label, count]) => {
    const button = actionButton(label, () => onSelect(key));
    if (count !== undefined) button.append(element("span", "tab-count", count));
    button.dataset.tab = key;
    button.setAttribute("aria-pressed", String(key === active));
    return button;
  }));
  if (restoreFocus) container.querySelector('[aria-pressed="true"]').focus({preventScroll: true});
}
function markMatch(target, value, query) {
  const bounds=MemorySearch.span(value,query);
  if (!bounds) { target.textContent=value; return; }
  const [start,end]=bounds;
  target.replaceChildren(value.slice(0,start),element("mark","",value.slice(start,end)),value.slice(end));
}
function claimLabel(meta) {
  if (!meta) return "";
  const parts = [];
  if (meta.status) parts.push(capital(meta.status));
  if (meta.certainty && meta.certainty !== "source_reported") parts.push(capital(meta.certainty));
  if (meta.as_of) {
    const date = meta.as_of.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    parts.push("as of " + (date ? dateLabel(date) : meta.as_of));
  }
  return parts.join(" · ");
}
function evidenceDetails(meta, sources) {
  const details = element("details", "claim-evidence");
  const label = element("summary", "claim-label", claimLabel(meta) || "Evidence");
  label.title = "View record and sources";
  details.append(label, element("span", "", meta.id));
  for (const id of sources) {
    const note = notesBySource.get(id);
    if (!note) continue;
    const supplement=note.supplements?.find(s=>s.id===id);
    if (supplement) {
      details.append(actionButton(id+" · "+supplement.label,()=>openMemory(note,"summary",supplement.text),"citation"));
      continue;
    }
    const url = note.source_links?.[id];
    if (url && /^https?:\/\//i.test(url)) {
      const link = element("a", "citation", id + " · " + note.title + " ↗");
      link.href = url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      details.append(link);
    } else details.append(actionButton(id + " · " + note.title, () => openMemory(note), "citation"));
  }
  if (meta.inference_basis) details.append(element("p", "", meta.inference_basis));
  if (meta.superseded_by) details.append(element("p", "", "Superseded by " + meta.superseded_by));
  return details;
}
function factList(facts, query = "", metadata = []) {
  const list = element("ul", "facts");
  for (const [index, fact] of facts.entries()) {
    const item = element("li");
    markMatch(item, fact, query);
    const meta = metadata[index];
    if (meta?.sources?.length) item.append(evidenceDetails(meta, meta.sources));
    else if (meta) item.append(element("small", "claim-label", claimLabel(meta)));
    list.append(item);
  }
  return list;
}
function sectionTitle(text, icon) {
  const heading = element("h3", "section-title");
  heading.append(AtlasArt.icon(icon), document.createTextNode(text));
  return heading;
}
function detailedNotes(text, query) {
  const body = element("div", "saved-detail");
  let list = null;
  for (const line of text.split(/\r?\n/)) {
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    if (bullet) {
      if (!list) {
        list = element("ul");
        body.append(list);
      }
      const item = element("li");
      markMatch(item, bullet[1], query);
      list.append(item);
      continue;
    }
    list = null;
    if (!line.trim() || line === "---") continue;
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const block = element(heading ? "h4" : "p");
    markMatch(block, heading ? heading[1] : line, query);
    body.append(block);
  }
  return body;
}
function entityChip(node) {
  const chip = actionButton("", event => {
    if ($("reader").open) $("reader").close();
    selectEntity(node, {move: true, keyboard: event.detail === 0});
  }, "entity-chip");
  chip.append(AtlasArt.artwork(node), element("span", "", node.name));
  return chip;
}
function linkedTasks(note) {
  return snapshot.items.filter(item=>item.source===note.id || item.head===note.id ||
    item.sources?.includes(note.id) || note.actions.some(action=>action.id===item.id));
}
function sourceTask(item) {
  const button=actionButton("",()=>live.openTask(item),"source-task");
  button.append(element("strong","",item.title.replace(/^Needs review:\s*/i,"")),
    element("span","",capital(item.status.replaceAll("_"," "))+" →"));
  return button;
}
function renderSummary(note, query) {
  const fragment = document.createDocumentFragment();
  const summary = element("p", note.summary ? "full-summary" : "empty");
  markMatch(summary, note.summary || "No summary recorded.", query);
  fragment.append(summary);
  for (const item of note.supplements||[]) {
    const section=element("section","reader-section");
    const passage=element("p");
    markMatch(passage,item.text,query);
    section.append(sectionTitle(item.label,item.clarification?"document":"calendar"),passage);
    fragment.append(section);
  }
  if (query) {
    for (const value of [note.headline,note.brief]) {
      if (!value || value===note.title || value===note.summary || !MemorySearch.span(value,query)) continue;
      const text=element("p");
      markMatch(text,value,query);
      fragment.append(sectionTitle("From your briefing","book"),text);
    }
  }
  if (note.decisions.length) {
    const section = element("section", "reader-section");
    const list = element("ul");
    for (const decision of note.decisions) {
      const li = element("li");
      markMatch(li, decision, query);
      list.append(li);
    }
    section.append(sectionTitle("Decisions", "check"), list);
    fragment.append(section);
  }
  if (snapshot.live) {
    const linked=linkedTasks(note);
    if (linked.length) {
      const section=element("section","reader-section");
      section.append(sectionTitle("Current tasks", "task"));
      section.append(...linked.map(sourceTask));
      fragment.append(section);
    }
  }
  if (note.actions.length) {
    const section = element("section", "reader-section");
    section.append(sectionTitle(snapshot.live ? "As recorded" : "Actions", "task"));
    for (const action of note.actions) {
      const row = element("div", "action");
      const description = element("p");
      markMatch(description, action.text, query);
      const meta = element("div", "action-meta");
      const atCapture = snapshot.archive && ["open","done"].includes(action.status);
      meta.append(element("span", "status " + action.status, capital(action.status.replaceAll("_"," ")) + (atCapture ? " in note" : "")));
      if (action.owner) meta.append(element("span", "", "Owner · " + action.owner));
      if (action.due) meta.append(element("span", "", "Due " + dateLabel(action.due)));
      const head = notesById.get(snapshot.action_heads[action.id]);
      if (head && head.id !== note.id) {
        const current = head.actions.find(item => item.id === action.id);
        meta.append(actionButton("Latest update · " + capital(current.status) + " ↗", () => openMemory(head, "summary"), "text-button"));
      } else if (action.previous_source) {
        meta.append(actionButton("Previous update ↗", () => openMemory(notesById.get(action.previous_source), "summary"), "text-button"));
      }
      row.append(description, meta);
      section.append(row);
    }
    fragment.append(section);
  }
  if (note.detail) {
    const section = element("section", "reader-section");
    section.append(sectionTitle("Detailed meeting notes", "book"), detailedNotes(note.detail, query));
    fragment.append(section);
  }
  if (note.evidence.length) {
    const section = element("section", "reader-section");
    const chips = element("div", "entity-chips");
    for (const {node} of note.evidence) chips.append(entityChip(node));
    section.append(sectionTitle("In this memory", "people"), chips);
    fragment.append(section);
  }
  return fragment;
}
function recordSearchText(record) {
  const data = record.data;
  return [data.kind, data.label, data.outcome, data.status, data.summary, data.text, data.ambiguity, data.reason, data.next_step,
    ...record.endpoints.map(id => archiveNames.get(id)), ...(data.participants || []).map(p => p.role)]
    .filter(Boolean).join(" · ").replaceAll("_", " ").toLocaleLowerCase();
}
function recordCard(record, query="") {
  const data = record.data;
  const card = element("section", "relation-evidence");
  card.dataset.record = record.id;
  const label = data.label || data.kind || (record.type === "review" ? "Review question" : "Interaction");
  card.append(element("h3", "", capital(label.replaceAll("_", " "))));
  const when = data.occurred_on || data.as_of || data.recorded_at;
  const displayDate = when && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(when)
    && !Number.isNaN(Date.parse(when)) ? dateLabel(when.slice(0,10)) : when;
  const state = [displayDate, data.direction, data.outcome, data.status, data.certainty]
    .filter(Boolean).join(" · ").replaceAll("_", " ");
  if (state) card.append(element("p", "row-meta", state));
  const prose = [data.summary, data.text, data.ambiguity, data.reason, data.next_step].filter(Boolean);
  for (const text of prose) {
    const p=element("p");
    markMatch(p,text,query);
    card.append(p);
  }
  const roles = new Map((data.participants || []).map(participant => [
    participant.endpoint_id,
    participant.source_local_endpoint_id ? participant.role + " · identity under review" :
      participant.identity_status === "source_local" ? "source-local " + participant.role : participant.role,
  ]));
  if (record.type === "relationship") {
    roles.set(record.endpoints[0], "from");
    roles.set(record.endpoints[1], "to");
  }
  const participants = element("div","participants");
  for (const id of record.endpoints) {
    const node = entities.find(candidate => candidate.id === id);
    if (!node) continue;
    const chip = entityChip(node);
    if (roles.has(id)) chip.append(element("small", "", (snapshot.live?"":" · ") + roles.get(id)));
    if (snapshot.live) participants.append(chip);
    else card.append(chip);
  }
  if(participants.childElementCount) card.append(participants);
  const quotes = element("details","source-quotes");
  if(snapshot.live && record.citations.length) {
    quotes.append(element("summary","",quantity(record.citations.length,"source excerpt")));
    card.append(quotes);
  }
  for (const citation of record.citations) {
    const line = element("div");
    if (/^https?:\/\//i.test(citation.url)) {
      const link = element("a", "citation", citation.label + " ↗");
      link.href = citation.url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      line.append(link);
    }
    const quote=element("blockquote");
    markMatch(quote,citation.passage,query);
    if (quote.querySelector("mark")) quotes.open=true;
    line.append(quote);
    if(snapshot.live) quotes.append(line);
    else card.append(line);
  }
  for (const id of record.notes) {
    const note = notesById.get(id);
    const cite=actionButton(note.title, () => openMemory(note, "original"), "citation");
    if (snapshot.live) cite.prepend(AtlasArt.icon("document"));
    card.append(cite);
  }
  card.append(evidenceDetails(data, record.source_ids));
  return card;
}
function renderNoteLinks(note,query) {
  const fragment = document.createDocumentFragment();
  for (const record of recordsByNote.get(note.id) || []) fragment.append(recordCard(record,query));
  return fragment;
}
function renderNoteFacts(note, query) {
  const fragment = document.createDocumentFragment();
  if (!note.evidence.length) fragment.append(element("p", "empty", "No entity facts recorded in this memory."));
  for (const {node, entry} of note.evidence) {
    const section = element("section", "evidence-block");
    const chip=entityChip(node);
    if(query) markMatch(chip.lastElementChild,node.name,query);
    section.append(chip);
    if (entry.name !== node.name) {
      const alias=element("p","alias");
      markMatch(alias,"Recorded as "+entry.name,query);
      section.append(alias);
    }
    if (entry.facts.length) section.append(factList(entry.facts, query, entry.fact_meta));
    else section.append(element("p", "row-meta", "Mentioned without a recorded fact."));
    if (entry.basis) {
      const basis = element("details", "basis");
      const text = element("p");
      markMatch(text, entry.basis, query);
      basis.append(element("summary", "", "Why this mention is linked"), text);
      if (query && text.querySelector("mark")) basis.open = true;
      section.append(basis);
    }
    fragment.append(section);
  }
  return fragment;
}
function renderRaw(note, query, full = false) {
  const fragment = document.createDocumentFragment();
  const text = element("pre", "raw-text");
  const term=snapshot.live && !full && query ? MemorySearch.rawTerm(searchIndex(),note,query) : query;
  markMatch(text, full ? (note.note_prefix || "") + note.text : note.text, term);
  const details = element("details", "source-details");
  const fields = element("dl");
  const origin = note.origin;
  const metadata = [["Kind", capital(origin.kind)], ["Captured", note.captured_at], ["Note", note.note], ["Source IDs", note.source_ids?.join(", ") || note.id]];
  if (snapshot.archive) metadata.push(["Revision", snapshot.archive.revision]);
  if (origin.external) metadata.push(["Provider", origin.external.provider], ["Account", origin.external.account], ["External ID", origin.external.id]);
  for (const [key, value] of metadata) fields.append(element("dt", "", key), element("dd", "", value));
  if (origin.url && /^https?:\/\//i.test(origin.url)) {
    const link = element("a", "", "Open original source ↗");
    link.href = origin.url;
    link.target = "_blank";
    link.rel = "noreferrer noopener";
    const address = element("dd");
    address.append(link);
    fields.append(element("dt", "", "Original"), address);
  }
  details.append(element("summary", "", "Source details"), fields);
  if (note.raw_notice) fragment.append(element("p", "raw-notice", note.raw_notice));
  if (snapshot.archive) {
    const tools = element("div", "source-tools");
    tools.append(details);
    if (note.note_prefix) tools.append(actionButton(full ? "View original text" : "View full saved note",
      () => openMemory(note, full ? "raw" : "original", query), "text-button full-note-toggle"));
    fragment.append(tools, text);
  } else fragment.append(text, details);
  return fragment;
}
function openMemory(note, view = "summary", query = "") {
  if (!note) return;
  closeGuide();
  if (area && note.topic !== area) loadArea("");
  atlas.hidePeek();
  const dialog = $("reader");
  const changingNote = dialog.dataset.note !== note.id;
  dialog.dataset.note = note.id;
  dialog.dataset.view = view;
  markMatch($("note-title"),note.title,query);
  dialog.dataset.query=query;
  $("note-meta").replaceChildren(
    element("span", "topic-pill", topicLabel(note.topic)),
    element("span", "", dateLabel(note.date)), element("span", "", "· " + capital(note.origin.kind))
  );
  const factCount = note.evidence.reduce((total, item) => total + item.entry.facts.length, 0);
  const tabs = [["summary", "Summary"], ["facts", "Facts", factCount], ["raw", "Raw text"]];
  const links = recordsByNote.get(note.id);
  if (links?.length) tabs.splice(2, 0, ["links", "Links", links.length]);
  tabButtons($("reader-tabs"), tabs,
    view === "original" ? "raw" : view, next => openMemory(note, next, query));
  const body = $("reader-body");
  const render = {summary: renderSummary, facts: renderNoteFacts, links: renderNoteLinks, raw: renderRaw,
    original: (record, term) => renderRaw(record, term, true)};
  body.replaceChildren(render[view](note, query));
  if (!dialog.open) dialog.showModal();
  if (changingNote) $("note-title").focus({preventScroll: true});
  body.scrollTop = 0;
  if (query) body.querySelector("mark")?.scrollIntoView({block: "nearest"});
}
$("reader-close").onclick = () => $("reader").close();
$("reader").addEventListener("click", event => {
  if (event.target !== $("reader")) return;
  const r = $("reader").getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $("reader").close();
});
