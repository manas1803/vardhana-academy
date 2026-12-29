import { useState } from "react";
import PagedTable from "./PagedTable";
import "./expenses.css";

type Row = Record<string, any>;
type Props = {
  today: string;
  initialPayroll: boolean;
  rates: {otRate:number; incentiveRate:number};
  staff: Row[];
  staffKey: (person: Row) => string;
  entries: Row[];
  busy: boolean;
  save: (entry: Row, done: () => void) => void;
  remove: (entry: Row) => void;
};
const categories = ["Rent", "Electricity", "Water", "Pool chemicals", "Cleaning", "Repairs and maintenance",
  "Equipment", "Supplies", "Transport", "Marketing", "Other"];
const methods = ["Cash", "UPI", "Bank transfer", "Card", "Cheque"];
const money = (paise: number) => "₹"+(paise/100).toLocaleString("en-IN",{maximumFractionDigits:2});
const total = (rows:Row[]) => rows.reduce((sum,r)=>sum+r.paise,0);
const paise = (value: unknown) => Math.round(Number(value || 0)*100);

// All stored pay amounts are integer paise. Counts are for the entire salary month.
type Pay = {fixed:number; otRate:number; incentiveRate:number; ot:number; incentives:number};
const gross = (pay:Pay) => pay.fixed + pay.otRate*pay.ot + pay.incentiveRate*pay.incentives;

export default function Expenses({today,initialPayroll,rates,staff,staffKey,entries,busy,save,remove}: Props) {
  const current = today.slice(0,7);
  const [month,setMonth] = useState(current);
  const [payroll,setPayroll] = useState(initialPayroll);
  const [category,filter] = useState("");
  const [query,search] = useState("");
  const [draft,setDraft] = useState<Row>();
  const matches = (...values: string[])=>values.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const salary = draft?.category==="Salary";

  // Payroll follows the service month. The cash ledger always follows the payment date.
  function breakdown(person:Row, previous?:Row): Pay {
    // Earlier payroll records stored only the total salary for that month.
    return previous?.pay ?? {fixed:previous?.rate ?? paise(person.salary),ot:0,incentives:0,
      otRate:paise(rates.otRate),incentiveRate:paise(rates.incentiveRate)};
  }
  const salaries = entries.filter(e=>e.period===month && e.category==="Salary");
  const team = staff.filter(p=>!p.date || p.date.slice(0,7)<=month ||
    salaries.some(e=>e.staffKey===staffKey(p))).map(p=>{
    const payments = salaries.filter(e=>e.staffKey===staffKey(p));
    const pay = breakdown(p,payments[0]);
    const rate = gross(pay);
    const paid = total(payments);
    return {id:p.id,person:p,pay,rate,paid,balance:rate-paid};
  });
  const ledger = entries.filter(e=>e.date.startsWith(month)).sort((a,b)=>b.date.localeCompare(a.date));
  const paidSalaries = total(ledger.filter(e=>e.category==="Salary"));
  const visible = (payroll?salaries:ledger).filter(e=>
    (payroll || !category || e.category===category) &&
    matches(e.payee,e.staffId,e.category,e.notes,e.method,e.reference,e.period));

  function startSalary(input = "") {
    const staffId = input.trim().toUpperCase();
    const row = team.find(t=>t.id===staffId);
    setDraft({category:"Salary",date:today,period:month,staffId,method:"Bank transfer",
      payee:row?.person.name || "",role:row?.person.role || "",
      staffKey:row && staffKey(row.person),pay:row?.pay,
      amount:row?.balance ? String(row.balance/100) : "",notes:"",reference:""});
  }
  function start(entry?: Row) {
    if(entry) {
      setDraft({...entry,amount:String(entry.paise/100),manualAmount:true,
        ...(entry.category==="Salary" ? {pay:breakdown({},entry),
          role:entry.role || staff.find(p=>staffKey(p)===entry.staffKey)?.role} : {})});
    } else {
      setDraft({category:"",date:month===current ? today : month+"-01",method:"Cash",
        payee:"",amount:"",notes:"",reference:""});
    }
  }
  const actions = (e:Row)=><>
    <button type="button" disabled={busy} onClick={()=>start(e)}>Edit</button>
    <button type="button" className="danger" disabled={busy} onClick={()=>{
      if(confirm("Delete the "+money(e.paise)+" payment to "+e.payee+" on "+e.date+"?")) remove(e);
    }}>Delete</button>
  </>;

  if(draft) {
    const update = (key:string,value:string)=>setDraft({...draft,[key]:value});
    const other = salary ? entries.filter(e=>e.staffKey===draft.staffKey && e.period===draft.period && e.id!==draft.id) : [];
    const pay: Pay | undefined = draft.pay;
    const rate = pay ? gross(pay) : 0;
    function changeCount(key:"ot"|"incentives",raw:string) {
      if(!draft || !pay) return;
      const next = {...pay,[key]:raw==="" ? "" : Number(raw)};
      const balance = gross(next)-total(other);
      setDraft({...draft,pay:next,amount:draft.manualAmount ? draft.amount : String(Math.max(0,balance)/100)});
    }
    const outstanding = rate-total(other);
    const amount = paise(draft.amount);
    const invalid = !draft.payee.trim() || !Number.isSafeInteger(amount) || amount<=0 ||
      (salary && (!pay || !draft.staffKey || !Number.isSafeInteger(rate) || amount>outstanding ||
        [pay.ot,pay.incentives].some(n=>!Number.isSafeInteger(n) || n<0)));
    return <form className="expense-form" onSubmit={event=>{
      event.preventDefault();
      if(invalid || busy) return;
      const record = {id:draft.id,date:draft.date,category:draft.category,method:draft.method,
        paise:amount,payee:draft.payee.trim(),notes:draft.notes.trim(),reference:draft.reference.trim(),
        ...(salary ? {rate,pay,role:draft.role,staffKey:draft.staffKey,staffId:draft.staffId,period:draft.period} : {})};
      save(record,()=>{
        setMonth(payroll ? draft.period : draft.date.slice(0,7));
        search(""); filter(""); setDraft(undefined);
      });
    }}>
      <h2>{draft.id?"Edit": "Record"} {salary?"salary payment":"academy expense"}</h2>
      {salary && <>
        <p>Salary month {draft.period} · Enter total units for the month, including any already paid.</p>
        <div className="fields">
          <label>Staff ID<input list="payroll-ids" required autoComplete="off" readOnly={!!draft.id}
            value={draft.staffId} onChange={e=>startSalary(e.target.value)} placeholder="Enter staff ID"/></label>
          <datalist id="payroll-ids">{team.map(t=><option key={t.id} value={t.id}>{t.person.name}</option>)}</datalist>
          <label>Staff name<input readOnly value={draft.payee}/></label>
          <label>Designation<input readOnly value={draft.role || ""}/></label>
        </div>
        {!pay && draft.staffId && <p role="alert">No matching staff ID for this salary month.</p>}
        {pay && <>
          <div className="fields">
            <label>Fixed salary (₹)<input readOnly value={pay.fixed/100}/></label>
            <label>OT units · {money(pay.otRate)} each<input type="number" required min="0" step="1"
              value={pay.ot} onChange={e=>changeCount("ot",e.target.value)}/></label>
            <label>Incentives · {money(pay.incentiveRate)} each<input type="number" required min="0" step="1"
              value={pay.incentives} onChange={e=>changeCount("incentives",e.target.value)}/></label>
          </div>
          {!pay.fixed && <p>Fixed salary is zero. Set the salary in Staff registration before recording a payment if needed.</p>}
          <div className="sales-stats" aria-live="polite">
            <div>Overtime<b>{money(pay.otRate*pay.ot)}</b></div>
            <div>Incentive pay<b>{money(pay.incentiveRate*pay.incentives)}</b></div>
            <div>Total salary<b>{money(rate)}</b></div>
          </div>
        </>}
      </>}
      {(!salary || pay) && <>
      <div className="fields">
        {!salary && <>
          <label>Expense category<select required value={draft.category} onChange={e=>update("category",e.target.value)}>
            <option value="">Select a category</option>{categories.map(c=><option key={c}>{c}</option>)}
          </select></label>
          <label>Paid to<input required value={draft.payee} onChange={e=>update("payee",e.target.value)}/></label>
        </>}
        <label>Amount paid (₹)<input type="number" min="0.01" step="0.01" required
          max={salary && rate>0 ? outstanding/100 : undefined} value={draft.amount}
          onChange={e=>setDraft({...draft,amount:e.target.value,manualAmount:true})}/></label>
        <label>Payment date<input type="date" required max={today} value={draft.date}
          onChange={e=>update("date",e.target.value)}/></label>
        <label>Payment method<select value={draft.method} onChange={e=>update("method",e.target.value)}>
          {methods.map(m=><option key={m}>{m}</option>)}
        </select></label>
        <label>Reference or bill number<input value={draft.reference} onChange={e=>update("reference",e.target.value)}/></label>
        <label className="form-section">Notes<textarea rows={2} value={draft.notes} onChange={e=>update("notes",e.target.value)}/></label>
      </div>
      {salary && <p aria-live="polite">Other payments {money(total(other))} · Balance after payment {money(outstanding-amount)}
        {amount>outstanding && " · Amount exceeds the salary balance."}</p>}
      <button disabled={busy || invalid} className="main">Save payment</button>
      </>}
      <button type="button" disabled={busy} onClick={()=>setDraft(undefined)}>Cancel</button>
    </form>;
  }

  const monthly = team.reduce((sum,t)=>sum+t.rate,0);
  const paid = total(salaries);
  const searchBox = <input className="search" type="search" placeholder="Search by name, ID or reference" aria-label="Search expenses"
    value={query} onChange={e=>search(e.target.value)}/>;
  return <div className="expenses">
    <div className="expense-tools">
      <div>
        <button aria-pressed={!payroll} onClick={()=>{setPayroll(false);search("");filter("");}}>All expenses</button>
        <button aria-pressed={payroll} onClick={()=>{setPayroll(true);search("");filter("");}}>Staff salaries</button>
      </div>
      <label>{payroll?"Salary month":"Payment month"}<input type="month" value={month} max={current}
        onChange={e=>{if(e.target.value && e.target.value<=current) setMonth(e.target.value);}}/></label>
      {payroll && <button className="main" disabled={busy} onClick={()=>startSalary()}>Pay by staff ID</button>}
      {!payroll && <button className="main" disabled={busy} onClick={()=>start()}>Add expense</button>}
    </div>
    <div className="sales-stats">
      {payroll ? <>
        <div>Monthly salaries<b>{money(monthly)}</b></div>
        <div>Paid for this month<b>{money(paid)}</b></div>
        <div>Salary balance<b>{money(monthly-paid)}</b></div>
      </> : <>
        <div>Salaries paid<b>{money(paidSalaries)}</b></div>
        <div>Other expenses<b>{money(total(ledger)-paidSalaries)}</b></div>
        <div>Total spent<b>{money(total(ledger))}</b></div>
      </>}
    </div>
    <p>{payroll?"Fixed salaries come from Staff registration. Monthly totals include recorded OT and incentives. Recording a payment does not transfer money.":"Totals include all payments made in the selected month. Record salary payments under Staff salaries."}</p>
    {payroll && <>
      <div className="expense-tools">{searchBox}</div>
      <h2>Staff balances</h2>
      <PagedTable key={"team"+month+query} headers={["Staff ID","Name","Designation","Salary month","Fixed salary","OT units","OT rate","OT pay","Incentives","Incentive rate","Incentive pay","Total salary","Paid","Balance","Status","Actions"]}
        rows={team.filter(t=>matches(t.person.name,t.id,t.person.role))}
        cells={t=>[t.id,t.person.name,t.person.role,month,money(t.pay.fixed),
          t.pay.ot,money(t.pay.otRate),money(t.pay.ot*t.pay.otRate),t.pay.incentives,
          money(t.pay.incentiveRate),money(t.pay.incentives*t.pay.incentiveRate),money(t.rate),money(t.paid),money(t.balance),
          !t.rate?"Salary not set":!t.balance?"Paid":t.paid?"Partly paid":"Unpaid",
          !!t.balance || !t.rate ? <button disabled={busy} onClick={()=>startSalary(t.id)}>Record payment</button> : null]}/>
    </>}
    <div className={payroll ? undefined : "payment-history"} role="region" aria-labelledby="payments-heading">
      <h2 id="payments-heading">{payroll?"Salary payments":"Payment history"}</h2>
      {!payroll && <div className="expense-tools">
        {searchBox}
        <select aria-label="Filter category" value={category} onChange={e=>filter(e.target.value)}>
          <option value="">All categories</option>{["Salary",...categories].map(c=><option key={c}>{c}</option>)}
        </select>
      </div>}
      <PagedTable key={[month,category,query,payroll].join("/")} rows={visible}
        headers={["Payment date","Category","Paid to","Staff ID","Salary month","Amount","Method","Reference","Notes","Recorded by","Actions"]}
        cells={e=>[e.date,e.category,e.payee,e.staffId,e.period,money(e.paise),e.method,e.reference,e.notes,e.recordedBy,actions(e)]}/>
    </div>
  </div>;
}
