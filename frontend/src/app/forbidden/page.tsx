import Link from "next/link";

export const metadata = { title: "Access denied" };

export default function ForbiddenPage() {
  return (
    <main className="mx-auto max-w-lg p-8 text-center">
      <p className="text-sm font-semibold text-red-600">403</p>
      <h1 className="mt-1 text-2xl font-semibold">Access denied</h1>
      <p className="mt-2 text-slate-600">Your role does not allow access to this page.</p>
      <Link href="/" className="mt-6 inline-block font-medium text-indigo-700 hover:underline">
        Go to your home page
      </Link>
    </main>
  );
}
