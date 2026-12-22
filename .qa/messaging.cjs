// Browser-only stub of desktop commands. No provider calls or real accounts.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
(async()=>{
 const b=await chromium.launch({channel:"msedge",headless:true});
 try{
 const p=await b.newPage();
 p.setDefaultTimeout(12000);
 const errors=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.route("**/*",r=>new URL(r.request().url()).hostname==="localhost"?r.continue():r.abort());
 await p.addInitScript(()=>{
   window.isTauri=true;
   let settings={},job={id:1,kind:"welcome",state:"unknown",channel:"WhatsApp",receipt:"42",last:"3210"};
   window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
     if(cmd==="load_local")return null;
     if(cmd==="save_local")return;
     if(cmd!=="messaging")throw Error(cmd);
     if(args.action==="mode")return {wa:false,sms:false};
     if(args.action==="save") settings={...args.params,token:"",auth:"",authSaved:true,tokenSaved:true};
     if(args.action==="retry") job.state="queued";
     if(args.action==="cancel")job.state="skipped";
     return structuredClone({settings,log:[job]});
   }};
 });
 await p.goto("http://localhost:5188");
 const click=name=>p.getByRole("button",{name,exact:true}).click();
 const fill=(name,value)=>p.getByLabel(name).first().fill(value);
 await fill("Name","Test");await fill("Contact number","9876543210");
 await fill("Password","testdemo");await fill("Confirm","testdemo");
 await click("Create administrator");
 await click("Messaging");
 await p.getByText(/Staff open prefilled/).waitFor();
 assert.equal(await p.getByLabel("Messaging mode").inputValue(),"manual");
 await p.getByLabel("Messaging mode").selectOption("auto");
 await p.getByText("••••3210").waitFor();
 await p.getByLabel(/Enable Meta/).check();
 await p.getByLabel(/Enable MSG91/).check();
 await fill("Phone number ID","1234");await fill("Access token","fake");
 await fill("MSG91 auth key","fake");await fill("Attendance template ID","attendance");
 await fill("Reminder template ID","reminder");
 p.on("dialog",dialog=>dialog.accept());
 await click("Save messaging settings");
 await p.getByRole("status").waitFor();
 assert.equal(await p.getByLabel("Access token").inputValue(),"");
 await click("Retry");await p.getByRole("cell",{name:"queued"}).waitFor();
 await click("Cancel");await p.getByRole("cell",{name:"skipped"}).waitFor();
 await p.getByLabel("Messaging mode").selectOption("manual");
 await click("Save messaging settings");
 await p.getByText(/Free mode saved/).waitFor();
 assert.deepEqual(errors,[]);
 console.log("Settings, key clearing, confirmation, retry and cancellation passed");
 }finally{await b.close()}
})();
