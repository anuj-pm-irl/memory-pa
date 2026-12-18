// Live controls only run in an authenticated, loopback Imprint session.
let live;
function renderLive(view, body) {
  live.draw(view, body);
}

if (snapshot.live && location.protocol === "http:") {
  if (location.hash) history.replaceState(null,"","/");
  live = (() => {
    const body = $("imprint-panel-body");
    const modes = {open:"Open", needs_review:"Review", waiting:"Waiting", done:"Done", cancelled:"Cancelled"};
    const tasks = {filter:"open", topic:"", query:"", selected:"", starred:false, scroll:0};
    const draft = {kind:snapshot.capture?.[0], topic:"", text:""};
    const destination=()=>[state.provider,snapshot.branch].filter(Boolean).join(" · ");
    const syncChip = actionButton("", () => showImprintView("sync"), "sync-chip");
    syncChip.setAttribute("aria-label", "Memory sync");
    document.querySelector(".header-tools").prepend(syncChip);
    document.body.classList.add("live-portal");
    const notices = element("div","live-notice");
    notices.role="status";
    notices.hidden=true;
    document.body.append(notices);
    let busy=false, fetching=null, timer, disconnected=false;
    let state=snapshot.live;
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
      const revision=state.revision;
      const actions=element("div","live-actions");
      const cancel=actionButton("Go back",()=>confirm.close(),"light-action");
      const save=actionButton(queue?"Queue edit":"Save to memory",async()=>{
        confirm.close();
        busy=true; indicator();
        try {
          const result=await post("/change",{revision,command:{...command,operation:crypto.randomUUID().replaceAll("-","")},queue});
          if (!task) draft.text="";
          busy=false;
          await refresh(true);
          if (result.result==="queued") {
            choose("sync"); announce("Queued on this device. Waiting for the store.");
          } else {
            if (command.kind==="task") openList("open");
            if (command.kind==="note") choose("latest");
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
      const target=destination()+(snapshot.environment?" · "+snapshot.environment:"");
      confirm.replaceChildren(element("small","",target),title,element("p","edit-subject",task?.title||command.text),
        element("p","",queue?"Stored privately on this device. It will be sent on reconnect only if the revision still matches.":
          "This updates the selected workspace and keeps the original source intact."),actions);
      confirm.showModal();
      cancel.focus();
    }
    function taskCard(item) {
      const box=element("article","live-task");
      const expanded=tasks.selected===item.id;
      const key="star:"+item.id;
      const title=actionButton("",()=>{
        tasks.selected=expanded?"":item.id;
        const next=taskCard(item);
        box.replaceWith(next);
        next.querySelector(".task-title").focus({preventScroll:true});
      },"task-title");
      title.setAttribute("aria-expanded",String(expanded));
      const meta=[topicLabel(item.topic),item.due?"Due "+dateLabel(item.due):dateLabel(item.date)];
      title.append(element("small","",meta.join("  ·  ")),element("strong","",item.title.replace(/^Needs review:\s*/i,"")));
      if (item.owner) title.append(element("span","task-owner",item.owner));
      const star=actionButton(triage[key]?"★":"☆",()=>{
        saveTriage(key,!triage[key]);
        if (tasks.starred && !triage[key]) draw(imprintView,body);
        else box.replaceWith(taskCard(item));
      },"task-favorite");
      star.setAttribute("aria-label",triage[key]?"Remove star":"Star task");
      star.setAttribute("aria-pressed",String(!!triage[key]));
      const foot=element("span","task-more",expanded?"Hide actions":"View actions");
      foot.append(AtlasArt.icon("chevron"));
      title.append(foot);
      box.append(title,star);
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
    function today(w) {
      const notes=allMemories.filter(n=>!n.standalone);
      const featured=notes.find(n=>!triage[briefingKey(n)]) || notes[0];
      const hero=element("div","today-hero");
      const art=AtlasArt.artwork({glyph:snapshot.archive.icons?.[featured?.topic]||"book"});
      hero.append(art,element("small","",featured?topicLabel(featured.topic)+" · "+dateLabel(featured.date):"Start here"),
        element("h3","",featured?.headline||featured?.title||"Make your first memory"));
      const text=featured?.brief||featured?.summary||(!featured?"Capture an idea or a commitment, or ask your agent to import a note.":"");
      if (text) hero.append(element("p","",text));
      if (featured) hero.append(actionButton("Open briefing →",()=>{
        saveTriage("resume",featured.id);
        viewState.latest.mode="brief";choose("latest");
      },"solid-action"));
      else if (!state.read_only) hero.append(actionButton("＋ Capture",()=>choose("capture"),"solid-action"));
      w.append(hero);
      const summary=element("div","task-counts");
      for (const filter of ["open","waiting","done"]) {
        const count=snapshot.items.filter(a=>a.status===filter).length;
        const btn=actionButton("",()=>openList(filter));
        btn.append(element("strong","",count),element("span","",modes[filter]));
        summary.append(btn);
      }
      w.append(summary);
      const pending=snapshot.items.filter(a=>a.status==="needs_review").length;
      if (pending) w.append(actionButton(quantity(pending,"suggestion")+" to review →",()=>openList("needs_review"),"to-review"));
      const open=snapshot.items.filter(a=>a.status==="open");
      const heading=element("div","task-heading");
      heading.append(element("h3","","Open tasks"),actionButton("See all",()=>openList("open"),"text-button"));
      w.append(heading);
      const priority=a=>(triage["star:"+a.id]?"0":"1")+(a.due||"9999");
      for (const item of open.sort((a,b)=>priority(a).localeCompare(priority(b))).slice(0,3)) w.append(taskCard(item));
      if (!open.length) w.append(element("p","quiet","No open tasks in this view."));
    }
    function todos(w) {
      const tools=element("div","feed-tools");
      const field=element("label","feed-query"),input=element("input");
      input.type="search";input.placeholder="Search tasks";input.value=tasks.query;
      input.setAttribute("aria-label","Search tasks");
      field.append(AtlasArt.icon("search"),input);
      const tabs=element("div","feed-filters task-filters");
      const sub=element("div","feed-subhead"),count=element("span");
      const stars=actionButton("★",()=>{tasks.starred=!tasks.starred;fill();},"star-filter");
      stars.setAttribute("aria-label","Starred only");
      const picker=selectTopic(tasks.topic,true,v=>{tasks.topic=v;fill();});
      sub.append(count,picker,stars);
      if (!state.read_only) sub.append(actionButton("＋ New",()=>{
        draft.kind="task";if(tasks.topic)draft.topic=tasks.topic;choose("capture");
      },"text-button"));
      function fill() {
        tasks.query=input.value;
        stars.setAttribute("aria-pressed",String(tasks.starred));
        for (const t of tabs.children) t.setAttribute("aria-pressed",String(t.dataset.filter===tasks.filter));
        const list=snapshot.items.filter(a=>a.status===tasks.filter&&(!tasks.topic||a.topic===tasks.topic)&&
          (!tasks.starred||triage["star:"+a.id])&&[a.title,a.owner,a.topic].join(" ").toLowerCase().includes(tasks.query.toLowerCase()));
        count.textContent=quantity(list.length,"task");
        w.replaceChildren(...list.map(taskCard));
        w.scrollTop=0;
        if (!list.length) w.append(element("p","quiet","No matching tasks in this view."));
        if (tasks.filter==="needs_review") w.prepend(element("p","quiet","Possible commitments from your notes. Accept only what you agreed to."));
        coverage(w);
      }
      for (const [key,name] of Object.entries(modes)) {
        const tab=actionButton(name,()=>{tasks.filter=key;fill();});
        tab.dataset.filter=key;tabs.append(tab);
      }
      input.oninput=fill;
      tools.append(field,tabs,sub);body.prepend(tools);fill();
    }
    function capture(w) {
      if (state.read_only) return;
      const choices=element("div","feed-filters");
      const field=element("textarea","live-entry");
      field.value=draft.text;
      field.setAttribute("aria-label","Capture text");
      field.oninput=()=>{draft.text=field.value;validate();};
      const save=actionButton("Review and save",()=>{
        review({kind:draft.kind,text:draft.text.trim(),topic:draft.topic},
               draft.kind==="task"?"Create this task?":"Save this note?");
      },"solid-action");
      draft.topic=draft.topic||snapshot.topics[0]||"inbox";
      function validate() {
        save.disabled=!draft.text.trim() || draft.topic.length>64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.topic) ||
          (snapshot.fixed_topics && !snapshot.topics.includes(draft.topic)) || draft.text.length>field.maxLength ||
          (draft.kind==="task" && /[\r\n]/.test(draft.text));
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
      w.append(field,label,element("p","quiet",snapshot.fixed_topics?
        "Adds one plain-text task to the topic summary. Up to "+field.maxLength+" characters.":"Use a topic such as field-notes. Keep sensitive information out of shared stores."),save);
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
      if (c?.exact) box.append(element("p","",quantity(c.exact,"task")+" linked by exact wording, topic and date."));
      w.append(box);
    }
    function syncTime(seconds) {
      return seconds ? new Date(seconds*1000).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}) :
        "No successful sync yet";
    }
    function syncPanel(w) {
      const checked=syncTime(state.checked);
      const hero=element("div","today-hero");
      hero.append(element("small","",state.provider+" · "+(state.read_only?"Read only":"Two-way sync")),
        element("h3","",statusText()),element("p","sync-checked",state.message||"Last checked "+checked));
      const button=actionButton("Sync now",async()=>{
        button.disabled=true;
        try {await post("/sync",{});await refresh(true);}
        catch {announce("Unavailable. Reconnect to Imprint.");}
        finally {button.disabled=false;}
      },"solid-action");
      hero.append(button);w.append(hero);
      if (snapshot.branch) w.append(element("p","sync-branch","Branch · "+snapshot.branch));
      if (state.pending.length) {
        w.append(element("h3","","Pending changes"));
        for (const row of state.pending) {
          const box=element("article","pending-row");
          const subject=snapshot.items.find(a=>a.id===row.command?.id)?.title||row.command?.text||"Task update";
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
      detail.textContent=snapshot.environment || (state.read_only?"Read only":"");
      if (view==="todos" && !detail.textContent) detail.textContent="Current tasks across your workspace";
      if (view==="today") {today(wrap);coverage(wrap);}
      if (view==="todos") todos(wrap);
      if (view==="capture") capture(wrap);
      if (view==="sync") syncPanel(wrap);
    }
    // Refresh the graph in place. Preserve the current topic, camera, reader, and unsaved draft.
    function replaceProjection(board) {
      const overview=!$("overview").hidden;
      const topic=board.topics.includes(area)?area:"";
      const id=selected?.id, tab=recordTab, camera=atlas.camera();
      const hadRecord=!$("record").hidden;
      const before=body.querySelector(".live-wrap,.brief-content,.feed-list")?.scrollTop || 0;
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
      if (overview) {
        $("overview").hidden=false;$("map").hidden=true;
        $("home-topics").setAttribute("aria-pressed","true");
      } else {
        leaveOverview();
        atlas.restore(camera);
      }
      if (!imprintView) {
        if (id && selected?.id===id && hadRecord) changeRecordTab(tab);
        else if (selected) closeRecord();
      } else if (imprintView!=="capture") {
        if (imprintView==="latest") renderLatest(body);
        else if (["people","projects"].includes(imprintView)) viewControls(imprintView,body);
        else draw(imprintView,body);
        const target=body.querySelector(".live-wrap,.brief-content,.feed-list");
        if (target) target.scrollTop=before;
        if (focused) {
          const search=body.querySelector("input[type=search]");
          search?.focus({preventScroll:true});search?.setSelectionRange(position,position);
        }
      }
      $("search").value=query;
      if (wasReading) {
        if (notesById.has(note)) {
          openMemory(notesById.get(note),read.dataset.view);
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
    async function checkState(force) {
      try {
        const res=await fetch("/state?delta=1&revision="+encodeURIComponent(state.revision),{cache:"no-store"});
        if (!res.ok) throw Error();
        const {board,delta,...updated}=await res.json();
        if (busy) return;
        if (updated.health==="blocked" || updated.workspace!==state.workspace) {
          clearInterval(poll);
          location.replace("/blocked");
          return;
        }
        const changed=state.health!==updated.health||state.syncing!==updated.syncing||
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
          const hero=body.querySelector(".today-hero");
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
      if ((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"&&!state.read_only&&!document.querySelector("dialog[open]")){
        e.preventDefault();choose("capture");body.querySelector("textarea")?.focus();
      }
    });
    return {draw,indicator,refresh,remember,openTask};
  })();
  showImprintView("today");
  live.indicator();
  live.refresh(true);
}
