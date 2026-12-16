"use client";

import { useActionState, useState } from "react";
import { updateAvatar, updatePassword, updateUsername, type FormState } from "@/app/account/settings/actions";
import { Avatar } from "@/components/avatar";
import { PasswordInput } from "@/components/password-input";

const initial: FormState = { ok: "", error: "" };

function Status({ state }: { state: FormState }) {
  if (state.error) return <p className="form-error">{state.error}</p>;
  if (state.ok) return <p className="form-ok">{state.ok}</p>;
  return null;
}

export function AvatarForm({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const [state, action, pending] = useActionState(updateAvatar, initial);
  const [preview, setPreview] = useState<string | null>(null);

  return (
    <form action={action} className="panel settings-card">
      <h2>Avatar</h2>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={name} src={preview ?? avatarUrl} size={72} />
        <div className="flex flex-col gap-2">
          <input
            type="file"
            name="avatar"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="text-sm"
            onChange={(event) => {
              const file = event.target.files?.[0];
              setPreview(file ? URL.createObjectURL(file) : null);
            }}
          />
          <p className="text-xs text-muted">PNG, JPEG, WebP or GIF, up to 2 MB.</p>
        </div>
      </div>
      <Status state={state} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "Uploading…" : "Upload picture"}
        </button>
        {avatarUrl ? (
          <button type="submit" name="remove" value="1" className="btn-ghost" disabled={pending}>
            Remove picture
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function UsernameForm({ username }: { username: string }) {
  const [state, action, pending] = useActionState(updateUsername, initial);
  return (
    <form action={action} className="panel settings-card">
      <h2>Username</h2>
      <label htmlFor="username">Username</label>
      <input id="username" name="username" defaultValue={username} required maxLength={60} className="field" />
      <Status state={state} />
      <div>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "Saving…" : "Save username"}
        </button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, initial);
  return (
    <form action={action} className="panel settings-card">
      <h2>Password</h2>
      <label htmlFor="current">Current password</label>
      <PasswordInput id="current" name="current" autoComplete="current-password" required />
      <label htmlFor="password">New password</label>
      <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={8} />
      <label htmlFor="confirm">Repeat new password</label>
      <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required minLength={8} />
      <Status state={state} />
      <div>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "Saving…" : "Change password"}
        </button>
      </div>
    </form>
  );
}
