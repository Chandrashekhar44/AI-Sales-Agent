import './globals.css';
import Link from 'next/link';
export const metadata = { title: 'EduNova AI Sales Agent', description: 'End-to-end AI sales agent with autonomous follow-ups and automated reporting' };
const links = [['/', 'Dashboard'], ['/chat', 'Sales chat'], ['/leads', 'Leads & follow-ups'], ['/reports', 'Reports'], ['/evaluation', 'Evaluation']];
export default function RootLayout({ children }) {
  return (
    <html lang="en"><body>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <div className="font-semibold text-brand-700">EduNova <span className="font-normal text-stone-500">AI Sales Agent</span></div>
          <nav className="flex flex-wrap gap-1 text-sm">{links.map(([h, t]) => <Link key={h} href={h} className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900">{t}</Link>)}</nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </body></html>
  );
}
