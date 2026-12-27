// Browser test with synthetic data and simulated desktop commands.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"msedge",headless:true});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.clock.setFixedTime(new Date("2026-12-26T12:00:00"));
    await page.goto(process.env.QA_URL || "http://localhost:5188");
    const click=name=>page.getByRole("button",{name,exact:true}).first().click();
    const fill=(name,value)=>page.getByLabel(name).first().fill(value);
    await fill("Name","Test");await fill("Contact number","9876543210");
    await fill("Password","testdemo");await fill("Confirm","testdemo");
    await click("Create administrator");
    await page.locator("aside").waitFor();
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{
        const req=indexedDB.open("keyval-store");
        req.onsuccess=()=>resolve(req.result);
      });
      const tx=db.transaction("keyval","readwrite"),store=tx.objectStore("keyval"),read=store.get("academy-v11");
      read.onsuccess=()=>{
        const data=read.result,t=data.tables;

        t.Members=Array.from({length:17},(_,i)=>({id:String(i+1),name:"Student "+(i+1),photo:"local-photo:"+(i+1)}));
        t.Receipts=[{id:"20",mid:"1",name:"Swim",sessions:10,total:2000,payments:[],start:"2026-12-01",end:"2027-01-01"}];
        t.VisitStats=[];
        store.put(data,"academy-v11");
      };
      await new Promise(resolve=>tx.oncomplete=resolve);
      db.close();
    });
    await page.reload();await fill("User ID","AD100");await fill("Password","testdemo");await click("Sign in");
    await page.locator("aside").waitFor();
    await page.evaluate(()=>{
      window.calls=[];
      window.isTauri=true;
      let used=0;
      window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
        window.calls.push([cmd,args.request]);
        switch(cmd){
          case "member_photo":return "";
          case "history":{
            const r=args.request;
            if(r.directory){
              const ids=Array.from({length:17},(_,i)=>String(i+1));
              return {ids:r.page?ids.slice((r.page-1)*8,r.page*8):ids,prior:{},total:17};
            }
            return {rows:[],prior:{},total:used};
          }
          case "check_in":{
            used++;
            return {visit:{mid:"1",name:"Student 1",date:"2026-12-26",receipt:"20",sessionsLeft:10-used},used,end:"2027-01-01"};
          }
          case "save_excel":return "Synthetic.xlsx";
          default:throw Error("Unexpected command "+cmd);
        }
      }};
    });
    await click("Members");
    await page.getByRole("cell",{name:"Student 8",exact:true}).waitFor();
    assert.equal(await page.locator("tbody tr").count(),8);
    await click("3");
    await page.getByRole("cell",{name:"Student 17",exact:true}).waitFor();
    assert.equal(await page.locator("tbody tr").count(),1);
    await click("Export Excel");
    await page.getByText(/Saved to Synthetic/).waitFor();
    await click("Attendance");
    for(const left of [9,8]){
      await page.locator("#scan").fill("VA-1-20");
      await click("Mark attendance");
      await page.getByText(new RegExp(left+" sessions left")).waitFor();
    }
    const calls=await page.evaluate(()=>window.calls);
    assert(calls.some(([cmd,r])=>cmd==="history"&&r.directory&&r.page===0));
    const scans=calls.filter(([cmd])=>cmd==="check_in").map(([,r])=>r);
    assert.equal(scans.length,2);
    assert.equal(scans[1].expected,scans[0].expected+1);
    assert.equal(scans[1].mid,"1");
    assert.equal(scans[1].card,"20");
    assert(!calls.some(([cmd])=>cmd==="save_local"));
    console.log("Desktop bridge simulation passed for paging, export and repeated scans");
  }finally{await browser.close();}
})();
