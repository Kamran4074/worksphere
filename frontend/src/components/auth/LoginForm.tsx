"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { apiFetch, errorMessage, refreshSession } from "@/lib/api";
import { type LoginValues, loginSchema } from "@/lib/schemas";

/** Only allow redirects to our own pages (prevents open-redirect attacks via ?next=). */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  // If the access token expired but the refresh token is still valid, sign the user back in silently.
  useEffect(() => {
    let cancelled = false;
    refreshSession().then((ok) => {
      if (ok && !cancelled) router.replace(next);
    });
    return () => {
      cancelled = true;
    };
  }, [router, next]);

  async function onSubmit(values: LoginValues) {
    setServerError(null);
    try {
      await apiFetch("/auth/login", { method: "POST", body: JSON.stringify(values) });
      router.replace(next);
      router.refresh();
    } catch (err) {
      setServerError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormAlert message={serverError} />
      <FormField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
      <FormField
        label="Password"
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <SubmitButton loading={isSubmitting} loadingText="Signing in…">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm text-slate-600">
        New to WorkSphere?{" "}
        <Link href="/register" className="font-medium text-indigo-700 hover:underline">
          Create an organization
        </Link>
      </p>
    </form>
  );
}
