const { chromium } = require("playwright-core");
(async () => {
  const b = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(20000);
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
    await p.goto(process.env.QA_URL || "http://localhost:5188", {timeout:30000});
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
    await click("WhatsApp templates");
    const template = p.getByLabel("Message template");
    await template.selectOption("follow");
    await p.locator(".wa-config textarea").fill("Hi {unknown}");
    if(await p.getByText("Save template",{exact:true}).isEnabled()) throw Error("Invalid field accepted");
    await p.locator(".wa-config textarea").fill("Welcome {name}!");
    await p.getByText("Welcome Ananya!",{exact:true}).waitFor();
    await click("Save template");
    await p.getByText("Template saved.").waitFor();
    await click("Overview");
    await click("WhatsApp templates");
    await template.selectOption("follow");
    await p.getByText("Welcome Ananya!",{exact:true}).waitFor();
    const checkGSTIN = async () => {
      const input = p.getByLabel("GSTIN", {exact:true});
      if(await input.isEditable() || await input.inputValue() !== "29AKHPR7393G1ZG")
        throw Error("Incorrect payment GSTIN");
    };
    await click("GST settings");
    await checkGSTIN();
    if(await p.getByLabel(/GST \(%\)/).inputValue() !== "5") throw Error("Expected 5% inclusive GST default");
    await fill("GST (%)", "12.5");
    await click("Save GST rate");
    await click("GST settings");
    if(await p.getByLabel(/GST \(%\)/).inputValue() !== "12.5") throw Error("GST rate not saved");
    await fill("GST (%)", "5");
    await click("Save GST rate");
    await click("Instructor days");
    await click("New");
    await click("Save");
    await p.getByText("Select at least one weekday.").waitFor();
    await click("Select all days");
    await click("Save");
    await p.getByText("This schedule already exists.").waitFor();
    await click("Clear days");
    for(const day of ["Friday","Monday","Wednesday"]) await p.getByLabel(day,{exact:true}).check();
    await click("Save");
    await p.getByRole("cell",{name:"Monday, Wednesday, Friday"}).waitFor();
    await p.getByRole("row").filter({hasText:"Tuesday – Sunday"}).getByText("Edit").click();
    if(await p.locator("fieldset :checked").count()!==6) throw Error("Day range failed to load");
    await click("Cancel");
    await click("Instructor timings");
    await click("New");
    await fill("Start time","11:00");
    for(const end of ["11:00","10:00"]){
      await fill("End time",end);
      await click("Save");
      await p.getByText(/End time must be later/).waitFor();
    }
    await fill("End time","12:00");
    await click("Save");
    await p.getByText("This schedule already exists.").waitFor();
    await fill("Start time","11:30");
    await fill("End time","12:15");
    await click("Save");
    await p.getByRole("row").filter({hasText:"11:30 AM – 12:15 PM"}).getByText("Edit").click();
    if(await p.getByLabel("End time").inputValue()!=="12:15") throw Error("Time failed to load");
    await click("Save");
    await click("Members");
    if (await p.locator("aside").getByRole("button", { name: "Enrollment", exact: true }).count())
      throw new Error("Separate Enrollment tab still visible");
    await click("Add member");
    await p.locator("aside button.selected").filter({ hasText: "Members" }).waitFor();
    const main = p.locator("main");
    await main.getByRole("button", { name: "Save member", exact:true }).waitFor();
    if (await main.getByRole("button", { name: /Staff registration|Add Course/ }).count())
      throw new Error("Unexpected setup shortcut in Enrollment");
    for (const [role, login, remove] of [["User", "US100", true], ["User", "US100"], ["Admin", "AD101"], ["User", "US101"]]) {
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
      const columns = await p.locator("thead th").allTextContents();
      if (columns[0] !== "ID" || columns.some(c => c.toLowerCase() === "login"))
        throw Error("Expected a single account ID column");
      const ids = await p.locator("tbody tr td:first-child").allTextContents();
      if (!ids.includes(login) || !ids.every(id => /^(AD|US)\d+$/.test(id)))
        throw Error("User registration must display login IDs only");
      if (remove) {
        const row = p.getByRole("row").filter({hasText:login});
        await row.getByRole("button", {name:"Delete", exact:true}).click();
        await row.waitFor({state:"detached"});
      }
    }
    await p.getByText("+919876543210", { exact: true }).first().waitFor();
    await click("Add Course Name");
    await click("New");
    await fill("Course name", "Swimming");
    await fill("Validity days", "60");
    await fill("Sessions", "20");
    await fill("Fees", "5000");
    await fill("Max discount","500");
    await click("Save");
    await click("Staff registration");
    await click("New");
    const checkStaffId = async expected => {
      const input = p.getByLabel("Staff ID");
      if (await input.isEditable() || await input.inputValue() !== expected)
        throw Error("Expected read-only Staff ID " + expected);
    };
    await checkStaffId("ST100IN");
    await p.getByLabel("Designation").selectOption({label:"Housekeeping"});
    await checkStaffId("ST100HO");
    await p.getByLabel("Designation").selectOption({label:"Instructor"});
    await fill("Name", "Coach");
    await fill("Salary ₹","15000");
    await contact();
    await click("Save");
    await p.locator("#staff-qr").waitFor();
    await click("Expenses");
    await click("Staff salaries");
    await click("Pay by staff ID");
    await fill("Staff ID","ST999IN");
    if(await p.getByRole("button",{name:"Save payment"}).count()) throw Error("Unrecognized staff ID");
    await fill("Staff ID","st100in");
    for (const [label,value] of [["Staff name","Coach"],["Designation","Instructor"],["Fixed salary","15000"]]) {
      const field=p.getByLabel(label).first();
      if(await field.inputValue()!==value || await field.isEditable()) throw Error("Staff lookup "+label);
    }
    if(await p.getByLabel("Amount paid").inputValue()!=="15000") throw Error("Missing salary default");
    await fill("OT units","2");
    await fill("Incentives","3");
    if(await p.getByLabel("Amount paid").inputValue()!=="15800") throw Error("Incorrect gross salary");
    await fill("OT units","-1");
    if(await p.getByRole("button",{name:"Save payment"}).isEnabled()) throw Error("Negative OT accepted");
    await fill("OT units","2");
    await fill("Amount paid","5000");
    await click("Save payment");
    await p.getByText("Partly paid",{exact:true}).waitFor();
    await click("Salary rates");
    if(await p.getByLabel("Rate per OT").inputValue()!=="100" ||
      await p.getByLabel("Rate per incentive").inputValue()!=="200") throw Error("Wrong payroll defaults");
    await fill("Rate per OT","125");
    await fill("Rate per incentive","250");
    await click("Save salary rates");
    await click("Record payment");
    await p.getByLabel(/OT units.*100/).waitFor();
    await p.getByLabel(/Incentives.*200/).waitFor();
    if(await p.getByLabel("Amount paid").inputValue()!=="10800") throw Error("Wrong remaining salary");
    await fill("Amount paid","10800.01");
    if(await p.getByRole("button",{name:"Save payment"}).isEnabled()) throw Error("Salary overpayment allowed");
    await fill("Amount paid","10800");
    await click("Save payment");
    await p.getByRole("cell",{name:"Paid",exact:true}).waitFor();
    await click("All expenses");
    await click("Add expense");
    await p.getByLabel("Expense category").selectOption("Pool chemicals");
    await fill("Paid to","Pool supplies");
    await fill("Amount paid","1200.50");
    await click("Save payment");
    await p.getByText("₹17,000.5",{exact:true}).waitFor();
    const supplies = p.getByRole("row").filter({hasText:"Pool supplies"});
    await supplies.getByRole("button",{name:"Edit"}).click();
    await fill("Amount paid","1100");
    await click("Save payment");
    await p.getByText("₹16,900",{exact:true}).waitFor();
    await p.reload();
    await fill("User ID","AD100");
    await fill("Password","testdemo");
    await click("Sign in");
    await click("Expenses");
    await p.getByText("₹16,900",{exact:true}).waitFor();
    await click("Salary rates");
    if(await p.getByLabel("Rate per OT").inputValue()!=="125" ||
      await p.getByLabel("Rate per incentive").inputValue()!=="250") throw Error("Rates did not persist");
    await click("Expenses");
    await p.getByLabel("Filter category").selectOption("Pool chemicals");
    if(await p.locator("tbody tr").count()!==1) throw Error("Incorrect expense filter");
    await supplies.getByRole("button",{name:"Delete"}).click();
    await p.getByText("No matching records.").waitFor();
    console.log("Salary payments, balance, limits, expense totals, edit, reload and deletion passed");
    await click("Staff registration");
    if(await p.getByText(/MSG91|Attendance SMS settings/).count()) throw Error("Unexpected SMS controls");
    await p.keyboard.type("VA-ST-100");
    await p.keyboard.press("Enter");
    await p.getByText("Staff check-in successful").waitFor();
    await click("Staff attendance");
    await p.getByRole("cell",{name:"ST100IN"}).waitFor();
    await click("Enquiries");
    await click("Add enquiry");
    if (await p.getByLabel("Referral person").count()) throw Error("Unexpected referral person field");
    await contact();
    await fill("Name", "Swimmer");
    await choose("Enquiry for");
    await choose("Rating");
    await fill("Next follow-up", "2026-01-01");
    await click("Save");
    await p.waitForFunction(()=>window.draft && new URL(window.draft).searchParams.get("text").includes("enquiring"));
    await p.evaluate(()=>window.draft=null);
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
    if (await p.getByText(/Please provide WhatsApp number|Additional details and photo|Occupation|Trade name/i).count())
      throw Error("Obsolete member fields");
    if(await p.getByLabel(/^(Age|Joining date|Payment details)/).count()) throw Error("Obsolete fields");
    await choose("Gender");

    await choose("Instructor");
    await choose("Days");
    await choose("Timing");
    await checkGSTIN();
    await fill("Discount ₹", "500");
    await p.getByText("Subtotal ₹4,285.71 · Included GST (5%) ₹214.29 · Total ₹4,500").waitFor();
    await fill("Amount paid","3000");
    await p.getByText(/Before GST ₹2,857.14.*Included GST \(5%\) ₹142.86.*Balance · ₹1,500/).waitFor();
    await fill("Discount ₹", "0");
    await fill("Amount paid", "4000");
    await fill("Next payment", "2099-01-15");
    if (await p.locator("#save-whatsapp").count()) throw Error("Unexpected WhatsApp submit button");
    await click("Save member and enroll");
    await p.getByRole("button",{name:"Open WhatsApp Web",exact:true}).waitFor();
    if (await p.evaluate(()=>window.draft)) throw Error("Enrollment opened WhatsApp");
    const draft = async (action,expected) => {
      await click(action);
      const url = new URL(await p.evaluate(()=>window.draft));
      const correctChat = action === "Open WhatsApp Web"
        ? url.origin==="https://web.whatsapp.com" && url.pathname==="/send" && url.searchParams.get("phone")==="919876543210"
        : url.origin==="https://wa.me" && url.pathname==="/919876543210";
      if(!correctChat ||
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
    await p.locator(".paper").filter({hasText:"Paid ₹4,000 · Before GST ₹3,809.52 · Included GST ₹190.48"}).waitFor();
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
    await click("GST settings");
    await fill("GST (%)","0");
    await click("Save GST rate");
    await click("Balance payment");
    await choose("Receipt");
    await checkGSTIN();
    await fill("Amount paid", "1000");
    await p.getByText(/Included GST \(5%\) ₹47.62/).waitFor();
    await click("Record payment");
    await p.locator(".paper").filter({hasText:"Paid ₹5,000 · Before GST ₹4,761.9 · Included GST ₹238.1"}).waitFor();
    await draft("Open WhatsApp Web", /^Welcome to Vardhana Academy$/);
    await p.locator(".paper").waitFor();
    await click("Members");
    await click("Add member");
    const draftName = p.getByLabel(/^Name/).first();
    await draftName.focus();
    await p.keyboard.type("Vardhana");
    await draftName.evaluate(el=>el.setSelectionRange(3,5));
    for (const [code,message] of [
      ["VA-999999-999999","Check-in unsuccessful"],
      ["VA-1000-1",null],
      ["VA-1000-1",/18 sessions left/]
    ]) {
      await p.keyboard.type(code);
      await p.keyboard.press("Enter");
      if (message) await p.locator(".scan-toast").getByText(message).waitFor();
      if (!await draftName.evaluate(el=>el===document.activeElement && el.value==="Vardhana" &&
          el.selectionStart===3 && el.selectionEnd===5)) throw Error("Scan disturbed enrollment");
    }
    console.log("Background check-in, immediate repeat scans and enrollment focus passed");
    await click("Attendance");
    const removeVisit = async count => {
      await p.getByText(count+" walk-ins",{exact:true}).waitFor();
      await p.getByRole("button",{name:"Delete",exact:true}).first().click();
    };
    await click("Slot overview");
    await p.screenshot({path:".qa/target/slots.png"});
    const busySlot=p.locator(".slot-face").filter({hasText:"11:30"}).first();
    await busySlot.getByText(/1 present.*2 check-ins/).waitFor();
    const downloaded = p.waitForEvent("download");
    await click("Export Excel");
    await (await downloaded).saveAs(".qa/target/slot-test.xlsx");
    const sheet = require("node:child_process").execFileSync("python", ["-c",
      "import zipfile,xml.etree.ElementTree as E; z=zipfile.ZipFile('.qa/target/slot-test.xlsx'); print(len(E.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('.//{*}row')))"]);
    if(Number(sheet)<=9) throw Error("Export should include subsequent pages");
    await busySlot.getByText("View report").click();
    if(!(await p.getByLabel("Time slot").inputValue()).includes("11:30")) throw Error("Slot filter lost");
    await p.getByText(/2 check-ins in period/).waitFor();
    if(await p.locator("main table").count()!==2) throw Error("Repeated slot summary");
    await p.getByLabel("Instructor").selectOption({label:"Coach"});
    await click("Slot overview");
    if(await p.getByLabel("Instructor").inputValue()!=="ST100IN") throw Error("Instructor filter lost");
    await click("Instructor report");
    await click("Reset filters");
    await p.getByText("Assigned students").waitFor();
    await click("Overview");
    await p.getByRole("button",{name:/Active members with receipts/}).click();
    if(await p.getByLabel("Enrollment status").inputValue()!=="Active") throw Error("Active members shortcut lost");
    await click("Attendance");
    await removeVisit(2);
    await p.getByText("1 walk-in").waitFor();
    const attendancePage=p.locator(".attendance-page");
    for (const width of [1600,1366,1024]) {
      await p.setViewportSize({width,height:950});
      if(!await attendancePage.evaluate(el=>el.scrollWidth<=el.clientWidth)) throw Error("Attendance overflow at "+width);
      if(process.env.CHECK_LAYOUT) await attendancePage.screenshot({path:".qa/target/attendance-"+width+".png"});
    }
    await p.setViewportSize({width:1366,height:900});
    await p.getByLabel("Search members").fill("Unmatched");
    await p.getByText("0 walk-ins").waitFor();
    await click("Today");
    await p.getByText("1 walk-in").waitFor();
    await click("Scan with camera");
    await attendancePage.getByText("Check-in successful").waitFor();
    await removeVisit(2);
    await p.getByText("1 walk-in").waitFor();
    await p.locator("#scan").focus();
    for(let i=0;i<2;i++) {
      await p.keyboard.type("VA-1000-1");
      await p.keyboard.press("Enter");
    }
    await removeVisit(3);
    await removeVisit(2);
    await p.getByText("1 walk-in").waitFor();
    await click("Scanner mode");
    const scanQR=async code=>{
      if(!await p.getByLabel("Membership QR scanner").evaluate(el=>el===document.activeElement))
        throw Error("Scanner lost focus");
      await p.keyboard.type(code);
      await p.keyboard.press("Enter");
    };
    await scanQR("1000");
    await p.getByText("Check-in unsuccessful").waitFor();
    await scanQR("VA-1000-1");
    await p.getByText("Check-in successful").waitFor();
    await scanQR("VA-1000-1");
    await p.getByText(/17 sessions left/).waitFor();
    if(await p.locator("aside,table").count()) throw Error("Private data visible in station");
    await click("Exit and sign out");
    await fill("User ID", "AD100");
    await fill("Password", "testdemo");
    await click("Sign in");
    await click("Attendance");
    await removeVisit(3);
    await p.getByText("2 walk-ins").waitFor();
    await p.getByRole("button",{name:"Delete",exact:true}).first().click();
    await p.getByText("1 walk-in").waitFor();
    if(await p.getByText("WhatsApp update").count()) throw Error("Manual attendance message shown");
    await p.reload();
    await fill("User ID", "AD100");
    await fill("Password", "testdemo");
    await click("Sign in");
    await click("GST settings");
    if(await p.getByLabel(/GST \(%\)/).inputValue() !== "0") throw Error("Explicit zero rate lost on reload");
    await click("User registration");
    await click("New");
    await assertId("US102");
    await p.getByLabel("Authority").selectOption({ label: "Admin" });
    await assertId("AD102");
    await click("Attendance");
    console.log(await p.locator("tbody").innerText());
    await p.locator(".attendance-page tbody td:nth-child(7)").filter({hasText:/^19$/}).first().waitFor();
    await click("Overview");
    await p.getByRole("button", { name: /Attendance today.*1/ }).waitFor();
    await click("Members");
    const summaryCells=await p.getByRole("row").filter({hasText:"Swimmer"}).locator("td").allTextContents();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(summaryCells[2]) || summaryCells[3]!=="₹0" || summaryCells[4]!=="Active")
      throw Error("Incorrect enrollment summary");
    await click("Edit");
    if(await p.getByLabel(/^(Age|GSTIN|Joining date)/).count()) throw Error("Obsolete edit fields");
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
    await choose("Gender");

    await click("Existing member");
    await click("New member");
    await p.getByLabel("Save member only").check();
    await click("Save member");
    await p.getByText("Sibling", { exact: true }).waitFor();
    await click("Enroll");
    await p.getByText(/No active enrollment/).waitFor();
    await click("Staff registration");
    await click("New");
    await checkStaffId("ST101IN");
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
    await fill("Scan", "VA-1000-1");
    await click("Mark attendance");
    await p.getByText("2 walk-ins").waitFor();
    await p.getByRole("button",{name:"Delete",exact:true}).first().click();
    await p.getByText("1 walk-in").waitFor();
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
    await p.locator(".attendance-page tbody td:nth-child(7)").filter({hasText:/^18$/}).first().waitFor();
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
    const ticket=p.locator(".sale-ticket");
    await ticket.getByText(/Ticket No[.] T-/).waitFor();
    if(await ticket.locator("svg").count()) throw Error("Unexpected sale barcode");
    const original=p.viewportSize();
    await p.emulateMedia({media:"print"});
    for(const width of [219,302]){
      await p.setViewportSize({width,height:720});
      if(!await ticket.evaluate(el=>el.scrollWidth<=el.clientWidth &&
        [...el.querySelectorAll(".sale-cost b")].every(b=>{
          const range=document.createRange();
          range.selectNodeContents(b);
          return range.getClientRects().length===1 && b.innerText.includes("400");
        })))throw Error("Thermal receipt amount wrapped or clipped");
      await ticket.screenshot({path:".qa/target/sale-"+width+".png"});
    }
    await p.setViewportSize(original);
    await p.emulateMedia({media:"screen"});
    await click("New sale");
    await p.getByText(/Sales in range.*400/).waitFor();
    await click("Sales report");
    const snapshot=p.locator(".finance-cards strong");
    await snapshot.first().waitFor();
    if(await snapshot.first().innerText()!=="₹400") throw Error("Incorrect current day collections");
    await p.locator(".monthly-bars button:enabled").last().click();
    if(await p.locator(".monthly-bars button[aria-pressed=true]").count()!==1) throw Error("Month selection failed");
    await p.locator(".academy-analytics summary").click();
    await p.getByRole("columnheader",{name:"Cash profit"}).waitFor();
    for(const width of [1024,1440]) {
      await p.setViewportSize({width,height:950});
      if(!await p.locator(".academy-analytics").evaluate(el=>el.scrollWidth<=el.clientWidth)) throw Error("Report overflow");
      await p.locator(".academy-analytics summary").click();
      if(process.env.CHECK_REPORT) await p.locator(".academy-analytics").screenshot({path:".qa/target/report-"+width+".png"});
      await p.locator(".academy-analytics summary").click();
    }
    await click("Trends & forecast");
    const stats = p.locator(".sales-stats b");
    await stats.first().waitFor();
    const assert = require("node:assert/strict");
    assert.deepEqual(await stats.allTextContents(), ["₹5,400","₹180","₹5,400"]);
    assert.equal(await p.locator(".sales-charts svg").count(),2);
    await p.getByLabel("Lookback period").selectOption("90");
    assert.deepEqual(await stats.allTextContents(), ["₹5,400","₹60","₹1,800"]);
    await p.getByLabel("Period ending").fill("2020-01-01");
    await p.getByText(/No payments in this period/).waitFor();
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
    if (await p.getByText("WhatsApp reminder").count()) throw Error("Unexpected reminder");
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
    await click("Open WhatsApp Web");
    await p.getByText(/Both PDFs copied/).waitFor();
    const exported=await p.evaluate(()=>({pair:window.pdfExport,url:window.testLink}));
    if(!exported.pair.copy || exported.pair.names.length!==2 || !exported.pair.pdf.every(Boolean) ||
       new URL(exported.url).searchParams.get("text")!=="Welcome to Vardhana Academy")
      throw Error("Failed desktop PDF copy and WhatsApp fallback");
    console.log("Manual WhatsApp drafts, default sharing, QR export and renewal passed");
    await p.reload();
    const signIn=async id=>{
      await fill("User ID",id);
      await fill("Password","testdemo");
      await click("Sign in");
      await click("Members");
    };
    const checkTabs = async admin => {
      const expected = {
        Workspace: ["Overview", "Enquiries", "Members", "Attendance", "Staff attendance", "Slot overview", "Instructor report"],
        Payments: ["Receipts", "Balance payment", ...(admin ? ["Validity extension"] : [])],
        Sales: admin ? ["Daily sales", "Sales report", "Sales services", "Expenses"] : ["Daily sales"],
      };
      if (admin) {
        expected.Administration = ["Company profile", "Add Course Name", "Staff registration", "User registration", "Change password", "Backup & Restore"];
        expected["Academy settings"] = ["Instructor days", "Instructor timings", "Ratings", "GST settings", "Salary rates", "WhatsApp settings", "WhatsApp templates"];
      }
      const actual = await p.locator("aside small").evaluateAll(labels =>
        Object.fromEntries(labels.map(label => [label.textContent,
          Array.from(label.parentElement.querySelectorAll("button"), button => button.textContent)])));
      require("node:assert/strict").deepEqual(actual, expected);
    };
    await signIn("US100");
    await checkTabs(false);
    if(await p.getByRole("button",{name:/Deactivate|Reactivate|Permanently delete/}).count())
      throw Error("Member administration exposed to user");
    await click("Sign out");
    await signIn("AD100");
    await checkTabs(true);
    const row=p.getByRole("row").filter({hasText:"Swimmer"});
    const memberAction=async name=>row.getByRole("button",{name,exact:true}).click();
    await memberAction("Deactivate");
    await row.getByText("Inactive",{exact:true}).waitFor();
    if(await row.getByRole("button",{name:"Enroll",exact:true}).count())throw Error("Inactive enrollment");
    await click("Attendance");
    for(const id of ["1000","VA-1000-1"]){
      await fill("Scan",id);
      await click("Mark attendance");
      await p.getByRole("status").filter({hasText:"inactive"}).waitFor();
    }
    await p.reload();
    await signIn("AD100");
    await p.getByLabel("Member status").selectOption("inactive");
    await memberAction("Reactivate");
    await row.getByRole("button",{name:"Enroll",exact:true}).waitFor();
    await click("Attendance");
    await fill("Scan","1000");
    await click("Mark attendance");
    await p.getByText("1 walk-in").waitFor();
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
