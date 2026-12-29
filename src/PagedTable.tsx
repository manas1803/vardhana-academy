import { invoke, isTauri } from "@tauri-apps/api/core";
import { isValidElement } from "react";
import { FileSpreadsheet } from "lucide-react";
import { flushSync } from "react-dom";
import { useEffect, useState, type ReactNode } from "react";

function exportValue(node: ReactNode): string | number {
  if (typeof node === "number") return node;
  if (typeof node === "string") {
    if (/^₹-?[\d,.]+$/.test(node)) return Number(node.slice(1).replace(/,/g,""));
    return node;
  }
  if (Array.isArray(node)) return node.map(exportValue).join("");
  if (isValidElement<{children?: ReactNode}>(node) && node.type !== "button")
    return exportValue(node.props.children);
  return "";
}

function pageNumbers(current: number, total: number) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, null, total];
  if (current >= total - 2) return [1, null, total - 3, total - 2, total - 1, total];
  return [1, null, current - 1, current, current + 1, null, total];
}

export default function PagedTable<T extends {id?: string | number}>({
  headers, rows, cells, cards, remote, title,
}: {
  title?: string;
  remote?: {page:number;total:number;setPage:(n:number)=>void;all:()=>Promise<T[]>};
  cards?: (row:T)=>ReactNode;
  headers: string[];
  rows: T[];
  cells: (row: T) => ReactNode[];
}) {
  const [localPage, setLocalPage] = useState(1);
  const {page,setPage}=remote??{page:localPage,setPage:setLocalPage};
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const size = 8;
  const pages = Math.ceil((remote?.total??rows.length) / size);
  const current = Math.min(page, Math.max(1, pages));
  if (!remote && current !== page) setPage(current);
  const start = (current - 1) * size;
  const [saving,setSaving] = useState(false);
  const [saved,setSaved] = useState("");
  const columns = headers.map((title,i)=>({title,i}))
    .filter(c=>!["","Actions","Photo","WhatsApp"].includes(c.title));
  async function exportExcel() {
    setSaving(true);
    try {
      const {default: writeExcel} = await import("write-excel-file");
      const values = (remote?await remote.all():rows).map(row=>{
        const fields = cells(row);
        return columns.map(({i})=>exportValue(fields[i]));
      });
      const heading = document.querySelector("main h1")?.textContent || "Vardhana";
      const workbook = await writeExcel([
        columns.map(({title})=>({value:title,fontWeight:"bold" as const,backgroundColor:"#087F77",color:"#FFFFFF"})),
        ...values.map(row=>row.map(value=>typeof value==="number" ? {type:Number,value} : {type:String,value}))
      ], {
        stickyRowsCount: 1,
        columns: columns.map(({title},i)=>({width:values.reduce((w,row)=>
          Math.max(w,Math.min(55,String(row[i]).length+3)),Math.max(12,title.length+4))}))
      });
      const fileName = heading.replace(/[^a-z0-9 -]/gi,"")+"-"+Date.now()+".xlsx";
      if(isTauri()) {
        const reader = new FileReader();
        const encoded = await new Promise<string>((resolve,reject)=>{
          reader.onload=()=>resolve(String(reader.result).split(",")[1]);
          reader.onerror=reject;
          reader.readAsDataURL(workbook);
        });
        setSaved(await invoke<string>("save_excel",{fileName,encoded}));
      } else {
        const link=document.createElement("a");
        link.href=URL.createObjectURL(workbook);
        link.download=fileName;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      }
    } catch { alert("Excel export failed. Please try again."); }
    finally { setSaving(false); }
  }
  return <div className={title ? "scroll overview-table" : "scroll"}>
    {title && <h2>{title}</h2>}
    <div className="export-tools">{saved && <span role="status">Saved to {saved}</span>}<button type="button" disabled={!rows.length || saving} onClick={exportExcel}
      title="Export all matching rows across pages"><FileSpreadsheet size={16}/>{saving?"Preparing…":"Export Excel"}</button></div>
    {cards ? <div className="slot-cards">{rows.map(row=><article key={row.id}>{cards(row)}</article>)}</div> :
    <div className="table-pan" aria-label={title} tabIndex={0}>
    <table>
      <thead><tr>{headers.map((h,i) => <th key={i} data-action={!h||h==="Actions"}>{h || "Actions"}</th>)}</tr></thead>
      <tbody>{(printing || remote ? rows : rows.slice(start,start + size)).map((row,i) =>
        <tr key={row.id ?? i}>{cells(row).map((value,j) => <td key={j} data-action={!headers[j]||headers[j]==="Actions"}>{value}</td>)}</tr>
      )}</tbody>
    </table></div>}
    {!rows.length && <p>No matching records.</p>}
    {!cards && pages > 1 && <nav className="pagination" aria-label="Table pages">
      {pageNumbers(current, pages).map((number, index) => number === null
        ? <span key={`gap-${index}`} aria-hidden="true">…</span>
        : <button key={number} type="button" aria-current={number === current ? "page" : undefined}
            onClick={() => setPage(number)}>{number}</button>
      )}
    </nav>}
  </div>;
}
