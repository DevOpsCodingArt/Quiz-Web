"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Clears transient submission state and refreshes RSC props when a cached
 * route (Next.js Activity/Router Cache or browser bfcache) becomes active again.
 */
export function useRouteReturnReset(onReset: () => void): void {
  const router = useRouter();
  const onResetRef = useRef(onReset);
  const wasHiddenRef = useRef(false);

  useEffect(() => {
    onResetRef.current = onReset;
  });

  useEffect(() => {
    if (wasHiddenRef.current) {
      wasHiddenRef.current = false;
      onResetRef.current();
      router.refresh();
    }

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        onResetRef.current();
        router.refresh();
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => {
      wasHiddenRef.current = true;
      onResetRef.current();
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [router]);
}
