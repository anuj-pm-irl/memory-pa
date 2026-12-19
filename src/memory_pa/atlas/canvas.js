// Live overview. Threads here show containment. The Connections map uses source evidence.
let topicCanvas;
function brandMark() {
  return $("imprint-mark").content.firstElementChild.cloneNode(true);
}
function openConnections(topic = "") {
  if (imprintView) hideImprintView();
  closeGuide();
  if (topic !== area) loadArea(topic);
  else leaveOverview();
  closeRecord();
  refreshMapControls();
  const hub = [...nodes].sort((a,b) => b.trails.length - a.trails.length)[0];
  if (hub?.trails.length && nodes.length>5) atlas.arrange(hub,0);
  else atlas.fit();
  $("map").focus({preventScroll:true});
}
function refreshMapControls() {
  if (!$("canvas-switch")) return;
  const topics = !$("overview")?.hidden;
  $("all-links").setAttribute("aria-pressed",String(!topics));
  $("home-topics").setAttribute("aria-pressed",String(topics));
  const stamp = $("map").querySelector(".map-stamp");
  const count = $("map-count");
  if (area) {
    const back = actionButton(topicLabel(area),showOverview,"area-home");
    back.prepend(AtlasArt.icon("back"));
    back.title = "Back to all topics";
    const read=actionButton(quantity(memories.length,"note"),()=>{
      Object.assign(viewState.latest,{topic:area,filter:"all",search:"",scroll:0,mode:"feed"});
      if(imprintView==="latest") renderLatest($("imprint-panel-body"));
      else showImprintView("latest");
    },"topic-notes");
    read.prepend(AtlasArt.icon("document"));
    stamp.replaceChildren(back,read,count);
  } else stamp.replaceChildren(count);
  updateCanvasMode();
}
function updateCanvasMode() {
  if (!snapshot.live || !$("overview")) return;
  // At phone widths, focus stays in the full-width sheet until it's closed.
  const covered = !$("record").hidden && matchMedia("(max-width: 850px)").matches;
  for (const id of ["overview","map","imprint-rail","canvas-switch","catch-up"]) {
    if ($(id)) $(id).inert = covered;
  }
  document.querySelector(".topbar").inert = covered;
}
function mountCanvas(nav, home, timeline, explore) {
  document.querySelector(".brand-mark").replaceWith(brandMark());
  const brand = document.querySelector(".brand-lockup");
  const start = actionButton("",showOverview,"brand-home");
  start.setAttribute("aria-label","Imprint home");
  start.append(brand.querySelector("svg"),brand.querySelector(".wordmark"));
  brand.prepend(start);
  document.querySelector(".header-tools").append(document.querySelector(".product"));
  const search = $("guide-toggle");
  search.replaceChildren(AtlasArt.icon("search"),element("span","","Search your memory"),
    element("kbd","",navigator.platform.includes("Mac")?"⌘ K":"Ctrl K"));
  search.setAttribute("aria-label","Search your memory");
  search.setAttribute("aria-controls","finder");
  search.setAttribute("aria-haspopup","dialog");
  document.querySelector(".topbar").insertBefore(search,document.querySelector(".header-tools"));
  const controls = element("div","canvas-switch glass");
  controls.id = "canvas-switch";
  controls.setAttribute("role","group");
  controls.setAttribute("aria-label","Map view");
  home.prepend(AtlasArt.icon("layers"));
  const links = actionButton("Connections",()=>openConnections(),"atlas-nav");
  links.id = "all-links";
  links.prepend(AtlasArt.icon("network"));
  controls.append(home,links);
  $("workspace").append(controls);
  $("map").setAttribute("aria-label","Connections map");
  timeline.dataset.tool = "timeline";
  explore.dataset.tool = "discover";
  nav.append(timeline,explore);
  mountFinder();
  matchMedia("(max-width: 850px)").addEventListener("change",updateCanvasMode);
}
function mapThreads(parent) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("aria-hidden","true");
  svg.classList.add("topic-threads");
  parent.append(svg);
  return function thread(cls) {
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("class",cls);
    svg.append(path);
    return path;
  };
}
function joinThread(path, a, b, bend) {
  const dx=b.x-a.x, dy=b.y-a.y;
  path.setAttribute("d", "M"+a.x+","+a.y+" C"+[a.x+dx*.35-dy*bend,a.y+dy*.35+dx*bend,
    a.x+dx*.66-dy*bend,b.y-dy*.34+dx*bend,b.x,b.y].join(" "));
}
// Space the largest topics around the hub. Additional rings stay available by zooming and panning.
function topicPlacements(count, narrow) {
  const result = [];
  for (let ring=0; result.length<count; ring++) {
    const size = Math.min(count-result.length, 9 + ring*6);
    const angle = i => ((size===1 ? 0 : size===2 ? 0 : -90) + (i+ring*.45)*360/size) * Math.PI/180;
    const points = Array.from({length:size},(_,i)=>({x:Math.cos(angle(i)), y:Math.sin(angle(i))}));
    if (size===9 && !ring) {
      points.splice(0,size,...(narrow ? [
        [-.8,-.79],[.8,-.79],[1,-.18],[-1,-.18],[-.98,.42],[.98,.42],[-.64,.97],[.64,.97],[0,-1.13],
      ] : [
        [-.72,-.73],[.55,-.81],[.96,-.15],[-.98,-.025],[.81,.60],[.21,.94],[-.43,.87],[-.08,-1],[-.91,.56],
      ]).map(([x,y])=>({x,y})));
    }
    for (const p of points) result.push({x:p.x*(ring+1), y:p.y*(ring+1)});
  }
  return result;
}
function buildTopicCanvas() {
  const previous = topicCanvas?.camera();
  topicCanvas?.dispose();
  $("overview")?.remove();
  const root = element("section","overview");
  root.id="overview";
  root.tabIndex=0;
  root.setAttribute("aria-label","Topics map. Drag or scroll to pan, pinch or use plus and minus to zoom.");
  const stage = element("div","topic-stage");
  const world = element("div","topic-world");
  const thread = mapThreads(world);
  stage.append(world);
  root.append(stage);
  $("map").before(root);
  const byTopic = new Map();
  for (const note of allMemories) {
    if (!byTopic.has(note.topic)) byTopic.set(note.topic,[]);
    byTopic.get(note.topic).push(note);
  }
  const topics = [...byTopic].sort((a,b)=>b[1].length-a[1].length);
  if (!topics.length) {
    const empty=element("div","new-map");
    empty.append(AtlasArt.miniature("book"),element("h1","","Your memory map"),
      element("p","",snapshot.live.read_only ? "Notes will appear here as they’re added to memory." :
        "Save a thought or a task to start exploring."));
    if (!snapshot.live.read_only && snapshot.capture?.length)
      empty.append(actionButton("Create a memory",()=>showImprintView("capture"),"solid-action"));
    root.append(empty);
  }
  const hub=actionButton("",()=>openConnections(),"topic-hub");
  hub.setAttribute("aria-label","Explore all connections in "+snapshot.archive.name);
  const mark=element("span","hub-mark");
  mark.append(brandMark());
  hub.append(mark,element("strong","",snapshot.archive.name),
    element("small","",quantity(allMemories.length,"note")+" · "+quantity(topics.length,"topic")));
  if (topics.length) world.append(hub);
  const pointers = new Map();
  const paths=[];
  const preview=element("aside","topic-peek glass");
  preview.hidden=true;
  preview.role="tooltip";
  preview.id="topic-peek";
  root.append(preview);
  let timer;
  function hidePreview() {
    clearTimeout(timer);
    preview.hidden=true;
    world.querySelector("[aria-describedby]")?.removeAttribute("aria-describedby");
    world.querySelector(".lit")?.classList.remove("lit");
    world.classList.remove("looking");
    for (const path of paths) path.classList.remove("lit");
  }
  function showPreview(node,path,topic,notes) {
    if (pointers.size) return;
    hidePreview();
    path.classList.add("lit");
    node.classList.add("lit");
    world.classList.add("looking");
    timer = setTimeout(()=>{
      const recent=notes[0];
      preview.replaceChildren(element("small","","Latest in "+topicLabel(topic)),
        element("strong","",recent.headline || recent.title),
        element("span","",dateLabel(recent.date)+" · "+quantity(notes.length,"note")));
      node.setAttribute("aria-describedby",preview.id);
      preview.hidden=false;
      const r=node.getBoundingClientRect(), box=root.getBoundingClientRect();
      const left=Math.min(box.width-preview.offsetWidth-12, (r.left+r.right)/2-box.left-preview.offsetWidth/2);
      const top=r.top-box.top-preview.offsetHeight-14;
      preview.style.left=Math.max(12,left)+"px";
      preview.style.top=(top>4 ? top : Math.min(box.height-preview.offsetHeight-8,r.bottom-box.top+13))+"px";
    },340);
  }
  const pins = topics.map(([topic,notes],i)=>{
    const path=thread("topic-thread");
    paths.push(path);
    const pin=actionButton("",()=>openConnections(topic),"island");
    const art=AtlasArt.topicArt(topic);
    pin.dataset.topic=topic;
    pin.dataset.size=i<3 ? "large" : i<6 ? "mid" : "small";
    pin.append(art,element("strong","",topicLabel(topic)),element("small","",quantity(notes.length,"note")));
    pin.title="";
    pin.onpointerenter=e=>{if (e.pointerType==="mouse") showPreview(pin,path,topic,notes);};
    pin.onpointerleave=hidePreview;
    pin.onfocus=()=>{if (pin.matches(":focus-visible")) showPreview(pin,path,topic,notes);};
    pin.onblur=hidePreview;
    world.append(pin);
    return {topic,pin,path};
  });
  // Shortcuts are attached only to a topic containing an actual source mention.
  const featured=[];
  for (const id of snapshot.archive.featured || []) {
    const entry=snapshot.entities.find(e=>e.id===id);
    if (!entry) continue;
    const counts=new Map();
    for (const m of entry.mentions) {
      const t=notesById.get(m.source_id)?.topic;
      if (t) counts.set(t,(counts.get(t)||0)+1);
    }
    const topic=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];
    const index=pins.findIndex(p=>p.topic===topic);
    if (index===-1) continue;
    const pin=actionButton("",()=>{
      if (area) loadArea("",id);
      const current=entities.find(e=>e.id===id);
      if (!current) return;
      selectEntity(current);
      changeRecordTab("links");
      if (current.trails.length) atlas.arrange(current);
    },"quick-node");
    const name=entry.groupedReference || entry.name.replace(/\s*\(\d{4}-\d{2}-\d{2}[^)]*\)\s*$/,"");
    pin.append(element("i"),element("span","",name));
    pin.title = entry.name+" · Mentioned in "+topicLabel(topic);
    const path=thread("branch-thread");
    world.append(pin);
    featured.push({index,pin,path});
  }
  const tools=element("div","map-tools");
  tools.role="group";
  tools.setAttribute("aria-label","Topic map controls");
  const label=element("span","zoom");
  for(const [caption,text,ratio] of [["Zoom out","−",.8],["Zoom in","+",1.25]]) {
    const button=actionButton(text,()=>zoom(ratio));
    button.title=caption;
    button.setAttribute("aria-label",caption);
    tools.append(button);
    if(ratio<1)tools.append(label);
  }
  tools.append(element("b"),control("fit","Fit topics",()=>fit(),""));
  if(pins.length)root.append(tools);
  let dx=0,dy=0,scale=1,radiusX=0,radiusY=0,outer=1;
  const camera=()=>({dx,dy,scale});
  function paint() {
    const boundX=radiusX*outer*scale+stage.clientWidth*.24;
    const boundY=radiusY*outer*scale+stage.clientHeight*.24;
    dx=Math.min(boundX, Math.max(-boundX,dx));
    dy=Math.min(boundY, Math.max(-boundY,dy));
    world.style.transform="translate("+dx+"px,"+dy+"px) scale("+scale+")";
    root.style.backgroundPosition=dx+"px "+dy+"px";
    root.style.backgroundSize=Math.max(13,23*scale)+"px "+Math.max(13,23*scale)+"px";
    label.textContent=Math.round(scale*100)+"%";
    root.classList.toggle("far",scale<.72);
  }
  function fit() {
    hidePreview();
    dx=dy=0;
    scale=Math.min(1,stage.clientWidth/(2*outer*radiusX+140),stage.clientHeight/(2*outer*radiusY+116));
    paint();
  }
  function zoom(factor,x=stage.clientWidth/2,y=stage.clientHeight/2) {
    hidePreview();
    const next=Math.min(2.6,Math.max(Math.min(.5,.72/outer),scale*factor));
    dx+=(x-stage.clientWidth/2-dx)*(1-next/scale);
    dy+=(y-stage.clientHeight/2-dy)*(1-next/scale);
    scale=next;
    paint();
  }
  function layout() {
    const w=stage.clientWidth,h=stage.clientHeight;
    if (!w || !h) return;
    hidePreview();
    const narrow=w<590 || h>w*1.1;
    root.classList.toggle("narrow",narrow);
    const compact=w<815 || h<495;
    root.classList.toggle("compact",compact);
    const margin=narrow ? Math.max(48,Math.min(78,w*.16)) : compact ? 81 : 130;
    radiusX=Math.min(548,Math.max(narrow?84:205,w*.5-margin));
    radiusY=Math.min(345,Math.max(93,narrow ? (h*.5-42)/1.13 : h*.5-(compact?72:87)));
    stage.style.setProperty("--field-width", w+"px");
    stage.style.setProperty("--field-height", h+"px");
    const points=topicPlacements(pins.length,narrow);
    if (!narrow && points.length>=9 && h<490) {
      points[3].y=-.105;
      points[8]={x:-.84,y:.62};
    }
    outer=Math.max(1,...points.map(p=>Math.max(Math.abs(p.x),Math.abs(p.y))));
    const place = (pin,p)=>{
      pin.style.left=p.x+"px";
      pin.style.top=p.y+"px";
    };
    const source={x:0,y:0};
    const occupied=[];
    for(const [i,{pin,path}] of pins.entries()) {
      const point=points[i];
      point.x*=radiusX;
      point.y*=radiusY;
      place(pin,point);
      occupied.push({x:point.x,y:point.y+16});
      joinThread(path,source,point,(point.x>0?1:-1)*.058);
    }
    for(const {pin,index,path} of featured) {
      const from=points[index];
      const angle=Math.atan2(from.y,from.x);
      let chosen;
      if (!compact && w>980 && pins.length<=12) {
        for(const delta of [-.7,.7,-1.55,1.55,0,2.2,-2.2]) {
          const x=from.x+Math.cos(angle+delta)*144, y=from.y+Math.sin(angle+delta)*103;
          if (Math.abs(x)>w/2-77 || Math.abs(y)>h/2-28 || Math.hypot(x,y)<163) continue;
          if (occupied.some(p=>Math.abs(p.x-x)<150 && Math.abs(p.y-y)<88)) continue;
          chosen={x,y}; break;
        }
      }
      pin.hidden=!chosen;
      path.style.display=chosen ? "" : "none";
      if (chosen) {
        occupied.push(chosen);
        place(pin,chosen);
        joinThread(path,from,chosen,.08);
      }
    }
    paint();
  }
  if(previous) ({dx,dy,scale}=previous);
  const resize = new ResizeObserver(layout);
  resize.observe(stage);
  bindCamera(root,pointers,(x,y)=>{dx+=x;dy+=y;paint();},zoom,hidePreview);
  topicCanvas={camera,fit,dispose:()=>{hidePreview();resize.disconnect();}};
  layout();
  refreshMapControls();
}

// Search the full projection without changing the visible map or its camera as the user types.
let finderScope = "all";
function mountFinder() {
  const dialog=element("dialog","finder");
  dialog.id="finder";
  dialog.setAttribute("aria-label","Search your memory");
  const head=element("div","finder-head");
  const search=$("search");
  search.placeholder="Search names, facts, notes and tasks";
  search.setAttribute("aria-label",search.placeholder);
  search.setAttribute("aria-controls","library-list");
  head.append(AtlasArt.icon("search"),search,control("close","Close search",()=>dialog.close()));
  const scopes=element("div","feed-filters finder-filters");
  scopes.role="group";
  scopes.setAttribute("aria-label","Search within");
  for (const [key,label] of Object.entries({all:"All",entities:"Names",notes:"Notes",tasks:"Tasks"})) {
    const button=actionButton(label,()=>{
      finderScope=key;
      drawFinder();
      search.focus({preventScroll:true});
    });
    button.dataset.scope=key;
    scopes.append(button);
  }
  const result=element("div","sr-only");
  result.role="status";
  result.id="result-count";
  dialog.append(head,scopes,result,$("library-list"));
  document.body.append(dialog);
  search.oninput=drawFinder;
  dialog.onclose=()=>{
    if (dialog.open) return;
    $("guide-toggle").setAttribute("aria-expanded","false");
    $("library-list").replaceChildren();
    search.value="";
  };
  dialog.addEventListener("click",e=>{
    if(e.target===dialog && !dialog.firstElementChild.contains(e.target)) dialog.close();
  });
  dialog.onkeydown=e=>{
    if(e.key==="Escape") {
      e.preventDefault();
      e.stopPropagation();
      dialog.close();
      return;
    }
    const buttons=[...$("library-list").querySelectorAll(".activity-row")];
    if (!buttons.length) return;
    const index=buttons.indexOf(document.activeElement);
    if (e.key==="Enter" && document.activeElement===search) {
      e.preventDefault();
      buttons[0].click();
    } else if (["ArrowUp","ArrowDown"].includes(e.key)) {
      e.preventDefault();
      const next=index+(e.key==="ArrowDown"?1:-1);
      if(next<0)search.focus();
      else buttons[Math.min(next,buttons.length-1)].focus();
    }
  };
}
function openFinder() {
  if ($("finder").open) return;
  $("finder").showModal();
  $("guide-toggle").setAttribute("aria-expanded","true");
  finderScope="all";
  $("search").value="";
  drawFinder();
  $("search").focus({preventScroll:true});
}
function drawFinder() {
  const query=$("search").value.trim().toLowerCase();
  const index=searchIndex();
  const q=MemorySearch.terms(index,query);
  const list=$("library-list");
  list.replaceChildren();
  list.scrollTop=0;
  for(const tab of $("finder").querySelectorAll("[data-scope]"))
    tab.setAttribute("aria-pressed",String(tab.dataset.scope===finderScope));
  const inScope=type=>finderScope===type || finderScope==="all";
  const match=value=>value?.toLocaleLowerCase().includes(query);
  let count=0;
  function group(key,label,rows,limit,append) {
    if(!rows.length) return;
    const shown=finderScope==="all" ? rows.slice(0,limit) : rows;
    const head=element("h3","finder-label",label);
    if (rows.length>shown.length) head.append(actionButton("See all "+rows.length,()=>{
      finderScope=key;
      drawFinder();
      $("search").focus();
    },"text-button"));
    list.append(head);
    count+=rows.length;
    for(const item of shown) append(item);
  }
  function row(title,detail,icon,action,term=query) {
    const line=activityRow(title,"",detail,()=>{
      $("finder").close();
      action();
    });
    if(term) {
      markMatch(line.querySelector("strong"),title,term);
      if(detail) markMatch(line.querySelector(".activity-preview"),detail,term);
    }
    const badge=element("span","finder-art");
    badge.append(icon);
    line.prepend(badge);
    list.append(line);
  }
  let named=0;
  if ((query || finderScope==="entities") && inScope("entities")) {
    const results=[];
    for (const item of index.entities) {
      const rank=MemorySearch.nameRank(item.names,q);
      if (Number.isFinite(rank)) results.push({...item,rank});
    }
    results.sort((a,b)=>a.rank-b.rank||Number(b.node.kind==="person")-Number(a.node.kind==="person")||
      a.node.name.localeCompare(b.node.name));
    named=results.length;
    group("entities","Names",results,4,({node,notes})=>{
      const art={...node,entries:[]};
      AtlasArt.decorate(art,snapshot.demo);
      const detail=[node.reference_label||capital(node.kind),quantity(notes.length,"note"),
        node.groupedReference?"Identity under review":""].filter(Boolean).join(" · ");
      row(node.groupedReference||node.name,detail,AtlasArt.artwork(art),()=>{
        if (area) loadArea("",node.id);
        const target=entities.find(e=>e.id===node.id);
        if (!target) return;
        selectEntity(target,{query,keyboard:true});
        if(target.trails.length) atlas.arrange(target);
      });
    });
    if (query) {
      const topics=snapshot.topics.filter(t=>match(topicLabel(t))||match(t));
      group("entities","Topics",topics,3,t=>row(topicLabel(t),"Explore topic",AtlasArt.topicArt(t),()=>openConnections(t)));
    }
  }
  const taskHits=inScope("tasks") ? snapshot.items.filter(item=>query ?
    [item.title,item.owner].some(match) : finderScope==="tasks"||item.status==="open") : [];
  if (inScope("notes") || (query && finderScope==="entities")) {
    let notes=MemorySearch.passages(index,q,allMemories);
    let label=query?(finderScope==="entities"?"Mentions in notes":"Notes"):"Recent notes";
    if (query && !notes.length && !named && !taskHits.length && !count) {
      notes=MemorySearch.partialTitles(index,q,allMemories);
      label="Only part of the name matches";
    }
    group("notes",label,notes,query?4:5,({note,hit})=>{
      const detail=hit.value && hit.label!=="Title" ? hit.label+" · "+MemorySearch.excerpt(hit,query) :
        topicLabel(note.topic)+" · "+dateLabel(note.date);
      const term=hit.term||query;
      row(query?note.title:note.headline||note.title,detail,AtlasArt.topicArt(note.topic),()=>{
        if(area && area!==note.topic) loadArea("");
        openMemory(notesById.get(note.id),hit.view,term);
      },term);
    });
  }
  if (inScope("tasks")) {
    const tasks=taskHits;
    group("tasks",query||finderScope==="tasks"?"Tasks":"Open tasks",tasks,3,item=>row(item.title,
      topicLabel(item.topic)+" · "+capital(item.status.replaceAll("_"," ")),AtlasArt.icon("task"),()=>live.openTask(item)));
  }
  if (!count) {
    const empty=element("div","empty",query?"No results. Try a shorter name or a different word.":"Nothing here yet.");
    if (query && finderScope!=="tasks") showSearchCoverage(empty);
    list.append(empty);
  }
  $("result-count").textContent=quantity(count,"result");
}

function readingQueue() {
  const pool=allMemories.filter(n=>!n.standalone);
  const start=new Date();
  start.setDate(start.getDate()-6);
  const week=pool.filter(note=>note.date>=imprintDate(start)&&note.date<=imprintDate(new Date()));
  return (week.length ? week : pool).slice(0,5);
}
function updateBriefEntry() {
  $("catch-up")?.remove();
  const queue=readingQueue();
  const remaining=queue.filter(note=>!triage[briefingKey(note)]);
  const docs=$("imprint-rail").querySelector('[data-view="latest"]');
  docs.classList.toggle("unread",Boolean(remaining.length));
  const tasks=$("imprint-rail").querySelector('[data-view="todos"]');
  const open=snapshot.items.filter(task=>task.status==="open").length;
  tasks.dataset.total=open || "";
  tasks.querySelector(".dock-label").textContent=open ? "To-dos · "+open+" open" : "To-dos";
  if(!queue.length) { $("workspace").classList.remove("has-brief"); return; }
  $("workspace").classList.add("has-brief");
  const button=actionButton("",()=>{
    viewState.latest.mode="brief";
    showImprintView("latest");
  },"catch-up glass");
  button.id="catch-up";
  const ring=element("span","reading-ring");
  ring.style.setProperty("--read",(1-remaining.length/queue.length)*360+"deg");
  ring.append(AtlasArt.icon(remaining.length?"latest":"check"));
  button.append(ring,element("strong","",remaining.length?"Catch up":"Caught up"),
    element("span","",remaining.length?quantity(remaining.length,"update"):"View latest"),AtlasArt.icon("chevron"));
  $("workspace").append(button);
  updateCanvasMode();
}

// Page high-degree markers so labels and line targets keep their physical size.
function connectionLayout(map) {
  let offset=0,owner,visible=new Set(),size=0;
  const labels=new Map();
  const pager=element("div","orbit-pages glass");
  const status=element("span");
  status.role="status";
  const previous=control("back","Previous connections",()=>turn(-1));
  const next=control("arrow","More connections",()=>turn(1));
  pager.hidden=true;
  pager.append(previous,status,next);
  map.append(pager);
  function turn(step) {
    if(!owner)return;
    atlas.arrange(owner,offset+size*step);
    if(document.activeElement.disabled) (step>0 ? previous : next).focus();
  }
  function place(node,peers,positions,center,position) {
    map.classList.toggle("focused",Boolean(node));
    offset=position ?? (node===owner ? offset : 0);
    owner=node;
    pager.hidden=true;
    visible.clear();
    for(const label of labels.values())label.remove();
    labels.clear();
    if(!node) return;
    const w=map.clientWidth;
    const h=map.clientHeight;
    const phone=w<590, short=h<520;
    size=h<495 || (phone && h<562) ? 2 : phone || short ? 4 : w<850 || h<625 ? 6 : 8;
    offset=Math.max(0,Math.min(Math.floor(offset/size)*size,Math.floor((peers.length-1)/size)*size));
    // Keep people and projects reachable even when dozens of meetings share one hub.
    const ranked=[...node.trails].sort((a,b)=>Number(Boolean(b.records.length))-Number(Boolean(a.records.length)) ||
      b.notes.length-a.notes.length || newest(a.notes[0],b.notes[0]) ||
      counterpart(a,node).name.localeCompare(counterpart(b,node).name));
    const buckets=new Map();
    for (const link of ranked) {
      const peer=counterpart(link,node);
      if (!buckets.has(peer.kind)) buckets.set(peer.kind,[]);
      buckets.get(peer.kind).push(peer);
    }
    const kinds=["person","company","project","event","topic"];
    const groups=[...buckets].sort(([a],[b])=>kinds.indexOf(a)-kinds.indexOf(b));
    const order=[];
    for(let i=0;order.length<peers.length;i++) {
      for (const [,group] of groups) if (group[i]) order.push(group[i]);
    }
    const group=order.slice(offset,offset+size);
    pager.hidden=peers.length<=size;
    status.textContent=(offset+1)+"–"+(offset+group.length)+" of "+peers.length;
    previous.disabled=offset===0;
    next.disabled=offset+size>=peers.length;
    const rx=Math.min(424,Math.max(88,(w-(phone?59:0))*.5-(phone?60:121)));
    const ry=Math.min(284,Math.max(104,h*.5-(phone?167:159)));
    const points=group.map((peer,i)=>{
      if (group.length===1) return phone ? [0,-1.25] : [1.25,short ? 0 : -.78];
      if (phone && group.length===2)return [0,i===0?-1:1];
      if (group.length===2 && !short) return i===0 ? [.81,-.8] : [-.81,.8];
      if (phone && group.length===4)return [[-.76,-1],[.76,-1],[.76,1],[-.76,1]][i];
      const a=(group.length%2===0 && group.length!==8 ? 0 : -Math.PI/2) + 2*Math.PI*i/group.length;
      return [Math.cos(a),Math.sin(a)];
    });
    if(group.length===1) {
      center.x-=points[0][0]*rx*.5;
      center.y-=points[0][1]*ry*.5;
    }
    positions.set(node,center);
    visible.add(node);
    group.forEach((peer,index)=>{
      visible.add(peer);
      positions.set(peer,{x:center.x+rx*points[index][0], y:center.y+ry*points[index][1]});
    });
  }
  // A small neighborhood has room to label the evidence directly on each line.
  function describe(edge,a,b,select) {
    if(!owner || visible.size>4 || !visible.has(edge.a) || !visible.has(edge.b) ||
      (owner!==edge.a && owner!==edge.b) || Math.hypot(a.x-b.x,a.y-b.y)<205) return;
    const context=edge.records.some(record=>record.data?.participants?.some(p=>
      p.endpoint_id===counterpart(edge,owner).id && p.role==="context"));
    const label=actionButton(context?"Mentioned in context":linkLabel(edge),e=>select(edge,e.detail===0),"edge-label");
    label.setAttribute("aria-label",edge.a.name+" · "+label.textContent+" · "+edge.b.name);
    label.style.left=((a.x+b.x)/2-(b.y-a.y)*.049)+"px";
    label.style.top=((a.y+b.y)/2+(b.x-a.x)*.049)+"px";
    map.querySelector(".world").append(label);
    labels.set(edge,label);
  }
  function trace(edge) {
    for(const [trail,label] of labels)label.classList.toggle("traced",edge===trail);
  }
  return {place,visible,offset:()=>offset,describe,trace};
}
