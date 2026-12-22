const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const db=new DatabaseSync('database/Vardhana.sqlite3',{readOnly:true});
const state=JSON.parse(db.prepare('SELECT meta FROM workspace').get().meta);
state.tables={};
for (const t of ["Members","Staff","Courses","Users","Enquiries","Receipts","Attendance","Company","Sales","Days","Timings","Ratings","Services","BalanceHistory"]) {
 state.tables[t]=db.prepare('SELECT payload FROM '+t).all().map(r=>JSON.parse(r.payload));
}
db.close();
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1400,height:1030}});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(require('node:url').pathToFileURL(require('node:path').resolve('database/relationships.svg')).href);
 if(process.env.UPDATE_DIAGRAM) await p.screenshot({path:'database/relationships.png'});
 await p.goto('http://localhost:5188');
 await p.getByLabel('User ID').waitFor();
 await p.evaluate(async data=>new Promise((resolve,reject)=>{
 const req=indexedDB.open('keyval-store');
 req.onsuccess=()=>{const tx=req.result.transaction('keyval','readwrite');tx.objectStore('keyval').put(data,'academy-v11');tx.oncomplete=()=>resolve();tx.onerror=reject};
 }),state);
 await p.reload();
 const fill=(k,v)=>p.getByLabel(k).first().fill(v);
 const click=name=>p.getByRole('button',{name,exact:true}).first().click();
 await fill('Name','QA');await fill('Contact number','9876543210');await fill('Password','testdemo');await fill('Confirm','testdemo');
 await click('Create administrator');
 await p.getByText(/179 marked active/).click();
 await p.getByText(/Historical balance payments.*15,500/).waitFor();
 await click('Attendance');
 await fill('From','2026-12-19');
 await fill('To','2026-12-20');
 const expected=state.tables.Attendance.filter(r=>r.date>='2026-12-19').length;
 await p.getByText(expected+' walk-ins',{exact:true}).waitFor();
 await p.getByText('Unlinked',{exact:true}).first().waitFor();
 await click('Instructor report');
 await fill('From','2026-12-19');
 await p.getByText(new RegExp(expected+' check-ins in period')).waitFor();
 await click('Members');
 await p.getByPlaceholder(/Search by name/).fill('2187');
 await p.getByRole('cell',{name:'2187',exact:true}).waitFor();
 assert.deepEqual(await p.locator('thead th').allTextContents(),['ID','Name','End date','Balance','Status','Actions']);
 const member=state.tables.Members.find(m=>m.snapshotBalance>0&&!state.tables.Receipts.some(r=>r.mid===m.id));
 await p.getByPlaceholder(/Search by name/).fill(member.id);
 const row=p.getByRole('cell',{name:member.id,exact:true}).locator('..');
 assert.deepEqual((await row.locator('td').allTextContents()).slice(2,5),[member.snapshotEnd,'₹'+member.snapshotBalance.toLocaleString('en-IN'),member.snapshotStatus]);
 assert.equal(errors.length,0);
 console.log('Imported overview, history, instructor report and member lookup passed.',expected,'visits');
 }finally{await browser.close()}
})();
