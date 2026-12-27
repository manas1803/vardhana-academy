import { invoke } from "@tauri-apps/api/core";
import { useState, useEffect } from "react";
import ReportOverview from "./ReportOverview";
import PagedTable from "./PagedTable";
import "./sales-report.css";

type Row = Record<string, any>;
type Props = {
  uid?:string; receiptRows?:Row[];
  today: string;
  academy: string;
  receipts: Row[];
  history: Row[];
  sales: Row[];
  expenses: Row[];
  members: Row[];
  enquiries: Row[];
  status: (r: Row)=>string;
  due: (r: Row)=>number;
};
const day = 86400000;
const offset = (date: string, days: number) =>
  new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);
const label = (date: string, year = false) => new Date(date).toLocaleDateString("en-IN", {
  timeZone: "UTC", day: "numeric", month: "short", year: year ? "numeric" : undefined,
});
const money = (paise: number) => "₹" + (Math.round(paise) / 100).toLocaleString("en-IN", {maximumFractionDigits: 2});
const chartMoney = (paise: number) => money(paise).length <= 8 ? money(paise)
  : "₹" + (paise / 100).toLocaleString("en-IN", {notation:"compact", maximumFractionDigits:1});
const colors = ["#087f77", "#3084ce", "#8657bb"];
const sources = ["Course payments", "Imported balances paid", "Daily sales"];
const sum = (values: number[]) => values.reduce((a,b) => a+b, 0);

export type Collection = {count?:number;date:string; paise:number; source:number; executive:string};
export default function SalesReport(props: Props) {
  const [forecast,showForecast] = useState(false);
  const {today,academy,receipts,history,sales} = props;
  const [totals,setTotals]=useState<Collection[]>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    if(!props.uid)return;
    let live=true;
    invoke<Collection[]>("collection_totals",{uid:props.uid,today})
      .then(rows=>{if(live){setTotals(rows);fail(false)}}).catch(()=>{if(live)fail(true)});
    return ()=>{live=false};
  },[props.uid,props.receiptRows,today,sales,history]);
  if(failed)return <p role="alert">Unable to load collections. Reopen Sales report.</p>;
  if(props.uid&&!totals)return <p>Loading collections...</p>;
  const payments:Collection[] = totals??[];
  function add(record:Row, value:number, source:number) {
    const paise = Math.round(Number(value)*100);
    if(!record.date || record.date>today || !Number.isFinite(paise) || !paise) return;
    payments.push({date:record.date,paise,source,executive:record.executive?.trim() || "Unassigned"});
  }
  if(!totals){
  for(const receipt of receipts) {
    if(!receipt.voided && (!receipt.cancel || receipt.cancellation || receipt.refund)) for(const payment of receipt.payments || []) add(payment,payment.paid,0);
  }
  for(const payment of history) add(payment,payment.paid,1);
  for(const sale of sales) add(sale,sale.total,2);
  }
  return <div className="sales-report report">
    <nav className="class-views" aria-label="Sales report views">
      <button aria-pressed={!forecast} onClick={()=>showForecast(false)}>Academy overview</button>
      <button aria-pressed={forecast} onClick={()=>showForecast(true)}>Trends &amp; forecast</button>
    </nav>
    {forecast ? <Forecast today={today} academy={academy} payments={payments} receipts={receipts}/> :
      <ReportOverview {...props} payments={payments}/>}
  </div>;
}

function Forecast({today,academy,payments,receipts}:{receipts:Row[];today:string;academy:string;payments:Collection[]}) {
  const [days, setDays] = useState(30);
  const [selected, setEnd] = useState(today);
  const end = selected && selected <= today ? selected : today;
  const start = offset(end, 1-days);
  const width = days / 6;
  const periods = Array.from({length:6}, (_,i) => ({
    id: offset(start,i*width), until: offset(start,(i+1)*width-1),
    amounts: [0,0,0], count: 0
  }));
  for (const {date,paise,source,count=1} of payments) {
    if (date < start || date > end) continue;
    const bucket = periods[Math.floor((Date.parse(date)-Date.parse(start))/day/width)];
    if (!bucket) continue;
    bucket.amounts[source] += paise;
    bucket.count+=count;
  }
  const totals = sources.map((_,i)=>sum(periods.map(p=>p.amounts[i])));
  const total = sum(totals);
  const count = sum(periods.map(p=>p.count));
  const peak = Math.max(1,...periods.map(p=>sum(p.amounts)));
  const refunds=sum(receipts.filter(r=>r.refund && r.refund.date>=start && r.refund.date<=end).map(r=>r.refund.paise));
  const projection = total * 30 / days;
  return <div>
    <div className="sales-controls">
      <label>Lookback period
        <select value={days} onChange={e=>setDays(Number(e.target.value))}>
          {[30,60,90].map(n=><option key={n} value={n}>{n} days</option>)}
        </select>
      </label>
      <label>Period ending
        <input type="date" max={today} value={selected} onChange={e=>setEnd(e.target.value)}
          onBlur={()=>setEnd(end)} />
      </label>
      <button className="main" onClick={()=>window.print()}>Print / Save PDF</button>
    </div>
    <h2>{academy} · Sales report</h2>
    <p>{label(start,true)} – {label(end,true)} · {count} payments received</p>
    <div className="sales-stats">
      <div>Collected<b>{money(total)}</b></div>
      <div>Daily average<b>{money(total/days)}</b></div>
      <div>Next 30 days · projected<b>{count ? money(projection) : "—"}</b></div>
    </div>
    {refunds>0&&<p>Refunds {money(refunds)} &middot; Net collections {money(total-refunds)}. The forecast projects gross collections before refunds.</p>}
    {!count && <p role="status">No payments in this period. Choose a longer period or an earlier end date to see a projection.</p>}
    <div className="sales-charts">
      <article>
        <h2>Collections by source</h2>
        <p>Each bar covers {width} days, starting on the date shown.</p>
        <svg viewBox="0 0 360 190" role="img" aria-label="Payments by source, detailed in the table below">
          {[0,1,2,3].map(i=><line key={i} x1="0" x2="360" y1={155-i*41} y2={155-i*41} stroke="#dfe8ec"/>)}
          {periods.map((p,i)=>{
            const x = 30+i*60;
            const y = 155-sum(p.amounts)*123/peak;
            return <g key={p.id}>
              <title>{label(p.id)} – {label(p.until)} · {money(sum(p.amounts))}</title>
              {p.amounts.map((v,j)=><rect key={j} x={x-15} width="30" fill={colors[j]}
                y={155-sum(p.amounts.slice(0,j+1))*123/peak} height={v*123/peak}/>)}
              <text x={x} y={y-8}>{chartMoney(sum(p.amounts))}</text>
              <text x={x} y="174">{label(p.id)}</text>
            </g>;
          })}
        </svg>
        {sources.map((name,i)=><div className="sales-key" key={name}>
          <i style={{background:colors[i]}}/>{name}<strong>{money(totals[i])}</strong>
        </div>)}
      </article>
      <article>
        <h2>30-day projection</h2>
        <p>Cumulative estimate · {label(offset(end,1))} – {label(offset(end,30),true)}</p>
        {count > 0 && <svg viewBox="0 0 360 190" role="img" aria-label={"Projected collections after 30 days "+money(projection)}>
          {[0,1,2,3].map(i=><line key={i} x1="0" x2="360" y1={155-i*41} y2={155-i*41} stroke="#dfe8ec"/>)}
          <path d="M28 155 L320 32 V155 Z" fill="#e1f4f1"/>
          <path d="M28 155 L320 32" fill="none" stroke="#087f77" strokeWidth="2.5" strokeDasharray="6 4"/>
          {[0,10,20,30].map(n=><g key={n} transform={`translate(${28+n*292/30} ${155-n*123/30})`}>
            <circle r="4" fill="#087f77"/>
            <text y="-11">{chartMoney(total*n/days)}</text>
            <text y={19+n*123/30}>Day {n}</text>
          </g>)}
        </svg>}
        <p>The estimate uses the daily average over all {days} calendar days, including days with no recorded payments. It assumes the same pace continues.</p>
        {periods.filter(p=>p.count).length < 3 && count > 0 && <strong>Limited payment history. Treat this estimate with caution.</strong>}
      </article>
    </div>
    <h2>Collection breakdown</h2>
    <p>Includes GST and installments on their payment dates. Completed and unused sessions do not affect collections. Unpaid balances are excluded.</p>
    <PagedTable headers={["From","To",...sources,"Total"]} rows={periods} cells={p=>[
      label(p.id), label(p.until), ...p.amounts.map(money), <strong>{money(sum(p.amounts))}</strong>
    ]}/>
  </div>;
}
