let snapshot;

function groupReviewedReferences(archive) {
  const entities = new Map(archive.entities.map(entity => [entity.id, entity]));
  const reviewsBySource = new Map();
  for (const record of archive.records || []) {
    if (record.type !== "review" || record.data.review_kind !== "identity" ||
        record.data.status !== "needs_review" || record.endpoints.length !== 1) continue;
    for (const source of record.source_ids) {
      if (!reviewsBySource.has(source)) reviewsBySource.set(source, []);
      reviewsBySource.get(source).push(record.endpoints[0]);
    }
  }
  const candidates = new Map();
  for (const record of archive.records || []) {
    for (const participant of record.data.participants || []) {
      const reference = entities.get(participant.endpoint_id);
      if (participant.identity_status !== "source_local" || !reference) continue;
      if (!candidates.has(reference.id)) candidates.set(reference.id, new Set());
      for (const source of record.source_ids) {
        for (const id of reviewsBySource.get(source) || []) {
          const target = entities.get(id);
          if (target && target !== reference && baseName(target.name).toLocaleLowerCase() === reference.name.toLocaleLowerCase()) {
            candidates.get(reference.id).add(id);
          }
        }
      }
    }
  }
  const groups = new Map();
  for (const [referenceId, targets] of candidates) {
    if (targets.size !== 1) continue;
    const [id] = targets;
    const target = entities.get(id);
    const reference = entities.get(referenceId);
    groups.set(referenceId, id);
    target.groupedReference = reference.name;
    const attached = new Set(target.mentions.map(mention => mention.source_id));
    target.mentions.push(...reference.mentions.filter(mention => !attached.has(mention.source_id)));
  }
  if (!groups.size) return;
  const displayId = id => groups.get(id) || id;
  archive.entities = archive.entities.filter(entity => !groups.has(entity.id));
  for (const relation of archive.relations || []) {
    relation.from = displayId(relation.from);
    relation.to = displayId(relation.to);
  }
  for (const note of archive.notes) note.entities = [...new Set(note.entities.map(displayId))];
  for (const record of archive.records) {
    record.endpoints = [...new Set(record.endpoints.map(displayId))];
    if (!record.data.participants) continue;
    record.data.participants = record.data.participants.map(participant => {
      const id = groups.get(participant.endpoint_id);
      return id ? {...participant, endpoint_id: id, source_local_endpoint_id: participant.endpoint_id} : participant;
    });
  }
}
function newest(a, b) {
  return (b.date || "").localeCompare(a.date || "") || b.captured_at.localeCompare(a.captured_at) || a.id.localeCompare(b.id);
}
let allMemories, archiveNames, notesById, notesBySource, recordsByNote, recordsByEntity, entitiesByName, sourceLocalIds, recordsById, archiveMarkerCount;
function indexSnapshot(data) {
  snapshot = data;
  finderIndex = undefined;
  if (snapshot.archive) groupReviewedReferences(snapshot);
  allMemories = snapshot.notes.sort(newest);
  archiveNames = new Map(snapshot.entities.map(entity => [entity.id, entity.name]));
  notesById = new Map(allMemories.map(note => [note.id, note]));
  notesBySource = new Map(allMemories.flatMap(note =>
    [...(note.source_ids||[]),...(note.supplements||[]).map(s=>s.id)].map(id=>[id,note])));
  recordsByNote = new Map();
  recordsByEntity = new Map();
  for (const record of snapshot.records || []) {
    for (const [index, keys] of [[recordsByNote, record.notes], [recordsByEntity, record.endpoints]]) {
      for (const key of keys) {
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(record);
      }
    }
  }
  entitiesByName = new Map();
  sourceLocalIds = new Set();
  for (const record of snapshot.records || []) {
    for (const participant of record.data.participants || []) {
      if (participant.identity_status === "source_local" && !participant.source_local_endpoint_id) sourceLocalIds.add(participant.endpoint_id);
    }
  }
  if (snapshot.archive) {
    for (const entity of snapshot.entities) {
      if (!entity.mentions.length) continue;
      const key = baseName(entity.name).toLocaleLowerCase();
      if (!entitiesByName.has(key)) entitiesByName.set(key, []);
      entitiesByName.get(key).push(entity);
    }
  }
  recordsById = new Map((snapshot.records || []).map(record => [record.id, record]));
  archiveMarkerCount = snapshot.entities.length + allMemories.filter(note => !note.entities.length).length;
}
indexSnapshot(JSON.parse($("data").textContent));
if (snapshot.live) {
  document.documentElement.classList.add("imprint-app");
  document.body.classList.add("live-portal");
}
function baseName(name) {
  return name.replace(/\s+\([^)]*\)$/, "").trim();
}
function sameNameRecords(node) {
  return (entitiesByName.get(baseName(node.name).toLocaleLowerCase()) || []).filter(entity => entity.id !== node.id);
}
function recordMapLabel(node) {
  if (node.groupedReference) return node.groupedReference;
  if (sourceLocalIds.has(node.id)) return baseName(node.name) + " · ref.";
  if (sameNameRecords(node).some(entity => sourceLocalIds.has(entity.id))) {
    return baseName(node.name) + " · " + node.kind;
  }
  return "";
}
function openSameNameRecord(id) {
  if (!entities.some(node => node.id === id)) loadArea("", id);
  const node = entities.find(node => node.id === id);
  if (node) selectEntity(node);
}
const visited = new Set([...archiveNames.keys(),...allMemories.filter(n=>!n.entities.length).map(n=>n.id)].filter(id=>snapshot.live?.preferences?.["visit:"+id]));
const compactGuide = window.matchMedia("(max-width: 1050px)");
const mapTemplate = $("map").cloneNode(true);
let entities = [], nodes = [], memories = [], trails = [];
let selected = null, activeTrail = null, atlas = null, area = "";
let recordTab = "facts", library = "entities";
let imprintView = "";
let directoryReturn = "";
const acrossArchive = new Set();

// Keep one route between every connected pair of groups at every zoom level.
function overviewEdges(nodes, trails) {
  const parent = new Map(nodes.map(node => [node,node]));
  function root(node) {
    while (node !== parent.get(node)) {
      parent.set(node,parent.get(parent.get(node)));
      node = parent.get(node);
    }
    return node;
  }
  const ranked = [...trails].sort((a,b) =>
    Number(Boolean(b.records.length)) - Number(Boolean(a.records.length)) ||
    b.notes.length - a.notes.length ||
    a.notes[0].entities.length - b.notes[0].entities.length ||
    a.a.id.localeCompare(b.a.id) || a.b.id.localeCompare(b.b.id));
  for (const edge of ranked) {
    const a = root(edge.a), b = root(edge.b);
    edge.overview = Boolean(edge.records.length) || a !== b;
    if (a !== b) parent.set(a,b);
  }
  for (const node of nodes) node.layoutTrails = node.trails.filter(edge => edge.overview);
}

function linkLabel(edge) {
  const record = edge.records[0];
  if (!record) return "Shared note";
  return capital((record.label || record.data?.label || record.kind || record.data?.kind || "Recorded link").replaceAll("_"," "));
}

function loadArea(topic, preferred = "", updating = false) {
  if (snapshot.archive?.explore) leaveOverview();
  if (imprintView && !updating) hideImprintView();
  area = topic;
  if (!updating) directoryReturn="";
  if (atlas) {
    atlas.dispose();
    $("map").replaceWith(mapTemplate.cloneNode(true));
    $("map").inert = $("workspace").classList.contains("guide-open");
  }
  memories = allMemories.filter(note => !topic || note.topic === topic);
  for (const note of allMemories) note.evidence = [];
  const noteIds = new Set(memories.map(note => note.id));
  entities = [];
  for (const record of snapshot.entities) {
    const entries = record.mentions.filter(m => noteIds.has(m.source_id))
      .map(m => ({...m, note: notesById.get(m.source_id)})).sort((a,b) => newest(a.note,b.note));
    if (!entries.length) continue;
    const claims = new Set(entries.flatMap(e => (e.fact_meta || []).map(f => f.id)));
    const node = {...record, entries, trails: [], factCount: claims.size || entries.reduce((total, e) => total + e.facts.length, 0)};
    for (const entry of entries) entry.note.evidence.push({node, entry});
    entities.push(node);
  }
  entities.sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  nodes = [...entities];
  for (const note of memories.filter(n => !n.entities.length)) {
    nodes.push({id: note.id, name: note.title, kind: "memory", entries: [{note, facts: []}], trails: [], factCount: 0});
  }
  for (const node of nodes) AtlasArt.decorate(node, snapshot.demo);
  const byEntity = new Map(entities.map(node => [node.id, node]));
  const pairs = new Map();
  function trailFor(a,b) {
    const key = [a.id,b.id].sort().join("/");
    if (!pairs.has(key)) {
      const trail = {a,b,notes:[],records:[],sharedCount:0};
      pairs.set(key,trail); a.trails.push(trail); b.trails.push(trail);
    }
    return pairs.get(key);
  }
  for (const note of memories) {
    const mentions = note.evidence.filter(({entry}) => !snapshot.records || entry.shared_note);
    mentions.forEach(({node:a}, i) => {
      for (const {node:b} of mentions.slice(i+1)) {
        const trail = trailFor(a,b);
        trail.notes.push(note);
        trail.sharedCount++;
      }
    });
  }
  function attachRecord(trail, record, evidence) {
    trail.records.push({...record, evidence});
    for (const id of evidence) if (!trail.notes.some(n => n.id === id)) trail.notes.push(notesById.get(id));
  }
  for (const record of snapshot.relations || []) {
    const evidence = record.notes.filter(id => noteIds.has(id));
    if (!evidence.length) continue;
    const a = byEntity.get(record.from), b = byEntity.get(record.to);
    if (!a || !b || a === b) continue;
    attachRecord(trailFor(a,b), record, evidence);
  }
  for (const record of snapshot.records || []) {
    if (record.type !== "interaction" || !record.data.participants?.length) continue;
    const evidence = record.notes.filter(id => noteIds.has(id));
    if (!evidence.length) continue;
    const participants = record.data.participants.filter(p => byEntity.has(p.endpoint_id));
    // One hub shows the people and context of the same interaction without inventing pairwise relationships.
    const hub = participants.find(p => p.role === "recipient") ||
      participants.find(p => p.role !== "context");
    if (!hub) continue;
    for (const participant of participants) {
      if (participant.endpoint_id === hub.endpoint_id) continue;
      attachRecord(trailFor(byEntity.get(hub.endpoint_id), byEntity.get(participant.endpoint_id)), record, evidence);
    }
  }
  trails = [...pairs.values()];
  if (!topic) for (const node of nodes) if (node.trails.length) acrossArchive.add(node.id);
  if (snapshot.archive) overviewEdges(nodes,trails);
  const initial = entities.find(e => e.id === preferred) ||
    (snapshot.demo && entities.find(e => e.name === "City Lanterns")) ||
    (snapshot.archive && [...entities].filter(e => e.factCount && e.trails.length)
      .sort((a,b) => (b.kind === "project") - (a.kind === "project") || b.entries.length - a.entries.length)[0]) ||
    entities.find(e => e.factCount) || entities[0];
  selected = initial || null;
  activeTrail = null;
  recordTab = selected?.factCount ? "facts" : "memories";
  setRecordVisible(Boolean(initial));
  atlas = createAtlasMap(nodes,trails,selectEntity,showTrail);
  for (const node of nodes) if (visited.has(node.id)) node.pin.classList.add("visited");
  if (!entities.length && memories.length) library = "memories";
  drawLibrary();
  progress();
  if (initial) { atlas.focus(initial); renderRecord(); }
  if (snapshot.live) refreshMapControls();
  atlas.frameStart(initial);
  if (snapshot.archive) {
    $("area").value = topic;
    const legend = $("map").querySelector(".map-legend");
    legend.classList.add("dual");
    legend.replaceChildren(element("i"), document.createTextNode("Recorded link"), element("i"), document.createTextNode("Shared note"));
  }
}

function openGuide() {
  if (snapshot.live) return openFinder();
  if (imprintView) hideImprintView();
  if (compactGuide.matches) {
    $("workspace").classList.add("guide-open");
    $("guide-toggle").setAttribute("aria-expanded", "true");
    $("guide-scrim").hidden = false;
    $("map").inert = true;
    $("record").inert = true;
    $("imprint-rail").inert = true;
  }
  $("search").focus();
}
function closeGuide() {
  if (snapshot.live) { $("finder")?.close(); return; }
  const wasOpen = $("workspace").classList.contains("guide-open");
  $("workspace").classList.remove("guide-open");
  $("guide-toggle").setAttribute("aria-expanded", "false");
  $("guide-scrim").hidden = true;
  $("map").inert = false;
  $("record").inert = false;
  $("imprint-rail").inert = false;
  if (wasOpen && compactGuide.matches) $("guide-toggle").focus({preventScroll: true});
}
$("guide-toggle").onclick = () => {
  if ($("workspace").classList.contains("guide-open")) closeGuide();
  else openGuide();
};
$("guide-scrim").onclick = closeGuide;
compactGuide.addEventListener("change", closeGuide);
function progress() {
  const count = visited.size;
  if (snapshot.product === "imprint") {
    $("rank").textContent = count && count === archiveMarkerCount ? "Map explored" : "Discoveries";
  } else {
    $("rank").textContent = !count ? "Explorer" : count === archiveMarkerCount ? "Cartographer" : "Pathfinder";
  }
  $("xp").textContent = count * 10 + " XP";
  $("progress").textContent = count + " / " + archiveMarkerCount;
  $("bar").style.width = (archiveMarkerCount ? 100 * count / archiveMarkerCount : 0) + "%";
}
function discover(node) {
  if (visited.has(node.id)) return;
  visited.add(node.id);
  if (snapshot.live) {
    saveTriage("visit:"+node.id,true);
    const target=$("imprint-rail").querySelector('[data-tool="discover"]');
    const reward=element("span","discovery-reward","+10 XP");
    target.querySelector(".discovery-reward")?.remove();
    target.append(reward);
    setTimeout(()=>reward.remove(),1600);
  }
  node.pin.classList.add("visited");
  progress();
}
function setRecordVisible(visible) {
  $("record").hidden = !visible && !imprintView;
  $("workspace").classList.toggle("has-record", visible || Boolean(imprintView));
  if (snapshot.live) updateCanvasMode();
}
function closeRecord() {
  directoryReturn="";
  const pin = selected?.pin;
  selected = null;
  activeTrail = null;
  setRecordVisible(false);
  atlas.focus(null);
  markSelected();
  if (pin && !snapshot.live) pin.focus({preventScroll: true});
  else if (snapshot.live && !$("map").hidden) $("map").focus({preventScroll:true});
}
function tintArt(node) {
  const badge = element("span", "row-art");
  badge.style.setProperty("--wash", node.tint);
  badge.append(AtlasArt.artwork(node));
  return badge;
}
function dateLine(note) {
  const line = element("div", "date-line");
  line.append(AtlasArt.icon("calendar"), document.createTextNode(dateLabel(note.date)));
  return line;
}
function memoryCard(note,term="") {
  const card = element("article", "memory-card");
  const meta = dateLine(note);
  meta.append(document.createTextNode(" · " + topicLabel(note.topic)));
  card.append(meta, element("h3", "", note.title));
  if (note.summary) card.append(element("p", "card-summary", note.summary));
  const actions = element("div", "card-actions");
  const summary = actionButton("Read summary", () => openMemory(note), "text-button");
  const raw = actionButton("Raw text", () => openMemory(note, "raw", term), "text-button");
  summary.append(AtlasArt.icon("arrow"));
  raw.prepend(AtlasArt.icon("document"));
  actions.append(summary, raw);
  card.append(actions);
  return card;
}
function renderEntityFacts(query) {
  const body = $("record-body");
  if (!selected.factCount) {
    const empty = element("div", "empty", "No facts recorded for this entity.");
    empty.append(actionButton("Read its memories", () => changeRecordTab("memories"), "text-button"));
    body.append(empty);
  }
  for (const entry of selected.entries) {
    if (!entry.facts.length) continue;
    const group = element("section", "fact-group");
    group.dataset.source = entry.note.id;
    group.append(dateLine(entry.note));
    const sources = element("div", "fact-source");
    const cite = actionButton("", () => openMemory(entry.note), "citation");
    cite.setAttribute("aria-label", "Read summary of " + entry.note.title);
    cite.title = "Read saved summary";
    cite.append(AtlasArt.icon("document"), element("span", "", entry.note.title));
    const raw = actionButton("Raw text", () => openMemory(entry.note, "raw", snapshot.live ? selected.groupedReference||baseName(selected.name) : ""), "text-button raw-link");
    raw.setAttribute("aria-label", "Read raw text of " + entry.note.title);
    raw.append(AtlasArt.icon("arrow"));
    sources.append(cite, raw);
    const facts = factList(entry.facts, query, entry.fact_meta);
    if (snapshot.archive && !snapshot.live) group.append(sources, facts);
    else group.append(facts, sources);
    body.append(group);
  }
  const latest = selected.entries.find(entry => entry.note.summary);
  if (latest && selected.factCount && !snapshot.live) {
    const preview = element("section", "source-preview");
    preview.append(element("span", "kicker", "Latest saved summary"), memoryCard(latest.note));
    body.append(preview);
  }
}
function counterpart(trail, node) { return node === trail.a ? trail.b : trail.a; }
function visibleEntityRecords(node) {
  return (recordsByEntity.get(node.id) || []).filter(record =>
    (record.type !== "relationship" || record.endpoints.length === 1) && record.notes.some(id => !area || notesById.get(id).topic === area));
}
function evidenceCount(trail) {
  return trail.records.length ? quantity(trail.notes.length,"source note") :
    quantity(trail.sharedCount,"shared memory","shared memories");
}
function renderConnections() {
  const body = $("record-body");
  if (activeTrail) {
    const other = counterpart(activeTrail, selected);
    const back = actionButton("All connections", () => changeRecordTab("links"), "text-button trail-back");
    back.prepend(AtlasArt.icon("back"));
    const header = element("div", "trail-heading");
    header.append(entityChip(other), element("p", "record-tally", evidenceCount(activeTrail)));
    body.append(back, header);
    for (const record of activeTrail.records) {
      const from = record.from === selected.id ? selected : other;
      const to = from === selected ? other : selected;
      const reviewed = recordsById.get(record.id);
      if (reviewed) {
        body.append(recordCard(reviewed));
        continue;
      }
      const block = element("div", "relation-evidence");
      block.append(element("p", "", from.name + " · " + record.kind.replaceAll("_"," ") + " · " + to.name),
        evidenceDetails(record, record.source_ids));
      for (const id of record.evidence) {
        const note = notesById.get(id);
        block.append(actionButton(note.title, () => openMemory(note), "citation"));
      }
      body.append(block);
    }
    body.append(...activeTrail.notes.map(memoryCard));
    return;
  }
  const records = visibleEntityRecords(selected);
  if (!snapshot.live) body.append(...records.map(record => recordCard(record)));
  if (!selected.trails.length && !records.length) body.append(element("p", "empty", "No other entity shares a saved memory with this one."));
  const sorted = [...selected.trails].sort((a, b) =>
    b.records.length - a.records.length || b.notes.length - a.notes.length || counterpart(a, selected).name.localeCompare(counterpart(b, selected).name));
  for (const trail of sorted) {
    const other = counterpart(trail, selected);
    const row = actionButton("", event => showTrail(trail, event.detail === 0), "connection-row");
    const copy = element("span", "row-copy");
    copy.append(element("span", "row-name", other.name), element("span", "row-meta", evidenceCount(trail)));
    if (trail.records.length) copy.append(element("span", "row-meta", linkLabel(trail)));
    row.append(tintArt(other), copy, AtlasArt.icon("chevron"));
    body.append(row);
  }
  if (snapshot.live && records.length) {
    body.append(sectionTitle("Related records","document"),...records.map(record=>recordCard(record)));
  }
}
function renderRecord(query = "", sourceId = "") {
  if (!selected || selected.kind === "memory") return;
  const head = $("record-head");
  head.style.setProperty("--wash", selected.tint);
  const portrait = element("div", "portrait");
  portrait.append(AtlasArt.artwork(selected));
  if (selected.badge) portrait.title = "Marker detail from “" + selected.badge.label + "”";
  const info = element("div");
  const name = element("h2", "", selected.groupedReference || selected.name);
  name.tabIndex = -1;
  const local = sourceLocalIds.has(selected.id);
  info.append(element("span", "kicker", local || selected.context ? "Source reference" : capital(selected.kind)), name);
  const aliases = [...new Set([...(selected.aliases || []), ...selected.entries.map(entry => entry.name)])].filter(alias => alias !== selected.name);
  if (selected.identity_status && selected.kind === "person") info.append(element("p", "alias", selected.reference_label || (selected.identity_status === "source_local" ? "Identity limited to this source" : capital(selected.identity_status) + " identity")));
  if (selected.groupedReference) {
    info.append(element("p", "alias", "Includes a source reference with an identity match under review."));
  }
  const others = sameNameRecords(selected);
  if (others.length) {
    const comparison = element("details", "alias");
    comparison.append(element("summary", "", "Other records with this name"));
    const buttons = element("div", "entity-chips");
    for (const other of others) {
      const label = sourceLocalIds.has(other.id) ? other.name + " · source reference" : other.name;
      buttons.append(actionButton(label, () => openSameNameRecord(other.id), "entity-chip"));
    }
    comparison.append(buttons);
    info.append(comparison);
  }
  if (aliases.length) info.append(element("p", "alias", "Also recorded as " + aliases.join(", ")));
  info.append(element("p", "record-tally", quantity(selected.entries.length, "memory", "memories") + " · " + quantity(selected.trails.length, "connection")));
  head.replaceChildren(portrait, info, control("close", "Close entity details", closeRecord, "icon-button record-close"));
  head.classList.toggle("has-return",Boolean(directoryReturn));
  if (directoryReturn) {
    const from=directoryReturn;
    const back=actionButton(imprintViews[from].name,()=>{
      showImprintView(from);
      $("imprint-panel-body").querySelector(".feed-query input")?.focus({preventScroll:true});
    },"directory-back text-button");
    back.prepend(AtlasArt.icon("back"));
    head.prepend(back);
  }
  tabButtons($("record-tabs"), [["facts", "Facts", selected.factCount], ["memories", "Memories", selected.entries.length],
    ["links", "Links", snapshot.live && selected.trails.length ? selected.trails.length :
      selected.trails.length + visibleEntityRecords(selected).length]], recordTab, changeRecordTab);
  const body = $("record-body");
  body.replaceChildren();
  if (recordTab === "facts") renderEntityFacts(query);
  if (recordTab === "memories") body.append(...selected.entries.map(entry => memoryCard(entry.note,snapshot.live ? selected.groupedReference||baseName(selected.name) : "")));
  if (recordTab === "links") renderConnections();
  else if (snapshot.live && selected.kind==="person") otherNameMatches(body,selected);
  if (snapshot.archive && !selected.trails.length) {
    const outside = area && acrossArchive.has(selected.id);
    const reviewed = selected.entries.every(entry => entry.note.standalone);
    const status = element("div","link-status",outside ? "Connections in other areas" :
      reviewed ? "Source note only" : "Link review pending");
    const target = selected;
    status.append(outside ? actionButton("View in whole archive", () => loadArea("", target.id), "text-button") :
      actionButton("Open source", () => openMemory(target.entries[0].note), "text-button"));
    body.prepend(status);
  }
  body.scrollTop = 0;
  if (sourceId && recordTab === "facts") {
    [...body.querySelectorAll("[data-source]")].find(row => row.dataset.source === sourceId)?.scrollIntoView({block: "nearest"});
  }
}
function changeRecordTab(tab) {
  activeTrail = null;
  recordTab = tab;
  atlas.focus(selected);
  renderRecord();
}
function selectEntity(node, {move = true, discoverMarker = true, query = "", sourceId = "", keyboard = false, from = ""} = {}) {
  directoryReturn = snapshot.live ? from : "";
  if (snapshot.archive?.explore) leaveOverview();
  closeGuide();
  if (imprintView && node.kind !== "memory") hideImprintView();
  selected = node;
  activeTrail = null;
  if (discoverMarker) discover(node);
  setRecordVisible(node.kind !== "memory");
  atlas.focus(node, null, move);
  markSelected();
  if (node.kind === "memory") {
    openMemory(node.entries[0].note);
    return;
  }
  recordTab = node.factCount ? "facts" : "memories";
  renderRecord(query, sourceId);
  if (keyboard) $("record-head").querySelector("h2").focus({preventScroll: true});
}
function showTrail(trail, keyboard = false) {
  closeGuide();
  if (imprintView) hideImprintView();
  if (selected !== trail.a && selected !== trail.b) selected = trail.a;
  activeTrail = trail;
  recordTab = "links";
  setRecordVisible(true);
  atlas.focus(selected, trail, true);
  renderRecord();
  markSelected();
  if (keyboard) $("record-body").querySelector(".trail-back").focus({preventScroll: true});
}
function markSelected() {
  for (const row of $("library-list").querySelectorAll("[data-node]")) {
    row.classList.toggle("active", row.dataset.node === selected?.id);
    if (row.dataset.node === selected?.id) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

function searchNote(note, query) {
  const includes = value => value && value.toLocaleLowerCase().includes(query);
  const record = (recordsByNote.get(note.id) || []).find(record => query && recordSearchText(record).includes(query));
  if (record) return {view: "links", match: recordSearchText(record), label: "Recorded link"};
  if (!query || [note.title, topicLabel(note.topic), note.topic, note.date, note.origin.kind].some(includes)) return {view: "summary"};
  if (includes(note.summary)) return {view: "summary", match: note.summary, label: "Summary"};
  for (const value of note.decisions) if (includes(value)) return {view: "summary", match: value, label: "Decision"};
  for (const a of note.actions) {
    const match = [a.text, a.owner, a.due, a.status].find(includes);
    if (match) return {view: "summary", match, label: "Action"};
  }
  for (const {node, entry} of note.evidence) {
    if ([node.name, entry.name].some(includes)) return {view: "facts", match: entry.name, label: "Entity"};
    const fact = entry.facts.find(includes);
    if (fact) return {view: "facts", match: fact, label: "Fact"};
    if (includes(entry.basis)) return {view: "facts", match: entry.basis, label: "Mention"};
  }
  if (includes(note.detail)) return {view: "summary", match: note.detail, label: "Meeting notes"};
  if (includes(note.text)) return {view: "raw", match: note.text, label: "Raw text"};
  if (includes(note.note_prefix)) return {view: "original", match: note.note_prefix, label: "Saved note"};
  return null;
}
function searchNode(node, query, hits) {
  const matches = value => value.toLocaleLowerCase().includes(query);
  if (!query || node.name.toLocaleLowerCase() === query) return {rank: 0};
  if (matches(node.name) || node.aliases?.some(matches)) return {rank: 1};
  for (const entry of node.entries) {
    if (matches(entry.name)) return {match: entry.name, label: "Name", rank: 1};
    const fact = entry.facts.find(matches);
    if (fact) return {match: fact, label: "Fact", sourceId: entry.note.id, rank: 2};
  }
  if (snapshot.archive) return null;
  for (const entry of node.entries) {
    const hit = hits.get(entry.note.id);
    if (hit) return {...hit, note: entry.note, match: hit.match || entry.note.title, label: hit.label || "Memory", rank: 3};
  }
  return null;
}
function snippet(value, query) {
  const at = value.toLocaleLowerCase().indexOf(query);
  const start = Math.max(0, at - 22);
  return (start ? "…" : "") + value.slice(start, start + Math.max(80, query.length + 22));
}
function libraryRow(node, note, hit, query) {
  const name = node ? node.name : note.title;
  const row = actionButton("", event => {
    if (node) {
      selectEntity(node, {query, sourceId: hit.sourceId, keyboard: event.detail === 0});
      if (hit.note) openMemory(hit.note, hit.view, query);
    } else openMemory(note, hit.view, query);
  }, "list-row");
  if (node) {
    row.dataset.node = node.id;
    row.append(tintArt(node));
  } else {
    row.dataset.note = note.id;
    const badge = element("span", "row-art");
    badge.append(AtlasArt.icon("document"));
    row.append(badge);
  }
  const copy = element("span", "row-copy");
  const title = element("span", "row-name");
  markMatch(title, name, query);
  let subtitle = node ? capital(node.kind) + " · " + quantity(node.factCount, "fact") : dateLabel(note.date) + " · " + topicLabel(note.topic);
  if (node && sourceLocalIds.has(node.id)) subtitle = "Source reference";
  if (hit.match) subtitle = hit.label + " · " + snippet(hit.match, query);
  const meta = element("span", "row-meta row-preview");
  markMatch(meta, subtitle, query);
  copy.append(title, meta);
  const arrow = AtlasArt.icon("chevron");
  arrow.classList.add("row-arrow");
  row.append(copy, arrow);
  return row;
}
function setLibrary(value) {
  library = value;
  $("library-list").scrollTop = 0;
  drawLibrary();
}
function drawLibrary() {
  if (snapshot.live) {
    if ($("finder")?.open) drawFinder();
    return;
  }
  const query = $("search").value.trim().toLocaleLowerCase();
  const noteHits = new Map();
  for (const note of memories) {
    const hit = searchNote(note, query);
    if (hit) noteHits.set(note.id, hit);
  }
  const entityHits = new Map();
  for (const node of entities) {
    const hit = searchNode(node, query, noteHits);
    if (hit) entityHits.set(node, hit);
  }
  for (const tab of document.querySelectorAll("[data-library]")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.library === library));
    tab.querySelector("span").textContent = tab.dataset.library === "entities" ? entityHits.size : noteHits.size;
  }
  const fragment = document.createDocumentFragment();
  if (library === "entities") {
    const ranked = [...entityHits].sort((a,b) => a[1].rank - b[1].rank);
    for (const [node, hit] of ranked) fragment.append(libraryRow(node, null, hit, query));
  } else {
    for (const [id, hit] of noteHits) fragment.append(libraryRow(null, notesById.get(id), hit, query));
  }
  if (!fragment.childElementCount) {
    let message = library === "entities" ? "No entities recorded." : "No memories recorded.";
    if (query) message = library === "entities" ? "No matching entities." : "No matching memories.";
    const empty = element("div", "empty", message);
    if (library === "entities" && noteHits.size) empty.append(actionButton("Browse matching memories", () => setLibrary("memories"), "text-button"));
    fragment.append(empty);
  }
  $("library-list").replaceChildren(fragment);
  markSelected();
}
for (const tab of document.querySelectorAll("[data-library]")) tab.onclick = () => setLibrary(tab.dataset.library);
$("search").oninput = () => {
  if (snapshot.archive?.explore) leaveOverview();
  $("library-list").scrollTop = 0;
  if (area && $("search").value.trim()) loadArea("", selected?.id);
  else drawLibrary();
};
document.addEventListener("keydown", event => {
  if (document.querySelector("dialog[open]")) return;
  if (event.key === "Escape") {
    if ($("workspace").classList.contains("guide-open")) closeGuide();
    else if (document.activeElement === $("search")) $("search").blur();
    else if (imprintView) hideImprintView(true);
    else if (!$("record").hidden) closeRecord();
  }
  if (event.key === "/" && !event.target.closest("input,textarea,select,dialog") && !event.ctrlKey && !event.metaKey && document.activeElement !== $("search")) {
    event.preventDefault();
    openGuide();
  }
});

function configureArchive() {
  $("area").replaceChildren();
  $("archive-name").textContent = snapshot.archive?.name || (snapshot.demo ? "The Avengers archive" : "Your memory archive");
  if (snapshot.archive) {
    document.title = snapshot.archive.name + " · Ember atlas";
    const product = document.querySelector(".product");
    product.textContent = snapshot.live ? [snapshot.environment?.split(" · ")[0],snapshot.live.read_only?"Read only":""].filter(Boolean).join(" · ") :
      [snapshot.archive.name,snapshot.environment?.split(" · ")[0]].filter(Boolean).join(" · ");
    product.title=snapshot.environment || "";
    $("archive-controls").hidden = false;
    $("coverage").hidden = false;
    $("coverage-text").textContent = snapshot.archive.coverage;
    if (snapshot.archive.url && /^https?:\/\//i.test(snapshot.archive.url)) {
      const link = element("a", "archive-link", "Browse the source repository ↗");
      link.href = snapshot.archive.url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      $("coverage-text").append(link);
    }
    const counts = new Map();
    for (const note of allMemories) counts.set(note.topic,(counts.get(note.topic) || 0) + 1);
    $("area").add(new Option("Whole archive · " + allMemories.length,""));
    for (const [topic, n] of [...counts.entries()].sort(([a],[b]) => a.localeCompare(b))) {
      $("area").add(new Option(topicLabel(topic) + " · " + n,topic));
    }
    $("area").onchange = () => {
      $("search").value = "";
      closeGuide();
      loadArea($("area").value);
    };
  }
}
configureArchive();
loadArea(snapshot.archive?.initial_area || "", snapshot.archive?.initial || "");

// Topic overview and evidence journeys for the private archive.
function leaveOverview() {
  const overview = $("overview");
  if (!overview) return;
  overview.hidden = true;
  $("map").hidden = false;
  $("home-topics").setAttribute("aria-pressed","false");
  if (snapshot.live) refreshMapControls();
}
function showOverview() {
  if (imprintView) hideImprintView();
  closeGuide();
  $("search").value = "";
  if (area) loadArea("");
  if (selected) closeRecord();
  if (snapshot.live) setRecordVisible(false);
  drawLibrary();
  $("map").hidden = true;
  $("overview").hidden = false;
  $("home-topics").setAttribute("aria-pressed","true");
  if (snapshot.live) refreshMapControls();
}
function openJourney(mode, pool, title) {
  closeGuide();
  const dialog = $("journey");
  const body = $("journey-body");
  const timeline = mode === "timeline";
  const choices = [...pool];
  if (timeline) choices.reverse();
  $("journey-title").textContent = title;
  const controls = element("div","playback");
  const content = element("div","journey-content");
  body.replaceChildren(controls,content);
  if (!choices.length) {
    content.textContent = "No matching notes in this area.";
    dialog.showModal();
    return;
  }
  let index = 0, timer;
  const slider = element("input");
  slider.type = "range";
  slider.min = 0;
  slider.max = choices.length-1;
  slider.setAttribute("aria-label","Memory position");
  const counter = element("small");
  function stop() {
    clearInterval(timer);
    timer = null;
    play.textContent = "Play";
  }
  function draw() {
    const note = choices[index];
    slider.value = index;
    counter.textContent = (index+1)+" / "+choices.length;
    const card = memoryCard(note);
    card.querySelector(".card-summary")?.classList.add("expanded");
    card.addEventListener("click",event => {
      if (event.target.closest("button")) dialog.close();
    },true);
    content.replaceChildren(card);
    if (mode === "questions") {
      for (const r of recordsByNote.get(note.id) || []) {
        if (pendingReview(r)) content.append(element("p","review-copy",r.data.ambiguity || r.data.reason || r.data.next_step || "Identity review pending"));
      }
    }
    if (mode === "tasks") {
      for (const item of note.actions.filter(a => a.status === "open")) content.append(element("p","review-copy",item.text));
    }
    const chips = element("div","entity-chips");
    for (const {node} of note.evidence) {
      const chip = entityChip(node);
      chip.addEventListener("click",()=>dialog.close(),true);
      chips.append(chip);
    }
    content.append(chips);
    content.scrollTop = 0;
    if (index === choices.length-1) stop();
  }
  const play = actionButton("Play",()=>{
    if (timer) { stop(); return; }
    if (index === choices.length-1) { index=0; draw(); }
    play.textContent = "Pause";
    timer = setInterval(()=>{index++; draw();},4500);
  },"text-button");
  slider.oninput = () => { stop(); index = Number(slider.value); draw(); };
  if (choices.length > 1) {
    controls.append(play,slider,counter);
    for (const delta of [-1,1]) {
      const button = actionButton(delta<0?"←":"→",()=>{
        stop();
        index=(index+delta+choices.length)%choices.length;
        draw();
      },"icon-button");
      button.setAttribute("aria-label",delta<0?"Previous note":"Next note");
      controls.append(button);
    }
  }
  dialog.onclose = stop;
  draw();
  dialog.showModal();
}
function pendingReview(record) {
  return record.type==="review" && !["resolved","closed"].includes(record.data.status);
}
function connectionFinder() {
  const dialog = $("journey");
  $("journey-title").textContent = "Find a connection";
  const body = $("journey-body");
  const results = element("div","path-results");
  const fields = ["From","To"].map((label,index)=>{
    const field = element("select");
    field.setAttribute("aria-label",label);
    field.add(new Option(label+"…",""));
    for (const node of entities) field.add(new Option(node.name,node.id));
    if (!index && selected) field.value=selected.id;
    return field;
  });
  function trace() {
    results.replaceChildren();
    const [from,to] = fields.map(field=>entities.find(node=>node.id===field.value));
    if (!from || !to) return;
    if (from === to) { results.textContent="Choose two different markers."; return; }
    // Prefer documented paths. Fall back to co-mentions only when necessary.
    function findPath(includeShared) {
      const queue=[from], previous=new Map([[from,null]]);
      for (const current of queue) {
        if (current === to) break;
        for (const edge of current.trails) {
          if (!includeShared && !edge.records.length) continue;
          const other=counterpart(edge,current);
          if (previous.has(other)) continue;
          previous.set(other,{current,edge,other});
          queue.push(other);
        }
      }
      if (!previous.has(to)) return null;
      const path=[];
      for (let node=to; node!==from; node=previous.get(node).current) path.unshift(previous.get(node));
      return path;
    }
    const path=findPath(false) || findPath(true);
    if (!path) {
      results.textContent=area ? "No path in this topic. Try the whole archive." : "No path in the saved evidence.";
      return;
    }
    for (const {current,edge,other} of path) {
      const row=actionButton("",()=>{
        dialog.close();
        selectEntity(current);
        showTrail(edge);
      },"journey-option");
      row.append(element("strong","",current.name+" ↔ "+other.name),
        element("span","",linkLabel(edge)+" · "+edge.notes[0].title));
      results.append(row);
    }
  }
  for (const field of fields) field.onchange=trace;
  body.replaceChildren(...fields,results);
  dialog.showModal();
}
function startArchive() {
  const home = actionButton("Topics",showOverview,"atlas-nav");
  home.id = "home-topics";
  const timeline = actionButton("Timeline",()=>{
    const focus = selected && selected.entries.length>1 ? selected : null;
    openJourney("timeline",focus ? focus.entries.map(e=>e.note) : memories,
      focus?.name || (area ? topicLabel(area) : "Whole archive"));
  },"atlas-nav");
  const explore = actionButton("Discover",()=>{
    closeGuide();
    const dialog = $("journey");
    $("journey-title").textContent="Discover";
    const body = $("journey-body");
    body.replaceChildren();
    if(snapshot.live) {
      const score=element("div","discovery-score");
      const totals=element("div");
      totals.append(element("strong","",visited.size+" of "+archiveMarkerCount+" explored"),
        element("small","",visited.size*10+" XP · 10 XP for each new marker"));
      const bar=element("progress");
      bar.max=Math.max(archiveMarkerCount,1);
      bar.value=visited.size;
      bar.setAttribute("aria-label","Map explored");
      score.append(AtlasArt.miniature("compass"),totals,bar);
      body.append(score);
    }
    function option(label, description, action) {
      const row = actionButton("",()=>{dialog.close(); action();},"journey-option");
      row.append(element("strong","",label),element("span","",description));
      body.append(row);
    }
    if(entities.length>1) option("Find a connection","Trace two markers through dated evidence",connectionFinder);
    const unseen = entities.filter(n=>!visited.has(n.id) && n.trails.length);
    if (unseen.length) option("Follow a new connection",unseen.length+" unexplored markers with links",()=>{
      const node = unseen[Math.floor(Math.random()*unseen.length)];
      selectEntity(node);
      showTrail(node.trails.find(t=>t.records.length) || node.trails[0]);
    });
    const questions = memories.filter(n=>(recordsByNote.get(n.id)||[]).some(pendingReview));
    if (questions.length) option("Open questions",quantity(questions.length,"note")+" with unresolved reviews",()=>openJourney("questions",questions,"Open questions"));
    const tasks = memories.filter(n=>n.actions.some(a=>a.status==="open"));
    if (tasks.length) option("Revisit commitments",quantity(tasks.length,"note")+" with tasks marked open at capture",()=>openJourney("tasks",tasks,"Open at capture"));
    const early = memories.slice(Math.floor(memories.length/2));
    if (!early.length) body.append(element("p","empty","Add a note to start exploring."));
    if (early.length) option("Rediscover an earlier note","Draw from the older half of this area",()=>openMemory(early[Math.floor(Math.random()*early.length)]));
    dialog.showModal();
  },"atlas-nav");
  const nav=element("div","archive-nav");
  nav.append(home,timeline,explore);
  document.querySelector(".header-tools").prepend(nav);
  const dialog = element("dialog","journey");
  dialog.id="journey";
  const header=element("header");
  const title=element("h2");
  title.id="journey-title";
  dialog.setAttribute("aria-labelledby",title.id);
  header.append(title,control("close","Close discovery",()=>dialog.close()));
  const body=element("div");
  body.id="journey-body";
  dialog.append(header,body);
  document.body.append(dialog);
  if (snapshot.live) {
    mountCanvas(nav, home, timeline, explore);
  }
  buildOverview();
  showOverview();
}
function buildOverview() {
  if (snapshot.live) return buildTopicCanvas();
  $("overview")?.remove();
  const overview=element("section","overview");
  overview.id="overview";
  const canvas=element("canvas");
  canvas.setAttribute("aria-hidden","true");
  paintTerrain(canvas,1200,850);
  canvas.removeAttribute("style");
  const heading=element("header");
  heading.append(element("h2","","Your memory map"),actionButton("Explore all markers ↗",()=>{
    leaveOverview();
    loadArea("");
    closeRecord();
    atlas.fit();
  },"atlas-nav"));
  const grid=element("div","islands");
  const icons=["book","leaf","robot","drafting","terminal","desk","folio","studio","topic"];
  const topics=[...new Set(allMemories.map(n=>n.topic))].map(topic=>({
    topic,notes:allMemories.filter(n=>n.topic===topic)
  })).sort((a,b)=>b.notes.length-a.notes.length);
  for (const [i,{topic,notes}] of topics.entries()) {
    const pin=actionButton("",()=>{
      $("search").value="";
      loadArea(topic);
    },"island");
    const glyph = snapshot.archive.icons?.[topic] || icons[i%icons.length];
    pin.append(AtlasArt.artwork({glyph}),element("strong","",topicLabel(topic)),element("small","",quantity(notes.length,"memory","memories")));
    grid.append(pin);
  }
  if (!topics.length) {
    const empty=element("div","new-map");
    empty.append(AtlasArt.artwork({glyph:"book"}),element("strong","","Your first note starts the map."),
                 element("span","","Save a note or import one through your agent."));
    grid.append(empty);
  }
  const shortcuts=element("div","topic-shortcuts");
  for (const id of snapshot.archive.featured || []) {
    const node=snapshot.entities.find(n=>n.id===id);
    if (!node) continue;
    const chip=actionButton(node.groupedReference || node.name,()=>{
      loadArea("",id);
      selectEntity(entities.find(e=>e.id===id));
      changeRecordTab("links");
      atlas.arrange(selected);
    },"atlas-nav");
    shortcuts.append(chip);
  }
  overview.append(canvas,heading,grid,shortcuts);
  $("map").before(overview);
}
if (snapshot.archive?.explore) startArchive();
