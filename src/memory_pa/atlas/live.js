// Live controls only run in an authenticated, loopback Imprint session.
let live;
function renderLive(view, body) {
  live.draw(view, body);
}

if (snapshot.live && location.protocol === "http:") {
  if (location.hash) history.replaceState(null,"","/");
  live = (() => {
    const body = $("imprint-panel-body");
    const modes = {open:"Open", waiting:"Waiting", done:"Done", needs_review:"Review", cancelled:"Cancelled"};
    const tasks = {filter:"open", topic:"", query:"", selected:"", starred:false, scroll:0};
    const draft = {kind:snapshot.capture?.[0], topic:"", text:"", preferred:""};
    const destination=()=>[state.provider,snapshot.branch].filter(Boolean).join(" · ");
    const syncChip = actionButton("", () => showImprintView("sync"), "sync-chip");
    syncChip.setAttribute("aria-label", "Memory sync");
    document.querySelector(".header-tools").append(syncChip);

    const notices = element("div","live-notice");
    notices.role="status";
    notices.hidden=true;
    document.body.append(notices);
    let busy=false, fetching=null, timer, disconnected=false;
    let state=snapshot.live;
    const updates=imprintUpdates(post,announce,refresh);
    // The graph adds evidence pointers and groups reviewed references on its own copy.
    let source = JSON.parse($("data").textContent);
    $("data").textContent="";
    function applyDelta(delta) {
      const fresh={...source,...delta.properties};
      for (const [key,edit] of Object.entries(delta.changes)) {
        const byId=new Map(source[key].map(row=>[row.id,row]));
        for (const row of edit.updated) byId.set(row.id,row);
        fresh[key]=edit.order.map(id=>byId.get(id));
      }
      return fresh;
    }
    const confirm = element("dialog","edit-confirm");
    confirm.setAttribute("aria-labelledby","confirm-title");
    document.body.append(confirm);
    function announce(text, undo) {
      clearTimeout(timer);
      notices.replaceChildren(element("span","",text));
      if (undo) notices.append(actionButton("Undo", undo));
      notices.append(control("close","Dismiss",()=>{notices.hidden=true;}));
      notices.hidden=false;
      timer=setTimeout(()=>{notices.hidden=true;},undo?14000:8000);
    }
    function statusText() {
      if (disconnected) return "Disconnected";
      if (busy) return "Saving…";
      if (state.health==="offline") return "Offline";
      if (state.health==="blocked") return "Check store";
      if (state.pending.length) return state.pending.length+" pending";
      if (state.syncing) return "Syncing…";
      return state.health==="live" ? "Synced" : "Check sync";
    }
    function indicator() {
      updates.show(state.update);
      const text=statusText();
      if (syncChip.textContent!==text) syncChip.textContent=text;
      syncChip.classList.toggle("warn",disconnected||state.health!=="live"||!!state.pending.length);
      syncChip.setAttribute("aria-pressed",String(imprintView==="sync"));
      syncChip.title="Memory sync · "+statusText();
    }
    function choose(view) {
      if (view===imprintView) draw(view,body);
      else showImprintView(view);
    }
    function openList(filter) {
      Object.assign(tasks,{filter,topic:"",query:"",selected:"",starred:false,scroll:0});
      choose("todos");
    }
    function selectTopic(value, all, onChange) {
      const select=element("select","feed-topic");
      select.setAttribute("aria-label","Topic");
      if (all) select.add(new Option("All topics",""));
      for (const topic of snapshot.topics) select.add(new Option(topicLabel(topic),topic));
      select.value=value;
      select.onchange=()=>onChange(select.value);
      return select;
    }
    async function post(path, payload) {
      const res=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const data=await res.json();
      if (!res.ok) throw new Error(data.error || "Check your session and reconnect.");
      return data;
    }
    let savingPreference=Promise.resolve();
    function remember(key,value) {
      savingPreference=savingPreference.then(()=>post("/preference",{key,value}))
        .catch(()=>announce("Progress could not be saved on this device."));
    }
    function openTask(item) {
      $("reader").close();
      Object.assign(tasks,{filter:item.status,selected:item.id,query:"",topic:"",starred:false});
      choose("todos");
      const row=body.querySelector('[aria-expanded="true"]');
      row?.scrollIntoView({block:"center"});
      row?.focus({preventScroll:true});
    }
    function reviewPerson(note,name) {
      review({kind:"person",source:note.id,name},"Create a profile for "+name+"?");
    }
    function review(command, label) {
      if (busy || state.read_only) return;
      if (disconnected || !["live","offline"].includes(state.health)) {
        announce("Check the connection before editing.");
        return;
      }
      const queue=state.health==="offline";
      if (!queue && state.pending.length) {
        choose("sync");
        announce("Review pending edits before saving.");
        return;
      }
      const title=element("h2","",label);
      title.id="confirm-title";
      const task=snapshot.items.find(item=>item.id===command.id);
      const reference=command.kind==="person" && snapshot.notes.find(n=>n.id===command.source);
      const revision=state.revision;
      const actions=element("div","live-actions");
      const cancel=actionButton("Go back",()=>confirm.close(),"light-action");
      const save=actionButton(queue?"Queue edit":"Save to memory",async()=>{
        confirm.close();
        busy=true; indicator();
        try {
          const result=await post("/change",{revision,command:{...command,operation:crypto.randomUUID().replaceAll("-","")},queue});
          if (!task && !reference) draft.text="";
          busy=false;
          await refresh(true);
          if (result.result==="queued") {
            choose("sync"); announce("Queued on this device. Waiting for the store.");
          } else {
            if (reference) showPeopleFilter("recent",command.name);
            if (command.kind==="task") openList("open");
            if (command.kind==="note") {
              Object.assign(viewState.latest,{filter:"all",mode:"feed",search:"",topic:"",scroll:0});
              choose("latest");
            }
            const undo=task?()=>{
              const updated=snapshot.items.find(a=>a.id===task.id);
              if (state.revision!==result.revision||updated?.status!==command.state) {
                announce("Memory has changed. Review the task first."); return;
              }
              review({kind:"status",id:task.id,state:task.status},"Restore the previous status?");
            }:null;
            announce("Saved to memory",undo);
          }
        } catch (err) {
          busy=false;
          await refresh(true);
          announce(err instanceof TypeError?"Save unconfirmed. Check sync before retrying.":err.message);
        } finally { busy=false; indicator(); }
      },"solid-action");
      actions.append(cancel,save);
      const subject=element("p","edit-subject",reference?
        "Link this name only to “"+reference.title+"”. Other notes stay separate.":task?.title||command.text);
      const topic=task?.topic||reference?.topic||command.topic;
      const target=element("details","save-target");
      target.append(element("summary","",[snapshot.archive.name,topic && topicLabel(topic)].filter(Boolean).join(" · ")),
        element("small","",destination()));
      confirm.replaceChildren(title,subject,target);
      if (snapshot.environment) confirm.append(element("p","environment",snapshot.environment));
      if (queue) confirm.append(element("p","","Stored on this device. Imprint will send it on reconnect only if the revision still matches."));
      else if (!snapshot.environment) confirm.append(element("p","","The original source stays intact."));
      confirm.append(actions);
      confirm.showModal();
      cancel.focus();
    }
    function taskCard(item) {
      const box=element("article","live-task");
      const expanded=tasks.selected===item.id;
      box.dataset.status=item.status;
      let check;
      if (!state.read_only && !item.locked && ["open","waiting","done"].includes(item.status)) {
        const reopen=item.status==="done";
        check=control("check",reopen?"Reopen task":"Mark as done",()=>{
          review({kind:"status",id:item.id,state:reopen?"open":"done"},reopen?"Reopen this task?":"Mark as done?");
        },"task-check");
        check.setAttribute("aria-label",(reopen?"Reopen task":"Mark as done")+" · "+item.title);
      } else {
        check=element("span","task-kind");
        check.append(AtlasArt.icon(item.status==="needs_review"?"spark":item.status==="done"?"check":"document"));
      }
      const key="star:"+item.id;
      const title=actionButton("",()=>{
        tasks.selected=expanded?"":item.id;
        const next=taskCard(item);
        box.replaceWith(next);
        next.querySelector(".task-title").focus({preventScroll:true});
      },"task-title");
      title.setAttribute("aria-expanded",String(expanded));
      const meta=[topicLabel(item.topic),item.due?"Due "+dateLabel(item.due):dateLabel(item.date)];
      title.append(element("strong","",item.title.replace(/^Needs review:\s*/i,"")));
      if (item.owner) meta.push(item.owner);
      const detail=element("small","",meta.join(" · "));
      detail.append(AtlasArt.icon("down"));
      title.append(detail);
      const star=control("star",triage[key]?"Remove star":"Star task",()=>{
        saveTriage(key,!triage[key]);
        if (tasks.starred && !triage[key]) draw(imprintView,body);
        else {
          const replacement=taskCard(item);
          const focused=star.matches(":focus-visible");
          box.replaceWith(replacement);
          if (focused) replacement.querySelector(".task-favorite").focus({preventScroll:true});
        }
      },"task-favorite");
      star.setAttribute("aria-label",triage[key]?"Remove star":"Star task");
      star.setAttribute("aria-pressed",String(!!triage[key]));
      box.append(check,title,star);
      if (expanded) {
        if (item.matched_by==="exact") box.append(element("p","task-evidence","Matched to a unique action in the original note."));
        const actions=element("div","live-actions");
        if (item.locked) box.append(element("p","","Ambiguous evidence. Review this record in the source workspace."));
        else if (!state.read_only) {
          const choices=item.status==="needs_review"?[["open","Accept task"],["done","Already done"],["cancelled","Dismiss"]]:
            [["done","Done"],["open","Reopen"],["waiting","Waiting"],["cancelled","Cancel task"]];
          for (const [status,label] of choices) {
            if (item.status===status) continue;
            const action=actionButton(label,()=>review({kind:"status",id:item.id,state:status},
              {open:"Move to open tasks?",waiting:"Mark as waiting?",done:"Mark as done?",cancelled:"Cancel this task?"}[status]),
              actions.children.length?"light-action":"solid-action");
            action.dataset.state=status;
            actions.append(action);
          }
        }
        const source=notesById.get(item.source);
        if (source) actions.append(actionButton("Read source",()=>openPanelNote(source),"text-button"));
        if (item.head && item.head!==item.source && notesById.has(item.head)) {
          actions.append(actionButton("Latest change",()=>openPanelNote(notesById.get(item.head)),"text-button"));
        }
        box.append(actions);
      }
      return box;
    }
    function todos(w) {
      const tools=element("div","feed-tools");
      const field=element("label","feed-query"),input=element("input");
      input.type="search";input.placeholder="Search tasks";input.value=tasks.query;
      input.setAttribute("aria-label","Search tasks");
      field.append(AtlasArt.icon("search"),input);
      const tabs=element("div","feed-filters task-filters");
      const sub=element("div","feed-subhead"),count=element("span");
      const stars=control("star","Starred only",()=>{tasks.starred=!tasks.starred;fill();},"star-filter");
      stars.setAttribute("aria-label","Starred only");
      const picker=selectTopic(tasks.topic,true,v=>{tasks.topic=v;fill();});
      sub.append(count,picker,stars);
      const row=element("div","list-query");
      row.append(field);
      if (!state.read_only && snapshot.capture?.includes("task")) row.append(control("create","New task",()=>{
        if(!draft.text) {
          draft.kind="task";
          draft.preferred=tasks.topic;
        }
        choose("capture");
      },"add-task"));
      function fill() {
        tasks.query=input.value;
        stars.setAttribute("aria-pressed",String(tasks.starred));
        for (const t of tabs.children) t.setAttribute("aria-pressed",String(t.dataset.filter===tasks.filter));
        const list=snapshot.items.filter(a=>a.status===tasks.filter&&(!tasks.topic||a.topic===tasks.topic)&&
          (!tasks.starred||triage["star:"+a.id])&&[a.title,a.owner,a.topic].join(" ").toLowerCase().includes(tasks.query.toLowerCase()));
        count.textContent=quantity(list.length,tasks.filter==="needs_review"?"suggestion":"task");
        if (tasks.filter==="open") list.sort((a,b)=>Number(!!triage["star:"+b.id])-Number(!!triage["star:"+a.id])||
          (a.due||"9999").localeCompare(b.due||"9999"));
        w.replaceChildren(...list.map(taskCard));
        w.scrollTop=0;
        if (!list.length) w.append(element("p","quiet","No matching tasks in this view."));
        if (tasks.filter==="needs_review") w.prepend(element("p","quiet","Possible commitments from your notes. Accept only what you agreed to."));
        coverage(w);
      }
      for (const [key,name] of Object.entries(modes)) {
        if(key==="cancelled" && tasks.filter!==key && !snapshot.items.some(i=>i.status===key)) continue;
        const tab=actionButton(name,()=>{tasks.filter=key;fill();});
        tab.dataset.filter=key;tabs.append(tab);
      }
      input.oninput=fill;
      tools.append(tabs,row,sub);body.prepend(tools);fill();
      w.scrollTop=tasks.scroll;
      w.onscroll=()=>{tasks.scroll=w.scrollTop;};
    }
    function capture(w) {
      if (state.read_only) return;
      const choices=element("div","feed-filters");
      const field=element("textarea","live-entry");
      field.value=draft.text;
      field.setAttribute("aria-label","Capture text");
      field.oninput=()=>{draft.text=field.value;validate();};
      const hint=element("p","input-hint");
      hint.role="status";
      const save=actionButton("Review and save",()=>{
        review({kind:draft.kind,text:draft.text.trim(),topic:draft.topic},
               draft.kind==="task"?"Create this task?":"Save this note?");
      },"solid-action");
      if(!draft.text) {
        draft.topic=draft.preferred || area || allMemories[0]?.topic || snapshot.topics[0] || "inbox";
        draft.preferred="";
      }
      function validate() {
        save.disabled=!draft.text.trim() || draft.topic.length>64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.topic) ||
          (snapshot.fixed_topics && !snapshot.topics.includes(draft.topic)) || draft.text.length>field.maxLength ||
          (draft.kind==="task" && /[\r\n]/.test(draft.text));
        hint.textContent=draft.text.trim() && save.disabled ?
          (draft.kind==="task" && /[\r\n]/.test(draft.text) ? "A task needs to fit on one line." :
            draft.text.length>field.maxLength ? "Use at most "+field.maxLength+" characters." :
            "Use a short topic with lowercase letters, numbers or hyphens.") : "";
      }
      function mode(kind) {
        draft.kind=kind;
        for (const t of choices.children) t.setAttribute("aria-pressed",String(t.dataset.kind===kind));
        field.maxLength=snapshot.capture_limits?.[kind]|| (kind==="task"?2000:8000);
        field.placeholder=kind==="task"?"Describe one task in a single line":"What would you like to remember?";
        validate();
      }
      for (const kind of snapshot.capture) {
        const tab=actionButton(capital(kind),()=>mode(kind));
        tab.dataset.kind=kind;choices.append(tab);
      }
      mode(draft.kind);
      const label=element("label","capture-topic","Topic");
      if (snapshot.fixed_topics) label.append(selectTopic(draft.topic,false,t=>{draft.topic=t;validate();}));
      else {
        const topic=element("input");
        topic.setAttribute("list","capture-topics");
        topic.value=draft.topic;
        const list=element("datalist");list.id="capture-topics";
        for (const name of snapshot.topics)list.append(new Option(name,name));
        topic.oninput=()=>{draft.topic=topic.value.trim();validate();};
        label.append(topic,list);
      }
      if (choices.children.length>1)w.append(choices);
      w.append(field,label,hint,element("p","quiet",snapshot.fixed_topics?
        "Adds a task to this topic. You’ll review it before saving.":"Use a topic such as field-notes. You’ll review the change before saving."),save);
    }
    function coverage(w) {
      if (!snapshot.held) return;
      const link=actionButton(snapshot.held+" rows excluded · See coverage →",()=>choose("sync"),"text-button coverage-link");
      w.append(link);
    }
    function syncCoverage(w) {
      const c=snapshot.coverage;
      w.append(element("h3","","What's included"));
      const box=element("section","sync-coverage");
      function bar(label,count,total,detail){
        const row=element("div","coverage-row");
        row.append(element("strong","",label),element("span","",total===count?String(count):count+" of "+total));
        box.append(row);
        if (total!==count && total>0) {
          const meter=element("progress");
          meter.max=total;meter.value=count;meter.setAttribute("aria-label",label);
          box.append(meter);
        }
        if (detail) box.append(element("p","",detail));
      }
      const notes=snapshot.notes.length, tasks=snapshot.items.length;
      bar("Saved notes",notes,c?.total??notes,c?.total>notes?
        c.unregistered+" unregistered · "+c.awaiting+" awaiting review":"");
      bar("Tasks",tasks,tasks+(snapshot.held||0),snapshot.held?
        (c?c.unmatched+" without a unique match · "+c.unapproved+" depend on unapproved sources":
           snapshot.held+" additional rows excluded"):"");
      const grouped=state.counts.entities-snapshot.entities.length;
      bar("Entities on map",snapshot.entities.length,snapshot.entities.length,
        grouped>0?quantity(grouped,"source reference")+" grouped for display. Identity review is still open.":"");
      if (c?.registry) {
        bar("People",c.registry.people,c.registry.total_people,
          c.registry.notes_with_people+" notes have a linked person. Search also checks text and transcripts.");
        if (c.name_references) box.append(element("p","",c.name_references+" name mentions in "+
          c.notes_with_references+" notes are listed separately in People."));
        bar("Registry entries",c.registry.included,c.registry.total,
          "Entries without an approved source stay outside this view.");
      }
      const people=snapshot.people_coverage;
      if (people?.unlinked) {
        box.append(element("p","",quantity(people.new_names,"new name")+" · "+
          quantity(people.possible_matches,"possible match","possible matches")+" to compare with existing profiles."));
        box.append(actionButton("Review "+quantity(people.unlinked_names,"name"),
          ()=>showPeopleFilter("review"),"text-button"));
      }
      if (people?.without_name_inventory) {
        const gaps=allMemories.filter(n=>n.needs_name_inventory).sort(newest);
        const inventory=element("details","inventory-gaps");
        inventory.append(element("summary","",quantity(gaps.length,"note")+" without a name inventory"),
          element("p","","Search still checks the full text. Open a note to review its original wording."));
        for (const n of gaps) inventory.append(activityRow(n.title,dateLabel(n.date)+" · "+topicLabel(n.topic),
          "",()=>openPanelNote(n,null,{view:"raw"})));
        box.append(inventory);
      }
      if (c?.exact) box.append(element("p","",quantity(c.exact,"task")+" linked by exact wording, topic and date."));
      w.append(box);
    }
    function syncTime(seconds) {
      return seconds ? new Date(seconds*1000).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}) :
        "No successful sync yet";
    }
    function syncPanel(w) {
      const checked=syncTime(state.checked);
      const hero=element("div","sync-summary");
      hero.append(element("small","",state.provider+" · "+(state.read_only?"Read only":"Two-way sync")),
        element("h3","",statusText()),element("p","sync-checked",state.message||"Last checked "+checked));
      const button=actionButton("Sync now",async()=>{
        button.disabled=true;
        try {await post("/sync",{});await refresh(true);}
        catch {announce("Unavailable. Reconnect to Imprint.");}
        finally {button.disabled=false;}
      },"solid-action");
      hero.append(button);w.append(hero);
      if (state.update) w.append(updates.shortcut());
      if (snapshot.branch) w.append(element("p","sync-branch","Branch · "+snapshot.branch));
      if (state.pending.length) {
        w.append(element("h3","","Pending changes"));
        for (const row of state.pending) {
          const box=element("article","pending-row");
          const subject=snapshot.items.find(a=>a.id===row.command?.id)?.title||row.command?.text||row.command?.name||"Task update";
          box.append(element("strong","",subject),element("p","",{
            queued:"Queued for reconnect",sending:"Saving…",conflict:"Changed elsewhere. Check memory before editing again.",
            uncertain:"Save unconfirmed. Verify memory before making another edit.",review:"Check this edit before resubmitting."
          }[row.state]));
          if (!state.read_only && row.state!=="sending") box.append(actionButton(row.state==="queued"?"Discard queued edit":"Dismiss after review",async()=>{
            if (!window.confirm("Remove this request from this device? Any change already saved to memory stays there.")) return;
            try { await post("/discard",{operation:row.operation});await refresh(true); }
            catch {announce("Could not dismiss this change. Check sync.");}
          },"text-button"));
          w.append(box);
        }
      }
      syncCoverage(w);
      w.append(element("h3","","Recent syncs"));
      for (const entry of state.history) {
        const line=element("div","sync-event");
        const changes=[];
        for (const [type,label] of [["notes","note"],["items","task"],["entities","entity"]]) {
          const counts=entry.changes[type];
          for (const key of ["added","changed","removed"]) if (counts[key]) changes.push(
            quantity(counts[key],label,type==="entities"?"entities":label+"s")+" "+key);
        }
        line.append(element("small","",syncTime(entry.at)),element("p","",changes.join(" · ")||"Revision checked"));
        w.append(line);
      }
      w.append(element("p","quiet","Revision "+state.revision.slice(0,12)+" · Checks every "+state.interval+"s"));
    }
    function draw(view,target) {
      const wrap=element("div","live-wrap");
      target.replaceChildren(wrap);
      indicator();
      const detail=$("imprint-panel-description");
      detail.textContent=view==="sync" || view==="capture" ? (snapshot.environment || "") : "";
      if (view==="capture" && snapshot.capture?.length===1 && draft.kind==="task") $("imprint-panel-title").textContent="New task";
      if (view==="todos") todos(wrap);
      if (view==="capture") capture(wrap);
      if (view==="sync") syncPanel(wrap);
    }
    // Refresh the graph in place. Preserve the current topic, camera, reader, and unsaved draft.
    function replaceProjection(board) {
      const overview=!$("overview").hidden;
      const topic=board.topics.includes(area)?area:"";
      const id=selected?.id, tab=recordTab, camera=atlas.camera();
      const other=activeTrail && selected ? counterpart(activeTrail,selected).id : "";
      const recordPosition=$("record-body").scrollTop;
      const hadRecord=!$("record").hidden;
      const before=body.querySelector(".live-wrap,.brief-content.briefing,.feed-list")?.scrollTop || 0;
      const focused=body.contains(document.activeElement)&&document.activeElement.type==="search";
      const position=focused?document.activeElement.selectionStart:0;
      const read=$("reader"), note=read.dataset.note, noteScroll=$("reader-body").scrollTop;
      const wasReading=read.open;
      const query=$("search").value;
      if ($("journey").open) $("journey").close();
      indexSnapshot({...board,live:state});
      acrossArchive.clear();
      for (const key of visited) if(!notesById.has(key)&&!archiveNames.has(key))visited.delete(key);
      configureArchive();
      document.title="Imprint · "+snapshot.archive.name;
      $("area").options[0].textContent="All notes · "+allMemories.length;
      loadArea(topic,id,true);
      buildOverview();
      updateBriefEntry();
      if (overview) {
        $("overview").hidden=false;$("map").hidden=true;
        $("home-topics").setAttribute("aria-pressed","true");
      } else {
        leaveOverview();
        atlas.restore(camera);
      }
      if (!imprintView) {
        if (id && selected?.id===id && hadRecord) {
          recordTab=tab;
          activeTrail=other && selected.trails.find(edge=>counterpart(edge,selected).id===other) || null;
          atlas.focus(selected,activeTrail);
          renderRecord();
          $("record-body").scrollTop=recordPosition;
        } else if (selected) closeRecord();
      } else if (imprintView!=="capture") {
        if (imprintView==="latest") renderLatest(body);
        else if (["people","projects"].includes(imprintView)) viewControls(imprintView,body);
        else draw(imprintView,body);
        const target=body.querySelector(".live-wrap,.brief-content.briefing,.feed-list");
        if (target) target.scrollTop=before;
        if (focused) {
          const search=body.querySelector("input[type=search]");
          search?.focus({preventScroll:true});search?.setSelectionRange(position,position);
        }
      }
      $("search").value=query;
      refreshMapControls();
      if (wasReading) {
        if (notesById.has(note)) {
          openMemory(notesById.get(note),read.dataset.view,read.dataset.query);
          $("reader-body").scrollTop=noteScroll;
        } else read.close();
      }
    }
    async function refresh(force=false) {
      if (fetching) {
        if (!force) return;
        await fetching;
      }
      if (busy) return;
      fetching=checkState(force);
      try { await fetching; }
      finally { fetching=null;indicator(); }
    }
    // A restarted local service invalidates its cookie. Keep unsaved text in this tab only.
    function reconnect() {
      if(!draft.text) {
        clearInterval(poll);
        location.replace("/");
        return;
      }
      if ($("reconnect")) return;
      const dialog=element("dialog","edit-confirm");
      dialog.id="reconnect";
      dialog.setAttribute("aria-labelledby","reconnect-heading");
      const heading=element("h2","","Unlock Imprint again");
      heading.id="reconnect-heading";
      const link=element("a","solid-action","Open Imprint");
      link.href="/";
      link.target="_blank";
      link.rel="noopener noreferrer";
      dialog.append(heading,element("p","","Your draft is still here. Unlock Imprint in a new tab, then return here to finish it."),link);
      dialog.oncancel=event=>event.preventDefault();
      document.body.append(dialog);
      dialog.showModal();
    }
    async function checkState(force) {
      try {
        const res=await fetch("/state?delta=1&revision="+encodeURIComponent(state.revision),{cache:"no-store"});
        if (res.status===403) {
          disconnected=true;
          reconnect();
          return;
        }
        if (!res.ok) throw Error();
        const {board,delta,...updated}=await res.json();
        if (busy) return;
        if (updated.health==="blocked" || updated.workspace!==state.workspace) {
          clearInterval(poll);
          location.replace("/blocked");
          return;
        }
        if ($("reconnect")) {
          $("reconnect").close();
          $("reconnect").remove();
        }
        const changed=state.update?.latest!==updated.update?.latest||state.health!==updated.health||state.syncing!==updated.syncing||
          JSON.stringify(state.pending)!==JSON.stringify(updated.pending) || disconnected;
        disconnected=false;
        if (board || delta) {
          const previous=state.revision;
          state=updated;
          try {
            const next=board||applyDelta(delta);
            replaceProjection(structuredClone(next));
            source=next;
          }
          catch (err) {state.revision=previous;throw err;}
          if (!force) announce("Memory updated");
        } else {
          state=updated;
          if (imprintView==="sync") {
            if (changed||force) {
              const scroll=body.firstChild.scrollTop;
              draw("sync",body);
              body.firstChild.scrollTop=scroll;
            } else if (!state.message && state.checked) {
              body.querySelector(".sync-checked").textContent="Last checked "+syncTime(state.checked);
            }
          }
        }
      } catch {
        disconnected=true;
        if (imprintView==="sync") {
          const hero=body.querySelector(".sync-summary");
          if (hero) {
            hero.querySelector("h3").textContent="Disconnected";
            hero.querySelector("p").textContent="Reopen Imprint on this computer to reconnect.";
          }
        }
      }
    }
    const poll=setInterval(()=>refresh(),1500);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
    document.addEventListener("keydown",e=>{
      if (document.querySelector("dialog[open]") || !(e.metaKey||e.ctrlKey)) return;
      if (e.key.toLowerCase()==="k") {
        e.preventDefault();
        openGuide();
      }
      if (e.key==="Enter" && !state.read_only && snapshot.capture?.length && !e.target.closest("input,textarea,select")) {
        e.preventDefault();choose("capture");body.querySelector("textarea")?.focus();
      }
    });
    return {draw,indicator,refresh,remember,openTask,reviewPerson};
  })();
  updateBriefEntry();
  live.indicator();
  live.refresh(true);
}
