import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = { title: "Sign in · Netherlands companies" };

export default function LoginPage() {
  return (
    <main className="page-shell login-shell">
      <LoginForm />
    </main>
  );
}
