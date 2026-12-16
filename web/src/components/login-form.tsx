"use client";

import { useActionState } from "react";
import { login, type LoginState } from "@/app/login/actions";
import { PasswordInput } from "@/components/password-input";

const initialState: LoginState = { error: "" };

export function LoginForm() {
  const [state, action, pending] = useActionState(login, initialState);

  return (
    <form action={action} className="login-card">
      <h1>Sign in</h1>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="username"
        required
        className="field"
        defaultValue={state.email}
        key={state.email}
      />
      <label htmlFor="password">Password</label>
      <PasswordInput id="password" name="password" autoComplete="current-password" required />
      {state.error ? <p className="form-error">{state.error}</p> : null}
      <button type="submit" className="btn" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
