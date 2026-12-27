// Synthetic data only. Keep financial totals and date boundaries deterministic.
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

        t.Members=[{id:"1",name:"Test",phone:"+919876543210"}];
        const receipt={mid:"1",name:"Swim",sessions:10,start:"2026-11-20",end:"2027-01-20",total:4500,
          payments:[{paid:1000,date:"2026-11-20",mode:"Cash"},{paid:2000,date:"2026-11-22",mode:"UPI"}]};
        t.Receipts=[{...receipt,id:"1"},{...receipt,id:"2"}];
        store.put(data,"academy-v11");
      };
      await new Promise(resolve=>tx.oncomplete=resolve);
      db.close();
    });
    await page.reload();await fill("User ID","AD100");await fill("Password","testdemo");await click("Sign in");

    const submit=async(action,confirm)=>{
      await click(action);
      await fill("Reason","Testing "+action);
      await fill("Administrator password","testdemo");
      if(action==="Refund payment")await page.getByRole("checkbox").check();
      await click(confirm);
      await page.getByText("Testing "+action,{exact:false}).first().waitFor();
    };
    for(const id of ["1","2"]){
      await click("Receipts");
      await click("More actions for receipt "+id);
      if(id==="1")await submit("Cancel membership","Confirm cancellation");
      else await submit("Void incorrect receipt","Confirm void");
    }
    await submit("Refund payment","Record full refund");
    await click("Sales report");
    await page.getByRole("button",{name:/Nov.*collections.*3,000/}).waitFor();
    await page.getByRole("button",{name:/Dec.*refunds.*3,000/}).waitFor();
    assert.match(await page.locator(".cash-summary").innerText(),/Net collections[^0-9]+0/i);
    console.log("Cancellation, void, full refund and monthly totals passed");
  } finally {await browser.close();}
})();
