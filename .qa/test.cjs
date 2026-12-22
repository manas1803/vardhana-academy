const { chromium } = require("playwright-core");
(async () => {
  const b = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(5000);
    p.on("dialog", async (d) => {
      console.log(d.message());
      await d.accept();
    });
    p.on("pageerror", (e) => console.log(e.message));
    await p.addInitScript(() => {
      window.print = () => {};
      window.open = url => { window.draft = url };
      window.fileSharing = true;
      Object.defineProperty(navigator,"canShare",{value:()=>window.fileSharing});
      Object.defineProperty(navigator,"share",{value:async ({files,text})=>{
        window.payload={names:files.map(f=>f.name),types:files.map(f=>f.type),text};
      }});
    });
    await p.goto("http://localhost:5188");
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const fill = (k, v) => p.getByLabel(k).first().fill(v);
    const choose = (k) => p.getByLabel(k).first().selectOption({ index: 1 });
    const contact = () => fill("Contact number", "9876543210");
    await fill("Name", "Test");
    await contact();
    const assertId = async (expected) => {
      const id = p.getByLabel("User ID");
      if (await id.isEditable() || await id.inputValue() !== expected)
        throw new Error("Expected read-only ID " + expected);
    };
    await assertId("AD100");
    await p.getByText("+91", { exact: true }).waitFor();
    await fill("Password", "testdemo");
    await fill("Confirm", "testdemo");
    await click("Create administrator");
    await click("Members");
    if (await p.locator("aside").getByRole("button", { name: "Enrollment", exact: true }).count())
      throw new Error("Separate Enrollment tab still visible");
    await click("Add member");
    await p.locator("aside button.selected").filter({ hasText: "Members" }).waitFor();
    const main = p.locator("main");
    await main.getByRole("button", { name: "Save member" }).waitFor();
    if (await main.getByRole("button", { name: /Staff registration|Add Course/ }).count())
      throw new Error("Unexpected setup shortcut in Enrollment");
    for (const [role, login] of [["User", "US100"], ["Admin", "AD101"], ["User", "US101"]]) {
      await click("User registration");
      await click("New");
      await p.getByLabel("Authority").selectOption({ label: role });
      await assertId(login);
      await fill("Name", login + " account");
      await fill("Contact number", "+91 98765 43210");
      await fill("Password", "testdemo");
      await fill("Confirm", "testdemo");
      await click("Save");
      await p.getByRole("cell", { name: login, exact: true }).waitFor();
    }
    await p.getByText("+919876543210", { exact: true }).first().waitFor();
    await click("Add Course Name");
    await click("New");
    await fill("Course name", "Swimming");
    await fill("Validity days", "60");
    await fill("Sessions", "20");
    await fill("Fees", "5000");
    await click("Save");
    await click("Staff registration");
    await click("New");
    await fill("Name", "Coach");
    await contact();
    await click("Save");
    await click("Enquiries");
    await click("Add enquiry");
    if (await p.getByLabel("Referral person").count()) throw Error("Unexpected referral person field");
    await contact();
    await fill("Name", "Swimmer");
    await choose("Enquiry for");
    await choose("Rating");
    await fill("Next follow-up", "2026-01-01");
    await click("Save");
    await click("Overview");
    await click("Follow up");
    await fill("Add follow-up note", "Ready to enroll");
    await click("Save");
    await click("Edit");
    await p.getByText(/Ready to enroll/).waitFor();
    if (await p.getByLabel("Referral person").count()) throw Error("Unexpected referral person on edit");
    await click("Cancel");
    await click("Convert");
    await p.getByRole("button", { name: "Save member and enroll" }).waitFor();
    const whatsapp = p.getByLabel(/WhatsApp.*QR card/);
    const sms = p.getByLabel(/SMS.*attendance/);
    if (await whatsapp.count() || await sms.count())
      throw new Error("Member consent must start off");
    await p.getByText(/Please provide WhatsApp number/).waitFor();

    await choose("Instructor");
    await choose("Days");
    await choose("Timing");
    await fill("Amount paid", "4000");
    await fill("Next payment", "2099-01-15");
    await click("Save member and enroll");
    const draft = async (action,expected) => {
      await click(action);
      const url = new URL(await p.evaluate(()=>window.draft));
      if(url.origin!=="https://wa.me" || url.pathname!=="/919876543210" ||
          !expected.test(url.searchParams.get("text"))) throw new Error("Incorrect WhatsApp draft");
    };
    const checkPDFs=async (receipt)=>{
      await click("Share both PDFs");
      const data=await p.evaluate(()=>window.payload);
      const stamp="[0-9]{2}-[0-9]{2}-[0-9]{4}_[0-9]{2}-[0-9]{2}-(AM|PM)";
      if(data.text!=="Welcome to Vardhana Academy" || data.names.length!==2 ||
        data.types.some(t=>t!=="application/pdf") ||
        !new RegExp("^Swimmer "+receipt+"[(]"+stamp+"[)][.]pdf$").test(data.names[0]) ||
        !new RegExp("^Swimmer _MemberCard_"+stamp+"[.]pdf$").test(data.names[1]))
          throw Error(JSON.stringify(data));
      console.log(data.names);
      for(const name of data.names){
        const downloading=p.waitForEvent("download");
        await p.getByRole("link",{name,exact:true}).click();
        const file=await downloading;
        if(file.suggestedFilename()!==name)throw Error("Changed PDF name");
        await file.saveAs(".qa/target/pair"+receipt+"/"+name);
      }
    };
    await checkPDFs(1);
    await p.evaluate(()=>window.fileSharing=false);
    console.log(await p.locator(".paper").innerText());
    const qrImage = await p
      .locator(".paper svg")
      .evaluate((el) => new XMLSerializer().serializeToString(el));
    await p.evaluate((svg) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 320;
        const image = new Image();
        image.src =
          "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        await image.decode();
        const ctx = canvas.getContext("2d");
        const paint = () => ctx.drawImage(image, 0, 0, 320, 320);
        paint();
        setInterval(paint, 100);
        return canvas.captureStream(10);
      };
    }, qrImage);
    await click("Balance payment");
    await choose("Receipt");
    await fill("Amount paid", "1000");
    await click("Record payment");
    await draft("Open WhatsApp", /^Welcome to Vardhana Academy$/);
    await p.locator(".paper").waitFor();
    await click("Attendance");
    await click("Scan with camera");

    await p.getByText("1 walk-ins").waitFor();
    await draft("WhatsApp update", /19 sessions remaining.*59 days/);
    await p.reload();
    await fill("User ID", "AD100");
    await fill("Password", "testdemo");
    await click("Sign in");
    await click("User registration");
    await click("New");
    await assertId("US102");
    await p.getByLabel("Authority").selectOption({ label: "Admin" });
    await assertId("AD102");
    await click("Attendance");
    console.log(await p.locator("tbody").innerText());
    await p.getByRole("cell", { name: "19", exact: true }).waitFor();
    await click("Overview");
    await p.getByRole("button", { name: /Attendance today.*1/ }).waitFor();
    await click("Members");
    const summaryCells=await p.getByRole("row").filter({hasText:"Swimmer"}).locator("td").allTextContents();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(summaryCells[2]) || summaryCells[3]!=="₹0" || summaryCells[4]!=="Active")
      throw Error("Incorrect enrollment summary");
    await click("Edit");
    if (await whatsapp.count() || await sms.count())
      throw new Error("Member permissions not saved");
    await fill("Contact number", "9876543211");
    if (await whatsapp.count() || await sms.count())
      throw new Error("Changed phone retained consent");
    await click("Cancel");
    await click("Smart card");
    await click("View QR");
    await p.locator(".paper svg").waitFor();
    await click("Enquiries");
    await click("Add enquiry");
    await contact();
    await fill("Name", "Sibling");
    await choose("Enquiry for");
    await choose("Rating");
    await click("Save");
    await click("Members");
    await click("Add member");
    await contact();
    await choose("Add from enquiry");

    await click("Existing member");
    await click("New member");
    await p.getByLabel("Save member only").check();
    await click("Save member");
    await p.getByText("Sibling", { exact: true }).waitFor();
    await click("Enroll");
    await p.getByText(/No active enrollment/).waitFor();
    await click("Staff registration");
    await click("New");
    await fill("Name", "Second");
    await contact();
    await click("Save");
    await click("Instructor report");
    await p.getByLabel("Instructor").selectOption({ label: "Coach" });
    await p.getByText(/1 students.*1 enrollments.*1 check-ins/).waitFor();
    await click("Reassign");
    await choose("Instructor");
    await click("Save receipt");
    await p.locator(".paper").waitFor();
    await click("Instructor report");
    await p.getByLabel("Instructor").selectOption({ label: "Coach" });
    await p.getByText(/0 students.*0 enrollments.*1 check-ins/).waitFor();
    await p.getByLabel("Instructor").selectOption({ label: "Second" });
    await p.getByText(/1 students.*1 enrollments.*0 check-ins/).waitFor();
    await click("Attendance");
    await fill("Scan", "1000");
    await click("Mark attendance");
    await p.getByText("1 walk-ins").waitFor();
    await click("Delete");
    await p.getByText("0 walk-ins").waitFor();
    await fill("Scan", "1000");
    await click("Mark attendance");
    await p.getByText("1 walk-ins").waitFor();
    // Move forward two days so the enrollment covers yesterday.
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const backfill = tomorrow.toLocaleDateString("sv-SE");
    const later = new Date(tomorrow);
    later.setDate(later.getDate() + 1);
    await p.clock.setFixedTime(later);
    await click("Overview");
    await click("Attendance");
    const visitDate = p.locator('form input[type="date"]');
    await visitDate.fill(backfill);
    await fill("Scan", "1000");
    await click("Mark attendance");
    await p.getByRole("status").filter({ hasText: backfill }).waitFor();
    if ((await visitDate.inputValue()) !== backfill)
      throw new Error("Attendance lost the selected backfill date");
    await p.getByRole("cell", { name: "18", exact: true }).waitFor();
    console.log("Six-tab checks passed");
    await click("Validity extension");
    await choose("Receipt");
    await fill("Extension days", "5");
    await fill("Extension reason", "Holiday");
    await click("Extend validity");
    await p.locator(".paper").waitFor();
    await click("Daily sales");
    await fill("Name", "Visitor");
    await contact();
    await fill("Cap", "2");
    await p.getByText("Total & print", { exact: false }).click();
    await p.locator(".paper").waitFor();
    console.log(await p.locator(".paper").innerText());
    await click("New sale");
    await p.getByText(/Sales in range.*400/).waitFor();
    await click("Members");
    await p.getByRole("row").filter({ hasText: "Sibling" })
      .getByRole("button", { name: "Enroll", exact: true }).click();
    await choose("Course name");
    await choose("Instructor");
    await choose("Days");
    await choose("Timing");
    await fill("Amount paid", "5000");
    await click("Submit Enrollment");
    await p.locator(".paper").filter({ hasText: /Sibling.*MID 1001/s }).waitFor();
    await p.locator(".wa-panel a").first().waitFor();
    if (!await p.getByRole("button",{name:/Share both PDFs|Open WhatsApp/}).count())
      throw Error("Expected WhatsApp sharing by default");
    const nearExpiry = new Date();
    nearExpiry.setDate(nearExpiry.getDate()+57);
    await p.clock.setFixedTime(nearExpiry);
    await click("Overview");
    if (await p.getByText("WhatsApp reminder").count()) throw Error("Countdown must be SMS only");
    await p.getByRole("row").filter({hasText:"Swimmer"}).getByRole("button",{name:"Renew",exact:true}).click();
    await fill("Amount paid","5000");
    await click("Submit Enrollment");
    await checkPDFs(3);
    // Exercise the Windows fallback with file writes and WhatsApp intercepted.
    await p.evaluate(()=>{
      window.isTauri=true;
      window.fileSharing=false;
      window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
        if(cmd==="export_documents"){
          window.pdfExport={names:args.names,copy:args.copy,
            pdf:args.contents.map(v=>atob(v).startsWith("%PDF-"))};
          return {folder:"Test Downloads",copied:true};
        }
        if(cmd.includes("open_url")){window.testLink=args.url;return;}
        throw Error("Unexpected command "+cmd);
      }};
    });
    await click("Members");
    await p.getByRole("row").filter({hasText:"Swimmer"}).getByRole("button",{name:"Smart card"}).click();
    await click("View QR");
    await click("Copy PDFs and open WhatsApp");
    await p.getByText(/Both PDFs copied/).waitFor();
    const exported=await p.evaluate(()=>({pair:window.pdfExport,url:window.testLink}));
    if(!exported.pair.copy || exported.pair.names.length!==2 || !exported.pair.pdf.every(Boolean) ||
       new URL(exported.url).searchParams.get("text")!=="Welcome to Vardhana Academy")
      throw Error("Failed desktop PDF copy and WhatsApp fallback");
    console.log("Manual WhatsApp drafts, default sharing, QR export and SMS-only renewal passed");
    await p.reload();
    const signIn=async id=>{
      await fill("User ID",id);
      await fill("Password","testdemo");
      await click("Sign in");
      await click("Members");
    };
    await signIn("US100");
    if(await p.getByRole("button",{name:/Deactivate|Reactivate|Permanently delete/}).count())
      throw Error("Member administration exposed to user");
    await click("Sign out");
    await signIn("AD100");
    const row=p.getByRole("row").filter({hasText:"Swimmer"});
    const memberAction=async name=>row.getByRole("button",{name,exact:true}).click();
    await memberAction("Deactivate");
    await row.getByText("Inactive",{exact:true}).waitFor();
    if(await row.getByRole("button",{name:"Enroll",exact:true}).count())throw Error("Inactive enrollment");
    await click("Attendance");
    for(const id of ["1000","VA-1000-1"]){
      await fill("Scan",id);
      const dialog=p.waitForEvent("dialog");
      await click("Mark attendance");
      if(!(await dialog).message().includes("inactive"))throw Error("Inactive visit allowed");
    }
    await p.reload();
    await signIn("AD100");
    await p.getByLabel("Member status").selectOption("inactive");
    await memberAction("Reactivate");
    await row.getByRole("button",{name:"Enroll",exact:true}).waitFor();
    await click("Attendance");
    await fill("Scan","1000");
    await click("Mark attendance");
    await p.getByText("1 walk-ins").waitFor();
    await click("Members");
    await memberAction("Permanently delete");
    await p.getByText(/2 enrollment receipts/).waitFor();
    await click("Cancel");
    await memberAction("Permanently delete");
    await fill("Administrator password","wrong");
    await click("Confirm permanent deletion");
    await p.getByText("Incorrect administrator password.").waitFor();
    await fill("Administrator password","testdemo");
    await click("Confirm permanent deletion");
    await p.getByText("MID 1000 permanently deleted.").waitFor();
    await p.reload();
    await signIn("AD100");
    await p.getByRole("cell",{name:"Sibling",exact:true}).waitFor();
    if(await row.count())throw Error("Deleted member still visible");
    await click("Attendance");
    await p.getByText("0 walk-ins").waitFor();
    console.log("Member lifecycle, persisted permissions, wrong password and shared phone passed");
  } finally {
    await b.close();
  }
})();
