import { flushSync } from "react-dom";
import { useEffect, useState, type ReactNode } from "react";

function pageNumbers(current: number, total: number) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, null, total];
  if (current >= total - 2) return [1, null, total - 3, total - 2, total - 1, total];
  return [1, null, current - 1, current, current + 1, null, total];
}

export default function PagedTable<T extends {id?: string | number}>({
  headers, rows, cells,
}: {
  headers: string[];
  rows: T[];
  cells: (row: T) => ReactNode[];
}) {
  const [page, setPage] = useState(1);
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
  const pages = Math.ceil(rows.length / size);
  const current = Math.min(page, Math.max(1, pages));
  if (current !== page) setPage(current);
  const start = (current - 1) * size;
  return <div className="scroll">
    <table>
      <thead><tr>{headers.map((h,i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{(printing ? rows : rows.slice(start,start + size)).map((row,i) =>
        <tr key={row.id ?? i}>{cells(row).map((value,j) => <td key={j}>{value}</td>)}</tr>
      )}</tbody>
    </table>
    {!rows.length && <p>No matching records.</p>}
    {pages > 1 && <nav className="pagination" aria-label="Table pages">
      {pageNumbers(current, pages).map((number, index) => number === null
        ? <span key={`gap-${index}`} aria-hidden="true">…</span>
        : <button key={number} type="button" aria-current={number === current ? "page" : undefined}
            onClick={() => setPage(number)}>{number}</button>
      )}
    </nav>}
  </div>;
}
