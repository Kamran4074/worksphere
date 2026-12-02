import { RegisterForm } from "@/components/auth/RegisterForm";

export const metadata = { title: "Create organization" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Create your organization</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">You will be the organization owner.</p>
      <RegisterForm />
    </>
  );
}
