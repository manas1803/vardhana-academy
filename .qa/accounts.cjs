const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try {
  const p=await browser.newPage();
  p.setDefaultTimeout(10000);
  const click=name=>p.getByRole("button",{name,exact:true}).first().click();
  const fill=(name,value)=>p.getByLabel(name).first().fill(value);
  const login=async(id,password)=>{
   await fill("User ID",id);await fill("Password",password);await click("Sign in");
   await p.locator("aside").waitFor();
  };
  const replace=async(password)=>{
   await fill("New password",password);await fill("Confirm new password",password);
  };
  const code=()=>p.locator(".recovery-notice code").innerText();
  await p.goto(process.env.QA_URL||"http://localhost:5173");
  await fill("Name","Admin");await fill("Contact number","9876543210");
  await fill("Password","demo-admin");await fill("Confirm","demo-admin");await click("Create administrator");
  await p.getByText("Set up password recovery").waitFor();
  assert.equal(await p.locator(".recovery-notice code").count(),0);
  await click("Sign out");await login("AD100","demo-admin");
  await click("Go to Change password");await click("Generate recovery code");
  await fill("Current password","demo-admin");await click("Generate code");
  const first=await code();
  await click("I saved the code");await click("Overview");
  assert.equal(await p.getByText("Set up password recovery").count(),0);
  await click("Change password");await click("Generate recovery code");
  await fill("Current password","demo-admin");await click("Generate code");
  const second=await code();assert(first!==second);
  await click("I saved the code");await click("Sign out");
  await click("Forgot password?");await fill("User ID","AD100");await fill("Recovery code",first);
  await replace("admin-new");await click("Reset password");
  await p.getByText("Invalid user ID or recovery code.").waitFor();
  await fill("Recovery code",second);await click("Reset password");
  assert((await code())!==second);await click("I saved the code");await p.reload();
  await click("Forgot password?");await fill("User ID","AD100");await fill("Recovery code",second);
  await replace("admin-test");await click("Reset password");
  await p.getByText("Invalid user ID or recovery code.").waitFor();await click("Cancel");
  await login("AD100","admin-new");
  await click("User registration");await click("New");await fill("Name","Team");
  await fill("Contact number","9876543210");await p.getByLabel("Authority").selectOption("User");
  await fill("Password","staff-old");await fill("Confirm","staff-old");
  await fill("Administrator password","admin-new");await click("Save");
  await click("Reset password");await fill("Administrator password","incorrect");await replace("staff-new");
  await click("Reset password");await p.getByText("Incorrect current password.").waitFor();
  await fill("Administrator password","admin-new");await click("Reset password");
  await p.getByRole("cell",{name:"US100"}).waitFor();await click("Sign out");await login("US100","staff-new");
  assert.equal(await p.getByText("User registration").count(),0);
  assert.equal(await p.getByText("Set up password recovery").count(),0);
  await click("Change password");await fill("Current password","staff-new");await replace("staff-private");
  await click("Save password");await p.getByText("Daily reminders").waitFor();await click("Sign out");
  await login("US100","staff-private");
  console.log("Passed administrator recovery, code replacement and reuse rejection, staff reset and password change");
 } finally {await browser.close()}
})()
