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
        t.Receipts=[{...receipt,id:"1"},{...receipt,id:"2",end:"2026-12-10"},{...receipt,id:"3",sessions:1}];
        t.Attendance=[{id:"1",mid:"1",receipt:"3",date:"2026-11-22"}];
        store.put(data,"academy-v11");
      };
      await new Promise(resolve=>tx.oncomplete=resolve);
      db.close();
    });
    await page.reload();await fill("User ID","AD100");await fill("Password","testdemo");await click("Sign in");

    const checkReport=async amount=>{
      await click("Sales report");
      await page.getByRole("button",{name:new RegExp("Nov.*collections.*"+amount)}).waitFor();
      assert(!(await page.locator(".cash-summary").innerText()).includes("Refund"));
    };
    const open=async id=>{
      await click("Receipts");
      await click("More actions for receipt "+id);
      assert.equal(await page.getByText(/Refund payment|Cancel membership|Void incorrect receipt/).count(),0);
      await click("Delete incorrect entry");
    };
    const select=value=>page.getByLabel("Entry to delete").selectOption(value);
    await checkReport("9,000");
    await open("3");
    assert(await page.locator('option[value="whole"]').isDisabled());
    await click("Go back");
    await open("2");
    await select("1");
    await fill("Administrator password","testdemo");
    await click("Permanently delete payment");
    await page.locator(".receipt-list").waitFor();
    await checkReport("7,000");
    await open("1");
    await select("whole");
    await fill("Administrator password","testdemo");
    await click("Permanently delete receipt");
    await page.locator(".receipt-list").waitFor();
    await page.reload();await fill("User ID","AD100");await fill("Password","testdemo");await click("Sign in");
    await checkReport("4,000");
    console.log("Expired and completed packages, linked attendance, installment and receipt deletion passed");
  } finally {await browser.close();}
})();
