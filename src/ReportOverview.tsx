import {useState} from "react";
import {Wallet, ArrowUpRight, CalendarDays, CalendarRange, Clock3, Printer} from "lucide-react";
import PagedTable from "./PagedTable";
import type {Collection} from "./SalesReport";

type Row = Record<string,any>;
type Props = {
  academy:string; today:string; payments:Collection[]; receipts:Row[]; expenses:Row[];
  members:Row[]; enquiries:Row[]; status:(r:Row)=>string; due:(r:Row)=>number;
};
const money=(v:number)=>"₹"+(v/100).toLocaleString("en-IN",{maximumFractionDigits:2});
const margin=(income:number,spent:number)=>income>0?((income-spent)/income*100).toFixed(1)+"%":"N/A";
const compact=(v:number)=>"₹"+(v/100).toLocaleString("en-IN",{notation:"compact",maximumFractionDigits:2});
const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const palette=["#087f77","#3181cc","#8966b7","#df8a43","#619db3","#94a5b6"];
function rank(values:Map<string,number>) {
  return Array.from(values,([id,value])=>({id,value})).sort((a,b)=>b.value-a.value || a.id.localeCompare(b.id));
}
export default function ReportOverview({academy,today,payments,receipts,expenses,members,enquiries,status,due}:Props) {
  const currentYear=today.slice(0,4);
  const [year,setYear]=useState(currentYear);
  const [focus,select]=useState<number>();
  const years=new Set([currentYear]);
  const data=months.map((id,i)=>({id,index:i,income:0,spent:0,refunds:0}));
  const executives=new Map<string,number>();
  const courses=new Map<string,number>();
  const covered=new Set<string>();
  const activeMembers=new Set<string>();
  let daily=0,month=0,annual=0,expenseToday=0,outstanding=0,active=0,inactive=0,scheduled=0;
  function bucket(date:string) {
    if(!date || date>today) return;
    years.add(date.slice(0,4));
    if(date.startsWith(year+"-")) return data[Number(date.slice(5,7))-1];
  }
  for(const {date,paise,executive} of payments) {
    if(date===today) daily+=paise;
    if(date.startsWith(today.slice(0,7))) month+=paise;
    if(date.startsWith(currentYear)) annual+=paise;
    const item=bucket(date);
    if(!item) continue;
    item.income+=paise;
    executives.set(executive,(executives.get(executive)||0)+paise);
  }
  for(const expense of expenses) {
    if(expense.date===today) expenseToday+=expense.paise;
    const item=bucket(expense.date);
    if(item) item.spent+=expense.paise;
  }
  for(const r of receipts) {
    if(r.voided || (r.cancel&&!r.cancellation&&!r.refund))continue;
    covered.add(r.mid);
    if(r.refund){
      const item=bucket(r.refund.date);
      if(item)item.refunds+=r.refund.paise;
    }
    if(r.cancel)continue;
    outstanding+=Math.max(0,Math.round(due(r)*100));
    const state=status(r);
    if(state==="Active") {active++;activeMembers.add(r.mid);}
    else if(state==="Scheduled") scheduled++;
    else inactive++;
    if(bucket(r.start)) {
      const name=r.name || "Unassigned";
      courses.set(name,(courses.get(name)||0)+1);
    }
  }
  // Match the Members table. Imported balances are a fallback, never a second charge.
  for(const m of members) if(!covered.has(m.id)) outstanding+=Math.max(0,Math.round(Number(m.snapshotBalance || 0)*100));
  const snapshot=[
    {label:"Collected today",amount:daily,Icon:Wallet},
    {label:"Spent today",amount:expenseToday,Icon:ArrowUpRight},
    {label:"Outstanding fees",amount:outstanding,Icon:Clock3},
    {label:"Month to date",amount:month,Icon:CalendarDays},
    {label:"Year to date",amount:annual,Icon:CalendarRange},
  ];
  const counts=[
    ["Active members",activeMembers.size],["Active enrollments",active],["Inactive enrollments",inactive],
    ["Scheduled starts",scheduled],["Open enquiries",enquiries.filter(e=>!e.mid).length]
  ];
  const latest=year===currentYear?Number(today.slice(5,7))-1:11;
  const elapsed=data.slice(0,latest+1);
  const income=elapsed.reduce((sum,m)=>sum+m.income,0);
  const spent=elapsed.reduce((sum,m)=>sum+m.spent,0);
  const historicalRefunds=data.some(m=>m.refunds>0);
  const peak=Math.max(100,...data.flatMap(d=>[d.income,d.spent,d.refunds]));
  // Use rounded axis intervals so adjacent tick labels are easy to compare.
  const unit=10**Math.floor(Math.log10(peak/4));
  const step=([1,1.25,1.5,2,2.5,3,4,5,6,8,10].find(n=>n*unit>=peak/4) || 10)*unit;
  const selected=focus===undefined ? undefined : data[focus];
  const collected=selected?.income ?? income;
  const costs=selected?.spent ?? spent;
  const refunds=selected?.refunds??elapsed.reduce((sum,m)=>sum+m.refunds,0);
  const net=collected-refunds;
  const profit=net-costs;
  const categories=new Map<string,number>();
  for(const e of expenses){
    const m=bucket(e.date);
    if(!m || (selected && selected!==m) || !e.paise) continue;
    const category=e.category?.trim() || "Other expenses";
    categories.set(category,(categories.get(category)||0)+e.paise);
  }
  const breakdown=rank(categories);
  let cumulative=0;
  const segments=breakdown.map(({value},i)=>{
    const start=cumulative;
    cumulative+=value/costs*100;
    return palette[i%palette.length]+" "+start+"% "+cumulative+"%";
  });
  const courseRows=rank(courses);
  const staffRows=rank(executives);
  const slices=staffRows.length<=6?staffRows:[...staffRows.slice(0,5),{
    id:"Other executives",value:staffRows.slice(5).reduce((n,r)=>n+r.value,0)
  }];
  let angle=0;
  const stops=slices.map((s,i)=>{
    const start=angle;
    angle+=s.value/income*100;
    return palette[i]+" "+start+"% "+angle+"%";
  });
  return <div className="academy-analytics">
    <div className="analytics-heading">
      <div><h2>{academy}</h2><p>As of {new Date(today+"T12:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"})}</p></div>
      <button onClick={()=>window.print()}><Printer size={16}/>Print / Save PDF</button>
    </div>
    <div className="finance-cards">
      {snapshot.map(({label,amount,Icon})=><div key={label}><Icon size={17} aria-hidden="true"/>
        <span>{label}</span><strong>{money(amount)}</strong></div>)}
    </div>
    <div className="academy-counts" title="Members are counted once. Enrollment counts use recorded course receipts, excluding cancellations.">{counts.map(([title,value])=>
      <div key={title}><strong>{value.toLocaleString("en-IN")}</strong><span>{title}</span></div>)}</div>
    <div className="analytics-heading">
      <h2>Annual performance</h2>
      <select aria-label="Report year" value={year} onChange={e=>{setYear(e.target.value);select(undefined);}}>
        {[...years].sort().reverse().map(y=><option key={y}>{y}</option>)}
      </select>
    </div>
    <article className="cash-chart">
      <div className="cash-summary">
        <strong>{selected ? selected.id+" "+year : year===currentYear?"Year to date":year}</strong>
        <span>Collections <b>{money(selected?.income ?? income)}</b></span>
        {historicalRefunds&&<><span>Refunds <b>{money(refunds)}</b></span>
        <strong>Net collections {money(net)}</strong></>}
        <span>Expenses <b>{money(selected?.spent ?? spent)}</b></span>
        <strong className={profit<0?"loss":"gain"}>{profit<0?"Cash loss":"Cash profit"} {money(Math.abs(profit))} &middot; Margin {margin(net,costs)}</strong>
      </div>
      <div className="monthly-bars" role="group" aria-label="Monthly collections and expenses">
        {[0,1,2,3,4].map(i=><div key={i} className="axis-line" style={{bottom:i*25+"%"}}><span>{compact(i*step)}</span></div>)}
        {data.map(m=><button key={m.id} disabled={m.index>latest} aria-pressed={focus===m.index}
          aria-label={m.id+" collections "+money(m.income)+(historicalRefunds?", refunds "+money(m.refunds):"")+", expenses "+money(m.spent)}
          onClick={()=>select(focus===m.index?undefined:m.index)}>
          {[m.income,m.spent,...(historicalRefunds?[m.refunds]:[])].map((v,i)=><i key={i} style={{height:v/(step*4)*100+"%",minHeight:v?2:0}}/>)}
          <span>{m.id}</span>
        </button>)}
      </div>
      <p>{!income && !spent && !refunds?"No payments or expenses recorded this year.":"Select a month for exact figures. Select it again for annual totals."} Expenses include salary payments.</p>
    </article>
    <article className="cost-mix">
      <h2>Expenses by category &middot; {selected?.id} {year}</h2>
      <p>Cash profit equals net collections minus expenses, including salaries.</p>
      {costs>0 ? <div className="executive-chart">
        <div className="cost-pie" aria-hidden="true" style={{background:"conic-gradient("+segments.join(",")+")"}}/>
        <div>{breakdown.map((item,i)=><div className="sales-key" key={item.id}>
          <i style={{background:palette[i%palette.length]}}/><span>{item.id} ({(item.value/costs*100).toFixed(1)}%)</span><strong>{money(item.value)}</strong>
        </div>)}</div>
      </div> : <p>No expenses recorded for this period.</p>}
    </article>
    <div className="analysis-pair">
      <article><h2>Course enrollments</h2><p>By start date in {year}, including renewals</p>
        {!courseRows.length && <p>No enrollments recorded.</p>}
        {courseRows.map(c=><div key={c.id} className="course-rank"><span>{c.id}</span><b>{c.value}</b>
          <div><i style={{width:c.value/courseRows[0].value*100+"%"}}/></div></div>)}
      </article>
      <article><h2>Collections by executive</h2><p>Payments recorded in {year}</p>
        {income>0 ? <div className="executive-chart">
          <div aria-hidden="true" className="executive-ring" style={{background:"conic-gradient("+stops.join(",")+")"}}><b>{compact(income)}</b></div>
          <div>{slices.map((s,i)=><div className="sales-key" key={i}>
            <i style={{background:palette[i]}}/><span>{s.id}</span><strong>{money(s.value)}</strong></div>)}</div>
        </div> : <p>No collections recorded.</p>}
      </article>
    </div>
    <details key={year}><summary>Monthly figures and Excel exports</summary>
      <p>Active members are counted once. Enrollment counts use recorded course receipts and exclude cancellations. Collections include course installments, imported balance payments and daily sales. Outstanding fees include imported balances only where there is no current receipt record.</p>
      <PagedTable headers={["Year","Month","Collections",...(historicalRefunds?["Refunds","Net collections"]:[]),"Expenses","Cash profit","Margin"]} rows={elapsed}
        cells={r=>[year,r.id,money(r.income),...(historicalRefunds?[money(r.refunds),money(r.income-r.refunds)]:[]),money(r.spent),money(r.income-r.refunds-r.spent),margin(r.income-r.refunds,r.spent)]}/>
      <PagedTable headers={["Year","Executive","Collections"]} rows={staffRows} cells={r=>[year,r.id,money(r.value)]}/>
      <PagedTable headers={["Year","Course","Enrollments"]} rows={courseRows} cells={r=>[year,r.id,r.value]}/>
    </details>
  </div>;
}
