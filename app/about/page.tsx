import Link from "next/link";

export const metadata = { title: "About · Equity Tracker" };

export default function AboutPage() {
  return (
    <div className="px-4 py-6 max-w-xl space-y-3">
      <h1 className="text-xl font-semibold">Equity Tracker</h1>
      <p className="text-sm text-muted">
        Developed by Dakshesh Kaki for monitoring equities and assisting analysts with equity research, financial modeling and investment monitoring tasks at the Gator Student Investment Fund.
      </p>
      <p className="text-sm text-muted">Independent personal project. Not an official GSIF or University of Florida product.</p>
      <p className="text-xs text-subtle">
        Fictional companies (tickers prefixed SYN.) use synthetic data. Real-company financial statements come from SEC EDGAR. Nothing here is investment advice, and Equity Tracker never executes trades.
      </p>
      <Link href="/" className="btn">Back to workspace</Link>
    </div>
  );
}
