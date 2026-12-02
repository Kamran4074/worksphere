interface SubmitButtonProps {
  loading: boolean;
  children: React.ReactNode;
  loadingText?: string;
}

/** Submit button that disables itself while the request is in flight (prevents double submits). */
export function SubmitButton({ loading, children, loadingText = "Please wait…" }: SubmitButtonProps) {
  return (
    <button
      type="submit"
      disabled={loading}
      aria-busy={loading}
      className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? loadingText : children}
    </button>
  );
}
