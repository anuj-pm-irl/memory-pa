// Use only the bundled example, with a separate temporary store and browser profile.
const {chromium} = require("playwright");
const {execFileSync} = require("node:child_process");
const {pathToFileURL} = require("node:url");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
assert(process.argv[2], "Pass a new output directory for the fictional screenshots");
const out = path.resolve(process.argv[2]);
fs.mkdirSync(out);
const dir = fs.mkdtempSync(path.join(os.tmpdir(),"imprint-screens-"));
const env={...process.env,MEMORY_PA_NO_UPDATE_CHECK:"1",MEMORY_PA_CONFIG:dir+"/config",MEMORY_PA_CACHE:dir+"/cache",MEMORY_PA_STORE:dir+"/store",GIT_ALLOW_PROTOCOL:"file"};
delete env.MEMORY_PA_MAC_UNLOCK;
function cli(...args){
  return JSON.parse(execFileSync("memory-pa",[...args,"--json"],{env,encoding:"utf8",cwd:dir}));
}
async function main(){
 cli("init","--from",path.join(__dirname,"../examples/workspace"));
 assert.equal(cli("validate").notes,18);
 const {launcher,url}=cli("service","start");
 const browser=await chromium.launch();
 try {
  const errors=[];
  const p=await browser.newPage({viewport:{width:1300,height:800},reducedMotion:"reduce",deviceScaleFactor:1.5});
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(r.url().startsWith("http")&&!r.url().startsWith(url+"/"))errors.push("external")});
  const dock=async view=>p.click('#imprint-rail [data-view="'+view+'"]');
  const shot=async(name,ms=350)=>{
    await p.mouse.move(8,770);
    await p.evaluate(()=>document.fonts.ready);
    await p.waitForTimeout(ms);
    await p.screenshot({path:path.join(out,"imprint-"+name+".png"),animations:"disabled"});
    console.log(name);
  };
  await p.goto(pathToFileURL(launcher).href);
  await p.waitForSelector('#overview');
  assert.equal(await p.locator('.island').count(),6);
  await p.click(".topic-hub");
  await p.getByText("Show all 17",{exact:true}).first().click();
  await shot("map",2000);
  await dock("people");
  await p.fill(".feed-query input","Happy Hogan");
  await p.click(".directory-row");
  await p.waitForSelector("#record-body .facts");
  await shot("person",2200);
  await p.click(".record-close");
  await dock("map");
  await dock("latest");
  await p.waitForSelector(".reading-card");
  await shot("latest",500);
  await p.click('[data-mode="feed"]');
  await p.click('[data-filter="all"]');
  await p.locator(".update-row").filter({hasText:/Breakfast in a blackout/i}).first().click();
  await p.click('#reader-tabs [data-tab="raw"]');
  await p.waitForSelector(".raw-text");
  await shot("source");
  await p.click("#reader-close");
  await dock("todos");
  await p.locator(".task-title").first().click();
  await p.waitForSelector('[data-state="done"]');
  await shot("tasks");
  await p.click('[data-state="done"]');
  await p.waitForSelector(".edit-confirm");
  await shot("confirm");
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  try{cli("service","stop")}finally{fs.rmSync(dir,{force:true,recursive:true})}
});
