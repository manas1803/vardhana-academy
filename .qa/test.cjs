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
    await click("Cancel");
    await click("Convert");
    await p.getByRole("button", { name: "Save member and enroll" }).waitFor();
    await choose("Instructor");
    await choose("Days");
    await choose("Timing");
    await fill("Amount paid", "4000");
    await fill("Next payment", "2099-01-15");
    await click("Save member and enroll");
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
    await p.locator(".paper").waitFor();
    await click("Attendance");
    await click("Scan with camera");

    await p.getByText("1 walk-ins").waitFor();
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
  } finally {
    await b.close();
  }
})();
