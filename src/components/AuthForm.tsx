"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, api, Button, Field, inputCls, useAction } from "@/components/ui";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { pending, error, run } = useAction();
  const register = mode === "register";

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => api(`/api/auth/${mode}`, "POST", { email, password }));
        if (ok) {
          router.push("/applications");
          router.refresh();
        }
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="Email" htmlFor="email">
        <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
      </Field>
      <Field label="Password" htmlFor="password" hint={register ? "At least 8 characters." : undefined}>
        <input
          id="password"
          type="password"
          autoComplete={register ? "new-password" : "current-password"}
          required
          minLength={register ? 8 : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputCls}
          aria-describedby={register ? "password-hint" : undefined}
        />
      </Field>
      <Button type="submit" pending={pending} className="w-full">
        {register ? "Create account" : "Sign in"}
      </Button>
      <p className="text-center text-sm text-slate-600">
        {register ? "Already have an account? " : "New here? "}
        <Link className="font-medium text-indigo-700 underline" href={register ? "/login" : "/register"}>
          {register ? "Sign in" : "Create a local account"}
        </Link>
      </p>
    </form>
  );
}
