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
 await p.goto(process.env.QA_URL || 'http://localhost:5188');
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
 await click('Receipts');
 const receipts=p.locator('.receipt-list');
 await receipts.locator('tbody tr').first().waitFor();
 for(const width of [1600,1366,1024]){
   await p.setViewportSize({width,height:900});
   assert(await receipts.evaluate(el=>el.scrollWidth<=el.clientWidth), 'Receipt overflow at '+width);
   await receipts.getByRole('button',{name:/More actions/}).first().click();
   await receipts.getByRole('button',{name:'Edit',exact:true}).first().waitFor();
   await p.keyboard.press('Escape');
 }
 await p.setViewportSize({width:1400,height:1030});
 await click('Overview');
 assert.equal(await p.getByText(/Imported snapshot/).count(),0);
 await click('Sales report');
 await p.getByLabel('Period ending').fill('2026-12-20');
 await p.getByLabel('Lookback period').selectOption('90');
 const collected = dbRows => dbRows.filter(r=>r.date>='2026-09-22' && r.date<='2026-12-20')
   .reduce((total,r)=>total+Number(r.paid),0);
 const amount = collected(state.tables.BalanceHistory) +
   collected(state.tables.Receipts.filter(r=>!r.cancel).flatMap(r=>r.payments));
 assert.equal(await p.locator('.sales-stats b').first().innerText(),'₹'+amount.toLocaleString('en-IN'));
 const pdf = await p.pdf({format:'A4',printBackground:true});
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
 await click('Staff registration');
 await click('New');
 const staffId=p.getByLabel('Staff ID');
 assert.equal(await staffId.inputValue(),'ST110IN');
 assert.equal(await staffId.isEditable(),false);
 await p.getByLabel('Designation').selectOption({label:'Supervisor'});
 assert.equal(await staffId.inputValue(),'ST110SU');
 await click('Attendance');
 await fill('From','2026-12-19');
 await fill('To','2026-12-20');
 const expected=state.tables.Attendance.filter(r=>r.date>='2026-12-19').length;
 await p.getByText(expected+' walk-ins',{exact:true}).waitFor();
 await p.getByText('Unlinked',{exact:true}).first().waitFor();
 await click('Instructor report');
 await fill('From','2026-12-19');
 await p.getByText(new RegExp(expected+' check-ins in period')).waitFor();
 const roster=p.locator('.assigned-students');
 await roster.locator('tbody tr').first().waitFor();
 assert.deepEqual(await roster.locator('th').allTextContents(),['Student','Course','Instructor','Validity','Status','Actions']);
 for(const width of [1600,1366,1024]){
   await p.setViewportSize({width,height:900});
   assert(await roster.evaluate(el=>el.scrollWidth<=el.clientWidth),'Roster overflow at '+width);
   assert(await roster.locator('.receipt-date,.receipt-time,.receipt-meta span').evaluateAll(items=>
     items.every(item=>item.getClientRects().length===1 && item.scrollWidth<=item.clientWidth)));
   await roster.getByRole('button',{name:'Reassign'}).first().waitFor();
 }
 await p.setViewportSize({width:1400,height:1030});
 await click('Members');
 assert.equal(await p.locator('tbody tr').count(),8);
 const pager=p.locator('.pagination');
 const last=await pager.locator('button').last().innerText();
 assert.deepEqual(await pager.locator('button').allTextContents(),['1','2','3','4',last]);
 const firstId=await p.locator('tbody td').first().innerText();
 for(const number of ['2','4','5',last,'1']){
   await pager.getByRole('button',{name:number,exact:true}).click();
   assert.equal(await pager.locator('[aria-current="page"]').innerText(),number);
   assert.equal(await p.locator('tbody td').first().innerText()===firstId,number==='1');
 }
 assert(await p.locator('table').evaluate(el=>el.offsetWidth<=el.parentElement.clientWidth));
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
