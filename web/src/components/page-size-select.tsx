"use client";

import { useRouter } from "next/navigation";
import { clearOutboxSelection } from "@/components/outbox";

/** Chooses how many companies the directory shows per page. */
export function PageSizeSelect({ value, options }: { value: number; options: { size: number; href: string }[] }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      Per page
      <select
        className="field"
        value={value}
        onChange={(event) => {
          const option = options.find((item) => item.size === Number(event.target.value));
          if (!option || option.size === value) return;
          clearOutboxSelection();
          router.push(option.href, { scroll: false });
        }}
      >
        {options.map((option) => (
          <option key={option.size} value={option.size}>
            {option.size}
          </option>
        ))}
      </select>
    </label>
  );
}
