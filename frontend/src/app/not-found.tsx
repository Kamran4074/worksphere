import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg p-8 text-center">
      <p className="text-sm font-semibold text-slate-500">404</p>
      <h1 className="mt-1 text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-slate-600">This page does not exist or you do not have access to it.</p>
      <Link href="/" className="mt-6 inline-block font-medium text-indigo-700 hover:underline">
        Go to your home page
      </Link>
    </main>
  );
}
