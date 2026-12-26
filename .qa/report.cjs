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
        t.Members=[{id:"1",name:"Test",dob:"1999-12-26",snapshotBalance:9999},{id:"2",name:"Guest",snapshotBalance:550}];
        const receipt={mid:"1",name:"Adult beginner",sessions:10,start:"2026-12-10",end:"2027-01-10",total:4500,
          payments:[{paid:3000,executive:"Meera",date:"2026-12-26"}]};
        t.Receipts=[{...receipt,id:"1"},{...receipt,id:"2",cancel:true},
          {...receipt,id:"3",name:"Kids learn to swim",end:"2026-11-30",start:"2026-11-01",total:0,payments:[]}];
        t.Enquiries=[{id:"1",mid:"1"},{id:"2",name:"Visitor",phone:"+919876543210",appointment:"2026-12-26T15:30"}];
        t.BalanceHistory=[{date:"2026-12-26",paid:1000,executive:"Ravi"},{date:"2025-12-31",paid:6000}];
        t.Expenses=[{date:"2026-12-26",category:"Salary",paise:100000},{date:"2026-12-26",category:"Rent",paise:25000}];
        t.Sales=Array.from({length:12},(_,i)=>{
          const date="2026-"+String(i+1).padStart(2,"0")+"-01";
          t.Expenses.push({date,paise:(i+3)*300000});
          return {date,total:(i+1)*10000,executive:["Ravi","Meera","Sam"][i%3]};
        });
        store.put(data,"academy-v11");
      };
      await new Promise(resolve=>tx.oncomplete=resolve);
      db.close();
    });
    await page.reload();await fill("User ID","AD100");await fill("Password","testdemo");await click("Sign in");
    await page.getByText(/Collected today.*4,000/).waitFor();
    await click("Absent 7 days 1");
    await page.getByText("No check-in").waitFor();
    await click("Member occasions 1");
    await page.getByRole("cell",{name:"Birthday"}).waitFor();
    await click("Appointments 1");
    await page.getByRole("cell",{name:"15:30"}).waitFor();
    await page.setViewportSize({width:1024,height:800});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:__dirname+"/target/overview.png"});
    await page.setViewportSize({width:1280,height:720});
    await click("Sales report");
    const cards=page.locator(".finance-cards strong");
    await cards.first().waitFor();
    assert.deepEqual(await cards.allTextContents(),["₹4,000","₹1,250","₹2,050","₹1,24,000","₹7,84,000"]);
    assert.deepEqual(await page.locator(".academy-counts strong").allTextContents(),["1","1","1","0","1"]);
    for(const width of [1024,1440]){
      await page.setViewportSize({width,height:1000});
      const view=page.locator(".academy-analytics");
      assert(await view.evaluate(el=>el.scrollWidth<=el.clientWidth));
      if(process.env.CHECK_REPORT) await view.screenshot({path:".qa/target/analytics-"+width+".png"});
    }
    const month=page.getByRole("button",{name:/Dec collections/});
    await month.click();
    assert.match(await page.locator(".cash-summary").innerText(),/Cash profit.*80,750.*65.1%/);
    assert.match(await page.locator(".cost-mix").innerText(),/Salary.*2.3%/);
    await month.click();
    await page.getByLabel("Report year").selectOption("2025");
    await page.locator(".cash-summary").getByText("₹6,000").first().waitFor();
    assert.equal(await cards.last().textContent(),"₹7,84,000");
    console.log("Verified collections, expenses, outstanding fees, enrollment counts, year filtering and layout");
    await click("WhatsApp templates");
    await click("Add template");
    await fill("Template name","Registration");
    await page.locator(".wa-config textarea").fill("Hello {name} from {academy}");
    assert(await page.getByRole("button",{name:"Save template"}).isDisabled());
    await fill("Template name","Pool update");
    await click("Save template");
    await page.getByText("Template saved.").waitFor();
    await click("Overview");
    await click("WhatsApp templates");
    const selector=page.getByLabel("Message template");
    await selector.selectOption({label:"Pool update"});
    assert.equal(await page.locator(".wa-config textarea").inputValue(),"Hello {name} from {academy}");
    await selector.selectOption("enquiry");
    const input=page.getByLabel("Template image",{exact:true});
    const preview=page.getByAltText("Template preview");
    await input.setInputFiles(__dirname+"/target/overview.png");
    await preview.waitFor();
    await click("Save template");
    await page.getByText("Template saved.").waitFor();
    await click("Overview");
    await click("WhatsApp templates");
    assert.equal(await preview.count(),0);
    await selector.selectOption("enquiry");
    await preview.waitFor();
    await page.evaluate(()=>{
      window.open=url=>{window.draft=url};
      Object.defineProperty(navigator,"clipboard",{value:{write:async items=>{window.png=(await items[0].getType("image/png")).size}}});
    });
    await click("Open WhatsApp");
    await click("Copy image and open WhatsApp");
    await page.waitForFunction(()=>window.png>0 && window.draft.includes("Visitor"));
    await click("Close");
    await click("Remove image");
    await click("Save template");
    await page.getByText("Template saved.").waitFor();
    assert.equal(await preview.count(),0);
    console.log("Template image persistence, isolation, clipboard draft and removal passed");
  } finally {await browser.close();}
})();
