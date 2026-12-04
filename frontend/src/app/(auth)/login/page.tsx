import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">Sign in to your account</h1>
      {/* LoginForm reads ?next= from the URL, which requires a Suspense boundary. */}
      <Suspense>
        <LoginForm />
      </Suspense>
    </>
  );
}
