"use client";

import { useActionState, useState } from "react";
import { changeRole, createUser, deleteUser, resetPassword, type AdminState } from "@/app/admin/users/actions";
import { PasswordInput } from "@/components/password-input";

const initial: AdminState = { ok: "", error: "" };

export function CreateUserForm() {
  const [state, action, pending] = useActionState(createUser, initial);
  return (
    <form action={action} className="panel settings-card">
      <h2>Add an account</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="new-email">Email</label>
          <input id="new-email" name="email" type="email" required className="field" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="new-username">Username</label>
          <input id="new-username" name="username" maxLength={60} placeholder="Defaults to the part before @" className="field" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="new-password">Password</label>
          <PasswordInput id="new-password" name="password" required minLength={8} autoComplete="new-password" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="new-role">Role</label>
          <select id="new-role" name="role" className="field" defaultValue="user">
            <option value="user">User</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
      </div>
      {state.error ? <p className="form-error">{state.error}</p> : null}
      {state.ok ? <p className="form-ok">{state.ok}</p> : null}
      <div>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "Adding…" : "Add account"}
        </button>
      </div>
    </form>
  );
}

export function UserActions({ id, email, role, isSelf }: { id: string; email: string; role: string; isSelf: boolean }) {
  const [resetting, setResetting] = useState(false);
  const [state, action, pending] = useActionState(resetPassword, initial);

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => setResetting((value) => !value)}>
          Reset password
        </button>
        {!isSelf ? (
          <>
            <form action={changeRole}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="role" value={role === "admin" ? "user" : "admin"} />
              <button type="submit" className="btn-ghost">
                {role === "admin" ? "Make user" : "Make admin"}
              </button>
            </form>
            <form
              action={deleteUser}
              onSubmit={(event) => {
                if (!confirm(`Delete the account ${email}? Its sent-message history is kept.`)) event.preventDefault();
              }}
            >
              <input type="hidden" name="id" value={id} />
              <button type="submit" className="btn-danger">
                Delete
              </button>
            </form>
          </>
        ) : null}
      </div>
      {resetting ? (
        <form action={action} className="flex flex-wrap items-center justify-end gap-2">
          <input type="hidden" name="id" value={id} />
          <PasswordInput name="password" required minLength={8} placeholder="New password" autoComplete="new-password" />
          <button type="submit" className="btn" disabled={pending}>
            Set
          </button>
        </form>
      ) : null}
      {state.error ? <p className="form-error">{state.error}</p> : null}
      {state.ok ? <p className="form-ok">{state.ok}</p> : null}
    </div>
  );
}
