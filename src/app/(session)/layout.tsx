import type { ReactNode } from "react";
import { SessionTimeoutGuard } from "@/components/auth/SessionTimeoutGuard";

export default function SessionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SessionTimeoutGuard />
      {children}
    </>
  );
}
