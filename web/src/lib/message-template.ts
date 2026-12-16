import type { SenderDetails } from "@/lib/contact-form";

export function templateProblems(template: SenderDetails) {
  const problems: string[] = [];
  if (!template.firstName.trim() && !template.lastName.trim()) problems.push("your name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(template.email.trim())) problems.push("an email address");
  if (!template.message.trim()) problems.push("a message");
  return problems;
}

export function messageSummary(template: SenderDetails) {
  const problems = templateProblems(template);
  if (problems.length > 0) return `Before sending, add ${problems.join(", ")}.`;
  const name = [template.firstName, template.lastName].filter(Boolean).join(" ");
  return `From ${name} <${template.email}>${template.subject ? ` · “${template.subject}”` : ""}`;
}
