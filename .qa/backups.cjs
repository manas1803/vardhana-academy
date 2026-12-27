const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
(async()=>{
 const b=await chromium.launch({channel:"msedge",headless:true});
 try{
 const p=await b.newPage({viewport:{width:1024,height:800}});
 p.setDefaultTimeout(10000);
 await p.addInitScript(()=>{
   window.isTauri=true;
   const state={folder:"C:/Sample/Backups",local:"C:/Sample/Backups",files:[]};
   window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
     if(cmd==="load_local")return null;
     if(cmd==="save_local")return;
     if(cmd==="messaging")return {wa:false};
     if(cmd!=="manage_backups")throw Error(cmd);
     if(args.action!=="list" && args.password!=="testdemo")throw "Incorrect administrator password.";
     if(args.action==="create")state.files.push({id:"Vardhana_2026-12-27_12-45-00.001_manual.sqlite3",bytes:352145});
     if(args.action==="restore"){
       sessionStorage.setItem("testRestore",args.value);
       return {safety:"C:/Sample/Backups/safety.sqlite3"};
     }
     return structuredClone(state);
   }};
 });
 await p.goto(process.env.QA_URL||"http://localhost:5188");
 const click=name=>p.getByRole("button",{name,exact:true}).first().click();
 const fill=(name,value)=>p.getByLabel(name).first().fill(value);
 await fill("Name","Test");await fill("Contact number","9876543210");
 await fill("Password","testdemo");await fill("Confirm","testdemo");
 await click("Create administrator");
 await click("Backup & Restore");
 await fill("Administrator password","wrong");
 await click("Create backup");
 await p.getByText("Incorrect administrator password.").waitFor();
 await fill("Administrator password","testdemo");
 await click("Create backup");
 await p.getByText("2026-12-27 12:45:00",{exact:true}).waitFor();
 assert.equal(await p.getByLabel("Administrator password").inputValue(),"");
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await click("Restore");
 await click("Cancel");
 assert.equal(await p.evaluate(()=>sessionStorage.getItem("testRestore")),null);
 await click("Restore");
 await fill("Administrator password","testdemo");
 p.on("dialog",dialog=>dialog.accept());
 await click("Confirm restore");
 await p.getByRole("button",{name:"Create administrator"}).waitFor();
 assert.equal(await p.evaluate(()=>sessionStorage.getItem("testRestore")),"Vardhana_2026-12-27_12-45-00.001_manual.sqlite3");
 console.log("Verified backup UI, password clearing, selection, cancellation and reload with mock storage");
 }finally{await b.close()}
})();
