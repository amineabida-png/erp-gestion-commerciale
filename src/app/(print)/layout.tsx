import "./print.css";

/** Printable documents: no application shell; the page is the A4 sheet the browser prints or saves as PDF. */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-muted-subtle print:bg-white">{children}</div>;
}
