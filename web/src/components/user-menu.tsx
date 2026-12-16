"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { logout } from "@/app/login/actions";
import { Avatar } from "@/components/avatar";

export function UserMenu({
  name,
  email,
  avatarUrl,
  isAdmin,
}: {
  name: string;
  email: string;
  avatarUrl: string | null;
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className="user-menu" ref={menuRef}>
      <button
        type="button"
        className="user-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={name} src={avatarUrl} />
        {name}
      </button>
      {open ? (
        <div className="user-popover" role="menu">
          <p className="user-popover-email">{email}</p>
          <Link href="/account" role="menuitem" onClick={close}>
            My page
          </Link>
          <Link href="/account/settings" role="menuitem" onClick={close}>
            Profile settings
          </Link>
          <Link href="/users" role="menuitem" onClick={close}>
            Users
          </Link>
          <Link href="/messages" role="menuitem" onClick={close}>
            Sent messages
          </Link>
          {isAdmin ? (
            <Link href="/admin/users" role="menuitem" onClick={close}>
              Manage users
            </Link>
          ) : null}
          <form action={logout}>
            <button type="submit" role="menuitem">
              Log out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
