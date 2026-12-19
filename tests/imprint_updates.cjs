// A local, fictional future release. No browser request or release lookup leaves the device.
const {chromium,firefox,webkit}=require("playwright");
const {execFileSync}=require("node:child_process");
const {pathToFileURL}=require("node:url");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const engine={chromium,firefox,webkit}[process.env.IMPRINT_TEST_BROWSER||"chromium"];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"imprint-updates-"));
const env={...process.env,MEMORY_PA_CONFIG:dir+"/config",MEMORY_PA_CACHE:dir+"/cache",
  MEMORY_PA_UPDATE_STATE:dir+"/updates.json",MEMORY_PA_STORE:dir+"/store",
  GIT_ALLOW_PROTOCOL:"file",MEMORY_PA_NO_UPDATE_CHECK:"0"};
delete env.MEMORY_PA_MAC_UNLOCK;
function cli(...args){
  return JSON.parse(execFileSync("memory-pa",[...args,"--json"],{env,encoding:"utf8",cwd:dir}));
}
const read=()=>JSON.parse(fs.readFileSync(env.MEMORY_PA_UPDATE_STATE,"utf8"));
async function main(){
  cli("init","--from",path.join(__dirname,"../examples/workspace"));
  const original=cli("validate");
  const installed=cli("skill").version;
  const [major,minor,patch]=installed.split(".").map(Number);
  const latest=[major,minor,patch+1].join(".");
  const next=[major,minor,patch+2].join(".");
  const now=Math.floor(Date.now()/1000);
  const fixture={format:1,installed,latest,checked_at:now,attempted_at:now,failed:false,
    manifest:{minimum_reader:installed,minimum_python:"3.11",workspace_change:"managed",workspace_format:1,
      highlights:["Jump from a name on the map to the original conversation.",
        "See upcoming tasks grouped by the people you’re meeting.",
        "Keep your reading position when a new note arrives."]}};
  function write(data){fs.writeFileSync(env.MEMORY_PA_UPDATE_STATE,JSON.stringify(data));}
  write(fixture);
  const browser=await engine.launch();
  try {
    const errors=[];
    const p=await browser.newPage({viewport:{width:1300,height:800},reducedMotion:"reduce",deviceScaleFactor:1.5});
    p.setDefaultTimeout(9000);
    p.on("pageerror",e=>errors.push(e.message));
    p.on("request",r=>{
      if (r.url().startsWith("http")&&!r.url().startsWith("http://127.0.0.1:")) errors.push("external");
    });
    const open=async()=>{
      const {launcher}=cli("service","start");
      await p.goto(pathToFileURL(launcher).href);
      await p.waitForSelector("#overview");
      await p.click(".update-badge");
      await p.waitForSelector(".update-panel[open]");
    };
    const panel=p.locator(".update-panel");
    const shot=async name=>{
      if (process.argv[2]) {
        await p.mouse.move(5,5);
        await p.evaluate(()=>document.fonts.ready);
        await p.screenshot({path:path.join(process.argv[2],"imprint-"+name+".png"),animations:"disabled"});
      }
    };
    await open();
    assert.equal(await panel.locator("li").count(),3);
    assert((await panel.innerText()).includes(latest));
    assert.equal(read().notified,undefined);
    await shot("updates");
    await p.keyboard.press("Escape");
    await p.waitForSelector(".update-panel",{state:"hidden"});
    await p.click('[aria-label="Memory sync"]');
    await p.click(".update-shortcut");
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{
      writeText:async value=>{window.copiedRequest=value;}
    },configurable:true}));
    await panel.locator(".solid-action").click();
    const request=await p.evaluate(()=>window.copiedRequest);
    assert(request.includes(latest)&&request.includes("Ask before installing")&&!request.includes("conversation"));
    await panel.getByText("Remind me in a week").click();
    await p.waitForSelector(".update-badge",{state:"detached"});
    assert.equal(read().snoozed,latest);
    assert.equal(cli("update","check","--notify").should_notify,false);
    assert.equal(cli("update","check").status,"snoozed");
    cli("service","stop");
    write({...read(),latest:next});
    await p.setViewportSize({width:375,height:667});
    await open();
    await shot("updates-phone");
    assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:undefined,configurable:true}));
    await panel.locator(".solid-action").click();
    assert((await panel.locator("textarea").inputValue()).includes(next));
    await panel.getByText("Skip this version").click();
    await p.waitForSelector(".update-badge",{state:"detached"});
    assert.equal(read().dismissed,next);
    assert.equal(cli("update","check","--notify").should_notify,false);
    assert.deepEqual(cli("validate"),original);
    assert.deepEqual(errors,[]);
    console.log("PASS release notice, reminder, next version, copy, skip, mobile, unchanged workspace");
  } finally {
    await browser.close();
    cli("service","stop");
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;})
  .finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
