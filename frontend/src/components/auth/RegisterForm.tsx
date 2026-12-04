"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Path, useForm } from "react-hook-form";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { ApiError, apiFetch, errorMessage } from "@/lib/api";
import { type RegisterValues, registerSchema } from "@/lib/schemas";

export function RegisterForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) });

  async function onSubmit(values: RegisterValues) {
    setServerError(null);
    try {
      const res = await apiFetch<{ data: { organizationId: string } }>("/auth/register", {
        method: "POST",
        body: JSON.stringify(values),
      });
      router.replace(`/orgs/${res.data.organizationId}/dashboard`);
      router.refresh();
    } catch (err) {
      // Show the API's field errors next to the right inputs.
      if (err instanceof ApiError && err.body.details?.length) {
        for (const d of err.body.details) setError(d.field as Path<RegisterValues>, { message: d.message });
      }
      setServerError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <FormAlert message={serverError} />
      <FormField label="Your name" autoComplete="name" error={errors.name?.message} {...register("name")} />
      <FormField label="Work email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
      <FormField
        label="Password"
        type="password"
        autoComplete="new-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <FormField
        label="Organization name"
        autoComplete="organization"
        error={errors.organizationName?.message}
        {...register("organizationName")}
      />
      <SubmitButton loading={isSubmitting} loadingText="Creating…">
        Create organization
      </SubmitButton>
      <p className="text-center text-sm text-slate-600">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-indigo-700 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
