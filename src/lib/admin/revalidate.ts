/**
 * Triggers on-demand cache invalidation for public landing & job catalog routes
 * right after staff mutations succeed. Non-blocking by design.
 */
export function revalidatePublicCatalog(slug?: string): void {
  void fetch("/api/admin/revalidate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(slug ? { slug } : {}),
  }).catch(() => {
    // Non-blocking: cache still expires naturally
  });
}
