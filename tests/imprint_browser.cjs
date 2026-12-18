// Optional local smoke test. Set NODE_PATH to a Playwright installation.
// Run with an installed memory-pa on PATH. No real workspace is opened.
const {chromium} = require("playwright");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const {pathToFileURL} = require("node:url");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "imprint-browser-"));
const remote=path.join(temp,"review.git");
const env={...process.env,MEMORY_PA_CONFIG:path.join(temp,"settings.json"),MEMORY_PA_CACHE:path.join(temp,"cache"),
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
  const browser=await chromium.launch();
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
    const dock=async view=>p.click('#imprint-rail [data-view="'+view+'"]');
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
    await wait(".today-hero");
    assert.equal(await p.evaluate(()=>snapshot.notes.length),0);
    const documentID=await p.evaluate(()=>window.documentID=Math.random());
    const initial=importNote(first);
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,initial.revision);
    assert.equal(await p.evaluate(()=>snapshot.notes.length),1);
    console.log("PASS blank app shell, empty private workspace and first live note");
    await dock("capture");
    await p.fill(".live-entry","Keep this / draft");
    const updated=importNote({format_version:1,topic:"garden",title:"Kit Copper garden meeting",date:"2026-04-05",source:{kind:"meeting"},
      entities:[{kind:"person",name:"Robin Lantern"}],
      text:"Bring a green telescope to the glasshouse.",summary:"Green telescope",actions:[{text:"Bring telescope"}]});
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,updated.revision);
    assert.equal(await p.locator(".live-entry").inputValue(),"Keep this / draft");
    assert.equal(await p.locator(".island").count(),2);
    await dock("people");
    await p.fill(".feed-query input","Kit Copper");
    assert.deepEqual(await p.locator(".directory-row strong").allInnerTexts(),["Kit Copper","Robin Lantern"]);
    await dock("todos");
    await p.fill(".feed-query input","Bring telescope");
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
    await p.waitForSelector("#map:visible");
    await p.locator("#map").focus();
    await p.keyboard.press("+");
    const zoom=await p.locator("#zoom").innerText();
    const undated=importNote({format_version:1,topic:"garden",title:"Undated log",source:{kind:"note"},
      text:"The greenhouse is open. </script><script>window.escaped=true</script>"});
    await p.waitForFunction(rev=>snapshot.archive.revision===rev,undated.revision);
    assert.equal(await p.locator("#zoom").innerText(),zoom);
    assert.equal(await p.evaluate(()=>window.documentID),documentID);
    assert.equal(await p.evaluate(()=>window.escaped),undefined);
    await dock("latest");
    await p.click('[data-mode="feed"]');
    await p.click('[data-filter="all"]');
    await p.getByText("Undated log",{exact:true}).last().click();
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
    for(const width of [320,390,768,1024,1440]){
      await p.setViewportSize({width,height:780});
      for(const view of ["today","todos","latest","capture","people","projects"]){
        await dock(view);
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),view+" overflows at "+width);
        assert(await p.locator("#imprint-panel").isVisible());
      }
    }
    assert.deepEqual(errors,[]);
    console.log("PASS five viewport widths and all six dashboard views, no browser errors");
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  try {cli(["service","stop"]);} finally {fs.rmSync(temp,{recursive:true,force:true});}
});
