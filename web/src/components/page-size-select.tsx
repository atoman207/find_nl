"use client";

import { useRouter } from "next/navigation";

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
          if (option) router.push(option.href);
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
