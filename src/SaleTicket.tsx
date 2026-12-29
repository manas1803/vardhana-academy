import "./saleTicket.css";
import lightLogo from "./vardhana-light.jpg";

type Row = Record<string, any>;

export default function SaleTicket({sale,company,gstin,money}:{
  sale:Row; company:Row; gstin:string; money:(value:number)=>string;
}) {
  const ticket="T-"+sale.id;
  return <article className="paper sale-ticket">
    <div className="sale-heading">
      <img src={company.photo || lightLogo} alt="Company logo" style={{margin:"0 auto 2mm",maxHeight:"18mm",maxWidth:"42mm"}}/>
      <div>{sale.time || sale.date}</div>
      <h2>{company.name}</h2>
      <div style={{whiteSpace:"pre-line"}}>{company.address}</div>
      <div>{company.phone}</div>
      <div>{company.email}</div>
      <div>{company.website}</div>
      {gstin && <div>GSTIN {gstin}</div>}
      <strong>Ticket No. {ticket}</strong>
      <div>{sale.name}</div>
      <div>{sale.phone}</div>
    </div>
    {sale.lines.map((item:Row,i:number)=><div className="sale-item" key={i}>
      <strong>{item.name}</strong>
      <div className="sale-cost"><span>{item.qty} &times; {money(+item.price)}</span><b>{money(+item.amount)}</b></div>
    </div>)}
    <div className="sale-cost sale-total"><span>Total</span><b>{money(+sale.total)}</b></div>
    <div className="sale-thanks">Thank you for visiting!</div>
  </article>;
}
