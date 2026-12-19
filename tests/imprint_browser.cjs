// Optional local smoke test. Set NODE_PATH to a Playwright installation.
// Run with an installed memory-pa on PATH. No real workspace is opened.
const {chromium,firefox,webkit} = require("playwright");
const engine={chromium,firefox,webkit}[process.env.IMPRINT_TEST_BROWSER||"chromium"];
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const {pathToFileURL} = require("node:url");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "imprint-browser-"));
const remote=path.join(temp,"review.git");
const env={...process.env,MEMORY_PA_NO_UPDATE_CHECK:"1",MEMORY_PA_CONFIG:path.join(temp,"settings.json"),MEMORY_PA_CACHE:path.join(temp,"cache"),
  MEMORY_PA_STORE:"git+"+pathToFileURL(remote),MEMORY_PA_GIT_BRANCH:"review",GIT_ALLOW_PROTOCOL:"file"};
function cli(args, body) {
  return JSON.parse(execFileSync("memory-pa",[...args,"--json"],{env,input:body,encoding:"utf8"}));
}
function importNote(proposal) {
  const data=JSON.stringify(proposal);
  const args=["add","--proposal","-"];
  const preview=cli(args,data);
  return cli([...args,"--apply",preview.apply_token],data);
}
async function main(){
  execFileSync("git",["init","-q","--bare",remote],{env});
  cli(["init"]);
  const first=JSON.parse(fs.readFileSync(path.join(__dirname,"../examples/robot-club.json")));
  const {launcher}=cli(["service","start","--interval","2"]);
  const browser=await engine.launch();
  try {
    const p=await browser.newPage({viewport:{width:1360,height:850},reducedMotion:"reduce"});
    const errors=[];
    p.on("pageerror",e=>errors.push(e.stack));
    p.on("response",async response=>{
      if (!response.ok() && response.url().endsWith("/change")) {
        const message=(await response.json()).error;
        console.error("Change refused",message);
        errors.push(message);
      }
    });
    p.setDefaultTimeout(15000);
    const dock=async view=>{
      if (!(await p.locator("#imprint-rail").isVisible())) {
        await p.locator("#record .icon-button[aria-label^=Close]:visible").first().click();
      }
      await p.click('#imprint-rail [data-view="'+view+'"]');
    };
    const wait=async selector=>p.waitForSelector(selector);
    const submit=async()=>p.click(".edit-confirm .solid-action");
    const shell=path.join(temp,"template.html");
    fs.writeFileSync(shell,execFileSync("git",["-C",remote,"show","review:imprint/app.html"],{env}));
    await p.goto(pathToFileURL(shell).href);
    await wait(".template-help");
    await p.setViewportSize({width:390,height:844});
    await p.setViewportSize({width:1360,height:850});
    assert((await p.locator(".template-help").innerText()).includes("memory-pa imprint"));
    await p.goto(pathToFileURL(launcher).href);
    await wait(".new-map");
    assert(await p.locator("#overview").isVisible());
    assert(!await p.locator("#record").isVisible());
    assert.equal(await p.evaluate(()=>snapshot.notes.length),0);
    const documentID=await p.evaluate(()=>window.documentID=Math.random());
    const initial=importNote(first);
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,initial.revision);
    assert.equal(await p.evaluate(()=>snapshot.notes.length),1);
    console.log("PASS blank app shell, empty private workspace and first live note");
    await p.click("#overview .map-tools [aria-label='Zoom in']");
    assert.equal(await p.locator(".zoom").innerText(),"125%");
    await p.keyboard.press("Control+k");
    await p.fill("#search","Kit Copper");
    await p.keyboard.press("Escape");
    assert(!await p.locator("#finder").isVisible());
    await p.keyboard.press("Control+k");
    await p.fill("#search","Kit Copper");
    await p.keyboard.press("Enter");
    await wait("#record-body .facts");
    assert((await p.locator("#record-body").innerText()).includes("blue lantern"));
    await p.click(".record-close");
    await dock("map");
    assert.equal(await p.locator(".zoom").innerText(),"125%");
    await p.click("#catch-up");
    await wait(".reading-card");
    await p.click(".reading-decision:not(.reading-tasks) summary");
    assert((await p.locator(".reading-decision[open]").innerText()).includes("blue lantern"));
    await p.click(".reading-tasks summary");
    assert((await p.locator(".reading-tasks .source-task").innerText()).includes("Test the blue lantern"));
    await p.click(".reading-card .story-done");
    await wait(".recap");
    assert((await p.locator(".recap").innerText()).includes("caught up"));
    await p.click(".reading-card .story-done");
    assert.equal(await p.locator(".reading-track .read").count(),0);
    console.log("PASS topics, keyboard search, dated facts, return to map and briefing progress");
    await dock("capture");
    await p.fill(".live-entry","Keep this / draft");
    await p.route("**/state?**",route=>route.fulfill({status:403,json:{}}));
    await wait("#reconnect[open]");
    assert.equal(await p.locator("#reconnect a").getAttribute("href"),"/");
    await p.unroute("**/state?**");
    await p.waitForSelector("#reconnect",{state:"detached"});
    assert.equal(await p.locator(".live-entry").inputValue(),"Keep this / draft");
    const updated=importNote({format_version:1,topic:"garden",title:"Kit Copper garden meeting",date:"2026-04-05",source:{kind:"meeting"},
      entities:[{kind:"person",name:"Robin Lantern",facts:["Suggested asking Noa Linden about soil."]}],
      text:"Bring a green telescope to the glasshouse. Ask Zoë   Vale and नीला जोशी about lenses.",
      summary:"Green telescope",actions:[{text:"Bring telescope"}]});
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,updated.revision);
    assert.equal(await p.locator(".live-entry").inputValue(),"Keep this / draft");
    assert.equal(await p.locator(".island").count(),2);
    assert.equal(await p.locator(".zoom").innerText(),"125%");
    await dock("latest");
    await p.click(".recap .light-action");
    await p.locator(".recall-option").first().click();
    await wait(".recall-feedback");
    await p.click(".recall-card .story-done");
    await wait(".recall-option");
    await dock("people");
    await p.fill(".feed-query input","Kit Copper");
    // A title only proves a note match, never the identity of another linked person.
    const directory=p.locator(".feed-query input");
    assert.deepEqual(await p.locator(".directory-row strong").allInnerTexts(),["Kit Copper"]);
    assert((await p.locator("#imprint-panel .mention-row strong").allInnerTexts()).includes("Kit Copper garden meeting"));
    await directory.fill("Copper, KIT");
    assert.deepEqual(await p.locator(".directory-row strong").allInnerTexts(),["Kit Copper"]);
    for (const [term,tab,spelling] of [
      ["Noa Linden","facts","Noa Linden"],["Zoe  Vale","raw","Zoë   Vale"],["नीला जोशी","raw","नीला जोशी"],
    ]) {
      await directory.fill(term);
      assert.equal(await p.locator(".directory-row").count(),0);
      await p.locator("#imprint-panel .mention-row").click();
      await wait("#reader[open]");
      assert.equal(await p.locator("#reader").getAttribute("data-view"),tab);
      assert.equal(await p.locator("#reader-body mark").first().textContent(),spelling);
      await p.click("#reader-close");
      assert.equal(await directory.inputValue(),term);
    }
    await dock("projects");
    await directory.fill("Rainy Robot Club");
    assert.equal(await p.locator(".directory-row strong").innerText(),"Rainy Robot Club");
    await p.keyboard.press("Control+k");
    await p.fill("#search","Zoë Vale");
    await p.locator("#finder [data-scope=entities]").click();
    assert.equal(await p.locator("#library-list .activity-row strong").innerText(),"Kit Copper garden meeting");
    await p.focus("#search");
    await p.keyboard.press("Enter");
    await wait("#reader[open] .raw-text mark");
    await p.click("#reader-close");
    // Adapters can supply reviewed spellings, mentions and unresolved identity questions.
    // Exercise these on standalone synthetic objects without modifying the live board.
    const discovery=await p.evaluate(()=>{
      const n=(key,title,text)=>({id:key,topic:"garden",title,date:"2026-04-05",origin:{kind:"note"},
        text,actions:[],decisions:[],captured_at:key,name_mentions:["नीला जोशी","Missing Label"]});
      const a=n("a","Linden / Vale","Ask नीला जोशी about lenses.");
      const b=n("b","Blue glass","Nila Jooshi asked about shapes.");
      const person=(id,name,source,aliases=[])=>({id,name,kind:"person",aliases,
        mentions:[{source_id:source,name,facts:[]}]});
      const board={entities:[person("one","Nila Joshi","a",["नीला जोशी"]),person("two","Nila Jooshi","b")],
        records:[{type:"review",endpoints:["one","two"],notes:["a","b"],data:{review_kind:"identity",status:"needs_review"}}]};
      const index=MemorySearch.build(board,[a,b],new Map());
      const q=MemorySearch.terms(index,"Nila Joshi");
      const alias=MemorySearch.nameRank(index.entities[0].names,MemorySearch.query("नीला जोशी"));
      const partial=MemorySearch.partialTitles(index,MemorySearch.query("Noa Linden"),[a,b]);
      const other=MemorySearch.lookup(index.documents.get("b"),q);
      const exact=MemorySearch.lookup(index.documents.get("a"),q);
      const unlinked=MemorySearch.build({...board,records:[]},[a,b],new Map());
      return {alias,partial:partial.map(o=>o.note.id),other:other.label,exact:exact.label,
        raw:MemorySearch.rawTerm(index,a,q.raw),labels:index.people.map(x=>[x.name,x.notes.length]),
        withoutReview:!!MemorySearch.lookup(unlinked.documents.get("b"),MemorySearch.terms(unlinked,"Nila Joshi"))};
    });
    assert.deepEqual(discovery,{alias:0,partial:["a"],other:"Possible match · Raw text",
      exact:"Alternate spelling · Raw text",raw:"नीला जोशी",labels:[["नीला जोशी",1]],withoutReview:false});
    console.log("PASS exact names, word order, source aliases, pending reviews, mentions, diacritics, Hindi and company search");
    await dock("todos");
    await p.fill(".feed-query input","Bring telescope");
    await p.click(".task-check");
    await wait(".edit-confirm");
    await p.click(".edit-confirm .light-action");
    assert.equal(cli(["validate"]).revision,updated.revision);
    await p.click(".task-title");
    await p.click('[data-state="done"]');
    await p.click(".edit-confirm .light-action");
    assert.equal(cli(["validate"]).revision,updated.revision);
    await p.click('[data-state="done"]');
    await submit();
    await wait(".live-notice button:not(.icon-button)");
    const saved=cli(["validate"]);
    assert.notEqual(saved.revision,updated.revision);
    assert(!cli(["show","topics/garden/_summary.md"]).content.includes("- [ ] Bring telescope"));
    await p.click(".live-notice button:not(.icon-button)");
    await submit();
    await wait(".task-title");
    assert(cli(["show","topics/garden/_summary.md"]).content.includes("- [ ] Bring telescope"));
    console.log("PASS Git ingestion, draft retention, cancel, completion, read-back, undo");
    await dock("map");
    await p.click("#all-links");
    await p.waitForSelector("#map:visible");
    await p.locator("#map").focus();
    await p.keyboard.press("+");
    const zoom=await p.locator("#zoom").innerText();
    await p.keyboard.press("Control+k");
    await p.fill("#search","Fresh Sprout");
    assert.equal(await p.locator("#library-list .activity-row").count(),0);
    const undated=importNote({format_version:1,topic:"garden",title:"Undated log",source:{kind:"note"},
      text:"Fresh Sprout reports the greenhouse is open. </script><script>window.escaped=true</script>"});
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,undated.revision);
    assert.equal(await p.locator("#search").inputValue(),"Fresh Sprout");
    assert.equal(await p.locator("#library-list .activity-row strong").innerText(),"Undated log");
    await p.keyboard.press("Escape");
    assert.equal(await p.locator("#zoom").innerText(),zoom);
    assert.equal(await p.evaluate(()=>window.documentID),documentID);
    assert.equal(await p.evaluate(()=>window.escaped),undefined);
    await dock("latest");
    await p.click('[data-mode="feed"]');
    await p.click('[data-filter="all"]');
    await p.locator(".update-row").filter({hasText:"Undated log"}).first().click();
    await p.click('#reader-tabs [data-tab="raw"]');
    await wait(".raw-text");
    assert((await p.locator(".raw-text").innerText()).includes("</script>"));
    await p.click("#reader-close");
    console.log("PASS live graph refresh, zoom retention, raw text, no page reload");
    await dock("capture");
    await p.click('[data-kind="note"]');
    await p.fill(".live-entry","A private draft about a small telescope.");
    await p.click(".live-wrap .solid-action");
    await submit();
    await wait(".brief-tabs");
    assert(cli(["search","small telescope"]).length);
    await dock("todos");
    await p.fill(".feed-query input","Bring telescope");
    await p.locator(".task-title").first().click();
    if (!(await p.locator('[data-state="waiting"]').count())) await p.locator(".task-title").first().click();
    const absent=path.join(temp,"unavailable.git");
    fs.renameSync(remote,absent);
    try {
      await p.waitForFunction(()=>document.querySelector(".sync-chip").textContent==="Offline");
      await p.click('[data-state="waiting"]');
      assert.equal(await p.locator(".edit-confirm .solid-action").innerText(),"Queue edit");
      await submit();
      await wait(".pending-row");
    } finally { fs.renameSync(absent,remote); }
    await p.waitForFunction(()=>document.querySelector(".sync-chip").textContent==="Synced"&&!document.querySelector(".pending-row"));
    assert(cli(["show","topics/garden/_summary.md"]).content.includes("Waiting · Bring telescope"));
    console.log("PASS note capture, offline browsing, explicit queue and reconnect");
    const crew=importNote({format_version:1,topic:"garden",title:"Seed planning",source:{kind:"meeting"},
      text:"Owners requested: Rana and Lee\nTake cuttings.",expected_people:["Lee"]});
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,crew.revision);
    await dock("people");
    await p.fill(".feed-query input","Rana");
    await p.click(".review-cta");
    await p.click(".person-review summary");
    await p.click(".review-evidence .light-action");
    assert((await p.locator(".edit-subject").innerText()).includes("Seed planning"));
    await p.click(".edit-confirm .light-action");
    assert.equal(cli(["validate"]).revision,crew.revision);
    await p.click(".review-evidence .light-action");
    await submit();
    await p.waitForFunction(()=>snapshot.entities.some(e=>e.name==="Rana" && e.kind==="person"));
    await p.waitForFunction(()=>document.querySelector(".directory-row strong")?.textContent==="Rana");
    assert(!cli(["people"]).review.some(r=>r.name==="Rana"));
    const other=importNote({format_version:1,topic:"garden",title:"Garden list",source:{kind:"note"},
      text:"Rana might know about perennials. Lee grows peonies."});
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,other.revision);
    const rows=cli(["people"]).review.filter(r=>r.source_id===other.source_id);
    assert.equal(rows.length,2);
    assert(rows.every(r=>r.possible_match && !r.can_create));
    await p.locator(".directory-row").first().click();
    await wait(".other-mentions .mention-row");
    assert((await p.locator(".other-mentions").innerText()).includes("Garden list"));
    assert.equal(await p.evaluate(()=>MemorySearch.namePassage(
      {fields:[{key:"ranata lives near leeds",view:"raw"}]},MemorySearch.query("Rana"))===undefined),true);
    console.log("PASS first-name capture, cancellation, Git write, raw-only match, no implicit merge");
    for(const width of [320,390,768,1024,1440]){
      await p.setViewportSize({width,height:780});
      await dock("map");
      assert(await p.locator("#overview").isVisible());
      for(const view of ["todos","latest","capture","people","projects"]){
        await dock(view);
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),view+" overflows at "+width);
        assert(await p.locator("#imprint-panel").isVisible());
        const details=await p.locator("#record").evaluate(r=>({
          fits:r.scrollWidth<=r.clientWidth+1,room:r.clientWidth>=innerWidth-2
        }));
        assert(details.fits,view+" clips at "+width);
        if (width<=850) {
          assert(details.room,view+" does not use full width at "+width);
          assert(!await p.locator("#imprint-rail").isVisible());
        }
      }
    }
    assert.deepEqual(errors,[]);
    console.log("PASS five viewport widths, map, five sheets, no browser errors");
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  try {cli(["service","stop"]);} finally {fs.rmSync(temp,{recursive:true,force:true});}
});
