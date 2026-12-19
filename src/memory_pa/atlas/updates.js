// A local release notice. No workspace contents or release prose go into the agent request.
function imprintUpdates(post,announce,refresh) {
  const rail=$("imprint-rail");
  const panel=element("dialog","update-panel");
  panel.setAttribute("aria-labelledby","update-title");
  document.body.append(panel);
  let notice, saving=false;
  const badge=control("update","Update available",open,"update-badge unread");
  badge.setAttribute("aria-haspopup","dialog");
  badge.append(element("span","dock-label","What’s new"));

  function show(next) {
    if (notice?.latest===next?.latest) return;
    if (panel.open) panel.close();
    notice=next;
    if (!notice) {
      badge.remove();
      return;
    }
    rail.insertBefore(badge,rail.querySelector('[data-view="capture"]'));
  }
  function shortcut() {
    const button=actionButton("",open,"update-shortcut");
    button.append(AtlasArt.icon("update"),element("span","","Update available · What’s new"),AtlasArt.icon("chevron"));
    return button;
  }
  function open() {
    if (!notice || panel.open) return;
    const {installed,latest,highlights}=notice;
    const head=element("header","update-head");
    const mark=element("div","update-mark");
    mark.append(brandMark());
    const version=element("div","update-version");
    version.append(element("span","","memory-pa"),element("span","","v"+installed),
      AtlasArt.icon("arrow"),element("strong","","v"+latest));
    const title=element("h2","","What’s new");
    title.id="update-title";
    head.append(mark,control("close","Close update",()=>panel.close()),title,version);
    const list=element("ul","update-list");
    for (const line of highlights || ["A stable release is available. Ask your agent to check compatibility and review the changes."]) {
      list.append(element("li","",line));
    }
    const help=element("p","update-help","Paste the request in your agent chat. You’ll review the changes before anything is installed.");
    help.role="status";
    const request="Review memory-pa v"+latest+" for my existing workspace. Show what’s new and check compatibility. Ask before installing, then show me any workspace changes for separate approval.";
    const copy=actionButton("Copy request for agent",async()=>{
      try {
        await navigator.clipboard.writeText(request);
        copy.textContent="Request copied";
        help.textContent="Paste it into your agent chat to review this update.";
      } catch {
        const manual=element("textarea","update-request");
        manual.readOnly=true;
        manual.value=request;
        manual.setAttribute("aria-label","Request for your agent");
        copy.replaceWith(manual);
        help.textContent="Copy the selected request and paste it in your agent chat.";
        manual.focus();
        manual.select();
      }
    },"solid-action");
    const choices=element("div","update-choices");
    async function decide(action) {
      if (saving) return;
      saving=true;
      for (const button of choices.children) button.disabled=true;
      try {
        await post("/updates",{action,version:latest});
        panel.close();
        await refresh(true);
        announce(action==="snooze"?"We’ll remind you in a week.":"Skipped v"+latest+" on this device.");
      } catch {
        help.textContent="Couldn’t save your choice. Check this release again.";
        await refresh(true);
      } finally {
        saving=false;
        for (const button of choices.children) button.disabled=false;
      }
    }
    choices.append(actionButton("Remind me in a week",()=>decide("snooze")),
      actionButton("Skip this version",()=>decide("dismiss")));
    panel.replaceChildren(head,list,help,copy,choices);
    panel.showModal();
  }
  return {show,shortcut};
}
