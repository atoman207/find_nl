"use client";

import { useState, type InputHTMLAttributes } from "react";

/** A password field with an eye button that shows or hides what was typed. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-field">
      <input {...props} type={visible ? "text" : "password"} className={`field ${props.className ?? ""}`} />
      <button
        type="button"
        className="password-eye"
        onClick={() => setVisible((value) => !value)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        title={visible ? "Hide password" : "Show password"}
      >
        {visible ? (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M3 3l18 18" strokeLinecap="round" />
            <path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c5.5 0 9 5.2 9.8 6.6a.9.9 0 0 1 0 .8 17 17 0 0 1-3.3 4.1M6.2 6.6A16.6 16.6 0 0 0 2.2 11.6a.9.9 0 0 0 0 .8C3 13.8 6.5 19 12 19a9.9 9.9 0 0 0 5.1-1.4" />
            <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M2.2 11.6C3 10.2 6.5 5 12 5s9 5.2 9.8 6.6a.9.9 0 0 1 0 .8C21 13.8 17.5 19 12 19S3 13.8 2.2 12.4a.9.9 0 0 1 0-.8Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </span>
  );
}
