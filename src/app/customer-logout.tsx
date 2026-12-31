"use client";

import { useRouter } from "next/navigation";

export function CustomerLogout({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      className={className}
      type="button"
      onClick={async () => {
        await fetch("/api/account/logout", { method: "POST" });
        router.replace("/");
        router.refresh();
      }}
    >
      Log out
    </button>
  );
}
