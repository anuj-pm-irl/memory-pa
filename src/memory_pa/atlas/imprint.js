const imprintViews = {
  latest: {name: "Latest", icon: "calendar"},
  todos: {name: "To-dos", icon: "task", description: "Open when recorded. Your stars and checkmarks stay in this browser."},
  people: {name: "People", icon: "people", description: "Recent conversations"},
  projects: {name: "Projects", icon: "projects", description: "Recent project activity"},
};

function imprintDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const viewState = Object.fromEntries(Object.keys(imprintViews).map(view =>
  [view, {search:"", filter:"", topic:"", scroll:0}]));
const localKey = "imprint.triage." + (snapshot.live?.workspace || snapshot.archive?.url?.split("/tree/")[0] || "offline");
let triage = snapshot.live?.preferences || {};
if (!snapshot.live) {
  try { triage = JSON.parse(localStorage.getItem(localKey) || "{}") || {}; } catch {}
}
function saveTriage(key, value) {
  if (value) triage[key] = value;
  else delete triage[key];
  if (snapshot.live) {
    live.remember(key,value||null);
    return;
  }
  try { localStorage.setItem(localKey, JSON.stringify(triage)); }
  catch { $("imprint-panel-description").textContent = "Changes last until this window closes."; }
}
function taskKey(note,action) {
  let hash=2166136261;
  for (const ch of action.text) hash=Math.imul(hash ^ ch.codePointAt(0),16777619);
  return [note.id,action.id,hash].join("/");
}
function activityDate(date) {
  return dateLabel(date);
}
function sectionLabel(list, text) {
  list.append(element("h3","feed-date",text));
}
function activityRow(title, meta, preview, action) {
  const button=actionButton("",action,"activity-row");
  const copy=element("span","activity-copy");
  if (meta) copy.append(element("span","activity-meta",meta));
  copy.append(element("strong","",title));
  if (preview) copy.append(element("span","activity-preview",preview));
  button.append(copy,AtlasArt.icon("chevron"));
  return button;
}
function openPanelNote(note, action, hit, term="") {
  if (area && note.topic !== area) {
    const view=imprintView;
    loadArea("");
    if (view) showImprintView(view);
    else closeRecord();
  }
  openMemory(note,hit?.view,hit?.term||term);
  if (action) {
    const row=$("reader-body").querySelectorAll(".action")[note.actions.indexOf(action)];
    if (row) {
      row.classList.add("task-target");
      row.scrollIntoView({block:"center"});
    }
  }
}
function topicFilter(container, state, update) {
  const select=element("select","feed-topic");
  select.setAttribute("aria-label","Filter by topic");
  select.add(new Option("All topics",""));
  for (const topic of [...new Set(allMemories.map(n=>n.topic))].sort()) {
    select.add(new Option(topicLabel(topic),topic));
  }
  select.value=state.topic;
  select.onchange=()=>{state.topic=select.value; update();};
  container.append(select);
}
function viewControls(view, body) {
  const state=viewState[view];
  const tools=element("div","feed-tools");
  const field=element("label","feed-query");
  const search=element("input");
  search.type="search";
  search.placeholder={latest:"Search updates",todos:"Find a task",people:"Search names and mentions",projects:"Search projects and companies"}[view];
  search.setAttribute("aria-label",search.placeholder);
  search.value=state.search;
  field.append(AtlasArt.icon("search"),search);
  const list=element("div","feed-list");
  const filters=element("div","feed-filters");
  const options={
    latest:[["week","7 days"],["month","30 days"],["all","All time"]],
    todos:[["open","Inbox"],["focus","Starred"],["done","Done"],["recorded","Updates"]],
    people:[["recent","Recent"],["name","A–Z"]],
    projects:[["recent","Recent"],["name","A–Z"]]
  }[view];
  if (view==="people" && allMemories.some(n=>n.name_mentions?.length)) options.push(["mentions","Mentions"]);
  if (view==="people" && snapshot.people_coverage) options.push(["review","Review"]);
  if (!options.some(([key])=>key===state.filter)) state.filter=options[0][0];
  const subhead=element("div","feed-subhead");
  const count=element("span");
  subhead.append(count);
  const render=()=>{
    list.replaceChildren();
    for (const button of filters.children) button.setAttribute("aria-pressed",String(button.dataset.filter===state.filter));
    const query=state.search.trim().toLocaleLowerCase();
    const matches=text=>!query || text.toLocaleLowerCase().includes(query);
    const pool=allMemories.filter(n=>!state.topic || state.topic===n.topic);
    let total;
    if (view==="latest") total=latestImprint(list,pool,state.filter,query);
    else if (view==="todos") total=imprintTodos(list,pool,state.filter,matches,render);
    else total=imprintDirectory(list,pool,view==="people",state.filter,query);
    const noun={latest:"update",todos:state.filter==="recorded"?"update":"task",people:"person",projects:"project"}[view];
    const directory=view==="people" || view==="projects";
    count.textContent=directory && query ? quantity(total,"result") :
      ["mentions","review"].includes(state.filter) ? quantity(total,"name") : quantity(total,noun,view==="people"?"people":noun+"s");
    if (!total) {
      const empty=element("div","empty",query || state.topic ? "No matches in this view." :
        state.filter==="review" ? "No names waiting for review." :
        state.filter==="focus" ? "Star a task in Inbox to keep it here." : "Nothing here yet.");
      if (query || state.topic || view==="latest") empty.append(actionButton("Show all",()=>{
        state.topic=""; state.search="";
        if (view==="latest") state.filter="all";
        viewControls(view,body);
      },"text-button"));
      if (query && directory && !state.topic) showSearchCoverage(empty);
      list.append(empty);
    }
  };
  const reset=()=>{state.scroll=0; list.scrollTop=0; render();};
  search.oninput=()=>{state.search=search.value; reset();};
  for (const [key,label] of options) {
    const button=actionButton(label,()=>{state.filter=key; reset();});
    button.dataset.filter=key;
    filters.append(button);
  }
  topicFilter(subhead,state,reset);
  if (snapshot.live && view!=="latest") tools.append(filters,field,subhead);
  else tools.append(field,filters,subhead);
  body.replaceChildren(tools,list);
  render();
  list.scrollTop=state.scroll;
  list.onscroll=()=>{state.scroll=list.scrollTop;};
}
function latestImprint(list,pool,filter,query) {
  const q=query && MemorySearch.terms(searchIndex(),query);
  const end=new Date();
  const start=new Date(end.getFullYear(),end.getMonth(),end.getDate()-(filter==="week"?6:29));
  const from=filter==="all"?"":imprintDate(start);
  const through=imprintDate(end);
  if (!snapshot.live) $("imprint-panel-description").textContent=from ? activityDate(from)+" – "+activityDate(through) : "All saved dates";
  let last="", total=0;
  for (const note of pool) {
    if (from && (!note.date || note.date<from || note.date>through)) continue;
    const hit=query && MemorySearch.lookup(searchIndex().documents.get(note.id),q);
    if (query && !hit) continue;
    if (note.standalone && filter==="week" && !viewState.latest.search.trim()) continue;
    if (note.date!==last) sectionLabel(list,activityDate(note.date));
    last=note.date;
    const preview=note.decisions.find(line=>line.trim()&&!/^no (key |explicit )?decisions?\b/i.test(line)) || note.summary;
    const row=hit?passageRow(note,hit,query):
      activityRow(note.headline || note.title,topicLabel(note.topic),note.brief || preview,()=>openPanelNote(note));
    row.classList.add("update-row");
    if (snapshot.live) row.prepend(AtlasArt.topicArt(note.topic));
    list.append(row);
    total++;
  }
  return total;
}
function imprintTodos(list,pool,filter,matches,render) {
  let total=0,last="";
  for (const note of pool) {
    for (const action of note.actions) {
      if (!action.text?.trim() || !matches([note.title,action.text,topicLabel(note.topic)].join(" "))) continue;
      const key=taskKey(note,action);
      const local=triage[key];
      const status=local==="done"?"done":action.handled ? "recorded" : action.status;
      if (filter==="focus" ? local!=="focus" : status!==filter) continue;
      if (last!==note.date) sectionLabel(list,activityDate(note.date));
      last=note.date;
      const line=element("div","task-line");
      const isReview=/^Needs review:\s*/i.test(action.text);
      const title=action.text.replace(/^Needs review:\s*/i,"").replace(/\s*— Owner and completion unverified\.?$/i,"");
      const meta=[local==="done"?"Done here":status==="done"?"Done in note":action.handled?"Updated later":isReview?"Needs review":"",note.title].filter(Boolean).join(" · ");
      const source=activityRow(title,meta,"",()=>openPanelNote(note,action));
      function toggle(value,label,cls) {
        const button=actionButton("",()=>{
          const position=list.scrollTop;
          saveTriage(key,local===value?null:value);
          render();
          list.scrollTop=position;
        },cls);
        button.title=label;
        button.setAttribute("aria-label",label+" · "+title);
        button.setAttribute("aria-pressed",String(local===value));
        return button;
      }
      if (status==="open" || local==="done") {
        const check=toggle("done",local==="done"?"Return to inbox":"Mark done locally","task-check");
        if (local==="done") check.append(AtlasArt.icon("check"));
        line.append(check);
      }
      line.append(source);
      if (action.handled) {
        const followup=notesById.get(action.handled);
        if (followup) line.append(actionButton("See update",()=>openPanelNote(followup),"text-button"));
      }
      if (status==="open") {
        const star=toggle("focus",local==="focus"?"Remove star":"Star task","task-star");
        star.textContent=local==="focus"?"★":"☆";
        line.append(star);
      }
      list.append(line);
      total++;
    }
  }
  return total;
}
function passageRow(note,hit,query) {
  const term=hit.term||query;
  const preview=hit.label==="Title" ? note.summary||topicLabel(note.topic) : MemorySearch.excerpt(hit,term);
  const row=activityRow(note.title,dateLabel(note.date)+" · "+hit.label,preview,
    ()=>openPanelNote(note,null,hit,term));
  row.classList.add("mention-row");
  markMatch(row.querySelector("strong"),note.title,term);
  if(preview) markMatch(row.querySelector(".activity-preview"),preview,term);
  return row;
}

function otherNameMatches(body,node) {
  const name=node.groupedReference||baseName(node.name);
  const attached=new Set(node.mentions.map(m=>m.source_id));
  const index=searchIndex(), q=MemorySearch.terms(index,name);
  const results=[];
  for (const note of memories) {
    if (attached.has(note.id)) continue;
    const doc=index.documents.get(note.id);
    const hit=MemorySearch.namePassage(doc,q) || (q.candidates.get(note.id)||[])
      .filter(term=>term.spelling).map(term=>MemorySearch.namePassage(doc,term)).find(Boolean);
    if (hit) results.push({note,hit});
  }
  if (!results.length) return;
  const group=element("section","other-mentions");
  group.append(sectionTitle("Other name matches","search"),
    element("p","","These passages may refer to someone else."));
  for (const {note,hit} of results) group.append(passageRow(note,hit,name));
  body.append(group);
}

function browseMentions(list,allowed,index,q) {
  const names=[];
  for (const item of index.people) {
    const notes=item.notes.filter(n=>allowed.has(n.id));
    const rank=MemorySearch.nameRank(item.names,q);
    if (notes.length && Number.isFinite(rank)) names.push({...item,notes,rank});
  }
  if (names.length) {
    list.append(element("p","mention-guide","These names appear in saved notes. Matching words can refer to different people."));
  }
  for (const {name,notes} of names.sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name))) {
    const details=element("details","mention-sources");
    const head=element("summary","");
    const text=element("strong","");
    markMatch(text,name,q.raw);
    head.append(text,element("span","",quantity(notes.length,"note")),AtlasArt.icon("chevron"));
    details.append(head);
    details.ontoggle=()=>{
      if (!details.open || details.children.length>1) return;
      for(const note of notes) {
        const hit=MemorySearch.lookup(index.documents.get(note.id),MemorySearch.query(name));
        if (hit) details.append(passageRow(note,hit,name));
      }
    };
    list.append(details);
  }
  return names.length;
}

function showPeopleFilter(filter,search="") {
  Object.assign(viewState.people,{filter,search,topic:"",scroll:0});
  if (imprintView==="people") viewControls("people",$("imprint-panel-body"));
  else showImprintView("people");
}

function reviewNames(list,pool,index,query) {
  const groups=new Map();
  const q=MemorySearch.query(query);
  for (const note of pool) {
    for (const row of note.people_review||[]) {
      const key=MemorySearch.query(row.name).key;
      if (!key.includes(q.key) && !(q.reverse && key.includes(q.reverse)) &&
          !MemorySearch.query(row.spelling||"").key.includes(q.key)) continue;
      if (!groups.has(key)) groups.set(key,{name:row.name,items:[],create:false});
      const group=groups.get(key);
      group.items.push({row,note});
      group.create||=row.can_create;
    }
  }
  if (!groups.size) return 0;
  list.append(element("p","mention-guide","Open a name to check the original wording. A matching name can belong to someone else."));
  const sorted=[...groups.values()];
  for (const g of sorted) g.items.sort((a,b)=>newest(a.note,b.note));
  sorted.sort((a,b)=>Number(b.create)-Number(a.create)||newest(a.items[0].note,b.items[0].note)||a.name.localeCompare(b.name));
  let last="";
  for (const {name,items,create} of sorted) {
    const section=create?"New names":"Check identity";
    if (last!==section) sectionLabel(list,section);
    last=section;
    const card=element("details","mention-sources person-review");
    const head=element("summary");
    const display=items[0].row.spelling?name+" · "+items[0].row.spelling:name;
    const label=element("strong","",display);
    if (query) markMatch(label,display,query);
    head.append(label,element("span","",quantity(items.length,"note")),AtlasArt.icon("chevron"));
    card.append(head);
    card.ontoggle=()=>{
      if (!card.open || card.children.length>1) return;
      if (items.some(i=>i.row.possible_match)) {
        card.append(actionButton("Compare profiles",()=>showPeopleFilter("recent",items[0].row.spelling||name),"text-button"));
      }
      for (const {row,note} of items) {
        const block=element("div","review-evidence");
        const doc=index.documents.get(note.id);
        const hit=MemorySearch.namePassage(doc,MemorySearch.query(row.name));
        if (hit) block.append(passageRow(note,{...hit,label:row.role},row.name));
        else block.append(activityRow(note.title,dateLabel(note.date),row.role,()=>openPanelNote(note)));
        if (row.can_create && snapshot.live && !snapshot.live.read_only && live) {
          block.append(actionButton("Create profile",()=>live.reviewPerson(note,row.name),"light-action"));
        } else if (!row.possible_match) {
          block.append(element("small","","Review the original source with your agent before linking."));
        }
        card.append(block);
      }
    };
    list.append(card);
  }
  return groups.size;
}

function imprintDirectory(list,pool,people,sort,query) {
  const allowed=new Set(pool.map(n=>n.id));
  const index=searchIndex(), q=MemorySearch.terms(index,query);
  if (people && sort==="review") return reviewNames(list,pool,index,query);
  if (sort==="mentions" && !query) return browseMentions(list,allowed,index,q);
  const items=[];
  for (const {node:entity,names,notes} of index.entities) {
    const featured=snapshot.archive?.featured?.includes(entity.id);
    if (people ? entity.kind!=="person" : !["project","company"].includes(entity.kind) && !featured) continue;
    const within=notes.filter(n=>allowed.has(n.id));
    const name=entity.groupedReference || entity.name;
    const rank=MemorySearch.nameRank(names,q);
    if (!within.length || !Number.isFinite(rank)) continue;
    items.push({entity,name,rank,latest:within[0],count:within.length});
  }
  items.sort((a,b)=>a.rank-b.rank || (sort==="recent"?newest(a.latest,b.latest):0) || a.name.localeCompare(b.name));
  let last="";
  for (const {entity,name,latest,count} of items) {
    const heading=query?"Matching names":sort==="recent"?activityDate(latest.date):name[0].toUpperCase();
    if (heading!==last) sectionLabel(list,heading);
    last=heading;
    const row=activityRow(name,"",latest.title,event=>{
      if (!entities.some(n=>n.id===entity.id)) loadArea("",entity.id);
      const node=entities.find(n=>n.id===entity.id);
      selectEntity(node,{query,keyboard:event.detail===0,from:people?"people":"projects"});
      if (snapshot.archive?.explore && node.trails.length) atlas.arrange(node);
    });
    if (query) markMatch(row.querySelector("strong"),name,query);
    const badge=element("span","directory-art");
    const art={...entity,entries:[]};
    AtlasArt.decorate(art,false);
    badge.style.background=art.tint;
    badge.append(AtlasArt.artwork(art));
    row.prepend(badge);
    row.classList.add("directory-row");
    const detail=entity.reference_label || (entity.kind==="company"?"Company":
      entity.identity_status==="source_local"?"Source reference":"");
    const details=[detail,quantity(count,"note"),sort==="name"?activityDate(latest.date):""];
    row.querySelector(".activity-copy").append(element("small","activity-meta",details.filter(Boolean).join(" · ")));
    list.append(row);
  }
  if (!query) return items.length;
  let hits=MemorySearch.passages(index,q,pool), heading="In your notes";
  if (!hits.length && !items.length) {
    hits=MemorySearch.partialTitles(index,q,pool);
    heading="Only part of the name matches";
  }
  if (people && pool.some(n=>n.people_review?.some(r=>[r.name,r.spelling].some(s=>s && MemorySearch.query(s).key===q.key)))) {
    list.append(actionButton("Review unlinked mentions",()=>showPeopleFilter("review",query),"text-button review-cta"));
  }
  if (hits.length) sectionLabel(list,heading);
  for (const {note,hit} of hits) list.append(passageRow(note,hit,query));
  return items.length+hits.length;
}

function briefingKey(note) {
  return "read:"+taskKey(note,{id:"brief",text:note.brief || note.summary});
}
function quickRecall(body, notes, back) {
  let step=0;
  let correct=0;
  function draw() {
    const card=element("section","story recall-card");
    const top=element("div","story-top");
    top.append(element("strong","","Quick recall"),actionButton("Back to briefing",back,"text-button"));
    card.append(top);
    body.replaceChildren(card);
    body.scrollTop=0;
    if (step===notes.length) {
      card.append(element("h3","",correct+" of "+notes.length+" correct"),
        element("p","story-copy",correct===notes.length?"You remembered every update in this round.":"Review the notes or try another round."),
        actionButton("Try again",()=>quickRecall(body,notes,back),"story-done"));
      return;
    }
    const note=notes[step];
    const {question,choices,answer}=note.recall;
    card.dataset.topic=note.topic;
    card.append(element("small","", "Question "+(step+1)+" of "+notes.length),element("h3","",question));
    if(note.recall.excerpt) card.append(element("p","story-copy recall-excerpt",note.recall.excerpt));
    const answers=element("div","recall-options");
    for (const option of choices) {
      const button=actionButton(option,()=>{
        const hit=option===answer;
        if (hit) correct++;
        for (const item of answers.children) {
          item.disabled=true;
          item.classList.toggle("correct",item.textContent===answer);
        }
        if (!hit) button.classList.add("missed");
        const next=actionButton(step===notes.length-1?"See results":"Next question",()=>{step++;draw();},"story-done");
        const explain=element("div","recall-feedback");
        explain.setAttribute("role","status");
        explain.append(element("strong","",hit?"Correct":"The answer was "+answer),
          element("p","story-copy",note.brief),
          actionButton("Read source",()=>openPanelNote(notesById.get(note.id)),"story-source"));
        card.append(explain,next);
        next.focus({preventScroll:true});
        next.scrollIntoView({block:"nearest"});
      },"recall-option");
      answers.append(button);
    }
    card.append(answers);
  }
  draw();
}

function briefing(body) {
  const state=viewState.latest;
  const now=new Date();
  const start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-6);
  const week=allMemories.filter(note=>note.date>=imprintDate(start) &&
    note.date<=imprintDate(now) && !note.standalone);
  const feed=snapshot.live ? readingQueue() : week.length ? week : allMemories.filter(n=>!n.standalone).slice(0,10);
  if (!feed.length) { viewControls("latest",body); return; }
  const isRead=n=>Boolean(triage[briefingKey(n)]);
  const saved=feed.findIndex(n=>n.id===(state.reading || triage.resume) && !isRead(n));
  let index=saved>=0 ? saved : Math.max(0,feed.findIndex(n=>!isRead(n)));
  const jump=i=>{
    index=(i+feed.length)%feed.length;
    state.reading=feed[index].id;
    saveTriage("resume",state.reading);
    draw();
    if (snapshot.live) {
      updateBriefEntry();
      body.querySelector(".story h3")?.focus({preventScroll:true});
    }
    body.scrollTop=0;
  };
  function draw() {
    const note=feed[index];
    const done=feed.filter(isRead).length;
    const complete=done===feed.length;
    if (snapshot.live) {
      renderReadingCard(body,feed,index,isRead,done,jump,draw);
      return;
    }
    const intro=element("div","brief-intro");
    const ring=element("div","brief-ring");
    ring.style.setProperty("--read",360*done/feed.length+"deg");
    ring.append(element("span","",complete?"✓":done+"/"+feed.length));
    const label=element("div");
    label.append(element("strong","",complete?"You’re caught up":week.length?"This week":"Recent highlights"),
      element("p","",complete?"All updates reviewed":quantity(feed.length-done,"update")+" left · "+quantity(new Set(feed.map(n=>n.topic)).size,"topic")));
    intro.append(ring,label);
    const questions=feed.filter(entry=>entry.recall);
    if (questions.length) {
      const recall=actionButton("Quick recall",()=>quickRecall(body,questions,draw),"recall-start");
      recall.prepend(AtlasArt.icon("spark"));
      intro.append(recall);
    }
    const story=element("article","story");
    story.dataset.topic=note.topic;
    const top=element("div","story-top");
    const subject=element("div","story-subject");
    subject.append(element("span","",topicLabel(note.topic)),element("small","",activityDate(note.date)));
    const art=AtlasArt.artwork({glyph:snapshot.archive.icons?.[note.topic] || "book"});
    top.append(subject,art);
    const headline=element("h3","",note.headline || note.title);
    const preview=element("p","story-copy",note.brief || note.summary);
    const source=actionButton("Read source",()=>openPanelNote(note),"story-source");
    source.prepend(AtlasArt.icon("document"));
    story.append(top,headline,preview,source);
    const main=element("div","story-actions");
    const next=actionButton(isRead(note)?"Mark unread":"Got it",()=>{
      const unmark=isRead(note);
      saveTriage(briefingKey(note),unmark?null:true);
      const remaining=feed.findIndex((n,i)=>i>index&&!isRead(n));
      const first=feed.findIndex(n=>!isRead(n));
      jump(unmark || first<0 ? index : remaining>=0 ? remaining : first);
    },"story-done");
    next.prepend(AtlasArt.icon(isRead(note)?"back":"check"));
    const previous=control("back","Previous update",()=>jump(index-1),"story-step");
    const forward=control("arrow","Next update",()=>jump(index+1),"story-step");
    main.append(next,previous,element("span","story-count",(index+1)+" / "+feed.length),forward);
    story.append(main);
    const queue=element("div","brief-queue");
    const title=element("h3","",complete?"Reviewed":"Up next");
    queue.append(title);
    const others=[...feed.slice(index+1),...feed.slice(0,index)].sort((a,b)=>Number(isRead(a))-Number(isRead(b)));
    let reviewed=complete;
    for (const other of others) {
      if (isRead(other) && !reviewed) {
        reviewed=true;
        if (queue.childElementCount===1) title.textContent="Reviewed";
        else queue.append(element("h3","","Reviewed"));
      }
      const row=actionButton("",()=>jump(feed.indexOf(other)),"brief-row");
      const icon=element("span","brief-bullet");
      if (isRead(other)) icon.append(AtlasArt.icon("check"));
      const copy=element("span");
      copy.append(element("strong","",other.headline || other.title),
        element("small","",topicLabel(other.topic)+" · "+activityDate(other.date)));
      row.append(icon,copy,AtlasArt.icon("chevron"));
      queue.append(row);
    }
    body.replaceChildren(intro,story,queue);
  }
  draw();
}
// Retrieval practice uses exact titles and source summaries. No guessed facts.
function recallRound(feed) {
  return feed.flatMap((note,index)=>{
    if(note.recall) return [note];
    const excerpt=note.brief || note.summary;
    if(!excerpt || !note.title) return [];
    const others=[...new Set(feed.map(n=>n.title).filter(t=>t && t!==note.title))].slice(0,2);
    if(!others.length)return [];
    others.splice((index+1)%(others.length+1),0,note.title);
    return [{...note, brief:excerpt, recall:{answer:note.title,choices:others,
      question:"Which note is this from?",excerpt}}];
  });
}

function renderReadingCard(body,feed,index,isRead,done,jump,draw) {
  const note=feed[index];
  const complete=done===feed.length;
  const track=element("div","reading-track");
  track.setAttribute("aria-label",done+" of "+feed.length+" updates read");
  track.role="group";
  for(const [i,entry] of feed.entries()) {
    const step=actionButton("",()=>jump(i));
    step.setAttribute("aria-label","Update "+(i+1)+" · "+entry.title+(isRead(entry)?" · Read":""));
    step.setAttribute("aria-current",String(i===index));
    step.classList.toggle("read",isRead(entry));
    track.append(step);
  }
  const story=element("article","reading-card story");
  const top=element("div","story-top");
  const meta=element("div","story-subject");
  meta.append(element("span","",topicLabel(note.topic)),element("small","",activityDate(note.date)));
  const info=element("span","story-count",(index+1)+" of "+feed.length);
  top.append(AtlasArt.topicArt(note.topic),meta,info);
  const title=element("h3","",note.headline||note.title);
  title.tabIndex=-1;
  const text=note.brief||note.summary;
  story.append(track,top,title);
  if(text)story.append(element("p","story-copy",text));
  const decision=note.decisions.find(value=>value.trim() && !/^no (key |explicit |firm )?decisions?\b/i.test(value) && !text?.includes(value));
  if (decision) {
    const detail=element("details","reading-decision");
    const label=element("summary","","Decision");
    label.prepend(AtlasArt.icon("check"));
    label.append(AtlasArt.icon("down"));
    detail.append(label,element("p","",decision));
    story.append(detail);
  }
  const tasks=linkedTasks(note);
  if (tasks.length) {
    const detail=element("details","reading-decision reading-tasks");
    const review=tasks.every(item=>item.status==="needs_review");
    const label=element("summary","",review ? quantity(tasks.length,"suggestion")+" to review" : quantity(tasks.length,"linked task"));
    label.prepend(AtlasArt.icon(review?"spark":"task"));
    label.append(AtlasArt.icon("down"));
    detail.append(label,...tasks.map(sourceTask));
    story.append(detail);
  }
  const source=actionButton("Read note",()=>openPanelNote(note),"story-source");
  source.append(AtlasArt.icon("arrow"));
  const read=isRead(note);
  const mark=actionButton(read?"Mark unread":"Mark read",()=>{
    saveTriage(briefingKey(note),read ? null : true);
    const next=feed.findIndex((n,i)=>i>index&&!isRead(n));
    const first=feed.findIndex(n=>!isRead(n));
    jump(read || first<0 ? index : next>=0 ? next : first);
  },"story-done");
  mark.prepend(AtlasArt.icon(read?"back":"check"));
  const actions=element("div","story-actions");
  actions.append(mark,source);
  if(feed.length>1)actions.append(control("back","Previous update",()=>jump(index-1),"story-step"),
    control("arrow","Next update",()=>jump(index+1),"story-step"));
  story.append(actions);
  const queue=element("section","brief-queue");
  const progress=element("div","queue-head");
  progress.append(element("h3","",complete?"Reviewed":"In this briefing"),element("span","",done+" of "+feed.length+" read"));
  queue.append(progress);
  for(const [i,entry] of feed.entries()) {
    if(i===index) continue;
    const row=actionButton("",()=>jump(i),"brief-row");
    const copy=element("span","row-copy");
    copy.append(element("strong","",entry.headline||entry.title),element("small","",topicLabel(entry.topic)+" · "+activityDate(entry.date)));
    row.append(AtlasArt.topicArt(entry.topic),copy,AtlasArt.icon(isRead(entry)?"check":"chevron"));
    if(isRead(entry))row.classList.add("reviewed");
    queue.append(row);
  }
  const questions=recallRound(feed);
  const recap=element("div","recap");
  const message=element("div");
  message.append(element("strong","",complete?"You’re caught up":"Quick recall"),
    element("small","",complete?"You read every note in this briefing.":quantity(questions.length,"question")+" from these notes"));
  if(questions.length || complete) recap.append(AtlasArt.miniature(complete?"reward":"compass"),message);
  if(questions.length)recap.append(actionButton(complete?"Quick recall":"Start",()=>quickRecall(body,questions,draw),"light-action"));
  if(complete)body.replaceChildren(recap,story,queue);
  else body.replaceChildren(story,queue,recap);
}

function renderLatest(body) {
  const head=$("imprint-panel-description");
  const tabs=element("span","brief-tabs");
  const tools=element("div","brief-content");
  body.replaceChildren(tabs,tools);
  function choose(mode) {
    viewState.latest.mode=mode;
    for (const button of tabs.children) button.setAttribute("aria-pressed",String(button.dataset.mode===mode));
    tools.classList.toggle("briefing",mode==="brief");
    tools.scrollTop=0;
    if (mode==="brief") {
      head.textContent="";
      briefing(tools);
    } else {
      if(snapshot.live && !viewState.latest.filter) viewState.latest.filter="all";
      viewControls("latest",tools);
    }
  }
  for(const [key,text] of [["brief","Briefing"],["feed",snapshot.live?"All notes":"All updates"]]) {
    const tab=actionButton(text,()=>choose(key));
    tab.dataset.mode=key;
    tabs.append(tab);
  }
  choose(viewState.latest.mode || "brief");
}

function hideImprintView(restoreFocus = false) {
  const button = $("imprint-rail").querySelector('[data-view][aria-pressed="true"]');
  button?.setAttribute("aria-pressed", "false");
  $("imprint-rail").querySelector('[data-view="map"]').setAttribute("aria-pressed","true");
  $("workspace").classList.remove("activity-open");
  imprintView = "";
  if (snapshot.live) live.indicator();
  $("imprint-panel").hidden = true;
  $("record").classList.remove("show-imprint");
  $("record").setAttribute("aria-label", "Selected evidence");
  setRecordVisible(false);
  if (restoreFocus) (button || document.querySelector(".sync-chip"))?.focus({preventScroll:true});
}

function showImprintView(view) {
  if (imprintView === view) {
    hideImprintView();
    return;
  }
  closeGuide();
  $("workspace").classList.add("activity-open");
  imprintView = view;
  if (snapshot.live) live.indicator();
  for (const button of $("imprint-rail").querySelectorAll("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  const {name, description} = imprintViews[view];
  $("imprint-panel-title").textContent = name;
  $("imprint-panel-description").textContent = snapshot.live ? "" : description || "";
  $("record").setAttribute("aria-label", name);
  const body = $("imprint-panel-body");
  $("imprint-panel").dataset.view=view;
  if (snapshot.live && ["capture","todos","sync"].includes(view)) renderLive(view,body);
  else if (view==="latest") renderLatest(body);
  else viewControls(view,body);
  $("record").classList.add("show-imprint");
  $("imprint-panel").hidden = false;
  setRecordVisible(true);
  body.scrollTop = 0;
  if (snapshot.live) {
    if (view==="capture") body.querySelector("textarea")?.focus({preventScroll:true});
    else if (matchMedia("(max-width:850px)").matches || $("imprint-rail").matches(":focus-within") && $("imprint-rail").querySelector(":focus-visible")) $("imprint-panel-close").focus({preventScroll:true});
  }
}

if (snapshot.product === "imprint") {
  document.title = `Imprint · ${snapshot.archive?.name || "Memory map"}`;
  document.querySelector(".wordmark").textContent = "Imprint";
  if (!snapshot.live) document.querySelector(".brand-mark use").setAttribute("href", "#art-imprint");
  $("guide-heading").textContent = "Library";
  if (!snapshot.live) $("guide-toggle").lastChild.textContent = "Library";
  $("guide-scrim").setAttribute("aria-label", "Close library");
  document.querySelector("#coverage summary").textContent = "Library coverage";
  document.querySelector(".exploration strong").textContent = "Memories explored";
  document.querySelector('[data-library="memories"]').firstChild.textContent = "Saved notes ";
  document.querySelector('label[for="area"]').textContent = "Explore by topic";
  if (!snapshot.live) $("search").placeholder = "Search people, topics, notes";
  $("search").setAttribute("aria-label", $("search").placeholder);
  if ($("area").options.length) $("area").options[0].textContent = `All notes · ${allMemories.length}`;
  $("workspace").classList.add("imprint-workspace");
  $("imprint-panel-close").onclick = () => hideImprintView(true);
  const views = snapshot.live ? {
    ...imprintViews, latest:{name:"Latest",icon:"latest"}, todos:{name:"To-dos",icon:"task"},
    capture:{name:"Capture",icon:"plus"}
  } : imprintViews;
  Object.assign(imprintViews,views);
  imprintViews.sync = {name:"Memory sync"};
  for (const [view, {name, icon}] of Object.entries(views)) {
    if (view==="capture" && (snapshot.live.read_only || !snapshot.capture?.length)) continue;
    const button = actionButton("", () => showImprintView(view));
    button.dataset.view = view;
    button.title = name;
    button.setAttribute("aria-label", name);
    button.setAttribute("aria-controls", "imprint-panel");
    button.append(AtlasArt.icon(icon==="plus" ? "create" : icon), element("span","dock-label",name));
    $("imprint-rail").append(button);
  }
  const mapTab=actionButton("",()=>{
    closeGuide();
    hideImprintView();
    if (snapshot.live) { showOverview(); return; }
    if ($("overview") && !$("overview").hidden) {
      leaveOverview();
      requestAnimationFrame(()=>atlas.fit());
    }
  });
  mapTab.append(AtlasArt.icon("map"),element("span","dock-label","Map"));
  mapTab.setAttribute("aria-label","Map");
  mapTab.dataset.view="map";
  $("imprint-rail").append(mapTab);
  mapTab.title="Map";
  const extras=document.querySelector(".archive-nav");
  if (extras) {
    const icons=["book","calendar","compass"];
    for (const [index,button] of [...extras.children].entries()) {
      button.className="dock-extra";
      button.title=button.textContent;
      button.setAttribute("aria-label", button.title);
      button.replaceChildren(AtlasArt.icon(snapshot.live?button.dataset.tool==="timeline"?"timeline":"compass":icons[index]),
        element("span","dock-label",button.title));
      $("imprint-rail").append(button);
    }
    extras.remove();
  }
  $("imprint-rail").hidden = false;
  if (snapshot.live) {
    const rail=$("imprint-rail");
    rail.prepend(mapTab);
    rail.querySelector('[data-view="map"]').setAttribute("aria-pressed","true");
    const capture=rail.querySelector('[data-view="capture"]');
    if (capture) rail.append(capture);
    for(const b of rail.children) b.removeAttribute("title");
  } else showImprintView("latest");
}
