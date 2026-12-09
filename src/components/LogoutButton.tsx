"use client";

import { useRouter } from "next/navigation";
import { api, Button } from "@/components/ui";

export function LogoutButton() {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        await api("/api/auth/logout", "POST").catch(() => undefined);
        router.push("/login");
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
