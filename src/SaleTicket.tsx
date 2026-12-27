import "./saleTicket.css";

type Row = Record<string, any>;

export default function SaleTicket({sale,academy,gstin,money}:{
  sale:Row; academy:string; gstin:string; money:(value:number)=>string;
}) {
  const ticket="T-"+sale.id;
  return <article className="paper sale-ticket">
    <div className="sale-heading">
      <div>{sale.time || sale.date}</div>
      <h2>{academy}</h2>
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
